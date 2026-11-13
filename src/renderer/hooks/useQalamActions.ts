import { useState } from 'react';
import { SAMPLE_SCENES } from '../constants/deckPresets';
import type { AppSettings, OverlayTranslationState } from '../../shared/types';

export interface StatusBannerState {
  kind: 'ok' | 'err';
  text: string;
}

/**
 * Encapsulates ControlDeck IPC commands, optimistic zoom/font steppers,
 * sample cycling, voice preview triggers, connection checks, and toast state.
 */
export function useQalamActions(
  settings: AppSettings,
  overlayState: OverlayTranslationState,
  isSpeaking: boolean
) {
  const [sampleIdx, setSampleIdx] = useState(0);
  const [isPreviewingVoice, setIsPreviewingVoice] = useState(false);
  const [isTestingConn, setIsTestingConn] = useState(false);
  const [statusBanner, setStatusBanner] = useState<StatusBannerState | null>(null);

  const patchSettings = async (patch: Partial<AppSettings>): Promise<void> => {
    const res = await window.qalamApi.updateSettings(patch);
    if (!res.success) {
      setStatusBanner({ kind: 'err', text: res.error.message });
    }
  };

  const adjustUiZoom = (delta: number): void => {
    const current = settings.appearance.uiZoom ?? 1.25;
    const next = Math.round(Math.max(0.9, Math.min(1.6, current + delta)) * 100) / 100;
    void patchSettings({
      appearance: {
        ...settings.appearance,
        uiZoom: next
      }
    });
  };

  const resetUiZoom = (): void => {
    void patchSettings({
      appearance: {
        ...settings.appearance,
        uiZoom: 1.25
      }
    });
  };

  const adjustSubtitleFontSize = (delta: number): void => {
    const next = Math.max(20, Math.min(58, settings.appearance.fontSizePx + delta));
    void patchSettings({
      appearance: {
        ...settings.appearance,
        fontSizePx: next
      }
    });
  };

  const handleTranslateNow = async (): Promise<void> => {
    setStatusBanner(null);
    const res = await window.qalamApi.translateNow();
    if (!res.success) {
      setStatusBanner({ kind: 'err', text: res.error.message });
      return;
    }
    if (!res.data) {
      setStatusBanner({
        kind: 'err',
        text: 'لم يظهر نص حوار واضح في المنطقة المحددة — افتح اللعبة واضغط Alt+R لتحديد صندوق الحوار.'
      });
      return;
    }
    setStatusBanner({
      kind: 'ok',
      text: `تمت الترجمة (${res.data.latencyMs}ms): «${res.data.arabicRaw.slice(0, 80)}»`
    });
  };

  const handleCycleSample = async (): Promise<void> => {
    setStatusBanner(null);
    const scene = SAMPLE_SCENES[sampleIdx % SAMPLE_SCENES.length];
    setSampleIdx((prev) => prev + 1);
    const res = await window.qalamApi.runSampleScene(scene);
    if (!res.success) {
      setStatusBanner({ kind: 'err', text: res.error.message });
    }
  };

  const handlePreviewOrStopVoice = async (): Promise<void> => {
    if (isSpeaking) {
      await window.qalamApi.stopVoice();
      return;
    }
    setIsPreviewingVoice(true);
    const sampleText =
      overlayState.current?.arabicSpoken?.trim() ||
      overlayState.current?.arabicRaw?.trim();
    const res = await window.qalamApi.previewVoice(sampleText || undefined);
    setIsPreviewingVoice(false);
    if (!res.success) {
      setStatusBanner({ kind: 'err', text: res.error.message });
    }
  };

  const handleTestConnection = async (): Promise<void> => {
    setIsTestingConn(true);
    setStatusBanner(null);
    const res = await window.qalamApi.testProviderConnection();
    setIsTestingConn(false);
    if (res.success) {
      setStatusBanner({
        kind: 'ok',
        text: `الاتصال ممتاز (${res.data.latencyMs}ms) — «${res.data.sampleArabic}»`
      });
    } else {
      setStatusBanner({ kind: 'err', text: res.error.message });
    }
  };

  return {
    isPreviewingVoice,
    isTestingConn,
    statusBanner,
    dismissStatusBanner: () => setStatusBanner(null),
    patchSettings,
    adjustUiZoom,
    resetUiZoom,
    adjustSubtitleFontSize,
    handleTranslateNow,
    handleCycleSample,
    handlePreviewOrStopVoice,
    handleTestConnection
  };
}
