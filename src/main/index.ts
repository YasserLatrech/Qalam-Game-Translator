import { app, globalShortcut, ipcMain, Menu, nativeImage, Tray } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AppError } from '../application/ports';
import { TranslationService } from '../application/translationService';
import { canonicalizeArabicForDedup } from '../domain/dialogueExtractor';
import { ElectronScreenCapture } from '../infrastructure/capture/electronScreenCapture';
import { WindowsNativeOcr } from '../infrastructure/ocr/windowsNativeOcr';
import { GeminiProvider } from '../infrastructure/providers/geminiProvider';
import { createStandardOpenAiCompatProviders } from '../infrastructure/providers/openaiCompatProvider';
import { OpenGptProvider } from '../infrastructure/providers/openGptProvider';
import { resolveRuntimeOpenKeys } from '../infrastructure/providers/openKeysResolver';
import { QuickFreeProvider } from '../infrastructure/providers/quickFreeProvider';
import { JsonConfigStore } from '../infrastructure/storage/jsonConfigStore';
import {
  ArabicNeuralTts,
  prepareArabicSpeechText,
  splitArabicIntoSmoothClauses
} from '../infrastructure/tts/arabicNeuralTts';
import type {
  ApiResponse,
  AppSettings,
  CaptureRegion,
  SampleSceneInput,
  VoiceAudioPayload
} from '../shared/types';
import { WindowManager } from './windows';

// Proper Windows taskbar grouping & desktop app identity
app.setAppUserModelId('com.qalam.gametranslator');

// Force synchronous DXGI/GDI screen capture on Windows + disable unused Chromium background subsystems to save RAM
app.commandLine.appendSwitch(
  'disable-features',
  'AllowWgcScreenCapturer,AllowWgcWindowCapturer,AllowWgcDesktopCapturer,AllowWgcZeroHz,SpareRendererForSitePerProcess,Translate,OptimizationHints,MediaRouter,DialMediaRouteProvider,AudioServiceOutOfProcess'
);
// Allow instant TTS playback in ControlDeck even when triggered via global hotkeys while minimized.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Keep V8 heap, GPU shader cache & disk cache ultra-compact so PC gaming RAM/VRAM stay free!
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=128');
app.commandLine.appendSwitch('disk-cache-size', '2097152');
app.commandLine.appendSwitch('gpu-program-cache-size-kb', '2048');
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');

// Yield CPU scheduling to foreground games & OS UI so background watching never causes game FPS micro-stutter
try {
  os.setPriority(process.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
} catch {
  // Ignore if OS policy forbids process priority adjustment
}

// Ensure single desktop app instance: opening Qalam.exe a second time focuses the existing window.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

let service: TranslationService | null = null;
let windowManager: WindowManager | null = null;
let screenCapture: ElectronScreenCapture | null = null;
let nativeOcr: WindowsNativeOcr | null = null;
let ttsEngine: ArabicNeuralTts | null = null;
let systemTray: Tray | null = null;
let watchTimer: NodeJS.Timeout | null = null;
let idleTicks = 0;
let speechSeq = 0;
const VOICE_REPEAT_SUPPRESS_MS = 60_000;
let lastSpokenArabicCanon = '';
let lastSpokenArabicRaw = '';
let lastSpokenVoiceId = '';
let lastSpokenAt = 0;
let lastSpokenUtteranceId = '';
let lastTraySignature = '';

function resetSpokenSpeechMemory(): void {
  lastSpokenArabicCanon = '';
  lastSpokenArabicRaw = '';
  lastSpokenVoiceId = '';
  lastSpokenAt = 0;
  lastSpokenUtteranceId = '';
}

function haveHighWordOverlap(a: string, b: string): boolean {
  const tokensA = a
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  const tokensB = b
    .replace(/[^\u0600-\u06FFa-zA-Z0-9\s]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  if (tokensA.length < 3 || tokensB.length < 3) {
    return false;
  }
  const setB = new Set(tokensB);
  let shared = 0;
  for (const w of tokensA) {
    if (setB.has(w)) shared += 1;
  }
  const overlapRatio = (2 * shared) / (tokensA.length + tokensB.length);
  return overlapRatio >= 0.84;
}

/**
 * Resolves external resource files (`win-ocr-worker.ps1`, `icon.ico`) reliably in both
 * packaged `.exe` builds (`extraResources` / `app.asar.unpacked`) and local dev runs.
 */
function resolveResourcePath(fileName: string): string {
  if (app.isPackaged) {
    const extraRes = path.join(process.resourcesPath, 'resources', fileName);
    if (fs.existsSync(extraRes)) {
      return extraRes;
    }
    const directRes = path.join(process.resourcesPath, fileName);
    if (fs.existsSync(directRes)) {
      return directRes;
    }
    const unpackedAsar = path.join(
      process.resourcesPath,
      'app.asar.unpacked',
      'resources',
      fileName
    );
    if (fs.existsSync(unpackedAsar)) {
      return unpackedAsar;
    }
  }
  return path.join(app.getAppPath(), 'resources', fileName);
}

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

  const isPreview = utteranceId.startsWith('preview-');
  const canonSpeech = canonicalizeArabicForDedup(cleaned);
  if (
    !isPreview &&
    ((utteranceId && utteranceId === lastSpokenUtteranceId) ||
      (canonSpeech.length > 0 &&
        settings.voice.voiceId === lastSpokenVoiceId &&
        Date.now() - lastSpokenAt <= VOICE_REPEAT_SUPPRESS_MS &&
        (canonSpeech === lastSpokenArabicCanon ||
          haveHighWordOverlap(cleaned, lastSpokenArabicRaw))))
  ) {
    return false;
  }

  const clauses = splitArabicIntoSmoothClauses(cleaned);
  if (clauses.length === 0) return false;

  const seq = ++speechSeq;
  const ttsKeys = resolveRuntimeOpenKeys(settings);

  // Launch Clause 1 and Clause 2 concurrently over the multiplexed TTS session so Clause 2
  // buffers immediately behind Clause 1 without any inter-clause gap.
  const firstPromise = ttsEngine.synthesizeSmoothAudio(
    clauses[0],
    settings.voice,
    ttsKeys
  );
  const secondPromise =
    clauses.length > 1
      ? ttsEngine.synthesizeSmoothAudio(clauses[1], settings.voice, ttsKeys).catch(() => null)
      : null;

  const firstSynthesized = await firstPromise;
  if (!firstSynthesized || seq !== speechSeq) {
    return false;
  }
  if (!isPreview) {
    const activeCurr = service?.getSnapshot().overlayState.current;
    if (!activeCurr || activeCurr.id !== utteranceId) {
      return false;
    }
    lastSpokenArabicCanon = canonSpeech;
    lastSpokenArabicRaw = cleaned;
    lastSpokenVoiceId = settings.voice.voiceId;
    lastSpokenAt = Date.now();
    lastSpokenUtteranceId = utteranceId;
  }

  const firstPayload: VoiceAudioPayload = {
    id: utteranceId,
    audioBase64: firstSynthesized.audioBase64,
    mimeType: firstSynthesized.mimeType,
    volume: settings.voice.volume,
    append: false
  };
  windowManager.sendToDeck('qalam:tts-speak', firstPayload);

  if (secondPromise && seq === speechSeq) {
    void secondPromise
      .then((secondSynthesized) => {
        if (!secondSynthesized || seq !== speechSeq || !windowManager) return;
        if (!isPreview) {
          const activeCurr = service?.getSnapshot().overlayState.current;
          if (!activeCurr || activeCurr.id !== utteranceId) {
            return;
          }
        }
        const secondPayload: VoiceAudioPayload = {
          id: `${utteranceId}-part2`,
          audioBase64: secondSynthesized.audioBase64,
          mimeType: secondSynthesized.mimeType,
          volume: settings.voice.volume,
          append: true
        };
        windowManager.sendToDeck('qalam:tts-speak', secondPayload);
      })
      .catch(() => undefined);
  }

  return true;
}

function restartWatchLoop(): void {
  if (watchTimer) {
    clearTimeout(watchTimer);
    watchTimer = null;
  }
  idleTicks = 0;
  if (!service) return;

  const initialWatch = service.getWatchLoopState();
  if (!initialWatch.isAutoWatching) return;

  const scheduleNext = () => {
    if (!service) {
      watchTimer = null;
      return;
    }
    const watch = service.getWatchLoopState();
    if (!watch.isAutoWatching) {
      watchTimer = null;
      return;
    }
    const baseMs = Math.max(200, watch.watchIntervalMs);
    // Brief 95ms probe while printing; calm adaptive idle backoff (560ms -> 850ms) keeps game GPU/DWM silky smooth
    const delayMs =
      watch.overlayStatus === 'stabilizing'
        ? 95
        : idleTicks >= 22
          ? Math.max(baseMs, 850)
          : idleTicks >= 10
            ? Math.max(baseMs, 560)
            : baseMs;

    watchTimer = setTimeout(async () => {
      const hadActivity = (await service?.pollAutoWatchTick()) ?? false;
      idleTicks = hadActivity ? 0 : Math.min(35, idleTicks + 1);
      scheduleNext();
    }, delayMs);
  };

  scheduleNext();
}

function refreshTrayMenu(): void {
  if (!systemTray || !service) return;
  const watch = service.getWatchLoopState();
  const settings = service.getSettings();
  const hk = settings.hotkeys;
  const signature = `${watch.isAutoWatching}|${settings.voice.enabled}|${hk.selectRegion}|${hk.translateOnce}|${hk.toggleAutoWatch}|${hk.toggleVoice}`;
  if (signature === lastTraySignature) {
    return;
  }
  lastTraySignature = signature;

  const menu = Menu.buildFromTemplate([
    {
      label: 'فتح نافذة قَلَم (Alt+D)',
      click: () => {
        windowManager?.createControlDeckWindow(settings.appearance.uiZoom);
      }
    },
    { type: 'separator' },
    {
      label: `تحديد مكان الحوار (${hk.selectRegion})`,
      click: () => {
        void windowManager?.openRegionSelectorWindow();
      }
    },
    {
      label: `ترجمة الشاشة الآن (${hk.translateOnce})`,
      click: () => {
        void service?.translateCurrentScreen().catch(() => undefined);
      }
    },
    {
      label: watch.isAutoWatching
        ? `✓ المراقبة التلقائية شغّالة (${hk.toggleAutoWatch})`
        : `تشغيل المراقبة التلقائية (${hk.toggleAutoWatch})`,
      click: () => {
        if (!service) return;
        const next = !service.getWatchLoopState().isAutoWatching;
        service.setAutoWatchingState(next);
        restartWatchLoop();
      }
    },
    {
      label: settings.voice.enabled
        ? `✓ القراءة الصوتية مفعّلة (${hk.toggleVoice})`
        : `تشغيل القراءة الصوتية (${hk.toggleVoice})`,
      click: () => {
        if (!service) return;
        const currVoice = service.getSettings().voice;
        const nextEnabled = !currVoice.enabled;
        if (!nextEnabled) {
          stopActiveSpeech();
        } else {
          resetSpokenSpeechMemory();
        }
        void service.updateSettings({
          voice: { ...currVoice, enabled: nextEnabled }
        });
      }
    },
    { type: 'separator' },
    {
      label: 'إغلاق البرنامج',
      click: () => {
        app.quit();
      }
    }
  ]);

  systemTray.setContextMenu(menu);
}

function setupSystemTray(iconPath: string): void {
  if (!fs.existsSync(iconPath)) return;
  try {
    const img = nativeImage.createFromPath(iconPath);
    systemTray = new Tray(img);
    systemTray.setToolTip('قَلَم — مترجم حوارات الألعاب');
    systemTray.on('click', () => {
      windowManager?.createControlDeckWindow(service?.getSettings().appearance.uiZoom);
    });
    systemTray.on('double-click', () => {
      windowManager?.createControlDeckWindow(service?.getSettings().appearance.uiZoom);
    });
    refreshTrayMenu();
  } catch {
    // Non-fatal if OS tray unavailable
  }
}

async function runManualTranslationWithCloak() {
  if (!service || !screenCapture || !windowManager) {
    throw new Error('Not ready');
  }
  // Cloak ControlDeck briefly during pixel grab so Qalam captures the game behind it
  screenCapture.setManualCloakHook(() =>
    windowManager!.temporarilyCloakDeckForCapture()
  );
  try {
    return await screenCapture.runWithManualCloakIfSet(() =>
      service!.translateCurrentScreen(false)
    );
  } finally {
    screenCapture.setManualCloakHook(null);
  }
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
    void runManualTranslationWithCloak().catch(() => undefined);
  });

  tryReg(settings.hotkeys.toggleAutoWatch, () => {
    if (!service) return;
    const next = !service.getSnapshot().isAutoWatching;
    service.setAutoWatchingState(next);
    restartWatchLoop();
    if (next) {
      void service.translateCurrentScreen(true).catch(() => undefined);
    }
  });

  tryReg(settings.hotkeys.selectRegion, () => {
    void windowManager?.openRegionSelectorWindow();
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
    } else {
      resetSpokenSpeechMemory();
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
        } else if (patch.voice?.enabled === true || patch.voice?.voiceId !== undefined) {
          resetSpokenSpeechMemory();
        }
        if (patch.hotkeys) {
          registerGlobalHotkeys(updated);
        }
        if (patch.watchIntervalMs !== undefined) {
          restartWatchLoop();
        }
        if (patch.activeProvider !== undefined || patch.credentials !== undefined) {
          const openKeys = resolveRuntimeOpenKeys(updated);
          if (
            openKeys.openrouterKey ||
            openKeys.openaiKey ||
            openKeys.geminiKey ||
            openKeys.groqKey ||
            openKeys.ollamaKey
          ) {
            nativeOcr?.dispose();
          }
        }
        return { success: true, data: updated };
      } catch (err) {
        return { success: false, error: toErrorResponse(err) };
      }
    }
  );

  ipcMain.handle('qalam:translate-now', async () => {
    try {
      const res = await runManualTranslationWithCloak();
      return { success: true, data: res };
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

  ipcMain.handle('qalam:open-region-selector', async (): Promise<ApiResponse<boolean>> => {
    try {
      await windowManager?.openRegionSelectorWindow();
      return { success: true, data: true };
    } catch (err) {
      return { success: false, error: toErrorResponse(err) };
    }
  });

  ipcMain.handle('qalam:get-selector-backdrop', (): string | null => {
    return windowManager?.getSelectorBackdropDataUrl() ?? null;
  });

  ipcMain.handle(
    'qalam:submit-region',
    async (_e, region: CaptureRegion | null): Promise<ApiResponse<CaptureRegion | null>> => {
      try {
        windowManager?.closeRegionSelectorWindow(Boolean(region));
        if (!service || !windowManager) throw new Error('Not ready');
        if (region) {
          const smartBounds = windowManager.computeSmartOverlayBoundsForRegion(region);
          const updated = await service.updateSettings({
            captureRegion: region,
            overlayBounds: smartBounds,
            overlayVisible: true
          });
          windowManager.applyOverlaySettings(updated);
          // Automatically enable Auto-Watch & run immediate translation (~65ms after selector hides)
          service.setAutoWatchingState(true);
          restartWatchLoop();
          setTimeout(() => {
            void service?.translateCurrentScreen(true).catch(() => undefined);
          }, 65);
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
      resetSpokenSpeechMemory();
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
          'أهلاً بك في قَلَم، سأقرأ لك حوارات اللعبة بالعربية الفصحى بصوتٍ دافئ وواضح.';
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
  const ocrScriptPath = resolveResourcePath('win-ocr-worker.ps1');
  const iconPath = resolveResourcePath('icon.ico');
  const preloadPath = path.join(__dirname, '..', 'preload', 'index.js');

  const configStore = new JsonConfigStore(userDataDir);
  nativeOcr = new WindowsNativeOcr(ocrScriptPath);
  ttsEngine = new ArabicNeuralTts();
  screenCapture = new ElectronScreenCapture((x, y, w, h) =>
    nativeOcr!.captureScreenRegionPng(x, y, w, h)
  );
  nativeOcr.setPhysicalRegionResolver((r) => screenCapture!.getPhysicalCaptureBounds(r));

  const quickFree = new QuickFreeProvider();
  const openGpt = new OpenGptProvider({ fallbackProvider: quickFree });
  const providers = [
    openGpt,
    new GeminiProvider(),
    ...createStandardOpenAiCompatProviders(),
    quickFree
  ];

  service = new TranslationService(
    configStore,
    screenCapture,
    nativeOcr,
    providers,
    (s) => openGpt.getRuntimeStatus(s)
  );
  await service.initialize();
  void openGpt
    .warmLocalDiscovery(service.getSettings())
    .then(() => {
      if (service) {
        windowManager?.sendToDeck('qalam:snapshot-updated', service.getSnapshot());
      }
    })
    .catch(() => undefined);

  windowManager = new WindowManager(
    preloadPath,
    fs.existsSync(iconPath) ? iconPath : undefined,
    (bounds) => {
      void service?.updateSettings({ overlayBounds: bounds });
    },
    () => {
      app.quit();
    },
    () => {
      if (service) {
        windowManager?.sendToDeck('qalam:snapshot-updated', service.getSnapshot());
      }
    }
  );

  service.subscribe((snapshot) => {
    const st = snapshot.overlayState;
    const hasVisibleOverlay = Boolean(
      st.status === 'error' ||
        (st.current &&
          (st.current.arabicRaw.trim().length > 0 || st.current.choices.length > 0))
    );
    windowManager?.setOverlayHasContent(hasVisibleOverlay, snapshot.settings);
    windowManager?.broadcast('qalam:snapshot-updated', snapshot);
    refreshTrayMenu();
    if (st.status === 'translating' && snapshot.settings.voice.enabled) {
      ttsEngine?.prewarm();
    }
  });

  service.onDialoguePublished((translation, settings) => {
    if (!settings.voice.enabled || !translation.hasDialogue) return;
    if (!translation.arabicRaw.trim() && translation.choices.length === 0) return;
    const speechText = prepareArabicSpeechText(
      translation.arabicSpoken || translation.arabicRaw,
      translation.choices,
      settings.voice.readChoices
    );
    if (!speechText) return;
    void speakArabicLine(translation.id, speechText, settings).catch(() => undefined);
  });

  service.onDialogueCleared(() => {
    stopActiveSpeech();
  });

  wireIpcHandlers();

  const currentSettings = service.getSettings();
  windowManager.createControlDeckWindow(currentSettings.appearance.uiZoom);
  windowManager.createOrUpdateOverlayWindow(currentSettings);
  setupSystemTray(iconPath);
  registerGlobalHotkeys(currentSettings);
  // Zero idle prewarm bloat: RegionSelector, PowerShell OCR, and Edge TTS socket spin up lazily only when actually needed!
}

app.on('second-instance', () => {
  windowManager?.createControlDeckWindow(service?.getSettings().appearance.uiZoom);
});

if (gotSingleInstanceLock) {
  void app.whenReady().then(bootstrap);
}

app.on('will-quit', () => {
  if (watchTimer) clearTimeout(watchTimer);
  globalShortcut.unregisterAll();
  systemTray?.destroy();
  systemTray = null;
  ttsEngine?.dispose();
  nativeOcr?.dispose();
  windowManager?.destroyAll();
});
