import type { AiStructuredPayload } from '../shared/schemas';
import type {
  AiProviderId,
  AppSettings,
  CaptureRegion,
  SourceOcrLanguage
} from '../shared/types';

export interface BitmapFrame {
  width: number;
  height: number;
  rgbaBuffer: Uint8Array;
}

export interface CapturedFrame extends BitmapFrame {
  pngBase64: string;
  dataUrl: string;
}

export interface OcrLineBox {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StructuredOcrResult {
  text: string;
  bitmapWidth: number;
  bitmapHeight: number;
  lines: OcrLineBox[];
}

export interface DirectRegionOcrResult extends StructuredOcrResult {
  previewDataUrl?: string;
}

export interface ScreenCapturePort {
  captureBitmapOnly(region: CaptureRegion | null): Promise<BitmapFrame>;
  captureFullFrame(region: CaptureRegion | null): Promise<CapturedFrame>;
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
  translateFromVision(
    pngBase64: string,
    systemPrompt: string,
    settings: AppSettings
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
