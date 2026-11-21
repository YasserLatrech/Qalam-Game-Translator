import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OLLAMA_CLOUD_KEY_RX } from '../../shared/schemas';
import type { AppSettings, OpenGptStatusInfo } from '../../shared/types';

export interface ResolvedOpenKeys {
  openaiKey: string;
  openrouterKey: string;
  geminiKey: string;
  groqKey: string;
  deepseekKey: string;
  ollamaKey?: string;
}

interface RawVaultShape {
  keys?: Record<string, string | undefined>;
  [key: string]: unknown;
}

interface CachedVaultEntry {
  mtimeMs: number;
  keys: Record<string, string>;
}

const vaultCache = new Map<string, CachedVaultEntry>();

function getCandidateVaultPaths(): string[] {
  const home = os.homedir();
  const candidates: string[] = [];
  if (process.env.QALAM_KEYS_FILE?.trim()) {
    candidates.push(process.env.QALAM_KEYS_FILE.trim());
  }
  candidates.push(
    path.join(home, '.qalam', 'keys.json'),
    path.join(home, '.gemini', 'antigravity', 'scratch', 'ai-agents-bridge', 'keys.json'),
    path.join(home, '.config', 'ai-agents-bridge', 'keys.json')
  );
  return candidates;
}

function readVaultFileSafe(filePath: string): Record<string, string> {
  try {
    const stat = fs.statSync(filePath);
    const cached = vaultCache.get(filePath);
    if (cached && cached.mtimeMs === stat.mtimeMs) {
      return cached.keys;
    }

    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as RawVaultShape;
    const flat: Record<string, string> = {};

    const nested = parsed?.keys;
    if (nested && typeof nested === 'object') {
      for (const [k, v] of Object.entries(nested)) {
        if (typeof v === 'string' && v.trim()) {
          flat[k.toLowerCase()] = v.trim();
        }
      }
    }

    for (const [k, v] of Object.entries(parsed ?? {})) {
      if (k !== 'keys' && typeof v === 'string' && v.trim()) {
        flat[k.toLowerCase()] = v.trim();
      }
    }

    vaultCache.set(filePath, { mtimeMs: stat.mtimeMs, keys: flat });
    return flat;
  } catch {
    return {};
  }
}

function lookupVaultKey(aliases: string[]): string {
  for (const filePath of getCandidateVaultPaths()) {
    const map = readVaultFileSafe(filePath);
    for (const alias of aliases) {
      const val = map[alias.toLowerCase()];
      if (val) {
        return val;
      }
    }
  }
  return '';
}

function isPlausibleExternalKey(
  provider: 'openai' | 'openrouter' | 'gemini' | 'groq' | 'deepseek' | 'ollama',
  rawValue: string | undefined
): string {
  const val = rawValue?.trim() ?? '';
  if (!val) return '';
  switch (provider) {
    case 'gemini':
      return /^AIza[A-Za-z0-9_-]{25,}$/.test(val) ? val : '';
    case 'openrouter':
      return /^sk-or-/i.test(val) && val.length >= 24 ? val : '';
    case 'groq':
      return /^gsk_/i.test(val) && val.length >= 24 ? val : '';
    case 'ollama':
      return OLLAMA_CLOUD_KEY_RX.test(val) ? val : '';
    case 'openai':
    case 'deepseek':
      return /^sk-/i.test(val) && val.length >= 24 ? val : '';
  }
}

/**
 * Resolves the effective Ollama endpoint (`/v1/chat/completions`) and model
 * for either local Ollama or Ollama Cloud (`https://ollama.com`).
 */
export function resolveOllamaEndpointAndModel(
  settings: AppSettings,
  ollamaKey?: string
): { endpoint: string; model: string } {
  const rawBase = settings.credentials.ollamaBaseUrl.trim();
  const isDefaultLocal =
    !rawBase || /^https?:\/\/(?:127\.0\.0\.1|localhost):11434\/?$/i.test(rawBase);
  const base = (
    ollamaKey?.trim() && isDefaultLocal ? 'https://ollama.com' : rawBase || 'http://127.0.0.1:11434'
  ).replace(/\/+$/, '');
  const endpoint = base.endsWith('/v1')
    ? `${base}/chat/completions`
    : `${base}/v1/chat/completions`;
  const configuredModel = settings.credentials.ollamaModel.trim();
  const model =
    ollamaKey?.trim() && (!configuredModel || configuredModel === 'gemma3:12b')
      ? 'gemma4:31b'
      : configuredModel || 'gemma3:12b';
  return { endpoint, model };
}

/**
 * Resolves available Open Keys dynamically at runtime without persisting external
 * vault or environment secrets into Qalam's `qalam-settings.json` file.
 */
export function resolveRuntimeOpenKeys(settings: AppSettings): ResolvedOpenKeys {
  const creds = settings.credentials;

  const openaiKey =
    creds.openaiApiKey.trim() ||
    isPlausibleExternalKey('openai', process.env.OPENAI_API_KEY) ||
    isPlausibleExternalKey('openai', lookupVaultKey(['openai', 'openai_api_key']));

  const openrouterKey =
    creds.openrouterApiKey.trim() ||
    isPlausibleExternalKey('openrouter', process.env.OPENROUTER_API_KEY) ||
    isPlausibleExternalKey('openrouter', lookupVaultKey(['openrouter', 'openrouter_api_key']));

  const geminiKey =
    creds.geminiApiKey.trim() ||
    isPlausibleExternalKey('gemini', process.env.GEMINI_API_KEY) ||
    isPlausibleExternalKey('gemini', lookupVaultKey(['gemini', 'gemini_api_key']));

  const groqKey =
    creds.groqApiKey.trim() ||
    isPlausibleExternalKey('groq', process.env.GROQ_API_KEY) ||
    isPlausibleExternalKey('groq', lookupVaultKey(['groq', 'groq_api_key']));

  const deepseekKey =
    creds.deepseekApiKey.trim() ||
    isPlausibleExternalKey('deepseek', process.env.DEEPSEEK_API_KEY) ||
    isPlausibleExternalKey('deepseek', lookupVaultKey(['deepseek', 'deepseek_api_key']));

  const ollamaKey =
    (creds.ollamaApiKey ?? '').trim() ||
    isPlausibleExternalKey('ollama', process.env.OLLAMA_API_KEY) ||
    isPlausibleExternalKey('ollama', lookupVaultKey(['ollama', 'ollama_api_key']));

  return {
    openaiKey,
    openrouterKey,
    geminiKey,
    groqKey,
    deepseekKey,
    ollamaKey
  };
}

export function describeOpenGptStatus(settings: AppSettings): OpenGptStatusInfo {
  const keys = resolveRuntimeOpenKeys(settings);
  const hasOpenAiKey = Boolean(keys.openaiKey);
  const hasOpenRouterKey = Boolean(keys.openrouterKey);

  if (hasOpenAiKey) {
    const model = settings.credentials.openaiModel.trim() || 'gpt-4.1-mini';
    return {
      activeTierLabel: `OpenAI Vision (${model})`,
      hasOpenAiKey,
      hasOpenRouterKey
    };
  }

  if (hasOpenRouterKey) {
    const model = settings.credentials.openrouterModel.trim() || 'google/gemini-2.5-flash';
    const shortName = model
      .replace(/^(?:openai|google|anthropic|meta-llama)\//i, '')
      .toUpperCase();
    return {
      activeTierLabel: `${shortName} — قراءة بصرية AI مباشرة`,
      hasOpenAiKey,
      hasOpenRouterKey
    };
  }

  return {
    activeTierLabel: 'Open GPT العام (نشط بدون مفتاح)',
    hasOpenAiKey: false,
    hasOpenRouterKey: false
  };
}
