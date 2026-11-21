import { describe, it, expect, vi } from 'vitest';
import {
  extractCleanGameDialogue,
  TranslationService
} from '../src/application/translationService';
import { DEFAULT_APP_SETTINGS } from '../src/shared/schemas';
import type {
  AiTranslatorPort,
  ConfigStorePort,
  LocalOcrPort,
  ScreenCapturePort
} from '../src/application/ports';
import type { AppSettings } from '../src/shared/types';

function createMocks(initialSettings?: Partial<AppSettings>) {
  let savedSettings: AppSettings = {
    ...DEFAULT_APP_SETTINGS,
    ...initialSettings
  };

  const configStore: ConfigStorePort = {
    load: vi.fn(async () => savedSettings),
    save: vi.fn(async (next) => {
      savedSettings = next;
    })
  };

  const screenCapture: ScreenCapturePort = {
    captureBitmapOnly: vi.fn(async () => ({
      width: 40,
      height: 20,
      rgbaBuffer: new Uint8Array(40 * 20 * 4).fill(120)
    })),
    captureFullFrame: vi.fn(async () => ({
      width: 40,
      height: 20,
      rgbaBuffer: new Uint8Array(40 * 20 * 4).fill(120),
      pngBase64: 'ZmFrZS1wbmc=',
      dataUrl: 'data:image/png;base64,ZmFrZS1wbmc='
    }))
  };

  const localOcr: LocalOcrPort = {
    extractText: vi.fn(async () => 'GERALT:\nHold [RB] to parry incoming strikes!')
  };

  const geminiMock: AiTranslatorPort = {
    id: 'gemini',
    supportsVision: () => true,
    isConfigured: (s) => s.credentials.geminiApiKey.trim().length > 0,
    translateFromVision: vi.fn(async () => ({
      hasDialogue: true,
      kind: 'dialogue' as const,
      speaker: 'جيرالت',
      speakerOriginal: 'Geralt',
      arabic: 'اضغط باستمرار على [RB] لصدّ الضربات القادمة!',
      choices: [],
      original: 'Hold [RB] to parry incoming strikes!'
    })),
    translateFromText: vi.fn(async () => ({
      hasDialogue: true,
      kind: 'dialogue' as const,
      speaker: 'جيرالت',
      speakerOriginal: 'Geralt',
      arabic: 'اضغط باستمرار على [RB] لصدّ الضربات القادمة!',
      choices: [],
      original: 'Hold [RB] to parry incoming strikes!'
    }))
  };

  const quickFreeMock: AiTranslatorPort = {
    id: 'quick_free',
    supportsVision: () => false,
    isConfigured: () => true,
    translateFromVision: vi.fn(async () => {
      throw new Error('Not supported');
    }),
    translateFromText: vi.fn(async () => ({
      hasDialogue: true,
      kind: 'dialogue' as const,
      speaker: 'جيرالت',
      speakerOriginal: 'GERALT',
      arabic: 'اضغط [RB] لصد الهجمات!',
      choices: [],
      original: 'Hold [RB] to parry incoming strikes!'
    }))
  };

  return {
    configStore,
    screenCapture,
    localOcr,
    providers: [geminiMock, quickFreeMock],
    geminiMock,
    quickFreeMock
  };
}

describe('TranslationService & Spatial Dialogue Extractor', () => {
  it('uses Vision AI directly when configured and formats Arabic BiDi brackets properly', async () => {
    const mocks = createMocks({
      activeProvider: 'gemini',
      credentials: {
        ...DEFAULT_APP_SETTINGS.credentials,
        geminiApiKey: 'test-gemini-key'
      }
    });

    const service = new TranslationService(
      mocks.configStore,
      mocks.screenCapture,
      mocks.localOcr,
      mocks.providers
    );
    await service.initialize();

    const result = await service.translateCurrentScreen();
    expect(result).not.toBeNull();
    expect(result?.providerUsed).toBe('gemini');
    expect(result?.speaker).toBe('جيرالت');
    expect(result?.arabicFormatted).toContain('\u2066[RB]\u2069');
    expect(mocks.screenCapture.captureFullFrame).toHaveBeenCalledWith(null, {
      includePng: false
    });
    expect(mocks.geminiMock.translateFromVision).toHaveBeenCalledTimes(1);
    expect(mocks.localOcr.extractText).not.toHaveBeenCalled();
    expect(service.getWatchLoopState()).toEqual({
      isAutoWatching: false,
      watchIntervalMs: DEFAULT_APP_SETTINGS.watchIntervalMs,
      overlayStatus: 'ready'
    });
  });

  it('automatically falls back to quick_free with local OCR when no API key is configured yet', async () => {
    const mocks = createMocks({
      activeProvider: 'gemini',
      autoFallbackToFree: true
    });

    const service = new TranslationService(
      mocks.configStore,
      mocks.screenCapture,
      mocks.localOcr,
      mocks.providers
    );
    await service.initialize();

    const result = await service.translateCurrentScreen();
    expect(result).not.toBeNull();
    expect(result?.providerUsed).toBe('quick_free');
    expect(mocks.localOcr.extractText).toHaveBeenCalledTimes(1);
    expect(mocks.quickFreeMock.translateFromText).toHaveBeenCalledTimes(1);
  });

  it('isolates bottom subtitle and choices while ignoring top FPS/quest HUD noise on full-window 1284x724 captures', () => {
    const parsed = extractCleanGameDialogue(
      {
        text: '60 FPS | GPU 64C\nQUEST: ENTER RUINS\nVESEMIR\nKeep your silver blade drawn!\n[1] Draw silver sword\n[2] Drink swallow potion',
        bitmapWidth: 1284,
        bitmapHeight: 724,
        lines: [
          { text: '60 FPS | GPU 64C', x: 18, y: 16, w: 150, h: 18 },
          { text: 'QUEST: ENTER RUINS', x: 960, y: 80, w: 240, h: 16 },
          { text: 'جاهز للترجمة', x: 400, y: 690, w: 200, h: 24 },
          { text: 'VESEMIR', x: 220, y: 560, w: 110, h: 22 },
          { text: 'Keep your silver blade drawn!', x: 220, y: 595, w: 460, h: 26 },
          { text: '[1] Draw silver sword', x: 240, y: 632, w: 300, h: 22 },
          { text: '[2] Drink swallow potion', x: 240, y: 660, w: 320, h: 22 }
        ]
      },
      'auto'
    );

    expect(parsed.speakerHint).toBe('VESEMIR');
    expect(parsed.bodyText).toBe('Keep your silver blade drawn!');
    expect(parsed.choicesHint).toEqual(['Draw silver sword', 'Drink swallow potion']);
  });

  it('waits until typewriter OCR reveals the complete sentence before translating and speaking, and clears + silences when no text remains', async () => {
    const mocks = createMocks({
      activeProvider: 'quick_free',
      captureRegion: {
        displayId: 1,
        x: 100,
        y: 500,
        width: 900,
        height: 400,
        scaleFactor: 1
      }
    });

    // Simulate progressive typewriter reveal followed by empty gameplay frame
    const frames = [
      'Hold [RB] to',
      'Hold [RB] to parry',
      'Hold [RB] to parry incoming strikes!',
      'Hold [RB] to parry incoming strikes!',
      '',
      ''
    ];
    let readIdx = 0;

    const multiPassOcr: LocalOcrPort = {
      extractText: vi.fn(async () => frames[readIdx] ?? ''),
      extractFromScreenRegion: vi.fn(async () => {
        const text = frames[Math.min(readIdx, frames.length - 1)];
        readIdx += 1;
        return {
          text,
          bitmapWidth: 900,
          bitmapHeight: 400,
          lines: text
            ? [
                { text: 'VESEMIR', x: 20, y: 12, w: 120, h: 24 },
                { text, x: 20, y: 48, w: 600, h: 28 }
              ]
            : []
        };
      })
    };

    const translateSpy = vi.fn(async (userPrompt: string) => ({
      hasDialogue: true,
      kind: 'dialogue' as const,
      speaker: 'فيسيمير',
      speakerOriginal: 'VESEMIR',
      arabic: 'اضغط [RB] لصدّ الضربات القادمة!',
      choices: [],
      original: userPrompt
    }));
    const spyProvider: AiTranslatorPort = {
      ...mocks.quickFreeMock,
      translateFromText: translateSpy
    };

    const service = new TranslationService(
      mocks.configStore,
      mocks.screenCapture,
      multiPassOcr,
      [spyProvider]
    );
    await service.initialize();

    const publishedSpy = vi.fn();
    const clearedSpy = vi.fn();
    service.onDialoguePublished(publishedSpy);
    service.onDialogueCleared(clearedSpy);

    const res = await service.translateCurrentScreen(true);
    expect(res).not.toBeNull();
    // AI must be called ONCE with the COMPLETE sentence AND speaker nameplate from top of custom region!
    expect(translateSpy).toHaveBeenCalledTimes(1);
    expect(translateSpy.mock.calls[0][0]).toContain('Speaker: VESEMIR');
    expect(translateSpy.mock.calls[0][0]).toContain('Hold [RB] to parry incoming strikes!');
    expect(publishedSpy).toHaveBeenCalledTimes(1);

    // Now dialogue disappears on screen (next reads return '') -> must clear translation & silence voice!
    const emptyRes = await service.translateCurrentScreen(true);
    expect(emptyRes).toBeNull();
    expect(translateSpy).toHaveBeenCalledTimes(1);
    expect(publishedSpy).toHaveBeenCalledTimes(1);
    expect(clearedSpy).toHaveBeenCalled();
    expect(service.getSnapshot().overlayState).toEqual({ status: 'idle', current: null });
  });

  it('ignores HUD noise, stroke hallucinations (II / ||), and AI hasDialogue:false without translating or speaking', async () => {
    const mocks = createMocks({ activeProvider: 'quick_free' });
    const noisyInputs = [
      'II\n60 FPS\nHP 100/100\n...\n|||',
      'Audio Settings'
    ];
    let idx = 0;

    const noiseOcr: LocalOcrPort = {
      extractText: vi.fn(async () => ''),
      extractStructured: vi.fn(async () => {
        const txt = noisyInputs[Math.min(idx, noisyInputs.length - 1)];
        return {
          text: txt,
          bitmapWidth: 400,
          bitmapHeight: 120,
          lines: txt.split('\n').map((t, i) => ({ text: t, x: 10, y: 10 + i * 20, w: 120, h: 16 }))
        };
      })
    };

    const aiSpy = vi.fn(async () => ({
      hasDialogue: false,
      kind: 'system' as const,
      speaker: null,
      speakerOriginal: null,
      arabic: '',
      choices: [],
      original: ''
    }));
    const silentAiProvider: AiTranslatorPort = {
      ...mocks.quickFreeMock,
      translateFromText: aiSpy
    };

    const service = new TranslationService(
      mocks.configStore,
      mocks.screenCapture,
      noiseOcr,
      [silentAiProvider]
    );
    await service.initialize();

    const publishedSpy = vi.fn();
    const clearedSpy = vi.fn();
    service.onDialoguePublished(publishedSpy);
    service.onDialogueCleared(clearedSpy);

    // Frame 1: pure HUD noise -> never even reaches AI!
    const resNoise = await service.translateCurrentScreen(false);
    expect(resNoise).toBeNull();
    expect(aiSpy).not.toHaveBeenCalled();
    expect(publishedSpy).not.toHaveBeenCalled();
    expect(service.getSnapshot().overlayState).toEqual({ status: 'idle', current: null });

    // Frame 2: non-dialogue menu label where AI returns hasDialogue:false -> no translation, no voice!
    idx = 1;
    const resNonDialogue = await service.translateCurrentScreen(false);
    expect(resNonDialogue).toBeNull();
    expect(publishedSpy).not.toHaveBeenCalled();
    expect(clearedSpy).toHaveBeenCalledTimes(2);
    expect(service.getSnapshot().overlayState).toEqual({ status: 'idle', current: null });
  });

  it('prevents repeated AI translations and repeated voice on OCR micro-jitter, transient empty blinks, and re-enables properly after a distinct line', async () => {
    const mocks = createMocks({ activeProvider: 'quick_free' });
    const sequence = [
      "Save your breath, Geralt! Calling the shots is my department now.",
      'Save your breath Geralt. CaIIing the shots is my department now', // OCR jitter (punctuation + II/ll)
      '', // transient 1-frame subtitle flicker/blink
      "Save your breath, Geralt! Calling the shots is my department now.", // same line returns after blink
      'Meet me by the harbor before midnight.', // genuinely distinct dialogue B
      "Save your breath, Geralt! Calling the shots is my department now." // returning to A after B
    ];
    let step = 0;

    const ocr: LocalOcrPort = {
      extractText: vi.fn(async () => ''),
      extractStructured: vi.fn(async () => {
        const text = sequence[step] ?? '';
        return {
          text,
          bitmapWidth: 800,
          bitmapHeight: 160,
          lines: text ? [{ text, x: 20, y: 30, w: 680, h: 28 }] : []
        };
      })
    };

    const translateSpy = vi.fn(async (userPrompt: string) => {
      if (userPrompt.includes('harbor')) {
        return {
          hasDialogue: true,
          kind: 'dialogue' as const,
          speaker: 'ينيفر',
          speakerOriginal: 'YENNEFER',
          arabic: 'ينيفر: القَني عند الميناء قبل منتصف الليل.',
          choices: [],
          original: userPrompt
        };
      }
      return {
        hasDialogue: true,
        kind: 'dialogue' as const,
        speaker: 'ينيفر',
        speakerOriginal: 'YENNEFER',
        arabic: 'ينيفر: وفّر أنفاسك يا جيرالت، فزمام الأمر بيدي الآن.',
        choices: [],
        original: userPrompt
      };
    });

    const spyProvider: AiTranslatorPort = {
      ...mocks.quickFreeMock,
      translateFromText: translateSpy
    };

    const service = new TranslationService(
      mocks.configStore,
      mocks.screenCapture,
      ocr,
      [spyProvider]
    );
    await service.initialize();

    const publishedSpy = vi.fn();
    const clearedSpy = vi.fn();
    service.onDialoguePublished(publishedSpy);
    service.onDialogueCleared(clearedSpy);

    // 1. Line A translates once, speaks once, strips duplicated speaker prefix from body
    step = 0;
    const res1 = await service.translateCurrentScreen(true);
    expect(res1?.arabicRaw).toBe('وفّر أنفاسك يا جيرالت، فزمام الأمر بيدي الآن.');
    expect(translateSpy).toHaveBeenCalledTimes(1);
    expect(publishedSpy).toHaveBeenCalledTimes(1);
    expect(service.getSnapshot().history).toHaveLength(1);

    // 2. OCR jitter on Line A -> zero AI call, zero repeat voice, zero history duplicate
    step = 1;
    const resJitter = await service.translateCurrentScreen(true);
    expect(resJitter?.arabicRaw).toBe('وفّر أنفاسك يا جيرالت، فزمام الأمر بيدي الآن.');
    expect(translateSpy).toHaveBeenCalledTimes(1);
    expect(publishedSpy).toHaveBeenCalledTimes(1);
    expect(service.getSnapshot().history).toHaveLength(1);

    // 3. Transient empty frame clears overlay -> then exact same Line A returns -> restores UI silently without speaking or re-translating!
    step = 2;
    const resBlinkEmpty = await service.translateCurrentScreen(true);
    expect(resBlinkEmpty).toBeNull();
    expect(clearedSpy).toHaveBeenCalledTimes(1);

    step = 3;
    const resAfterBlink = await service.translateCurrentScreen(true);
    expect(resAfterBlink?.arabicRaw).toBe('وفّر أنفاسك يا جيرالت، فزمام الأمر بيدي الآن.');
    expect(service.getSnapshot().overlayState.status).toBe('ready');
    expect(translateSpy).toHaveBeenCalledTimes(1);
    expect(publishedSpy).toHaveBeenCalledTimes(1);
    expect(service.getSnapshot().history).toHaveLength(1);

    // 4. Genuine new Dialogue B triggers new translation + new voice
    step = 4;
    const resB = await service.translateCurrentScreen(true);
    expect(resB?.arabicRaw).toBe('القَني عند الميناء قبل منتصف الليل.');
    expect(translateSpy).toHaveBeenCalledTimes(2);
    expect(publishedSpy).toHaveBeenCalledTimes(2);
    expect(service.getSnapshot().history).toHaveLength(2);

    // 5. Returning to Line A AFTER Line B uses instant cache (0 extra AI calls) and speaks cleanly again
    step = 5;
    const resReturnA = await service.translateCurrentScreen(true);
    expect(resReturnA?.fromCache).toBe(true);
    expect(translateSpy).toHaveBeenCalledTimes(2);
    expect(publishedSpy).toHaveBeenCalledTimes(3);
    expect(service.getSnapshot().history).toHaveLength(2);
  });

  it('rejoins soft-hyphenated OCR line wraps and extracts [SPEAKER]: prefixes cleanly', () => {
    const parsed = extractCleanGameDialogue(
      '[VESEMIR]: Stay sharp, we are sit-\nting ducks out here!',
      'en-US',
      false
    );
    expect(parsed.speakerHint).toBe('VESEMIR');
    expect(parsed.bodyText).toBe('Stay sharp, we are sitting ducks out here!');
  });

  it('does not cache emergency isFallback output into DialogueContextMemory so AI recovers cleanly later', async () => {
    const mocks = createMocks({
      activeProvider: 'quick_free',
      watchIntervalMs: 180
    });

    let useFallback = true;
    const lineA = 'VESEMIR:\nHold your nerve until dawn breaks.';
    const lineB = 'GERALT:\nI hear something in the fog.';
    let currentLine = lineA;

    mocks.localOcr.extractText = vi.fn(async () => currentLine);
    mocks.quickFreeMock.translateFromText = vi.fn(async () =>
      useFallback
        ? {
            hasDialogue: true,
            kind: 'dialogue' as const,
            speaker: 'فيزيمير',
            speakerOriginal: 'VESEMIR',
            arabic: 'تمالك أعصابك (ترجمة طوارئ مؤقتة)',
            choices: [],
            original: 'Hold your nerve until dawn breaks.',
            isFallback: true
          }
        : {
            hasDialogue: true,
            kind: 'dialogue' as const,
            speaker: 'فيزيمير',
            speakerOriginal: 'VESEMIR',
            arabic: 'اثبت على أعصابك حتى ينبلج الفجر.',
            choices: [],
            original: 'Hold your nerve until dawn breaks.'
          }
    );

    const service = new TranslationService(
      mocks.configStore,
      mocks.screenCapture,
      mocks.localOcr,
      mocks.providers
    );
    await service.initialize();

    const first = await service.translateCurrentScreen(false);
    expect(first?.arabicRaw).toContain('طوارئ');
    expect(first?.providerUsed).toBe('quick_free');

    // Switch scene to line B so previous active line clears cleanly, then return to line A with AI restored
    useFallback = false;
    currentLine = lineB;
    mocks.quickFreeMock.translateFromText = vi.fn(async (prompt: string) =>
      prompt.includes('fog')
        ? {
            hasDialogue: true,
            kind: 'dialogue' as const,
            speaker: 'جيرالت',
            speakerOriginal: 'GERALT',
            arabic: 'أسمع شيئاً يتحرك وسط الضباب.',
            choices: [],
            original: 'I hear something in the fog.'
          }
        : {
            hasDialogue: true,
            kind: 'dialogue' as const,
            speaker: 'فيزيمير',
            speakerOriginal: 'VESEMIR',
            arabic: 'اثبت على أعصابك حتى ينبلج الفجر.',
            choices: [],
            original: 'Hold your nerve until dawn breaks.'
          }
    );

    await service.translateCurrentScreen(false);
    currentLine = lineA;
    const recovered = await service.translateCurrentScreen(false);
    expect(recovered?.fromCache).toBe(false);
    expect(recovered?.arabicRaw).toBe('اثبت على أعصابك حتى ينبلج الفجر.');
  });

  it('discards stale in-flight Vision results cleanly when auto-watch pauses or context resets, and blocks meta-refusals in Text mode', async () => {
    const mocks = createMocks({
      activeProvider: 'gemini',
      credentials: {
        ...DEFAULT_APP_SETTINGS.credentials,
        geminiApiKey: 'test-gemini-key'
      }
    });

    type VisionReturn = Awaited<ReturnType<AiTranslatorPort['translateFromVision']>>;
    const visionResolvers: Array<(val: VisionReturn) => void> = [];
    mocks.geminiMock.translateFromVision = vi.fn(
      () =>
        new Promise<VisionReturn>((resolve) => {
          visionResolvers.push(resolve);
        })
    );

    const service = new TranslationService(
      mocks.configStore,
      mocks.screenCapture,
      mocks.localOcr,
      mocks.providers
    );
    await service.initialize();

    const publishedSpy = vi.fn();
    service.onDialoguePublished(publishedSpy);

    // Case A: Auto-watch pauses mid-flight -> late Vision result must be ignored cleanly
    service.setAutoWatchingState(true);
    const inFlightAuto = service.translateCurrentScreen(true);
    await Promise.resolve();
    await Promise.resolve();
    service.setAutoWatchingState(false);

    expect(service.getSnapshot().overlayState.status).toBe('idle');
    visionResolvers[0]?.({
      hasDialogue: true,
      kind: 'dialogue',
      speaker: 'جيرالت',
      speakerOriginal: 'Geralt',
      arabic: 'لن تنجو بهذه السهولة.',
      choices: [],
      original: 'You will not survive this easily.'
    });
    const staleAutoResult = await inFlightAuto;
    expect(staleAutoResult).toBeNull();
    expect(publishedSpy).not.toHaveBeenCalled();

    // Case B: clearContextMemory() fires mid-flight -> late Vision result is discarded
    const inFlightManual = service.translateCurrentScreen(false);
    await Promise.resolve();
    await Promise.resolve();
    service.clearContextMemory();

    visionResolvers[1]?.({
      hasDialogue: true,
      kind: 'dialogue',
      speaker: 'جيرالت',
      speakerOriginal: 'Geralt',
      arabic: 'استعد للمعركة!',
      choices: [],
      original: 'Prepare for battle!'
    });
    const staleManualResult = await inFlightManual;
    expect(staleManualResult).toBeNull();
    expect(publishedSpy).not.toHaveBeenCalled();
    expect(service.getSnapshot().overlayState.status).toBe('idle');

    // Case C: Text fallback meta-refusal ("لا يوجد حوار") is blocked uniformly at post-AI gate
    await service.updateSettings({ activeProvider: 'quick_free' });
    mocks.quickFreeMock.translateFromText = vi.fn(async () => ({
      hasDialogue: true,
      kind: 'dialogue' as const,
      speaker: null,
      speakerOriginal: null,
      arabic: 'لا يوجد حوار في هذه اللقطة.',
      choices: [],
      original: 'Hold [RB] to parry incoming strikes!'
    }));

    const textRefusalRes = await service.translateCurrentScreen(false);
    expect(textRefusalRes).toBeNull();
    expect(service.getSnapshot().overlayState.current).toBeNull();
  });

  it('coerces legacy darija to Fusha and gracefully falls back from exhausted AI Vision onto OCR+Text without crashing', async () => {
    const mocks = createMocks({
      activeProvider: 'gemini',
      arabicStyle: 'moroccan_darija',
      autoFallbackToFree: true,
      credentials: {
        ...DEFAULT_APP_SETTINGS.credentials,
        geminiApiKey: 'test-key'
      }
    });

    mocks.geminiMock.translateFromVision = vi.fn(async () => {
      throw new Error('429 rate limited');
    });

    const service = new TranslationService(
      mocks.configStore,
      mocks.screenCapture,
      mocks.localOcr,
      mocks.providers
    );
    await service.initialize();
    expect(service.getSettings().arabicStyle).toBe('cinematic_fusha');

    await service.updateSettings({ arabicStyle: 'moroccan_darija' });
    expect(service.getSettings().arabicStyle).toBe('cinematic_fusha');

    const res = await service.translateCurrentScreen(false);
    expect(res).not.toBeNull();
    expect(res?.arabicRaw).toContain('اضغط باستمرار');
    expect(mocks.geminiMock.translateFromVision).toHaveBeenCalledTimes(1);
    expect(mocks.localOcr.extractText).toHaveBeenCalledTimes(1);
    expect(mocks.geminiMock.translateFromText).toHaveBeenCalledTimes(1);

    // Subsequent call within Vision cooldown skips broken Vision directly into OCR+Text
    await service.updateSettings({ gameGenre: 'action_scifi' });
    mocks.localOcr.extractText = vi.fn(async () => 'ELLIE:\nKeep your head down!');
    await service.translateCurrentScreen(false);
    expect(mocks.geminiMock.translateFromVision).toHaveBeenCalledTimes(1);
    expect(mocks.geminiMock.translateFromText).toHaveBeenCalledTimes(2);
  });

  it('waits for Vision typewriter pixels to settle on motion ceiling, suppresses >25s re-speaks even on AI rewording & speaker delta, and ignores Star Rail HUD chrome', async () => {
    // 1. Star Rail pure exploration HUD (top quest + corner controls) with NO lower subtitle -> zero triggers!
    const starRailHudOnly = extractCleanGameDialogue(
      {
        text: 'Auto | Log | Hide | Skip\nUID: 701234567\nQUEST: SPEAK TO HIMEKO\n[Space] Continue',
        bitmapWidth: 1920,
        bitmapHeight: 1080,
        lines: [
          { text: 'Auto | Log | Hide | Skip', x: 1620, y: 36, w: 250, h: 26 },
          { text: 'QUEST: SPEAK TO HIMEKO', x: 48, y: 180, w: 320, h: 28 },
          { text: 'UID: 701234567', x: 42, y: 1035, w: 180, h: 22 },
          { text: '[Space] Continue', x: 860, y: 980, w: 200, h: 24 }
        ]
      },
      'en-US',
      true
    );
    expect(starRailHudOnly.bodyText).toBe('');
    expect(starRailHudOnly.choicesHint).toEqual([]);

    // 2. Vision typewriter ceiling wait + >25s uninterrupted pause without re-speaking despite AI rewording & speaker variance
    vi.useFakeTimers();
    try {
      let fillIdx = 0;
      const fillValues = [20, 40, 75, 110, 145, 180, 215, 215, 215, 215];
      const makeBox = (val: number) => {
        const buf = new Uint8Array(64 * 24 * 4);
        for (let i = 0; i < buf.length; i += 4) {
          buf[i] = val;
          buf[i + 1] = val;
          buf[i + 2] = val;
          buf[i + 3] = 255;
        }
        return buf;
      };

      const mocks = createMocks({
        activeProvider: 'gemini',
        credentials: {
          ...DEFAULT_APP_SETTINGS.credentials,
          geminiApiKey: 'test-gemini-key'
        }
      });

      mocks.screenCapture.captureBitmapOnly = vi.fn(async () => {
        const val = fillValues[Math.min(fillIdx++, fillValues.length - 1)];
        return { width: 64, height: 24, rgbaBuffer: makeBox(val) };
      });
      mocks.screenCapture.captureFullFrame = vi.fn(async () => ({
        width: 64,
        height: 24,
        rgbaBuffer: makeBox(215),
        pngBase64: 'ZmFrZS1wbmc=',
        dataUrl: 'data:image/png;base64,ZmFrZS1wbmc='
      }));

      let visionCall = 0;
      mocks.geminiMock.translateFromVision = vi.fn(async () => {
        visionCall += 1;
        return {
          hasDialogue: true,
          kind: 'dialogue' as const,
          speaker: visionCall === 1 ? 'مارتش سيفنث' : 'مارتش',
          speakerOriginal: visionCall === 1 ? 'March 7th' : 'March',
          arabic:
            visionCall === 1
              ? 'انتظر! إن كانت كافكا تريد منا العثور على ستيلارون، فما الذي تخفيه؟'
              : 'تمهّل! إذا أرادت كافكا أن نجد ستيلارون، فما سرها الآخر؟',
          choices: [],
          original: 'Wait! If Kafka wanted us to find the Stellaron, what else is she hiding?'
        };
      });

      const service = new TranslationService(
        mocks.configStore,
        mocks.screenCapture,
        mocks.localOcr,
        mocks.providers
      );
      await service.initialize();
      service.setAutoWatchingState(true);

      const publishedSpy = vi.fn();
      service.onDialoguePublished(publishedSpy);

      // Drive 5 stabilizing ticks, then 6th hits ceiling -> pollAutoWatchTick waits for typewriter settle inside translateCurrentScreen!
      for (let t = 0; t < 5; t++) {
        await service.pollAutoWatchTick();
        expect(mocks.geminiMock.translateFromVision).not.toHaveBeenCalled();
      }

      const triggerPromise = service.pollAutoWatchTick();
      await vi.runAllTimersAsync();
      await triggerPromise;

      expect(mocks.geminiMock.translateFromVision).toHaveBeenCalledTimes(1);
      expect(publishedSpy).toHaveBeenCalledTimes(1);

      // Advance >26s past old 20s limit, simulate background pixel shift forcing another Vision trigger with AI rewording & speaker delta
      vi.advanceTimersByTime(26_000);
      await service.translateCurrentScreen(true);

      // Same uninterrupted English sentence MUST NEVER trigger duplicate voice!
      expect(publishedSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('prevents infinite re-translation ping-pong and stabilizing dot blink when Auto-Watch scans noisy OCR over moving 3D frames', async () => {
    const mocks = createMocks({
      activeProvider: 'open_gpt',
      autoFallbackToFree: true,
      captureRegion: { displayId: 1, x: 200, y: 800, width: 1400, height: 220, scaleFactor: 1 }
    });

    const frames = [
      "Wait... are you sure the Stellaron won't explode here?",
      "Wait... are you sure the Stellaron won't explode here?",
      "Wait... are you sure the Stellaron",
      "Wait.. are ycu sure the Stellaron won't explode here",
      "",
      "Wait... are you sure the Stellaron won't explode here?"
    ];
    let frameIdx = 0;

    const multiPassOcr: LocalOcrPort = {
      extractText: vi.fn(async () => frames[frameIdx] ?? ''),
      extractFromScreenRegion: vi.fn(async () => {
        const text = frames[Math.min(frameIdx, frames.length - 1)];
        return {
          text,
          bitmapWidth: 1400,
          bitmapHeight: 220,
          lines: text ? [{ text, x: 30, y: 40, w: 900, h: 30 }] : []
        };
      })
    };

    const translateSpy = vi.fn(async (promptText: string) => ({
      hasDialogue: true,
      kind: 'dialogue' as const,
      speaker: 'مارتش سيفنث',
      speakerOriginal: 'March 7th',
      arabic: 'انتظر... هل أنت متأكد أن ستيلارون لن ينفجر هنا؟',
      choices: [],
      original: promptText,
      isFallback: true
    }));

    const openGptMock: AiTranslatorPort = {
      id: 'open_gpt',
      supportsVision: () => false,
      isConfigured: () => true,
      translateFromVision: vi.fn(),
      translateFromText: translateSpy
    };

    let bgVal = 40;
    mocks.screenCapture.captureBitmapOnly = vi.fn(async () => {
      bgVal = (bgVal + 37) % 220;
      return { width: 40, height: 20, rgbaBuffer: new Uint8Array(40 * 20 * 4).fill(bgVal) };
    });

    const service = new TranslationService(
      mocks.configStore,
      mocks.screenCapture,
      multiPassOcr,
      [openGptMock]
    );
    await service.initialize();
    service.setAutoWatchingState(true);

    const publishedSpy = vi.fn();
    service.onDialoguePublished(publishedSpy);

    // 1. Clean initial translation
    const first = await service.translateCurrentScreen(true);
    expect(first?.arabicRaw).toBe('انتظر... هل أنت متأكد أن ستيلارون لن ينفجر هنا؟');
    expect(translateSpy).toHaveBeenCalledTimes(1);

    // 2. Background motion while active sentence is shown must NEVER flip UI status to 'stabilizing'
    const tickRes = await service.pollAutoWatchTick();
    expect(tickRes).toBe(false);
    expect(service.getWatchLoopState().overlayStatus).toBe('ready');

    // 3. Truncated / wobbled OCR frames + fallback cache hit after blink must NOT re-translate or re-speak!
    frameIdx = 2;
    const partialRes = await service.translateCurrentScreen(true);
    expect(partialRes?.id).toBe(first?.id);

    frameIdx = 3;
    const typoRes = await service.translateCurrentScreen(true);
    expect(typoRes?.id).toBe(first?.id);

    frameIdx = 4;
    await service.translateCurrentScreen(true);
    frameIdx = 5;
    const blinkBack = await service.translateCurrentScreen(true);
    expect(blinkBack?.arabicRaw).toBe(first?.arabicRaw);

    expect(translateSpy).toHaveBeenCalledTimes(1);
    expect(publishedSpy).toHaveBeenCalledTimes(1);
  });

  it('honors autoFallbackToFree during OCR text pass after Vision enters cooldown instead of crashing with auth error', async () => {
    const mocks = createMocks({
      activeProvider: 'gemini',
      autoFallbackToFree: true,
      credentials: {
        ...DEFAULT_APP_SETTINGS.credentials,
        geminiApiKey: 'invalid-key'
      }
    });

    mocks.geminiMock.translateFromVision = vi.fn(async () => {
      throw new Error('401 Invalid API Key');
    });
    mocks.geminiMock.translateFromText = vi.fn(async () => {
      throw new Error('401 Invalid API Key');
    });

    const service = new TranslationService(
      mocks.configStore,
      mocks.screenCapture,
      mocks.localOcr,
      mocks.providers
    );
    await service.initialize();

    const first = await service.translateCurrentScreen(false);
    expect(first?.providerUsed).toBe('quick_free');

    // Second capture runs inside the 90s Vision cooldown (`runOcrPass`): must still fall back cleanly!
    mocks.localOcr.extractText = vi.fn(async () => 'GERALT:\nStay alert near the gate!');
    const second = await service.translateCurrentScreen(false);
    expect(second?.providerUsed).toBe('quick_free');
    expect(mocks.quickFreeMock.translateFromText).toHaveBeenCalledTimes(2);
  });

  it('keeps wrapped sentence ending words (close./back.) and completes extended multi-clause sentences despite opening OCR wobble', async () => {
    const wrappedClose = extractCleanGameDialogue(
      {
        text: "Whatever happens inside the vault, don't get too\nclose.",
        bitmapWidth: 1400,
        bitmapHeight: 220,
        lines: [
          { text: "Whatever happens inside the vault, don't get too", x: 60, y: 40, w: 980, h: 32 },
          { text: 'close.', x: 650, y: 86, w: 90, h: 32 }
        ]
      },
      'en-US',
      false
    );
    expect(wrappedClose.bodyText).toBe("Whatever happens inside the vault, don't get too close.");

    const wrappedBack = extractCleanGameDialogue(
      "Hold the perimeter and wait until the vanguard squad comes\nback.",
      'en-US',
      false
    );
    expect(wrappedBack.bodyText).toBe(
      'Hold the perimeter and wait until the vanguard squad comes back.'
    );

    // Mid-sentence (>48 chars, no terminal punctuation) pauses across frames: must wait AND never block extended ending on OCR opening fix
    const frames = [
      'Whatever happens inside that sealed chamber, please remember',
      'Whatever happens inside that sealed chamber, please remember',
      'Whatever happens inside that sealed chamber, please remember to bring the key!',
      'Whatever happens inside that sealed chamber, please remember to bring the key!'
    ];
    let idx = 0;
    const multiPassOcr: LocalOcrPort = {
      extractText: vi.fn(async () => frames[idx] ?? ''),
      extractFromScreenRegion: vi.fn(async () => {
        const text = frames[Math.min(idx, frames.length - 1)];
        idx += 1;
        return {
          text,
          bitmapWidth: 1400,
          bitmapHeight: 220,
          lines: [{ text, x: 40, y: 40, w: 1200, h: 32 }]
        };
      })
    };

    const mocks = createMocks({
      activeProvider: 'quick_free',
      captureRegion: { displayId: 1, x: 200, y: 800, width: 1400, height: 220, scaleFactor: 1 }
    });
    const spyProvider: AiTranslatorPort = {
      ...mocks.quickFreeMock,
      translateFromText: vi.fn(async (prompt: string) => ({
        hasDialogue: true,
        kind: 'dialogue' as const,
        speaker: null,
        speakerOriginal: null,
        arabic: prompt.includes('bring the key')
          ? 'مهما حدث داخل تلك الحجرة المغلقة، تذكّر أن تحضر المفتاح!'
          : 'مهما حدث داخل تلك الحجرة المغلقة، تذكّر',
        choices: [],
        original: prompt
      }))
    };

    const service = new TranslationService(
      mocks.configStore,
      mocks.screenCapture,
      multiPassOcr,
      [spyProvider]
    );
    await service.initialize();

    const firstPass = await service.translateCurrentScreen(true);
    expect(firstPass?.arabicRaw).toContain('أن تحضر المفتاح!');
    expect(spyProvider.translateFromText).toHaveBeenCalledTimes(1);
  });
});
