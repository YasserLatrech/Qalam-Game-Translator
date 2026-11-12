import { app, BrowserWindow, screen, shell } from 'electron';
import path from 'node:path';
import type { AppSettings, OverlayBounds } from '../shared/types';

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
  private deckHiddenForSelector = false;
  private currentUiZoom = 1.25;
  private readonly preloadPath: string;
  private readonly iconPath: string | undefined;

  constructor(
    preloadPath: string,
    iconPath: string | undefined,
    private readonly onOverlayBoundsChanged: (bounds: OverlayBounds) => void,
    private readonly onDeckClosed: () => void
  ) {
    this.preloadPath = preloadPath;
    this.iconPath = iconPath;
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
    await new Promise((resolve) => setTimeout(resolve, 90));

    return () => {
      if (!win.isDestroyed()) {
        win.setOpacity(1);
      }
    };
  }

  public createOrUpdateOverlayWindow(settings: AppSettings): BrowserWindow {
    if (!this.overlayWindow || this.overlayWindow.isDestroyed()) {
      const primary = screen.getPrimaryDisplay();
      const wa = primary.workArea;
      const defaultWidth = Math.min(1020, Math.round(wa.width * 0.72));
      const defaultHeight = 250;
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
    }

    this.applyOverlaySettings(settings);
    return this.overlayWindow;
  }

  public applyOverlaySettings(settings: AppSettings): void {
    const win = this.overlayWindow;
    if (!win || win.isDestroyed()) return;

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

  public openRegionSelectorWindow(): BrowserWindow {
    if (this.selectorWindow && !this.selectorWindow.isDestroyed()) {
      this.selectorWindow.focus();
      return this.selectorWindow;
    }

    // Hide ControlDeck while drawing capture box so the gamer sees the game screen unobstructed
    if (
      this.deckWindow &&
      !this.deckWindow.isDestroyed() &&
      this.deckWindow.isVisible() &&
      !this.deckWindow.isMinimized()
    ) {
      this.deckHiddenForSelector = true;
      this.deckWindow.hide();
    }

    const cursorPt = screen.getCursorScreenPoint();
    const targetDisplay = screen.getDisplayNearestPoint(cursorPt);
    const { x, y, width, height } = targetDisplay.bounds;

    const win = new BrowserWindow({
      x,
      y,
      width,
      height,
      transparent: true,
      frame: false,
      fullscreen: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      hasShadow: false,
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    });

    win.setAlwaysOnTop(true, 'screen-saver');
    win.setBounds({ x, y, width, height });

    const query = new URLSearchParams({
      displayId: String(targetDisplay.id),
      boundsX: String(x),
      boundsY: String(y),
      scaleFactor: String(targetDisplay.scaleFactor || 1)
    }).toString();

    loadRoute(win, `selector?${query}`);

    win.on('closed', () => {
      this.selectorWindow = null;
      if (this.deckHiddenForSelector && this.deckWindow && !this.deckWindow.isDestroyed()) {
        this.deckHiddenForSelector = false;
        this.deckWindow.show();
      }
    });

    this.selectorWindow = win;
    return win;
  }

  public closeRegionSelectorWindow(didSelectRegion = false): void {
    const shouldHandleDeck = this.deckHiddenForSelector;
    this.deckHiddenForSelector = false;

    if (this.selectorWindow && !this.selectorWindow.isDestroyed()) {
      this.selectorWindow.close();
      this.selectorWindow = null;
    }

    if (shouldHandleDeck && this.deckWindow && !this.deckWindow.isDestroyed()) {
      if (didSelectRegion) {
        // Keep Qalam in taskbar and leave the game unobstructed for live HUD play
        this.deckWindow.showInactive();
        this.deckWindow.minimize();
      } else {
        this.deckWindow.show();
        this.deckWindow.focus();
      }
    }
  }

  public broadcast(channel: string, payload: unknown): void {
    if (this.deckWindow && !this.deckWindow.isDestroyed()) {
      this.deckWindow.webContents.send(channel, payload);
    }

    // Send slimmed snapshot (without history/capture thumbnails) to Overlay & Selector windows to save IPC & renderer RAM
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

    for (const win of [this.overlayWindow, this.selectorWindow]) {
      if (win && !win.isDestroyed()) {
        win.webContents.send(channel, slimPayload);
      }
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
