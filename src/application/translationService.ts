import crypto from 'node:crypto';
import type { AiStructuredPayload } from '../shared/schemas';
import { DEFAULT_APP_SETTINGS } from '../shared/schemas';
import type {
  AiProviderId,
  AppSettings,
  DialogueTranslation,
  OpenGptStatusInfo,
  OverlayTranslationState,
  RuntimeSnapshot,
  SampleSceneInput,
  SourceOcrLanguage
} from '../shared/types';
import {
  balanceArabicSubtitleLines,
  cleanMarkdownAndQuotes,
  formatArabicSubtitle,
  normalizeArabicPunctuation
} from '../domain/arabicFormatter';
import {
  isLikelySpeakerNameplate,
  repairOcrPunctuationAndSpacing
} from '../domain/dialogueTextNormalizer';
import { DialogueContextMemory } from '../domain/dialogueMemory';
import {
  computeLuminanceGrid,
  FrameStabilityDetector
} from '../domain/frameStability';
import {
  buildLocalizationSystemPrompt,
  buildTextUserPrompt
} from '../domain/promptBuilder';
import {
  AppError,
  type AiTranslatorPort,
  type ConfigStorePort,
  type LocalOcrPort,
  type OcrLineBox,
  type ScreenCapturePort,
  type StructuredOcrResult
} from './ports';

type SnapshotListener = (snapshot: RuntimeSnapshot) => void;
type NewDialogueListener = (translation: DialogueTranslation, settings: AppSettings) => void;

const ARABIC_SCRIPT_RX = /[\u0600-\u06FF\u0750-\u077F]/g;
const LATIN_LETTER_RX = /[A-Za-zÀ-ÿ]/g;
const REAL_WORD_RX = /[A-Za-zÀ-ÿ]{2,}|[\u3040-\u30ff\u4e00-\u9faf]{1,}|[\u0600-\u06FF]{2,}/;

export interface ExtractedGameDialogue {
  speakerHint: string | null;
  bodyText: string;
  choicesHint: string[];
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isHudTelemetryNoiseLine(line: string, sourceLanguage: SourceOcrLanguage): boolean {
  const trimmed = line.trim();
  if (trimmed.length <= 1) return true;

  // Prevent feedback loops: if source language is Latin (auto/en/fr), ignore predominantly Arabic lines
  if (sourceLanguage === 'auto' || sourceLanguage === 'en-US' || sourceLanguage === 'fr-FR') {
    const arMatches = trimmed.match(ARABIC_SCRIPT_RX)?.length ?? 0;
    const latMatches = trimmed.match(LATIN_LETTER_RX)?.length ?? 0;
    if (arMatches >= 3 && arMatches > latMatches) {
      return true;
    }
  }

  // Ignore URLs, FPS/GPU/Ping overlays, bare stats/counters, or single compass letters
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (/\b\d+\s*fps\b|\bfps\s*[:.]?\s*\d+\b/i.test(trimmed)) return true;
  if (/\b(?:gpu|cpu|ping|ms|ram)\b.*\d+/i.test(trimmed) && trimmed.length < 36) return true;
  if (/^(?:HP|MP|SP|XP|AP|LV|LVL)\s*[:.]?\s*\d[\d\s/%]*$/i.test(trimmed)) return true;
  // Combined HUD telemetry bars (e.g. "FPS 144  HP 100  LV 45") that leave zero conversational words
  if (
    /\d/.test(trimmed) &&
    trimmed
      .replace(
        /\b(?:FPS|HP|MP|SP|XP|AP|LP|BP|LV|LVL|GPU|CPU|PING|MS|RAM|VRAM|AMMO|KM|MPH|KPH)\b/gi,
        ''
      )
      .replace(/[\d\s.,:%/+\-x×|()[\]°]/g, '').length === 0
  ) {
    return true;
  }
  if (/^\d{1,4}\s*[x×/]\s*\d{1,4}$/i.test(trimmed)) return true;
  if (/^[\d\s.,:%/+\-x×|()[\]]+$/.test(trimmed)) return true;
  if (/^(?:N|S|E|W|NE|NW|SE|SW)$/i.test(trimmed)) return true;
  // Ignore stroke-like OCR hallucinations on foliage/textures (e.g. "II", "ll", "vv", "| l")
  if (/^[ilI|!1oO0.,\-_*~`'"\/\\:;()+=\s]+$/.test(trimmed)) return true;

  const letterCount = trimmed.match(LATIN_LETTER_RX)?.length ?? 0;
  if (letterCount < 2 || !REAL_WORD_RX.test(trimmed)) return true;

  return false;
}

export function hasReadableDialogueText(extracted: ExtractedGameDialogue): boolean {
  if (extracted.choicesHint.length > 0) {
    return true;
  }
  const body = extracted.bodyText.trim();
  if (!body) {
    return false;
  }
  if (/^[ilI|!1oO0.,\-_*~`'"\/\\:;()+=\s]+$/.test(body)) {
    return false;
  }
  return REAL_WORD_RX.test(body);
}

function buildCompletenessSignature(extracted: ExtractedGameDialogue): string {
  const parts = [
    extracted.speakerHint?.trim() ?? '',
    extracted.bodyText.trim().replace(/\s+/g, ' '),
    extracted.choicesHint.map((c) => c.trim()).join('|')
  ];
  return parts.join('\n').toLowerCase();
}

function normalizeOcrLineQuirks(line: string): string {
  // WinRT OCR occasionally reads a closing bracket ']' after uppercase button labels ([RB], [LB], [LT], [RT]) as 'I' or '|'
  const fixedBrackets = line
    .trim()
    .replace(/\[([A-Z0-9+]{1,4})[Il|](?=\s|[.,!?:;]|$)/g, '[$1]');
  return repairOcrPunctuationAndSpacing(fixedBrackets);
}

/**
 * Extracts clean speaker, dialogue body, and numbered choices from OCR output,
 * including spatial filtering when the user captured a full game window (e.g. 1280x720)
 * so top-of-screen FPS counters, quest sidebars, and browser tabs are ignored.
 */
export function extractCleanGameDialogue(
  ocrInput: StructuredOcrResult | string,
  sourceLanguage: SourceOcrLanguage = 'auto',
  restrictToLowerBandIfFullScreen = true
): ExtractedGameDialogue {
  let candidateLines: string[];

  if (typeof ocrInput === 'string') {
    candidateLines = ocrInput
      .split(/\r?\n/)
      .map((l) => normalizeOcrLineQuirks(l))
      .filter((l) => !isHudTelemetryNoiseLine(l, sourceLanguage));
  } else {
    const validBoxes: OcrLineBox[] = ocrInput.lines
      .map((b) => ({ ...b, text: normalizeOcrLineQuirks(b.text) }))
      .filter((b) => !isHudTelemetryNoiseLine(b.text, sourceLanguage));

    if (validBoxes.length === 0 && ocrInput.text.trim()) {
      candidateLines = ocrInput.text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => !isHudTelemetryNoiseLine(l, sourceLanguage));
    } else if (
      restrictToLowerBandIfFullScreen &&
      ocrInput.bitmapHeight >= 360 &&
      validBoxes.length > 1
    ) {
      // Full-window fallback capture (when no region is drawn): focus on lower subtitle band
      const dialogueBandCutoffY = ocrInput.bitmapHeight * 0.45;
      const lowerBand = validBoxes.filter((b) => b.y + b.h >= dialogueBandCutoffY);
      const lowerCharCount = lowerBand.reduce((acc, b) => acc + b.text.length, 0);

      candidateLines =
        lowerBand.length > 0 && lowerCharCount >= 4
          ? lowerBand.map((b) => b.text)
          : validBoxes.map((b) => b.text);
    } else {
      candidateLines = validBoxes.map((b) => b.text);
    }
  }

  if (candidateLines.length === 0) {
    return { speakerHint: null, bodyText: '', choicesHint: [] };
  }

  // Separate numbered/bulleted player choice lines if present at the end
  const choicesHint: string[] = [];
  const narrativeLines: string[] = [];
  const choicePattern = /^(?:\[(\d+)\]|(\d+)[.)]|([▸►>•]))\s+(.{2,})$/;

  for (const line of candidateLines) {
    const m = line.match(choicePattern);
    if (m) {
      choicesHint.push(m[4].trim());
    } else {
      narrativeLines.push(line);
    }
  }

  if (narrativeLines.length === 0) {
    return { speakerHint: null, bodyText: '', choicesHint };
  }

  // Case 1: "SPEAKER: Dialogue..." on first narrative line
  const colonMatch = narrativeLines[0].match(/^([A-Za-zÀ-ÿ0-9 .'_’-]{2,28}):\s*(.*)$/);
  if (colonMatch) {
    const speaker = colonMatch[1].trim();
    const restFirstLine = colonMatch[2].trim();
    const remaining = repairOcrPunctuationAndSpacing(
      [restFirstLine, ...narrativeLines.slice(1)].filter(Boolean).join(' ')
    );
    if (remaining.length > 0 || choicesHint.length > 0) {
      return { speakerHint: speaker, bodyText: remaining, choicesHint };
    }
  }

  // Case 2: Short ALL-CAPS or Title-Case character nameplate on line 1 followed by dialogue on line 2+
  if (
    narrativeLines.length >= 2 &&
    isLikelySpeakerNameplate(narrativeLines[0], narrativeLines[1])
  ) {
    return {
      speakerHint: narrativeLines[0].trim(),
      bodyText: repairOcrPunctuationAndSpacing(narrativeLines.slice(1).join(' ')),
      choicesHint
    };
  }

  return {
    speakerHint: null,
    bodyText: repairOcrPunctuationAndSpacing(narrativeLines.join(' ')),
    choicesHint
  };
}

export function splitSpeakerFromOcrText(rawOcr: string): {
  speakerHint: string | null;
  bodyText: string;
} {
  const res = extractCleanGameDialogue(rawOcr, 'auto');
  return { speakerHint: res.speakerHint, bodyText: res.bodyText };
}

function normalizeForDedup(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-zà-ÿ0-9?!\u3040-\u30ff\u4e00-\u9faf]+/gi, '')
    .trim();
}

export class TranslationService {
  private settings: AppSettings = DEFAULT_APP_SETTINGS;
  private overlayState: OverlayTranslationState = { status: 'idle', current: null };
  private history: DialogueTranslation[] = [];
  private lastCaptureDataUrl: string | null = null;
  private isAutoWatching = false;
  private isBusyTranslating = false;
  private lastDedupSignature = '';
  private directOcrBlockedUntil = 0;

  private readonly memory = new DialogueContextMemory(8, 60);
  private readonly stability = new FrameStabilityDetector({
    changeThreshold: 3.2,
    settleThreshold: 1.2,
    maxStabilizingTicks: 4
  });
  private readonly providerMap = new Map<AiProviderId, AiTranslatorPort>();
  private readonly listeners = new Set<SnapshotListener>();
  private readonly dialogueListeners = new Set<NewDialogueListener>();
  private readonly dialogueClearedListeners = new Set<() => void>();

  constructor(
    private readonly configStore: ConfigStorePort,
    private readonly screenCapture: ScreenCapturePort,
    private readonly localOcr: LocalOcrPort,
    providers: AiTranslatorPort[],
    private readonly openGptStatusResolver?: (settings: AppSettings) => OpenGptStatusInfo
  ) {
    for (const p of providers) {
      this.providerMap.set(p.id, p);
    }
  }

  public async initialize(): Promise<void> {
    this.settings = await this.configStore.load();
  }

  public subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public onDialoguePublished(listener: NewDialogueListener): () => void {
    this.dialogueListeners.add(listener);
    return () => {
      this.dialogueListeners.delete(listener);
    };
  }

  public onDialogueCleared(listener: () => void): () => void {
    this.dialogueClearedListeners.add(listener);
    return () => {
      this.dialogueClearedListeners.delete(listener);
    };
  }

  private clearActiveDialogue(): void {
    this.lastDedupSignature = '';
    this.overlayState = { status: 'idle', current: null };
    this.notify();
    for (const cb of this.dialogueClearedListeners) {
      cb();
    }
  }

  private notify(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  public getSnapshot(): RuntimeSnapshot {
    return {
      settings: structuredClone(this.settings),
      isAutoWatching: this.isAutoWatching,
      overlayState: structuredClone(this.overlayState),
      history: structuredClone(this.history),
      lastCaptureDataUrl: this.lastCaptureDataUrl,
      openGptStatus: this.openGptStatusResolver
        ? this.openGptStatusResolver(this.settings)
        : undefined
    };
  }

  public getSettings(): AppSettings {
    return this.settings;
  }

  public async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const styleChanged =
      patch.arabicStyle !== undefined && patch.arabicStyle !== this.settings.arabicStyle;
    const providerChanged =
      patch.activeProvider !== undefined &&
      patch.activeProvider !== this.settings.activeProvider;

    this.settings = {
      ...this.settings,
      ...patch,
      credentials: {
        ...this.settings.credentials,
        ...(patch.credentials ?? {})
      },
      appearance: {
        ...this.settings.appearance,
        ...(patch.appearance ?? {})
      },
      voice: {
        ...this.settings.voice,
        ...(patch.voice ?? {})
      },
      hotkeys: {
        ...this.settings.hotkeys,
        ...(patch.hotkeys ?? {})
      },
      glossary: patch.glossary ?? this.settings.glossary
    };

    if (styleChanged || providerChanged || patch.captureRegion !== undefined) {
      this.lastDedupSignature = '';
      this.stability.reset();
    }

    // Re-format active subtitle immediately if typography/line-balancing changed
    if (patch.appearance && this.overlayState.current) {
      const curr = this.overlayState.current;
      const maxChars = this.settings.appearance.balanceLines
        ? this.settings.appearance.maxCharsPerLine
        : 500;
      const updatedCurrent: DialogueTranslation = {
        ...curr,
        arabicFormatted: formatArabicSubtitle(curr.arabicRaw),
        arabicLines: balanceArabicSubtitleLines(curr.arabicRaw, maxChars)
      };
      this.overlayState = { status: 'ready', current: updatedCurrent };
    }

    await this.configStore.save(this.settings);
    this.notify();
    return this.settings;
  }

  public setAutoWatchingState(active: boolean): void {
    this.isAutoWatching = active;
    if (!active) {
      this.stability.reset();
      if (this.overlayState.status === 'stabilizing') {
        this.overlayState = this.overlayState.current
          ? { status: 'ready', current: this.overlayState.current }
          : { status: 'idle', current: null };
      }
    }
    this.notify();
  }

  public clearContextMemory(): void {
    this.memory.clear();
    this.history = [];
    this.lastCaptureDataUrl = null;
    this.lastDedupSignature = '';
    this.stability.reset();
    this.overlayState = { status: 'idle', current: null };
    this.notify();
  }

  private resolveProvider(): AiTranslatorPort {
    const preferred = this.providerMap.get(this.settings.activeProvider);
    if (preferred && preferred.isConfigured(this.settings)) {
      return preferred;
    }

    if (this.settings.autoFallbackToFree) {
      const openGpt = this.providerMap.get('open_gpt');
      if (openGpt && openGpt.isConfigured(this.settings)) {
        return openGpt;
      }
      const quickFree = this.providerMap.get('quick_free');
      if (quickFree) {
        return quickFree;
      }
    }

    throw new AppError(
      `Missing API credentials for provider: ${this.settings.activeProvider}`,
      'MISSING_API_KEY',
      'يرجى إدخال مفتاح API للمزوّد المختار أو التبديل إلى محرّك GPT الذكي المفتوح'
    );
  }

  /**
   * Called periodically by the Auto-Watch loop in the Main process.
   * Uses lightweight 480p bitmap luminance diffing + OCR text deduplication to keep CPU/RAM near zero.
   * Returns `true` when visual activity was detected, or `false` when completely static.
   */
  public async pollAutoWatchTick(): Promise<boolean> {
    if (!this.isAutoWatching || this.isBusyTranslating) {
      return false;
    }

    try {
      const bmp = await this.screenCapture.captureBitmapOnly(this.settings.captureRegion);
      const grid = computeLuminanceGrid(bmp.rgbaBuffer, bmp.width, bmp.height);
      const verdict = this.stability.evaluate(grid);

      if (verdict === 'idle') {
        return false;
      }

      if (verdict === 'stabilizing') {
        if (this.overlayState.status !== 'stabilizing') {
          this.overlayState = {
            status: 'stabilizing',
            current: this.overlayState.current
          };
          this.notify();
        }
        return true;
      }

      this.stability.markTranslated(grid);
      await this.translateCurrentScreen(true);
      return true;
    } catch {
      // Transient capture errors during Alt-Tab window switching are ignored safely
      return false;
    }
  }

  private async readSingleOcrSnapshot(includePreview: boolean): Promise<{
    extracted: ExtractedGameDialogue;
    previewDataUrl?: string;
    supportsMultiPass: boolean;
  }> {
    let ocrData: StructuredOcrResult | string | null = null;
    let previewDataUrl: string | undefined;

    if (this.localOcr.extractFromScreenRegion && Date.now() >= this.directOcrBlockedUntil) {
      try {
        const directOcr = await this.localOcr.extractFromScreenRegion(
          this.settings.captureRegion,
          this.settings.sourceLanguage,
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
      const frame = await this.screenCapture.captureFullFrame(this.settings.captureRegion);
      previewDataUrl = frame.dataUrl;
      const grid = computeLuminanceGrid(frame.rgbaBuffer, frame.width, frame.height);
      this.stability.markTranslated(grid);

      if (this.localOcr.extractStructured) {
        ocrData = await this.localOcr.extractStructured(
          frame.pngBase64,
          this.settings.sourceLanguage
        );
      } else {
        const plain = await this.localOcr.extractText(
          frame.pngBase64,
          this.settings.sourceLanguage
        );
        return {
          extracted: extractCleanGameDialogue(
            plain,
            this.settings.sourceLanguage,
            this.settings.captureRegion === null
          ),
          previewDataUrl,
          supportsMultiPass: false
        };
      }
    }

    return {
      extracted: extractCleanGameDialogue(
        ocrData,
        this.settings.sourceLanguage,
        this.settings.captureRegion === null
      ),
      previewDataUrl,
      supportsMultiPass: true
    };
  }

  public async translateCurrentScreen(isFromAutoWatch = false): Promise<DialogueTranslation | null> {
    if (this.isBusyTranslating) {
      return this.overlayState.current;
    }

    this.isBusyTranslating = true;
    const startedAt = Date.now();
    const previousCurrent = this.overlayState.current;

    try {
      const provider = this.resolveProvider();
      const usesVision = provider.supportsVision(this.settings);
      const systemPrompt = buildLocalizationSystemPrompt({
        style: this.settings.arabicStyle,
        genre: this.settings.gameGenre,
        glossary: this.settings.glossary,
        recentContext: this.memory.getRecentContext()
      });

      let payload: AiStructuredPayload;

      if (usesVision) {
        this.overlayState = {
          status: 'translating',
          current: previousCurrent
        };
        this.notify();

        const frame = await this.screenCapture.captureFullFrame(this.settings.captureRegion);
        this.lastCaptureDataUrl = frame.dataUrl;
        const grid = computeLuminanceGrid(frame.rgbaBuffer, frame.width, frame.height);
        this.stability.markTranslated(grid);

        payload = await provider.translateFromVision(
          frame.pngBase64,
          systemPrompt,
          this.settings
        );
      } else {
        let activeSnap = await this.readSingleOcrSnapshot(!isFromAutoWatch);

        // If no readable text on first pass, wait briefly once on Auto-Watch in case of a 1-frame subtitle swap
        if (!hasReadableDialogueText(activeSnap.extracted)) {
          if (isFromAutoWatch && previousCurrent && activeSnap.supportsMultiPass) {
            await delay(85);
            activeSnap = await this.readSingleOcrSnapshot(false);
          }
          if (!hasReadableDialogueText(activeSnap.extracted)) {
            if (activeSnap.previewDataUrl) {
              this.lastCaptureDataUrl = activeSnap.previewDataUrl;
            }
            this.clearActiveDialogue();
            return null;
          }
        }

        // Complete-Text Confirmation Loop: wait until typewriter / fade-in reveals the ENTIRE text
        // before translating and triggering voice narration!
        let currCompSig = buildCompletenessSignature(activeSnap.extracted);
        if (activeSnap.supportsMultiPass) {
          const initialDedupSig = `${this.settings.arabicStyle}:${normalizeForDedup(
            `${activeSnap.extracted.speakerHint ?? ''}|${activeSnap.extracted.bodyText}|${activeSnap.extracted.choicesHint.join('|')}`
          )}`;
          const alreadySettledSameLine =
            isFromAutoWatch &&
            previousCurrent !== null &&
            initialDedupSig.length > 4 &&
            initialDedupSig === this.lastDedupSignature;

          if (!alreadySettledSameLine) {
            const maxChecks = isFromAutoWatch ? 5 : 1;
            const settleDelayMs = isFromAutoWatch ? 150 : 95;
            for (let check = 0; check < maxChecks; check++) {
              await delay(settleDelayMs);
              const nextSnap = await this.readSingleOcrSnapshot(!isFromAutoWatch);
              if (!hasReadableDialogueText(nextSnap.extracted)) {
                this.clearActiveDialogue();
                return null;
              }
              const nextCompSig = buildCompletenessSignature(nextSnap.extracted);
              activeSnap = nextSnap;
              if (nextCompSig === currCompSig) {
                break;
              }
              currCompSig = nextCompSig;
            }
          }
        }

        if (activeSnap.previewDataUrl) {
          this.lastCaptureDataUrl = activeSnap.previewDataUrl;
        }

        // Stamp stability detector with the settled final frame so partial typewriter frames never re-trigger
        if (this.localOcr.extractFromScreenRegion && activeSnap.supportsMultiPass) {
          try {
            const bmp = await this.screenCapture.captureBitmapOnly(this.settings.captureRegion);
            this.stability.markTranslated(
              computeLuminanceGrid(bmp.rgbaBuffer, bmp.width, bmp.height)
            );
          } catch {
            // Non-fatal if background stability probe skipped
          }
        }

        const { speakerHint, bodyText, choicesHint } = activeSnap.extracted;
        const dedupSig = `${this.settings.arabicStyle}:${normalizeForDedup(
          `${speakerHint ?? ''}|${bodyText}|${choicesHint.join('|')}`
        )}`;

        // During Auto-Watch over moving 3D scenes, if the complete subtitle text hasn't changed, keep steady!
        if (
          isFromAutoWatch &&
          previousCurrent &&
          dedupSig.length > 4 &&
          dedupSig === this.lastDedupSignature
        ) {
          this.overlayState = { status: 'ready', current: previousCurrent };
          this.notify();
          return previousCurrent;
        }

        const lookupKey =
          choicesHint.length > 0 ? `${bodyText}\n${choicesHint.join('\n')}` : bodyText;
        const cached = this.memory.lookupBySource(lookupKey, this.settings.arabicStyle);
        if (cached) {
          this.lastDedupSignature = dedupSig;
          const cachedClean: DialogueTranslation = {
            ...cached,
            previewDataUrl: undefined
          };
          this.overlayState = { status: 'ready', current: cachedClean };
          this.notify();
          for (const dl of this.dialogueListeners) {
            dl(cachedClean, this.settings);
          }
          return cachedClean;
        }

        this.overlayState = {
          status: 'translating',
          current: previousCurrent
        };
        this.notify();

        const userPrompt = buildTextUserPrompt(bodyText, speakerHint, choicesHint);
        payload = await provider.translateFromText(
          userPrompt,
          systemPrompt,
          this.settings
        );
        if (!payload.original) {
          payload.original = lookupKey;
        }
        if (!payload.speakerOriginal && speakerHint) {
          payload.speakerOriginal = speakerHint;
        }
        this.lastDedupSignature = dedupSig;
      }

      if (!payload.hasDialogue || (!payload.arabic.trim() && payload.choices.length === 0)) {
        this.clearActiveDialogue();
        return null;
      }

      if (provider.supportsVision(this.settings) && payload.original) {
        const visionSig = `${this.settings.arabicStyle}:${normalizeForDedup(payload.original)}`;
        if (
          isFromAutoWatch &&
          previousCurrent &&
          visionSig.length > 4 &&
          visionSig === this.lastDedupSignature
        ) {
          this.overlayState = { status: 'ready', current: previousCurrent };
          this.notify();
          return previousCurrent;
        }
        this.lastDedupSignature = visionSig;
      }

      const finalized = this.buildFinalTranslation(
        payload,
        provider.id,
        Date.now() - startedAt
      );

      this.recordAndPublish(finalized);
      return finalized;
    } catch (err: unknown) {
      const appErr =
        err instanceof AppError
          ? err
          : new AppError(
              err instanceof Error ? err.message : 'Unknown translation error',
              'PROVIDER_FAILURE',
              'تعذر الاتصال بمحرّك الترجمة — تحقق من مفتاح API أو الاتصال بالإنترنت'
            );

      this.overlayState = {
        status: 'error',
        current: previousCurrent,
        code: appErr.code,
        messageAr: appErr.messageAr,
        messageDetail: appErr.message
      };
      this.notify();
      throw appErr;
    } finally {
      this.isBusyTranslating = false;
    }
  }

  /**
   * Translates an interactive built-in sample game scene so users can test
   * their AI provider, Arabic style, and overlay HUD appearance immediately!
   */
  public async runSampleScene(sample: SampleSceneInput): Promise<DialogueTranslation> {
    const startedAt = Date.now();
    this.overlayState = {
      status: 'translating',
      current: this.overlayState.current
    };
    this.notify();

    try {
      const provider = this.resolveProvider();
      const systemPrompt = buildLocalizationSystemPrompt({
        style: this.settings.arabicStyle,
        genre: sample.genre,
        glossary: this.settings.glossary,
        recentContext: this.memory.getRecentContext()
      });

      const userPrompt = buildTextUserPrompt(
        sample.originalText,
        sample.speakerOriginal,
        sample.choicesOriginal
      );

      const payload = await provider.translateFromText(
        userPrompt,
        systemPrompt,
        this.settings
      );

      if (!payload.original) {
        payload.original = sample.originalText;
      }
      if (!payload.speakerOriginal && sample.speakerOriginal) {
        payload.speakerOriginal = sample.speakerOriginal;
      }

      const finalized = this.buildFinalTranslation(
        payload,
        provider.id,
        Date.now() - startedAt
      );

      this.recordAndPublish(finalized);
      return finalized;
    } catch (err: unknown) {
      const appErr =
        err instanceof AppError
          ? err
          : new AppError(
              err instanceof Error ? err.message : 'Sample translation failed',
              'SAMPLE_ERROR',
              'تعذر تشغيل المشهد التجريبي — تحقق من إعدادات المزوّد'
            );
      this.overlayState = {
        status: 'error',
        current: this.overlayState.current,
        code: appErr.code,
        messageAr: appErr.messageAr,
        messageDetail: appErr.message
      };
      this.notify();
      throw appErr;
    }
  }

  public async testActiveProvider(): Promise<{ latencyMs: number; sampleArabic: string }> {
    const startedAt = Date.now();
    const provider = this.providerMap.get(this.settings.activeProvider);
    if (!provider) {
      throw new AppError('Unknown provider', 'UNKNOWN_PROVIDER', 'مزوّد غير معروف');
    }
    if (!provider.isConfigured(this.settings)) {
      throw new AppError(
        'API key is empty',
        'MISSING_API_KEY',
        'أدخل مفتاح API أولاً قبل اختبار الاتصال'
      );
    }

    const systemPrompt = buildLocalizationSystemPrompt({
      style: this.settings.arabicStyle,
      genre: 'rpg_fantasy',
      glossary: [],
      recentContext: []
    });
    const userPrompt = buildTextUserPrompt(
      'Stay sharp! Something ancient is waking beneath these ruins.',
      'VESEMIR'
    );

    const payload = await provider.translateFromText(userPrompt, systemPrompt, this.settings);
    return {
      latencyMs: Date.now() - startedAt,
      sampleArabic: normalizeArabicPunctuation(cleanMarkdownAndQuotes(payload.arabic))
    };
  }

  private buildFinalTranslation(
    payload: AiStructuredPayload,
    providerId: AiProviderId,
    latencyMs: number,
    previewDataUrl?: string
  ): DialogueTranslation {
    const cleanArabic = normalizeArabicPunctuation(cleanMarkdownAndQuotes(payload.arabic));
    const cleanSpoken = payload.arabicSpoken?.trim()
      ? normalizeArabicPunctuation(cleanMarkdownAndQuotes(payload.arabicSpoken))
      : undefined;
    const maxChars = this.settings.appearance.balanceLines
      ? this.settings.appearance.maxCharsPerLine
      : 500;

    const cleanSpeaker = payload.speaker
      ? normalizeArabicPunctuation(cleanMarkdownAndQuotes(payload.speaker))
      : null;

    const formattedChoices = (payload.choices ?? []).map((c, idx) => ({
      index: c.index ?? idx + 1,
      arabic: formatArabicSubtitle(c.arabic),
      original: c.original
    }));

    return {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      hasDialogue: true,
      kind: formattedChoices.length > 0 ? 'choices' : payload.kind,
      speaker: cleanSpeaker && cleanSpeaker !== 'null' ? cleanSpeaker : null,
      speakerOriginal:
        payload.speakerOriginal && payload.speakerOriginal !== 'null'
          ? payload.speakerOriginal
          : null,
      arabicRaw: cleanArabic,
      arabicSpoken: cleanSpoken || undefined,
      arabicFormatted: formatArabicSubtitle(cleanArabic),
      arabicLines: balanceArabicSubtitleLines(cleanArabic, maxChars),
      choices: formattedChoices,
      originalText: payload.original.trim(),
      providerUsed: providerId,
      latencyMs,
      fromCache: false,
      previewDataUrl
    };
  }

  private recordAndPublish(finalized: DialogueTranslation): void {
    this.memory.record(finalized, this.settings.arabicStyle);
    this.history = [finalized, ...this.history].slice(0, 20);
    this.overlayState = { status: 'ready', current: finalized };
    this.notify();
    for (const dl of this.dialogueListeners) {
      dl(finalized, this.settings);
    }
  }
}
