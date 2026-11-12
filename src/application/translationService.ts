import crypto from 'node:crypto';
import type { AiStructuredPayload } from '../shared/schemas';
import { DEFAULT_APP_SETTINGS } from '../shared/schemas';
import type {
  AiProviderId,
  AppSettings,
  DialogueTranslation,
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
  type ScreenCapturePort
} from './ports';

type SnapshotListener = (snapshot: RuntimeSnapshot) => void;

export function splitSpeakerFromOcrText(rawOcr: string): {
  speakerHint: string | null;
  bodyText: string;
} {
  const lines = rawOcr
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { speakerHint: null, bodyText: '' };
  }

  // Case 1: "SPEAKER: Dialogue..." on first line
  const colonMatch = lines[0].match(/^([A-Za-zÀ-ÿ0-9 _'-]{2,26}):\s*(.*)$/);
  if (colonMatch) {
    const speaker = colonMatch[1].trim();
    const restFirstLine = colonMatch[2].trim();
    const remaining = [restFirstLine, ...lines.slice(1)].filter(Boolean).join(' ');
    if (remaining.length > 0) {
      return { speakerHint: speaker, bodyText: remaining };
    }
  }

  // Case 2: Short uppercase nameplate on line 1 followed by longer dialogue on line 2+
  if (
    lines.length >= 2 &&
    lines[0].length <= 24 &&
    /^[A-ZÀ-Ý][A-ZÀ-Ý0-9 _.'-]+$/.test(lines[0]) &&
    lines[1].length > lines[0].length
  ) {
    return {
      speakerHint: lines[0],
      bodyText: lines.slice(1).join(' ')
    };
  }

  return {
    speakerHint: null,
    bodyText: lines.join(' ')
  };
}

export class TranslationService {
  private settings: AppSettings = DEFAULT_APP_SETTINGS;
  private overlayState: OverlayTranslationState = { status: 'idle', current: null };
  private history: DialogueTranslation[] = [];
  private lastCaptureDataUrl: string | null = null;
  private isAutoWatching = false;
  private isBusyTranslating = false;

  private readonly memory = new DialogueContextMemory(8, 180);
  private readonly stability = new FrameStabilityDetector({
    changeThreshold: 3.8,
    settleThreshold: 1.5
  });
  private readonly providerMap = new Map<AiProviderId, AiTranslatorPort>();
  private readonly listeners = new Set<SnapshotListener>();

  constructor(
    private readonly configStore: ConfigStorePort,
    private readonly screenCapture: ScreenCapturePort,
    private readonly localOcr: LocalOcrPort,
    providers: AiTranslatorPort[]
  ) {
    for (const p of providers) {
      this.providerMap.set(p.id, p);
    }
  }

  public async initialize(): Promise<void> {
    this.settings = await this.configStore.load();
    this.hydrateEnvKeysIfBlank();
  }

  private hydrateEnvKeysIfBlank(): void {
    const creds = this.settings.credentials;
    if (!creds.geminiApiKey && process.env.GEMINI_API_KEY) {
      creds.geminiApiKey = process.env.GEMINI_API_KEY;
    }
    if (!creds.groqApiKey && process.env.GROQ_API_KEY) {
      creds.groqApiKey = process.env.GROQ_API_KEY;
    }
    if (!creds.openrouterApiKey && process.env.OPENROUTER_API_KEY) {
      creds.openrouterApiKey = process.env.OPENROUTER_API_KEY;
    }
    if (!creds.openaiApiKey && process.env.OPENAI_API_KEY) {
      creds.openaiApiKey = process.env.OPENAI_API_KEY;
    }
    if (!creds.deepseekApiKey && process.env.DEEPSEEK_API_KEY) {
      creds.deepseekApiKey = process.env.DEEPSEEK_API_KEY;
    }
  }

  public subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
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
      lastCaptureDataUrl: this.lastCaptureDataUrl
    };
  }

  public getSettings(): AppSettings {
    return this.settings;
  }

  public async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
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
      hotkeys: {
        ...this.settings.hotkeys,
        ...(patch.hotkeys ?? {})
      },
      glossary: patch.glossary ?? this.settings.glossary
    };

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
      const quickFree = this.providerMap.get('quick_free');
      if (quickFree) {
        return quickFree;
      }
    }

    throw new AppError(
      `Missing API credentials for provider: ${this.settings.activeProvider}`,
      'MISSING_API_KEY',
      'يرجى إدخال مفتاح API للمزوّد المختار أو تفعيل الوضع السريع المجاني من الإعدادات'
    );
  }

  /**
   * Called periodically by the Auto-Watch loop in the Main process.
   * Uses lightweight bitmap luminance diffing to avoid unnecessary OCR/AI calls.
   */
  public async pollAutoWatchTick(): Promise<void> {
    if (!this.isAutoWatching || this.isBusyTranslating) {
      return;
    }

    try {
      const bmp = await this.screenCapture.captureBitmapOnly(this.settings.captureRegion);
      const grid = computeLuminanceGrid(bmp.rgbaBuffer, bmp.width, bmp.height);
      const verdict = this.stability.evaluate(grid);

      if (verdict === 'idle') {
        return;
      }

      if (verdict === 'stabilizing') {
        if (this.overlayState.status !== 'stabilizing') {
          this.overlayState = {
            status: 'stabilizing',
            current: this.overlayState.current
          };
          this.notify();
        }
        return;
      }

      // verdict === 'trigger' -> Frame settled on new dialogue!
      this.stability.markTranslated(grid);
      await this.translateCurrentScreen();
    } catch {
      // Transient capture errors during window switching are ignored safely
    }
  }

  public async translateCurrentScreen(): Promise<DialogueTranslation | null> {
    if (this.isBusyTranslating) {
      return this.overlayState.current;
    }

    this.isBusyTranslating = true;
    const startedAt = Date.now();
    this.overlayState = {
      status: 'translating',
      current: this.overlayState.current
    };
    this.notify();

    try {
      const provider = this.resolveProvider();
      const frame = await this.screenCapture.captureFullFrame(this.settings.captureRegion);
      this.lastCaptureDataUrl = frame.dataUrl;

      const grid = computeLuminanceGrid(frame.rgbaBuffer, frame.width, frame.height);
      this.stability.markTranslated(grid);

      const systemPrompt = buildLocalizationSystemPrompt({
        style: this.settings.arabicStyle,
        genre: this.settings.gameGenre,
        glossary: this.settings.glossary,
        recentContext: this.memory.getRecentContext()
      });

      let payload: AiStructuredPayload;

      if (provider.supportsVision(this.settings)) {
        payload = await provider.translateFromVision(
          frame.pngBase64,
          systemPrompt,
          this.settings
        );
      } else {
        const rawOcr = await this.localOcr.extractText(
          frame.pngBase64,
          this.settings.sourceLanguage
        );
        const { speakerHint, bodyText } = splitSpeakerFromOcrText(rawOcr);

        if (!bodyText.trim()) {
          this.overlayState = this.overlayState.current
            ? { status: 'ready', current: this.overlayState.current }
            : { status: 'idle', current: null };
          this.notify();
          return null;
        }

        // Check exact LRU cache before hitting text LLM / translation endpoint
        const cached = this.memory.lookupBySource(bodyText, this.settings.arabicStyle);
        if (cached) {
          const cachedWithPreview: DialogueTranslation = {
            ...cached,
            previewDataUrl: frame.dataUrl
          };
          this.overlayState = { status: 'ready', current: cachedWithPreview };
          this.notify();
          return cachedWithPreview;
        }

        const userPrompt = buildTextUserPrompt(bodyText, speakerHint);
        payload = await provider.translateFromText(
          userPrompt,
          systemPrompt,
          this.settings
        );
        if (!payload.original) {
          payload.original = bodyText;
        }
        if (!payload.speakerOriginal && speakerHint) {
          payload.speakerOriginal = speakerHint;
        }
      }

      if (!payload.hasDialogue || (!payload.arabic.trim() && payload.choices.length === 0)) {
        this.overlayState = this.overlayState.current
          ? { status: 'ready', current: this.overlayState.current }
          : { status: 'idle', current: null };
        this.notify();
        return null;
      }

      const finalized = this.buildFinalTranslation(
        payload,
        provider.id,
        Date.now() - startedAt,
        frame.dataUrl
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
        current: this.overlayState.current,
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
    this.history = [finalized, ...this.history].slice(0, 40);
    this.overlayState = { status: 'ready', current: finalized };
    this.notify();
  }
}
