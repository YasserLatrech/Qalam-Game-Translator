import { desktopCapturer, screen, type Display, type NativeImage } from 'electron';
import {
  AppError,
  type BitmapFrame,
  type CapturedFrame,
  type ScreenCapturePort
} from '../../application/ports';
import type { CaptureRegion } from '../../shared/types';

export class ElectronScreenCapture implements ScreenCapturePort {
  private resolveDisplay(region: CaptureRegion | null): Display {
    if (region) {
      const found = screen.getAllDisplays().find((d) => d.id === region.displayId);
      if (found) return found;
    }
    return screen.getPrimaryDisplay();
  }

  private async grabCroppedImage(region: CaptureRegion | null): Promise<NativeImage> {
    const targetDisplay = this.resolveDisplay(region);
    const scale = targetDisplay.scaleFactor || 1;
    const physWidth = Math.max(64, Math.round(targetDisplay.bounds.width * scale));
    const physHeight = Math.max(64, Math.round(targetDisplay.bounds.height * scale));

    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: physWidth, height: physHeight },
      fetchWindowIcons: false
    });

    if (sources.length === 0) {
      throw new AppError(
        'No screen capture sources returned by Electron desktopCapturer',
        'CAPTURE_UNAVAILABLE',
        'تعذر التقاط الشاشة — تأكد من صلاحيات عرض الشاشة'
      );
    }

    const matchedSource =
      sources.find((s) => s.display_id === String(targetDisplay.id)) ?? sources[0];
    const fullImg = matchedSource.thumbnail;
    const fullSize = fullImg.getSize();

    if (fullSize.width <= 0 || fullSize.height <= 0) {
      throw new AppError(
        'Captured screen thumbnail is empty',
        'EMPTY_CAPTURE',
        'صورة الشاشة الملتقطة فارغة'
      );
    }

    // Default to lower 32% subtitle zone if user hasn't drawn a custom box yet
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
      cropX = Math.round(fullSize.width * 0.08);
      cropY = Math.round(fullSize.height * 0.65);
      cropW = Math.round(fullSize.width * 0.84);
      cropH = Math.round(fullSize.height * 0.3);
    }

    // Clamp strictly within fullSize bounds so nativeImage.crop never throws
    const safeX = Math.max(0, Math.min(fullSize.width - 20, cropX));
    const safeY = Math.max(0, Math.min(fullSize.height - 20, cropY));
    const safeW = Math.max(20, Math.min(fullSize.width - safeX, cropW));
    const safeH = Math.max(20, Math.min(fullSize.height - safeY, cropH));

    return fullImg.crop({
      x: safeX,
      y: safeY,
      width: safeW,
      height: safeH
    });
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
    const cropped = await this.grabCroppedImage(region);
    const rawSize = cropped.getSize();
    const rawBmp = cropped.toBitmap();

    // Upscale small subtitle regions so Vision AI & WinRT OCR achieve crisp glyph recognition
    const processedImg =
      rawSize.height < 160
        ? cropped.resize({
            width: Math.min(2400, rawSize.width * 2),
            quality: 'best'
          })
        : cropped;

    const pngBuffer = processedImg.toPNG();
    const pngBase64 = pngBuffer.toString('base64');

    return {
      width: rawSize.width,
      height: rawSize.height,
      rgbaBuffer: new Uint8Array(rawBmp.buffer, rawBmp.byteOffset, rawBmp.byteLength),
      pngBase64,
      dataUrl: `data:image/png;base64,${pngBase64}`
    };
  }
}
