import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { FREE_PROFILE_LIMIT, hasProEntitlement } from '../../../shared/monetization';
import type { RuntimeSnapshot } from '../../../shared/types';
import { useQalamActions } from '../../hooks/useQalamActions';
import { useVoiceMasteringPlayer } from '../../hooks/useVoiceMasteringPlayer';
import { resolveFriendlyEngineDisplay } from '../../utils/friendlyLabels';
import { AdvancedSettingsModal } from './components/AdvancedSettingsModal';
import { DeckTopBar } from './components/DeckTopBar';
import { GameSetupCard, type AdvancedModalTab } from './components/GameSetupCard';
import { PreviewStagePanel } from './components/PreviewStagePanel';
import { QuickControlPanel } from './components/QuickControlPanel';
import { QuickStartStrip } from './components/QuickStartStrip';
import { VoiceStudioPanel } from './components/VoiceStudioPanel';

interface ControlDeckViewProps {
  snapshot: RuntimeSnapshot;
}

/**
 * Primary desktop Control Deck designed for zero-dev-background Arabic gamers:
 * clean top bar, auto-collapsing 3-step guide, primary action strip, 2-column Bento studio,
 * and progressive-disclosure Settings & Support modal.
 */
export const ControlDeckView: React.FC<ControlDeckViewProps> = ({ snapshot }) => {
  const {
    settings,
    isAutoWatching,
    overlayState,
    history,
    lastCaptureDataUrl,
    openGptStatus,
    monetization,
    hotkeyConflicts
  } = snapshot;

  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<AdvancedModalTab>('quality');
  const [guideForceOpen, setGuideForceOpen] = useState(false);
  const [isWindowHidden, setIsWindowHidden] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.hidden : false
  );

  useEffect(() => {
    const onVisibility = () => setIsWindowHidden(document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const openModalTab = (tab: AdvancedModalTab) => {
    setModalTab(tab);
    setModalOpen(true);
  };

  const { isSpeaking } = useVoiceMasteringPlayer();
  const actions = useQalamActions(settings, overlayState, isSpeaking, () => {
    openModalTab('support');
  });
  const liveSettings = actions.effectiveSettings;

  const uiZoom = Math.max(0.85, Math.min(1.6, liveSettings.appearance.uiZoom ?? 1.0));
  const zoomPercent = Math.round(uiZoom * 100);
  const engineDisplay = resolveFriendlyEngineDisplay({
    ...snapshot,
    settings: liveSettings
  });
  const isProActive = hasProEntitlement(liveSettings.license);
  const showQuickStart =
    guideForceOpen || (!liveSettings.captureRegion && !liveSettings.onboardingDismissed);

  const handleDismissGuide = () => {
    setGuideForceOpen(false);
    if (!liveSettings.onboardingDismissed) {
      void actions.patchSettings({ onboardingDismissed: true });
    }
  };

  return (
    <div
      dir="rtl"
      className={`deck-shell ${isWindowHidden ? 'window-hidden' : ''}`}
      style={
        uiZoom === 1
          ? { width: '100vw', height: '100vh' }
          : {
              zoom: uiZoom,
              width: `${100 / uiZoom}vw`,
              height: `${100 / uiZoom}vh`
            }
      }
    >
      <DeckTopBar
        isAutoWatching={isAutoWatching}
        engineChipLabel={engineDisplay.chipLabel}
        isProActive={isProActive}
        hasLiveStoreLinks={Boolean(
          monetization?.isSupportConfigured ||
            monetization?.isCheckoutConfigured ||
            monetization?.isCloudPassConfigured ||
            monetization?.isLicenseStoreConfigured
        )}
        guideVisible={showQuickStart}
        zoomPercent={zoomPercent}
        onAdjustZoom={actions.adjustUiZoom}
        onResetZoom={actions.resetUiZoom}
        onToggleGuide={() => {
          if (showQuickStart) {
            handleDismissGuide();
          } else {
            setGuideForceOpen(true);
          }
        }}
        onOpenQuality={() => openModalTab('quality')}
        onOpenSupport={() => openModalTab('support')}
        onOpenSettings={() => setModalOpen(true)}
      />

      {!modalOpen && actions.statusBanner && (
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
          {showQuickStart && (
            <QuickStartStrip
              hasCaptureRegion={Boolean(liveSettings.captureRegion)}
              overlayLockHotkey={liveSettings.hotkeys.toggleOverlayLock}
              onDismiss={handleDismissGuide}
              onSelectRegion={() => void actions.handleOpenRegionSelector()}
            />
          )}

          <QuickControlPanel
            captureRegion={liveSettings.captureRegion}
            hotkeys={liveSettings.hotkeys}
            isAutoWatching={isAutoWatching}
            overlayLocked={liveSettings.overlayLocked}
            overlayVisible={liveSettings.overlayVisible}
            lastLatencyMs={overlayState.current?.latencyMs ?? null}
            onSelectRegion={() => void actions.handleOpenRegionSelector()}
            onTranslateNow={() => void actions.handleTranslateNow()}
            onToggleAutoWatch={() => void actions.handleToggleAutoWatch()}
            onToggleOverlayLock={() => void actions.handleToggleOverlayLock()}
            onToggleOverlayVisibility={() => void actions.handleToggleOverlayVisibility()}
            onMinimizeForPlay={() => void actions.handleMinimizeForPlay()}
          />

          <div className="deck-bento-grid">
            <PreviewStagePanel
              settings={liveSettings}
              overlayState={overlayState}
              onPatchSettings={(patch) => void actions.patchSettings(patch)}
              onAdjustFontSize={actions.adjustSubtitleFontSize}
              onSetFontSize={actions.setSubtitleFontSize}
              onCycleSample={() => void actions.handleCycleSample()}
            />

            <div className="deck-side-stack">
              <VoiceStudioPanel
                settings={liveSettings}
                isSpeaking={isSpeaking}
                isPreviewingVoice={actions.isPreviewingVoice}
                onPatchSettings={(patch) => void actions.patchSettings(patch)}
                onSetVolume={actions.setVoiceVolume}
                onSetRate={actions.setVoiceRate}
                onPreviewOrStop={() => void actions.handlePreviewOrStopVoice()}
              />

              <GameSetupCard
                settings={liveSettings}
                historyCount={history.length}
                freeProfileLimit={monetization?.freeProfileLimit ?? FREE_PROFILE_LIMIT}
                onPatchSettings={(patch) => void actions.patchSettings(patch)}
                onSaveProfile={actions.handleSaveProfile}
                onLoadProfile={(id) => void actions.handleLoadProfile(id)}
                onDeleteProfile={(id) => void actions.handleDeleteProfile(id)}
                onOpenTab={openModalTab}
              />
            </div>
          </div>
        </div>
      </main>

      <AdvancedSettingsModal
        isOpen={modalOpen}
        activeTab={modalTab}
        settings={liveSettings}
        openGptStatus={openGptStatus}
        monetization={monetization}
        hotkeyConflicts={hotkeyConflicts}
        history={history}
        lastCaptureDataUrl={lastCaptureDataUrl}
        isTestingConn={actions.isTestingConn}
        isActivatingLicense={actions.isActivatingLicense}
        statusBanner={actions.statusBanner}
        onDismissStatusBanner={actions.dismissStatusBanner}
        onClose={() => setModalOpen(false)}
        onChangeTab={setModalTab}
        onPatchSettings={(patch) => void actions.patchSettings(patch)}
        onTestConnection={() => void actions.handleTestConnection()}
        onClearHistory={() => void actions.handleClearHistory()}
        onExportHistory={(fmt) => void actions.handleExportHistory(fmt)}
        onExportGlossary={() => void actions.handleExportGlossary()}
        onImportGlossary={() => void actions.handleImportGlossary()}
        onActivateLicense={actions.handleActivateLicense}
        onDeactivateLicense={() => void actions.handleDeactivateLicense()}
        onOpenExternal={(url) => void actions.handleOpenExternal(url)}
        onResetHotkeys={() => void actions.handleResetHotkeys()}
      />
    </div>
  );
};
