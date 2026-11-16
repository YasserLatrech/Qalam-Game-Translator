import {
  desktopCapturer,
  nativeImage,
  screen,
  type Display,
  type NativeImage
} from 'electron';
import {
  AppError,
  type BitmapFrame,
  type CapturedFrame,
  type ScreenCapturePort
} from '../../application/ports';
import type { CaptureRegion } from '../../shared/types';

export type NativeGdiCaptureFn = (
  x: number,
  y: number,
  width: number,
  height: number
) => Promise<Buffer>;

/**
 * Checks whether an RGBA/BGRA buffer is completely black (all RGB bytes == 0),
 * which occurs on Windows when Chromium's WGC capturer returns an uninitialized first frame.
 */
export function isBitmapCompletelyBlank(rgba: Uint8Array): boolean {
  if (rgba.length < 4) return true;
  const totalPixels = Math.floor(rgba.length / 4);
  const step = Math.max(1, Math.floor(totalPixels / 320));
  for (let p = 0; p < totalPixels; p += step) {
    const idx = p * 4;
    if (rgba[idx] !== 0 || rgba[idx + 1] !== 0 || rgba[idx + 2] !== 0) {
      return false;
    }
  }
  return true;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface GrabbedCrop {
  image: NativeImage;
  width: number;
  height: number;
  bitmap: Buffer;
}

export class ElectronScreenCapture implements ScreenCapturePort {
  private beforeCaptureHook: (() => Promise<() => void>) | null = null;
  private desktopCapturerWorks = true;

  constructor(private readonly nativeGdiFallback?: NativeGdiCaptureFn) {}

  public setManualCloakHook(hook: (() => Promise<() => void>) | null): void {
    this.beforeCaptureHook = hook;
  }

  public async getPhysicalCaptureBounds(
    region: CaptureRegion | null
  ): Promise<{ x: number; y: number; width: number; height: number }> {
    const targetDisplay = this.resolveDisplay(region);
    const scale = targetDisplay.scaleFactor || 1;
    const physWidth = Math.max(64, Math.round(targetDisplay.bounds.width * scale));
    const physHeight = Math.max(64, Math.round(targetDisplay.bounds.height * scale));
    const { safeW, safeH, absScreenX, absScreenY } = this.computeCropGeometry(
      targetDisplay,
      region,
      physWidth,
      physHeight
    );
    return {
      x: absScreenX,
      y: absScreenY,
      width: safeW,
      height: safeH
    };
  }

  public async runWithManualCloakIfSet<T>(work: () => Promise<T>): Promise<T> {
    const restore = this.beforeCaptureHook ? await this.beforeCaptureHook() : null;
    try {
      return await work();
    } finally {
      if (restore) {
        restore();
      }
    }
  }

  /**
   * Captures a full-display JPEG snapshot for the Snipping-Tool style Region Selector backdrop.
   * Ensures the user always sees their unobstructed game/desktop clearly while dragging the box,
   * even on GPUs, virtual display adapters, or Windows setups where DWM transparency is disabled.
   */
  public async captureDisplayBackdropDataUrl(targetDisplay: Display): Promise<string | null> {
    const scale = targetDisplay.scaleFactor || 1;
    const physWidth = Math.max(64, Math.round(targetDisplay.bounds.width * scale));
    const physHeight = Math.max(64, Math.round(targetDisplay.bounds.height * scale));

    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: physWidth, height: physHeight },
        fetchWindowIcons: false
      });

      const matchedSource =
        sources.find((s) => s.display_id === String(targetDisplay.id)) ?? sources[0];
      if (matchedSource) {
        const fullImg = matchedSource.thumbnail;
        const fullSize = fullImg.getSize();
        if (fullSize.width > 0 && fullSize.height > 0 && !fullImg.isEmpty()) {
          const bmp = fullImg.toBitmap();
          const rgbaView = new Uint8Array(bmp.buffer, bmp.byteOffset, bmp.byteLength);
          if (!isBitmapCompletelyBlank(rgbaView)) {
            return `data:image/jpeg;base64,${fullImg.toJPEG(85).toString('base64')}`;
          }
        }
      }
    } catch {
      // Fall through to native GDI screen capture
    }

    if (this.nativeGdiFallback) {
      try {
        const absX = Math.round(targetDisplay.bounds.x * scale);
        const absY = Math.round(targetDisplay.bounds.y * scale);
        const pngBuf = await this.nativeGdiFallback(absX, absY, physWidth, physHeight);
        const gdiImg = nativeImage.createFromBuffer(pngBuf);
        const gdiSize = gdiImg.getSize();
        if (gdiSize.width > 0 && gdiSize.height > 0 && !gdiImg.isEmpty()) {
          const bmp = gdiImg.toBitmap();
          const rgbaView = new Uint8Array(bmp.buffer, bmp.byteOffset, bmp.byteLength);
          if (!isBitmapCompletelyBlank(rgbaView)) {
            return `data:image/jpeg;base64,${gdiImg.toJPEG(85).toString('base64')}`;
          }
        }
      } catch {
        // Fall back to pure live DWM window transparency
      }
    }

    return null;
  }

  private resolveDisplay(region: CaptureRegion | null): Display {
    if (region) {
      const found = screen.getAllDisplays().find((d) => d.id === region.displayId);
      if (found) return found;
    }
    return screen.getPrimaryDisplay();
  }

  private computeCropGeometry(
    targetDisplay: Display,
    region: CaptureRegion | null,
    fullWidth: number,
    fullHeight: number
  ): {
    safeX: number;
    safeY: number;
    safeW: number;
    safeH: number;
    absScreenX: number;
    absScreenY: number;
  } {
    const scale = targetDisplay.scaleFactor || 1;
    const physFullW = Math.max(1, Math.round(targetDisplay.bounds.width * scale));
    const physFullH = Math.max(1, Math.round(targetDisplay.bounds.height * scale));
    const ratioX = fullWidth / physFullW;
    const ratioY = fullHeight / physFullH;

    let cropX: number;
    let cropY: number;
    let cropW: number;
    let cropH: number;

    if (region) {
      const relX = region.x - targetDisplay.bounds.x;
      const relY = region.y - targetDisplay.bounds.y;
      cropX = Math.round(relX * scale * ratioX);
      cropY = Math.round(relY * scale * ratioY);
      cropW = Math.round(region.width * scale * ratioX);
      cropH = Math.round(region.height * scale * ratioY);
    } else {
      // Default lower 32% subtitle zone if user hasn't drawn a custom box yet
      cropX = Math.round(fullWidth * 0.08);
      cropY = Math.round(fullHeight * 0.65);
      cropW = Math.round(fullWidth * 0.84);
      cropH = Math.round(fullHeight * 0.3);
    }

    const minDim = Math.max(8, Math.round(20 * Math.min(ratioX, ratioY)));
    const safeX = Math.max(0, Math.min(fullWidth - minDim, cropX));
    const safeY = Math.max(0, Math.min(fullHeight - minDim, cropY));
    const safeW = Math.max(minDim, Math.min(fullWidth - safeX, cropW));
    const safeH = Math.max(minDim, Math.min(fullHeight - safeY, cropH));

    // Physical coordinates for GDI fallback
    const physCropX = region
      ? Math.max(0, Math.round((region.x - targetDisplay.bounds.x) * scale))
      : Math.round(physFullW * 0.08);
    const physCropY = region
      ? Math.max(0, Math.round((region.y - targetDisplay.bounds.y) * scale))
      : Math.round(physFullH * 0.65);

    const absScreenX = Math.round(targetDisplay.bounds.x * scale) + physCropX;
    const absScreenY = Math.round(targetDisplay.bounds.y * scale) + physCropY;

    return { safeX, safeY, safeW, safeH, absScreenX, absScreenY };
  }

  private async tryDesktopCapturerOnce(
    targetDisplay: Display,
    reqWidth: number,
    reqHeight: number,
    region: CaptureRegion | null
  ): Promise<GrabbedCrop | null> {
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: reqWidth, height: reqHeight },
      fetchWindowIcons: false
    });

    if (sources.length === 0) {
      return null;
    }

    const matchedSource =
      sources.find((s) => s.display_id === String(targetDisplay.id)) ?? sources[0];
    const fullImg = matchedSource.thumbnail;
    const fullSize = fullImg.getSize();

    if (fullSize.width <= 0 || fullSize.height <= 0 || fullImg.isEmpty()) {
      return null;
    }

    const { safeX, safeY, safeW, safeH } = this.computeCropGeometry(
      targetDisplay,
      region,
      fullSize.width,
      fullSize.height
    );

    const cropped = fullImg.crop({
      x: safeX,
      y: safeY,
      width: safeW,
      height: safeH
    });

    const bmp = cropped.toBitmap();
    const rgbaView = new Uint8Array(bmp.buffer, bmp.byteOffset, bmp.byteLength);
    if (isBitmapCompletelyBlank(rgbaView)) {
      return null;
    }

    const cropSize = cropped.getSize();
    return {
      image: cropped,
      width: cropSize.width,
      height: cropSize.height,
      bitmap: bmp
    };
  }

  private async grabCroppedImage(
    region: CaptureRegion | null,
    lowResProbeOnly: boolean
  ): Promise<GrabbedCrop> {
    const targetDisplay = this.resolveDisplay(region);
    const scale = targetDisplay.scaleFactor || 1;
    const physWidth = Math.max(64, Math.round(targetDisplay.bounds.width * scale));
    const physHeight = Math.max(64, Math.round(targetDisplay.bounds.height * scale));

    // Ultra-light 320px thumbnail (~36x fewer pixels than 1080p) eliminates DXGI frame stutter while keeping 32x12 grid sharp
    const reqWidth = lowResProbeOnly ? Math.min(320, physWidth) : physWidth;
    const reqHeight = lowResProbeOnly
      ? Math.max(36, Math.round((physHeight * reqWidth) / physWidth))
      : physHeight;

    if (this.desktopCapturerWorks || !this.nativeGdiFallback) {
      let captured = await this.tryDesktopCapturerOnce(
        targetDisplay,
        reqWidth,
        reqHeight,
        region
      );

      if (!captured && !lowResProbeOnly) {
        await delay(45);
        captured = await this.tryDesktopCapturerOnce(
          targetDisplay,
          reqWidth,
          reqHeight,
          region
        );
      }

      if (captured) {
        this.desktopCapturerWorks = true;
        return captured;
      }

      if (!lowResProbeOnly) {
        // Remember if DXGI desktopCapturer is blocked on this GPU so we don't waste retries every tick
        this.desktopCapturerWorks = false;
      }
    }

    // Native Win32 GDI CopyFromScreen fallback via resident Windows worker (captures ONLY the small cropped region!)
    if (this.nativeGdiFallback) {
      const { safeW, safeH, absScreenX, absScreenY } = this.computeCropGeometry(
        targetDisplay,
        region,
        physWidth,
        physHeight
      );
      try {
        const pngBuf = await this.nativeGdiFallback(absScreenX, absScreenY, safeW, safeH);
        const fallbackImg = nativeImage.createFromBuffer(pngBuf);
        const fbSize = fallbackImg.getSize();
        if (fbSize.width > 0 && fbSize.height > 0 && !fallbackImg.isEmpty()) {
          return {
            image: fallbackImg,
            width: fbSize.width,
            height: fbSize.height,
            bitmap: fallbackImg.toBitmap()
          };
        }
      } catch {
        // Fall through to descriptive AppError below
      }
    }

    throw new AppError(
      'Unable to capture game screen pixels (empty or protected surface)',
      'EMPTY_CAPTURE',
      'تعذر التقاط صورة اللعبة — إذا كانت اللعبة بوضع Fullscreen الحصري، اجعلها Borderless Windowed'
    );
  }

  public async captureBitmapOnly(region: CaptureRegion | null): Promise<BitmapFrame> {
    const { width, height, bitmap } = await this.grabCroppedImage(region, true);
    return {
      width,
      height,
      rgbaBuffer: new Uint8Array(bitmap.buffer, bitmap.byteOffset, bitmap.byteLength)
    };
  }

  public async captureFullFrame(
    region: CaptureRegion | null,
    options?: { includePng?: boolean }
  ): Promise<CapturedFrame> {
    const restoreCloak = this.beforeCaptureHook ? await this.beforeCaptureHook() : null;
    try {
      const { image: cropped, width: rawWidth, height: rawHeight, bitmap: rawBmp } =
        await this.grabCroppedImage(region, false);

      // Keep Vision/OCR crisp without bloated multi-megabyte payloads (~18-45 KB JPEG for instant Vision upload)
      let processedImg: NativeImage = cropped;
      if (rawHeight < 180 && rawWidth < 880) {
        const targetWidth = Math.min(1120, Math.round(rawWidth * 1.4));
        if (targetWidth > rawWidth) {
          processedImg = cropped.resize({
            width: targetWidth,
            quality: 'good'
          });
        }
      } else if (rawWidth > 1280) {
        processedImg = cropped.resize({
          width: 1280,
          quality: 'good'
        });
      }

      const visionJpegBase64 = processedImg.toJPEG(88).toString('base64');
      // Skip expensive synchronous PNG compression in pure AI Vision mode (saves ~15-35ms CPU & MBs per frame)
      const pngBase64 =
        options?.includePng === false ? '' : processedImg.toPNG().toString('base64');

      // Tiny ~6KB JPEG thumbnail for UI preview so IPC & renderer RAM stay near zero
      const thumbWidth = Math.min(360, rawWidth);
      const thumbImg =
        rawWidth > thumbWidth
          ? cropped.resize({ width: thumbWidth, quality: 'good' })
          : cropped;
      const previewJpegB64 = thumbImg.toJPEG(58).toString('base64');

      return {
        width: rawWidth,
        height: rawHeight,
        rgbaBuffer: new Uint8Array(rawBmp.buffer, rawBmp.byteOffset, rawBmp.byteLength),
        pngBase64,
        visionJpegBase64,
        dataUrl: `data:image/jpeg;base64,${previewJpegB64}`
      };
    } finally {
      if (restoreCloak) {
        restoreCloak();
      }
    }
  }
}
