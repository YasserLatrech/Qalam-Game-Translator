import { parseAiStructuredResponse } from '../../domain/arabicFormatter';
import type { AiStructuredPayload } from '../../shared/schemas';

interface ChatCompletionEnvelope {
  model?: string;
  choices?: Array<{
    message?: {
      content?: string | null;
    };
  }>;
}

export interface ChatEndpointOutcome {
  payload: AiStructuredPayload | null;
  status: number;
  modelUsed?: string;
  errorBody?: string;
}

/** Shared OpenAI-compatible Chat Completions request helper returning parsed status + payload. */
export async function executeChatCompletion(params: {
  endpoint: string;
  apiKey?: string;
  extraHeaders?: Record<string, string>;
  body: Record<string, unknown>;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
}): Promise<ChatEndpointOutcome> {
  const fetchFn = params.fetchImpl ?? fetch;
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(params.extraHeaders ?? {})
    };
    if (params.apiKey) {
      headers['Authorization'] = `Bearer ${params.apiKey}`;
    }

    const response = await fetchFn(params.endpoint, {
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
    if (!parsed.hasDialogue || parsed.arabic.trim().length > 0 || parsed.choices.length > 0) {
      return { payload: parsed, status: response.status, modelUsed: data.model };
    }
    return { payload: null, status: response.status };
  } catch {
    return { payload: null, status: 0 };
  }
}
