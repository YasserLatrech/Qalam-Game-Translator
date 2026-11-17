import {
  buildCompletenessSignature,
  countAlphanumericGrowthChars,
  type ExtractedGameDialogue,
  extractCleanGameDialogue,
  hasReadableDialogueText
} from '../domain/dialogueExtractor';
import {
  computeLuminanceGrid,
  FrameStabilityDetector,
  haveLuminanceGridsSettled
} from '../domain/frameStability';
import type { AppSettings, StructuredOcrResult } from '../shared/types';
import type { LocalOcrPort, ScreenCapturePort } from './ports';

export interface OcrSnapshot {
  extracted: ExtractedGameDialogue;
  previewDataUrl?: string;
  supportsMultiPass: boolean;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Coordinates Vision pixel stabilization and multi-pass OCR typewriter gating
 * so partial mid-typing fragments never trigger premature AI translations or speech.
 */
export class TypewriterStabilizer {
  private directOcrBlockedUntil = 0;

  constructor(
    private readonly screenCapture: ScreenCapturePort,
    private readonly localOcr: LocalOcrPort,
    private readonly stability: FrameStabilityDetector
  ) {}

  public async readSingleOcrSnapshot(
    settings: AppSettings,
    includePreview: boolean
  ): Promise<OcrSnapshot> {
    let ocrData: StructuredOcrResult | string | null = null;
    let previewDataUrl: string | undefined;

    if (this.localOcr.extractFromScreenRegion && Date.now() >= this.directOcrBlockedUntil) {
      try {
        const directOcr = await this.localOcr.extractFromScreenRegion(
          settings.captureRegion,
          settings.sourceLanguage,
          includePreview
        );
        if (directOcr) {
          previewDataUrl = directOcr.previewDataUrl;
          ocrData = directOcr;
        }
      } catch {
        this.directOcrBlockedUntil = Date.now() + 30_000;
        ocrData = null;
      }
    }

    if (!ocrData) {
      const frame = await this.screenCapture.captureFullFrame(settings.captureRegion);
      previewDataUrl = frame.dataUrl;
      this.stability.markTranslated(
        computeLuminanceGrid(frame.rgbaBuffer, frame.width, frame.height)
      );
      return {
        extracted: await this.extractOcrFromPng(frame.pngBase64, settings),
        previewDataUrl,
        supportsMultiPass: this.localOcr.extractStructured !== undefined
      };
    }

    return {
      extracted: extractCleanGameDialogue(
        ocrData,
        settings.sourceLanguage,
        settings.captureRegion === null
      ),
      previewDataUrl,
      supportsMultiPass: true
    };
  }

  public async extractOcrFromPng(
    pngBase64: string,
    settings: AppSettings
  ): Promise<ExtractedGameDialogue> {
    const raw: StructuredOcrResult | string = this.localOcr.extractStructured
      ? await this.localOcr.extractStructured(pngBase64, settings.sourceLanguage)
      : await this.localOcr.extractText(pngBase64, settings.sourceLanguage);

    return extractCleanGameDialogue(
      raw,
      settings.sourceLanguage,
      settings.captureRegion === null
    );
  }

  /**
   * When Auto-Watch triggers on the motion ceiling over 3D animated backgrounds,
   * probes lightweight bitmaps briefly until subtitle region luminosity settles.
   */
  public async waitForVisionMotionSettle(
    settings: AppSettings,
    isStale: () => boolean
  ): Promise<boolean> {
    if (!this.stability.wasLastTriggerForcedByCeiling()) {
      return true;
    }
    try {
      const probeBmp = await this.screenCapture.captureBitmapOnly(settings.captureRegion);
      let prevGrid = computeLuminanceGrid(
        probeBmp.rgbaBuffer,
        probeBmp.width,
        probeBmp.height
      );
      for (let pass = 0; pass < 3; pass++) {
        await delay(95);
        if (isStale()) return false;
        const nextBmp = await this.screenCapture.captureBitmapOnly(settings.captureRegion);
        if (isStale()) return false;
        const nextGrid = computeLuminanceGrid(
          nextBmp.rgbaBuffer,
          nextBmp.width,
          nextBmp.height
        );
        const settled = haveLuminanceGridsSettled(prevGrid, nextGrid, 1.25);
        prevGrid = nextGrid;
        if (settled) break;
      }
    } catch {
      // Proceed cleanly onto captureFullFrame if lightweight probe fails
    }
    return !isStale();
  }

  /**
   * Waits for ongoing typewriter character growth in OCR mode while resisting
   * single-character punctuation flicker over animated scenes.
   */
  public async finishOcrTypewriterReveal(
    initial: OcrSnapshot,
    settings: AppSettings,
    isFromAutoWatch: boolean,
    isStale: () => boolean
  ): Promise<OcrSnapshot | null | 'stale'> {
    let activeSnap = initial;
    if (!activeSnap.supportsMultiPass) {
      return activeSnap;
    }

    let currSig = buildCompletenessSignature(activeSnap.extracted);
    let currLen = countAlphanumericGrowthChars(currSig);
    const maxChecks = isFromAutoWatch ? 8 : 1;

    for (let check = 0; check < maxChecks; check++) {
      await delay(check === 0 ? 78 : 92);
      if (isStale()) return 'stale';

      const nextSnap = await this.readSingleOcrSnapshot(settings, !isFromAutoWatch);
      if (isStale()) return 'stale';
      if (!hasReadableDialogueText(nextSnap.extracted)) return null;

      const nextSig = buildCompletenessSignature(nextSnap.extracted);
      const nextLen = countAlphanumericGrowthChars(nextSig);
      const choiceGrew =
        nextSnap.extracted.choicesHint.length > activeSnap.extracted.choicesHint.length;
      if (nextLen > currLen + 1 || choiceGrew) {
        activeSnap = nextSnap;
        currSig = nextSig;
        currLen = nextLen;
        continue;
      }

      if (nextLen >= currLen) {
        activeSnap = nextSnap;
      }
      break;
    }

    return activeSnap;
  }
}

export { delay };
