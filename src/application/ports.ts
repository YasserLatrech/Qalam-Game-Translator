import type { AiStructuredPayload } from '../shared/schemas';
import type {
  AiProviderId,
  AppSettings,
  CaptureRegion,
  LicenseState,
  OcrLineBox,
  SourceOcrLanguage,
  StructuredOcrResult
} from '../shared/types';

export type { OcrLineBox, StructuredOcrResult };

export interface BitmapFrame {
  width: number;
  height: number;
  rgbaBuffer: Uint8Array;
}

export interface CapturedFrame extends BitmapFrame {
  pngBase64: string;
  visionJpegBase64?: string;
  dataUrl: string;
}

export interface DirectRegionOcrResult extends StructuredOcrResult {
  previewDataUrl?: string;
  blank?: boolean;
}

export interface ScreenCapturePort {
  captureBitmapOnly(region: CaptureRegion | null): Promise<BitmapFrame>;
  captureFullFrame(
    region: CaptureRegion | null,
    options?: {
      includePng?: boolean;
      includeVisionJpeg?: boolean;
      gdiReportedBlank?: boolean;
    }
  ): Promise<CapturedFrame>;
  canUseDirectGdiCapture?(region: CaptureRegion | null): boolean;
}

export interface LocalOcrPort {
  extractText(pngBase64: string, language: SourceOcrLanguage): Promise<string>;
  extractStructured?(
    pngBase64: string,
    language: SourceOcrLanguage
  ): Promise<StructuredOcrResult>;
  extractFromScreenRegion?(
    region: CaptureRegion | null,
    language: SourceOcrLanguage,
    includePreview?: boolean
  ): Promise<DirectRegionOcrResult | null>;
}

export interface AiTranslatorPort {
  readonly id: AiProviderId;
  supportsVision(settings: AppSettings): boolean;
  isConfigured(settings: AppSettings): boolean;
  resetCooldowns?(): void;
  testConnection?(
    userPrompt: string,
    systemPrompt: string,
    settings: AppSettings
  ): Promise<AiStructuredPayload>;
  translateFromVision(
    imageBase64: string,
    systemPrompt: string,
    settings: AppSettings,
    mimeType?: 'image/jpeg' | 'image/png'
  ): Promise<AiStructuredPayload>;
  translateFromText(
    userPrompt: string,
    systemPrompt: string,
    settings: AppSettings
  ): Promise<AiStructuredPayload>;
}

export interface ConfigStorePort {
  load(): Promise<AppSettings>;
  save(settings: AppSettings): Promise<void>;
}

export interface LicenseVerifierPort {
  activate(licenseKey: string, deviceName?: string): Promise<LicenseState>;
  deactivate(current: LicenseState): Promise<LicenseState>;
}

export class AppError extends Error {
  constructor(
    public readonly message: string,
    public readonly code: string = 'TRANSLATION_ERROR',
    public readonly messageAr: string = 'حدث خطأ أثناء الترجمة'
  ) {
    super(message);
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
