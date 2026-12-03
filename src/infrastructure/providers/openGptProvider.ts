import { AppError, type AiTranslatorPort } from '../../application/ports';
import { buildTextUserPrompt } from '../../domain/promptBuilder';
import type { AiStructuredPayload } from '../../shared/schemas';
import type { AppSettings, OpenGptStatusInfo } from '../../shared/types';
import { EndpointCircuitBreaker } from './circuitBreaker';
import { callGeminiGenerateContent } from './geminiClient';
import { OllamaClient } from './ollamaClient';
import { executeChatCompletion, type ChatEndpointOutcome } from './openaiCompatEndpoint';
import { modelSupportsVision } from './openaiCompatProvider';
import {
  resolveOllamaEndpointAndModel,
  resolveRuntimeOpenKeys,
  type ResolvedOpenKeys
} from './openKeysResolver';
import {
  executeOpenRouterCascade,
  mergeRefinedTranslation,
  OPENROUTER_TIMINGS
} from './openRouterCascade';
import { QuickFreeProvider } from './quickFreeProvider';

export interface OpenGptProviderOptions {
  keyResolver?: (settings: AppSettings) => ResolvedOpenKeys;
  fallbackProvider?: AiTranslatorPort;
  fetchImpl?: typeof fetch;
}

const VISION_USER_PROMPT =
  'اقرأ الحوار الواضح الظاهر في صورة اللعبة فقط وترجمه تعريباً طبيعياً بدون هلوسة أو تخمين، وأعد JSON صالحاً فقط.';

/**
 * Unified AI Vision & Localization Router (`open_gpt`).
 * Coordinates direct keys (OpenAI, Gemini, OpenRouter, Groq, DeepSeek), local Ollama,
 * keyless Pollinations LLM, and emergency fallback behind an EndpointCircuitBreaker.
 */
export class OpenGptProvider implements AiTranslatorPort {
  public readonly id = 'open_gpt' as const;
  private readonly keyResolver: (settings: AppSettings) => ResolvedOpenKeys;
  private readonly fallbackProvider: AiTranslatorPort;
  private readonly hasCustomFallback: boolean;
  private readonly fetchFn: typeof fetch;
  private readonly breaker = new EndpointCircuitBreaker();
  private readonly ollama = new OllamaClient();

  constructor(options: OpenGptProviderOptions = {}) {
    this.keyResolver = options.keyResolver ?? resolveRuntimeOpenKeys;
    this.hasCustomFallback = Boolean(options.fallbackProvider);
    this.fallbackProvider =
      options.fallbackProvider ?? new QuickFreeProvider({ fetchImpl: options.fetchImpl });
    this.fetchFn = options.fetchImpl ?? fetch;
  }

  public isConfigured(): boolean {
    return true;
  }

  public resetCooldowns(): void {
    this.breaker.reset();
    this.ollama.clearCache();
  }

  public async warmLocalDiscovery(settings: AppSettings): Promise<void> {
    if (this.fetchFn !== fetch) return;

    const keys = this.keyResolver(settings);
    await Promise.all([
      this.ollama.discover(settings, this.fetchFn),
      this.preflightOpenRouterQuota(keys)
    ]);
  }

  private async preflightOpenRouterQuota(keys: ResolvedOpenKeys): Promise<void> {
    const key = keys.openrouterKey;
    if (!key || !this.isCloudActive('openrouter:key', key)) return;

    try {
      const res = await this.fetchFn('https://openrouter.ai/api/v1/key', {
        method: 'GET',
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(1800)
      });
      if (res.status === 401 || res.status === 403) {
        this.breaker.trip('openrouter:key', OPENROUTER_TIMINGS.KEY_INVALID_MS, key);
        return;
      }
      if (!res.ok) return;
      const body = (await res.json()) as {
        data?: { is_free_tier?: boolean; free_model_daily_requests?: { remaining?: number } };
      };
      if (body.data?.is_free_tier && body.data?.free_model_daily_requests?.remaining === 0) {
        this.breaker.trip('openrouter:paid', OPENROUTER_TIMINGS.PAID_COOLDOWN_MS, key);
        this.breaker.trip('openrouter:free_daily', OPENROUTER_TIMINGS.DAILY_QUOTA_COOLDOWN_MS, key);
      }
    } catch {
      // Ignore transient preflight failure
    }
  }

  private isCloudActive(slot: string, keyValue: string): boolean {
    return Boolean(keyValue) && !this.breaker.isOpen(slot, keyValue);
  }

  private isOpenRouterVisionReady(keys: ResolvedOpenKeys): boolean {
    if (!this.isCloudActive('openrouter:key', keys.openrouterKey)) return false;
    return !(
      this.breaker.isOpen('openrouter:paid', keys.openrouterKey) &&
      this.breaker.isOpen('openrouter:free_daily', keys.openrouterKey)
    );
  }

  public supportsVision(settings: AppSettings): boolean {
    const keys = this.keyResolver(settings);
    const groqModel =
      settings.credentials.groqModel.trim() || 'meta-llama/llama-4-scout-17b-16e-instruct';
    const ollamaKey = keys.ollamaKey ?? '';
    const ollamaCloudModel = resolveOllamaEndpointAndModel(settings, ollamaKey).model;
    return Boolean(
      this.isOpenRouterVisionReady(keys) ||
        this.isCloudActive('openai', keys.openaiKey) ||
        this.isCloudActive('gemini', keys.geminiKey) ||
        (this.isCloudActive('groq', keys.groqKey) && modelSupportsVision('groq', groqModel)) ||
        (this.isCloudActive('ollama:cloud', ollamaKey) &&
          modelSupportsVision('ollama', ollamaCloudModel)) ||
        Boolean(this.ollama.visionModel)
    );
  }

  public getRuntimeStatus(settings: AppSettings): OpenGptStatusInfo {
    const keys = this.keyResolver(settings);
    const hasOpenRouterKey = this.isCloudActive('openrouter:key', keys.openrouterKey);
    const groqModel =
      settings.credentials.groqModel.trim() || 'meta-llama/llama-4-scout-17b-16e-instruct';
    const hasGroqVision =
      this.isCloudActive('groq', keys.groqKey) && modelSupportsVision('groq', groqModel);
    const ollamaKey = keys.ollamaKey ?? '';
    const ollamaCloud = resolveOllamaEndpointAndModel(settings, ollamaKey);
    const hasOllamaCloudVision =
      this.isCloudActive('ollama:cloud', ollamaKey) &&
      modelSupportsVision('ollama', ollamaCloud.model);

    if (this.isCloudActive('openai', keys.openaiKey)) {
      return {
        activeTierLabel: `OpenAI Vision (${settings.credentials.openaiModel.trim() || 'gpt-4.1-mini'})`,
        hasOpenAiKey: true,
        hasOpenRouterKey,
        visionActive: true,
        aiActive: true
      };
    }
    if (this.isCloudActive('gemini', keys.geminiKey)) {
      return {
        activeTierLabel: `Gemini Vision (${settings.credentials.geminiModel.trim() || 'gemini-2.5-flash'})`,
        hasOpenAiKey: false,
        hasOpenRouterKey,
        visionActive: true,
        aiActive: true
      };
    }
    if (this.isOpenRouterVisionReady(keys)) {
      const paidCooling = this.breaker.isOpen('openrouter:paid', keys.openrouterKey);
      const model = settings.credentials.openrouterModel.trim() || 'google/gemini-2.5-flash';
      const shortName = model
        .replace(/^(?:openai|google|anthropic|meta-llama)\//i, '')
        .toUpperCase();
      return {
        activeTierLabel: paidCooling
          ? 'OpenRouter Free Vision (Gemma-4 / VL)'
          : `${shortName} — قراءة بصرية AI مباشرة`,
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
    if (hasOllamaCloudVision) {
      return {
        activeTierLabel: `Ollama Cloud Vision (${ollamaCloud.model})`,
        hasOpenAiKey: false,
        hasOpenRouterKey,
        visionActive: true,
        aiActive: true
      };
    }
    if (this.ollama.visionModel) {
      return {
        activeTierLabel: `Local AI Vision (${this.ollama.visionModel})`,
        hasOpenAiKey: false,
        hasOpenRouterKey,
        visionActive: true,
        aiActive: true
      };
    }

    const pollinationsReady = !this.breaker.isOpen('pollinations');
    if (this.ollama.textModel) {
      return {
        activeTierLabel: `Local AI (${this.ollama.textModel}) + OCR`,
        hasOpenAiKey: false,
        hasOpenRouterKey,
        visionActive: false,
        aiActive: true,
        warningAr: 'يعمل بموديل Ollama النصي المحلي (أضف qwen2.5vl أو gemma3 للرؤية البصرية)'
      };
    }
    if (keys.openrouterKey && this.breaker.isOpen('openrouter:free_daily', keys.openrouterKey)) {
      return {
        activeTierLabel: 'OpenRouter: انتهى الحدّ المجاني اليومي — وضع نصي مؤقت',
        hasOpenAiKey: false,
        hasOpenRouterKey: false,
        visionActive: false,
        aiActive: pollinationsReady,
        warningAr:
          'انتهت الـ 50 محاولة المجانية اليومية لـ OpenRouter — أضف مفتاح Gemini (AIza...) أو Groq مجانياً أو شغّل Ollama للرؤية البصرية AI'
      };
    }
    if (keys.geminiKey && !this.isCloudActive('gemini', keys.geminiKey)) {
      return {
        activeTierLabel: 'مفتاح Gemini غير صالح — يعمل بالوضع الاحتياطي',
        hasOpenAiKey: false,
        hasOpenRouterKey,
        visionActive: false,
        aiActive: pollinationsReady,
        warningAr: 'مفتاح Gemini الحالي أعاد خطأ صلاحية 400/403 — استبدله بمفتاح AIza... صحيح'
      };
    }

    return {
      activeTierLabel: 'Open GPT العام (نصي بدون رؤية AI)',
      hasOpenAiKey: false,
      hasOpenRouterKey: false,
      visionActive: false,
      aiActive: pollinationsReady,
      warningAr:
        'الرؤية البصرية AI تتطلب مفتاح Gemini/Groq/OpenRouter صالحاً أو Ollama محلياً — يعمل الآن بـ OCR + AI نصي'
    };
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
          { type: 'text', text: VISION_USER_PROMPT },
          {
            type: 'image_url',
            image_url: { url: `data:${mimeType};base64,${imageBase64}`, detail: 'high' }
          }
        ]
      }
    ];

    if (this.isCloudActive('openai', keys.openaiKey)) {
      const res = await this.callOpenAiCompat(
        'openai',
        'https://api.openai.com/v1/chat/completions',
        keys.openaiKey,
        settings.credentials.openaiModel.trim() || 'gpt-4.1-mini',
        messages,
        { temperature: 0.15, maxTokens: 700, jsonObject: true, timeoutMs: 7000 }
      );
      if (res) return res;
    }

    if (this.isCloudActive('gemini', keys.geminiKey)) {
      const gem = await this.callGemini(
        keys.geminiKey,
        settings.credentials.geminiModel,
        systemPrompt,
        [{ inlineData: { mimeType, data: imageBase64 } }, { text: VISION_USER_PROMPT }],
        0.15,
        7500
      );
      if (gem) return gem;
    }

    if (this.isCloudActive('openrouter:key', keys.openrouterKey)) {
      const outcome = await executeOpenRouterCascade({
        apiKey: keys.openrouterKey,
        preferredModelRaw: settings.credentials.openrouterModel,
        messages,
        isVision: true,
        breaker: this.breaker,
        fetchImpl: this.fetchFn
      });
      if (outcome?.payload) {
        return this.refineWeakVisionIfNeeded(outcome, true, settings);
      }
    }

    const groqModel =
      settings.credentials.groqModel.trim() || 'meta-llama/llama-4-scout-17b-16e-instruct';
    if (this.isCloudActive('groq', keys.groqKey) && modelSupportsVision('groq', groqModel)) {
      const res = await this.callOpenAiCompat(
        'groq',
        'https://api.groq.com/openai/v1/chat/completions',
        keys.groqKey,
        groqModel,
        messages,
        { temperature: 0.15, maxTokens: 680, jsonObject: false, timeoutMs: 6500 }
      );
      if (res) return res;
    }

    const ollamaKey = keys.ollamaKey ?? '';
    const ollamaCloud = resolveOllamaEndpointAndModel(settings, ollamaKey);
    if (
      this.isCloudActive('ollama:cloud', ollamaKey) &&
      modelSupportsVision('ollama', ollamaCloud.model)
    ) {
      const res = await this.callOpenAiCompat(
        'ollama:cloud',
        ollamaCloud.endpoint,
        ollamaKey,
        ollamaCloud.model,
        messages,
        {
          temperature: 0.15,
          maxTokens: 720,
          jsonObject: true,
          timeoutMs: 8000,
          reasoningEffort: 'none'
        }
      );
      if (res) return res;
    }

    const ollamaPayload = await this.tryOllamaLocal(messages, true, settings);
    if (ollamaPayload) return ollamaPayload;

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

    if (this.isCloudActive('openai', keys.openaiKey)) {
      const res = await this.callOpenAiCompat(
        'openai',
        'https://api.openai.com/v1/chat/completions',
        keys.openaiKey,
        settings.credentials.openaiModel.trim() || 'gpt-4.1-mini',
        messages,
        { temperature: 0.25, maxTokens: 820, jsonObject: true, timeoutMs: 6500 }
      );
      if (res) return res;
    }

    if (this.isCloudActive('gemini', keys.geminiKey)) {
      const gem = await this.callGemini(
        keys.geminiKey,
        settings.credentials.geminiModel,
        systemPrompt,
        [{ text: userPrompt }],
        0.22,
        6500
      );
      if (gem) return gem;
    }

    if (this.isCloudActive('openrouter:key', keys.openrouterKey)) {
      const outcome = await executeOpenRouterCascade({
        apiKey: keys.openrouterKey,
        preferredModelRaw: settings.credentials.openrouterModel,
        messages,
        isVision: false,
        breaker: this.breaker,
        fetchImpl: this.fetchFn
      });
      if (outcome?.payload) {
        return outcome.payload;
      }
    }

    if (this.isCloudActive('groq', keys.groqKey)) {
      const res = await this.callOpenAiCompat(
        'groq',
        'https://api.groq.com/openai/v1/chat/completions',
        keys.groqKey,
        settings.credentials.groqModel.trim() || 'meta-llama/llama-4-scout-17b-16e-instruct',
        messages,
        { temperature: 0.25, maxTokens: 820, jsonObject: false, timeoutMs: 5500 }
      );
      if (res) return res;
    }

    if (keys.deepseekKey) {
      const res = await this.callOpenAiCompat(
        'deepseek',
        'https://api.deepseek.com/chat/completions',
        keys.deepseekKey,
        settings.credentials.deepseekModel.trim() || 'deepseek-chat',
        messages,
        { temperature: 0.25, maxTokens: 820, jsonObject: true, timeoutMs: 6500 }
      );
      if (res) return res;
    }

    const ollamaKey = keys.ollamaKey ?? '';
    if (this.isCloudActive('ollama:cloud', ollamaKey)) {
      const ollamaCloud = resolveOllamaEndpointAndModel(settings, ollamaKey);
      const res = await this.callOpenAiCompat(
        'ollama:cloud',
        ollamaCloud.endpoint,
        ollamaKey,
        ollamaCloud.model,
        messages,
        {
          temperature: 0.22,
          maxTokens: 850,
          jsonObject: true,
          timeoutMs: 7500,
          reasoningEffort: 'none'
        }
      );
      if (res) return res;
    }

    const ollamaPayload = await this.tryOllamaLocal(messages, false, settings);
    if (ollamaPayload) return ollamaPayload;

    const publicPayload = await this.tryPollinationsText(userPrompt, systemPrompt);
    if (publicPayload) return publicPayload;

    const emergencyPayload = await this.fallbackProvider.translateFromText(
      userPrompt,
      systemPrompt,
      settings
    );
    return { ...emergencyPayload, isFallback: true };
  }

  /**
   * Direct connectivity check used by "تجربة الآن": verifies user-entered keys strictly
   * without silently masquerading a bad key behind free fallback mirrors.
   */
  public async testConnection(
    userPrompt: string,
    systemPrompt: string,
    settings: AppSettings
  ): Promise<AiStructuredPayload> {
    this.resetCooldowns();
    const keys = this.keyResolver(settings);
    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ];

    const hasAnyCloudKey = Boolean(
      keys.openaiKey ||
        keys.geminiKey ||
        keys.openrouterKey ||
        keys.groqKey ||
        keys.deepseekKey ||
        keys.ollamaKey
    );

    if (!hasAnyCloudKey) {
      return this.translateFromText(userPrompt, systemPrompt, settings);
    }

    if (keys.openaiKey) {
      const res = await this.callOpenAiCompat(
        'openai',
        'https://api.openai.com/v1/chat/completions',
        keys.openaiKey,
        settings.credentials.openaiModel.trim() || 'gpt-4.1-mini',
        messages,
        { temperature: 0.25, maxTokens: 400, jsonObject: true, timeoutMs: 7000 }
      );
      if (res) return res;
      throw new AppError(
        'OpenAI key verification failed',
        'KEY_TEST_FAILED',
        'تعذر التحقق من مفتاح OpenAI — تأكد أن المفتاح صحيح وفيه رصيد صالح'
      );
    }

    if (keys.geminiKey) {
      const gem = await callGeminiGenerateContent({
        apiKey: keys.geminiKey,
        model: settings.credentials.geminiModel,
        systemPrompt,
        parts: [{ text: userPrompt }],
        temperature: 0.22,
        timeoutMs: 7500,
        fetchImpl: this.fetchFn
      });
      if (gem.payload) return gem.payload;
      throw new AppError(
        gem.errorMessage ?? `Gemini HTTP ${gem.status}`,
        'KEY_TEST_FAILED',
        gem.status === 400 || gem.status === 401 || gem.status === 403
          ? 'مفتاح Google Gemini غير صالح أو منتهي الصلاحية — تأكد من نسخه كاملاً'
          : gem.status === 429
            ? 'تم تجاوز الحد المجاني المؤقت لمفتاح Gemini — انتظر دقيقة ثم أعد المحاولة'
            : 'تعذر الاتصال بخدمة Gemini — تأكد من الإنترنت وصحة المفتاح'
      );
    }

    if (keys.openrouterKey) {
      const outcome = await executeOpenRouterCascade({
        apiKey: keys.openrouterKey,
        preferredModelRaw: settings.credentials.openrouterModel,
        messages,
        isVision: false,
        breaker: this.breaker,
        fetchImpl: this.fetchFn
      });
      if (outcome?.payload) return outcome.payload;
      throw new AppError(
        'OpenRouter key verification failed',
        'KEY_TEST_FAILED',
        'تعذر التحقق من مفتاح OpenRouter — تأكد من صحة المفتاح أو رصيده'
      );
    }

    if (keys.groqKey) {
      const res = await this.callOpenAiCompat(
        'groq',
        'https://api.groq.com/openai/v1/chat/completions',
        keys.groqKey,
        settings.credentials.groqModel.trim() || 'meta-llama/llama-4-scout-17b-16e-instruct',
        messages,
        { temperature: 0.25, maxTokens: 400, jsonObject: false, timeoutMs: 6500 }
      );
      if (res) return res;
      throw new AppError(
        'Groq key verification failed',
        'KEY_TEST_FAILED',
        'مفتاح Groq غير صالح أو تعذر الوصول للخدمة — تأكد من المفتاح والإنترنت'
      );
    }

    if (keys.deepseekKey) {
      const res = await this.callOpenAiCompat(
        'deepseek',
        'https://api.deepseek.com/chat/completions',
        keys.deepseekKey,
        settings.credentials.deepseekModel.trim() || 'deepseek-chat',
        messages,
        { temperature: 0.25, maxTokens: 400, jsonObject: true, timeoutMs: 7000 }
      );
      if (res) return res;
      throw new AppError(
        'DeepSeek key verification failed',
        'KEY_TEST_FAILED',
        'تعذر التحقق من مفتاح DeepSeek — تأكد من المفتاح والرصيد'
      );
    }

    const ollamaKey = keys.ollamaKey ?? '';
    const ollamaCloud = resolveOllamaEndpointAndModel(settings, ollamaKey);
    const res = await this.callOpenAiCompat(
      'ollama:cloud',
      ollamaCloud.endpoint,
      ollamaKey,
      ollamaCloud.model,
      messages,
      {
        temperature: 0.22,
        maxTokens: 400,
        jsonObject: true,
        timeoutMs: 8000,
        reasoningEffort: 'none'
      }
    );
    if (res) return res;
    throw new AppError(
      'Ollama Cloud key verification failed',
      'KEY_TEST_FAILED',
      'تعذر التحقق من مفتاح Ollama Cloud — تأكد من المفتاح واسم الموديل'
    );
  }

  private async callGemini(
    apiKey: string,
    model: string,
    systemPrompt: string,
    parts: Array<Record<string, unknown>>,
    temperature: number,
    timeoutMs: number
  ): Promise<AiStructuredPayload | null> {
    const res = await callGeminiGenerateContent({
      apiKey,
      model,
      systemPrompt,
      parts,
      temperature,
      timeoutMs,
      fetchImpl: this.fetchFn
    });
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      this.breaker.trip('gemini', OPENROUTER_TIMINGS.KEY_INVALID_MS, apiKey);
    }
    return res.payload;
  }

  private async callOpenAiCompat(
    slot: string,
    endpoint: string,
    apiKey: string,
    model: string,
    messages: unknown[],
    opts: {
      temperature: number;
      maxTokens: number;
      jsonObject: boolean;
      timeoutMs: number;
      reasoningEffort?: 'none';
    }
  ): Promise<AiStructuredPayload | null> {
    const outcome = await executeChatCompletion({
      endpoint,
      apiKey,
      body: {
        model,
        messages,
        temperature: opts.temperature,
        max_tokens: opts.maxTokens,
        ...(opts.jsonObject ? { response_format: { type: 'json_object' } } : {}),
        ...(opts.reasoningEffort ? { reasoning_effort: opts.reasoningEffort } : {})
      },
      timeoutMs: opts.timeoutMs,
      fetchImpl: this.fetchFn
    });
    if (outcome.payload) return outcome.payload;
    if (outcome.status === 401 || outcome.status === 403) {
      this.breaker.trip(slot, OPENROUTER_TIMINGS.KEY_INVALID_MS, apiKey);
    }
    return null;
  }

  private async tryOllamaLocal(
    messages: unknown[],
    isVision: boolean,
    settings: AppSettings
  ): Promise<AiStructuredPayload | null> {
    if (this.fetchFn !== fetch) return null;
    await this.ollama.discover(settings, this.fetchFn);
    const model = isVision
      ? this.ollama.visionModel
      : this.ollama.textModel || this.ollama.visionModel;
    if (!model) return null;

    const outcome = await executeChatCompletion({
      endpoint: `${this.ollama.getBaseUrl(settings)}/v1/chat/completions`,
      body: {
        model,
        messages,
        temperature: isVision ? 0.15 : 0.22,
        max_tokens: isVision ? 680 : 820
      },
      timeoutMs: isVision ? 7500 : 5500,
      fetchImpl: this.fetchFn
    });
    return outcome.payload;
  }

  private async tryPollinationsText(
    userPrompt: string,
    systemPrompt: string
  ): Promise<AiStructuredPayload | null> {
    if (this.breaker.isOpen('pollinations')) return null;

    const outcome = await executeChatCompletion({
      endpoint: 'https://text.pollinations.ai/openai',
      body: {
        model: 'openai-fast',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ],
        reasoning_effort: 'low',
        temperature: 0.2,
        max_tokens: 700
      },
      timeoutMs: 8500,
      fetchImpl: this.fetchFn
    });
    if (outcome.payload) return outcome.payload;

    if (outcome.status === 402 || outcome.status === 429) {
      const retryMatch = outcome.errorBody?.match(/retry\s+after\s+(\d+)s/i);
      const hourResetMatch = outcome.errorBody?.match(/in\s+(\d+)\s+hours?/i);
      const isDailyLimit = /FREE_LIMIT|replies\s+a\s+day|daily\s+limit/i.test(
        outcome.errorBody ?? ''
      );
      const waitSec = retryMatch
        ? Math.max(15, Number.parseInt(retryMatch[1], 10) + 2)
        : hourResetMatch
          ? Math.min(4 * 3600, Math.max(1800, Number.parseInt(hourResetMatch[1], 10) * 3600))
          : isDailyLimit
            ? 3600
            : 46;
      this.breaker.trip('pollinations', waitSec * 1000);
    }
    return null;
  }

  private async refineWeakVisionIfNeeded(
    outcome: ChatEndpointOutcome,
    isVision: boolean,
    settings: AppSettings
  ): Promise<AiStructuredPayload> {
    const payload = outcome.payload!;
    const isWeakVl = /nemotron.*(?:nano|omni|super-vl)|liquid|dots/i.test(outcome.modelUsed ?? '');
    if (!isVision || !payload.hasDialogue || !isWeakVl || payload.original.trim().length < 3) {
      return payload;
    }

    try {
      const speakerHint = payload.speakerOriginal?.trim() || payload.speaker?.trim() || null;
      const origLines = payload.original.trim().split(/\r?\n/);
      const bodyToRefine =
        speakerHint &&
        origLines.length > 1 &&
        origLines[0].trim().replace(/:$/, '').toLowerCase() === speakerHint.toLowerCase()
          ? origLines.slice(1).join(' ').trim()
          : payload.original.trim();
      const choiceTexts = payload.choices
        .map((c) => c.original?.trim() || c.arabic.trim())
        .filter(Boolean);
      const refinedPrompt = buildTextUserPrompt(
        bodyToRefine || payload.original.trim(),
        speakerHint,
        choiceTexts.length > 0 ? choiceTexts : undefined
      );

      let refined: AiStructuredPayload | null = null;
      const refinerSys =
        'أنت مخرج تعريب ألعاب فيديو محترف. ترجم النص التالي إلى عربية فصحى طبيعية وأعد JSON فقط.';

      if (!this.hasCustomFallback) {
        const keys = this.keyResolver(settings);
        if (this.isCloudActive('gemini', keys.geminiKey)) {
          refined = await this.callGemini(
            keys.geminiKey,
            settings.credentials.geminiModel,
            refinerSys,
            [{ text: refinedPrompt }],
            0.22,
            6500
          );
        }
        if (!refined && (this.ollama.textModel || this.ollama.visionModel)) {
          refined = await this.tryOllamaLocal(
            [
              { role: 'system', content: refinerSys },
              { role: 'user', content: refinedPrompt }
            ],
            false,
            settings
          );
        }
        if (!refined) {
          refined = await this.tryPollinationsText(refinedPrompt, refinerSys);
        }
        if (!refined && !/[\u0600-\u06FF]{5,}/.test(payload.arabic)) {
          refined = await this.fallbackProvider.translateFromText(refinedPrompt, '', settings);
        }
      } else {
        refined = await this.fallbackProvider.translateFromText(refinedPrompt, '', settings);
      }

      return mergeRefinedTranslation(payload, refined);
    } catch {
      return payload;
    }
  }
}
