import React from 'react';
import { Square, Volume2, VolumeX } from 'lucide-react';
import type { AppSettings, ArabicVoiceId } from '../../../../shared/types';
import { ARABIC_VOICES } from '../../../constants/deckPresets';
import { KbdBadge } from '../../../components/ui/KbdBadge';
import { SectionHeader } from '../../../components/ui/SectionHeader';
import { ToggleSwitch } from '../../../components/ui/ToggleSwitch';

interface VoiceStudioPanelProps {
  settings: AppSettings;
  isSpeaking: boolean;
  isPreviewingVoice: boolean;
  onPatchSettings: (patch: Partial<AppSettings>) => void;
  onPreviewOrStop: () => void;
}

/**
 * Companion Bento panel for Arabic neural voice selection, live auditioning,
 * and volume/rate mastering controls.
 */
export const VoiceStudioPanel: React.FC<VoiceStudioPanelProps> = ({
  settings,
  isSpeaking,
  isPreviewingVoice,
  onPatchSettings,
  onPreviewOrStop
}) => {
  const { voice, hotkeys } = settings;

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
        subtitle="صوت نسائي عربي طبيعي ومباشر."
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
        <label className="field-label">الصوت النسائي:</label>
        <select
          className="ag-select"
          value={voice.voiceId}
          onChange={(e) => updateVoice({ voiceId: e.target.value as ArabicVoiceId })}
        >
          {ARABIC_VOICES.map((v) => (
            <option key={v.id} value={v.id}>
              {v.label}
            </option>
          ))}
        </select>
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
            onChange={(e) => updateVoice({ volume: Number(e.target.value) / 100 })}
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
            onChange={(e) => updateVoice({ rate: Number(e.target.value) / 100 })}
          />
        </div>
      </div>

      <label className="inline-check-label" style={{ color: 'var(--text-secondary)' }}>
        <input
          type="checkbox"
          checked={voice.readChoices}
          onChange={(e) => updateVoice({ readChoices: e.target.checked })}
        />
        <span>قراءة خيارات اللاعب صوتياً عند ظهورها</span>
      </label>
    </section>
  );
};
