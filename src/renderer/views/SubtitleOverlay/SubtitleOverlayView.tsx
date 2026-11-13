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
        justifyContent: 'flex-end',
        padding: isUnlocked ? '6px' : '4px 8px',
        border: isUnlocked ? '2px dashed #FFB020' : 'none',
        borderRadius: '8px',
        background: isUnlocked ? 'rgba(255, 176, 32, 0.06)' : 'transparent'
      }}
    >
      {/* Drag & Lock Bar shown ONLY when unlocked (Alt+L) */}
      {isUnlocked && (
        <div
          dir="rtl"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '7px 14px',
            marginBottom: '6px',
            borderRadius: '8px',
            background: 'rgba(16, 17, 20, 0.94)',
            border: '1px solid rgba(255, 255, 255, 0.22)',
            color: '#F3F4F6',
            fontSize: '14.5px',
            fontWeight: 600,
            WebkitAppRegion: 'drag'
          } as React.CSSProperties}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Move size={16} />
            <span>اسحب لتحريك مكان الترجمة أو غيّر حجم الإطار من الحواف</span>
          </div>

          <button
            type="button"
            onClick={() => void window.qalamApi.toggleOverlayLock()}
            style={
              {
                WebkitAppRegion: 'no-drag',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '5px 12px',
                borderRadius: '6px',
                border: 'none',
                background: '#F3F4F6',
                color: '#101114',
                fontWeight: 700,
                fontSize: '13.5px',
                cursor: 'pointer'
              } as React.CSSProperties
            }
          >
            <Lock size={14} />
            <span>
              تثبيت للّعبة <bdi dir="ltr">(Alt+L)</bdi>
            </span>
          </button>
        </div>
      )}

      <div
        style={
          {
            width: '100%',
            WebkitAppRegion: isUnlocked ? 'drag' : 'no-drag'
          } as React.CSSProperties
        }
      >
        <SubtitleRendererCard
          appearance={settings.appearance}
          overlayState={overlayState}
          hideWhenEmpty={!isUnlocked}
        />
      </div>
    </div>
  );
};
