import React from 'react';
import { Cpu, Minus, Plus, Settings2 } from 'lucide-react';

interface DeckTopBarProps {
  isAutoWatching: boolean;
  engineLabel: string;
  zoomPercent: number;
  onAdjustZoom: (delta: number) => void;
  onResetZoom: () => void;
  onOpenProviders: () => void;
  onOpenAdvanced: () => void;
}

/**
 * Fixed 56px studio top bar displaying identity, live status, engine chip,
 * UI zoom stepper, and settings modal trigger.
 */
export const DeckTopBar: React.FC<DeckTopBarProps> = ({
  isAutoWatching,
  engineLabel,
  zoomPercent,
  onAdjustZoom,
  onResetZoom,
  onOpenProviders,
  onOpenAdvanced
}) => (
  <header className="deck-topbar">
    <div className="deck-topbar-group">
      <div className="deck-brand-mark" aria-hidden="true">
        ق
      </div>
      <span className="deck-brand-title">قَلَم</span>

      <span
        className={`deck-status-pill ${isAutoWatching ? 'deck-status-pill--live' : ''}`}
      >
        {isAutoWatching && (
          <span className="live-dot" style={{ background: 'var(--accent-live)' }} />
        )}
        <span>{isAutoWatching ? 'المراقبة التلقائية شغّالة' : 'جاهز للترجمة'}</span>
      </span>
    </div>

    <div className="deck-topbar-group">
      <button
        type="button"
        className="deck-engine-chip"
        onClick={onOpenProviders}
        title="تغيير محرّك الترجمة أو مفاتيح الذكاء الاصطناعي"
      >
        <Cpu size={14} />
        <bdi dir="auto">{engineLabel}</bdi>
      </button>

      <div className="deck-zoom-stepper" title="تكبير أو تصغير واجهة البرنامج">
        <button
          type="button"
          className="ag-btn ag-btn-ghost deck-zoom-btn"
          onClick={() => onAdjustZoom(-0.1)}
          aria-label="تصغير الواجهة"
        >
          <Minus size={14} />
        </button>
        <button
          type="button"
          onClick={onResetZoom}
          className="deck-zoom-readout mono-ltr"
          title="إعادة التكبير الافتراضي (125%)"
        >
          {zoomPercent}%
        </button>
        <button
          type="button"
          className="ag-btn ag-btn-ghost deck-zoom-btn"
          onClick={() => onAdjustZoom(0.1)}
          aria-label="تكبير الواجهة"
        >
          <Plus size={14} />
        </button>
      </div>

      <button type="button" className="ag-btn" onClick={onOpenAdvanced}>
        <Settings2 size={16} />
        <span>الإعدادات المتقدمة</span>
      </button>
    </div>
  </header>
);
