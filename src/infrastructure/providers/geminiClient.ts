import { parseAiStructuredResponse } from '../../domain/arabicFormatter';
import type { AiStructuredPayload } from '../../shared/schemas';

export interface GeminiCallResult {
  payload: AiStructuredPayload | null;
  status: number;
  errorMessage?: string;
}

interface GeminiEnvelope {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string; thought?: boolean }>;
    };
  }>;
  error?: {
    message?: string;
    code?: number;
  };
}

/**
 * Shared Google Gemini `generateContent` REST helper unifying Vision & Text requests.
 */
export async function callGeminiGenerateContent(params: {
  apiKey: string;
  model: string;
  systemPrompt: string;
  parts: Array<Record<string, unknown>>;
  temperature: number;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
}): Promise<GeminiCallResult> {
  const model = params.model.trim() || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(params.apiKey)}`;
  const fetchFn = params.fetchImpl ?? fetch;
  const disableFlashThinking = /^gemini-2\.5-flash/i.test(model);

  try {
    const response = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: params.systemPrompt }] },
        contents: [{ role: 'user', parts: params.parts }],
        generationConfig: {
          temperature: params.temperature,
          responseMimeType: 'application/json',
          ...(disableFlashThinking ? { thinkingConfig: { thinkingBudget: 0 } } : {})
        }
      }),
      signal: AbortSignal.timeout(params.timeoutMs)
    });

    const rawText = await response.text().catch(() => '');
    let data: GeminiEnvelope = {};
    try {
      data = rawText ? (JSON.parse(rawText) as GeminiEnvelope) : {};
    } catch {
      data = {};
    }

    if (!response.ok) {
      return {
        payload: null,
        status: response.status,
        errorMessage: data.error?.message ?? `Gemini HTTP ${response.status}`
      };
    }

    const content =
      data.candidates?.[0]?.content?.parts
        ?.filter((p) => !p.thought)
        .map((p) => p.text ?? '')
        .join('\n')
        .trim() ?? '';
    if (!content) {
      return { payload: null, status: response.status };
    }

    const parsed = parseAiStructuredResponse(content);
    if (!parsed.hasDialogue || parsed.arabic.trim().length > 0 || parsed.choices.length > 0) {
      return { payload: parsed, status: response.status };
    }
    return { payload: null, status: response.status };
  } catch (err: unknown) {
    return {
      payload: null,
      status: 0,
      errorMessage: err instanceof Error ? err.message : 'Gemini request failed'
    };
  }
}
