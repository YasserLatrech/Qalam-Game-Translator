import React from 'react';
import {
  Check,
  Crosshair,
  Eye,
  EyeOff,
  Gauge,
  Lock,
  Minimize2,
  Radio,
  Unlock,
  Zap
} from 'lucide-react';
import type { CaptureRegion, HotkeyConfig } from '../../../../shared/types';
import { KbdBadge } from '../../../components/ui/KbdBadge';
import { SectionHeader } from '../../../components/ui/SectionHeader';

interface QuickControlPanelProps {
  captureRegion: CaptureRegion | null;
  hotkeys: HotkeyConfig;
  isAutoWatching: boolean;
  overlayLocked: boolean;
  overlayVisible: boolean;
  lastLatencyMs?: number | null;
  onSelectRegion: () => void;
  onTranslateNow: () => void;
  onToggleAutoWatch: () => void;
  onToggleOverlayLock: () => void;
  onToggleOverlayVisibility: () => void;
  onMinimizeForPlay: () => void;
}

/**
 * Primary gamer-friendly action bar with context-smart Hero CTA:
 * highlights Region Selection first, then shifts primary emphasis to Auto-Watch + Minimize for Play.
 */
export const QuickControlPanel: React.FC<QuickControlPanelProps> = ({
  captureRegion,
  hotkeys,
  isAutoWatching,
  overlayLocked,
  overlayVisible,
  lastLatencyMs,
  onSelectRegion,
  onTranslateNow,
  onToggleAutoWatch,
  onToggleOverlayLock,
  onToggleOverlayVisibility,
  onMinimizeForPlay
}) => {
  const hasRegion = Boolean(captureRegion);

  return (
    <section className="ag-card deck-panel">
      <SectionHeader
        title="التحكم السريع"
        subtitle="حدّد مكان حوار اللعبة مرّة واحدة، وستظهر الترجمة وتُقرأ تلقائياً أثناء اللعب."
        trailingAccessory={
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {typeof lastLatencyMs === 'number' && lastLatencyMs > 0 && (
              <span
                className="panel-meta-pill panel-meta-pill--shield mono-ltr"
                title="سرعة آخر ترجمة"
              >
                <Gauge size={12} color="var(--accent-warm)" />
                <span>{lastLatencyMs}ms</span>
              </span>
            )}

            {captureRegion ? (
              <span
                className="panel-meta-pill panel-meta-pill--ok"
                title={`أبعاد المربع المحدّد: ${captureRegion.width} × ${captureRegion.height}`}
              >
                <Check size={13} />
                <span>منطقة الحوار جاهزة</span>
              </span>
            ) : (
              <span className="panel-meta-pill panel-meta-pill--warn">
                الخطوة ١: حدّد مكان الحوار
              </span>
            )}

            {captureRegion && (
              <button
                type="button"
                className="ag-btn panel-compact-btn"
                onClick={onMinimizeForPlay}
                title="تصغير هذه النافذة إلى شريط المهام لتعود إلى لعبتك مع بقاء الترجمة شغّالة"
              >
                <Minimize2 size={13} />
                <span>تصغير للعب</span>
              </button>
            )}
          </div>
        }
      />

      <div className="quick-action-bar">
        <button
          type="button"
          className={`ag-btn quick-action-btn ${!hasRegion ? 'ag-btn-hero' : ''}`}
          onClick={onSelectRegion}
        >
          <span className="quick-action-label">
            <Crosshair size={15} />
            <span>{captureRegion ? 'تغيير المنطقة' : 'تحديد الحوار'}</span>
          </span>
          <KbdBadge shortcut={hotkeys.selectRegion} />
        </button>

        <button
          type="button"
          className={`ag-btn quick-action-btn ${
            isAutoWatching ? 'ag-btn-live' : hasRegion ? 'ag-btn-hero' : ''
          }`}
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
          className="ag-btn quick-action-btn"
          onClick={onToggleOverlayLock}
          title="فتح قفل الشريط لتحريكه بالماوس فوق اللعبة"
        >
          <span className="quick-action-label">
            {overlayLocked ? <Lock size={15} /> : <Unlock size={15} color="#E5A95E" />}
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
};
