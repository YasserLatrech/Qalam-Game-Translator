import React from 'react';
import { CheckCircle2, Crosshair, Monitor, Sparkles, X } from 'lucide-react';

interface QuickStartStripProps {
  hasCaptureRegion: boolean;
  overlayLockHotkey?: string;
  onDismiss: () => void;
  onSelectRegion: () => void;
}

/**
 * Calm 3-step visual onboarding guide built for non-technical gamers.
 * Shows automatically on first run before a region is chosen, or on demand via Top Bar Help.
 */
export const QuickStartStrip: React.FC<QuickStartStripProps> = ({
  hasCaptureRegion,
  overlayLockHotkey = 'Alt+L',
  onDismiss,
  onSelectRegion
}) => (
  <section className="ag-card quickstart-card" aria-label="دليل البدء السريع">
    <div className="quickstart-head">
      <div className="quickstart-title-row">
        <Sparkles size={15} color="var(--accent-warm)" />
        <span className="quickstart-title">ابدأ خلال ١٠ ثوانٍ — بدون أي حسابات أو إعدادات معقّدة</span>
      </div>

      <button
        type="button"
        className="ag-btn ag-btn-ghost quickstart-dismiss"
        onClick={onDismiss}
        title="إخفاء الدليل"
      >
        <X size={14} />
        <span>إخفاء الدليل</span>
      </button>
    </div>

    <div className="quickstart-steps">
      <div className="quickstart-step">
        <div className="quickstart-step-badge">1</div>
        <div className="quickstart-step-body">
          <div className="quickstart-step-heading">
            <Monitor size={13} color="#A6ACB8" />
            <span>شاشة اللعبة</span>
          </div>
          <p className="quickstart-step-text">
            اختر <bdi dir="ltr">Borderless Windowed</bdi> في اللعبة لتطفو الترجمة فوقها.
          </p>
        </div>
      </div>

      <div className="quickstart-step">
        <div className="quickstart-step-badge">2</div>
        <div className="quickstart-step-body">
          <div className="quickstart-step-heading">
            <Crosshair size={13} color="#34D399" />
            <span>حدّد مكان الكلام</span>
          </div>
          <p className="quickstart-step-text">
            اضغط{' '}
            <button
              type="button"
              className="quickstart-inline-link"
              onClick={onSelectRegion}
            >
              تحديد الحوار
            </button>{' '}
            وارسم مربعاً حول صندوق الترجمة.
          </p>
        </div>
      </div>

      <div className="quickstart-step">
        <div className="quickstart-step-badge">3</div>
        <div className="quickstart-step-body">
          <div className="quickstart-step-heading">
            <CheckCircle2 size={13} color="var(--accent-warm)" />
            <span>العب مباشرةً!</span>
          </div>
          <p className="quickstart-step-text">
            تعمل الترجمة والصوت تلقائياً. لتحريك الشريط اضغط{' '}
            <span className="kbd-badge">{overlayLockHotkey}</span>.
          </p>
        </div>
      </div>
    </div>

    {hasCaptureRegion && (
      <div className="quickstart-footnote">
        ✓ تم تحديد منطقة الحوار بنجاح — يمكنك الضغط على «تصغير للعب» أو متابعة اللعبة مباشرة.
      </div>
    )}
  </section>
);
