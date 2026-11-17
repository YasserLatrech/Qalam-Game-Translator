import type { AiStructuredPayload } from '../../shared/schemas';
import { EndpointCircuitBreaker } from './circuitBreaker';
import { executeChatCompletion, type ChatEndpointOutcome } from './openaiCompatEndpoint';
import { modelSupportsVision } from './openaiCompatProvider';

export const OPENROUTER_TIMINGS = {
  KEY_INVALID_MS: 30 * 60_000,
  PAID_COOLDOWN_MS: 5 * 60_000,
  DAILY_QUOTA_COOLDOWN_MS: 10 * 60_000,
  MODEL_BURST_COOLDOWN_MS: 60_000
} as const;

const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
const OPENROUTER_HEADERS = {
  'HTTP-Referer': 'https://qalam-hud.local',
  'X-Title': 'Qalam Game Translator'
};

export function isFreeOpenRouterModel(model: string): boolean {
  return model === 'openrouter/free' || model.includes(':free');
}

export function getOpenRouterVisionFreeModels(
  breaker: EndpointCircuitBreaker,
  apiKey: string
): string[] {
  const tail = [
    'openrouter/free',
    'google/gemma-4-31b-it:free',
    'nvidia/nemotron-3.5-super-vl:free'
  ];
  return breaker.isOpen('openrouter:gemma4', apiKey)
    ? tail
    : ['google/gemma-4-26b-a4b-it:free', ...tail];
}

function buildOpenRouterRequestBody(
  model: string,
  messages: unknown[],
  isVision: boolean
): Record<string, unknown> {
  const isFree = isFreeOpenRouterModel(model);
  const supportsJsonObject = !isFree && /^(?:openai|google\/gemini)/i.test(model);
  const reasoning = model.includes('gemini-2.5')
    ? { effort: 'none' }
    : isFree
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

export interface OpenRouterCascadeParams {
  apiKey: string;
  preferredModelRaw: string;
  messages: unknown[];
  isVision: boolean;
  breaker: EndpointCircuitBreaker;
  fetchImpl: typeof fetch;
}

/**
 * Executes an ordered OpenRouter model cascade (paid fast models -> free VL/text router)
 * using a single request/circuit-breaker loop without duplicate fallback logic.
 */
export async function executeOpenRouterCascade(
  params: OpenRouterCascadeParams
): Promise<ChatEndpointOutcome | null> {
  const { apiKey, preferredModelRaw, messages, isVision, breaker, fetchImpl } = params;
  const paidCooling = breaker.isOpen('openrouter:paid', apiKey);
  const freeDailyExhausted = breaker.isOpen('openrouter:free_daily', apiKey);

  const preferred = preferredModelRaw.trim() || 'google/gemini-2.5-flash';
  const safePreferred =
    isVision && (/flash-lite/i.test(preferred) || !modelSupportsVision('openrouter', preferred))
      ? 'google/gemini-2.5-flash'
      : preferred;
  const skipPaid = paidCooling && !isFreeOpenRouterModel(safePreferred);

  if (skipPaid && freeDailyExhausted) {
    return null;
  }

  const paidCandidates = isVision
    ? [safePreferred, 'google/gemini-2.5-flash', 'openai/gpt-4o-mini']
    : [safePreferred, 'google/gemini-2.5-flash', 'google/gemini-2.5-flash-lite', 'openai/gpt-4.1-mini'];
  const queue: string[] = skipPaid
    ? isVision
      ? getOpenRouterVisionFreeModels(breaker, apiKey)
      : ['openrouter/free']
    : Array.from(new Set(paidCandidates));

  const tried = new Set<string>();
  const timeoutMs = isVision ? 6500 : 5500;

  while (queue.length > 0) {
    const model = queue.shift()!;
    if (tried.has(model)) continue;

    const isFree = isFreeOpenRouterModel(model);
    if (isFree && breaker.isOpen('openrouter:free_daily', apiKey)) {
      continue;
    }

    tried.add(model);
    const outcome = await executeChatCompletion({
      endpoint: OPENROUTER_ENDPOINT,
      apiKey,
      extraHeaders: OPENROUTER_HEADERS,
      body: buildOpenRouterRequestBody(model, messages, isVision),
      timeoutMs,
      fetchImpl
    });

    if (outcome.payload) {
      return outcome;
    }

    if (outcome.status === 401 || outcome.status === 403) {
      breaker.trip('openrouter:key', OPENROUTER_TIMINGS.KEY_INVALID_MS, apiKey);
      return null;
    }

    if (outcome.status === 429 && /free-models-per-day/i.test(outcome.errorBody ?? '')) {
      breaker.trip('openrouter:free_daily', OPENROUTER_TIMINGS.DAILY_QUOTA_COOLDOWN_MS, apiKey);
      if (isFree) return null;
      continue;
    }

    if (outcome.status === 429 && model === 'google/gemma-4-26b-a4b-it:free') {
      breaker.trip('openrouter:gemma4', OPENROUTER_TIMINGS.MODEL_BURST_COOLDOWN_MS, apiKey);
      continue;
    }

    if (outcome.status === 0 && model === 'openrouter/free' && queue.length === 0) {
      breaker.trip('openrouter:free_daily', 2 * 60_000, apiKey);
      return null;
    }

    if (outcome.status === 402) {
      breaker.trip('openrouter:paid', OPENROUTER_TIMINGS.PAID_COOLDOWN_MS, apiKey);
      if (breaker.isOpen('openrouter:free_daily', apiKey)) {
        return null;
      }
      // Drop remaining paid models and switch queue strictly to free fallbacks
      const remainingFree = queue.filter(isFreeOpenRouterModel);
      queue.length = 0;
      const freeFallbacks = isVision ? getOpenRouterVisionFreeModels(breaker, apiKey) : ['openrouter/free'];
      queue.push(...remainingFree, ...freeFallbacks);
    }
  }

  return null;
}

export function mergeRefinedTranslation(
  originalPayload: AiStructuredPayload,
  refined: AiStructuredPayload | null
): AiStructuredPayload {
  if (!refined?.hasDialogue || refined.arabic.trim().length === 0) {
    return originalPayload;
  }
  return {
    ...originalPayload,
    speaker: refined.speaker ?? originalPayload.speaker,
    arabic: refined.arabic,
    choices: (refined.choices.length > 0 ? refined.choices : originalPayload.choices).map((c) => ({
      ...c
    }))
  };
}
