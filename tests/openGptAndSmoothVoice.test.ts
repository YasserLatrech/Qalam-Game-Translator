import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parseAiStructuredResponse } from '../src/domain/arabicFormatter';
import { buildLocalizationSystemPrompt } from '../src/domain/promptBuilder';
import { OpenGptProvider } from '../src/infrastructure/providers/openGptProvider';
import { JsonConfigStore } from '../src/infrastructure/storage/jsonConfigStore';
import {
  prepareArabicSpeechText,
  splitArabicIntoSmoothClauses
} from '../src/infrastructure/tts/arabicNeuralTts';
import { DEFAULT_APP_SETTINGS } from '../src/shared/schemas';

describe('Open GPT Localization Engine & Smooth Voice Pipeline', () => {
  it('uses fast Gemini 2.5 Flash via OpenRouter with compact max_tokens when an Open Key is resolved', async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const parsedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      expect(parsedBody.model).toBe('google/gemini-2.5-flash');
      expect(parsedBody.max_tokens).toBe(300);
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
});
