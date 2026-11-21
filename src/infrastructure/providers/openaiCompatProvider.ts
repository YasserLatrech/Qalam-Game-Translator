import { AppError, type AiTranslatorPort } from '../../application/ports';
import { parseAiStructuredResponse } from '../../domain/arabicFormatter';
import { OLLAMA_CLOUD_KEY_RX, type AiStructuredPayload } from '../../shared/schemas';
import type { AiProviderId, AppSettings } from '../../shared/types';
import {
  resolveOllamaEndpointAndModel,
  resolveRuntimeOpenKeys
} from './openKeysResolver';

interface OpenAiChatResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
  error?: {
    message?: string;
  };
}

export interface OpenAiCompatEndpointConfig {
  id: Extract<AiProviderId, 'groq' | 'openrouter' | 'openai' | 'deepseek' | 'ollama'>;
  labelAr: string;
  getEndpoint: (settings: AppSettings) => string;
  getApiKey: (settings: AppSettings) => string;
  getModel: (settings: AppSettings) => string;
  requiresKey: boolean;
  extraHeaders?: Record<string, string>;
}

const VISION_MODEL_PATTERNS = [
  /llama-4/i,
  /llama-?3\.?2-?vision/i,
  /vision/i,
  /gpt-4o/i,
  /gpt-4\.1/i,
  /gemini/i,
  /claude-3/i,
  /claude-.*4/i,
  /vl/i,
  /omni/i,
  /pixtral/i,
  /gemma-?[34]/i,
  /llava/i,
  /minicpm/i,
  /internvl/i,
  /glm-?4v/i,
  /mimo/i,
  /minimax/i,
  /kimi/i,
  /mistral-large-4/i,
  /^openrouter\/free$/i
];

export function modelSupportsVision(
  providerId: AiProviderId,
  modelName: string
): boolean {
  if (providerId === 'deepseek') {
    return false;
  }
  return VISION_MODEL_PATTERNS.some((rx) => rx.test(modelName));
}

export class OpenAiCompatProvider implements AiTranslatorPort {
  public readonly id: AiProviderId;

  constructor(private readonly cfg: OpenAiCompatEndpointConfig) {
    this.id = cfg.id;
  }

  public supportsVision(settings: AppSettings): boolean {
    const model = this.cfg.getModel(settings);
    return modelSupportsVision(this.cfg.id, model);
  }

  public isConfigured(settings: AppSettings): boolean {
    if (!this.cfg.requiresKey) {
      return this.cfg.getEndpoint(settings).trim().length > 0;
    }
    return this.cfg.getApiKey(settings).trim().length > 0;
  }

  public async translateFromVision(
    imageBase64: string,
    systemPrompt: string,
    settings: AppSettings,
    mimeType: 'image/jpeg' | 'image/png' = 'image/png'
  ): Promise<AiStructuredPayload> {
    const model = this.cfg.getModel(settings);
    const messages = [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'اقرأ الحوار الواضح الظاهر في الصورة فقط وترجمه إلى العربية بدون هلوسة أو تخمين، وأعد JSON صالحاً فقط.'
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

    return this.sendChatCompletion(model, messages, settings, true);
  }

  public async translateFromText(
    userPrompt: string,
    systemPrompt: string,
    settings: AppSettings
  ): Promise<AiStructuredPayload> {
    const model = this.cfg.getModel(settings);
    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ];

    return this.sendChatCompletion(model, messages, settings, false);
  }

  private async sendChatCompletion(
    model: string,
    messages: unknown[],
    settings: AppSettings,
    isVision = false
  ): Promise<AiStructuredPayload> {
    const endpoint = this.cfg.getEndpoint(settings);
    const apiKey = this.cfg.getApiKey(settings).trim();

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(this.cfg.extraHeaders ?? {})
    };
    if (apiKey) {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }

    const body: Record<string, unknown> = {
      model,
      messages,
      temperature: 0.15,
      max_tokens: isVision ? 680 : 820
    };

    if (
      this.cfg.id === 'openai' ||
      this.cfg.id === 'deepseek' ||
      this.cfg.id === 'ollama' ||
      (this.cfg.id === 'openrouter' && /^(?:openai|google)\//i.test(model))
    ) {
      body.response_format = { type: 'json_object' };
    }
    if (this.cfg.id === 'ollama') {
      body.reasoning_effort = 'none';
    }
    if (this.cfg.id === 'openrouter') {
      body.provider = { sort: 'latency' };
      if (model.includes('gemini-2.5')) {
        body.reasoning = { effort: 'none' };
      } else if (model === 'openrouter/free' || model.includes(':free')) {
        body.reasoning = { effort: 'none', exclude: true };
      }
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000)
    });

    const rawBody = await response.text().catch(() => '');
    let data: OpenAiChatResponse = {};
    if (rawBody) {
      try {
        data = JSON.parse(rawBody) as OpenAiChatResponse;
      } catch {
        data = {};
      }
    }
    if (!response.ok) {
      if (
        (response.status === 401 || response.status === 403) &&
        this.cfg.id === 'groq' &&
        OLLAMA_CLOUD_KEY_RX.test(apiKey)
      ) {
        throw new AppError(
          'Ollama Cloud key pasted into Groq provider',
          'PROVIDER_HTTP_ERROR',
          'هذا المفتاح خاص بخدمة Ollama Cloud وليس Groq — اختر مزوّد Ollama أو GPT الذكي المفتوح والصقه هناك'
        );
      }
      throw new AppError(
        data.error?.message ?? `${this.cfg.id} HTTP ${response.status}`,
        'PROVIDER_HTTP_ERROR',
        `خطأ من ${this.cfg.labelAr} (${response.status}): تحقق من المفتاح أو الموديل`
      );
    }

    const content = data.choices?.[0]?.message?.content?.trim() ?? '';
    if (!content) {
      throw new AppError(
        `${this.cfg.id} returned empty completion content`,
        'PROVIDER_EMPTY_RESPONSE',
        `عاد ${this.cfg.labelAr} بردّ فارغ — جرّب موديلاً أسرع مثل google/gemini-2.5-flash أو openrouter/free`
      );
    }
    return parseAiStructuredResponse(content);
  }
}

export function createStandardOpenAiCompatProviders(): OpenAiCompatProvider[] {
  return [
    new OpenAiCompatProvider({
      id: 'groq',
      labelAr: 'Groq Cloud',
      getEndpoint: () => 'https://api.groq.com/openai/v1/chat/completions',
      getApiKey: (s) => resolveRuntimeOpenKeys(s).groqKey,
      getModel: (s) =>
        s.credentials.groqModel.trim() || 'meta-llama/llama-4-scout-17b-16e-instruct',
      requiresKey: true
    }),
    new OpenAiCompatProvider({
      id: 'openrouter',
      labelAr: 'OpenRouter',
      getEndpoint: () => 'https://openrouter.ai/api/v1/chat/completions',
      getApiKey: (s) => resolveRuntimeOpenKeys(s).openrouterKey,
      getModel: (s) => s.credentials.openrouterModel.trim() || 'google/gemini-2.5-flash',
      requiresKey: true,
      extraHeaders: {
        'HTTP-Referer': 'https://qalam-hud.local',
        'X-Title': 'Qalam Game Translator'
      }
    }),
    new OpenAiCompatProvider({
      id: 'openai',
      labelAr: 'OpenAI',
      getEndpoint: () => 'https://api.openai.com/v1/chat/completions',
      getApiKey: (s) => resolveRuntimeOpenKeys(s).openaiKey,
      getModel: (s) => s.credentials.openaiModel.trim() || 'gpt-4.1-mini',
      requiresKey: true
    }),
    new OpenAiCompatProvider({
      id: 'deepseek',
      labelAr: 'DeepSeek',
      getEndpoint: () => 'https://api.deepseek.com/chat/completions',
      getApiKey: (s) => resolveRuntimeOpenKeys(s).deepseekKey,
      getModel: (s) => s.credentials.deepseekModel.trim() || 'deepseek-chat',
      requiresKey: true
    }),
    new OpenAiCompatProvider({
      id: 'ollama',
      labelAr: 'Ollama (محلي / سحابي)',
      getEndpoint: (s) =>
        resolveOllamaEndpointAndModel(s, resolveRuntimeOpenKeys(s).ollamaKey).endpoint,
      getApiKey: (s) => resolveRuntimeOpenKeys(s).ollamaKey ?? '',
      getModel: (s) =>
        resolveOllamaEndpointAndModel(s, resolveRuntimeOpenKeys(s).ollamaKey).model,
      requiresKey: false
    })
  ];
}
