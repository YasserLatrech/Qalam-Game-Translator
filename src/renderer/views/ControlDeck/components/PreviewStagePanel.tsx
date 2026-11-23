import React from 'react';
import { Minus, Play, Plus } from 'lucide-react';
import type {
  AppSettings,
  ArabicFontFamily,
  ArabicStyleMode,
  OverlayTheme,
  OverlayTranslationState,
  SubtitleTextColor
} from '../../../../shared/types';
import {
  ARABIC_STYLE_OPTIONS,
  COLOR_OPTIONS,
  FONT_OPTIONS,
  THEME_OPTIONS
} from '../../../constants/deckPresets';
import { SubtitleRendererCard } from '../../../components/SubtitleRendererCard';
import { SectionHeader } from '../../../components/ui/SectionHeader';
import { ToggleSwitch } from '../../../components/ui/ToggleSwitch';

interface PreviewStagePanelProps {
  settings: AppSettings;
  overlayState: OverlayTranslationState;
  onPatchSettings: (patch: Partial<AppSettings>) => void;
  onAdjustFontSize: (delta: number) => void;
  onSetFontSize: (sizePx: number) => void;
  onCycleSample: () => void;
}

/**
 * Primary Bento workbench panel showing the live Arabic subtitle canvas over an atmospheric
 * game-scene stage, optimistic font size slider, Arabic localization mode switcher, and presets.
 */
export const PreviewStagePanel: React.FC<PreviewStagePanelProps> = ({
  settings,
  overlayState,
  onPatchSettings,
  onAdjustFontSize,
  onSetFontSize,
  onCycleSample
}) => {
  const { appearance } = settings;

  const updateAppearance = (patch: Partial<AppSettings['appearance']>) => {
    onPatchSettings({
      appearance: {
        ...appearance,
        ...patch
      }
    });
  };

  return (
    <section className="ag-card deck-panel deck-panel--fill">
      <SectionHeader
        title="شكل الترجمة وحجم الخط"
        subtitle="عاين الشريط وعدّل الحجم والأسلوب العربي مباشرة."
        trailingAccessory={
          <button
            type="button"
            className="ag-btn panel-compact-btn"
            onClick={onCycleSample}
          >
            <Play size={14} />
            <span>جرّب مثالاً</span>
          </button>
        }
      />

      <div className="preview-stage-box">
        <div className="preview-stage-card-wrap">
          <SubtitleRendererCard
            appearance={appearance}
            overlayState={overlayState}
            selectRegionHotkey={settings.hotkeys.selectRegion}
            translateOnceHotkey={settings.hotkeys.translateOnce}
            isPreviewStage={true}
          />
        </div>
      </div>

      <div className="font-size-bar">
        <span className="font-size-label">حجم خط الترجمة:</span>

        <button
          type="button"
          className="ag-btn font-size-step-btn"
          onClick={() => onAdjustFontSize(-2)}
          aria-label="تصغير خط الترجمة"
        >
          <Minus size={15} />
        </button>

        <input
          type="range"
          className="ag-range"
          min={20}
          max={58}
          value={appearance.fontSizePx}
          style={{
            ['--range-pct' as string]: `${Math.round(((appearance.fontSizePx - 20) / 38) * 100)}%`
          }}
          onChange={(e) => onSetFontSize(Number(e.target.value))}
        />

        <button
          type="button"
          className="ag-btn font-size-step-btn"
          onClick={() => onAdjustFontSize(2)}
          aria-label="تكبير خط الترجمة"
        >
          <Plus size={15} />
        </button>

        <span className="font-size-readout mono-ltr">{appearance.fontSizePx}px</span>
      </div>

      <div>
        <span className="field-label">أسلوب الصياغة العربية:</span>
        <div className="ag-segmented">
          {ARABIC_STYLE_OPTIONS.map((mode) => (
            <button
              key={mode.id}
              type="button"
              className={`ag-segment-btn ${settings.arabicStyle === mode.id ? 'active' : ''}`}
              onClick={() => onPatchSettings({ arabicStyle: mode.id as ArabicStyleMode })}
            >
              {mode.label}
            </button>
          ))}
        </div>
      </div>

      <div className="deck-grid-3">
        <div>
          <label className="field-label">نوع الخط:</label>
          <select
            className="ag-select"
            value={appearance.fontFamily}
            onChange={(e) =>
              updateAppearance({ fontFamily: e.target.value as ArabicFontFamily })
            }
          >
            {FONT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="field-label">لون النص:</label>
          <select
            className="ag-select"
            value={appearance.textColor}
            onChange={(e) =>
              updateAppearance({ textColor: e.target.value as SubtitleTextColor })
            }
          >
            {COLOR_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="field-label">خلفية الشريط:</label>
          <select
            className="ag-select"
            value={appearance.theme}
            onChange={(e) => updateAppearance({ theme: e.target.value as OverlayTheme })}
          >
            {THEME_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div
        className="switch-row"
        onClick={() => updateAppearance({ showOriginalText: !appearance.showOriginalText })}
      >
        <span>إظهار النص الأصلي أسفل الترجمة العربية (مفيد لتعلّم اللغة)</span>
        <span onClick={(e) => e.stopPropagation()}>
          <ToggleSwitch
            size="sm"
            checked={appearance.showOriginalText}
            label="إظهار النص الأصلي أسفل الترجمة العربية"
            onToggle={() => updateAppearance({ showOriginalText: !appearance.showOriginalText })}
          />
        </span>
      </div>
    </section>
  );
};
