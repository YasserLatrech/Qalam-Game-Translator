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
  SampleSceneInput
} from '../shared/types';
import {
  balanceArabicSubtitleLines,
  cleanMarkdownAndQuotes,
  formatArabicSubtitle,
  normalizeArabicPunctuation,
  stripRedundantSpeakerPrefix
} from '../domain/arabicFormatter';
import {
  areArabicOutputsEquivalent,
  areDialoguesNearDuplicate,
  buildCompletenessSignature,
  computeBigramDiceSimilarity,
  countAlphanumericGrowthChars,
  type ExtractedGameDialogue,
  extractCleanGameDialogue,
  hasReadableDialogueText,
  isDialoguePrefixExtension,
  isInvalidOrHallucinatedVisionOutput,
  splitSpeakerFromOcrText
} from '../domain/dialogueExtractor';
import { DialogueContextMemory } from '../domain/dialogueMemory';
import { polishArabicGameTranslation } from '../domain/dialogueTextNormalizer';
import {
  computeLuminanceGrid,
  FrameStabilityDetector,
  haveLuminanceGridsSettled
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
  type ScreenCapturePort,
  type StructuredOcrResult
} from './ports';

export {
  type ExtractedGameDialogue,
  extractCleanGameDialogue,
  hasReadableDialogueText,
  splitSpeakerFromOcrText
};

type SnapshotListener = (snapshot: RuntimeSnapshot) => void;
type NewDialogueListener = (translation: DialogueTranslation, settings: AppSettings) => void;

const REAPPEAR_SUPPRESS_MS = 60_000;

interface DedupSourceSnapshot {
  style: AppSettings['arabicStyle'];
  speakerHint: string | null;
  bodyKey: string;
  compositeKey: string;
}

interface PublishedEntryRecord extends DedupSourceSnapshot {
  translation: DialogueTranslation;
  publishedAt: number;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildLookupKeyFromExtracted(extracted: ExtractedGameDialogue): string {
  return extracted.choicesHint.length > 0
    ? `${extracted.bodyText}\n${extracted.choicesHint.join('\n')}`
    : extracted.bodyText;
}

function toDedupSourceSnapshot(
  extracted: ExtractedGameDialogue,
  style: AppSettings['arabicStyle']
): DedupSourceSnapshot {
  const bodyKey = buildLookupKeyFromExtracted(extracted).trim();
  const speaker = extracted.speakerHint?.trim() || null;
  return {
    style,
    speakerHint: speaker,
    bodyKey,
    compositeKey: speaker ? `${speaker}: ${bodyKey}` : bodyKey
  };
}

function isExtractedSameDialogue(
  extracted: ExtractedGameDialogue,
  style: AppSettings['arabicStyle'],
  candidate: DedupSourceSnapshot
): boolean {
  if (candidate.style !== style) {
    return false;
  }
  const current = toDedupSourceSnapshot(extracted, style);
  const bodyMatches =
    areDialoguesNearDuplicate(current.bodyKey, candidate.bodyKey) ||
    areDialoguesNearDuplicate(current.compositeKey, candidate.compositeKey);
  if (!bodyMatches) {
    return false;
  }
  const speakerA = extracted.speakerHint?.trim().toLowerCase() ?? '';
  const speakerB = candidate.speakerHint?.trim().toLowerCase() ?? '';
  if (speakerA && speakerB && speakerA !== speakerB) {
    const relatedSpeaker =
      speakerA.includes(speakerB) ||
      speakerB.includes(speakerA) ||
      computeBigramDiceSimilarity(speakerA, speakerB) >= 0.72;
    if (!relatedSpeaker && current.bodyKey.length < 22) {
      return false;
    }
  }
  return true;
}

export class TranslationService {
  private settings: AppSettings = DEFAULT_APP_SETTINGS;
  private overlayState: OverlayTranslationState = { status: 'idle', current: null };
  private history: DialogueTranslation[] = [];
  private lastCaptureDataUrl: string | null = null;
  private isAutoWatching = false;
  private isBusyTranslating = false;
  private lastActiveSource: DedupSourceSnapshot | null = null;
  private lastPublishedEntry: PublishedEntryRecord | null = null;
  private directOcrBlockedUntil = 0;
  private runGeneration = 0;
  private visionCooldownUntil = 0;

  private readonly memory = new DialogueContextMemory(8, 120);
  private readonly stability = new FrameStabilityDetector({
    changeThreshold: 3.8,
    settleThreshold: 1.25,
    maxStabilizingTicks: 6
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

  private normalizeFushaStyle(
    style: AppSettings['arabicStyle']
  ): AppSettings['arabicStyle'] {
    return style === 'moroccan_darija' ? 'cinematic_fusha' : style;
  }

  public async initialize(): Promise<void> {
    const loaded = await this.configStore.load();
    this.settings = {
      ...loaded,
      arabicStyle: this.normalizeFushaStyle(loaded.arabicStyle)
    };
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
    // Clear the currently visible HUD box without erasing `lastPublishedEntry`,
    // so a transient 1-frame empty cutscene blink never causes repeated AI/voice on return.
    this.lastActiveSource = null;
    this.overlayState = { status: 'idle', current: null };
    this.notify();
    for (const cb of this.dialogueClearedListeners) {
      cb();
    }
  }

  private resetRepeatTracking(): void {
    this.lastActiveSource = null;
    this.lastPublishedEntry = null;
    this.stability.reset();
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

  /** Lightweight zero-clone watcher state used on every Auto-Watch timer tick. */
  public getWatchLoopState(): {
    isAutoWatching: boolean;
    watchIntervalMs: number;
    overlayStatus: OverlayTranslationState['status'];
  } {
    return {
      isAutoWatching: this.isAutoWatching,
      watchIntervalMs: this.settings.watchIntervalMs,
      overlayStatus: this.overlayState.status
    };
  }

  public async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const resolvedPatch: Partial<AppSettings> = {
      ...patch,
      ...(patch.arabicStyle !== undefined
        ? { arabicStyle: this.normalizeFushaStyle(patch.arabicStyle) }
        : {})
    };
    const styleChanged =
      resolvedPatch.arabicStyle !== undefined &&
      resolvedPatch.arabicStyle !== this.settings.arabicStyle;
    const providerChanged =
      resolvedPatch.activeProvider !== undefined &&
      resolvedPatch.activeProvider !== this.settings.activeProvider;
    const credentialsChanged = resolvedPatch.credentials !== undefined;

    this.settings = {
      ...this.settings,
      ...resolvedPatch,
      arabicStyle: this.normalizeFushaStyle(
        resolvedPatch.arabicStyle ?? this.settings.arabicStyle
      ),
      credentials: {
        ...this.settings.credentials,
        ...(resolvedPatch.credentials ?? {})
      },
      appearance: {
        ...this.settings.appearance,
        ...(resolvedPatch.appearance ?? {})
      },
      voice: {
        ...this.settings.voice,
        ...(resolvedPatch.voice ?? {})
      },
      hotkeys: {
        ...this.settings.hotkeys,
        ...(resolvedPatch.hotkeys ?? {})
      },
      glossary: resolvedPatch.glossary ?? this.settings.glossary
    };

    if (providerChanged || credentialsChanged) {
      this.visionCooldownUntil = 0;
      for (const p of this.providerMap.values()) {
        p.resetCooldowns?.();
      }
    }

    if (styleChanged || providerChanged || resolvedPatch.captureRegion !== undefined) {
      this.resetRepeatTracking();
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
      this.runGeneration += 1;
      this.stability.reset();
      if (
        this.overlayState.status === 'stabilizing' ||
        this.overlayState.status === 'translating'
      ) {
        this.overlayState = this.overlayState.current
          ? { status: 'ready', current: this.overlayState.current }
          : { status: 'idle', current: null };
      }
    }
    this.notify();
  }

  public clearContextMemory(): void {
    this.runGeneration += 1;
    this.memory.clear();
    this.history = [];
    this.lastCaptureDataUrl = null;
    this.resetRepeatTracking();
    this.overlayState = { status: 'idle', current: null };
    this.notify();
  }

  private isStaleRun(reqGen: number): boolean {
    return reqGen !== this.runGeneration;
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

      return {
        extracted: await this.extractOcrFromPng(frame.pngBase64),
        previewDataUrl,
        supportsMultiPass: this.localOcr.extractStructured !== undefined
      };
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

  private async extractOcrFromPng(pngBase64: string): Promise<ExtractedGameDialogue> {
    const raw: StructuredOcrResult | string = this.localOcr.extractStructured
      ? await this.localOcr.extractStructured(pngBase64, this.settings.sourceLanguage)
      : await this.localOcr.extractText(pngBase64, this.settings.sourceLanguage);

    return extractCleanGameDialogue(
      raw,
      this.settings.sourceLanguage,
      this.settings.captureRegion === null
    );
  }

  private findUninterruptedRepeat(
    extracted: ExtractedGameDialogue,
    isFromAutoWatch: boolean,
    previousCurrent: DialogueTranslation | null
  ): DialogueTranslation | null {
    const style = this.settings.arabicStyle;
    if (
      previousCurrent &&
      this.lastActiveSource &&
      isExtractedSameDialogue(extracted, style, this.lastActiveSource)
    ) {
      return previousCurrent;
    }

    if (
      this.lastPublishedEntry &&
      (isFromAutoWatch ||
        Date.now() - this.lastPublishedEntry.publishedAt <= REAPPEAR_SUPPRESS_MS) &&
      isExtractedSameDialogue(extracted, style, this.lastPublishedEntry)
    ) {
      return this.lastPublishedEntry.translation;
    }

    return null;
  }

  public async translateCurrentScreen(isFromAutoWatch = false): Promise<DialogueTranslation | null> {
    if (this.isBusyTranslating) {
      return this.overlayState.current;
    }

    this.isBusyTranslating = true;
    const reqGen = this.runGeneration;
    const startedAt = Date.now();
    const previousCurrent = this.overlayState.current;

    try {
      const provider = this.resolveProvider();
      const usesVision =
        provider.supportsVision(this.settings) && Date.now() >= this.visionCooldownUntil;
      const systemPrompt = buildLocalizationSystemPrompt({
        style: this.settings.arabicStyle,
        genre: this.settings.gameGenre,
        glossary: this.settings.glossary,
        recentContext: this.memory.getRecentContext(),
        compactOutput: !usesVision,
        visionMode: usesVision
      });

      let payload: AiStructuredPayload;
      let activeSourceSnap: DedupSourceSnapshot | null = null;
      let previewDataUrlForResult: string | undefined;

      if (usesVision) {
        this.overlayState = {
          status: 'translating',
          current: previousCurrent
        };
        this.notify();

        if (isFromAutoWatch && this.stability.wasLastTriggerForcedByCeiling()) {
          try {
            const probeBmp = await this.screenCapture.captureBitmapOnly(
              this.settings.captureRegion
            );
            let prevProbeGrid = computeLuminanceGrid(
              probeBmp.rgbaBuffer,
              probeBmp.width,
              probeBmp.height
            );
            for (let vPass = 0; vPass < 3; vPass++) {
              await delay(95);
              if (this.isStaleRun(reqGen)) {
                return null;
              }
              const nextBmp = await this.screenCapture.captureBitmapOnly(
                this.settings.captureRegion
              );
              if (this.isStaleRun(reqGen)) {
                return null;
              }
              const nextProbeGrid = computeLuminanceGrid(
                nextBmp.rgbaBuffer,
                nextBmp.width,
                nextBmp.height
              );
              const settled = haveLuminanceGridsSettled(prevProbeGrid, nextProbeGrid, 1.25);
              prevProbeGrid = nextProbeGrid;
              if (settled) {
                break;
              }
            }
          } catch {
            // Continue cleanly to captureFullFrame if lightweight probe fails
          }
        }

        const frame = await this.screenCapture.captureFullFrame(this.settings.captureRegion, {
          includePng: false
        });
        if (this.isStaleRun(reqGen)) {
          return null;
        }
        this.lastCaptureDataUrl = frame.dataUrl;
        const grid = computeLuminanceGrid(frame.rgbaBuffer, frame.width, frame.height);
        this.stability.markTranslated(grid);

        const visionImage = frame.visionJpegBase64 ?? frame.pngBase64;
        const visionMime = frame.visionJpegBase64 ? 'image/jpeg' : 'image/png';
        try {
          payload = await provider.translateFromVision(
            visionImage,
            systemPrompt,
            this.settings,
            visionMime
          );
        } catch (visionErr) {
          if (!this.settings.autoFallbackToFree || this.isStaleRun(reqGen)) {
            throw visionErr;
          }

          let fallbackExtracted: ExtractedGameDialogue;
          try {
            fallbackExtracted = await this.extractOcrFromPng(
              frame.pngBase64 || frame.visionJpegBase64 || ''
            );
          } catch {
            throw visionErr;
          }

          this.visionCooldownUntil = Date.now() + 90_000;
          if (this.isStaleRun(reqGen)) {
            return null;
          }
          if (!hasReadableDialogueText(fallbackExtracted)) {
            this.clearActiveDialogue();
            return null;
          }

          const fbRepeat = this.findUninterruptedRepeat(
            fallbackExtracted,
            isFromAutoWatch,
            previousCurrent
          );
          if (fbRepeat) {
            this.lastActiveSource = toDedupSourceSnapshot(
              fallbackExtracted,
              this.settings.arabicStyle
            );
            this.overlayState = { status: 'ready', current: fbRepeat };
            this.notify();
            return fbRepeat;
          }

          activeSourceSnap = toDedupSourceSnapshot(
            fallbackExtracted,
            this.settings.arabicStyle
          );
          const fbPrompt = buildTextUserPrompt(
            fallbackExtracted.bodyText,
            fallbackExtracted.speakerHint,
            fallbackExtracted.choicesHint
          );
          const textSystemPrompt = buildLocalizationSystemPrompt({
            style: this.settings.arabicStyle,
            genre: this.settings.gameGenre,
            glossary: this.settings.glossary,
            recentContext: this.memory.getRecentContext(),
            compactOutput: true,
            visionMode: false
          });
          try {
            payload = await provider.translateFromText(fbPrompt, textSystemPrompt, this.settings);
          } catch (textErr) {
            const quickFree = this.providerMap.get('quick_free');
            if (quickFree && quickFree !== provider) {
              payload = await quickFree.translateFromText(
                fbPrompt,
                textSystemPrompt,
                this.settings
              );
            } else {
              throw textErr;
            }
          }
          if (!payload.original) {
            payload.original = buildLookupKeyFromExtracted(fallbackExtracted);
          }
          if (!payload.speakerOriginal && fallbackExtracted.speakerHint) {
            payload.speakerOriginal = fallbackExtracted.speakerHint;
          }
          this.lastActiveSource = activeSourceSnap;
        }
        if (this.isStaleRun(reqGen)) {
          return null;
        }
      } else {
        let activeSnap = await this.readSingleOcrSnapshot(!isFromAutoWatch);
        if (this.isStaleRun(reqGen)) {
          return null;
        }

        // If no readable text on first pass, wait briefly once on Auto-Watch in case of a 1-frame subtitle flicker
        if (!hasReadableDialogueText(activeSnap.extracted)) {
          if (isFromAutoWatch && previousCurrent && activeSnap.supportsMultiPass) {
            await delay(105);
            if (this.isStaleRun(reqGen)) {
              return null;
            }
            activeSnap = await this.readSingleOcrSnapshot(false);
            if (this.isStaleRun(reqGen)) {
              return null;
            }
          }
          if (!hasReadableDialogueText(activeSnap.extracted)) {
            if (activeSnap.previewDataUrl) {
              this.lastCaptureDataUrl = activeSnap.previewDataUrl;
            }
            this.clearActiveDialogue();
            return null;
          }
        }

        // Immediate Pass-1 Anti-Repeat Fast Exit (~40ms): avoids extra OCR passes, AI calls, & voice loops
        const fastMatch = this.findUninterruptedRepeat(
          activeSnap.extracted,
          isFromAutoWatch,
          previousCurrent
        );
        if (fastMatch) {
          this.lastActiveSource = toDedupSourceSnapshot(
            activeSnap.extracted,
            this.settings.arabicStyle
          );
          if (activeSnap.previewDataUrl) {
            this.lastCaptureDataUrl = activeSnap.previewDataUrl;
          }
          if (
            this.overlayState.status !== 'ready' ||
            this.overlayState.current?.id !== fastMatch.id
          ) {
            this.overlayState = { status: 'ready', current: fastMatch };
            this.notify();
          }
          return fastMatch;
        }

        // Fast Smart Typewriter Gate: waits cleanly while real characters grow, yet exits in ~78ms
        // for already-settled subtitles even when 1-char OCR punctuation flickers over 3D scenes.
        if (activeSnap.supportsMultiPass) {
          let currCompSig = buildCompletenessSignature(activeSnap.extracted);
          let currGrowthLen = countAlphanumericGrowthChars(currCompSig);
          const maxChecks = isFromAutoWatch ? 8 : 1;

          for (let check = 0; check < maxChecks; check++) {
            await delay(check === 0 ? 78 : 92);
            if (this.isStaleRun(reqGen)) {
              return null;
            }
            const nextSnap = await this.readSingleOcrSnapshot(!isFromAutoWatch);
            if (this.isStaleRun(reqGen)) {
              return null;
            }
            if (!hasReadableDialogueText(nextSnap.extracted)) {
              this.clearActiveDialogue();
              return null;
            }
            const nextCompSig = buildCompletenessSignature(nextSnap.extracted);
            const nextGrowthLen = countAlphanumericGrowthChars(nextCompSig);
            const choiceGrew =
              nextSnap.extracted.choicesHint.length > activeSnap.extracted.choicesHint.length;
            const textGrew = nextGrowthLen > currGrowthLen + 1 || choiceGrew;

            if (textGrew) {
              activeSnap = nextSnap;
              currCompSig = nextCompSig;
              currGrowthLen = nextGrowthLen;
              continue;
            }

            if (nextGrowthLen >= currGrowthLen) {
              activeSnap = nextSnap;
            }
            break;
          }
        }

        if (activeSnap.previewDataUrl) {
          this.lastCaptureDataUrl = activeSnap.previewDataUrl;
          previewDataUrlForResult = activeSnap.previewDataUrl;
        }

        // Stamp stability detector asynchronously so we don't stall the outgoing AI request
        if (this.localOcr.extractFromScreenRegion && activeSnap.supportsMultiPass) {
          void this.screenCapture
            .captureBitmapOnly(this.settings.captureRegion)
            .then((bmp) => {
              this.stability.markTranslated(
                computeLuminanceGrid(bmp.rgbaBuffer, bmp.width, bmp.height)
              );
            })
            .catch(() => undefined);
        }

        // Re-check anti-repeat after typewriter settles
        const settledMatch = this.findUninterruptedRepeat(
          activeSnap.extracted,
          isFromAutoWatch,
          previousCurrent
        );
        if (settledMatch) {
          this.lastActiveSource = toDedupSourceSnapshot(
            activeSnap.extracted,
            this.settings.arabicStyle
          );
          if (
            this.overlayState.status !== 'ready' ||
            this.overlayState.current?.id !== settledMatch.id
          ) {
            this.overlayState = { status: 'ready', current: settledMatch };
            this.notify();
          }
          return settledMatch;
        }

        const { speakerHint, bodyText, choicesHint } = activeSnap.extracted;
        const lookupKey = buildLookupKeyFromExtracted(activeSnap.extracted);
        activeSourceSnap = toDedupSourceSnapshot(
          activeSnap.extracted,
          this.settings.arabicStyle
        );

        const cached = this.memory.lookupBySource(lookupKey, this.settings.arabicStyle);
        if (cached) {
          this.lastActiveSource = activeSourceSnap;
          const isUninterruptedSame =
            this.lastPublishedEntry !== null &&
            this.lastPublishedEntry.style === this.settings.arabicStyle &&
            (areDialoguesNearDuplicate(lookupKey, this.lastPublishedEntry.bodyKey) ||
              areArabicOutputsEquivalent(
                cached.arabicRaw,
                cached.choices,
                this.lastPublishedEntry.translation.arabicRaw,
                this.lastPublishedEntry.translation.choices
              ));

          const cachedClean: DialogueTranslation = {
            ...cached,
            previewDataUrl: undefined
          };
          this.lastPublishedEntry = {
            ...activeSourceSnap,
            translation: cachedClean,
            publishedAt: Date.now()
          };
          this.overlayState = { status: 'ready', current: cachedClean };
          this.notify();

          if (!isUninterruptedSame) {
            for (const dl of this.dialogueListeners) {
              dl(cachedClean, this.settings);
            }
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
        if (this.isStaleRun(reqGen)) {
          return null;
        }
        if (!payload.original) {
          payload.original = lookupKey;
        }
        if (!payload.speakerOriginal && speakerHint) {
          payload.speakerOriginal = speakerHint;
        }
        this.lastActiveSource = activeSourceSnap;
      }

      if (
        isInvalidOrHallucinatedVisionOutput(
          payload,
          this.settings.sourceLanguage,
          this.settings.captureRegion === null
        )
      ) {
        this.clearActiveDialogue();
        return null;
      }

      if (usesVision && payload.original && !activeSourceSnap) {
        const visionChoicesHint = (payload.choices ?? [])
          .map((c) => c.original?.trim() || c.arabic.trim())
          .filter(Boolean);
        const visionExtracted: ExtractedGameDialogue = {
          speakerHint: payload.speakerOriginal ?? payload.speaker ?? null,
          bodyText: payload.original,
          choicesHint: visionChoicesHint
        };
        const visionRepeat = this.findUninterruptedRepeat(
          visionExtracted,
          isFromAutoWatch,
          previousCurrent
        );
        if (visionRepeat) {
          this.lastActiveSource = toDedupSourceSnapshot(
            visionExtracted,
            this.settings.arabicStyle
          );
          this.overlayState = { status: 'ready', current: visionRepeat };
          this.notify();
          return visionRepeat;
        }
        activeSourceSnap = toDedupSourceSnapshot(
          visionExtracted,
          this.settings.arabicStyle
        );
        this.lastActiveSource = activeSourceSnap;
      }

      const finalized = this.buildFinalTranslation(
        payload,
        payload.isFallback ? 'quick_free' : provider.id,
        Date.now() - startedAt,
        previewDataUrlForResult
      );

      return this.recordAndPublish(
        finalized,
        activeSourceSnap,
        Boolean(payload.isFallback),
        Boolean(isFromAutoWatch && previousCurrent)
      );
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

      this.recordAndPublish(finalized, null, Boolean(payload.isFallback));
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
    const cleanArabic = polishArabicGameTranslation(
      normalizeArabicPunctuation(cleanMarkdownAndQuotes(payload.arabic))
    );
    const cleanSpoken = payload.arabicSpoken?.trim()
      ? polishArabicGameTranslation(
          normalizeArabicPunctuation(cleanMarkdownAndQuotes(payload.arabicSpoken))
        )
      : undefined;
    const maxChars = this.settings.appearance.balanceLines
      ? this.settings.appearance.maxCharsPerLine
      : 500;

    const cleanSpeaker = payload.speaker
      ? normalizeArabicPunctuation(cleanMarkdownAndQuotes(payload.speaker))
      : null;

    const dedupedBodyArabic = stripRedundantSpeakerPrefix(
      cleanArabic,
      cleanSpeaker,
      payload.speakerOriginal
    );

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
      arabicRaw: dedupedBodyArabic,
      arabicSpoken: cleanSpoken || undefined,
      arabicFormatted: formatArabicSubtitle(dedupedBodyArabic),
      arabicLines: balanceArabicSubtitleLines(dedupedBodyArabic, maxChars),
      choices: formattedChoices,
      originalText: payload.original.trim(),
      providerUsed: providerId,
      latencyMs,
      fromCache: false,
      previewDataUrl
    };
  }

  private recordAndPublish(
    finalized: DialogueTranslation,
    sourceSnap: DedupSourceSnapshot | null = null,
    skipMemoryCache = false,
    isContinuousAutoScreen = false
  ): DialogueTranslation {
    const prevPublished = this.lastPublishedEntry;
    const withinRepeatWindow =
      prevPublished !== null &&
      (isContinuousAutoScreen ||
        Date.now() - prevPublished.publishedAt <= REAPPEAR_SUPPRESS_MS);
    const sameArabicOutput = Boolean(
      prevPublished &&
        areArabicOutputsEquivalent(
          finalized.arabicRaw,
          finalized.choices,
          prevPublished.translation.arabicRaw,
          prevPublished.translation.choices
        )
    );
    const sameSourceBody = Boolean(
      sourceSnap &&
        prevPublished?.bodyKey &&
        areDialoguesNearDuplicate(sourceSnap.bodyKey, prevPublished.bodyKey)
    );

    if (
      prevPublished &&
      prevPublished.style === this.settings.arabicStyle &&
      withinRepeatWindow &&
      (sameArabicOutput || sameSourceBody)
    ) {
      if (!skipMemoryCache) {
        this.memory.record(finalized, this.settings.arabicStyle, sourceSnap?.bodyKey);
      }
      const preserved = prevPublished.translation;
      if (
        this.overlayState.status !== 'ready' ||
        this.overlayState.current?.id !== preserved.id
      ) {
        this.overlayState = { status: 'ready', current: preserved };
        this.notify();
      }
      return preserved;
    }

    const isContinuousExtension = Boolean(
      isContinuousAutoScreen &&
        prevPublished &&
        prevPublished.style === this.settings.arabicStyle &&
        Date.now() - prevPublished.publishedAt <= 4500 &&
        sourceSnap?.bodyKey &&
        prevPublished.bodyKey &&
        isDialoguePrefixExtension(prevPublished.bodyKey, sourceSnap.bodyKey)
    );
    const shouldSuppressExtensionVoice = Boolean(
      isContinuousExtension &&
        prevPublished &&
        prevPublished.translation.arabicRaw.length >= 26 &&
        prevPublished.translation.arabicRaw.length / Math.max(1, finalized.arabicRaw.length) >= 0.55
    );

    if (!skipMemoryCache) {
      this.memory.record(finalized, this.settings.arabicStyle, sourceSnap?.bodyKey);
    }

    const topHistory = this.history[0];
    const isDuplicateTop =
      topHistory &&
      areArabicOutputsEquivalent(
        topHistory.arabicRaw,
        topHistory.choices,
        finalized.arabicRaw,
        finalized.choices
      );
    if (isContinuousExtension && topHistory && topHistory.id === prevPublished?.translation.id) {
      this.history = [finalized, ...this.history.slice(1)].slice(0, 15);
    } else if (!isDuplicateTop) {
      this.history = [finalized, ...this.history].slice(0, 15);
    }

    const effectiveSnap: DedupSourceSnapshot = sourceSnap ?? {
      style: this.settings.arabicStyle,
      speakerHint: finalized.speakerOriginal,
      bodyKey: finalized.originalText,
      compositeKey: finalized.speakerOriginal
        ? `${finalized.speakerOriginal}: ${finalized.originalText}`
        : finalized.originalText
    };
    this.lastActiveSource = effectiveSnap;
    this.lastPublishedEntry = {
      ...effectiveSnap,
      translation: finalized,
      publishedAt: Date.now()
    };

    this.overlayState = { status: 'ready', current: finalized };
    this.notify();
    if (!shouldSuppressExtensionVoice) {
      for (const dl of this.dialogueListeners) {
        dl(finalized, this.settings);
      }
    }
    return finalized;
  }
}
