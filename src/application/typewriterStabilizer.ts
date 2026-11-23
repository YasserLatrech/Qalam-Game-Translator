import {
  buildCompletenessSignature,
  canonicalizeDialogueForDedup,
  computeBigramDiceSimilarity,
  countAlphanumericGrowthChars,
  type ExtractedGameDialogue,
  extractCleanGameDialogue,
  hasReadableDialogueText,
  isDialoguePrefixExtension
} from '../domain/dialogueExtractor';
import {
  computeLuminanceGrid,
  FrameStabilityDetector,
  haveLuminanceGridsSettled
} from '../domain/frameStability';
import type { AppSettings, StructuredOcrResult } from '../shared/types';
import { AppError, type LocalOcrPort, type ScreenCapturePort } from './ports';

export interface OcrSnapshot {
  extracted: ExtractedGameDialogue;
  previewDataUrl?: string;
  supportsMultiPass: boolean;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hasTerminalSentenceEnding(extracted: ExtractedGameDialogue): boolean {
  const txt = (extracted.choicesHint[extracted.choicesHint.length - 1] ?? extracted.bodyText).trim();
  return /[.!?…"\])؛؟]$/.test(txt);
}

function isDistinctNewDialogueLine(
  prev: ExtractedGameDialogue,
  next: ExtractedGameDialogue
): boolean {
  const a = canonicalizeDialogueForDedup(prev.bodyText);
  const b = canonicalizeDialogueForDedup(next.bodyText);
  if (!a || !b) return false;
  if (isDialoguePrefixExtension(a, b) || isDialoguePrefixExtension(b, a)) {
    return false;
  }
  return computeBigramDiceSimilarity(a, b) < 0.42;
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
    let gdiReportedBlank = false;
    const gdiAllowed = this.screenCapture.canUseDirectGdiCapture
      ? this.screenCapture.canUseDirectGdiCapture(settings.captureRegion)
      : true;

    if (
      gdiAllowed &&
      this.localOcr.extractFromScreenRegion &&
      Date.now() >= this.directOcrBlockedUntil
    ) {
      try {
        const directOcr = await this.localOcr.extractFromScreenRegion(
          settings.captureRegion,
          settings.sourceLanguage,
          includePreview
        );
        if (directOcr) {
          if (directOcr.blank) {
            gdiReportedBlank = true;
          } else {
            previewDataUrl = directOcr.previewDataUrl;
            ocrData = directOcr;
          }
        }
      } catch {
        this.directOcrBlockedUntil = Date.now() + 30_000;
        ocrData = null;
      }
    }

    if (!ocrData) {
      try {
        const frame = await this.screenCapture.captureFullFrame(
          settings.captureRegion,
          gdiReportedBlank
            ? { includePng: true, includeVisionJpeg: false, gdiReportedBlank: true }
            : { includePng: true, includeVisionJpeg: false }
        );
        previewDataUrl = frame.dataUrl;
        return {
          extracted: await this.extractOcrFromPng(frame.pngBase64, settings),
          previewDataUrl,
          supportsMultiPass: this.localOcr.extractStructured !== undefined
        };
      } catch (err) {
        if (gdiReportedBlank && err instanceof AppError && err.code === 'EMPTY_CAPTURE') {
          return {
            extracted: { speakerHint: null, bodyText: '', choicesHint: [] },
            previewDataUrl,
            supportsMultiPass: true
          };
        }
        throw err;
      }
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
    isStale: () => boolean,
    forcedByCeiling = false
  ): Promise<boolean> {
    if (!forcedByCeiling && !this.stability.wasLastTriggerForcedByCeiling()) {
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
   * single-character flicker and 1-frame empty flashes over animated scenes,
   * and switches cleanly if the player clicks past to a distinct new line.
   */
  public async finishOcrTypewriterReveal(
    initial: OcrSnapshot,
    settings: AppSettings,
    isFromAutoWatch: boolean,
    isStale: () => boolean
  ): Promise<OcrSnapshot | null | 'stale'> {
    let bestSnap = initial;
    if (!bestSnap.supportsMultiPass) {
      return bestSnap;
    }

    let bestLen = countAlphanumericGrowthChars(buildCompletenessSignature(bestSnap.extracted));
    const maxChecks = isFromAutoWatch ? 12 : 1;
    let consecutiveUnchanged = 0;
    let consecutiveEmpty = 0;
    let distinctCandidate: OcrSnapshot | null = null;

    for (let check = 0; check < maxChecks; check++) {
      await delay(check === 0 ? 85 : 95);
      if (isStale()) return 'stale';

      const nextSnap = await this.readSingleOcrSnapshot(settings, !isFromAutoWatch);
      if (isStale()) return 'stale';

      if (!hasReadableDialogueText(nextSnap.extracted)) {
        consecutiveEmpty += 1;
        distinctCandidate = null;
        if (consecutiveEmpty >= 2) {
          return null;
        }
        continue;
      }
      consecutiveEmpty = 0;

      const nextSig = buildCompletenessSignature(nextSnap.extracted);
      const nextLen = countAlphanumericGrowthChars(nextSig);
      const choiceGrew =
        nextSnap.extracted.choicesHint.length > bestSnap.extracted.choicesHint.length;

      // Player clicked rapidly to skip the previous line -> adopt the new line after 2nd consistent sample
      if (isFromAutoWatch && isDistinctNewDialogueLine(bestSnap.extracted, nextSnap.extracted)) {
        if (
          distinctCandidate &&
          !isDistinctNewDialogueLine(distinctCandidate.extracted, nextSnap.extracted)
        ) {
          bestSnap = nextSnap;
          bestLen = nextLen;
          consecutiveUnchanged = 0;
          distinctCandidate = null;
          continue;
        }
        distinctCandidate = nextSnap;
        continue;
      }
      distinctCandidate = null;

      if (nextLen > bestLen + 1 || choiceGrew) {
        bestSnap = nextSnap;
        bestLen = nextLen;
        consecutiveUnchanged = 0;
        continue;
      }

      if (nextLen === bestLen && nextSnap.extracted.bodyText.length >= bestSnap.extracted.bodyText.length) {
        bestSnap = nextSnap;
      }

      consecutiveUnchanged += 1;
      const settlesNeeded =
        !isFromAutoWatch || hasTerminalSentenceEnding(bestSnap.extracted) ? 1 : 2;
      if (consecutiveUnchanged >= settlesNeeded) {
        break;
      }
    }

    return bestSnap;
  }
}

export { delay };
