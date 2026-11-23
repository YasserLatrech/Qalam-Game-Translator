import { app, BrowserWindow, screen, shell } from 'electron';
import path from 'node:path';
import type {
  AppSettings,
  CaptureRegion,
  OverlayBounds,
  SelectorDisplayPayload
} from '../shared/types';

function resolveRendererEntry(routeHash: string): { isDev: boolean; target: string } {
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    return { isDev: true, target: `${devUrl}#${routeHash}` };
  }
  const indexHtml = path.join(app.getAppPath(), 'dist', 'index.html');
  return { isDev: false, target: indexHtml };
}

function loadRoute(win: BrowserWindow, routeHash: string): void {
  const entry = resolveRendererEntry(routeHash);
  if (entry.isDev) {
    void win.loadURL(entry.target);
  } else {
    void win.loadFile(entry.target, { hash: routeHash });
  }
}

export class WindowManager {
  private deckWindow: BrowserWindow | null = null;
  private overlayWindow: BrowserWindow | null = null;
  private selectorWindow: BrowserWindow | null = null;
  private selectorReady = false;
  private deckHiddenForSelector = false;
  private overlayHiddenForSelector = false;
  private hasOverlayContent = false;
  private openingSelector = false;
  private selectorBackdropDataUrl: string | null = null;
  private overlayPersistTimer: NodeJS.Timeout | null = null;
  private lastAppliedContentProtection: boolean | null = null;
  private lastAppliedLocked: boolean | null = null;
  private lastAppliedAlwaysOnTop = false;
  private readonly preloadPath: string;
  private readonly iconPath: string | undefined;

  constructor(
    preloadPath: string,
    iconPath: string | undefined,
    private readonly onOverlayBoundsChanged: (bounds: OverlayBounds) => void,
    private readonly onDeckClosed: () => void,
    private readonly onDeckBecameVisible?: () => void
  ) {
    this.preloadPath = preloadPath;
    this.iconPath = iconPath;
  }

  public getSelectorBackdropDataUrl(): string | null {
    return this.selectorBackdropDataUrl;
  }

  public createControlDeckWindow(_initialZoom?: number): BrowserWindow {
    if (this.deckWindow && !this.deckWindow.isDestroyed()) {
      if (this.deckWindow.isMinimized()) {
        this.deckWindow.restore();
      }
      this.deckWindow.setOpacity(1);
      this.deckWindow.webContents.setZoomFactor(1);
      this.deckWindow.show();
      this.deckWindow.focus();
      return this.deckWindow;
    }

    const wa = screen.getPrimaryDisplay().workArea;
    const initialWidth = Math.min(1220, Math.max(880, wa.width - 32));
    const initialHeight = Math.min(860, Math.max(600, wa.height - 24));

    const win = new BrowserWindow({
      width: initialWidth,
      height: initialHeight,
      minWidth: Math.min(880, wa.width - 32),
      minHeight: Math.min(600, wa.height - 24),
      backgroundColor: '#0B0C0F',
      title: 'قَلَم — مترجم حوارات الألعاب',
      icon: this.iconPath,
      autoHideMenuBar: true,
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        spellcheck: false,
        backgroundThrottling: false
      }
    });

    win.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) {
        void shell.openExternal(url);
      }
      return { action: 'deny' };
    });

    win.webContents.on('did-finish-load', () => {
      if (!win.isDestroyed()) {
        // Keep Chromium HostZoomMap strictly 1.0 so RegionSelector coordinates remain 1:1 pixel-exact;
        // ControlDeckView applies user UI zoom cleanly via CSS layout zoom.
        win.webContents.setZoomFactor(1);
      }
    });

    win.on('restore', () => {
      if (!win.isDestroyed()) {
        win.setOpacity(1);
        this.onDeckBecameVisible?.();
      }
    });

    win.on('show', () => {
      if (!win.isDestroyed() && !this.deckHiddenForSelector) {
        win.setOpacity(1);
        this.onDeckBecameVisible?.();
      }
    });

    win.on('closed', () => {
      this.deckWindow = null;
      this.onDeckClosed();
    });

    loadRoute(win, 'deck');
    this.deckWindow = win;
    return win;
  }

  public applyUiZoom(_zoomFactor: number): void {
    if (this.deckWindow && !this.deckWindow.isDestroyed()) {
      this.deckWindow.webContents.setZoomFactor(1);
    }
  }

  public getDeckWindow(): BrowserWindow | null {
    return this.deckWindow && !this.deckWindow.isDestroyed() ? this.deckWindow : null;
  }

  public minimizeDeckWindow(): void {
    if (this.deckWindow && !this.deckWindow.isDestroyed()) {
      this.deckWindow.minimize();
    }
  }

  public sendToDeck(channel: string, payload?: unknown): void {
    if (this.deckWindow && !this.deckWindow.isDestroyed()) {
      this.deckWindow.webContents.send(channel, payload);
    }
  }

  /**
   * Temporarily cloaks ControlDeck during a manual "Translate Now" pixel grab
   * ONLY if ControlDeck is visible and overlaps the capture region.
   */
  public async temporarilyCloakDeckForCapture(
    region?: CaptureRegion | null
  ): Promise<() => void> {
    const win = this.deckWindow;
    if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized()) {
      return () => undefined;
    }

    if (region) {
      const b = win.getBounds();
      const pad = 12;
      const overlaps =
        b.x < region.x + region.width + pad &&
        b.x + b.width > region.x - pad &&
        b.y < region.y + region.height + pad &&
        b.y + b.height > region.y - pad;
      if (!overlaps) {
        return () => undefined;
      }
    }

    win.setOpacity(0);
    await new Promise((resolve) => setTimeout(resolve, 42));

    return () => {
      if (!win.isDestroyed()) {
        win.setOpacity(1);
      }
    };
  }

  /**
   * Computes clean, smart floating HUD bounds aligned with the newly selected game dialogue box.
   */
  public computeSmartOverlayBoundsForRegion(region: CaptureRegion): OverlayBounds {
    const targetDisplay =
      screen.getAllDisplays().find((d) => d.id === region.displayId) ??
      screen.getPrimaryDisplay();
    const wa = targetDisplay.workArea;

    const width = Math.max(460, Math.min(1080, Math.round(region.width * 0.96)));
    const height = Math.max(240, Math.min(420, Math.round(region.height * 1.65)));

    const rawX = Math.round(region.x + (region.width - width) / 2);
    const clampedX = Math.max(wa.x + 8, Math.min(wa.x + wa.width - width - 8, rawX));

    // Align smoothly with the selected subtitle zone, clamped inside the screen workArea
    const rawY = Math.round(region.y + (region.height - height) / 2);
    const clampedY = Math.max(wa.y + 8, Math.min(wa.y + wa.height - height - 8, rawY));

    return {
      x: clampedX,
      y: clampedY,
      width,
      height
    };
  }

  public createOrUpdateOverlayWindow(settings: AppSettings): BrowserWindow {
    if (!this.overlayWindow || this.overlayWindow.isDestroyed()) {
      const primary = screen.getPrimaryDisplay();
      const wa = primary.workArea;
      const defaultWidth = Math.min(1020, Math.round(wa.width * 0.72));
      const defaultHeight = 300;
      const initialBounds: OverlayBounds = settings.overlayBounds ?? {
        x: Math.round(wa.x + (wa.width - defaultWidth) / 2),
        y: Math.round(wa.y + wa.height - defaultHeight - 28),
        width: defaultWidth,
        height: defaultHeight
      };

      const win = new BrowserWindow({
        x: initialBounds.x,
        y: initialBounds.y,
        width: initialBounds.width,
        height: initialBounds.height,
        minWidth: 340,
        minHeight: 130,
        transparent: true,
        backgroundColor: '#00000000',
        frame: false,
        hasShadow: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        show: false,
        focusable: !settings.overlayLocked,
        resizable: true,
        webPreferences: {
          preload: this.preloadPath,
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: false,
          spellcheck: false
        }
      });

      win.setAlwaysOnTop(true, 'screen-saver');
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      this.lastAppliedAlwaysOnTop = true;
      this.lastAppliedContentProtection = null;
      this.lastAppliedLocked = null;

      const persistBounds = () => {
        if (this.overlayPersistTimer) {
          clearTimeout(this.overlayPersistTimer);
        }
        this.overlayPersistTimer = setTimeout(() => {
          this.overlayPersistTimer = null;
          if (!win.isDestroyed()) {
            const b = win.getBounds();
            this.onOverlayBoundsChanged({
              x: b.x,
              y: b.y,
              width: b.width,
              height: b.height
            });
          }
        }, 180);
      };

      win.on('moved', persistBounds);
      win.on('resized', persistBounds);
      win.on('closed', () => {
        this.lastAppliedContentProtection = null;
        this.lastAppliedLocked = null;
        this.lastAppliedAlwaysOnTop = false;
        if (this.overlayPersistTimer) {
          clearTimeout(this.overlayPersistTimer);
          this.overlayPersistTimer = null;
        }
      });

      loadRoute(win, 'overlay');
      this.overlayWindow = win;
    } else if (settings.overlayBounds) {
      const curr = this.overlayWindow.getBounds();
      const next = settings.overlayBounds;
      if (
        curr.x !== next.x ||
        curr.y !== next.y ||
        curr.width !== next.width ||
        curr.height !== next.height
      ) {
        this.overlayWindow.setBounds(next);
      }
    }

    this.applyOverlaySettings(settings);
    return this.overlayWindow;
  }

  public setOverlayHasContent(hasContent: boolean, settings: AppSettings): void {
    if (this.hasOverlayContent === hasContent) return;
    this.hasOverlayContent = hasContent;
    this.applyOverlaySettings(settings);
  }

  public applyOverlaySettings(settings: AppSettings): void {
    if (this.deckWindow && !this.deckWindow.isDestroyed()) {
      this.deckWindow.webContents.setBackgroundThrottling(!settings.voice.enabled);
    }

    const win = this.overlayWindow;
    if (!win || win.isDestroyed()) return;

    if (settings.overlayBounds) {
      const curr = win.getBounds();
      const next = settings.overlayBounds;
      if (
        curr.x !== next.x ||
        curr.y !== next.y ||
        curr.width !== next.width ||
        curr.height !== next.height
      ) {
        win.setBounds(next);
      }
    }

    // Exclude our own Arabic HUD from screen captures so placing the HUD directly over
    // original English subtitles never captures its own Arabic text!
    const wantProtect = settings.appearance.excludeOverlayFromCapture;
    if (this.lastAppliedContentProtection !== wantProtect) {
      win.setContentProtection(wantProtect);
      this.lastAppliedContentProtection = wantProtect;
    }

    if (this.lastAppliedLocked !== settings.overlayLocked) {
      if (settings.overlayLocked) {
        // Pure WS_EX_TRANSPARENT passthrough without pointer-forwarding hooks prevents game mouse stutter
        win.setIgnoreMouseEvents(true);
        win.setFocusable(false);
      } else {
        win.setFocusable(true);
        win.setIgnoreMouseEvents(false);
      }
      this.lastAppliedLocked = settings.overlayLocked;
    }

    // Hide the transparent topmost overlay completely whenever locked & empty so Windows DWM keeps 100%
    // native Hardware Independent Flip / MPO / VRR active for games with zero FPS drop!
    const shouldShow =
      settings.overlayVisible && (!settings.overlayLocked || this.hasOverlayContent);
    if (shouldShow) {
      if (!win.isVisible()) {
        win.setAlwaysOnTop(true, 'screen-saver');
        this.lastAppliedAlwaysOnTop = true;
        win.showInactive();
      } else if (!this.lastAppliedAlwaysOnTop) {
        win.setAlwaysOnTop(true, 'screen-saver');
        this.lastAppliedAlwaysOnTop = true;
      }
    } else if (win.isVisible()) {
      win.hide();
    }
  }

  /**
   * Creates the transparent DirectComposition Region Selector window on demand
   * (instead of keeping a 1080p hidden Chromium renderer resident in RAM while idle).
   */
  private createRegionSelectorWindow(targetDisplay: Electron.Display): BrowserWindow {
    if (this.selectorWindow && !this.selectorWindow.isDestroyed()) {
      return this.selectorWindow;
    }

    const { x, y, width, height } = targetDisplay.bounds;
    // 1px shy of 100% monitor height prevents Windows DWM from promoting the borderless
    // window into opaque DirectFlip fullscreen mode and preserves 100% per-pixel alpha!
    const selectorHeight = Math.max(200, height - 1);

    this.selectorReady = false;

    const win = new BrowserWindow({
      x,
      y,
      width,
      height: selectorHeight,
      transparent: true,
      backgroundColor: '#00000000',
      frame: false,
      fullscreen: false,
      fullscreenable: false,
      maximizable: false,
      minimizable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      movable: false,
      hasShadow: false,
      resizable: true,
      show: false,
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        spellcheck: false
      }
    });

    win.on('will-resize', (e) => {
      e.preventDefault();
    });

    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

    const query = new URLSearchParams({
      displayId: String(targetDisplay.id),
      boundsX: String(x),
      boundsY: String(y),
      boundsWidth: String(width),
      boundsHeight: String(height),
      scaleFactor: String(targetDisplay.scaleFactor || 1)
    }).toString();

    win.webContents.on('did-finish-load', () => {
      this.selectorReady = true;
    });

    win.on('closed', () => {
      this.selectorWindow = null;
      this.selectorReady = false;
    });

    loadRoute(win, `selector?${query}`);
    this.selectorWindow = win;
    return win;
  }

  public async openRegionSelectorWindow(): Promise<BrowserWindow | null> {
    if (
      this.selectorWindow &&
      !this.selectorWindow.isDestroyed() &&
      this.selectorWindow.isVisible()
    ) {
      this.selectorWindow.focus();
      return this.selectorWindow;
    }
    if (this.openingSelector) {
      return null;
    }
    this.openingSelector = true;

    try {
      const cursorPt = screen.getCursorScreenPoint();
      const targetDisplay = screen.getDisplayNearestPoint(cursorPt);
      const { x, y, width, height } = targetDisplay.bounds;
      const selectorHeight = Math.max(200, height - 1);

      // Cloak ControlDeck instantly (opacity 0 + minimize to taskbar) with zero animation stall
      if (
        this.deckWindow &&
        !this.deckWindow.isDestroyed() &&
        this.deckWindow.isVisible() &&
        !this.deckWindow.isMinimized()
      ) {
        this.deckHiddenForSelector = true;
        this.deckWindow.setOpacity(0);
        this.deckWindow.minimize();
      }

      // Temporarily hide the floating subtitle HUD so it never covers the dialogue box during selection
      if (
        this.overlayWindow &&
        !this.overlayWindow.isDestroyed() &&
        this.overlayWindow.isVisible()
      ) {
        this.overlayHiddenForSelector = true;
        this.overlayWindow.hide();
      }

      const win = this.createRegionSelectorWindow(targetDisplay);
      win.setBounds({ x, y, width, height: selectorHeight });
      win.setAlwaysOnTop(true, 'screen-saver');

      const metaPayload: SelectorDisplayPayload = {
        displayId: targetDisplay.id,
        boundsX: x,
        boundsY: y,
        boundsWidth: width,
        boundsHeight: height,
        scaleFactor: targetDisplay.scaleFactor || 1
      };

      let revealed = false;
      const reveal = () => {
        if (revealed || win.isDestroyed()) return;
        revealed = true;
        win.webContents.send('qalam:selector-init', metaPayload);
        win.show();
        win.focus();
      };

      if (this.selectorReady) {
        reveal();
      } else {
        win.webContents.once('did-finish-load', reveal);
        win.once('ready-to-show', reveal);
        setTimeout(reveal, 280);
      }

      return win;
    } finally {
      this.openingSelector = false;
    }
  }

  public closeRegionSelectorWindow(didSelectRegion = false): void {
    const shouldHandleDeck = this.deckHiddenForSelector;
    const shouldRestoreOverlay = this.overlayHiddenForSelector;
    this.deckHiddenForSelector = false;
    this.overlayHiddenForSelector = false;
    this.selectorBackdropDataUrl = null;
    this.selectorReady = false;

    // Destroy selector window immediately on close so its ~100MB Renderer & 1080p GPU surface return to Windows!
    if (this.selectorWindow && !this.selectorWindow.isDestroyed()) {
      this.selectorWindow.destroy();
      this.selectorWindow = null;
    }

    if (
      !didSelectRegion &&
      shouldRestoreOverlay &&
      this.overlayWindow &&
      !this.overlayWindow.isDestroyed()
    ) {
      this.overlayWindow.showInactive();
    }

    if (shouldHandleDeck && this.deckWindow && !this.deckWindow.isDestroyed()) {
      if (didSelectRegion) {
        // Leave ControlDeck minimized on the taskbar (zero screen flash!) so gameplay stays unobstructed;
        // `win.on('restore')` restores opacity=1 whenever the user reopens Qalam from Taskbar or Alt+D.
      } else {
        if (this.deckWindow.isMinimized()) {
          this.deckWindow.restore();
        }
        this.deckWindow.setOpacity(1);
        this.deckWindow.show();
        this.deckWindow.focus();
      }
    }
  }

  public broadcast(channel: string, payload: unknown): void {
    // Skip heavy snapshot React re-renders while ControlDeck is minimized/hidden behind a game (TTS still uses sendToDeck)
    if (
      this.deckWindow &&
      !this.deckWindow.isDestroyed() &&
      (channel !== 'qalam:snapshot-updated' ||
        (this.deckWindow.isVisible() && !this.deckWindow.isMinimized()))
    ) {
      this.deckWindow.webContents.send(channel, payload);
    }

    if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
      // Send slimmed snapshot (without history, capture thumbnails, profiles, or secret credentials) to Overlay window
      let slimPayload = payload;
      if (
        channel === 'qalam:snapshot-updated' &&
        payload &&
        typeof payload === 'object' &&
        'history' in payload
      ) {
        const snap = payload as Record<string, unknown>;
        const rawSettings = snap.settings as Record<string, unknown> | undefined;
        const overlaySafeSettings = rawSettings
          ? {
              ...rawSettings,
              profiles: [],
              credentials: {
                geminiApiKey: '',
                geminiModel: '',
                groqApiKey: '',
                groqModel: '',
                openrouterApiKey: '',
                openrouterModel: '',
                openaiApiKey: '',
                openaiModel: '',
                deepseekApiKey: '',
                deepseekModel: '',
                ollamaApiKey: '',
                ollamaBaseUrl: '',
                ollamaModel: ''
              }
            }
          : rawSettings;
        slimPayload = {
          ...snap,
          ...(overlaySafeSettings ? { settings: overlaySafeSettings } : {}),
          history: [],
          lastCaptureDataUrl: null
        };
      }

      this.overlayWindow.webContents.send(channel, slimPayload);
    }
  }

  public destroyAll(): void {
    if (this.overlayPersistTimer) {
      clearTimeout(this.overlayPersistTimer);
      this.overlayPersistTimer = null;
    }
    for (const win of [this.selectorWindow, this.overlayWindow, this.deckWindow]) {
      if (win && !win.isDestroyed()) {
        win.destroy();
      }
    }
  }
}
