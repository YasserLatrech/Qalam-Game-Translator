import React from 'react';
import { Crosshair, Eye, EyeOff, Lock, Radio, Unlock, Zap } from 'lucide-react';
import type { CaptureRegion, HotkeyConfig } from '../../../../shared/types';
import { KbdBadge } from '../../../components/ui/KbdBadge';
import { SectionHeader } from '../../../components/ui/SectionHeader';

interface QuickControlPanelProps {
  captureRegion: CaptureRegion | null;
  hotkeys: HotkeyConfig;
  isAutoWatching: boolean;
  overlayLocked: boolean;
  overlayVisible: boolean;
  onSelectRegion: () => void;
  onTranslateNow: () => void;
  onToggleAutoWatch: () => void;
  onToggleOverlayLock: () => void;
  onToggleOverlayVisibility: () => void;
}

/**
 * Full-width primary command toolbar housing region capture, instant translation,
 * auto-watch monitoring, and overlay lock/visibility actions.
 */
export const QuickControlPanel: React.FC<QuickControlPanelProps> = ({
  captureRegion,
  hotkeys,
  isAutoWatching,
  overlayLocked,
  overlayVisible,
  onSelectRegion,
  onTranslateNow,
  onToggleAutoWatch,
  onToggleOverlayLock,
  onToggleOverlayVisibility
}) => (
  <section className="ag-card deck-panel">
    <SectionHeader
      title="التحكم السريع"
      subtitle="حدّد مكان حوار اللعبة مرّة واحدة، وستظهر الترجمة وتُقرأ تلقائياً أثناء اللعب."
      trailingAccessory={
        captureRegion ? (
          <span className="panel-meta-pill mono-ltr">
            {captureRegion.width} × {captureRegion.height} px
          </span>
        ) : (
          <span className="panel-meta-pill panel-meta-pill--warn">
            لم تُحدّد منطقة الحوار بعد
          </span>
        )
      }
    />

    <div className="quick-action-bar">
      <button
        type="button"
        className="ag-btn ag-btn-primary quick-action-btn"
        onClick={onSelectRegion}
      >
        <span className="quick-action-label">
          <Crosshair size={15} />
          <span>تحديد الحوار</span>
        </span>
        <KbdBadge shortcut={hotkeys.selectRegion} />
      </button>

      <button
        type="button"
        className="ag-btn quick-action-btn"
        onClick={onTranslateNow}
      >
        <span className="quick-action-label">
          <Zap size={15} />
          <span>ترجم الآن</span>
        </span>
        <KbdBadge shortcut={hotkeys.translateOnce} />
      </button>

      <button
        type="button"
        className={`ag-btn quick-action-btn ${isAutoWatching ? 'ag-btn-live' : ''}`}
        onClick={onToggleAutoWatch}
      >
        <span className="quick-action-label">
          <Radio size={15} />
          <span>{isAutoWatching ? 'إيقاف التلقائي' : 'مراقبة تلقائية'}</span>
        </span>
        <KbdBadge shortcut={hotkeys.toggleAutoWatch} />
      </button>

      <button
        type="button"
        className="ag-btn quick-action-btn"
        onClick={onToggleOverlayLock}
        title="فتح قفل الشريط لتحريكه بالماوس فوق اللعبة"
      >
        <span className="quick-action-label">
          {overlayLocked ? <Lock size={15} /> : <Unlock size={15} color="#E5B567" />}
          <span>{overlayLocked ? 'تحريك الشريط' : 'تثبيت الشريط'}</span>
        </span>
        <KbdBadge shortcut={hotkeys.toggleOverlayLock} />
      </button>

      <button
        type="button"
        className="ag-btn quick-action-btn"
        onClick={onToggleOverlayVisibility}
        title="إظهار أو إخفاء شريط الترجمة"
      >
        <span className="quick-action-label">
          {overlayVisible ? <Eye size={15} /> : <EyeOff size={15} />}
          <span>{overlayVisible ? 'إخفاء الشريط' : 'إظهار الشريط'}</span>
        </span>
        <KbdBadge shortcut={hotkeys.toggleOverlayVisible} />
      </button>
    </div>
  </section>
);
