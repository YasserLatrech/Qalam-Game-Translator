import React, { useEffect, useState } from 'react';
import { Crosshair } from 'lucide-react';
import type { CaptureRegion } from '../../../shared/types';

interface DragPoint {
  x: number;
  y: number;
}

interface DisplayMeta {
  displayId: number;
  boundsX: number;
  boundsY: number;
  boundsWidth: number;
  boundsHeight: number;
  scaleFactor: number;
}

function parseDisplayMeta(): DisplayMeta {
  const hash = window.location.hash;
  const qIndex = hash.indexOf('?');
  const params = new URLSearchParams(qIndex !== -1 ? hash.slice(qIndex + 1) : '');
  return {
    displayId: Number(params.get('displayId') ?? '0'),
    boundsX: Number(params.get('boundsX') ?? '0'),
    boundsY: Number(params.get('boundsY') ?? '0'),
    boundsWidth: Number(params.get('boundsWidth') ?? String(window.innerWidth || 1920)),
    boundsHeight: Number(params.get('boundsHeight') ?? String(window.innerHeight || 1080)),
    scaleFactor: Number(params.get('scaleFactor') ?? '1')
  };
}

export const RegionSelectorView: React.FC = () => {
  const [startPt, setStartPt] = useState<DragPoint | null>(null);
  const [currentPt, setCurrentPt] = useState<DragPoint | null>(null);
  const [backdropUrl, setBackdropUrl] = useState<string | null>(null);
  const [meta] = useState<DisplayMeta>(parseDisplayMeta);

  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    document.body.style.overflow = 'hidden';

    let active = true;
    void window.qalamApi
      .getSelectorBackdrop()
      .then((url) => {
        if (active && url) {
          setBackdropUrl(url);
        }
      })
      .catch(() => undefined);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        void window.qalamApi.submitRegionSelection(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const rect =
    startPt && currentPt
      ? {
          left: Math.min(startPt.x, currentPt.x),
          top: Math.min(startPt.y, currentPt.y),
          width: Math.abs(currentPt.x - startPt.x),
          height: Math.abs(currentPt.y - startPt.y)
        }
      : null;

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) {
      void window.qalamApi.submitRegionSelection(null);
      return;
    }
    const pt = { x: e.clientX, y: e.clientY };
    setStartPt(pt);
    setCurrentPt(pt);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!startPt) return;
    setCurrentPt({ x: e.clientX, y: e.clientY });
  };

  const handleMouseUp = () => {
    if (!rect || rect.width < 28 || rect.height < 22) {
      setStartPt(null);
      setCurrentPt(null);
      return;
    }

    const chosen: CaptureRegion = {
      displayId: meta.displayId,
      x: Math.round(meta.boundsX + rect.left),
      y: Math.round(meta.boundsY + rect.top),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      scaleFactor: meta.scaleFactor
    };

    void window.qalamApi.submitRegionSelection(chosen);
  };

  return (
    <div
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      style={{
        position: 'fixed',
        inset: 0,
        cursor: 'crosshair',
        backgroundColor: 'transparent',
        backgroundImage: backdropUrl ? `url("${backdropUrl}")` : 'none',
        backgroundPosition: '0 0',
        backgroundSize: `${meta.boundsWidth}px ${meta.boundsHeight}px`,
        backgroundRepeat: 'no-repeat'
      }}
    >
      {/* Subtle Dim Mask before dragging (spotlight boxShadow handles dimming while dragging) */}
      <div
        style={{
          position: 'fixed',
          inset: 0,
          pointerEvents: 'none',
          background: rect ? 'transparent' : 'rgba(6, 8, 12, 0.38)'
        }}
      />

      {/* Top Floating Tactical Instruction Banner */}
      <div
        dir="rtl"
        style={{
          position: 'fixed',
          top: '24px',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 20,
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          padding: '12px 24px',
          borderRadius: '12px',
          background: 'rgba(16, 17, 20, 0.95)',
          border: '1px solid rgba(255, 255, 255, 0.22)',
          boxShadow: '0 12px 32px rgba(0, 0, 0, 0.7)',
          color: '#F3F4F6',
          fontSize: '16.5px',
          fontWeight: 600,
          lineHeight: 1.5,
          pointerEvents: 'none'
        }}
      >
        <Crosshair size={20} color="#34D399" />
        <span>اسحب بالماوس حول صندوق حوار اللعبة لتحديده</span>
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '7px',
            marginRight: '6px',
            paddingRight: '12px',
            borderRight: '1px solid rgba(255, 255, 255, 0.16)',
            color: '#A6ACB8',
            fontSize: '14.5px',
            fontWeight: 500
          }}
        >
          <span className="kbd-badge" style={{ color: '#F3F4F6', fontWeight: 600 }}>
            Esc
          </span>
          <span>للإلغاء</span>
        </span>
      </div>

      {/* Cutout Spotlight Selection Box */}
      {rect && (
        <div
          style={{
            position: 'fixed',
            left: `${rect.left}px`,
            top: `${rect.top}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
            border: '2px solid #FFB020',
            boxShadow: '0 0 0 9999px rgba(6, 8, 12, 0.50)',
            pointerEvents: 'none',
            zIndex: 10
          }}
        >
          <div
            className="mono-ltr"
            style={{
              position: 'absolute',
              top: rect.top < 36 ? '6px' : '-28px',
              left: 0,
              padding: '3px 8px',
              borderRadius: '4px',
              background: '#FFB020',
              color: '#0B0C0E',
              fontSize: '11.5px',
              fontWeight: 700
            }}
          >
            {Math.round(rect.width)} × {Math.round(rect.height)} px
          </div>
        </div>
      )}
    </div>
  );
};
