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

export class ElectronScreenCapture implements ScreenCapturePort {
  private beforeCaptureHook: (() => Promise<() => void>) | null = null;

  constructor(private readonly nativeGdiFallback?: NativeGdiCaptureFn) {}

  public setManualCloakHook(hook: (() => Promise<() => void>) | null): void {
    this.beforeCaptureHook = hook;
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
    let cropX: number;
    let cropY: number;
    let cropW: number;
    let cropH: number;

    if (region) {
      const relX = region.x - targetDisplay.bounds.x;
      const relY = region.y - targetDisplay.bounds.y;
      cropX = Math.round(relX * scale);
      cropY = Math.round(relY * scale);
      cropW = Math.round(region.width * scale);
      cropH = Math.round(region.height * scale);
    } else {
      // Default lower 32% subtitle zone if user hasn't drawn a custom box yet
      cropX = Math.round(fullWidth * 0.08);
      cropY = Math.round(fullHeight * 0.65);
      cropW = Math.round(fullWidth * 0.84);
      cropH = Math.round(fullHeight * 0.3);
    }

    const safeX = Math.max(0, Math.min(fullWidth - 20, cropX));
    const safeY = Math.max(0, Math.min(fullHeight - 20, cropY));
    const safeW = Math.max(20, Math.min(fullWidth - safeX, cropW));
    const safeH = Math.max(20, Math.min(fullHeight - safeY, cropH));

    const absScreenX = Math.round(targetDisplay.bounds.x * scale) + safeX;
    const absScreenY = Math.round(targetDisplay.bounds.y * scale) + safeY;

    return { safeX, safeY, safeW, safeH, absScreenX, absScreenY };
  }

  private async tryDesktopCapturerOnce(
    targetDisplay: Display,
    physWidth: number,
    physHeight: number,
    region: CaptureRegion | null
  ): Promise<NativeImage | null> {
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: physWidth, height: physHeight },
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

    return cropped;
  }

  private async grabCroppedImage(region: CaptureRegion | null): Promise<NativeImage> {
    const targetDisplay = this.resolveDisplay(region);
    const scale = targetDisplay.scaleFactor || 1;
    const physWidth = Math.max(64, Math.round(targetDisplay.bounds.width * scale));
    const physHeight = Math.max(64, Math.round(targetDisplay.bounds.height * scale));

    // Attempt 1: Electron desktopCapturer (DXGI)
    let captured = await this.tryDesktopCapturerOnce(
      targetDisplay,
      physWidth,
      physHeight,
      region
    );

    // Attempt 2: Short retry if display compositor had not delivered first frame yet
    if (!captured) {
      await delay(55);
      captured = await this.tryDesktopCapturerOnce(
        targetDisplay,
        physWidth,
        physHeight,
        region
      );
    }

    if (captured) {
      return captured;
    }

    // Attempt 3: Native Win32 GDI CopyFromScreen fallback via resident Windows worker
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
          return fallbackImg;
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
    const cropped = await this.grabCroppedImage(region);
    const size = cropped.getSize();
    const bmp = cropped.toBitmap();
    return {
      width: size.width,
      height: size.height,
      rgbaBuffer: new Uint8Array(bmp.buffer, bmp.byteOffset, bmp.byteLength)
    };
  }

  public async captureFullFrame(region: CaptureRegion | null): Promise<CapturedFrame> {
    const restoreCloak = this.beforeCaptureHook ? await this.beforeCaptureHook() : null;
    try {
      const cropped = await this.grabCroppedImage(region);
      const rawSize = cropped.getSize();
      const rawBmp = cropped.toBitmap();

      // Upscale compact or 720p subtitle regions so WinRT OCR & Vision AI read thin glyphs cleanly,
      // while capping ultra-wide 4K captures to keep latency low.
      let processedImg: NativeImage = cropped;
      if (rawSize.height < 260 || rawSize.width < 1050) {
        const targetWidth = Math.min(2000, Math.round(rawSize.width * 1.85));
        if (targetWidth > rawSize.width) {
          processedImg = cropped.resize({
            width: targetWidth,
            quality: 'best'
          });
        }
      } else if (rawSize.width > 1920) {
        processedImg = cropped.resize({
          width: 1920,
          quality: 'good'
        });
      }

      const pngBuffer = processedImg.toPNG();
      const pngBase64 = pngBuffer.toString('base64');

      return {
        width: rawSize.width,
        height: rawSize.height,
        rgbaBuffer: new Uint8Array(rawBmp.buffer, rawBmp.byteOffset, rawBmp.byteLength),
        pngBase64,
        dataUrl: `data:image/png;base64,${pngBase64}`
      };
    } finally {
      if (restoreCloak) {
        restoreCloak();
      }
    }
  }
}
