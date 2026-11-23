import { contextBridge, ipcRenderer } from 'electron';
import type {
  ApiResponse,
  AppSettings,
  CaptureRegion,
  DialogueTranslation,
  GameProfile,
  LicenseState,
  QalamIpcBridge,
  RuntimeSnapshot,
  SampleSceneInput,
  SelectorDisplayPayload,
  VoiceAudioPayload
} from '../shared/types';

const bridge: QalamIpcBridge = {
  getSnapshot: () => ipcRenderer.invoke('qalam:get-snapshot') as Promise<RuntimeSnapshot>,

  updateSettings: (patch: Partial<AppSettings>) =>
    ipcRenderer.invoke('qalam:update-settings', patch) as Promise<ApiResponse<AppSettings>>,

  translateNow: () =>
    ipcRenderer.invoke('qalam:translate-now') as Promise<ApiResponse<DialogueTranslation | null>>,

  toggleAutoWatch: () =>
    ipcRenderer.invoke('qalam:toggle-auto-watch') as Promise<ApiResponse<boolean>>,

  openRegionSelector: () =>
    ipcRenderer.invoke('qalam:open-region-selector') as Promise<ApiResponse<boolean>>,

  getSelectorBackdrop: () =>
    ipcRenderer.invoke('qalam:get-selector-backdrop') as Promise<string | null>,

  submitRegionSelection: (region: CaptureRegion | null) =>
    ipcRenderer.invoke('qalam:submit-region', region) as Promise<
      ApiResponse<CaptureRegion | null>
    >,

  toggleOverlayLock: () =>
    ipcRenderer.invoke('qalam:toggle-overlay-lock') as Promise<ApiResponse<boolean>>,

  toggleOverlayVisibility: () =>
    ipcRenderer.invoke('qalam:toggle-overlay-visibility') as Promise<ApiResponse<boolean>>,

  clearContextMemory: () =>
    ipcRenderer.invoke('qalam:clear-memory') as Promise<ApiResponse<boolean>>,

  runSampleScene: (sample: SampleSceneInput) =>
    ipcRenderer.invoke('qalam:run-sample', sample) as Promise<ApiResponse<DialogueTranslation>>,

  testProviderConnection: () =>
    ipcRenderer.invoke('qalam:test-provider') as Promise<
      ApiResponse<{ latencyMs: number; sampleArabic: string }>
    >,

  previewVoice: (sampleText?: string) =>
    ipcRenderer.invoke('qalam:preview-voice', sampleText) as Promise<ApiResponse<boolean>>,

  stopVoice: () =>
    ipcRenderer.invoke('qalam:stop-voice') as Promise<ApiResponse<boolean>>,

  saveGameProfile: (name: string) =>
    ipcRenderer.invoke('qalam:save-profile', name) as Promise<ApiResponse<GameProfile>>,

  loadGameProfile: (profileId: string) =>
    ipcRenderer.invoke('qalam:load-profile', profileId) as Promise<ApiResponse<AppSettings>>,

  deleteGameProfile: (profileId: string) =>
    ipcRenderer.invoke('qalam:delete-profile', profileId) as Promise<ApiResponse<AppSettings>>,

  exportHistory: (format: 'txt' | 'srt') =>
    ipcRenderer.invoke('qalam:export-history', format) as Promise<
      ApiResponse<{ filePath: string; count: number }>
    >,

  exportGlossary: () =>
    ipcRenderer.invoke('qalam:export-glossary') as Promise<
      ApiResponse<{ filePath: string; count: number }>
    >,

  importGlossary: () =>
    ipcRenderer.invoke('qalam:import-glossary') as Promise<
      ApiResponse<{ added: number; total: number }>
    >,

  activateLicense: (licenseKey: string) =>
    ipcRenderer.invoke('qalam:activate-license', licenseKey) as Promise<
      ApiResponse<LicenseState>
    >,

  deactivateLicense: () =>
    ipcRenderer.invoke('qalam:deactivate-license') as Promise<ApiResponse<LicenseState>>,

  openExternalUrl: (url: string) =>
    ipcRenderer.invoke('qalam:open-external', url) as Promise<ApiResponse<boolean>>,

  minimizeDeckForPlay: () =>
    ipcRenderer.invoke('qalam:minimize-deck') as Promise<ApiResponse<boolean>>,

  onSnapshotChanged: (callback: (snapshot: RuntimeSnapshot) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: RuntimeSnapshot) => {
      callback(snapshot);
    };
    ipcRenderer.on('qalam:snapshot-updated', listener);
    return () => {
      ipcRenderer.removeListener('qalam:snapshot-updated', listener);
    };
  },

  onVoiceAudio: (callback: (payload: VoiceAudioPayload) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: VoiceAudioPayload) => {
      callback(payload);
    };
    ipcRenderer.on('qalam:tts-speak', listener);
    return () => {
      ipcRenderer.removeListener('qalam:tts-speak', listener);
    };
  },

  onVoiceStop: (callback: () => void) => {
    const listener = () => {
      callback();
    };
    ipcRenderer.on('qalam:tts-stop', listener);
    return () => {
      ipcRenderer.removeListener('qalam:tts-stop', listener);
    };
  },

  onSelectorInit: (callback: (meta: SelectorDisplayPayload) => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      meta: SelectorDisplayPayload
    ) => {
      callback(meta);
    };
    ipcRenderer.on('qalam:selector-init', listener);
    return () => {
      ipcRenderer.removeListener('qalam:selector-init', listener);
    };
  }
};

contextBridge.exposeInMainWorld('qalamApi', bridge);
