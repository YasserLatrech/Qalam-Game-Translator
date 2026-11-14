import { AppError, type AiTranslatorPort } from '../../application/ports';
import { parseAiStructuredResponse } from '../../domain/arabicFormatter';
import type { AiStructuredPayload } from '../../shared/schemas';
import type { AppSettings } from '../../shared/types';
import { resolveRuntimeOpenKeys } from './openKeysResolver';

interface GeminiCandidateResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  error?: {
    message?: string;
    code?: number;
  };
}

export class GeminiProvider implements AiTranslatorPort {
  public readonly id = 'gemini' as const;

  public supportsVision(): boolean {
    return true;
  }

  public isConfigured(settings: AppSettings): boolean {
    return resolveRuntimeOpenKeys(settings).geminiKey.length > 0;
  }

  public async translateFromVision(
    imageBase64: string,
    systemPrompt: string,
    settings: AppSettings,
    mimeType: 'image/jpeg' | 'image/png' = 'image/png'
  ): Promise<AiStructuredPayload> {
    const apiKey = resolveRuntimeOpenKeys(settings).geminiKey;
    const model = settings.credentials.geminiModel.trim() || 'gemini-2.5-flash';

    const body = {
      systemInstruction: {
        parts: [{ text: systemPrompt }]
      },
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType,
                data: imageBase64
              }
            },
            {
              text: 'اقرأ الحوار الواضح الظاهر في صورة اللعبة فقط وترجمه تعريباً طبيعياً بدون أي هلوسة أو تخمين، وأخرج JSON صالحاً فقط.'
            }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.15,
        responseMimeType: 'application/json'
      }
    };

    return this.executeRequest(apiKey, model, body);
  }

  public async translateFromText(
    userPrompt: string,
    systemPrompt: string,
    settings: AppSettings
  ): Promise<AiStructuredPayload> {
    const apiKey = resolveRuntimeOpenKeys(settings).geminiKey;
    const model = settings.credentials.geminiModel.trim() || 'gemini-2.5-flash';

    const body = {
      systemInstruction: {
        parts: [{ text: systemPrompt }]
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: userPrompt }]
        }
      ],
      generationConfig: {
        temperature: 0.25,
        responseMimeType: 'application/json'
      }
    };

    return this.executeRequest(apiKey, model, body);
  }

  private async executeRequest(
    apiKey: string,
    model: string,
    body: Record<string, unknown>
  ): Promise<AiStructuredPayload> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(18000)
    });

    const data = (await response.json()) as GeminiCandidateResponse;

    if (!response.ok) {
      throw new AppError(
        data.error?.message ?? `Gemini HTTP ${response.status}`,
        'GEMINI_API_ERROR',
        `خطأ من Gemini (${response.status}): تحقق من صلاحية مفتاح API واسم الموديل`
      );
    }

    const text =
      data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('\n')
        .trim() ?? '';

    return parseAiStructuredResponse(text);
  }
}
