import React from 'react';
import { HelpCircle, HeartHandshake, Minus, Plus, Settings2, Sparkles } from 'lucide-react';

interface DeckTopBarProps {
  isAutoWatching: boolean;
  engineChipLabel: string;
  isProActive: boolean;
  hasLiveStoreLinks: boolean;
  guideVisible: boolean;
  zoomPercent: number;
  onAdjustZoom: (delta: number) => void;
  onResetZoom: () => void;
  onToggleGuide: () => void;
  onOpenQuality: () => void;
  onOpenSupport: () => void;
  onOpenSettings: () => void;
}

/**
 * Clean 48px studio top bar showing live status, friendly mode badge,
 * optional Support/Pro entry, quick guide toggle, zoom stepper, and settings.
 */
export const DeckTopBar: React.FC<DeckTopBarProps> = ({
  isAutoWatching,
  engineChipLabel,
  isProActive,
  hasLiveStoreLinks,
  guideVisible,
  zoomPercent,
  onAdjustZoom,
  onResetZoom,
  onToggleGuide,
  onOpenQuality,
  onOpenSupport,
  onOpenSettings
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
        <span>{isAutoWatching ? 'يراقب اللعبة الآن' : 'جاهز للترجمة'}</span>
      </span>
    </div>

    <div className="deck-topbar-group">
      <button
        type="button"
        className="deck-engine-chip"
        onClick={onOpenQuality}
        title="تغيير وضع جودة الترجمة أو إضافة مفتاح مجاني"
      >
        <Sparkles size={14} />
        <bdi dir="auto">{engineChipLabel}</bdi>
      </button>

      <button
        type="button"
        className={`deck-support-chip ${isProActive ? 'deck-support-chip--pro' : ''}`}
        onClick={onOpenSupport}
        title="مزايا قَلَم بلس ودعم تطوير البرنامج"
      >
        <HeartHandshake size={14} />
        <span>
          {isProActive ? 'قَلَم بلس ✓' : hasLiveStoreLinks ? 'دعم قَلَم / بلس' : 'قَلَم بلس والدعم'}
        </span>
      </button>

      <button
        type="button"
        className={`ag-btn ag-btn-ghost deck-help-btn ${guideVisible ? 'active' : ''}`}
        onClick={onToggleGuide}
        title="عرض خطوات البدء السريع ونصيحة شاشة اللعبة"
      >
        <HelpCircle size={15} />
        <span>دليل البدء</span>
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
          title="إعادة التكبير الافتراضي (100%)"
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

      <button type="button" className="ag-btn" onClick={onOpenSettings}>
        <Settings2 size={16} />
        <span>الإعدادات</span>
      </button>
    </div>
  </header>
);
