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

function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1.25;
  return Math.max(0.85, Math.min(1.65, zoom));
}

export class WindowManager {
  private deckWindow: BrowserWindow | null = null;
  private overlayWindow: BrowserWindow | null = null;
  private selectorWindow: BrowserWindow | null = null;
  private selectorReady = false;
  private deckHiddenForSelector = false;
  private overlayHiddenForSelector = false;
  private openingSelector = false;
  private selectorBackdropDataUrl: string | null = null;
  private currentUiZoom = 1.25;
  private readonly preloadPath: string;
  private readonly iconPath: string | undefined;

  constructor(
    preloadPath: string,
    iconPath: string | undefined,
    private readonly onOverlayBoundsChanged: (bounds: OverlayBounds) => void,
    private readonly onDeckClosed: () => void,
    private readonly captureBackdropFn?: (display: Electron.Display) => Promise<string | null>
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

    const win = new BrowserWindow({
      width: 1260,
      height: 840,
      minWidth: 940,
      minHeight: 660,
      backgroundColor: '#101114',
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
      }
    });

    win.on('show', () => {
      if (!win.isDestroyed() && !this.deckHiddenForSelector) {
        win.setOpacity(1);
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

  public applyUiZoom(zoomFactor: number): void {
    this.currentUiZoom = clampZoom(zoomFactor);
    if (this.deckWindow && !this.deckWindow.isDestroyed()) {
      this.deckWindow.webContents.setZoomFactor(1);
    }
  }

  public sendToDeck(channel: string, payload?: unknown): void {
    if (this.deckWindow && !this.deckWindow.isDestroyed()) {
      this.deckWindow.webContents.send(channel, payload);
    }
  }

  /**
   * Temporarily cloaks ControlDeck during a manual "Translate Now" button click
   * so DWM captures the game window behind Qalam rather than Qalam's own UI.
   */
  public async temporarilyCloakDeckForCapture(): Promise<() => void> {
    const win = this.deckWindow;
    if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized()) {
      return () => undefined;
    }

    win.setOpacity(0);
    await new Promise((resolve) => setTimeout(resolve, 55));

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
    const height = Math.max(160, Math.min(235, Math.max(175, Math.round(region.height * 1.32))));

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
      const defaultHeight = 220;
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
        minHeight: 110,
        transparent: true,
        backgroundColor: '#00000000',
        frame: false,
        hasShadow: false,
        skipTaskbar: true,
        alwaysOnTop: true,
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

      const persistBounds = () => {
        if (!win.isDestroyed()) {
          const b = win.getBounds();
          this.onOverlayBoundsChanged({
            x: b.x,
            y: b.y,
            width: b.width,
            height: b.height
          });
        }
      };

      win.on('moved', persistBounds);
      win.on('resized', persistBounds);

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

  public applyOverlaySettings(settings: AppSettings): void {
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
    win.setContentProtection(settings.appearance.excludeOverlayFromCapture);
    win.setAlwaysOnTop(true, 'screen-saver');

    if (settings.overlayLocked) {
      win.setIgnoreMouseEvents(true, { forward: true });
      win.setFocusable(false);
    } else {
      win.setFocusable(true);
      win.setIgnoreMouseEvents(false);
    }

    if (settings.overlayVisible) {
      if (!win.isVisible()) {
        win.showInactive();
      }
    } else if (win.isVisible()) {
      win.hide();
    }
  }

  /**
   * Pre-warms a hidden DirectComposition Region Selector window at startup so pressing
   * Alt+R or clicking "Select Region" opens in < 15ms with zero cold-start delay!
   */
  public prewarmRegionSelectorWindow(): BrowserWindow {
    if (this.selectorWindow && !this.selectorWindow.isDestroyed()) {
      return this.selectorWindow;
    }

    const primary = screen.getPrimaryDisplay();
    const { x, y, width, height } = primary.bounds;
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
      displayId: String(primary.id),
      boundsX: String(x),
      boundsY: String(y),
      boundsWidth: String(width),
      boundsHeight: String(height),
      scaleFactor: String(primary.scaleFactor || 1)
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

      const win = this.prewarmRegionSelectorWindow();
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

      const reveal = () => {
        if (!win.isDestroyed()) {
          win.webContents.send('qalam:selector-init', metaPayload);
          win.show();
          win.focus();
        }
      };

      if (this.selectorReady) {
        reveal();
      } else {
        win.once('ready-to-show', reveal);
        setTimeout(reveal, 120);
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

    // Hide instead of destroying so subsequent Alt+R selections open in < 10ms!
    if (this.selectorWindow && !this.selectorWindow.isDestroyed()) {
      this.selectorWindow.hide();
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
    if (this.deckWindow && !this.deckWindow.isDestroyed()) {
      this.deckWindow.webContents.send(channel, payload);
    }

    if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
      // Send slimmed snapshot (without history/capture thumbnails) to Overlay window to save IPC & renderer RAM
      const slimPayload =
        channel === 'qalam:snapshot-updated' &&
        payload &&
        typeof payload === 'object' &&
        'history' in payload
          ? {
              ...(payload as Record<string, unknown>),
              history: [],
              lastCaptureDataUrl: null
            }
          : payload;

      this.overlayWindow.webContents.send(channel, slimPayload);
    }
  }

  public destroyAll(): void {
    for (const win of [this.selectorWindow, this.overlayWindow, this.deckWindow]) {
      if (win && !win.isDestroyed()) {
        win.destroy();
      }
    }
  }
}
