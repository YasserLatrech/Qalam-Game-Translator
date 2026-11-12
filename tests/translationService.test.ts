import { describe, it, expect, vi } from 'vitest';
import { TranslationService } from '../src/application/translationService';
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

describe('TranslationService', () => {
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
});
