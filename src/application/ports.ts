import type { AiStructuredPayload } from '../shared/schemas';
import type {
  AiProviderId,
  AppSettings,
  CaptureRegion,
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
}

export interface ScreenCapturePort {
  captureBitmapOnly(region: CaptureRegion | null): Promise<BitmapFrame>;
  captureFullFrame(
    region: CaptureRegion | null,
    options?: { includePng?: boolean }
  ): Promise<CapturedFrame>;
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
