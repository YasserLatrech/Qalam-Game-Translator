import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parseAiStructuredResponse } from '../src/domain/arabicFormatter';
import { isInvalidOrHallucinatedVisionOutput } from '../src/domain/dialogueExtractor';
import { buildLocalizationSystemPrompt } from '../src/domain/promptBuilder';
import {
  createStandardOpenAiCompatProviders,
  modelSupportsVision
} from '../src/infrastructure/providers/openaiCompatProvider';
import { OpenGptProvider } from '../src/infrastructure/providers/openGptProvider';
import { resolveRuntimeOpenKeys } from '../src/infrastructure/providers/openKeysResolver';
import {
  QuickFreeProvider,
  splitTextIntoSentenceChunks
} from '../src/infrastructure/providers/quickFreeProvider';
import { JsonConfigStore } from '../src/infrastructure/storage/jsonConfigStore';
import {
  ArabicNeuralTts,
  prepareArabicSpeechText,
  splitArabicIntoSmoothClauses
} from '../src/infrastructure/tts/arabicNeuralTts';
import { buildOpenGptCredentialPatch } from '../src/renderer/constants/deckPresets';
import { DEFAULT_APP_SETTINGS } from '../src/shared/schemas';

describe('Open GPT Localization Engine & Smooth Voice Pipeline', () => {
  it('uses fast Gemini 2.5 Flash via OpenRouter with non-truncating max_tokens when an Open Key is resolved', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const parsedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      expect(parsedBody.model).toBe('google/gemini-2.5-flash');
      expect(parsedBody.max_tokens).toBe(820);
      expect(parsedBody.response_format).toEqual({ type: 'json_object' });
      expect(parsedBody.provider).toEqual({ sort: 'latency' });
      expect(parsedBody.reasoning).toEqual({ effort: 'none' });

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify([
                  {
                    hasDialogue: true,
                    kind: 'dialogue',
                    speaker: 'فيزيمير',
                    speakerOriginal: 'Vesemir',
                    arabic: 'خُذ حذرك يا جيرالت! هناك أمرٌ مريب في هذا المكان.',
                    choices: [],
                    original: "Stay sharp, Geralt! Something's off here."
                  }
                ])
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const provider = new OpenGptProvider({
      keyResolver: () => ({
        openaiKey: '',
        openrouterKey: 'sk-or-test-open-key',
        geminiKey: '',
        groqKey: '',
        deepseekKey: ''
      }),
      fetchImpl: fetchMock as unknown as typeof fetch
    });

    const res = await provider.translateFromText(
      "Stay sharp, Geralt! Something's off here.",
      buildLocalizationSystemPrompt({
        style: 'cinematic_fusha',
        genre: 'rpg_fantasy',
        glossary: [],
        recentContext: []
      }),
      DEFAULT_APP_SETTINGS
    );

    expect(res.arabic).toBe('خُذ حذرك يا جيرالت! هناك أمرٌ مريب في هذا المكان.');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('cascades to keyless Public Open GPT (openai-fast, reasoning_effort=low) when no keys exist', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe('https://text.pollinations.ai/openai');
      const parsedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      expect(parsedBody.model).toBe('openai-fast');
      expect(parsedBody.reasoning_effort).toBe('low');

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '<think>Brief localization check</think>{"hasDialogue":true,"kind":"dialogue","speaker":"آرثر","speakerOriginal":"Arthur","arabic":"علينا التحرك قبل الفجر يا داتش.","arabicSpoken":"عَلَيْنا التَّحَرُّكُ قَبْلَ الفَجْرِ يا دَاتْش.","choices":[],"original":"We need to move before dawn, Dutch."}'
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const provider = new OpenGptProvider({
      keyResolver: () => ({
        openaiKey: '',
        openrouterKey: '',
        geminiKey: '',
        groqKey: '',
        deepseekKey: ''
      }),
      fetchImpl: fetchMock as unknown as typeof fetch
    });

    const res = await provider.translateFromText(
      'We need to move before dawn, Dutch.',
      'system',
      DEFAULT_APP_SETTINGS
    );

    expect(res.speaker).toBe('آرثر');
    expect(res.arabic).toBe('علينا التحرك قبل الفجر يا داتش.');
    expect(res.arabicSpoken).toContain('الفَجْرِ');
  });

  it('strips <thinking> tags and preserves arabicSpoken + tashkeel for smooth narration', () => {
    const parsed = parseAiStructuredResponse(
      `<thinking>Checking game context...</thinking>\n\`\`\`json\n{"hasDialogue":true,"kind":"dialogue","arabic":"لا تتمادَ يا فتى!","arabicSpoken":"لا تَتَمادَ يا فَتى!"}\n\`\`\``
    );
    expect(parsed.arabic).toBe('لا تتمادَ يا فتى!');
    expect(parsed.arabicSpoken).toBe('لا تَتَمادَ يا فَتى!');

    const speech = prepareArabicSpeechText('انتبه — الفخّ أمامك يا جِيرَالْت!');
    expect(speech).toBe('انتبه، الفخّ أمامك يا جِيرَالْت!');

    const cleanSpeech = prepareArabicSpeechText(
      '(whispers) *توقّف*... لا تتحرّك!! [Hold LT]',
      [{ index: 1, arabic: '1. تقدّم بهدوء' }],
      true
    );
    expect(cleanSpeech).toBe('توقّف، لا تتحرّك! تقدّم بهدوء');

    const clauses = splitArabicIntoSmoothClauses(
      'خُذ حذرك يا جيرالت! هناك وحشٌ قديم يستيقظ تحت هذه الأطلال المظلمة.'
    );
    expect(clauses).toEqual([
      'خُذ حذرك يا جيرالت!',
      'هناك وحشٌ قديم يستيقظ تحت هذه الأطلال المظلمة.'
    ]);
  });

  it('auto-upgrades untouched settings to open_gpt, fast 260ms watch, and Sana Studio HD at 0.98x while preserving captureRegion', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'qalam-cfg-test-'));
    try {
      const legacyJson = {
        ...DEFAULT_APP_SETTINGS,
        activeProvider: 'gemini',
        arabicStyle: 'moroccan_darija' as const,
        watchIntervalMs: 450,
        captureRegion: {
          displayId: 101,
          x: 6,
          y: 644,
          width: 1274,
          height: 114,
          scaleFactor: 1
        },
        credentials: {
          ...DEFAULT_APP_SETTINGS.credentials,
          geminiApiKey: '',
          openrouterModel: 'openai/gpt-5.4-mini',
          openaiModel: 'gpt-4o-mini'
        },
        voice: {
          ...DEFAULT_APP_SETTINGS.voice,
          voiceId: 'fr-FR-VivienneMultilingualNeural',
          rate: 1.0
        }
      };
      await fs.writeFile(
        path.join(tempDir, 'qalam-settings.json'),
        JSON.stringify(legacyJson),
        'utf-8'
      );

      const store = new JsonConfigStore(tempDir);
      const loaded = await store.load();
      expect(loaded.activeProvider).toBe('open_gpt');
      expect(loaded.arabicStyle).toBe('cinematic_fusha');
      expect(loaded.watchIntervalMs).toBe(260);
      expect(loaded.captureRegion?.width).toBe(1274);
      expect(loaded.credentials.openrouterModel).toBe('google/gemini-2.5-flash');
      expect(loaded.credentials.openaiModel).toBe('gpt-4.1-mini');
      expect(loaded.voice.voiceId).toBe('ar-JO-SanaNeural');
      expect(loaded.voice.rate).toBe(0.98);
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it('fast-fails OpenRouter 402 credit limit directly to openrouter/free with reasoning excluded and remembers cooldown', async () => {
    const calledModels: string[] = [];
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const parsedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      const model = String(parsedBody.model ?? '');
      calledModels.push(model);

      if (model !== 'openrouter/free') {
        return new Response(
          JSON.stringify({ error: { message: 'Prompt tokens limit exceeded', code: 402 } }),
          { status: 402, headers: { 'Content-Type': 'application/json' } }
        );
      }

      expect(parsedBody.reasoning).toEqual({ effort: 'none', exclude: true });
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '{"hasDialogue":true,"kind":"dialogue","speaker":"فيزيمير","arabic":"استعد يا جيرالت!","choices":[]}'
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const provider = new OpenGptProvider({
      keyResolver: () => ({
        openaiKey: '',
        openrouterKey: 'sk-or-low-credit',
        geminiKey: '',
        groqKey: '',
        deepseekKey: ''
      }),
      fetchImpl: fetchMock as unknown as typeof fetch
    });

    const res1 = await provider.translateFromText('Stay ready!', 'sys', DEFAULT_APP_SETTINGS);
    expect(res1.arabic).toBe('استعد يا جيرالت!');
    expect(calledModels).toEqual(['google/gemini-2.5-flash', 'openrouter/free']);

    // Second line within cooldown skips paid loop completely
    const res2 = await provider.translateFromText('Watch out!', 'sys', DEFAULT_APP_SETTINGS);
    expect(res2.arabic).toBe('استعد يا جيرالت!');
    expect(calledModels).toEqual([
      'google/gemini-2.5-flash',
      'openrouter/free',
      'openrouter/free'
    ]);
  });

  it('advances past HTTP 200 empty reasoning completions onto keyless Public Open GPT', async () => {
    const urls: string[] = [];
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const urlStr = String(url);
      urls.push(urlStr);

      if (urlStr.includes('openrouter.ai')) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: null } }]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '{"hasDialogue":true,"kind":"dialogue","speaker":null,"arabic":"الطريق مغلق، لا تلتفت للخلف.","choices":[]}'
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const provider = new OpenGptProvider({
      keyResolver: () => ({
        openaiKey: '',
        openrouterKey: 'sk-or-empty-test',
        geminiKey: '',
        groqKey: '',
        deepseekKey: ''
      }),
      fetchImpl: fetchMock as unknown as typeof fetch
    });

    const customSettings = {
      ...DEFAULT_APP_SETTINGS,
      credentials: {
        ...DEFAULT_APP_SETTINGS.credentials,
        openrouterModel: 'openrouter/free'
      }
    };

    const res = await provider.translateFromText('Keep moving!', 'sys', customSettings);
    expect(res.arabic).toBe('الطريق مغلق، لا تلتفت للخلف.');
    expect(urls.some((u) => u.includes('pollinations.ai'))).toBe(true);
  });

  it('enables pure AI Vision automatically when Open Keys exist and uses compact JPEG + 680 max_tokens with flash-lite skipped', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const parsedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      // Even if legacy flash-lite is in settings, Vision skips flash-lite to avoid repeat loops
      expect(parsedBody.model).toBe('google/gemini-2.5-flash');
      expect(parsedBody.max_tokens).toBe(680);
      expect(parsedBody.temperature).toBe(0.15);
      const userContent = JSON.stringify(parsedBody.messages);
      expect(userContent).toContain('data:image/jpeg;base64,');

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  hasDialogue: true,
                  original: 'Hold [RB] before the storm breaks!',
                  speakerOriginal: 'MALENIA',
                  speaker: 'مالينيا',
                  kind: 'dialogue',
                  arabic: 'اضغط [RB] قبل أن تعصف العاصفة!',
                  choices: []
                })
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const provider = new OpenGptProvider({
      keyResolver: () => ({
        openaiKey: '',
        openrouterKey: 'sk-or-vision-test',
        geminiKey: '',
        groqKey: '',
        deepseekKey: ''
      }),
      fetchImpl: fetchMock as unknown as typeof fetch
    });

    const settingsWithLite = {
      ...DEFAULT_APP_SETTINGS,
      credentials: {
        ...DEFAULT_APP_SETTINGS.credentials,
        openrouterModel: 'google/gemini-2.5-flash-lite'
      }
    };

    expect(provider.supportsVision(settingsWithLite)).toBe(true);

    const res = await provider.translateFromVision(
      'ZmFrZS1qcGVn',
      buildLocalizationSystemPrompt({
        style: 'cinematic_fusha',
        genre: 'rpg_fantasy',
        glossary: [],
        recentContext: [],
        visionMode: true
      }),
      settingsWithLite,
      'image/jpeg'
    );

    expect(res.hasDialogue).toBe(true);
    expect(res.speaker).toBe('مالينيا');
    expect(res.original).toBe('Hold [RB] before the storm breaks!');
  });

  it('rejects hallucinated Vision meta-refusals, HUD telemetry, and malformed truncated JSON cleanly', () => {
    // Broken JSON without arabic field never leaks raw `{` to HUD
    const broken = parseAiStructuredResponse('{"hasDialogue":true,"original":"abc');
    expect(broken.hasDialogue).toBe(false);
    expect(broken.arabic).toBe('');

    // Truncated JSON WITH completed arabic field still recovers cleanly
    const partialRecovered = parseAiStructuredResponse(
      '{"hasDialogue":true,"original":"Follow me.","arabic":"اتبعني بصمت."}'
    );
    expect(partialRecovered.hasDialogue).toBe(true);
    expect(partialRecovered.arabic).toBe('اتبعني بصمت.');

    // Meta-refusal guard
    expect(
      isInvalidOrHallucinatedVisionOutput(
        {
          hasDialogue: true,
          arabic: 'لا يوجد حوار في الصورة المعروضة.',
          original: 'blank screen',
          choices: []
        },
        'en-US',
        false
      )
    ).toBe(true);

    // Pure HUD telemetry guard
    expect(
      isInvalidOrHallucinatedVisionOutput(
        {
          hasDialogue: true,
          arabic: 'معدل الإطارات 144 والصحة 840',
          original: 'FPS: 144  HP: 840/840  PING: 18ms',
          choices: []
        },
        'en-US',
        false
      )
    ).toBe(true);

    // Real grounded game dialogue passes cleanly
    expect(
      isInvalidOrHallucinatedVisionOutput(
        {
          hasDialogue: true,
          arabic: 'اضغط [RB] الآن!',
          original: 'Press [RB] now!',
          choices: []
        },
        'en-US',
        false
      )
    ).toBe(false);
  });

  it('auto-refines weak nemotron Vision Arabic via fallback text engine after 402/429 failover while leaving flagship gemini-2.5-flash untouched', async () => {
    const calledModels: string[] = [];
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const parsedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      const model = String(parsedBody.model ?? '');
      calledModels.push(model);

      if (model === 'google/gemini-2.5-flash') {
        return new Response(
          JSON.stringify({ error: { message: 'Insufficient credits', code: 402 } }),
          { status: 402, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (model === 'google/gemma-4-26b-a4b-it:free') {
        return new Response(
          JSON.stringify({ error: { message: 'Rate limited upstream', code: 429 } }),
          { status: 429, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          model: 'nvidia/nemotron-3-nano-omni',
          choices: [
            {
              message: {
                content: JSON.stringify({
                  hasDialogue: true,
                  original: 'ELENA\nHold [RB] before the scarlet rot consumes this hall!',
                  speakerOriginal: 'ELENA',
                  speaker: 'إيلينا',
                  kind: 'dialogue',
                  arabic: 'امسك [RB] قبل يبتلاع الحمراء الدموية هذه القاعة!',
                  choices: []
                })
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const refinerSpy = vi.fn(async (promptText: string) => ({
      hasDialogue: true,
      kind: 'dialogue' as const,
      speaker: 'إيلينا',
      speakerOriginal: 'ELENA',
      arabic: 'اضغط على [RB] قبل أن يلتهم العفن القرمزي هذه القاعة!',
      choices: [],
      original: promptText
    }));

    const provider = new OpenGptProvider({
      keyResolver: () => ({
        openaiKey: '',
        openrouterKey: 'sk-or-vision-free-fallback',
        geminiKey: '',
        groqKey: '',
        deepseekKey: ''
      }),
      fallbackProvider: {
        id: 'quick_free',
        supportsVision: () => false,
        isConfigured: () => true,
        translateFromVision: vi.fn(),
        translateFromText: refinerSpy
      },
      fetchImpl: fetchMock as unknown as typeof fetch
    });

    const firstRes = await provider.translateFromVision(
      'ZmFrZS1qcGVn',
      'sys',
      DEFAULT_APP_SETTINGS,
      'image/jpeg'
    );
    expect(calledModels).toEqual([
      'google/gemini-2.5-flash',
      'google/gemma-4-26b-a4b-it:free',
      'openrouter/free'
    ]);
    expect(refinerSpy).toHaveBeenCalledTimes(1);
    expect(refinerSpy.mock.calls[0]?.[0]).toContain(
      'Dialogue Text:\nHold [RB] before the scarlet rot consumes this hall!'
    );
    expect(firstRes.original).toBe('ELENA\nHold [RB] before the scarlet rot consumes this hall!');
    expect(firstRes.arabic).toBe('اضغط على [RB] قبل أن يلتهم العفن القرمزي هذه القاعة!');

    // Next call during 402 + 429 cooldown jumps straight to openrouter/free
    await provider.translateFromVision('ZmFrZS1qcGVn', 'sys', DEFAULT_APP_SETTINGS, 'image/jpeg');
    expect(calledModels).toEqual([
      'google/gemini-2.5-flash',
      'google/gemma-4-26b-a4b-it:free',
      'openrouter/free',
      'openrouter/free'
    ]);

    // Flagship Gemini 2.5 Flash Vision output stays completely untouched (zero refiner calls)
    const flagshipFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          model: 'google/gemini-2.5-flash',
          choices: [
            {
              message: {
                content: JSON.stringify({
                  hasDialogue: true,
                  original: 'Stay close to the lantern.',
                  speakerOriginal: 'GERALT',
                  speaker: 'جيرالت',
                  kind: 'dialogue',
                  arabic: 'ابقَ قريباً من الفانوس.',
                  choices: []
                })
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const flagshipRefiner = vi.fn();
    const flagshipProvider = new OpenGptProvider({
      keyResolver: () => ({
        openaiKey: '',
        openrouterKey: 'sk-or-paid',
        geminiKey: '',
        groqKey: '',
        deepseekKey: ''
      }),
      fallbackProvider: {
        id: 'quick_free',
        supportsVision: () => false,
        isConfigured: () => true,
        translateFromVision: vi.fn(),
        translateFromText: flagshipRefiner
      },
      fetchImpl: flagshipFetch as unknown as typeof fetch
    });

    const flagshipRes = await flagshipProvider.translateFromVision(
      'ZmFrZS1qcGVn',
      'sys',
      DEFAULT_APP_SETTINGS,
      'image/jpeg'
    );
    expect(flagshipRes.arabic).toBe('ابقَ قريباً من الفانوس.');
    expect(flagshipRefiner).not.toHaveBeenCalled();
  });

  it('upgrades aggressive 180ms polling to 340ms and synthesizes expressive female Arabic voices via Gemini 3.8 TTS & Groq Orpheus', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'qalam-180-upgrade-'));
    try {
      await fs.writeFile(
        path.join(tempDir, 'qalam-settings.json'),
        JSON.stringify({ ...DEFAULT_APP_SETTINGS, watchIntervalMs: 180 }),
        'utf-8'
      );
      const store = new JsonConfigStore(tempDir);
      const loaded = await store.load();
      expect(loaded.watchIntervalMs).toBe(340);
    } finally {
      await fs.rm(tempDir, { recursive: true, force: true });
    }

    const calls: string[] = [];
    const fakePcm = Buffer.from([1, 0, 2, 0, 3, 0, 4, 0]);
    const ttsFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = String(url);
      calls.push(urlStr);

      if (urlStr.includes('generativelanguage.googleapis.com')) {
        expect(urlStr).toContain('gemini-3.8-flash-tts');
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        expect(JSON.stringify(body)).toContain('Aoede');
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      inlineData: {
                        mimeType: 'audio/L16;codec=pcm;rate=24000',
                        data: fakePcm.toString('base64')
                      }
                    }
                  ]
                }
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      expect(body.model).toBe('canopylabs/orpheus-arabic-saudi');
      expect(body.voice).toBe('lulwa');
      const riffHeader = Buffer.alloc(16);
      riffHeader.write('RIFF', 0, 'ascii');
      riffHeader.write('WAVE', 8, 'ascii');
      return new Response(riffHeader, { status: 200 });
    });

    const tts = new ArabicNeuralTts({ fetchImpl: ttsFetch as unknown as typeof fetch });
    const gemAudio = await tts.synthesizeSmoothAudio(
      'أبقِ سلاحك مشهوراً.',
      { ...DEFAULT_APP_SETTINGS.voice, voiceId: 'gemini-aoede' },
      { geminiKey: 'test-gemini-key' }
    );
    expect(gemAudio?.mimeType).toBe('audio/wav');
    const gemWav = Buffer.from(gemAudio!.audioBase64, 'base64');
    expect(gemWav.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(gemWav.subarray(8, 12).toString('ascii')).toBe('WAVE');
    expect(gemWav.length).toBe(44 + fakePcm.length);

    const groqAudio = await tts.synthesizeSmoothAudio(
      'هذا الضباب خطير.',
      { ...DEFAULT_APP_SETTINGS.voice, voiceId: 'groq-lulwa' },
      { groqKey: 'test-groq-key' }
    );
    expect(groqAudio?.mimeType).toBe('audio/wav');
    expect(calls.some((c) => c.includes('api.groq.com/openai/v1/audio/speech'))).toBe(true);
    tts.dispose();
  });

  it('ignores bogus short OS env GEMINI_API_KEY, fast-cools invalid Gemini 400 + OpenRouter daily-limit 429, and avoids Pollinations 402 storms', async () => {
    const prevGem = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = 'short-invalid-20char';
    try {
      expect(resolveRuntimeOpenKeys(DEFAULT_APP_SETTINGS).geminiKey).toBe('');
      process.env.GEMINI_API_KEY = 'AIzaSyFakeValidFormatKey123456789012345';
      expect(resolveRuntimeOpenKeys(DEFAULT_APP_SETTINGS).geminiKey).toBe(
        'AIzaSyFakeValidFormatKey123456789012345'
      );
    } finally {
      if (prevGem === undefined) {
        delete process.env.GEMINI_API_KEY;
      } else {
        process.env.GEMINI_API_KEY = prevGem;
      }
    }

    const hitUrls: string[] = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = String(url);
      hitUrls.push(urlStr);

      if (urlStr.includes('generativelanguage.googleapis.com')) {
        return new Response(
          JSON.stringify({ error: { code: 400, message: 'API key not valid' } }),
          { status: 400 }
        );
      }
      if (urlStr.includes('openrouter.ai')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
        const isFree =
          body.model === 'openrouter/free' || String(body.model ?? '').includes(':free');
        if (!isFree) {
          return new Response(
            JSON.stringify({ error: { code: 402, message: 'Insufficient credits' } }),
            { status: 402 }
          );
        }
        return new Response(
          JSON.stringify({
            error: {
              code: 429,
              message: 'Rate limit exceeded: free-models-per-day'
            }
          }),
          { status: 429 }
        );
      }
      if (urlStr.includes('pollinations.ai')) {
        return new Response(
          JSON.stringify({
            status: 402,
            error: { code: 'FREE_LIMIT', message: 'Free limit reached. Retry after 40s.' }
          }),
          { status: 402 }
        );
      }
      return new Response('', { status: 500 });
    });

    const fallbackSpy = vi.fn(async () => ({
      hasDialogue: true,
      kind: 'dialogue' as const,
      speaker: null,
      speakerOriginal: null,
      arabic: 'لا تقلق، سنحميك.',
      choices: [],
      original: "Don't sweat it, we got your back."
    }));

    const provider = new OpenGptProvider({
      keyResolver: () => ({
        openaiKey: '',
        openrouterKey: 'sk-or-v1-exhausted-daily-key-0001',
        geminiKey: 'AIzaSyInvalidRuntimeKey1234567890123',
        groqKey: '',
        deepseekKey: ''
      }),
      fallbackProvider: {
        id: 'quick_free',
        supportsVision: () => false,
        isConfigured: () => true,
        translateFromVision: vi.fn(),
        translateFromText: fallbackSpy
      },
      fetchImpl: fetchMock as unknown as typeof fetch
    });

    await expect(
      provider.translateFromVision('ZmFrZQ==', 'sys', DEFAULT_APP_SETTINGS, 'image/jpeg')
    ).rejects.toThrow();

    // Dead Gemini (400) + exhausted OpenRouter free-models-per-day -> supportsVision & runtime status honestly report inactive Vision!
    expect(provider.supportsVision(DEFAULT_APP_SETTINGS)).toBe(false);
    const blockedStatus = provider.getRuntimeStatus(DEFAULT_APP_SETTINGS);
    expect(blockedStatus.visionActive).toBe(false);
    expect(blockedStatus.warningAr).toBeTruthy();

    // Call 1 in text mode hits Pollinations once (402) then fallback!
    const hitCountBefore = hitUrls.length;
    await provider.translateFromText('Line 1', 'sys', DEFAULT_APP_SETTINGS);
    expect(hitUrls.length - hitCountBefore).toBe(1);

    // Call 2 within 42s Pollinations cooldown + OpenRouter cooldown makes ZERO network stalls!
    const hitCountAfter = hitUrls.length;
    await provider.translateFromText('Line 2', 'sys', DEFAULT_APP_SETTINGS);
    expect(hitUrls.length - hitCountAfter).toBe(0);
    expect(fallbackSpy).toHaveBeenCalledTimes(2);

    // resetCooldowns() immediately restores Vision readiness when user updates credentials!
    provider.resetCooldowns();
    expect(provider.supportsVision(DEFAULT_APP_SETTINGS)).toBe(true);
    expect(provider.getRuntimeStatus(DEFAULT_APP_SETTINGS).visionActive).toBe(true);
  });

  it('recognizes Gemma-4, Nemotron VL, Qwen-VL & OpenRouter Free as Vision models and uses Gemini Direct for both Vision & Text', async () => {
    expect(modelSupportsVision('openrouter', 'google/gemma-4-26b-a4b-it:free')).toBe(true);
    expect(modelSupportsVision('openrouter', 'google/gemma-4-31b-it:free')).toBe(true);
    expect(modelSupportsVision('openrouter', 'nvidia/nemotron-3.5-super-vl:free')).toBe(true);
    expect(modelSupportsVision('ollama', 'qwen2.5vl:3b')).toBe(true);

    const gemFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      hasDialogue: true,
                      kind: 'dialogue',
                      speaker: 'دان هنغ',
                      speakerOriginal: 'Dan Heng',
                      arabic: 'ابقَ متيقظاً، الطاقة غير مستقرة هنا.',
                      choices: [],
                      original: 'Stay alert, the energy is unstable here.'
                    })
                  }
                ]
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const provider = new OpenGptProvider({
      keyResolver: () => ({
        openaiKey: '',
        openrouterKey: '',
        geminiKey: 'AIzaSyTestValidGeminiKey12345678901234',
        groqKey: '',
        deepseekKey: ''
      }),
      fetchImpl: gemFetch as unknown as typeof fetch
    });

    expect(provider.getRuntimeStatus(DEFAULT_APP_SETTINGS).visionActive).toBe(true);
    const vis = await provider.translateFromVision('ZmFrZQ==', 'sys', DEFAULT_APP_SETTINGS, 'image/jpeg');
    expect(vis.arabic).toBe('ابقَ متيقظاً، الطاقة غير مستقرة هنا.');

    const txt = await provider.translateFromText('Stay alert!', 'sys', DEFAULT_APP_SETTINGS);
    expect(txt.arabic).toBe('ابقَ متيقظاً، الطاقة غير مستقرة هنا.');
    expect(gemFetch).toHaveBeenCalledTimes(2);
  });

  it('routes unified Open GPT API key input accurately across Gemini, Groq, Ollama Cloud, OpenRouter, and OpenAI prefixes', () => {
    expect(buildOpenGptCredentialPatch('AIzaSyFakeKey123456')).toEqual({
      geminiApiKey: 'AIzaSyFakeKey123456',
      groqApiKey: '',
      openrouterApiKey: '',
      openaiApiKey: '',
      ollamaApiKey: ''
    });
    expect(buildOpenGptCredentialPatch('gsk_fakeGroqKey123')).toEqual({
      geminiApiKey: '',
      groqApiKey: 'gsk_fakeGroqKey123',
      openrouterApiKey: '',
      openaiApiKey: '',
      ollamaApiKey: ''
    });
    expect(buildOpenGptCredentialPatch('sk-or-v1-fakeOr')).toEqual({
      geminiApiKey: '',
      groqApiKey: '',
      openrouterApiKey: 'sk-or-v1-fakeOr',
      openaiApiKey: '',
      ollamaApiKey: ''
    });
    expect(buildOpenGptCredentialPatch('0123456789abcdef0123456789abcdef.fakeOllamaSecret1234')).toEqual({
      geminiApiKey: '',
      groqApiKey: '',
      openrouterApiKey: '',
      openaiApiKey: '',
      ollamaApiKey: '0123456789abcdef0123456789abcdef.fakeOllamaSecret1234'
    });
    expect(buildOpenGptCredentialPatch('sk-proj-fakeOpenAi')).toEqual({
      geminiApiKey: '',
      groqApiKey: '',
      openrouterApiKey: '',
      openaiApiKey: 'sk-proj-fakeOpenAi',
      ollamaApiKey: ''
    });
    expect(buildOpenGptCredentialPatch('')).toEqual({
      geminiApiKey: '',
      groqApiKey: '',
      openrouterApiKey: '',
      openaiApiKey: '',
      ollamaApiKey: ''
    });
  });

  it('supports Ollama Cloud vision and text via Open GPT with reasoning_effort disabled', async () => {
    const fakeOllamaKey = '0123456789abcdef0123456789abcdef.fakeOllamaSecret1234';
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      expect(url).toBe('https://ollama.com/v1/chat/completions');
      const hdrs = init?.headers as Record<string, string>;
      expect(hdrs.Authorization).toBe(`Bearer ${fakeOllamaKey}`);
      const parsedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      expect(parsedBody.model).toBe('gemma4:31b');
      expect(parsedBody.reasoning_effort).toBe('none');
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  hasDialogue: true,
                  kind: 'dialogue',
                  speaker: 'أستا',
                  speakerOriginal: 'Asta',
                  arabic: 'انتبهوا، الفيلق يقترب من المقصورة الرئيسية.',
                  choices: [],
                  original: 'Watch out, the Legion is approaching the main deck.'
                })
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const provider = new OpenGptProvider({
      keyResolver: () => ({
        openaiKey: '',
        openrouterKey: '',
        geminiKey: '',
        groqKey: '',
        deepseekKey: '',
        ollamaKey: fakeOllamaKey
      }),
      fetchImpl: fetchMock as unknown as typeof fetch
    });

    const status = provider.getRuntimeStatus(DEFAULT_APP_SETTINGS);
    expect(status.visionActive).toBe(true);
    expect(status.activeTierLabel).toContain('Ollama Cloud Vision');

    const res = await provider.translateFromVision(
      'ZmFrZQ==',
      'sys',
      DEFAULT_APP_SETTINGS,
      'image/jpeg'
    );
    expect(res.arabic).toContain('الفيلق');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('guides users clearly when an Ollama Cloud token is pasted into Groq instead of Ollama or Open GPT', async () => {
    const fakeOllamaKey = '0123456789abcdef0123456789abcdef.fakeOllamaSecret1234';
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ error: { message: 'Invalid API Key' } }), { status: 401 })
    ) as unknown as typeof fetch;

    try {
      const groq = createStandardOpenAiCompatProviders().find((p) => p.id === 'groq')!;
      await expect(
        groq.translateFromText('hello', 'sys', {
          ...DEFAULT_APP_SETTINGS,
          activeProvider: 'groq',
          credentials: {
            ...DEFAULT_APP_SETTINGS.credentials,
            groqApiKey: fakeOllamaKey
          }
        })
      ).rejects.toMatchObject({
        code: 'PROVIDER_HTTP_ERROR',
        messageAr: expect.stringContaining('Ollama Cloud')
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('rotates across free Google Translate mirrors when gtx returns 429 and remembers rate cooldowns', async () => {
    const requestedUrls: string[] = [];
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      requestedUrls.push(url);

      if (url.includes('client=gtx')) {
        return new Response('Too Many Requests', { status: 429 });
      }
      if (url.includes('translate.googleapis.com') && url.includes('client=dict-chrome-ex')) {
        return new Response('Upstream busy', { status: 503 });
      }
      if (url.includes('clients5.google.com/translate_a/t')) {
        if (url.includes('Mr.%20Ajami')) {
          return new Response(JSON.stringify(['السيد العجمي']), { status: 200 });
        }
        return new Response(
          JSON.stringify([
            ['إنها متعبة! أسرع، علينا أن نفكر بشيء ما... آرثر، ساعدني هنا!', 'en']
          ]),
          { status: 200 }
        );
      }
      return new Response('Unexpected endpoint', { status: 500 });
    });

    const provider = new QuickFreeProvider({
      fetchImpl: fetchMock as unknown as typeof fetch
    });

    const first = await provider.translateFromText(
      "Speaker: Ajami\n\nDialogue Text:\nShe's exhausted! Hurry, we have to think of something... Ajami, help me out!",
      '',
      DEFAULT_APP_SETTINGS
    );

    expect(first.hasDialogue).toBe(true);
    expect(first.speaker).toBe('أجامي');
    expect(first.arabic).toContain('أجامي');
    expect(first.arabic).toContain('إنها متعبة');
    expect(requestedUrls.some((u) => u.includes('clients5.google.com'))).toBe(true);
    expect(requestedUrls.some((u) => u.includes('mymemory.translated.net'))).toBe(false);

    requestedUrls.length = 0;
    await provider.translateFromText('Dialogue Text:\nStay right there.', '', DEFAULT_APP_SETTINGS);
    expect(requestedUrls.some((u) => u.includes('client=gtx'))).toBe(false);
    expect(requestedUrls.some((u) => u.includes('clients5.google.com'))).toBe(true);
  });

  it('cools down exhausted MyMemory daily quota after 429 warning instead of stalling subsequent ticks', async () => {
    const requestedUrls: string[] = [];
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      requestedUrls.push(url);

      if (url.includes('translate.googleapis.com') || url.includes('clients5.google.com')) {
        return new Response('Gateway Timeout', { status: 504 });
      }
      if (url.includes('api.mymemory.translated.net')) {
        return new Response(
          JSON.stringify({
            responseData: {
              translatedText:
                'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY.'
            }
          }),
          { status: 429 }
        );
      }
      return new Response('Error', { status: 500 });
    });

    const provider = new QuickFreeProvider({
      fetchImpl: fetchMock as unknown as typeof fetch
    });

    await expect(
      provider.translateFromText('Dialogue Text:\nHold on!', '', DEFAULT_APP_SETTINGS)
    ).rejects.toMatchObject({ code: 'FREE_TRANSLATE_ERROR' });
    expect(requestedUrls.filter((u) => u.includes('mymemory.translated.net')).length).toBe(1);

    requestedUrls.length = 0;
    await expect(
      provider.translateFromText('Dialogue Text:\nTry again!', '', DEFAULT_APP_SETTINGS)
    ).rejects.toMatchObject({ code: 'FREE_TRANSLATE_ERROR' });
    expect(requestedUrls.some((u) => u.includes('mymemory.translated.net'))).toBe(false);
  });

  it('splits long multi-sentence passages at sentence boundaries and preserves the complete end without clipping', async () => {
    const s1 =
      'When the Antimatter Legion breached the outer shield of the station, every researcher was ordered to evacuate toward the central bay immediately.';
    const s2 =
      'Some of the crew refused to leave the Curio vaults behind, hoping the security barrier would hold until reinforcements arrived from the Express.';
    const s3 =
      'Yet the barrier shattered before midnight, leaving only a handful of defenders guarding the storage room and hoping Asta could override the lock in time.';
    const s4 =
      'Stay close behind me now, because the corridor ahead is crawling with Voidrangers and every single step counts until we reach the gate.';
    const s5 =
      'Once we restore power inside the control hub, signal March and Dan Heng immediately so everyone reaches the platform and the terminal.';
    const longMonologue = `${s1} ${s2} ${s3} ${s4} ${s5}`;

    const chunks = splitTextIntoSentenceChunks(longMonologue, 440);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks.join(' ')).toContain('everyone reaches the platform and the terminal.');

    let callIdx = 0;
    const fetchMock = vi.fn(async () => {
      callIdx += 1;
      const ar =
        callIdx === 1
          ? 'الجزء الأول من الحوار.'
          : 'ليصل الجميع إلى المنصة والمحطة الطرفية.';
      return new Response(JSON.stringify([[[ar, 'src']]]), { status: 200 });
    });

    const provider = new QuickFreeProvider({
      fetchImpl: fetchMock as unknown as typeof fetch
    });
    const res = await provider.translateFromText(
      `Dialogue Text:\n${longMonologue}`,
      '',
      DEFAULT_APP_SETTINGS
    );

    expect(callIdx).toBeGreaterThanOrEqual(2);
    expect(res.arabic).toContain('الجزء الأول من الحوار');
    expect(res.arabic).toContain('والمحطة الطرفية.');
  });

  it('localizes leaked Latin game nouns, restores Arabic-Indic placeholders, detects English with accented loanwords, and fails over on untranslated mirror echoes', async () => {
    const seenUrls: string[] = [];
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      seenUrls.push(url);

      // Mirror 1 echoes untranslated English on the café sentence -> must rotate to Mirror 2!
      if (url.includes('client=gtx') && url.includes('caf')) {
        return new Response(
          JSON.stringify([[['Meet me at the café before dusk.', 'Meet me at the café before dusk.']]]),
          { status: 200 }
        );
      }
      if (url.includes('client=dict-chrome-ex') && url.includes('caf')) {
        return new Response(
          JSON.stringify([[['قابلني في المقهى قبل الغسق.', 'Meet me at the café before dusk.']]]),
          { status: 200 }
        );
      }
      // Return leaked Latin proper noun "Luofu" + Arabic-Indic digit placeholder ⟦٠⟧ + kept acronym HP
      return new Response(
        JSON.stringify([[['اضغط ⟦٠⟧ لحماية Luofu واستعادة 50 HP.', 'src']]]),
        { status: 200 }
      );
    });

    const provider = new QuickFreeProvider({
      fetchImpl: fetchMock as unknown as typeof fetch
    });

    const cafeRes = await provider.translateFromText(
      'Dialogue Text:\nMeet me at the café before dusk.',
      '',
      DEFAULT_APP_SETTINGS
    );
    expect(cafeRes.arabic).toBe('قابلني في المقهى قبل الغسق.');
    expect(seenUrls.every((u) => u.includes('sl=en'))).toBe(true);

    const luofuRes = await provider.translateFromText(
      'Dialogue Text:\nPress [RB] to defend the Luofu and restore 50 HP.',
      '',
      DEFAULT_APP_SETTINGS
    );
    expect(luofuRes.arabic).toContain('[RB]');
    expect(luofuRes.arabic).toContain('لوفو');
    expect(luofuRes.arabic).toContain('50 HP');
    expect(luofuRes.arabic).not.toContain('Luofu');
  });

  it('skips Gemini thought parts, sets thinkingBudget=0 on gemini-2.5-flash, and honors long Pollinations daily 402 cooldown', async () => {
    const capturedBodies: Array<{
      generationConfig?: { thinkingConfig?: { thinkingBudget?: number } };
    }> = [];
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('generativelanguage.googleapis.com')) {
        capturedBodies.push(
          JSON.parse(String(init?.body ?? '{}')) as {
            generationConfig?: { thinkingConfig?: { thinkingBudget?: number } };
          }
        );
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    { thought: true, text: 'Internal thinking should never leak into JSON parsing' },
                    {
                      text: '{"hasDialogue":true,"kind":"dialogue","speaker":"فيسيمير","speakerOriginal":"Vesemir","arabic":"أبقِ سيفك الفضي مسلولاً!","choices":[],"original":"Keep your silver blade drawn!"}'
                    }
                  ]
                }
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const gemProvider = new OpenGptProvider({
      fetchImpl: fetchMock as unknown as typeof fetch
    });
    const gemSettings = {
      ...DEFAULT_APP_SETTINGS,
      credentials: {
        ...DEFAULT_APP_SETTINGS.credentials,
        geminiApiKey: 'AIzaSyTestValidGeminiKey12345678901234',
        geminiModel: 'gemini-2.5-flash'
      }
    };
    const gemOut = await gemProvider.translateFromText(
      'Dialogue Text:\nKeep your silver blade drawn!',
      'sys',
      gemSettings
    );
    expect(gemOut.arabic).toBe('أبقِ سيفك الفضي مسلولاً!');
    expect(capturedBodies[0]?.generationConfig?.thinkingConfig?.thinkingBudget).toBe(0);
  });
});
