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
 * 2. OpenRouter GPT (`openai/gpt-5.4-mini` -> `openai/gpt-4.1-mini` -> `openrouter/free`)
 *    using local Open Keys (`keys.json` / env / UI) with bounded `max_tokens: 480`
 * 3. Public Keyless Open GPT (`https://text.pollinations.ai/openai`, `openai-fast`)
 * 4. Emergency `QuickFreeProvider` safety net if offline/rate-limited
 */
export class OpenGptProvider implements AiTranslatorPort {
  public readonly id = 'open_gpt' as const;
  private readonly keyResolver: (settings: AppSettings) => ResolvedOpenKeys;
  private readonly fallbackProvider: AiTranslatorPort;
  private readonly fetchFn: typeof fetch;

  constructor(options: OpenGptProviderOptions = {}) {
    this.keyResolver = options.keyResolver ?? resolveRuntimeOpenKeys;
    this.fallbackProvider = options.fallbackProvider ?? new QuickFreeProvider();
    this.fetchFn = options.fetchImpl ?? fetch;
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
      const directResult = await this.tryChatEndpoint({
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
      if (directResult) {
        return directResult;
      }
    }

    // Tier 2: Sub-Second OpenRouter Cascade (`google/gemini-2.5-flash` ~700-950ms -> `google/gemini-2.5-flash-lite` -> `openai/gpt-4.1-mini`)
    if (keys.openrouterKey) {
      const preferredOrModel =
        settings.credentials.openrouterModel.trim() || 'google/gemini-2.5-flash';
      const candidateModels = Array.from(
        new Set([
          preferredOrModel,
          'google/gemini-2.5-flash',
          'google/gemini-2.5-flash-lite',
          'openai/gpt-4.1-mini'
        ])
      );

      for (const model of candidateModels) {
        const supportsJsonObject = /^(?:openai|google)\//i.test(model);
        const orResult = await this.tryChatEndpoint({
          endpoint: 'https://openrouter.ai/api/v1/chat/completions',
          apiKey: keys.openrouterKey,
          extraHeaders: {
            'HTTP-Referer': 'https://qalam-hud.local',
            'X-Title': 'Qalam Game Translator'
          },
          body: {
            model,
            messages,
            ...(model.includes('gemini-2.5') ? { reasoning: { effort: 'none' } } : {}),
            ...(supportsJsonObject ? { response_format: { type: 'json_object' } } : {}),
            provider: { sort: 'latency' },
            temperature: 0.25,
            max_tokens: 300
          },
          timeoutMs: 6500
        });
        if (orResult) {
          return orResult;
        }
      }
    }

    // Tier 2.5: Direct Groq / DeepSeek Open Keys if present cleanly before public keyless
    if (keys.groqKey) {
      const groqModel =
        settings.credentials.groqModel.trim() || 'meta-llama/llama-4-scout-17b-16e-instruct';
      const groqResult = await this.tryChatEndpoint({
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
      if (groqResult) {
        return groqResult;
      }
    }

    if (keys.deepseekKey) {
      const dsModel = settings.credentials.deepseekModel.trim() || 'deepseek-chat';
      const dsResult = await this.tryChatEndpoint({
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
      if (dsResult) {
        return dsResult;
      }
    }

    // Tier 3: Public Keyless Open GPT (`openai-fast` with `reasoning_effort: 'low'`)
    const publicGptResult = await this.tryChatEndpoint({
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
    if (publicGptResult) {
      return publicGptResult;
    }

    // Tier 4: Emergency safety net so live gameplay never halts
    return this.fallbackProvider.translateFromText(userPrompt, systemPrompt, settings);
  }

  private async tryChatEndpoint(params: {
    endpoint: string;
    apiKey?: string;
    extraHeaders?: Record<string, string>;
    body: Record<string, unknown>;
    timeoutMs: number;
  }): Promise<AiStructuredPayload | null> {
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
        return null;
      }

      const data = (await response.json()) as ChatCompletionEnvelope;
      const content = data.choices?.[0]?.message?.content?.trim() ?? '';
      if (!content) {
        return null;
      }

      const parsed = parseAiStructuredResponse(content);
      if (
        !parsed.hasDialogue ||
        (parsed.arabic.trim().length > 0 || parsed.choices.length > 0)
      ) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }
}
