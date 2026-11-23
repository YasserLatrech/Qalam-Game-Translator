import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import type { RuntimeSnapshot } from '../shared/types';
import './styles/tokens.css';
import './styles/deck.css';
import { ControlDeckView } from './views/ControlDeck/ControlDeckView';
import { RegionSelectorView } from './views/RegionSelector/RegionSelectorView';
import { SubtitleOverlayView } from './views/SubtitleOverlay/SubtitleOverlayView';

const AppRouter: React.FC = () => {
  const [route] = useState<string>(() => {
    const raw = window.location.hash.replace(/^#/, '');
    if (raw.startsWith('overlay')) return 'overlay';
    if (raw.startsWith('selector')) return 'selector';
    return 'deck';
  });

  const [snapshot, setSnapshot] = useState<RuntimeSnapshot | null>(null);

  useEffect(() => {
    if (route === 'selector') return;
    let mounted = true;

    void window.qalamApi.getSnapshot().then((initial) => {
      if (mounted) {
        setSnapshot(initial);
      }
    });

    const unsubscribe = window.qalamApi.onSnapshotChanged((next) => {
      if (mounted) {
        setSnapshot(next);
      }
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [route]);

  if (route === 'selector') {
    return <RegionSelectorView />;
  }

  if (!snapshot) {
    return (
      <div
        dir="rtl"
        style={{
          width: '100vw',
          height: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: route === 'overlay' ? 'transparent' : '#0B0C0E',
          color: '#7D8594',
          fontSize: '13px'
        }}
      />
    );
  }

  if (route === 'overlay') {
    return <SubtitleOverlayView snapshot={snapshot} />;
  }

  return <ControlDeckView snapshot={snapshot} />;
};

const initialHash = window.location.hash.replace(/^#/, '');
const isTransparentSurface =
  initialHash.startsWith('overlay') || initialHash.startsWith('selector');

// Apply surface transparency synchronously BEFORE first React paint so Chromium's
// DirectComposition swapchain initializes with alpha=0 from frame 1.
if (isTransparentSurface) {
  document.documentElement.style.background = 'transparent';
  document.body.style.background = 'transparent';
  document.body.style.overflow = 'hidden';
} else {
  document.documentElement.style.background = '#0B0C0F';
  document.body.style.background = '#0B0C0F';
}

const rootEl = document.getElementById('root');
if (rootEl) {
  if (isTransparentSurface) {
    rootEl.style.background = 'transparent';
  }
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <AppRouter />
    </React.StrictMode>
  );
}
