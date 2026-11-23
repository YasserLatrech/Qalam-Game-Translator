import React from 'react';
import { Square, Volume2, VolumeX } from 'lucide-react';
import type { AppSettings, ArabicVoiceId } from '../../../../shared/types';
import {
  INSTANT_FREE_VOICES,
  STUDIO_KEY_VOICES
} from '../../../constants/deckPresets';
import { getMissingKeyVoiceHint } from '../../../utils/friendlyLabels';
import { KbdBadge } from '../../../components/ui/KbdBadge';
import { SectionHeader } from '../../../components/ui/SectionHeader';
import { ToggleSwitch } from '../../../components/ui/ToggleSwitch';

interface VoiceStudioPanelProps {
  settings: AppSettings;
  isSpeaking: boolean;
  isPreviewingVoice: boolean;
  onPatchSettings: (patch: Partial<AppSettings>) => void;
  onSetVolume: (volume: number) => void;
  onSetRate: (rate: number) => void;
  onPreviewOrStop: () => void;
}

/**
 * Companion Bento panel for Arabic neural voice selection (cleanly separated between
 * ready-now free voices and optional key-powered voices) plus optimistic volume/rate controls.
 */
export const VoiceStudioPanel: React.FC<VoiceStudioPanelProps> = ({
  settings,
  isSpeaking,
  isPreviewingVoice,
  onPatchSettings,
  onSetVolume,
  onSetRate,
  onPreviewOrStop
}) => {
  const { voice, hotkeys } = settings;
  const missingKeyHint = getMissingKeyVoiceHint(voice.voiceId, settings);

  const updateVoice = (patch: Partial<AppSettings['voice']>) => {
    onPatchSettings({
      voice: {
        ...voice,
        ...patch
      }
    });
  };

  return (
    <section className="ag-card deck-panel deck-panel--fill">
      <SectionHeader
        title="القراءة الصوتية"
        subtitle="صوت عربي طبيعي يقرأ الحوارات أثناء اللعب."
        titleAccessory={<KbdBadge shortcut={hotkeys.toggleVoice} />}
        leadingAccessory={
          <ToggleSwitch
            checked={voice.enabled}
            label="تفعيل القراءة الصوتية بالعربية"
            onToggle={() => updateVoice({ enabled: !voice.enabled })}
          />
        }
        trailingAccessory={
          <button
            type="button"
            className={`ag-btn panel-compact-btn ${isSpeaking ? 'ag-btn-live' : ''}`}
            disabled={isPreviewingVoice}
            onClick={onPreviewOrStop}
          >
            {isSpeaking ? (
              <>
                <Square size={14} />
                <span>إيقاف الصوت</span>
              </>
            ) : voice.enabled ? (
              <>
                <Volume2 size={15} />
                <span>{isPreviewingVoice ? 'جارٍ التحضير...' : 'سمّعني الصوت'}</span>
              </>
            ) : (
              <>
                <VolumeX size={15} />
                <span>تجربة الصوت</span>
              </>
            )}
          </button>
        }
      />

      <div>
        <label className="field-label">اختيار الصوت:</label>
        <select
          className="ag-select"
          value={voice.voiceId}
          onChange={(e) => updateVoice({ voiceId: e.target.value as ArabicVoiceId })}
        >
          <optgroup label="أصوات جاهزة مجاناً الآن (بدون إعداد)">
            {INSTANT_FREE_VOICES.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="أصوات استوديو متقدمة (عند إضافة مفتاح خاص)">
            {STUDIO_KEY_VOICES.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </optgroup>
        </select>
        {missingKeyHint && <p className="inline-hint-warn">{missingKeyHint}</p>}
      </div>

      <div className="deck-grid-2">
        <div>
          <div className="slider-head">
            <span style={{ color: 'var(--text-secondary)' }}>مستوى الصوت</span>
            <span className="mono-ltr">{Math.round(voice.volume * 100)}%</span>
          </div>
          <input
            type="range"
            className="ag-range"
            min={10}
            max={100}
            value={Math.round(voice.volume * 100)}
            style={{
              ['--range-pct' as string]: `${Math.round(((voice.volume * 100 - 10) / 90) * 100)}%`
            }}
            onChange={(e) => onSetVolume(Number(e.target.value) / 100)}
          />
        </div>

        <div>
          <div className="slider-head">
            <span style={{ color: 'var(--text-secondary)' }}>سرعة القراءة</span>
            <span className="mono-ltr">{voice.rate.toFixed(2)}x</span>
          </div>
          <input
            type="range"
            className="ag-range"
            min={80}
            max={135}
            value={Math.round(voice.rate * 100)}
            style={{
              ['--range-pct' as string]: `${Math.round(((voice.rate * 100 - 80) / 55) * 100)}%`
            }}
            onChange={(e) => onSetRate(Number(e.target.value) / 100)}
          />
        </div>
      </div>

      <div
        className="switch-row"
        onClick={() => updateVoice({ readChoices: !voice.readChoices })}
      >
        <span>قراءة خيارات اللاعب صوتياً عند ظهورها</span>
        <span onClick={(e) => e.stopPropagation()}>
          <ToggleSwitch
            size="sm"
            checked={voice.readChoices}
            label="قراءة خيارات اللاعب صوتياً عند ظهورها"
            onToggle={() => updateVoice({ readChoices: !voice.readChoices })}
          />
        </span>
      </div>
    </section>
  );
};
