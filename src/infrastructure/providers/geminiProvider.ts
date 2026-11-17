import { AppError, type AiTranslatorPort } from '../../application/ports';
import type { AiStructuredPayload } from '../../shared/schemas';
import type { AppSettings } from '../../shared/types';
import { callGeminiGenerateContent } from './geminiClient';
import { resolveRuntimeOpenKeys } from './openKeysResolver';

/** Direct Google Gemini Vision & Text translator adapter. */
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
    return this.execute(
      settings,
      systemPrompt,
      [
        { inlineData: { mimeType, data: imageBase64 } },
        {
          text: 'اقرأ الحوار الواضح الظاهر في صورة اللعبة فقط وترجمه تعريباً طبيعياً بدون أي هلوسة أو تخمين، وأخرج JSON صالحاً فقط.'
        }
      ],
      0.15
    );
  }

  public async translateFromText(
    userPrompt: string,
    systemPrompt: string,
    settings: AppSettings
  ): Promise<AiStructuredPayload> {
    return this.execute(settings, systemPrompt, [{ text: userPrompt }], 0.25);
  }

  private async execute(
    settings: AppSettings,
    systemPrompt: string,
    parts: Array<Record<string, unknown>>,
    temperature: number
  ): Promise<AiStructuredPayload> {
    const res = await callGeminiGenerateContent({
      apiKey: resolveRuntimeOpenKeys(settings).geminiKey,
      model: settings.credentials.geminiModel,
      systemPrompt,
      parts,
      temperature,
      timeoutMs: 18_000
    });

    if (res.payload) {
      return res.payload;
    }

    throw new AppError(
      res.errorMessage ?? `Gemini HTTP ${res.status}`,
      'GEMINI_API_ERROR',
      `خطأ من Gemini (${res.status}): تحقق من صلاحية مفتاح API واسم الموديل`
    );
  }
}
