import React, { useState } from 'react';
import { BookOpen, Check, History, Plus, SlidersHorizontal, Trash2, X } from 'lucide-react';
import type {
  AppSettings,
  GameGenrePreset,
  SourceOcrLanguage
} from '../../../../shared/types';
import {
  GAME_GENRE_OPTIONS,
  GAME_PERF_PRESETS,
  SOURCE_LANGUAGE_OPTIONS
} from '../../../constants/deckPresets';
import { SectionHeader } from '../../../components/ui/SectionHeader';

export type AdvancedModalTab = 'quality' | 'glossary' | 'history' | 'support';

interface GameSetupCardProps {
  settings: AppSettings;
  historyCount: number;
  freeProfileLimit: number;
  onPatchSettings: (patch: Partial<AppSettings>) => void;
  onSaveProfile: (name: string) => Promise<boolean>;
  onLoadProfile: (profileId: string) => void;
  onDeleteProfile: (profileId: string) => void;
  onOpenTab: (tab: AdvancedModalTab) => void;
}

/**
 * Gamer-friendly Game Setup & Saved Profiles Bento card: puts game language,
 * game genre, saved per-game profiles, and direct modal shortcuts in plain sight.
 */
export const GameSetupCard: React.FC<GameSetupCardProps> = ({
  settings,
  historyCount,
  freeProfileLimit,
  onPatchSettings,
  onSaveProfile,
  onLoadProfile,
  onDeleteProfile,
  onOpenTab
}) => {
  const [creatingProfile, setCreatingProfile] = useState(false);
  const [profileName, setProfileName] = useState('');

  const profiles = settings.profiles ?? [];
  const activeProfileId = settings.activeProfileId ?? '';
  const isPro = settings.license?.tier === 'pro' && settings.license.status === 'active';

  const submitProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileName.trim()) return;
    const ok = await onSaveProfile(profileName.trim());
    if (ok) {
      setProfileName('');
      setCreatingProfile(false);
    }
  };

  return (
    <section className="ag-card deck-panel">
      <SectionHeader
        title="إعدادات اللعبة والملفات"
        subtitle="اختر لغة ونوع لعبتك واحفظ مكان الحوار لكل لعبة."
      />

      <div className="deck-grid-2">
        <div>
          <label className="field-label">لغة اللعبة:</label>
          <select
            className="ag-select"
            value={settings.sourceLanguage}
            onChange={(e) =>
              onPatchSettings({
                sourceLanguage: e.target.value as SourceOcrLanguage
              })
            }
          >
            {SOURCE_LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="field-label">نوع اللعبة:</label>
          <select
            className="ag-select"
            value={settings.gameGenre}
            onChange={(e) =>
              onPatchSettings({
                gameGenre: e.target.value as GameGenrePreset
              })
            }
          >
            {GAME_GENRE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.shortLabel}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <span className="field-label">أداء المراقبة وحماية فريمات اللعبة:</span>
        <div className="ag-segmented">
          {GAME_PERF_PRESETS.map((preset) => {
            const isSelected =
              preset.intervalMs === 340
                ? settings.watchIntervalMs >= 280 && settings.watchIntervalMs <= 420
                : preset.intervalMs === 580
                  ? settings.watchIntervalMs > 420
                  : settings.watchIntervalMs < 280;
            return (
              <button
                key={preset.intervalMs}
                type="button"
                title={preset.hint}
                className={`ag-segment-btn ${isSelected ? 'active' : ''}`}
                onClick={() => onPatchSettings({ watchIntervalMs: preset.intervalMs })}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="profile-bar">
        <div className="profile-bar-head">
          <span className="field-label" style={{ marginBottom: 0 }}>
            ملفات الألعاب المحفوظة{' '}
            {!isPro && (
              <span className="mono-ltr" style={{ color: 'var(--text-muted)' }}>
                ({profiles.length}/{freeProfileLimit})
              </span>
            )}
          </span>
          {!creatingProfile && (
            <button
              type="button"
              className="ag-btn ag-btn-ghost profile-add-btn"
              onClick={() => setCreatingProfile(true)}
            >
              <Plus size={13} />
              <span>حفظ اللعبة الحالية</span>
            </button>
          )}
        </div>

        {creatingProfile ? (
          <form onSubmit={(e) => void submitProfile(e)} className="profile-save-form">
            <input
              type="text"
              className="ag-input"
              placeholder="اسم اللعبة (مثال: The Witcher 3)"
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              autoFocus
            />
            <button
              type="submit"
              className="ag-btn ag-btn-primary panel-compact-btn"
              disabled={!profileName.trim()}
            >
              <Check size={14} />
              <span>حفظ</span>
            </button>
            <button
              type="button"
              className="ag-btn ag-btn-ghost panel-compact-btn"
              onClick={() => {
                setCreatingProfile(false);
                setProfileName('');
              }}
              aria-label="إلغاء الحفظ"
            >
              <X size={14} />
            </button>
          </form>
        ) : (
          <div className="profile-select-row">
            <select
              className="ag-select"
              value={activeProfileId}
              onChange={(e) => {
                if (e.target.value) {
                  onLoadProfile(e.target.value);
                }
              }}
            >
              <option value="">
                {profiles.length === 0
                  ? 'لا توجد ألعاب محفوظة بعد...'
                  : 'اختر ملف لعبة للتبديل السريع...'}
              </option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            {activeProfileId && profiles.some((p) => p.id === activeProfileId) && (
              <button
                type="button"
                className="ag-btn ag-btn-ghost panel-compact-btn"
                onClick={() => onDeleteProfile(activeProfileId)}
                title="حذف ملف اللعبة المختار"
                aria-label="حذف ملف اللعبة"
              >
                <Trash2 size={14} color="var(--accent-danger)" />
              </button>
            )}
          </div>
        )}
      </div>

      <div className="engine-summary-actions">
        <button
          type="button"
          className="ag-btn engine-link-btn"
          onClick={() => onOpenTab('glossary')}
        >
          <BookOpen size={14} />
          <span>الأسماء ({settings.glossary.length})</span>
        </button>

        <button
          type="button"
          className="ag-btn engine-link-btn"
          onClick={() => onOpenTab('history')}
        >
          <History size={14} />
          <span>السجل ({historyCount})</span>
        </button>

        <button
          type="button"
          className="ag-btn engine-link-btn"
          onClick={() => onOpenTab('quality')}
        >
          <SlidersHorizontal size={14} />
          <span>جودة الترجمة</span>
        </button>
      </div>
    </section>
  );
};
