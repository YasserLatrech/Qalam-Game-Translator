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
            padding: '5px 12px',
            marginBottom: '6px',
            borderRadius: '6px',
            background: 'rgba(12, 14, 18, 0.94)',
            border: '1px solid rgba(255, 176, 32, 0.55)',
            color: '#FFB020',
            fontSize: '12px',
            fontWeight: 600,
            WebkitAppRegion: 'drag'
          } as React.CSSProperties}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
            <Move size={14} />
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
                gap: '5px',
                padding: '3px 10px',
                borderRadius: '4px',
                border: '1px solid #FFB020',
                background: '#FFB020',
                color: '#0B0C0E',
                fontWeight: 700,
                fontSize: '11px',
                cursor: 'pointer'
              } as React.CSSProperties
            }
          >
            <Lock size={12} />
            <span>قفل الماوس للعبة (Alt+L)</span>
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
        />
      </div>
    </div>
  );
};
