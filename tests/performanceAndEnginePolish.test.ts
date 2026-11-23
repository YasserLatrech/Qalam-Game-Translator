import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const { getSourcesMock, getPrimaryDisplayMock, getAllDisplaysMock, dipToScreenRectMock } = vi.hoisted(() => ({
  getSourcesMock: vi.fn(),
  getPrimaryDisplayMock: vi.fn(() => ({
    id: 1,
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    scaleFactor: 1
  })),
  getAllDisplaysMock: vi.fn(() => [
    {
      id: 1,
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
      scaleFactor: 1
    }
  ]),
  dipToScreenRectMock: vi.fn((_win: null, rect: { x: number; y: number; width: number; height: number }) => rect)
}));

vi.mock('electron', () => ({
  desktopCapturer: { getSources: getSourcesMock },
  screen: {
    getPrimaryDisplay: getPrimaryDisplayMock,
    getAllDisplays: getAllDisplaysMock,
    dipToScreenRect: dipToScreenRectMock
  },
  nativeImage: {
    createFromBuffer: vi.fn(() => ({
      isEmpty: () => false,
      getSize: () => ({ width: 100, height: 40 }),
      toBitmap: () => Buffer.alloc(100 * 40 * 4, 0),
      resize: vi.fn(function (this: unknown) {
        return this;
      }),
      toJPEG: () => Buffer.from('jpg'),
      toPNG: () => Buffer.from('png')
    }))
  }
}));

import type { BitmapFrame } from '../src/application/ports';
import { ElectronScreenCapture } from '../src/infrastructure/capture/electronScreenCapture';
import type {
  AiTranslatorPort,
  ConfigStorePort,
  LocalOcrPort,
  ScreenCapturePort
} from '../src/application/ports';
import {
  extractCleanGameDialogue,
  TranslationService
} from '../src/application/translationService';
import { TypewriterStabilizer } from '../src/application/typewriterStabilizer';
import { computeLuminanceGrid, FrameStabilityDetector } from '../src/domain/frameStability';
import { SubtitleRendererCard } from '../src/renderer/components/SubtitleRendererCard';
import { ControlDeckView } from '../src/renderer/views/ControlDeck/ControlDeckView';
import { SubtitleOverlayView } from '../src/renderer/views/SubtitleOverlay/SubtitleOverlayView';
import { DEFAULT_APP_SETTINGS } from '../src/shared/schemas';
import type { AppSettings, RuntimeSnapshot } from '../src/shared/types';

function makeBoxRgba(val: number, width = 64, height = 24): Uint8Array {
  const buf = new Uint8Array(width * height * 4);
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = val;
    buf[i + 1] = val;
    buf[i + 2] = val;
    buf[i + 3] = 255;
  }
  return buf;
}

describe('Engine Performance, Adaptive Watch Loop & Claude-Grade UI Polish', () => {
  it('exposes active stabilization state without changing getWatchLoopState shape and throttles forced-ceiling Vision calls on empty 3D exploration', async () => {
    let saved: AppSettings = {
      ...DEFAULT_APP_SETTINGS,
      activeProvider: 'gemini',
      credentials: {
        ...DEFAULT_APP_SETTINGS.credentials,
        geminiApiKey: 'AIzaSyFakeKeyForTest123456789012345'
      }
    };

    const configStore: ConfigStorePort = {
      load: vi.fn(async () => saved),
      save: vi.fn(async (next) => {
        saved = next;
      })
    };

    let bgVal = 10;
    const screenCapture: ScreenCapturePort = {
      captureBitmapOnly: vi.fn(async () => {
        bgVal = (bgVal + 43) % 210 + 15;
        return { width: 64, height: 24, rgbaBuffer: makeBoxRgba(bgVal) };
      }),
      captureFullFrame: vi.fn(async () => ({
        width: 64,
        height: 24,
        rgbaBuffer: makeBoxRgba(bgVal),
        pngBase64: '',
        visionJpegBase64: 'ZmFrZQ==',
        dataUrl: 'data:image/jpeg;base64,ZmFrZQ=='
      }))
    };

    const localOcr: LocalOcrPort = {
      extractText: vi.fn(async () => '')
    };

    let returnDialogue = false;
    const visionSpy = vi.fn(async () =>
      returnDialogue
        ? {
            hasDialogue: true,
            kind: 'dialogue' as const,
            speaker: 'جيرالت',
            speakerOriginal: 'Geralt',
            arabic: 'استعد للمعركة!',
            choices: [],
            original: 'Prepare for battle!'
          }
        : {
            hasDialogue: false,
            kind: 'dialogue' as const,
            speaker: null,
            speakerOriginal: null,
            arabic: '',
            choices: [],
            original: ''
          }
    );

    const geminiProvider: AiTranslatorPort = {
      id: 'gemini',
      supportsVision: () => true,
      isConfigured: () => true,
      translateFromVision: visionSpy,
      translateFromText: vi.fn()
    };

    const service = new TranslationService(
      configStore,
      screenCapture,
      localOcr,
      [geminiProvider]
    );
    await service.initialize();
    service.setAutoWatchingState(true);

    // 1. FrameStabilityDetector signals isActivelyStabilizing during transition
    const stability = new FrameStabilityDetector({
      changeThreshold: 3.8,
      settleThreshold: 1.25,
      maxStabilizingTicks: 3
    });
    const g1 = computeLuminanceGrid(makeBoxRgba(20), 64, 24);
    const g2 = computeLuminanceGrid(makeBoxRgba(90), 64, 24);
    expect(stability.evaluate(g1)).toBe('stabilizing');
    expect(stability.isActivelyStabilizing()).toBe(true);
    expect(stability.evaluate(g1)).toBe('trigger');
    expect(stability.isActivelyStabilizing()).toBe(false);
    stability.markTranslated(g1);
    expect(stability.evaluate(g2)).toBe('stabilizing');
    expect(stability.isActivelyStabilizing()).toBe(true);

    // 2. Drive 6 moving frames -> hits ceiling #1 -> Vision returns hasDialogue:false (emptyTriggers = 1)
    for (let i = 0; i < 6; i++) {
      await service.pollAutoWatchTick();
    }
    expect(visionSpy).toHaveBeenCalledTimes(1);
    expect(service.getWatchAdaptiveState().consecutiveEmptyTriggers).toBe(1);

    // 3. Drive 6 more moving frames -> hits ceiling #2 -> Vision returns hasDialogue:false (emptyTriggers = 2)
    for (let i = 0; i < 6; i++) {
      await service.pollAutoWatchTick();
    }
    expect(visionSpy).toHaveBeenCalledTimes(2);
    expect(service.getWatchAdaptiveState().consecutiveEmptyTriggers).toBe(2);

    // 4. Subsequent moving-grass ceiling skips Vision API call (0 wasted Vision calls on empty exploration!)
    for (let i = 0; i < 6; i++) {
      await service.pollAutoWatchTick();
    }
    expect(visionSpy).toHaveBeenCalledTimes(2);

    // 5. As soon as a real dialogue box appears and settles cleanly, Vision triggers immediately and resets empty counter!
    returnDialogue = true;
    const settledBuf = makeBoxRgba(230);
    screenCapture.captureBitmapOnly = vi.fn(async () => ({
      width: 64,
      height: 24,
      rgbaBuffer: settledBuf
    }));
    await service.pollAutoWatchTick();
    await service.pollAutoWatchTick();
    expect(visionSpy).toHaveBeenCalledTimes(3);
    expect(service.getWatchAdaptiveState().consecutiveEmptyTriggers).toBe(0);
    expect(service.getSnapshot().overlayState.current?.arabicRaw).toBe('استعد للمعركة!');
  });

  it('repairs OCR gamepad bracket misreads like (RBI -> [RB] without altering real parenthesized phrases', () => {
    const repaired = extractCleanGameDialogue(
      'Hold (RBI before the Stellaron explodes!',
      'en-US',
      false
    );
    expect(repaired.bodyText).toBe('Hold [RB] before the Stellaron explodes!');

    const untouched = extractCleanGameDialogue(
      'Meet us at the station (Sector VII) tonight.',
      'en-US',
      false
    );
    expect(untouched.bodyText).toBe('Meet us at the station (Sector VII) tonight.');
  });

  it('renders Claude-grade 1.0 default scale ControlDeck, context-smart Hero CTA, performance presets, and zero 60fps pulse on live Overlay', () => {
    expect(DEFAULT_APP_SETTINGS.appearance.uiZoom).toBe(1.0);

    const initialSnapshot: RuntimeSnapshot = {
      settings: structuredClone(DEFAULT_APP_SETTINGS),
      isAutoWatching: false,
      overlayState: { status: 'idle', current: null },
      history: [],
      lastCaptureDataUrl: null
    };

    const firstRunHtml = renderToStaticMarkup(
      React.createElement(ControlDeckView, { snapshot: initialSnapshot })
    );
    expect(firstRunHtml).toContain('100%');
    expect(firstRunHtml).toContain('ag-btn-hero');
    expect(firstRunHtml).toContain('متوازن للألعاب');
    expect(firstRunHtml).toContain('أقصى توفير للموارد');
    expect(firstRunHtml).toContain('role="switch"');

    const activeSnapshot: RuntimeSnapshot = {
      settings: {
        ...DEFAULT_APP_SETTINGS,
        captureRegion: {
          displayId: 1,
          x: 200,
          y: 780,
          width: 1100,
          height: 180,
          scaleFactor: 1
        }
      },
      isAutoWatching: true,
      overlayState: {
        status: 'translating',
        current: {
          id: 'd-1',
          timestamp: Date.now(),
          hasDialogue: true,
          kind: 'dialogue',
          speaker: 'مارتش سيفنث',
          speakerOriginal: 'March 7th',
          arabicRaw: 'انتبه أمامك!',
          arabicFormatted: 'انتبه أمامك!',
          arabicLines: ['انتبه أمامك!'],
          choices: [],
          originalText: 'Watch out ahead!',
          providerUsed: 'open_gpt',
          latencyMs: 184,
          fromCache: false
        }
      },
      history: [],
      lastCaptureDataUrl: null
    };

    const activeHtml = renderToStaticMarkup(
      React.createElement(ControlDeckView, { snapshot: activeSnapshot })
    );
    expect(activeHtml).toContain('184ms');
    expect(activeHtml).toContain('تصغير للعب');
    expect(activeHtml).toContain('ag-btn-live');

    // Transparent in-game overlay MUST NOT run 60fps infinite live-dot animation
    const liveOverlayHtml = renderToStaticMarkup(
      React.createElement(SubtitleRendererCard, {
        appearance: activeSnapshot.settings.appearance,
        overlayState: activeSnapshot.overlayState,
        isPreviewStage: false
      })
    );
    expect(liveOverlayHtml).not.toContain('live-dot');

    // Preview stage inside ControlDeck keeps live-dot cleanly
    const previewStageHtml = renderToStaticMarkup(
      React.createElement(SubtitleRendererCard, {
        appearance: activeSnapshot.settings.appearance,
        overlayState: activeSnapshot.overlayState,
        isPreviewStage: true
      })
    );
    expect(previewStageHtml).toContain('live-dot');
  });

  it('uses nativeGridProbe before desktopCapturer in ElectronScreenCapture and distinguishes black fade screens from GDI-blocked surfaces', async () => {
    getSourcesMock.mockReset();
    const probeMock = vi.fn<() => Promise<BitmapFrame | null>>(async () => ({
      width: 32,
      height: 12,
      rgbaBuffer: new Uint8Array(32 * 12 * 4).fill(80)
    }));
    const gdiFallbackMock = vi.fn(async () => Buffer.from('fake-png'));

    const capture = new ElectronScreenCapture(gdiFallbackMock, probeMock);
    const regionA = { displayId: 1, x: 100, y: 800, width: 900, height: 160, scaleFactor: 1 };

    // 1. Happy path: nativeGridProbe succeeds -> ZERO desktopCapturer.getSources calls!
    const frame1 = await capture.captureBitmapOnly(regionA);
    expect(frame1.width).toBe(32);
    expect(probeMock).toHaveBeenCalledTimes(1);
    expect(getSourcesMock).not.toHaveBeenCalled();

    // 2. Black cutscene fade: probe returns null, desktopCapturer also returns blank, GDI fallback returns black -> nativeProbeWorks stays true!
    probeMock.mockResolvedValueOnce(null);
    getSourcesMock.mockResolvedValueOnce([
      {
        display_id: '1',
        thumbnail: {
          isEmpty: () => false,
          getSize: () => ({ width: 320, height: 180 }),
          crop: () => ({
            getSize: () => ({ width: 150, height: 30 }),
            toBitmap: () => Buffer.alloc(150 * 30 * 4, 0)
          })
        }
      }
    ]);
    await capture.captureBitmapOnly(regionA);
    probeMock.mockResolvedValueOnce({
      width: 32,
      height: 12,
      rgbaBuffer: new Uint8Array(32 * 12 * 4).fill(95)
    });
    await capture.captureBitmapOnly(regionA);
    expect(probeMock).toHaveBeenCalledTimes(3);

    // 3. Hardware-protected game where GDI returns null while desktopCapturer succeeds -> stops double-probing until region changes!
    probeMock.mockResolvedValueOnce(null);
    getSourcesMock.mockResolvedValue([
      {
        display_id: '1',
        thumbnail: {
          isEmpty: () => false,
          getSize: () => ({ width: 320, height: 180 }),
          crop: () => ({
            getSize: () => ({ width: 150, height: 30 }),
            toBitmap: () => Buffer.alloc(150 * 30 * 4, 140)
          })
        }
      }
    ]);
    await capture.captureBitmapOnly(regionA);
    await capture.captureBitmapOnly(regionA);
    expect(probeMock).toHaveBeenCalledTimes(4); // skipped on 5th call!

    // Changing region re-enables nativeGridProbe automatically
    const regionB = { displayId: 1, x: 120, y: 820, width: 900, height: 160, scaleFactor: 1 };
    probeMock.mockResolvedValueOnce({
      width: 32,
      height: 12,
      rgbaBuffer: new Uint8Array(32 * 12 * 4).fill(110)
    });
    await capture.captureBitmapOnly(regionB);
    expect(probeMock).toHaveBeenCalledTimes(5);
  });

  it('prevents 95ms stabilizing spin and throttles OCR forced-ceiling probes during empty 3D exploration', async () => {
    let saved: AppSettings = {
      ...DEFAULT_APP_SETTINGS,
      activeProvider: 'quick_free'
    };
    const configStore: ConfigStorePort = {
      load: vi.fn(async () => saved),
      save: vi.fn(async (next) => {
        saved = next;
      })
    };

    let bgVal = 10;
    const screenCapture: ScreenCapturePort = {
      captureBitmapOnly: vi.fn(async () => {
        bgVal = (bgVal + 43) % 210 + 15;
        return { width: 64, height: 24, rgbaBuffer: makeBoxRgba(bgVal) };
      }),
      captureFullFrame: vi.fn()
    };
    const ocrSpy = vi.fn(async () => ({
      text: '',
      bitmapWidth: 64,
      bitmapHeight: 24,
      lines: []
    }));
    const localOcr: LocalOcrPort = {
      extractText: vi.fn(async () => ''),
      extractStructured: ocrSpy,
      extractFromScreenRegion: ocrSpy
    };
    const quickFree: AiTranslatorPort = {
      id: 'quick_free',
      supportsVision: () => false,
      isConfigured: () => true,
      translateFromVision: vi.fn(),
      translateFromText: vi.fn()
    };

    const service = new TranslationService(configStore, screenCapture, localOcr, [quickFree]);
    await service.initialize();
    service.setAutoWatchingState(true);

    // 2 forced-ceiling cycles of empty 3D movement -> consecutiveEmptyTriggers = 2
    for (let i = 0; i < 12; i++) {
      await service.pollAutoWatchTick();
    }
    expect(service.getWatchAdaptiveState().consecutiveEmptyTriggers).toBe(2);
    const ocrCallsAtEmpty2 = ocrSpy.mock.calls.length;

    // Next 6 moving ticks: MUST NOT flip overlayStatus to 'stabilizing', MUST return false (allow backoff),
    // and MUST skip the forced-ceiling OCR pass!
    for (let i = 0; i < 6; i++) {
      const hot = await service.pollAutoWatchTick();
      expect(hot).toBe(false);
      expect(service.getWatchLoopState().overlayStatus).toBe('idle');
    }
    expect(ocrSpy).toHaveBeenCalledTimes(ocrCallsAtEmpty2);
  });

  it('escapes silent blank GDI frames via desktopCapturer fallback, resolves mixed-DPI monitors, and switches on fast dialogue skip', async () => {
    // 1. Mixed-DPI multi-monitor mapping via dipToScreenRect
    getAllDisplaysMock.mockReturnValueOnce([
      { id: 1, bounds: { x: 0, y: 0, width: 1536, height: 864 }, workArea: { x: 0, y: 0, width: 1536, height: 824 }, scaleFactor: 1.25 },
      { id: 2, bounds: { x: 1536, y: 0, width: 1920, height: 1080 }, workArea: { x: 1536, y: 0, width: 1920, height: 1040 }, scaleFactor: 1 }
    ]);
    dipToScreenRectMock.mockImplementation((_win, rect) => {
      if (rect.x >= 1536) {
        return { x: 1920 + (rect.x - 1536), y: rect.y, width: rect.width, height: rect.height };
      }
      return {
        x: Math.round(rect.x * 1.25),
        y: Math.round(rect.y * 1.25),
        width: Math.round(rect.width * 1.25),
        height: Math.round(rect.height * 1.25)
      };
    });

    const capture = new ElectronScreenCapture();
    const secRegion = { displayId: 2, x: 1636, y: 800, width: 800, height: 150, scaleFactor: 1 };
    const physBounds = await capture.getPhysicalCaptureBounds(secRegion);
    expect(physBounds).toEqual({ x: 2020, y: 800, width: 800, height: 150 });
    dipToScreenRectMock.mockImplementation((_win, rect) => rect);

    // 2. Silent blank GDI ocr_region falls back to captureFullFrame and disables GDI when desktopCapturer works
    getSourcesMock.mockResolvedValue([
      {
        display_id: '1',
        thumbnail: {
          isEmpty: () => false,
          getSize: () => ({ width: 1920, height: 1080 }),
          crop: () => ({
            getSize: () => ({ width: 800, height: 150 }),
            toBitmap: () => Buffer.alloc(800 * 150 * 4, 150),
            resize: vi.fn(function (this: unknown) {
              return this;
            }),
            toJPEG: () => Buffer.from('jpg'),
            toPNG: () => Buffer.from('png')
          })
        }
      }
    ]);
    const blankAwareCapture = new ElectronScreenCapture(
      vi.fn(),
      vi.fn(async () => null)
    );
    const region = { displayId: 1, x: 100, y: 800, width: 800, height: 150, scaleFactor: 1 };
    const directBlankOcr: LocalOcrPort = {
      extractText: vi.fn(async () => 'Recovered via desktopCapturer!'),
      extractStructured: vi.fn(async () => ({
        text: 'Recovered via desktopCapturer!',
        bitmapWidth: 800,
        bitmapHeight: 150,
        lines: [{ text: 'Recovered via desktopCapturer!', x: 10, y: 20, w: 400, h: 30 }]
      })),
      extractFromScreenRegion: vi.fn(async () => ({
        text: '',
        bitmapWidth: 800,
        bitmapHeight: 150,
        lines: [],
        blank: true
      }))
    };
    const stabilizer = new TypewriterStabilizer(
      blankAwareCapture,
      directBlankOcr,
      new FrameStabilityDetector()
    );
    const snap1 = await stabilizer.readSingleOcrSnapshot(
      { ...DEFAULT_APP_SETTINGS, captureRegion: region },
      false
    );
    expect(snap1.extracted.bodyText).toBe('Recovered via desktopCapturer!');
    expect(blankAwareCapture.canUseDirectGdiCapture(region)).toBe(false);

    // 3. Fast dialogue skip switches cleanly to the shorter new line after 2 consistent reads
    const seq = [
      'A very long opening sentence before the player skips it...',
      'Hold on!',
      'Hold on!'
    ];
    let idx = 0;
    const skipOcr: LocalOcrPort = {
      extractText: vi.fn(async () => ''),
      extractStructured: vi.fn(async () => ({ text: '', bitmapWidth: 800, bitmapHeight: 150, lines: [] })),
      extractFromScreenRegion: vi.fn(async () => {
        const text = seq[Math.min(idx++, seq.length - 1)];
        return {
          text,
          bitmapWidth: 800,
          bitmapHeight: 150,
          lines: [{ text, x: 10, y: 20, w: 300, h: 28 }]
        };
      })
    };
    const skipStabilizer = new TypewriterStabilizer(
      { captureBitmapOnly: vi.fn(), captureFullFrame: vi.fn() },
      skipOcr,
      new FrameStabilityDetector()
    );
    const initialSnap = await skipStabilizer.readSingleOcrSnapshot(
      { ...DEFAULT_APP_SETTINGS, captureRegion: region },
      false
    );
    const settled = await skipStabilizer.finishOcrTypewriterReveal(
      initialSnap,
      { ...DEFAULT_APP_SETTINGS, captureRegion: region },
      true,
      () => false
    );
    expect(settled && settled !== 'stale' ? settled.extracted.bodyText : '').toBe('Hold on!');

    // 4. Unlocked overlay pins Drag & Lock bar with flex-shrink:0 and justify-content:space-between
    const unlockedHtml = renderToStaticMarkup(
      React.createElement(SubtitleOverlayView, {
        snapshot: {
          settings: { ...DEFAULT_APP_SETTINGS, overlayLocked: false },
          isAutoWatching: false,
          overlayState: { status: 'idle', current: null },
          history: [],
          lastCaptureDataUrl: null
        }
      })
    );
    expect(unlockedHtml).toContain('justify-content:space-between');
    expect(unlockedHtml).toContain('flex-shrink:0');
  });
});
