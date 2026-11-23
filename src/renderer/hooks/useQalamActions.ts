import { useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_APP_SETTINGS } from '../../shared/schemas';
import type { ApiResponse, AppSettings, OverlayTranslationState } from '../../shared/types';
import { SAMPLE_SCENES } from '../constants/deckPresets';

export interface StatusBannerState {
  kind: 'ok' | 'err';
  text: string;
}

interface SliderDrafts {
  fontSizePx?: number;
  voiceVolume?: number;
  voiceRate?: number;
}

/**
 * Encapsulates ControlDeck IPC commands, optimistic 120fps slider responsiveness,
 * game profiles, export/import, license activation, voice previews, and toast state.
 */
export function useQalamActions(
  settings: AppSettings,
  overlayState: OverlayTranslationState,
  isSpeaking: boolean,
  onRequireProUpgrade?: () => void
) {
  const [sampleIdx, setSampleIdx] = useState(0);
  const [isPreviewingVoice, setIsPreviewingVoice] = useState(false);
  const [isTestingConn, setIsTestingConn] = useState(false);
  const [isActivatingLicense, setIsActivatingLicense] = useState(false);
  const [statusBanner, setStatusBanner] = useState<StatusBannerState | null>(null);
  const [sliderDrafts, setSliderDrafts] = useState<SliderDrafts>({});
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPatchRef = useRef<Partial<AppSettings> | null>(null);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  // Clear local slider draft once the authoritative snapshot catches up
  useEffect(() => {
    if (debounceTimerRef.current) return;
    setSliderDrafts((prev) =>
      prev.fontSizePx !== undefined || prev.voiceVolume !== undefined || prev.voiceRate !== undefined
        ? {}
        : prev
    );
  }, [settings.appearance.fontSizePx, settings.voice.volume, settings.voice.rate]);

  const effectiveSettings = useMemo<AppSettings>(() => {
    if (
      sliderDrafts.fontSizePx === undefined &&
      sliderDrafts.voiceVolume === undefined &&
      sliderDrafts.voiceRate === undefined
    ) {
      return settings;
    }
    return {
      ...settings,
      appearance: {
        ...settings.appearance,
        ...(sliderDrafts.fontSizePx !== undefined
          ? { fontSizePx: sliderDrafts.fontSizePx }
          : {})
      },
      voice: {
        ...settings.voice,
        ...(sliderDrafts.voiceVolume !== undefined ? { volume: sliderDrafts.voiceVolume } : {}),
        ...(sliderDrafts.voiceRate !== undefined ? { rate: sliderDrafts.voiceRate } : {})
      }
    };
  }, [settings, sliderDrafts]);

  const reportApiFailure = (res: Extract<ApiResponse<unknown>, { success: false }>) => {
    if (res.error.code === 'CANCELLED') {
      return;
    }
    if (res.error.code === 'PRO_REQUIRED' && onRequireProUpgrade) {
      onRequireProUpgrade();
    }
    if (res.error.message) {
      setStatusBanner({ kind: 'err', text: res.error.message });
    }
  };

  const patchSettings = async (patch: Partial<AppSettings>): Promise<boolean> => {
    if (patch.appearance?.fontSizePx !== undefined) {
      setSliderDrafts((prev) => ({ ...prev, fontSizePx: patch.appearance!.fontSizePx }));
    }
    if (patch.voice?.volume !== undefined) {
      setSliderDrafts((prev) => ({ ...prev, voiceVolume: patch.voice!.volume }));
    }
    if (patch.voice?.rate !== undefined) {
      setSliderDrafts((prev) => ({ ...prev, voiceRate: patch.voice!.rate }));
    }
    const res = await window.qalamApi.updateSettings(patch);
    if (!res.success) {
      setSliderDrafts({});
      reportApiFailure(res);
      return false;
    }
    return true;
  };

  const patchSliderDebounced = (
    draftPatch: SliderDrafts,
    settingsPatch: Partial<AppSettings>
  ): void => {
    setSliderDrafts((prev) => ({ ...prev, ...draftPatch }));
    pendingPatchRef.current = {
      ...(pendingPatchRef.current ?? {}),
      ...settingsPatch,
      ...(settingsPatch.appearance
        ? {
            appearance: {
              ...effectiveSettings.appearance,
              ...(pendingPatchRef.current?.appearance ?? {}),
              ...settingsPatch.appearance
            }
          }
        : {}),
      ...(settingsPatch.voice
        ? {
            voice: {
              ...effectiveSettings.voice,
              ...(pendingPatchRef.current?.voice ?? {}),
              ...settingsPatch.voice
            }
          }
        : {})
    };

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      const toSend = pendingPatchRef.current;
      pendingPatchRef.current = null;
      if (toSend) {
        void window.qalamApi.updateSettings(toSend).then((res) => {
          setSliderDrafts({});
          if (!res.success) reportApiFailure(res);
        });
      }
    }, 120);
  };

  const adjustUiZoom = (delta: number): void => {
    const current = settings.appearance.uiZoom ?? 1.0;
    const next = Math.round(Math.max(0.85, Math.min(1.6, current + delta)) * 100) / 100;
    void patchSettings({
      appearance: {
        ...effectiveSettings.appearance,
        uiZoom: next
      }
    });
  };

  const resetUiZoom = (): void => {
    void patchSettings({
      appearance: {
        ...effectiveSettings.appearance,
        uiZoom: 1.0
      }
    });
  };

  const adjustSubtitleFontSize = (delta: number): void => {
    const next = Math.max(20, Math.min(58, effectiveSettings.appearance.fontSizePx + delta));
    patchSliderDebounced(
      { fontSizePx: next },
      { appearance: { ...effectiveSettings.appearance, fontSizePx: next } }
    );
  };

  const setSubtitleFontSize = (fontSizePx: number): void => {
    const next = Math.max(20, Math.min(58, fontSizePx));
    patchSliderDebounced(
      { fontSizePx: next },
      { appearance: { ...effectiveSettings.appearance, fontSizePx: next } }
    );
  };

  const setVoiceVolume = (volume: number): void => {
    const next = Math.max(0.1, Math.min(1, volume));
    patchSliderDebounced(
      { voiceVolume: next },
      { voice: { ...effectiveSettings.voice, volume: next } }
    );
  };

  const setVoiceRate = (rate: number): void => {
    const next = Math.max(0.8, Math.min(1.35, rate));
    patchSliderDebounced(
      { voiceRate: next },
      { voice: { ...effectiveSettings.voice, rate: next } }
    );
  };

  const handleTranslateNow = async (): Promise<void> => {
    setStatusBanner(null);
    const res = await window.qalamApi.translateNow();
    if (!res.success) {
      reportApiFailure(res);
      return;
    }
    if (!res.data) {
      setStatusBanner({
        kind: 'err',
        text: settings.captureRegion
          ? 'لم يظهر نص حوار واضح داخل المربع المحدّد الآن — جرّب عند ظهور الكلام أو أعد تحديد المنطقة.'
          : `الخطوة الأولى: اضغط «تحديد الحوار» (${settings.hotkeys.selectRegion}) وارسم مربعاً حول ترجمة اللعبة.`
      });
      return;
    }
    setStatusBanner({
      kind: 'ok',
      text: `تمت الترجمة: «${res.data.arabicRaw.slice(0, 80)}»`
    });
  };

  const handleCycleSample = async (): Promise<void> => {
    setStatusBanner(null);
    const scene = SAMPLE_SCENES[sampleIdx % SAMPLE_SCENES.length];
    setSampleIdx((prev) => prev + 1);
    const res = await window.qalamApi.runSampleScene(scene);
    if (!res.success) {
      reportApiFailure(res);
    }
  };

  const handlePreviewOrStopVoice = async (): Promise<void> => {
    if (isSpeaking) {
      const stopRes = await window.qalamApi.stopVoice();
      if (!stopRes.success) {
        reportApiFailure(stopRes);
      }
      return;
    }
    setIsPreviewingVoice(true);
    const sampleText =
      overlayState.current?.arabicSpoken?.trim() ||
      overlayState.current?.arabicRaw?.trim();
    const res = await window.qalamApi.previewVoice(sampleText || undefined);
    setIsPreviewingVoice(false);
    if (!res.success) {
      reportApiFailure(res);
    } else if (!res.data) {
      setStatusBanner({
        kind: 'err',
        text: 'تعذر تشغيل الصوت العربي الآن — تأكد من اتصالك بالإنترنت وحاول مجدداً.'
      });
    }
  };

  const handleOpenRegionSelector = async (): Promise<void> => {
    const res = await window.qalamApi.openRegionSelector();
    if (!res.success) reportApiFailure(res);
  };

  const handleToggleAutoWatch = async (): Promise<void> => {
    const res = await window.qalamApi.toggleAutoWatch();
    if (!res.success) reportApiFailure(res);
  };

  const handleToggleOverlayLock = async (): Promise<void> => {
    const res = await window.qalamApi.toggleOverlayLock();
    if (!res.success) reportApiFailure(res);
  };

  const handleToggleOverlayVisibility = async (): Promise<void> => {
    const res = await window.qalamApi.toggleOverlayVisibility();
    if (!res.success) reportApiFailure(res);
  };

  const handleMinimizeForPlay = async (): Promise<void> => {
    const res = await window.qalamApi.minimizeDeckForPlay();
    if (!res.success) reportApiFailure(res);
  };

  const handleClearHistory = async (): Promise<void> => {
    const res = await window.qalamApi.clearContextMemory();
    if (!res.success) {
      reportApiFailure(res);
      return;
    }
    setStatusBanner({ kind: 'ok', text: 'تم مسح سجل الحوارات والذاكرة المؤقتة' });
  };

  const handleTestConnection = async (): Promise<void> => {
    setIsTestingConn(true);
    setStatusBanner(null);
    const res = await window.qalamApi.testProviderConnection();
    setIsTestingConn(false);
    if (res.success) {
      const secs = (res.data.latencyMs / 1000).toFixed(1);
      setStatusBanner({
        kind: 'ok',
        text: `تم الاتصال بنجاح (${secs} ث) — «${res.data.sampleArabic}»`
      });
    } else {
      reportApiFailure(res);
    }
  };

  const handleSaveProfile = async (name: string): Promise<boolean> => {
    setStatusBanner(null);
    const res = await window.qalamApi.saveGameProfile(name);
    if (!res.success) {
      reportApiFailure(res);
      return false;
    }
    setStatusBanner({
      kind: 'ok',
      text: `تم حفظ ملف اللعبة «${res.data.name}» بنجاح`
    });
    return true;
  };

  const handleLoadProfile = async (profileId: string): Promise<void> => {
    setStatusBanner(null);
    const res = await window.qalamApi.loadGameProfile(profileId);
    if (!res.success) {
      reportApiFailure(res);
      return;
    }
    const loadedName =
      res.data.profiles?.find((p) => p.id === profileId)?.name ?? 'ملف اللعبة';
    setStatusBanner({
      kind: 'ok',
      text: `تم تفعيل إعدادات «${loadedName}»`
    });
  };

  const handleDeleteProfile = async (profileId: string): Promise<void> => {
    setStatusBanner(null);
    const res = await window.qalamApi.deleteGameProfile(profileId);
    if (!res.success) {
      reportApiFailure(res);
      return;
    }
    setStatusBanner({ kind: 'ok', text: 'تم حذف ملف اللعبة' });
  };

  const handleExportHistory = async (format: 'txt' | 'srt'): Promise<void> => {
    setStatusBanner(null);
    const res = await window.qalamApi.exportHistory(format);
    if (!res.success) {
      reportApiFailure(res);
      return;
    }
    setStatusBanner({
      kind: 'ok',
      text: `تم تصدير ${res.data.count} حوار بصيغة ${format.toUpperCase()}`
    });
  };

  const handleExportGlossary = async (): Promise<void> => {
    setStatusBanner(null);
    const res = await window.qalamApi.exportGlossary();
    if (!res.success) {
      reportApiFailure(res);
      return;
    }
    setStatusBanner({
      kind: 'ok',
      text: `تم تصدير ${res.data.count} اسم في القاموس`
    });
  };

  const handleImportGlossary = async (): Promise<void> => {
    setStatusBanner(null);
    const res = await window.qalamApi.importGlossary();
    if (!res.success) {
      reportApiFailure(res);
      return;
    }
    setStatusBanner({
      kind: 'ok',
      text: `تمت إضافة ${res.data.added} اسم جديد (الإجمالي ${res.data.total})`
    });
  };

  const handleActivateLicense = async (licenseKey: string): Promise<boolean> => {
    setIsActivatingLicense(true);
    setStatusBanner(null);
    const res = await window.qalamApi.activateLicense(licenseKey);
    setIsActivatingLicense(false);
    if (!res.success) {
      reportApiFailure(res);
      return false;
    }
    setStatusBanner({
      kind: 'ok',
      text: 'شكراً لدعمك! تم تفعيل «قَلَم بلس» على هذا الجهاز بنجاح.'
    });
    return true;
  };

  const handleDeactivateLicense = async (): Promise<void> => {
    setStatusBanner(null);
    const res = await window.qalamApi.deactivateLicense();
    if (!res.success) {
      reportApiFailure(res);
      return;
    }
    setStatusBanner({
      kind: 'ok',
      text: 'تم إلغاء تفعيل الترخيص من هذا الجهاز'
    });
  };

  const handleOpenExternal = async (url: string): Promise<void> => {
    const res = await window.qalamApi.openExternalUrl(url);
    if (!res.success) {
      reportApiFailure(res);
    }
  };

  const handleResetHotkeys = async (): Promise<void> => {
    const ok = await patchSettings({ hotkeys: { ...DEFAULT_APP_SETTINGS.hotkeys } });
    if (!ok) return;
    setStatusBanner({
      kind: 'ok',
      text: 'تمت استعادة اختصارات لوحة المفاتيح الافتراضية'
    });
  };

  return {
    effectiveSettings,
    isPreviewingVoice,
    isTestingConn,
    isActivatingLicense,
    statusBanner,
    dismissStatusBanner: () => setStatusBanner(null),
    patchSettings,
    adjustUiZoom,
    resetUiZoom,
    adjustSubtitleFontSize,
    setSubtitleFontSize,
    setVoiceVolume,
    setVoiceRate,
    handleTranslateNow,
    handleCycleSample,
    handlePreviewOrStopVoice,
    handleOpenRegionSelector,
    handleToggleAutoWatch,
    handleToggleOverlayLock,
    handleToggleOverlayVisibility,
    handleMinimizeForPlay,
    handleClearHistory,
    handleTestConnection,
    handleSaveProfile,
    handleLoadProfile,
    handleDeleteProfile,
    handleExportHistory,
    handleExportGlossary,
    handleImportGlossary,
    handleActivateLicense,
    handleDeactivateLicense,
    handleOpenExternal,
    handleResetHotkeys
  };
}
