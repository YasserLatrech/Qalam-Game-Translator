import { AppError, type AiTranslatorPort } from '../../application/ports';
import { parseAiStructuredResponse } from '../../domain/arabicFormatter';
import { buildTextUserPrompt } from '../../domain/promptBuilder';
import type { AiStructuredPayload } from '../../shared/schemas';
import type { AppSettings, OpenGptStatusInfo } from '../../shared/types';
import { modelSupportsVision } from './openaiCompatProvider';
import {
  resolveRuntimeOpenKeys,
  type ResolvedOpenKeys
} from './openKeysResolver';
import { QuickFreeProvider } from './quickFreeProvider';

interface ChatCompletionEnvelope {
  model?: string;
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
  error?: {
    message?: string;
  };
}

interface ChatEndpointOutcome {
  payload: AiStructuredPayload | null;
  status: number;
  modelUsed?: string;
  errorBody?: string;
}

export interface OpenGptProviderOptions {
  keyResolver?: (settings: AppSettings) => ResolvedOpenKeys;
  fallbackProvider?: AiTranslatorPort;
  fetchImpl?: typeof fetch;
}

/**
 * Contextual GPT & Multimodal AI Vision Localization Engine (`open_gpt`).
 *
 * Reads game subtitles directly from screen pixels using AI Vision whenever a multimodal
 * Open Key (`openrouter`, `openai`, `gemini`, or `groq` Llama-4 Vision) is present —
 * eliminating noisy classic OCR errors and hallucinations:
 * 1. Direct OpenAI GPT Vision (`gpt-4.1-mini` / user model)
 * 2. Direct Google Gemini Vision (`gemini-2.5-flash` / user model)
 * 3. Fast OpenRouter Vision (`google/gemini-2.5-flash` -> `openai/gpt-4o-mini` -> `openrouter/free` Vision)
 *    with tight `max_tokens: 210` and instant `402` credit failover
 * 4. Direct Groq Vision (`meta-llama/llama-4-scout-17b-16e-instruct`)
 * 5. Keyless Text+OCR mode only when zero Open Keys exist
 */
export class OpenGptProvider implements AiTranslatorPort {
  public readonly id = 'open_gpt' as const;
  private readonly keyResolver: (settings: AppSettings) => ResolvedOpenKeys;
  private readonly fallbackProvider: AiTranslatorPort;
  private readonly fetchFn: typeof fetch;
  private paidOpenRouterCooldownUntil = 0;
  private gemma4FreeCooldownUntil = 0;
  private openrouterFreeDailyCooldownUntil = 0;
  private cooledOpenRouterKey = '';
  private invalidGeminiKey = '';
  private geminiInvalidUntil = 0;
  private invalidOpenAiKey = '';
  private openaiInvalidUntil = 0;
  private invalidGroqKey = '';
  private groqInvalidUntil = 0;
  private invalidOpenRouterKey = '';
  private openrouterInvalidUntil = 0;
  private pollinationsCooldownUntil = 0;
  private ollamaCheckedAt = 0;
  private ollamaCheckedUrl = '';
  private ollamaVisionModel = '';
  private ollamaTextModel = '';

  constructor(options: OpenGptProviderOptions = {}) {
    this.keyResolver = options.keyResolver ?? resolveRuntimeOpenKeys;
    this.fallbackProvider = options.fallbackProvider ?? new QuickFreeProvider();
    this.fetchFn = options.fetchImpl ?? fetch;
  }

  public resetCooldowns(): void {
    this.paidOpenRouterCooldownUntil = 0;
    this.gemma4FreeCooldownUntil = 0;
    this.openrouterFreeDailyCooldownUntil = 0;
    this.invalidGeminiKey = '';
    this.geminiInvalidUntil = 0;
    this.invalidOpenAiKey = '';
    this.openaiInvalidUntil = 0;
    this.invalidGroqKey = '';
    this.groqInvalidUntil = 0;
    this.invalidOpenRouterKey = '';
    this.openrouterInvalidUntil = 0;
    this.pollinationsCooldownUntil = 0;
    this.ollamaCheckedAt = 0;
  }

  public async warmLocalDiscovery(settings: AppSettings): Promise<void> {
    if (this.fetchFn !== fetch) {
      return;
    }
    const keys = this.keyResolver(settings);
    const orKey = keys.openrouterKey;
    const baseUrl = (settings.credentials.ollamaBaseUrl.trim() || 'http://127.0.0.1:11434').replace(
      /\/+$/,
      ''
    );
    if (
      this.ollamaCheckedUrl === baseUrl &&
      Date.now() - this.ollamaCheckedAt < 60_000
    ) {
      return;
    }

    this.ollamaCheckedUrl = baseUrl;
    this.ollamaCheckedAt = Date.now();
    await Promise.all([
      (async () => {
        try {
          const res = await this.fetchFn(`${baseUrl}/api/tags`, {
            method: 'GET',
            signal: AbortSignal.timeout(280)
          });
          if (!res.ok) {
            this.ollamaVisionModel = '';
            this.ollamaTextModel = '';
            return;
          }
          const data = (await res.json()) as { models?: Array<{ name?: string }> };
          const names = (data.models ?? [])
            .map((m) => String(m.name ?? '').trim())
            .filter(Boolean);
          const preferred = settings.credentials.ollamaModel.trim();
          const ordered = preferred
            ? [preferred, ...names.filter((n) => n !== preferred)]
            : names;
          this.ollamaVisionModel = ordered.find((n) => modelSupportsVision('ollama', n)) ?? '';
          this.ollamaTextModel = ordered[0] ?? '';
        } catch {
          this.ollamaVisionModel = '';
          this.ollamaTextModel = '';
        }
      })(),
      (async () => {
        if (!orKey || !this.hasActiveOpenRouter(keys)) return;
        try {
          const keyRes = await this.fetchFn('https://openrouter.ai/api/v1/key', {
            method: 'GET',
            headers: { Authorization: `Bearer ${orKey}` },
            signal: AbortSignal.timeout(1800)
          });
          if (keyRes.status === 401 || keyRes.status === 403) {
            this.invalidOpenRouterKey = orKey;
            this.openrouterInvalidUntil = Date.now() + 30 * 60_000;
            return;
          }
          if (!keyRes.ok) return;
          const payload = (await keyRes.json()) as {
            data?: {
              is_free_tier?: boolean;
              free_model_daily_requests?: { remaining?: number };
            };
          };
          if (
            payload.data?.is_free_tier &&
            payload.data?.free_model_daily_requests?.remaining === 0
          ) {
            this.paidOpenRouterCooldownUntil = Date.now() + 5 * 60_000;
            this.openrouterFreeDailyCooldownUntil = Date.now() + 10 * 60_000;
          }
        } catch {
          // Ignore transient network check errors
        }
      })()
    ]);
  }

  public getRuntimeStatus(settings: AppSettings): OpenGptStatusInfo {
    const keys = this.keyResolver(settings);
    const hasOpenAiKey = this.hasActiveOpenAi(keys);
    const hasOpenRouterKey = this.hasActiveOpenRouter(keys);
    const groqModel =
      settings.credentials.groqModel.trim() || 'meta-llama/llama-4-scout-17b-16e-instruct';
    const hasGroqVision = this.hasActiveGroq(keys) && modelSupportsVision('groq', groqModel);

    if (hasOpenAiKey) {
      const model = settings.credentials.openaiModel.trim() || 'gpt-4.1-mini';
      return {
        activeTierLabel: `OpenAI Vision (${model})`,
        hasOpenAiKey: true,
        hasOpenRouterKey,
        visionActive: true,
        aiActive: true
      };
    }

    if (this.hasActiveGemini(keys)) {
      const model = settings.credentials.geminiModel.trim() || 'gemini-2.5-flash';
      return {
        activeTierLabel: `Gemini Vision (${model})`,
        hasOpenAiKey: false,
        hasOpenRouterKey,
        visionActive: true,
        aiActive: true
      };
    }

    const orDailyExhausted = Date.now() < this.openrouterFreeDailyCooldownUntil;
    const orPaidCooling = Date.now() < this.paidOpenRouterCooldownUntil;
    if (hasOpenRouterKey && !(orPaidCooling && orDailyExhausted)) {
      if (orPaidCooling) {
        return {
          activeTierLabel: 'OpenRouter Free Vision (Gemma-4 / VL)',
          hasOpenAiKey: false,
          hasOpenRouterKey: true,
          visionActive: true,
          aiActive: true
        };
      }
      const model = settings.credentials.openrouterModel.trim() || 'google/gemini-2.5-flash';
      const shortName = model
        .replace(/^(?:openai|google|anthropic|meta-llama)\//i, '')
        .toUpperCase();
      return {
        activeTierLabel: `${shortName} — قراءة بصرية AI مباشرة`,
        hasOpenAiKey: false,
        hasOpenRouterKey: true,
        visionActive: true,
        aiActive: true
      };
    }

    if (hasGroqVision) {
      return {
        activeTierLabel: `Groq Vision (${groqModel})`,
        hasOpenAiKey: false,
        hasOpenRouterKey,
        visionActive: true,
        aiActive: true
      };
    }

    if (this.ollamaVisionModel) {
      return {
        activeTierLabel: `Local AI Vision (${this.ollamaVisionModel})`,
        hasOpenAiKey: false,
        hasOpenRouterKey,
        visionActive: true,
        aiActive: true
      };
    }

    if (this.ollamaTextModel) {
      return {
        activeTierLabel: `Local AI (${this.ollamaTextModel}) + OCR`,
        hasOpenAiKey: false,
        hasOpenRouterKey,
        visionActive: false,
        aiActive: true,
        warningAr: 'يعمل بموديل Ollama النصي المحلي (أضف qwen2.5vl أو gemma3 للرؤية البصرية)'
      };
    }

    if (keys.openrouterKey && orDailyExhausted) {
      return {
        activeTierLabel: 'OpenRouter: انتهى الحدّ المجاني اليومي — وضع نصي مؤقت',
        hasOpenAiKey: false,
        hasOpenRouterKey: false,
        visionActive: false,
        aiActive: Date.now() >= this.pollinationsCooldownUntil,
        warningAr:
          'انتهت الـ 50 محاولة المجانية اليومية لـ OpenRouter — أضف مفتاح Gemini (AIza...) أو Groq مجانياً أو شغّل Ollama للرؤية البصرية AI'
      };
    }

    if (keys.geminiKey && !this.hasActiveGemini(keys)) {
      return {
        activeTierLabel: 'مفتاح Gemini غير صالح — يعمل بالوضع الاحتياطي',
        hasOpenAiKey: false,
        hasOpenRouterKey,
        visionActive: false,
        aiActive: Date.now() >= this.pollinationsCooldownUntil,
        warningAr: 'مفتاح Gemini الحالي أعاد خطأ صلاحية 400/403 — استبدله بمفتاح AIza... صحيح'
      };
    }

    return {
      activeTierLabel: 'Open GPT العام (نصي بدون رؤية AI)',
      hasOpenAiKey: false,
      hasOpenRouterKey: false,
      visionActive: false,
      aiActive: Date.now() >= this.pollinationsCooldownUntil,
      warningAr:
        'الرؤية البصرية AI تتطلب مفتاح Gemini/Groq/OpenRouter صالحاً أو Ollama محلياً — يعمل الآن بـ OCR + AI نصي'
    };
  }

  private hasActiveOpenRouter(keys: ResolvedOpenKeys): boolean {
    if (!keys.openrouterKey) return false;
    if (
      this.invalidOpenRouterKey === keys.openrouterKey &&
      Date.now() < this.openrouterInvalidUntil
    ) {
      return false;
    }
    return true;
  }

  private hasActiveGemini(keys: ResolvedOpenKeys): boolean {
    if (!keys.geminiKey) return false;
    return !(this.invalidGeminiKey === keys.geminiKey && Date.now() < this.geminiInvalidUntil);
  }

  private hasActiveOpenAi(keys: ResolvedOpenKeys): boolean {
    if (!keys.openaiKey) return false;
    return !(this.invalidOpenAiKey === keys.openaiKey && Date.now() < this.openaiInvalidUntil);
  }

  private hasActiveGroq(keys: ResolvedOpenKeys): boolean {
    if (!keys.groqKey) return false;
    return !(this.invalidGroqKey === keys.groqKey && Date.now() < this.groqInvalidUntil);
  }

  private buildOpenRouterBody(
    model: string,
    messages: unknown[],
    isVision = false
  ): Record<string, unknown> {
    const isFreeRouter = model === 'openrouter/free' || model.includes(':free');
    const supportsJsonObject = !isFreeRouter && /^(?:openai|google\/gemini)/i.test(model);
    const reasoning = model.includes('gemini-2.5')
      ? { effort: 'none' }
      : isFreeRouter
        ? { effort: 'none', exclude: true }
        : undefined;

    return {
      model,
      messages,
      ...(reasoning ? { reasoning } : {}),
      ...(supportsJsonObject ? { response_format: { type: 'json_object' } } : {}),
      provider: { sort: 'latency' },
      temperature: 0.15,
      max_tokens: isVision ? 210 : 300
    };
  }

  private getVisionFreeModels(): string[] {
    return Date.now() < this.gemma4FreeCooldownUntil
      ? ['openrouter/free', 'google/gemma-4-31b-it:free', 'nvidia/nemotron-3.5-super-vl:free']
      : [
          'google/gemma-4-26b-a4b-it:free',
          'openrouter/free',
          'google/gemma-4-31b-it:free',
          'nvidia/nemotron-3.5-super-vl:free'
        ];
  }

  /**
   * Free Vision routers sometimes dispatch onto lightweight VL models whose OCR (`original`)
   * and scene filtering are accurate, but whose Arabic wording needs polish.
   * Refine their Fusha localization through `fallbackProvider` while keeping the exact
   * Vision-extracted `original`, `kind`, and `speakerOriginal`.
   */
  private async refineVisionOutputIfNeeded(
    outcome: ChatEndpointOutcome,
    isVision: boolean,
    settings: AppSettings
  ): Promise<AiStructuredPayload | null> {
    const payload = outcome.payload;
    if (!payload) {
      return null;
    }

    const modelUsed = outcome.modelUsed ?? '';
    const isWeakArabicVlModel = /nemotron.*(?:nano|omni|super-vl)|liquid|dots/i.test(modelUsed);
    if (
      !isVision ||
      !payload.hasDialogue ||
      !isWeakArabicVlModel ||
      payload.original.trim().length < 3
    ) {
      return payload;
    }

    try {
      const speakerHint =
        payload.speakerOriginal?.trim() || payload.speaker?.trim() || null;
      const rawOriginal = payload.original.trim();
      const origLines = rawOriginal.split(/\r?\n/);
      const bodyToRefine =
        speakerHint &&
        origLines.length > 1 &&
        origLines[0].trim().replace(/:$/, '').toLowerCase() === speakerHint.toLowerCase()
          ? origLines.slice(1).join(' ').trim()
          : rawOriginal;
      const choiceTexts = payload.choices
        .map((c) => c.original?.trim() || c.arabic.trim())
        .filter(Boolean);
      const choicesHint = choiceTexts.length > 0 ? choiceTexts : undefined;
      const refinedPrompt = buildTextUserPrompt(
        bodyToRefine || rawOriginal,
        speakerHint,
        choicesHint
      );

      let refined: AiStructuredPayload | null = null;
      const refinerSysPrompt =
        'أنت مخرج تعريب ألعاب فيديو محترف. ترجم النص التالي إلى عربية فصحى طبيعية وأعد JSON فقط.';
      if (this.fallbackProvider instanceof QuickFreeProvider) {
        const keys = this.keyResolver(settings);
        if (this.hasActiveGemini(keys)) {
          refined = await this.tryGeminiDirectText(
            keys.geminiKey,
            settings.credentials.geminiModel,
            refinedPrompt,
            refinerSysPrompt
          );
        }
        if (!refined && (this.ollamaTextModel || this.ollamaVisionModel)) {
          refined = await this.tryOllamaLocal(
            [
              { role: 'system', content: refinerSysPrompt },
              { role: 'user', content: refinedPrompt }
            ],
            false,
            settings
          );
        }
        if (!refined) {
          refined = await this.tryPollinationsText(refinedPrompt, refinerSysPrompt);
        }
        // Only fall back to non-AI GTX if the VL output lacks usable Arabic prose
        const hasReadableArabic = /[\u0600-\u06FF]{5,}/.test(payload.arabic);
        if (!refined && !hasReadableArabic) {
          refined = await this.fallbackProvider.translateFromText(refinedPrompt, '', settings);
        }
      } else {
        refined = await this.fallbackProvider.translateFromText(refinedPrompt, '', settings);
      }

      if (refined && refined.hasDialogue && refined.arabic.trim().length > 0) {
        return {
          ...payload,
          speaker: refined.speaker ?? payload.speaker,
          arabic: refined.arabic,
          choices: refined.choices.length > 0 ? refined.choices : payload.choices
        };
      }
    } catch {
      // Preserve verified Vision output if offline text refiner fails
    }

    return payload;
  }

  private async tryPollinationsText(
    userPrompt: string,
    systemPrompt: string
  ): Promise<AiStructuredPayload | null> {
    if (Date.now() < this.pollinationsCooldownUntil) {
      return null;
    }
    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ];
    const outcome = await this.tryChatEndpoint({
      endpoint: 'https://text.pollinations.ai/openai',
      body: {
        model: 'openai-fast',
        messages,
        reasoning_effort: 'low',
        temperature: 0.2,
        max_tokens: 280
      },
      timeoutMs: 6500
    });
    if (outcome.payload) {
      return outcome.payload;
    }
    if (outcome.status === 402 || outcome.status === 429) {
      const retryMatch = outcome.errorBody?.match(/retry\s+after\s+(\d+)s/i);
      const waitSec = retryMatch ? Math.max(15, Number.parseInt(retryMatch[1], 10) + 2) : 46;
      this.pollinationsCooldownUntil = Date.now() + waitSec * 1000;
    }
    return null;
  }

  private async tryOpenRouterCascade(
    openrouterKey: string,
    preferredModelRaw: string,
    messages: unknown[],
    isVision: boolean,
    settings: AppSettings
  ): Promise<AiStructuredPayload | null> {
    if (this.cooledOpenRouterKey !== openrouterKey) {
      this.paidOpenRouterCooldownUntil = 0;
      this.gemma4FreeCooldownUntil = 0;
      this.openrouterFreeDailyCooldownUntil = 0;
      this.invalidOpenRouterKey = '';
      this.openrouterInvalidUntil = 0;
      this.cooledOpenRouterKey = openrouterKey;
    }

    if (
      this.invalidOpenRouterKey === openrouterKey &&
      Date.now() < this.openrouterInvalidUntil
    ) {
      return null;
    }

    const extraHeaders = {
      'HTTP-Referer': 'https://qalam-hud.local',
      'X-Title': 'Qalam Game Translator'
    };

    const preferredOrModel = preferredModelRaw.trim() || 'google/gemini-2.5-flash';
    // Skip gemini-2.5-flash-lite in Vision mode because it can enter JSON repetition loops on images
    const safePreferred =
      isVision &&
      (/flash-lite/i.test(preferredOrModel) ||
        !modelSupportsVision('openrouter', preferredOrModel))
        ? 'google/gemini-2.5-flash'
        : preferredOrModel;

    const isPreferredFree =
      safePreferred === 'openrouter/free' || safePreferred.includes(':free');

    const skipPaidForCooldown =
      Date.now() < this.paidOpenRouterCooldownUntil && !isPreferredFree;
    const isFreeDailyExhausted = Date.now() < this.openrouterFreeDailyCooldownUntil;

    if (skipPaidForCooldown && isFreeDailyExhausted) {
      return null;
    }

    const paidList = isVision
      ? [safePreferred, 'google/gemini-2.5-flash', 'openai/gpt-4o-mini']
      : [
          safePreferred,
          'google/gemini-2.5-flash',
          'google/gemini-2.5-flash-lite',
          'openai/gpt-4.1-mini'
        ];

    const candidateModels = skipPaidForCooldown
      ? isVision
        ? this.getVisionFreeModels()
        : ['openrouter/free']
      : Array.from(new Set(paidList));

    const triedModels = new Set<string>();
    for (const model of candidateModels) {
      if ((model === 'openrouter/free' || model.includes(':free')) && isFreeDailyExhausted) {
        continue;
      }
      triedModels.add(model);

      const outcome = await this.tryChatEndpoint({
        endpoint: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey: openrouterKey,
        extraHeaders,
        body: this.buildOpenRouterBody(model, messages, isVision),
        timeoutMs: isVision ? 6500 : 5500
      });

      if (outcome.payload) {
        return this.refineVisionOutputIfNeeded(outcome, isVision, settings);
      }

      if (outcome.status === 401 || outcome.status === 403) {
        this.invalidOpenRouterKey = openrouterKey;
        this.openrouterInvalidUntil = Date.now() + 30 * 60_000;
        break;
      }

      if (outcome.status === 429 && /free-models-per-day/i.test(outcome.errorBody ?? '')) {
        this.openrouterFreeDailyCooldownUntil = Date.now() + 10 * 60_000;
        if (model === 'openrouter/free' || model.includes(':free')) {
          break;
        }
      }

      if (outcome.status === 429 && model === 'google/gemma-4-26b-a4b-it:free') {
        this.gemma4FreeCooldownUntil = Date.now() + 60_000;
        continue;
      }

      if (outcome.status === 0 && model === 'openrouter/free') {
        this.openrouterFreeDailyCooldownUntil = Date.now() + 2 * 60_000;
        break;
      }

      if (outcome.status === 402) {
        this.paidOpenRouterCooldownUntil = Date.now() + 5 * 60_000;
        if (Date.now() < this.openrouterFreeDailyCooldownUntil) {
          break;
        }
        const freeFallbacks = isVision ? this.getVisionFreeModels() : ['openrouter/free'];
        for (const freeModel of freeFallbacks) {
          if (triedModels.has(freeModel)) {
            continue;
          }
          triedModels.add(freeModel);
          const freeOutcome = await this.tryChatEndpoint({
            endpoint: 'https://openrouter.ai/api/v1/chat/completions',
            apiKey: openrouterKey,
            extraHeaders,
            body: this.buildOpenRouterBody(freeModel, messages, isVision),
            timeoutMs: isVision ? 6500 : 5500
          });
          if (freeOutcome.payload) {
            return this.refineVisionOutputIfNeeded(freeOutcome, isVision, settings);
          }
          if (
            freeOutcome.status === 429 &&
            /free-models-per-day/i.test(freeOutcome.errorBody ?? '')
          ) {
            this.openrouterFreeDailyCooldownUntil = Date.now() + 10 * 60_000;
            break;
          }
          if (freeOutcome.status === 429 && freeModel === 'google/gemma-4-26b-a4b-it:free') {
            this.gemma4FreeCooldownUntil = Date.now() + 60_000;
          }
        }
        break;
      }
    }

    return null;
  }

  public supportsVision(settings: AppSettings): boolean {
    const keys = this.keyResolver(settings);
    const groqModel =
      settings.credentials.groqModel.trim() || 'meta-llama/llama-4-scout-17b-16e-instruct';
    const orVisionActive =
      this.hasActiveOpenRouter(keys) &&
      !(
        Date.now() < this.paidOpenRouterCooldownUntil &&
        Date.now() < this.openrouterFreeDailyCooldownUntil
      );
    return Boolean(
      orVisionActive ||
        this.hasActiveOpenAi(keys) ||
        this.hasActiveGemini(keys) ||
        (this.hasActiveGroq(keys) && modelSupportsVision('groq', groqModel)) ||
        Boolean(this.ollamaVisionModel)
    );
  }

  public isConfigured(): boolean {
    return true;
  }

  private async tryOllamaLocal(
    messages: unknown[],
    isVision: boolean,
    settings: AppSettings
  ): Promise<AiStructuredPayload | null> {
    if (this.fetchFn !== fetch) {
      return null;
    }
    await this.warmLocalDiscovery(settings);
    const model = isVision
      ? this.ollamaVisionModel
      : this.ollamaTextModel || this.ollamaVisionModel;
    if (!model) {
      return null;
    }
    const baseUrl = (settings.credentials.ollamaBaseUrl.trim() || 'http://127.0.0.1:11434').replace(
      /\/+$/,
      ''
    );
    const outcome = await this.tryChatEndpoint({
      endpoint: `${baseUrl}/v1/chat/completions`,
      body: {
        model,
        messages,
        temperature: isVision ? 0.15 : 0.22,
        max_tokens: isVision ? 230 : 300
      },
      timeoutMs: isVision ? 7500 : 5500
    });
    return outcome.payload;
  }

  private async callGeminiDirect(
    geminiKey: string,
    modelRaw: string,
    parts: Array<Record<string, unknown>>,
    systemPrompt: string,
    temperature: number,
    timeoutMs: number
  ): Promise<AiStructuredPayload | null> {
    const model = modelRaw.trim() || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(geminiKey)}`;

    try {
      const response = await this.fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature,
            responseMimeType: 'application/json'
          }
        }),
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!response.ok) {
        if (response.status === 400 || response.status === 401 || response.status === 403) {
          this.invalidGeminiKey = geminiKey;
          this.geminiInvalidUntil = Date.now() + 30 * 60_000;
        }
        return null;
      }
      const data = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text =
        data.candidates?.[0]?.content?.parts
          ?.map((p) => p.text ?? '')
          .join('\n')
          .trim() ?? '';
      if (!text) return null;
      const parsed = parseAiStructuredResponse(text);
      if (!parsed.hasDialogue || parsed.arabic.trim().length > 0 || parsed.choices.length > 0) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  private async tryGeminiDirectVision(
    geminiKey: string,
    modelRaw: string,
    imageBase64: string,
    mimeType: 'image/jpeg' | 'image/png',
    systemPrompt: string
  ): Promise<AiStructuredPayload | null> {
    return this.callGeminiDirect(
      geminiKey,
      modelRaw,
      [
        { inlineData: { mimeType, data: imageBase64 } },
        {
          text: 'اقرأ الحوار الواضح الظاهر في صورة اللعبة فقط وترجمه تعريباً طبيعياً بدون أي هلوسة أو تخمين، وأخرج JSON صالحاً فقط.'
        }
      ],
      systemPrompt,
      0.15,
      7500
    );
  }

  private async tryGeminiDirectText(
    geminiKey: string,
    modelRaw: string,
    userPrompt: string,
    systemPrompt: string
  ): Promise<AiStructuredPayload | null> {
    return this.callGeminiDirect(
      geminiKey,
      modelRaw,
      [{ text: userPrompt }],
      systemPrompt,
      0.22,
      6500
    );
  }

  public async translateFromVision(
    imageBase64: string,
    systemPrompt: string,
    settings: AppSettings,
    mimeType: 'image/jpeg' | 'image/png' = 'image/png'
  ): Promise<AiStructuredPayload> {
    const keys = this.keyResolver(settings);
    const messages = [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'اقرأ الحوار الواضح الظاهر في صورة اللعبة فقط وترجمه تعريباً طبيعياً بدون هلوسة أو تخمين، وأعد JSON صالحاً فقط.'
          },
          {
            type: 'image_url',
            image_url: {
              url: `data:${mimeType};base64,${imageBase64}`,
              detail: 'high'
            }
          }
        ]
      }
    ];

    // Tier 1: Direct OpenAI GPT Vision
    if (this.hasActiveOpenAi(keys)) {
      const openAiModel = settings.credentials.openaiModel.trim() || 'gpt-4.1-mini';
      const directOutcome = await this.tryChatEndpoint({
        endpoint: 'https://api.openai.com/v1/chat/completions',
        apiKey: keys.openaiKey,
        body: {
          model: openAiModel,
          messages,
          temperature: 0.15,
          max_tokens: 240,
          response_format: { type: 'json_object' }
        },
        timeoutMs: 7000
      });
      if (directOutcome.payload) {
        return directOutcome.payload;
      }
      if (directOutcome.status === 401 || directOutcome.status === 403) {
        this.invalidOpenAiKey = keys.openaiKey;
        this.openaiInvalidUntil = Date.now() + 30 * 60_000;
      }
    }

    // Tier 2: Direct Google Gemini Vision
    if (this.hasActiveGemini(keys)) {
      const gemPayload = await this.tryGeminiDirectVision(
        keys.geminiKey,
        settings.credentials.geminiModel,
        imageBase64,
        mimeType,
        systemPrompt
      );
      if (gemPayload) {
        return gemPayload;
      }
    }

    // Tier 3: Sub-Second OpenRouter Vision (`gemini-2.5-flash` -> `gpt-4o-mini` -> `gemma-4` / `openrouter/free`)
    if (this.hasActiveOpenRouter(keys)) {
      const orPayload = await this.tryOpenRouterCascade(
        keys.openrouterKey,
        settings.credentials.openrouterModel,
        messages,
        true,
        settings
      );
      if (orPayload) {
        return orPayload;
      }
    }

    // Tier 4: Direct Groq Llama-4 Vision
    const groqModel =
      settings.credentials.groqModel.trim() || 'meta-llama/llama-4-scout-17b-16e-instruct';
    if (this.hasActiveGroq(keys) && modelSupportsVision('groq', groqModel)) {
      const groqOutcome = await this.tryChatEndpoint({
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: keys.groqKey,
        body: {
          model: groqModel,
          messages,
          temperature: 0.15,
          max_tokens: 220
        },
        timeoutMs: 6500
      });
      if (groqOutcome.payload) {
        return groqOutcome.payload;
      }
      if (groqOutcome.status === 401 || groqOutcome.status === 403) {
        this.invalidGroqKey = keys.groqKey;
        this.groqInvalidUntil = Date.now() + 30 * 60_000;
      }
    }

    // Tier 5: Local Ollama AI Vision (e.g. gemma3, gemma4, qwen2.5vl, llama3.2-vision, minicpm-v)
    const ollamaVisionPayload = await this.tryOllamaLocal(messages, true, settings);
    if (ollamaVisionPayload) {
      return ollamaVisionPayload;
    }

    throw new AppError(
      'All configured AI Vision endpoints failed or exceeded credit/rate limits',
      'VISION_PROVIDER_UNAVAILABLE',
      'تعذّرت القراءة البصرية بالذكاء الاصطناعي — تحقّق من الاتصال أو رصيد وحدّ مفتاح API'
    );
  }

  public async translateFromText(
    userPrompt: string,
    systemPrompt: string,
    settings: AppSettings
  ): Promise<AiStructuredPayload> {
    const keys = this.keyResolver(settings);
    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ];

    // Tier 1: Direct OpenAI GPT
    if (this.hasActiveOpenAi(keys)) {
      const openAiModel = settings.credentials.openaiModel.trim() || 'gpt-4.1-mini';
      const directOutcome = await this.tryChatEndpoint({
        endpoint: 'https://api.openai.com/v1/chat/completions',
        apiKey: keys.openaiKey,
        body: {
          model: openAiModel,
          messages,
          temperature: 0.25,
          max_tokens: 300,
          response_format: { type: 'json_object' }
        },
        timeoutMs: 6500
      });
      if (directOutcome.payload) {
        return directOutcome.payload;
      }
      if (directOutcome.status === 401 || directOutcome.status === 403) {
        this.invalidOpenAiKey = keys.openaiKey;
        this.openaiInvalidUntil = Date.now() + 30 * 60_000;
      }
    }

    // Tier 1.5: Direct Google Gemini AI
    if (this.hasActiveGemini(keys)) {
      const gemPayload = await this.tryGeminiDirectText(
        keys.geminiKey,
        settings.credentials.geminiModel,
        userPrompt,
        systemPrompt
      );
      if (gemPayload) {
        return gemPayload;
      }
    }

    // Tier 2: Sub-Second OpenRouter Cascade with instant 402 credit-limit failover
    if (this.hasActiveOpenRouter(keys)) {
      const orPayload = await this.tryOpenRouterCascade(
        keys.openrouterKey,
        settings.credentials.openrouterModel,
        messages,
        false,
        settings
      );
      if (orPayload) {
        return orPayload;
      }
    }

    // Tier 2.5: Direct Groq / DeepSeek Open Keys if present cleanly before local/public
    if (this.hasActiveGroq(keys)) {
      const groqModel =
        settings.credentials.groqModel.trim() || 'meta-llama/llama-4-scout-17b-16e-instruct';
      const groqOutcome = await this.tryChatEndpoint({
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: keys.groqKey,
        body: {
          model: groqModel,
          messages,
          temperature: 0.25,
          max_tokens: 300
        },
        timeoutMs: 5500
      });
      if (groqOutcome.payload) {
        return groqOutcome.payload;
      }
      if (groqOutcome.status === 401 || groqOutcome.status === 403) {
        this.invalidGroqKey = keys.groqKey;
        this.groqInvalidUntil = Date.now() + 30 * 60_000;
      }
    }

    if (keys.deepseekKey) {
      const dsModel = settings.credentials.deepseekModel.trim() || 'deepseek-chat';
      const dsOutcome = await this.tryChatEndpoint({
        endpoint: 'https://api.deepseek.com/chat/completions',
        apiKey: keys.deepseekKey,
        body: {
          model: dsModel,
          messages,
          temperature: 0.25,
          max_tokens: 300,
          response_format: { type: 'json_object' }
        },
        timeoutMs: 6500
      });
      if (dsOutcome.payload) {
        return dsOutcome.payload;
      }
    }

    // Tier 2.8: Local Ollama AI LLM when running locally on PC
    const ollamaTextPayload = await this.tryOllamaLocal(messages, false, settings);
    if (ollamaTextPayload) {
      return ollamaTextPayload;
    }

    // Tier 3: Public Keyless Open GPT (`openai-fast`, throttled to avoid 402 storms)
    const publicPayload = await this.tryPollinationsText(userPrompt, systemPrompt);
    if (publicPayload) {
      return publicPayload;
    }

    // Tier 4: Emergency safety net so live gameplay never halts (marked so memory isn't polluted)
    const emergencyPayload = await this.fallbackProvider.translateFromText(
      userPrompt,
      systemPrompt,
      settings
    );
    return {
      ...emergencyPayload,
      isFallback: true
    };
  }

  private async tryChatEndpoint(params: {
    endpoint: string;
    apiKey?: string;
    extraHeaders?: Record<string, string>;
    body: Record<string, unknown>;
    timeoutMs: number;
  }): Promise<ChatEndpointOutcome> {
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(params.extraHeaders ?? {})
      };
      if (params.apiKey) {
        headers['Authorization'] = `Bearer ${params.apiKey}`;
      }

      const response = await this.fetchFn(params.endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(params.body),
        signal: AbortSignal.timeout(params.timeoutMs)
      });

      if (!response.ok) {
        const errorBody = await response.text().catch(() => '');
        return { payload: null, status: response.status, errorBody };
      }

      const data = (await response.json()) as ChatCompletionEnvelope;
      const content = data.choices?.[0]?.message?.content?.trim() ?? '';
      if (!content) {
        return { payload: null, status: response.status };
      }

      const parsed = parseAiStructuredResponse(content);
      if (
        !parsed.hasDialogue ||
        parsed.arabic.trim().length > 0 ||
        parsed.choices.length > 0
      ) {
        return { payload: parsed, status: response.status, modelUsed: data.model };
      }
      return { payload: null, status: response.status };
    } catch {
      return { payload: null, status: 0 };
    }
  }
}
