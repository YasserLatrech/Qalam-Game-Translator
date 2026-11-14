import { AppError, type AiTranslatorPort } from '../../application/ports';
import { parseAiStructuredResponse } from '../../domain/arabicFormatter';
import type { AiStructuredPayload } from '../../shared/schemas';
import type { AppSettings } from '../../shared/types';
import {
  resolveRuntimeOpenKeys,
  type ResolvedOpenKeys
} from './openKeysResolver';
import { QuickFreeProvider } from './quickFreeProvider';

interface ChatCompletionEnvelope {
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
}

export interface OpenGptProviderOptions {
  keyResolver?: (settings: AppSettings) => ResolvedOpenKeys;
  fallbackProvider?: AiTranslatorPort;
  fetchImpl?: typeof fetch;
}

/**
 * Contextual GPT Game Localization Engine (`open_gpt`).
 *
 * Works immediately out-of-the-box with zero manual setup by cascading across:
 * 1. Direct OpenAI GPT (`gpt-4.1-mini` / user model) if an OpenAI key is available
 * 2. OpenRouter (`google/gemini-2.5-flash` -> `google/gemini-2.5-flash-lite` -> `openai/gpt-4.1-mini` -> `openrouter/free`)
 *    with fast `402` credit-limit failover straight to free/public tiers
 * 3. Public Keyless Open GPT (`https://text.pollinations.ai/openai`, `openai-fast`)
 * 4. Emergency `QuickFreeProvider` safety net if offline/rate-limited
 */
export class OpenGptProvider implements AiTranslatorPort {
  public readonly id = 'open_gpt' as const;
  private readonly keyResolver: (settings: AppSettings) => ResolvedOpenKeys;
  private readonly fallbackProvider: AiTranslatorPort;
  private readonly fetchFn: typeof fetch;
  private paidOpenRouterCooldownUntil = 0;
  private cooledOpenRouterKey = '';

  constructor(options: OpenGptProviderOptions = {}) {
    this.keyResolver = options.keyResolver ?? resolveRuntimeOpenKeys;
    this.fallbackProvider = options.fallbackProvider ?? new QuickFreeProvider();
    this.fetchFn = options.fetchImpl ?? fetch;
  }

  private buildOpenRouterBody(
    model: string,
    messages: Array<{ role: string; content: string }>
  ): Record<string, unknown> {
    const supportsJsonObject = /^(?:openai|google)\//i.test(model);
    const isFreeRouter = model === 'openrouter/free' || model.includes(':free');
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
      temperature: 0.25,
      max_tokens: 300
    };
  }

  private async tryOpenRouterCascade(
    openrouterKey: string,
    preferredModelRaw: string,
    messages: Array<{ role: string; content: string }>
  ): Promise<AiStructuredPayload | null> {
    if (this.cooledOpenRouterKey !== openrouterKey) {
      this.paidOpenRouterCooldownUntil = 0;
      this.cooledOpenRouterKey = openrouterKey;
    }

    const extraHeaders = {
      'HTTP-Referer': 'https://qalam-hud.local',
      'X-Title': 'Qalam Game Translator'
    };

    const preferredOrModel = preferredModelRaw.trim() || 'google/gemini-2.5-flash';
    const isPreferredFree =
      preferredOrModel === 'openrouter/free' || preferredOrModel.includes(':free');

    const skipPaidForCooldown =
      Date.now() < this.paidOpenRouterCooldownUntil && !isPreferredFree;

    const candidateModels = skipPaidForCooldown
      ? ['openrouter/free']
      : Array.from(
          new Set([
            preferredOrModel,
            'google/gemini-2.5-flash',
            'google/gemini-2.5-flash-lite',
            'openai/gpt-4.1-mini'
          ])
        );

    let triedFreeRouter = false;
    for (const model of candidateModels) {
      if (model === 'openrouter/free') {
        triedFreeRouter = true;
      }

      const outcome = await this.tryChatEndpoint({
        endpoint: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey: openrouterKey,
        extraHeaders,
        body: this.buildOpenRouterBody(model, messages),
        timeoutMs: 6500
      });

      if (outcome.payload) {
        return outcome.payload;
      }

      if (outcome.status === 401 || outcome.status === 403) {
        break;
      }

      if (outcome.status === 402) {
        this.paidOpenRouterCooldownUntil = Date.now() + 60_000;
        if (!triedFreeRouter) {
          const freeOutcome = await this.tryChatEndpoint({
            endpoint: 'https://openrouter.ai/api/v1/chat/completions',
            apiKey: openrouterKey,
            extraHeaders,
            body: this.buildOpenRouterBody('openrouter/free', messages),
            timeoutMs: 6500
          });
          if (freeOutcome.payload) {
            return freeOutcome.payload;
          }
        }
        break;
      }
    }

    return null;
  }

  public supportsVision(): boolean {
    // Uses Qalam's ~40ms native WinRT OCR + spatial HUD filter + GPT contextual localization
    return false;
  }

  public isConfigured(): boolean {
    return true;
  }

  public async translateFromVision(): Promise<AiStructuredPayload> {
    throw new AppError(
      'OpenGptProvider uses local native OCR + GPT text localization',
      'VISION_NOT_SUPPORTED',
      'يعمل محرّك GPT الذكي مع قارئ الشاشة المحلي السريع'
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
    if (keys.openaiKey) {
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
    }

    // Tier 2: Sub-Second OpenRouter Cascade with instant 402 credit-limit failover
    if (keys.openrouterKey) {
      const orPayload = await this.tryOpenRouterCascade(
        keys.openrouterKey,
        settings.credentials.openrouterModel,
        messages
      );
      if (orPayload) {
        return orPayload;
      }
    }

    // Tier 2.5: Direct Groq / DeepSeek Open Keys if present cleanly before public keyless
    if (keys.groqKey) {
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

    // Tier 3: Public Keyless Open GPT (`openai-fast` with `reasoning_effort: 'low'`)
    const publicOutcome = await this.tryChatEndpoint({
      endpoint: 'https://text.pollinations.ai/openai',
      body: {
        model: 'openai-fast',
        messages,
        reasoning_effort: 'low',
        temperature: 0.25,
        max_tokens: 300
      },
      timeoutMs: 7500
    });
    if (publicOutcome.payload) {
      return publicOutcome.payload;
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
        return { payload: null, status: response.status };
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
        return { payload: parsed, status: response.status };
      }
      return { payload: null, status: response.status };
    } catch {
      return { payload: null, status: 0 };
    }
  }
}
