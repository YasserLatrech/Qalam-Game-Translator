import { app, globalShortcut, ipcMain } from 'electron';
import path from 'node:path';
import { AppError } from '../application/ports';
import { TranslationService } from '../application/translationService';
import { ElectronScreenCapture } from '../infrastructure/capture/electronScreenCapture';
import { WindowsNativeOcr } from '../infrastructure/ocr/windowsNativeOcr';
import { GeminiProvider } from '../infrastructure/providers/geminiProvider';
import { createStandardOpenAiCompatProviders } from '../infrastructure/providers/openaiCompatProvider';
import { QuickFreeProvider } from '../infrastructure/providers/quickFreeProvider';
import { JsonConfigStore } from '../infrastructure/storage/jsonConfigStore';
import {
  ArabicNeuralTts,
  prepareArabicSpeechText
} from '../infrastructure/tts/arabicNeuralTts';
import type {
  ApiResponse,
  AppSettings,
  CaptureRegion,
  SampleSceneInput,
  VoiceAudioPayload
} from '../shared/types';
import { WindowManager } from './windows';

// Force synchronous DXGI/GDI screen capture on Windows instead of Chromium's async WGC
// thumbnail capturer, which can return 0x0 or blank black frames on single-shot grabs.
app.commandLine.appendSwitch(
  'disable-features',
  'AllowWgcScreenCapturer,AllowWgcWindowCapturer,AllowWgcDesktopCapturer,AllowWgcZeroHz'
);
// Allow instant TTS playback in ControlDeck even when triggered via global hotkeys while minimized.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let service: TranslationService | null = null;
let windowManager: WindowManager | null = null;
let screenCapture: ElectronScreenCapture | null = null;
let nativeOcr: WindowsNativeOcr | null = null;
let ttsEngine: ArabicNeuralTts | null = null;
let watchTimer: NodeJS.Timeout | null = null;
let speechSeq = 0;

function toErrorResponse(err: unknown): { code: string; message: string } {
  if (err instanceof AppError) {
    return { code: err.code, message: `${err.messageAr} (${err.message})` };
  }
  if (err instanceof Error) {
    return { code: 'INTERNAL_ERROR', message: err.message };
  }
  return { code: 'UNKNOWN_ERROR', message: 'حدث خطأ غير متوقع' };
}

function stopActiveSpeech(): void {
  speechSeq += 1;
  windowManager?.sendToDeck('qalam:tts-stop');
}

async function speakArabicLine(
  utteranceId: string,
  rawText: string,
  settings: AppSettings
): Promise<boolean> {
  if (!ttsEngine || !windowManager) return false;
  const cleaned = rawText.trim();
  if (!cleaned) return false;

  const seq = ++speechSeq;
  const audioBase64 = await ttsEngine.synthesizeBase64Mp3(cleaned, settings.voice);
  if (!audioBase64 || seq !== speechSeq) {
    return false;
  }

  const payload: VoiceAudioPayload = {
    id: utteranceId,
    audioBase64,
    volume: settings.voice.volume
  };
  windowManager.sendToDeck('qalam:tts-speak', payload);
  return true;
}

function restartWatchLoop(): void {
  if (watchTimer) {
    clearInterval(watchTimer);
    watchTimer = null;
  }
  if (!service) return;

  const snap = service.getSnapshot();
  if (!snap.isAutoWatching) return;

  const interval = Math.max(250, snap.settings.watchIntervalMs);
  watchTimer = setInterval(() => {
    void service?.pollAutoWatchTick();
  }, interval);
}

function registerGlobalHotkeys(settings: AppSettings): void {
  globalShortcut.unregisterAll();

  const tryReg = (accel: string, fn: () => void) => {
    const trimmed = accel.trim();
    if (!trimmed) return;
    try {
      globalShortcut.register(trimmed, fn);
    } catch {
      // Ignore invalid hotkey syntax without crashing
    }
  };

  tryReg(settings.hotkeys.translateOnce, () => {
    void service?.translateCurrentScreen().catch(() => undefined);
  });

  tryReg(settings.hotkeys.toggleAutoWatch, () => {
    if (!service) return;
    const next = !service.getSnapshot().isAutoWatching;
    service.setAutoWatchingState(next);
    restartWatchLoop();
    if (next) {
      void service.translateCurrentScreen().catch(() => undefined);
    }
  });

  tryReg(settings.hotkeys.selectRegion, () => {
    windowManager?.openRegionSelectorWindow();
  });

  tryReg(settings.hotkeys.toggleOverlayLock, () => {
    if (!service || !windowManager) return;
    const nextLocked = !service.getSettings().overlayLocked;
    void service.updateSettings({ overlayLocked: nextLocked }).then((updated) => {
      windowManager?.applyOverlaySettings(updated);
    });
  });

  tryReg(settings.hotkeys.toggleOverlayVisible, () => {
    if (!service || !windowManager) return;
    const nextVis = !service.getSettings().overlayVisible;
    void service.updateSettings({ overlayVisible: nextVis }).then((updated) => {
      windowManager?.applyOverlaySettings(updated);
    });
  });

  tryReg(settings.hotkeys.toggleVoice, () => {
    if (!service) return;
    const currVoice = service.getSettings().voice;
    const nextEnabled = !currVoice.enabled;
    if (!nextEnabled) {
      stopActiveSpeech();
    }
    void service.updateSettings({
      voice: { ...currVoice, enabled: nextEnabled }
    });
  });

  tryReg('Alt+D', () => {
    windowManager?.createControlDeckWindow(service?.getSettings().appearance.uiZoom);
  });
}

function wireIpcHandlers(): void {
  ipcMain.handle('qalam:get-snapshot', () => {
    if (!service) throw new Error('Service not initialized');
    return service.getSnapshot();
  });

  ipcMain.handle(
    'qalam:update-settings',
    async (_e, patch: Partial<AppSettings>): Promise<ApiResponse<AppSettings>> => {
      try {
        if (!service || !windowManager) throw new Error('Not ready');
        const updated = await service.updateSettings(patch);
        windowManager.applyOverlaySettings(updated);
        if (patch.appearance?.uiZoom !== undefined) {
          windowManager.applyUiZoom(updated.appearance.uiZoom);
        }
        if (patch.voice?.enabled === false) {
          stopActiveSpeech();
        }
        if (patch.hotkeys) {
          registerGlobalHotkeys(updated);
        }
        if (patch.watchIntervalMs !== undefined) {
          restartWatchLoop();
        }
        return { success: true, data: updated };
      } catch (err) {
        return { success: false, error: toErrorResponse(err) };
      }
    }
  );

  ipcMain.handle('qalam:translate-now', async () => {
    try {
      if (!service || !screenCapture || !windowManager) throw new Error('Not ready');
      // Cloak ControlDeck briefly during pixel grab so Qalam captures the game behind it
      screenCapture.setManualCloakHook(() =>
        windowManager!.temporarilyCloakDeckForCapture()
      );
      try {
        const res = await service.translateCurrentScreen(false);
        return { success: true, data: res };
      } finally {
        screenCapture.setManualCloakHook(null);
      }
    } catch (err) {
      return { success: false, error: toErrorResponse(err) };
    }
  });

  ipcMain.handle('qalam:toggle-auto-watch', (): ApiResponse<boolean> => {
    try {
      if (!service) throw new Error('Not ready');
      const next = !service.getSnapshot().isAutoWatching;
      service.setAutoWatchingState(next);
      restartWatchLoop();
      return { success: true, data: next };
    } catch (err) {
      return { success: false, error: toErrorResponse(err) };
    }
  });

  ipcMain.handle('qalam:open-region-selector', (): ApiResponse<boolean> => {
    try {
      windowManager?.openRegionSelectorWindow();
      return { success: true, data: true };
    } catch (err) {
      return { success: false, error: toErrorResponse(err) };
    }
  });

  ipcMain.handle(
    'qalam:submit-region',
    async (_e, region: CaptureRegion | null): Promise<ApiResponse<CaptureRegion | null>> => {
      try {
        windowManager?.closeRegionSelectorWindow(Boolean(region));
        if (!service || !windowManager) throw new Error('Not ready');
        if (region) {
          const updated = await service.updateSettings({
            captureRegion: region,
            overlayVisible: true
          });
          windowManager.applyOverlaySettings(updated);
          // Automatically enable Auto-Watch & run immediate translation so gameplay translates live!
          service.setAutoWatchingState(true);
          restartWatchLoop();
          setTimeout(() => {
            void service?.translateCurrentScreen(false).catch(() => undefined);
          }, 160);
        }
        return { success: true, data: region };
      } catch (err) {
        return { success: false, error: toErrorResponse(err) };
      }
    }
  );

  ipcMain.handle('qalam:toggle-overlay-lock', async (): Promise<ApiResponse<boolean>> => {
    try {
      if (!service || !windowManager) throw new Error('Not ready');
      const nextLocked = !service.getSettings().overlayLocked;
      const updated = await service.updateSettings({ overlayLocked: nextLocked });
      windowManager.applyOverlaySettings(updated);
      return { success: true, data: nextLocked };
    } catch (err) {
      return { success: false, error: toErrorResponse(err) };
    }
  });

  ipcMain.handle('qalam:toggle-overlay-visibility', async (): Promise<ApiResponse<boolean>> => {
    try {
      if (!service || !windowManager) throw new Error('Not ready');
      const nextVis = !service.getSettings().overlayVisible;
      const updated = await service.updateSettings({ overlayVisible: nextVis });
      windowManager.applyOverlaySettings(updated);
      return { success: true, data: nextVis };
    } catch (err) {
      return { success: false, error: toErrorResponse(err) };
    }
  });

  ipcMain.handle('qalam:clear-memory', (): ApiResponse<boolean> => {
    try {
      stopActiveSpeech();
      service?.clearContextMemory();
      return { success: true, data: true };
    } catch (err) {
      return { success: false, error: toErrorResponse(err) };
    }
  });

  ipcMain.handle('qalam:run-sample', async (_e, sample: SampleSceneInput) => {
    try {
      if (!service) throw new Error('Not ready');
      const res = await service.runSampleScene(sample);
      return { success: true, data: res };
    } catch (err) {
      return { success: false, error: toErrorResponse(err) };
    }
  });

  ipcMain.handle('qalam:test-provider', async () => {
    try {
      if (!service) throw new Error('Not ready');
      const res = await service.testActiveProvider();
      return { success: true, data: res };
    } catch (err) {
      return { success: false, error: toErrorResponse(err) };
    }
  });

  ipcMain.handle(
    'qalam:preview-voice',
    async (_e, sampleText?: string): Promise<ApiResponse<boolean>> => {
      try {
        if (!service) throw new Error('Not ready');
        const settings = service.getSettings();
        const defaultSample =
          settings.arabicStyle === 'moroccan_darija'
            ? 'مرحباً بيك فقلم! دابا غادي نقرا ليك حوارات اللعبة بصوت واضح ومرتاح.'
            : 'أهلاً بك في قلم. سأقرأ لك حوارات اللعبة بصوت عربي واضح وهادئ أثناء اللعب.';
        const textToSpeak = sampleText?.trim() || defaultSample;
        const played = await speakArabicLine(`preview-${Date.now()}`, textToSpeak, settings);
        return { success: true, data: played };
      } catch (err) {
        return { success: false, error: toErrorResponse(err) };
      }
    }
  );

  ipcMain.handle('qalam:stop-voice', (): ApiResponse<boolean> => {
    try {
      stopActiveSpeech();
      return { success: true, data: true };
    } catch (err) {
      return { success: false, error: toErrorResponse(err) };
    }
  });
}

async function bootstrap(): Promise<void> {
  const userDataDir = app.getPath('userData');
  const ocrScriptPath = path.join(app.getAppPath(), 'resources', 'win-ocr-worker.ps1');
  const preloadPath = path.join(__dirname, '..', 'preload', 'index.js');

  const configStore = new JsonConfigStore(userDataDir);
  nativeOcr = new WindowsNativeOcr(ocrScriptPath);
  ttsEngine = new ArabicNeuralTts();
  screenCapture = new ElectronScreenCapture((x, y, w, h) =>
    nativeOcr!.captureScreenRegionPng(x, y, w, h)
  );

  const providers = [
    new GeminiProvider(),
    ...createStandardOpenAiCompatProviders(),
    new QuickFreeProvider()
  ];

  service = new TranslationService(configStore, screenCapture, nativeOcr, providers);
  await service.initialize();

  windowManager = new WindowManager(
    preloadPath,
    (bounds) => {
      void service?.updateSettings({ overlayBounds: bounds });
    },
    () => {
      app.quit();
    }
  );

  service.subscribe((snapshot) => {
    windowManager?.broadcast('qalam:snapshot-updated', snapshot);
  });

  service.onDialoguePublished((translation, settings) => {
    if (!settings.voice.enabled) return;
    const speechText = prepareArabicSpeechText(
      translation.arabicRaw,
      translation.choices,
      settings.voice.readChoices
    );
    if (!speechText) return;
    void speakArabicLine(translation.id, speechText, settings).catch(() => undefined);
  });

  wireIpcHandlers();

  const currentSettings = service.getSettings();
  windowManager.createControlDeckWindow(currentSettings.appearance.uiZoom);
  windowManager.createOrUpdateOverlayWindow(currentSettings);
  registerGlobalHotkeys(currentSettings);
}

void app.whenReady().then(bootstrap);

app.on('will-quit', () => {
  if (watchTimer) clearInterval(watchTimer);
  globalShortcut.unregisterAll();
  nativeOcr?.dispose();
  windowManager?.destroyAll();
});
