import { contextBridge, ipcRenderer } from 'electron';
import type {
  ApiResponse,
  AppSettings,
  CaptureRegion,
  DialogueTranslation,
  QalamIpcBridge,
  RuntimeSnapshot,
  SampleSceneInput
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

  onSnapshotChanged: (callback: (snapshot: RuntimeSnapshot) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: RuntimeSnapshot) => {
      callback(snapshot);
    };
    ipcRenderer.on('qalam:snapshot-updated', listener);
    return () => {
      ipcRenderer.removeListener('qalam:snapshot-updated', listener);
    };
  }
};

contextBridge.exposeInMainWorld('qalamApi', bridge);
