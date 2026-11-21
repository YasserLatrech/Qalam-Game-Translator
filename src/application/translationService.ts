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
  normalizeArabicPunctuation
} from '../domain/arabicFormatter';
import { buildDialogueTranslation } from '../domain/dialogueBuilder';
import {
  areArabicOutputsEquivalent,
  type ExtractedGameDialogue,
  extractCleanGameDialogue,
  hasReadableDialogueText,
  isInvalidOrHallucinatedVisionOutput,
  splitSpeakerFromOcrText
} from '../domain/dialogueExtractor';
import { DialogueContextMemory } from '../domain/dialogueMemory';
import { computeLuminanceGrid, FrameStabilityDetector } from '../domain/frameStability';
import { buildLocalizationSystemPrompt, buildTextUserPrompt } from '../domain/promptBuilder';
import {
  buildLookupKeyFromExtracted,
  DialogueDedupGate,
  toDedupSourceSnapshot,
  type DedupSourceSnapshot
} from './dialogueDedupGate';
import {
  AppError,
  type AiTranslatorPort,
  type ConfigStorePort,
  type LocalOcrPort,
  type ScreenCapturePort
} from './ports';
import { delay, TypewriterStabilizer } from './typewriterStabilizer';

export { extractCleanGameDialogue, splitSpeakerFromOcrText };

type SnapshotListener = (snapshot: RuntimeSnapshot) => void;
type NewDialogueListener = (translation: DialogueTranslation, settings: AppSettings) => void;

interface PassOutcome {
  payload: AiStructuredPayload;
  sourceSnap: DedupSourceSnapshot | null;
  previewDataUrl?: string;
  fastRepeat?: DialogueTranslation;
}

/**
 * Core application use-case orchestrator uniting screen stabilization, AI Vision/OCR
 * routing, context memory caching, subtitle deduplication, and audio triggers.
 */
export class TranslationService {
  private settings: AppSettings = DEFAULT_APP_SETTINGS;
  private overlayState: OverlayTranslationState = { status: 'idle', current: null };
  private history: DialogueTranslation[] = [];
  private lastCaptureDataUrl: string | null = null;
  private isAutoWatching = false;
  private isBusyTranslating = false;
  private runGeneration = 0;
  private visionCooldownUntil = 0;

  private readonly memory = new DialogueContextMemory(8, 120);
  private readonly stability = new FrameStabilityDetector({
    changeThreshold: 3.8,
    settleThreshold: 1.25,
    maxStabilizingTicks: 6
  });
  private readonly dedupGate = new DialogueDedupGate();
  private readonly stabilizer: TypewriterStabilizer;
  private readonly providerMap = new Map<AiProviderId, AiTranslatorPort>();
  private readonly listeners = new Set<SnapshotListener>();
  private readonly dialogueListeners = new Set<NewDialogueListener>();
  private readonly dialogueClearedListeners = new Set<() => void>();

  constructor(
    private readonly configStore: ConfigStorePort,
    private readonly screenCapture: ScreenCapturePort,
    localOcr: LocalOcrPort,
    providers: AiTranslatorPort[],
    private readonly openGptStatusResolver?: (settings: AppSettings) => OpenGptStatusInfo
  ) {
    this.stabilizer = new TypewriterStabilizer(screenCapture, localOcr, this.stability);
    for (const p of providers) {
      this.providerMap.set(p.id, p);
    }
  }

  private normalizeFushaStyle(style: AppSettings['arabicStyle']): AppSettings['arabicStyle'] {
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
    this.dedupGate.clearActiveOnly();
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
      this.runGeneration += 1;
      this.dedupGate.reset();
      this.stability.reset();
    }

    if (patch.appearance && this.overlayState.current) {
      const curr = this.overlayState.current;
      const maxChars = this.settings.appearance.balanceLines
        ? this.settings.appearance.maxCharsPerLine
        : 500;
      this.overlayState = {
        status: 'ready',
        current: {
          ...curr,
          arabicFormatted: formatArabicSubtitle(curr.arabicRaw),
          arabicLines: balanceArabicSubtitleLines(curr.arabicRaw, maxChars)
        }
      };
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
    this.dedupGate.reset();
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
      if (openGpt && openGpt.isConfigured(this.settings)) return openGpt;
      const quickFree = this.providerMap.get('quick_free');
      if (quickFree) return quickFree;
    }
    throw new AppError(
      `Missing API credentials for provider: ${this.settings.activeProvider}`,
      'MISSING_API_KEY',
      'يرجى إدخال مفتاح API للمزوّد المختار أو التبديل إلى محرّك GPT الذكي المفتوح'
    );
  }

  /** Called periodically by Auto-Watch using lightweight 32x12 luminance diffing. */
  public async pollAutoWatchTick(): Promise<boolean> {
    if (!this.isAutoWatching || this.isBusyTranslating) {
      return false;
    }
    try {
      const bmp = await this.screenCapture.captureBitmapOnly(this.settings.captureRegion);
      const grid = computeLuminanceGrid(bmp.rgbaBuffer, bmp.width, bmp.height);
      const verdict = this.stability.evaluate(grid);

      if (verdict === 'idle') return false;
      if (verdict === 'stabilizing') {
        // Keep the UI calm and avoid turbo-polling/dot blinking while an active line is already visible
        if (!this.overlayState.current && this.overlayState.status !== 'stabilizing') {
          this.overlayState = { status: 'stabilizing', current: null };
          this.notify();
        }
        return !this.overlayState.current;
      }

      this.stability.markTranslated(grid);
      await this.translateCurrentScreen(true);
      return true;
    } catch {
      return false;
    }
  }

  public async translateCurrentScreen(isFromAutoWatch = false): Promise<DialogueTranslation | null> {
    if (this.isBusyTranslating) {
      return this.overlayState.current;
    }

    this.isBusyTranslating = true;
    const reqGen = this.runGeneration;
    const startedAt = Date.now();
    const previousCurrent = this.overlayState.current;
    const isStale = () => reqGen !== this.runGeneration;

    try {
      const provider = this.resolveProvider();
      const usesVision =
        provider.supportsVision(this.settings) && Date.now() >= this.visionCooldownUntil;

      const passOutcome = usesVision
        ? await this.runVisionPass(provider, isFromAutoWatch, previousCurrent, isStale)
        : await this.runOcrPass(provider, isFromAutoWatch, previousCurrent, isStale);

      if (!passOutcome || isStale()) {
        return null;
      }
      if (passOutcome.fastRepeat) {
        return passOutcome.fastRepeat;
      }

      const { payload } = passOutcome;
      let { sourceSnap } = passOutcome;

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

      if (usesVision && payload.original && !sourceSnap) {
        const visionExtracted: ExtractedGameDialogue = {
          speakerHint: payload.speakerOriginal ?? payload.speaker ?? null,
          bodyText: payload.original,
          choicesHint: (payload.choices ?? [])
            .map((c) => c.original?.trim() || c.arabic.trim())
            .filter(Boolean)
        };
        const visionRepeat = this.dedupGate.findUninterruptedRepeat(
          visionExtracted,
          this.settings.arabicStyle,
          isFromAutoWatch,
          previousCurrent
        );
        const snap = toDedupSourceSnapshot(visionExtracted, this.settings.arabicStyle);
        if (visionRepeat) {
          this.dedupGate.markActiveSource(snap);
          this.overlayState = { status: 'ready', current: visionRepeat };
          this.notify();
          return visionRepeat;
        }
        sourceSnap = snap;
        this.dedupGate.markActiveSource(snap);
      }

      const finalized = buildDialogueTranslation(
        payload,
        payload.isFallback ? 'quick_free' : provider.id,
        Date.now() - startedAt,
        this.settings.appearance,
        passOutcome.previewDataUrl
      );

      return this.recordAndPublish(
        finalized,
        sourceSnap,
        Boolean(payload.isFallback),
        Boolean(isFromAutoWatch && previousCurrent)
      );
    } catch (err: unknown) {
      if (isStale()) return null;
      throw this.publishOverlayError(
        err,
        previousCurrent,
        'PROVIDER_FAILURE',
        'تعذر الاتصال بمحرّك الترجمة — تحقق من مفتاح API أو الاتصال بالإنترنت'
      );
    } finally {
      this.isBusyTranslating = false;
    }
  }

  private async runVisionPass(
    provider: AiTranslatorPort,
    isFromAutoWatch: boolean,
    previousCurrent: DialogueTranslation | null,
    isStale: () => boolean
  ): Promise<PassOutcome | null> {
    this.overlayState = { status: 'translating', current: previousCurrent };
    this.notify();

    if (isFromAutoWatch) {
      const ok = await this.stabilizer.waitForVisionMotionSettle(this.settings, isStale);
      if (!ok) return null;
    }

    const frame = await this.screenCapture.captureFullFrame(this.settings.captureRegion, {
      includePng: false
    });
    if (isStale()) return null;

    this.lastCaptureDataUrl = frame.dataUrl;
    this.stability.markTranslated(
      computeLuminanceGrid(frame.rgbaBuffer, frame.width, frame.height)
    );

    const systemPrompt = buildLocalizationSystemPrompt({
      style: this.settings.arabicStyle,
      genre: this.settings.gameGenre,
      glossary: this.settings.glossary,
      recentContext: this.memory.getRecentContext(),
      compactOutput: false,
      visionMode: true
    });

    const visionImage = frame.visionJpegBase64 ?? frame.pngBase64;
    const visionMime = frame.visionJpegBase64 ? 'image/jpeg' : 'image/png';

    try {
      const payload = await provider.translateFromVision(
        visionImage,
        systemPrompt,
        this.settings,
        visionMime
      );
      return { payload, sourceSnap: null };
    } catch (visionErr) {
      if (!this.settings.autoFallbackToFree || isStale()) {
        throw visionErr;
      }

      let fallbackExtracted: ExtractedGameDialogue;
      try {
        fallbackExtracted = await this.stabilizer.extractOcrFromPng(
          frame.pngBase64 || frame.visionJpegBase64 || '',
          this.settings
        );
      } catch {
        throw visionErr;
      }

      this.visionCooldownUntil = Date.now() + 90_000;
      if (isStale()) return null;
      if (!hasReadableDialogueText(fallbackExtracted)) {
        this.clearActiveDialogue();
        return null;
      }

      const fbRepeat = this.dedupGate.findUninterruptedRepeat(
        fallbackExtracted,
        this.settings.arabicStyle,
        isFromAutoWatch,
        previousCurrent
      );
      if (fbRepeat) {
        this.dedupGate.markActiveSource(
          toDedupSourceSnapshot(fallbackExtracted, this.settings.arabicStyle)
        );
        this.overlayState = { status: 'ready', current: fbRepeat };
        this.notify();
        return {
          payload: { hasDialogue: false, kind: 'dialogue', speaker: null, speakerOriginal: null, arabic: '', choices: [], original: '' },
          sourceSnap: null,
          fastRepeat: fbRepeat
        };
      }

      return this.translateExtractedText(
        provider,
        fallbackExtracted,
        toDedupSourceSnapshot(fallbackExtracted, this.settings.arabicStyle),
        undefined,
        true
      );
    }
  }

  private async runOcrPass(
    provider: AiTranslatorPort,
    isFromAutoWatch: boolean,
    previousCurrent: DialogueTranslation | null,
    isStale: () => boolean
  ): Promise<PassOutcome | null> {
    let activeSnap = await this.stabilizer.readSingleOcrSnapshot(
      this.settings,
      !isFromAutoWatch
    );
    if (isStale()) return null;

    if (!hasReadableDialogueText(activeSnap.extracted)) {
      if (isFromAutoWatch && previousCurrent && activeSnap.supportsMultiPass) {
        await delay(105);
        if (isStale()) return null;
        activeSnap = await this.stabilizer.readSingleOcrSnapshot(this.settings, false);
        if (isStale()) return null;
      }
      if (!hasReadableDialogueText(activeSnap.extracted)) {
        if (activeSnap.previewDataUrl) {
          this.lastCaptureDataUrl = activeSnap.previewDataUrl;
        }
        this.clearActiveDialogue();
        return null;
      }
    }

    const fastMatch = this.dedupGate.findUninterruptedRepeat(
      activeSnap.extracted,
      this.settings.arabicStyle,
      isFromAutoWatch,
      previousCurrent
    );
    if (fastMatch) {
      if (activeSnap.supportsMultiPass) {
        void this.reanchorBitmapGrid();
      }
      return this.emitFastMatch(activeSnap.extracted, activeSnap.previewDataUrl, fastMatch);
    }

    const settled = await this.stabilizer.finishOcrTypewriterReveal(
      activeSnap,
      this.settings,
      isFromAutoWatch,
      isStale
    );
    if (settled === 'stale') return null;
    if (!settled) {
      this.clearActiveDialogue();
      return null;
    }
    activeSnap = settled;

    if (activeSnap.previewDataUrl) {
      this.lastCaptureDataUrl = activeSnap.previewDataUrl;
    }

    if (activeSnap.supportsMultiPass) {
      await this.reanchorBitmapGrid();
    }

    const settledMatch = this.dedupGate.findUninterruptedRepeat(
      activeSnap.extracted,
      this.settings.arabicStyle,
      isFromAutoWatch,
      previousCurrent
    );
    if (settledMatch) {
      return this.emitFastMatch(activeSnap.extracted, undefined, settledMatch);
    }

    const activeSourceSnap = toDedupSourceSnapshot(
      activeSnap.extracted,
      this.settings.arabicStyle
    );
    const cached = this.memory.lookupBySource(
      buildLookupKeyFromExtracted(activeSnap.extracted),
      this.settings.arabicStyle,
      isFromAutoWatch
    );
    if (cached) {
      const { speak } = this.dedupGate.evaluateCachedHit(cached, activeSourceSnap);
      const cachedClean: DialogueTranslation = { ...cached, previewDataUrl: undefined };
      this.overlayState = { status: 'ready', current: cachedClean };
      this.notify();
      if (speak) {
        for (const dl of this.dialogueListeners) {
          dl(cachedClean, this.settings);
        }
      }
      return {
        payload: { hasDialogue: false, kind: 'dialogue', speaker: null, speakerOriginal: null, arabic: '', choices: [], original: '' },
        sourceSnap: activeSourceSnap,
        fastRepeat: cachedClean
      };
    }

    this.overlayState = { status: 'translating', current: previousCurrent };
    this.notify();

    return this.translateExtractedText(
      provider,
      activeSnap.extracted,
      activeSourceSnap,
      activeSnap.previewDataUrl,
      this.settings.autoFallbackToFree && provider.id !== 'quick_free'
    );
  }

  private async reanchorBitmapGrid(): Promise<void> {
    try {
      const bmp = await this.screenCapture.captureBitmapOnly(this.settings.captureRegion);
      this.stability.markTranslated(
        computeLuminanceGrid(bmp.rgbaBuffer, bmp.width, bmp.height)
      );
    } catch {
      // Ignore transient capture probe failure
    }
  }

  private emitFastMatch(
    extracted: ExtractedGameDialogue,
    previewUrl: string | undefined,
    match: DialogueTranslation
  ): PassOutcome {
    this.dedupGate.markActiveSource(
      toDedupSourceSnapshot(extracted, this.settings.arabicStyle)
    );
    if (previewUrl) {
      this.lastCaptureDataUrl = previewUrl;
    }
    if (
      this.overlayState.status !== 'ready' ||
      this.overlayState.current?.id !== match.id
    ) {
      this.overlayState = { status: 'ready', current: match };
      this.notify();
    }
    return {
      payload: { hasDialogue: false, kind: 'dialogue', speaker: null, speakerOriginal: null, arabic: '', choices: [], original: '' },
      sourceSnap: null,
      fastRepeat: match
    };
  }

  private async translateExtractedText(
    provider: AiTranslatorPort,
    extracted: ExtractedGameDialogue,
    activeSourceSnap: DedupSourceSnapshot,
    previewDataUrl: string | undefined,
    allowEmergencyQuickFree: boolean
  ): Promise<PassOutcome> {
    const systemPrompt = buildLocalizationSystemPrompt({
      style: this.settings.arabicStyle,
      genre: this.settings.gameGenre,
      glossary: this.settings.glossary,
      recentContext: this.memory.getRecentContext(),
      compactOutput: true,
      visionMode: false
    });
    const userPrompt = buildTextUserPrompt(
      extracted.bodyText,
      extracted.speakerHint,
      extracted.choicesHint
    );

    let payload: AiStructuredPayload;
    try {
      payload = await provider.translateFromText(userPrompt, systemPrompt, this.settings);
    } catch (textErr) {
      const quickFree = allowEmergencyQuickFree ? this.providerMap.get('quick_free') : undefined;
      if (quickFree && quickFree !== provider) {
        payload = {
          ...(await quickFree.translateFromText(userPrompt, systemPrompt, this.settings)),
          isFallback: true
        };
      } else {
        throw textErr;
      }
    }

    if (!payload.original) {
      payload.original = buildLookupKeyFromExtracted(extracted);
    }
    if (!payload.speakerOriginal && extracted.speakerHint) {
      payload.speakerOriginal = extracted.speakerHint;
    }
    this.dedupGate.markActiveSource(activeSourceSnap);
    return { payload, sourceSnap: activeSourceSnap, previewDataUrl };
  }

  public async runSampleScene(sample: SampleSceneInput): Promise<DialogueTranslation> {
    const startedAt = Date.now();
    this.overlayState = { status: 'translating', current: this.overlayState.current };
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

      const payload = await provider.translateFromText(userPrompt, systemPrompt, this.settings);
      if (!payload.original) payload.original = sample.originalText;
      if (!payload.speakerOriginal && sample.speakerOriginal) {
        payload.speakerOriginal = sample.speakerOriginal;
      }

      const finalized = buildDialogueTranslation(
        payload,
        payload.isFallback ? 'quick_free' : provider.id,
        Date.now() - startedAt,
        this.settings.appearance
      );
      this.recordAndPublish(finalized, null, Boolean(payload.isFallback));
      return finalized;
    } catch (err: unknown) {
      throw this.publishOverlayError(
        err,
        this.overlayState.current,
        'SAMPLE_ERROR',
        'تعذر تشغيل المشهد التجريبي — تحقق من إعدادات المزوّد'
      );
    }
  }

  private publishOverlayError(
    err: unknown,
    preservedCurrent: DialogueTranslation | null,
    fallbackCode: string,
    fallbackMessageAr: string
  ): AppError {
    const appErr =
      err instanceof AppError
        ? err
        : new AppError(
            err instanceof Error ? err.message : 'Unknown translation error',
            fallbackCode,
            fallbackMessageAr
          );
    this.overlayState = {
      status: 'error',
      current: preservedCurrent,
      code: appErr.code,
      messageAr: appErr.messageAr,
      messageDetail: appErr.message
    };
    this.notify();
    return appErr;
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

  private recordAndPublish(
    finalized: DialogueTranslation,
    sourceSnap: DedupSourceSnapshot | null = null,
    isFallbackResult = false,
    isContinuousAutoScreen = false
  ): DialogueTranslation {
    const decision = this.dedupGate.evaluatePublish(
      finalized,
      this.settings.arabicStyle,
      sourceSnap,
      isContinuousAutoScreen
    );

    if (decision.kind === 'skip_identical') {
      this.memory.record(finalized, this.settings.arabicStyle, sourceSnap?.bodyKey, isFallbackResult);
      const preserved = decision.preserved;
      if (
        this.overlayState.status !== 'ready' ||
        this.overlayState.current?.id !== preserved.id
      ) {
        this.overlayState = { status: 'ready', current: preserved };
        this.notify();
      }
      return preserved;
    }

    this.memory.record(finalized, this.settings.arabicStyle, sourceSnap?.bodyKey, isFallbackResult);

    const topHistory = this.history[0];
    const isDuplicateTop =
      topHistory &&
      areArabicOutputsEquivalent(
        topHistory.arabicRaw,
        topHistory.choices,
        finalized.arabicRaw,
        finalized.choices
      );
    if (decision.replaceTopHistoryId && topHistory?.id === decision.replaceTopHistoryId) {
      this.history = [finalized, ...this.history.slice(1)].slice(0, 15);
    } else if (!isDuplicateTop) {
      this.history = [finalized, ...this.history].slice(0, 15);
    }

    this.overlayState = { status: 'ready', current: finalized };
    this.notify();
    if (decision.speak) {
      for (const dl of this.dialogueListeners) {
        dl(finalized, this.settings);
      }
    }
    return finalized;
  }
}
