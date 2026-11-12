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
    expect(mocks.geminiMock.translateFromVision).toHaveBeenCalledTimes(1);
    expect(mocks.localOcr.extractText).not.toHaveBeenCalled();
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
});
