import React from 'react';
import type {
  DialogueTranslation,
  OverlayAppearance,
  OverlayTranslationState
} from '../../shared/types';

interface SubtitleRendererCardProps {
  appearance: OverlayAppearance;
  overlayState: OverlayTranslationState;
  selectRegionHotkey?: string;
  translateOnceHotkey?: string;
  isPreviewStage?: boolean;
  hideWhenEmpty?: boolean;
}

export const SubtitleRendererCard: React.FC<SubtitleRendererCardProps> = ({
  appearance,
  overlayState,
  selectRegionHotkey = 'Alt+R',
  translateOnceHotkey: _translateOnceHotkey = 'Alt+Q',
  isPreviewStage = false,
  hideWhenEmpty = false
}) => {
  const current: DialogueTranslation | null = overlayState.current;
  const hasVisibleDialogue = Boolean(
    current && (current.arabicRaw.trim().length > 0 || current.choices.length > 0)
  );
  const isBusy =
    overlayState.status === 'translating' || overlayState.status === 'stabilizing';

  // When playing in-game with no text on screen, keep the overlay 100% invisible!
  if (!isPreviewStage && hideWhenEmpty && !hasVisibleDialogue && overlayState.status !== 'error') {
    return null;
  }

  const containerStyle: React.CSSProperties = (() => {
    if (appearance.theme === 'pure_outline') {
      return {
        background: 'transparent',
        border: 'none',
        padding: '10px 18px'
      };
    }

    if (appearance.theme === 'rpg_frame') {
      return {
        background: `rgba(11, 13, 18, ${appearance.bgOpacity})`,
        border: '1.5px solid rgba(229, 169, 94, 0.56)',
        boxShadow:
          '0 12px 32px rgba(0,0,0,0.68), inset 0 0 0 1px rgba(255,255,255,0.06)',
        borderRadius: '5px',
        padding: '15px 24px 13px'
      };
    }

    // Default: cinema_box
    return {
      background: `linear-gradient(180deg, rgba(11, 13, 18, ${Math.min(
        0.96,
        appearance.bgOpacity
      )}), rgba(7, 9, 13, ${Math.min(0.98, appearance.bgOpacity + 0.05)}))`,
      border: '1px solid rgba(255, 255, 255, 0.12)',
      borderTop: '2px solid #E5A95E',
      boxShadow: '0 14px 34px rgba(0, 0, 0, 0.75)',
      borderRadius: '10px',
      padding: '14px 24px'
    };
  })();

  const arabicTextStyle: React.CSSProperties = {
    fontSize: `${appearance.fontSizePx}px`,
    ['--sub-stroke' as string]: `${appearance.strokeWidthPx}px`
  };

  if (overlayState.status === 'error' && !current) {
    return (
      <div
        dir="rtl"
        style={{
          ...containerStyle,
          borderColor: 'rgba(248, 113, 113, 0.6)',
          textAlign: 'center'
        }}
      >
        <div
          style={{
            color: '#FCA5A5',
            fontSize: '15px',
            fontWeight: 600,
            lineHeight: 1.6
          }}
        >
          <bdi dir="rtl">{overlayState.messageAr}</bdi>
        </div>
      </div>
    );
  }

  if (!current) {
    return (
      <div
        dir="rtl"
        style={{
          ...containerStyle,
          textAlign: 'center'
        }}
      >
        <div
          className={`arabic-text cinema-stroked-arabic sub-font-${appearance.fontFamily} sub-color-${appearance.textColor}`}
          style={{
            ...arabicTextStyle,
            fontSize: `${Math.max(18, appearance.fontSizePx - 4)}px`,
            opacity: isPreviewStage ? 0.92 : 0.85
          }}
        >
          {isBusy ? (
            <span>جارٍ قراءة حوار اللعبة وترجمته...</span>
          ) : (
            <span>
              جاهز للترجمة — اضغط <span className="mono-ltr">[{selectRegionHotkey}]</span> لتحديد مكان الحوار وستبدأ الترجمة تلقائياً
            </span>
          )}
        </div>
      </div>
    );
  }

  const linesToRender =
    current.arabicLines.length > 0 ? current.arabicLines : [current.arabicFormatted];

  return (
    <div
      dir="rtl"
      style={{
        ...containerStyle,
        position: 'relative',
        width: '100%',
        ...(overlayState.status === 'error'
          ? { borderColor: 'rgba(248, 113, 113, 0.58)' }
          : {})
      }}
    >
      {/* Non-intrusive live error badge when an update failed while keeping prior line */}
      {overlayState.status === 'error' && (
        <div
          style={{
            marginBottom: '6px',
            padding: '4px 10px',
            borderRadius: '8px',
            background: 'rgba(127, 29, 29, 0.55)',
            border: '1px solid rgba(248, 113, 113, 0.45)',
            color: '#FECACA',
            fontSize: '12.5px',
            fontWeight: 600,
            textAlign: 'center'
          }}
        >
          <bdi dir="rtl">{overlayState.messageAr}</bdi>
        </div>
      )}

      {/* Static telemetry dot on live overlay (zero 60fps DWM compositing churn over games) */}
      {isBusy && (
        <span
          title="جارٍ تحديث السطر الجديد..."
          className={isPreviewStage ? 'live-dot' : undefined}
          style={{
            position: 'absolute',
            top: '10px',
            left: '12px',
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            display: 'inline-block',
            background:
              overlayState.status === 'translating' ? '#E28D65' : '#E5A95E'
          }}
        />
      )}

      {/* Speaker Nameplate */}
      {(current.speaker || current.speakerOriginal) && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent:
              appearance.theme === 'rpg_frame' ? 'flex-start' : 'center',
            gap: '8px',
            marginBottom: '6px'
          }}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding:
                appearance.theme === 'pure_outline' ? '0' : '2px 12px',
              borderRadius: '4px',
              background:
                appearance.theme === 'pure_outline'
                  ? 'transparent'
                  : 'rgba(229, 169, 94, 0.15)',
              border:
                appearance.theme === 'pure_outline'
                  ? 'none'
                  : '1px solid rgba(229, 169, 94, 0.4)',
              fontFamily: "'Changa', 'IBM Plex Sans Arabic', sans-serif",
              fontSize: `${Math.max(14, Math.round(appearance.fontSizePx * 0.62))}px`,
              fontWeight: 700,
              color: '#E5A95E',
              paintOrder: 'stroke fill',
              WebkitTextStroke:
                appearance.theme === 'pure_outline' ? '3px #050608' : '0px',
              textShadow: '0 2px 6px rgba(0,0,0,0.95)'
            }}
          >
            <bdi dir="auto">{current.speaker ?? current.speakerOriginal}</bdi>
            {appearance.showSpeakerOriginal &&
              current.speaker &&
              current.speakerOriginal &&
              current.speaker.toLowerCase() !==
                current.speakerOriginal.toLowerCase() && (
                <span
                  dir="ltr"
                  style={{
                    fontSize: '0.82em',
                    fontWeight: 500,
                    color: 'rgba(255, 224, 102, 0.8)'
                  }}
                >
                  ({current.speakerOriginal})
                </span>
              )}
          </span>
        </div>
      )}

      {/* Main Balanced Arabic Dialogue Lines */}
      {current.arabicRaw.trim().length > 0 && (
        <div
          style={{
            textAlign: appearance.theme === 'rpg_frame' ? 'right' : 'center'
          }}
        >
          {linesToRender.map((line, idx) => (
            <div
              key={idx}
              className={`arabic-text cinema-stroked-arabic sub-font-${appearance.fontFamily} sub-color-${appearance.textColor}`}
              style={arabicTextStyle}
            >
              <bdi dir="rtl">{line}</bdi>
            </div>
          ))}
        </div>
      )}

      {/* Player Dialogue Choices (if present) */}
      {current.choices.length > 0 && (
        <div
          style={{
            marginTop: current.arabicRaw.trim() ? '10px' : '2px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            alignItems: 'stretch'
          }}
        >
          {current.choices.map((choice) => (
            <div
              key={choice.index}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '5px 12px',
                borderRadius: '5px',
                background: 'rgba(255, 255, 255, 0.06)',
                borderRight: '3px solid #E5A95E'
              }}
            >
              <span
                className="mono-ltr"
                style={{
                  fontSize: '13px',
                  fontWeight: 700,
                  color: '#E5A95E',
                  minWidth: '24px'
                }}
              >
                [{choice.index}]
              </span>
              <span
                className={`arabic-text cinema-stroked-arabic sub-font-${appearance.fontFamily} sub-color-${appearance.textColor}`}
                style={{
                  fontSize: `${Math.max(16, Math.round(appearance.fontSizePx * 0.84))}px`,
                  ['--sub-stroke' as string]: `${Math.max(
                    2,
                    appearance.strokeWidthPx - 1
                  )}px`
                }}
              >
                <bdi dir="rtl">{choice.arabic}</bdi>
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Optional Original Source Subtitle Underneath (for bilingual gamers) */}
      {appearance.showOriginalText && current.originalText && (
        <div
          dir="ltr"
          style={{
            marginTop: '7px',
            textAlign: 'center',
            fontSize: `${Math.max(12, Math.round(appearance.fontSizePx * 0.5))}px`,
            color: 'rgba(226, 232, 240, 0.78)',
            textShadow: '0 1px 4px rgba(0,0,0,0.95)',
            fontWeight: 500
          }}
        >
          <bdi dir="auto">{current.originalText}</bdi>
        </div>
      )}
    </div>
  );
};
