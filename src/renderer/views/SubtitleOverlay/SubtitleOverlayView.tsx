import React, { useEffect } from 'react';
import { Lock, Move } from 'lucide-react';
import type { RuntimeSnapshot } from '../../../shared/types';
import { SubtitleRendererCard } from '../../components/SubtitleRendererCard';

interface SubtitleOverlayViewProps {
  snapshot: RuntimeSnapshot;
}

export const SubtitleOverlayView: React.FC<SubtitleOverlayViewProps> = ({
  snapshot
}) => {
  const { settings, overlayState } = snapshot;
  const isUnlocked = !settings.overlayLocked;

  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    document.body.style.overflow = 'hidden';
  }, []);

  return (
    <div
      style={{
        width: '100vw',
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: isUnlocked ? 'space-between' : 'flex-end',
        overflow: 'hidden',
        padding: isUnlocked ? '6px' : '4px 8px',
        border: isUnlocked ? '2px dashed #E5A95E' : 'none',
        borderRadius: '10px',
        background: isUnlocked ? 'rgba(229, 169, 94, 0.06)' : 'transparent'
      }}
    >
      {/* Drag & Lock Bar pinned cleanly at top when unlocked (Alt+L) — never clipped off-screen */}
      {isUnlocked && (
        <div
          dir="rtl"
          style={{
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '7px 14px',
            marginBottom: '6px',
            borderRadius: '9px',
            background: 'rgba(13, 15, 19, 0.94)',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.55)',
            color: '#F2EFE9',
            fontSize: '13.5px',
            fontWeight: 600,
            WebkitAppRegion: 'drag'
          } as React.CSSProperties}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            <Move size={15} color="#E5A95E" style={{ flexShrink: 0 }} />
            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              اسحب لتحريك مكان الترجمة أو غيّر حجم الإطار من الحواف
            </span>
          </div>

          <button
            type="button"
            onClick={() => void window.qalamApi.toggleOverlayLock()}
            style={
              {
                WebkitAppRegion: 'no-drag',
                flexShrink: 0,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '5px 12px',
                borderRadius: '7px',
                border: 'none',
                background: '#F2EFE9',
                color: '#0B0C0F',
                fontWeight: 700,
                fontSize: '13px',
                cursor: 'pointer'
              } as React.CSSProperties
            }
          >
            <Lock size={14} />
            <span>
              تثبيت للّعبة <bdi dir="ltr">({settings.hotkeys.toggleOverlayLock})</bdi>
            </span>
          </button>
        </div>
      )}

      <div
        style={
          {
            width: '100%',
            flex: isUnlocked ? 1 : undefined,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            overflowY: isUnlocked ? 'auto' : 'visible',
            WebkitAppRegion: isUnlocked ? 'drag' : 'no-drag'
          } as React.CSSProperties
        }
      >
        <div style={{ marginTop: 'auto', width: '100%' }}>
          <SubtitleRendererCard
            appearance={settings.appearance}
            overlayState={overlayState}
            selectRegionHotkey={settings.hotkeys.selectRegion}
            translateOnceHotkey={settings.hotkeys.translateOnce}
            hideWhenEmpty={!isUnlocked}
          />
        </div>
      </div>
    </div>
  );
};
