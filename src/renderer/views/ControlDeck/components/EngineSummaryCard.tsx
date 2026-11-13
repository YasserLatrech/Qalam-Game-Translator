import React from 'react';
import { BookOpen, Cpu, History } from 'lucide-react';
import type { AppSettings } from '../../../../shared/types';
import { GAME_GENRE_OPTIONS, SOURCE_LANGUAGE_OPTIONS } from '../../../constants/deckPresets';
import { SectionHeader } from '../../../components/ui/SectionHeader';

export type AdvancedModalTab = 'providers' | 'glossary' | 'history';

interface EngineSummaryCardProps {
  settings: AppSettings;
  engineLabel: string;
  historyCount: number;
  onOpenTab: (tab: AdvancedModalTab) => void;
}

/**
 * Compact Bento summary tile surfacing the active AI engine, language/genre preset,
 * glossary size, and direct modal shortcuts without crowding the main canvas.
 */
export const EngineSummaryCard: React.FC<EngineSummaryCardProps> = ({
  settings,
  engineLabel,
  historyCount,
  onOpenTab
}) => {
  const sourceLabel =
    SOURCE_LANGUAGE_OPTIONS.find((opt) => opt.value === settings.sourceLanguage)?.label ??
    settings.sourceLanguage;
  const genreLabel =
    GAME_GENRE_OPTIONS.find((opt) => opt.value === settings.gameGenre)?.shortLabel ??
    settings.gameGenre;

  return (
    <section className="ag-card deck-panel">
      <SectionHeader
        title="المحرّك وسياق اللعبة"
        subtitle="ملخّص الذكاء الاصطناعي والقاموس المخصّص."
      />

      <div className="engine-summary-grid">
        <div className="engine-stat-tile">
          <span className="engine-stat-label">المحرّك النشط</span>
          <span className="engine-stat-value">
            <bdi dir="auto">{engineLabel}</bdi>
          </span>
        </div>

        <div className="engine-stat-tile">
          <span className="engine-stat-label">سجل الجلسة</span>
          <span className="engine-stat-value">
            <bdi dir="rtl">
              <bdi dir="ltr">{historyCount}</bdi> سطر · <bdi dir="ltr">{settings.glossary.length}</bdi> اسم
            </bdi>
          </span>
        </div>

        <div className="engine-stat-tile">
          <span className="engine-stat-label">لغة اللعبة</span>
          <span className="engine-stat-value">
            <bdi dir="auto">{sourceLabel}</bdi>
          </span>
        </div>

        <div className="engine-stat-tile">
          <span className="engine-stat-label">الأسلوب والعالم</span>
          <span className="engine-stat-value">
            <bdi dir="auto">{genreLabel}</bdi>
          </span>
        </div>
      </div>

      <div className="engine-summary-actions">
        <button
          type="button"
          className="ag-btn engine-link-btn"
          onClick={() => onOpenTab('providers')}
        >
          <Cpu size={14} />
          <span>المحرّك والمفاتيح</span>
        </button>

        <button
          type="button"
          className="ag-btn engine-link-btn"
          onClick={() => onOpenTab('glossary')}
        >
          <BookOpen size={14} />
          <span>قاموس الأسماء</span>
        </button>

        <button
          type="button"
          className="ag-btn engine-link-btn"
          onClick={() => onOpenTab('history')}
        >
          <History size={14} />
          <span>السجل والاختصارات</span>
        </button>
      </div>
    </section>
  );
};
