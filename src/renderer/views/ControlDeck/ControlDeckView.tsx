import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { RuntimeSnapshot } from '../../../shared/types';
import { useQalamActions } from '../../hooks/useQalamActions';
import { useVoiceMasteringPlayer } from '../../hooks/useVoiceMasteringPlayer';
import { AdvancedSettingsModal } from './components/AdvancedSettingsModal';
import { DeckTopBar } from './components/DeckTopBar';
import {
  EngineSummaryCard,
  type AdvancedModalTab
} from './components/EngineSummaryCard';
import { PreviewStagePanel } from './components/PreviewStagePanel';
import { QuickControlPanel } from './components/QuickControlPanel';
import { VoiceStudioPanel } from './components/VoiceStudioPanel';

interface ControlDeckViewProps {
  snapshot: RuntimeSnapshot;
}

function resolveActiveEngineLabel(snapshot: RuntimeSnapshot): string {
  const { settings, openGptStatus } = snapshot;
  if (settings.activeProvider === 'open_gpt') {
    return openGptStatus?.activeTierLabel ?? 'GPT الذكي المفتوح';
  }
  if (
    settings.activeProvider === 'gemini' &&
    !settings.credentials.geminiApiKey.trim()
  ) {
    return openGptStatus?.activeTierLabel ?? 'GPT الذكي المفتوح';
  }
  return settings.activeProvider;
}

/**
 * Primary desktop Control Deck composing a fixed 56px top bar, a full-width
 * command strip, a 2-column Bento workbench (Subtitle Preview + Voice/Engine Studio),
 * and a modular Advanced Settings modal.
 */
export const ControlDeckView: React.FC<ControlDeckViewProps> = ({ snapshot }) => {
  const { settings, isAutoWatching, overlayState, history, lastCaptureDataUrl, openGptStatus } =
    snapshot;

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [advancedTab, setAdvancedTab] = useState<AdvancedModalTab>('providers');

  const { isSpeaking } = useVoiceMasteringPlayer();
  const actions = useQalamActions(settings, overlayState, isSpeaking);

  useEffect(() => {
    if (!advancedOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAdvancedOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [advancedOpen]);

  const openModalTab = (tab: AdvancedModalTab) => {
    setAdvancedTab(tab);
    setAdvancedOpen(true);
  };

  const uiZoom = Math.max(0.9, Math.min(1.6, settings.appearance.uiZoom ?? 1.25));
  const zoomPercent = Math.round(uiZoom * 100);
  const engineLabel = resolveActiveEngineLabel(snapshot);

  return (
    <div
      dir="rtl"
      className="deck-shell"
      style={{
        zoom: uiZoom,
        width: `${100 / uiZoom}vw`,
        height: `${100 / uiZoom}vh`
      }}
    >
      <DeckTopBar
        isAutoWatching={isAutoWatching}
        engineLabel={engineLabel}
        zoomPercent={zoomPercent}
        onAdjustZoom={actions.adjustUiZoom}
        onResetZoom={actions.resetUiZoom}
        onOpenProviders={() => openModalTab('providers')}
        onOpenAdvanced={() => setAdvancedOpen(true)}
      />

      {actions.statusBanner && (
        <div
          className={`deck-toast ${
            actions.statusBanner.kind === 'ok' ? 'deck-toast--ok' : 'deck-toast--err'
          }`}
        >
          <bdi dir="auto">{actions.statusBanner.text}</bdi>
          <button
            type="button"
            onClick={actions.dismissStatusBanner}
            className="ag-btn ag-btn-ghost deck-toast-close"
            aria-label="إغلاق التنبيه"
          >
            <X size={16} />
          </button>
        </div>
      )}

      <main className="deck-main">
        <div className="deck-workbench">
          <QuickControlPanel
            captureRegion={settings.captureRegion}
            hotkeys={settings.hotkeys}
            isAutoWatching={isAutoWatching}
            overlayLocked={settings.overlayLocked}
            overlayVisible={settings.overlayVisible}
            onSelectRegion={() => void window.qalamApi.openRegionSelector()}
            onTranslateNow={() => void actions.handleTranslateNow()}
            onToggleAutoWatch={() => void window.qalamApi.toggleAutoWatch()}
            onToggleOverlayLock={() => void window.qalamApi.toggleOverlayLock()}
            onToggleOverlayVisibility={() => void window.qalamApi.toggleOverlayVisibility()}
          />

          <div className="deck-bento-grid">
            <PreviewStagePanel
              settings={settings}
              overlayState={overlayState}
              onPatchSettings={(patch) => void actions.patchSettings(patch)}
              onAdjustFontSize={actions.adjustSubtitleFontSize}
              onCycleSample={() => void actions.handleCycleSample()}
            />

            <div className="deck-side-stack">
              <VoiceStudioPanel
                settings={settings}
                isSpeaking={isSpeaking}
                isPreviewingVoice={actions.isPreviewingVoice}
                onPatchSettings={(patch) => void actions.patchSettings(patch)}
                onPreviewOrStop={() => void actions.handlePreviewOrStopVoice()}
              />

              <EngineSummaryCard
                settings={settings}
                engineLabel={engineLabel}
                historyCount={history.length}
                onOpenTab={openModalTab}
              />
            </div>
          </div>
        </div>
      </main>

      <AdvancedSettingsModal
        isOpen={advancedOpen}
        activeTab={advancedTab}
        settings={settings}
        openGptStatus={openGptStatus}
        history={history}
        lastCaptureDataUrl={lastCaptureDataUrl}
        isTestingConn={actions.isTestingConn}
        onClose={() => setAdvancedOpen(false)}
        onChangeTab={setAdvancedTab}
        onPatchSettings={(patch) => void actions.patchSettings(patch)}
        onTestConnection={() => void actions.handleTestConnection()}
      />
    </div>
  );
};
