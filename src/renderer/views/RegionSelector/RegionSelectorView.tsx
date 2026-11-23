import React, { useEffect, useRef } from 'react';
import { Crosshair } from 'lucide-react';
import type { CaptureRegion, SelectorDisplayPayload } from '../../../shared/types';

function parseInitialDisplayMeta(): SelectorDisplayPayload {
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

const DIM_COLOR = 'rgba(6, 8, 12, 0.36)';

/**
 * 120fps Hardware-Accelerated Region Selector.
 * Uses Pointer Capture + direct DOM style mutations on 4 lightweight mask panels
 * (zero React re-renders during mousemove and zero 9999px Skia box-shadow repaints).
 */
export const RegionSelectorView: React.FC = () => {
  const metaRef = useRef<SelectorDisplayPayload>(parseInitialDisplayMeta());
  const startPtRef = useRef<{ x: number; y: number } | null>(null);
  const currentPtRef = useRef<{ x: number; y: number } | null>(null);

  const maskTopRef = useRef<HTMLDivElement | null>(null);
  const maskBottomRef = useRef<HTMLDivElement | null>(null);
  const maskLeftRef = useRef<HTMLDivElement | null>(null);
  const maskRightRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const sizeBadgeRef = useRef<HTMLDivElement | null>(null);
  const guideHRef = useRef<HTMLDivElement | null>(null);
  const guideVRef = useRef<HTMLDivElement | null>(null);

  const resetVisualSelection = () => {
    startPtRef.current = null;
    currentPtRef.current = null;

    if (maskTopRef.current) {
      maskTopRef.current.style.top = '0px';
      maskTopRef.current.style.height = '100vh';
    }
    if (maskBottomRef.current) {
      maskBottomRef.current.style.display = 'none';
    }
    if (maskLeftRef.current) {
      maskLeftRef.current.style.display = 'none';
    }
    if (maskRightRef.current) {
      maskRightRef.current.style.display = 'none';
    }
    if (boxRef.current) {
      boxRef.current.style.display = 'none';
    }
  };

  const updateSelectionDom = (x0: number, y0: number, x1: number, y1: number) => {
    const left = Math.min(x0, x1);
    const top = Math.min(y0, y1);
    const right = Math.max(x0, x1);
    const bottom = Math.max(y0, y1);
    const width = right - left;
    const height = bottom - top;

    if (maskTopRef.current) {
      maskTopRef.current.style.top = '0px';
      maskTopRef.current.style.height = `${top}px`;
    }
    if (maskBottomRef.current) {
      maskBottomRef.current.style.display = 'block';
      maskBottomRef.current.style.top = `${bottom}px`;
    }
    if (maskLeftRef.current) {
      maskLeftRef.current.style.display = 'block';
      maskLeftRef.current.style.top = `${top}px`;
      maskLeftRef.current.style.width = `${left}px`;
      maskLeftRef.current.style.height = `${height}px`;
    }
    if (maskRightRef.current) {
      maskRightRef.current.style.display = 'block';
      maskRightRef.current.style.top = `${top}px`;
      maskRightRef.current.style.left = `${right}px`;
      maskRightRef.current.style.height = `${height}px`;
    }
    if (boxRef.current) {
      boxRef.current.style.display = 'block';
      boxRef.current.style.transform = `translate3d(${left}px, ${top}px, 0)`;
      boxRef.current.style.width = `${width}px`;
      boxRef.current.style.height = `${height}px`;
    }
    if (sizeBadgeRef.current) {
      sizeBadgeRef.current.style.top = top < 36 ? '6px' : '-28px';
      sizeBadgeRef.current.textContent = `${Math.round(width)} × ${Math.round(height)} px`;
    }
  };

  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    document.body.style.overflow = 'hidden';

    const unsubInit = window.qalamApi.onSelectorInit((payload) => {
      metaRef.current = payload;
      resetVisualSelection();
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        resetVisualSelection();
        void window.qalamApi.submitRegionSelection(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      unsubInit();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) {
      resetVisualSelection();
      void window.qalamApi.submitRegionSelection(null);
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = { x: e.clientX, y: e.clientY };
    startPtRef.current = pt;
    currentPtRef.current = pt;

    if (guideHRef.current) guideHRef.current.style.display = 'none';
    if (guideVRef.current) guideVRef.current.style.display = 'none';

    updateSelectionDom(pt.x, pt.y, pt.x, pt.y);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = startPtRef.current;
    if (!start) {
      if (guideHRef.current) {
        guideHRef.current.style.display = 'block';
        guideHRef.current.style.transform = `translate3d(0, ${e.clientY}px, 0)`;
      }
      if (guideVRef.current) {
        guideVRef.current.style.display = 'block';
        guideVRef.current.style.transform = `translate3d(${e.clientX}px, 0, 0)`;
      }
      return;
    }

    currentPtRef.current = { x: e.clientX, y: e.clientY };
    updateSelectionDom(start.x, start.y, e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const start = startPtRef.current;
    const end = currentPtRef.current ?? { x: e.clientX, y: e.clientY };
    if (!start) return;

    const left = Math.min(start.x, end.x);
    const top = Math.min(start.y, end.y);
    const width = Math.abs(end.x - start.x);
    const height = Math.abs(end.y - start.y);

    resetVisualSelection();

    if (width < 28 || height < 22) {
      return;
    }

    const meta = metaRef.current;
    const chosen: CaptureRegion = {
      displayId: meta.displayId,
      x: Math.round(meta.boundsX + left),
      y: Math.round(meta.boundsY + top),
      width: Math.round(width),
      height: Math.round(height),
      scaleFactor: meta.scaleFactor
    };

    void window.qalamApi.submitRegionSelection(chosen);
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onContextMenu={(e) => {
        e.preventDefault();
        resetVisualSelection();
        void window.qalamApi.submitRegionSelection(null);
      }}
      style={{
        position: 'fixed',
        inset: 0,
        cursor: 'crosshair',
        backgroundColor: 'transparent',
        userSelect: 'none',
        touchAction: 'none'
      }}
    >
      {/* 4 Lightweight GPU Dimming Panels (leaves inner selection 100% crystal-clear with zero box-shadow lag) */}
      <div
        ref={maskTopRef}
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          height: '100vh',
          background: DIM_COLOR,
          pointerEvents: 'none'
        }}
      />
      <div
        ref={maskBottomRef}
        style={{
          display: 'none',
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: 0,
          background: DIM_COLOR,
          pointerEvents: 'none'
        }}
      />
      <div
        ref={maskLeftRef}
        style={{
          display: 'none',
          position: 'fixed',
          left: 0,
          background: DIM_COLOR,
          pointerEvents: 'none'
        }}
      />
      <div
        ref={maskRightRef}
        style={{
          display: 'none',
          position: 'fixed',
          right: 0,
          background: DIM_COLOR,
          pointerEvents: 'none'
        }}
      />

      {/* Subtle 120Hz Rangefinder Crosshair Guides before dragging */}
      <div
        ref={guideHRef}
        style={{
          display: 'none',
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          height: '1px',
          background: 'rgba(229, 169, 94, 0.34)',
          pointerEvents: 'none',
          willChange: 'transform'
        }}
      />
      <div
        ref={guideVRef}
        style={{
          display: 'none',
          position: 'fixed',
          top: 0,
          bottom: 0,
          left: 0,
          width: '1px',
          background: 'rgba(229, 169, 94, 0.34)',
          pointerEvents: 'none',
          willChange: 'transform'
        }}
      />

      {/* Top Floating Tactical Instruction Banner */}
      <div
        dir="rtl"
        style={{
          position: 'fixed',
          top: '22px',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 20,
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          padding: '10px 20px',
          borderRadius: '12px',
          background: 'rgba(13, 15, 19, 0.94)',
          border: '1px solid rgba(255, 255, 255, 0.16)',
          boxShadow: '0 12px 32px rgba(0, 0, 0, 0.68)',
          color: '#F2EFE9',
          fontSize: '15px',
          fontWeight: 600,
          lineHeight: 1.45,
          pointerEvents: 'none'
        }}
      >
        <Crosshair size={18} color="#E5A95E" />
        <span>اسحب بالماوس حول مكان حوار اللعبة لتترجمه فوراً</span>
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '7px',
            marginRight: '6px',
            paddingRight: '12px',
            borderRight: '1px solid rgba(255, 255, 255, 0.14)',
            color: '#A3A8B5',
            fontSize: '13.5px',
            fontWeight: 500
          }}
        >
          <span className="kbd-badge" style={{ color: '#F2EFE9', fontWeight: 600 }}>
            Esc
          </span>
          <span>للإلغاء</span>
        </span>
      </div>

      {/* Hardware-Accelerated Cutout Selection Frame */}
      <div
        ref={boxRef}
        style={{
          display: 'none',
          position: 'fixed',
          left: 0,
          top: 0,
          border: '2px solid #E5A95E',
          borderRadius: '4px',
          boxShadow: '0 0 0 1px rgba(0, 0, 0, 0.55)',
          pointerEvents: 'none',
          zIndex: 10,
          willChange: 'transform, width, height'
        }}
      >
        <div
          ref={sizeBadgeRef}
          className="mono-ltr"
          style={{
            position: 'absolute',
            top: '-28px',
            left: 0,
            padding: '3px 8px',
            borderRadius: '5px',
            background: '#E5A95E',
            color: '#0B0C0F',
            fontSize: '11.5px',
            fontWeight: 700,
            whiteSpace: 'nowrap',
            boxShadow: '0 4px 12px rgba(0, 0, 0, 0.45)'
          }}
        >
          0 × 0 px
        </div>
      </div>
    </div>
  );
};
