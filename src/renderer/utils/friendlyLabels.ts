import type { AppSettings, ArabicVoiceId, RuntimeSnapshot } from '../../shared/types';

export interface FriendlyEngineDisplay {
  chipLabel: string;
  headlineAr: string;
  detailAr: string;
  modeKind: 'free_instant' | 'smart_key' | 'pro';
}

export function hasUserAiKeyConfigured(settings: AppSettings): boolean {
  const c = settings.credentials;
  return Boolean(
    c.geminiApiKey.trim() ||
      c.groqApiKey.trim() ||
      c.openrouterApiKey.trim() ||
      /^sk-/i.test(c.openaiApiKey.trim()) ||
      c.deepseekApiKey.trim() ||
      c.ollamaApiKey.trim()
  );
}

/**
 * Maps internal engine/provider state into plain, gamer-friendly Arabic labels
 * without exposing raw developer concepts like OCR or internal fallback names.
 */
export function resolveFriendlyEngineDisplay(
  snapshot: RuntimeSnapshot
): FriendlyEngineDisplay {
  const { settings, openGptStatus } = snapshot;
  const isPro = settings.license?.tier === 'pro' && settings.license.status === 'active';
  const hasUserKey = hasUserAiKeyConfigured(settings);

  if (settings.activeProvider === 'quick_free') {
    return {
      chipLabel: 'الوضع المجاني الخفيف',
      headlineAr: 'الوضع المجاني الخفيف',
      detailAr: 'يعمل فوراً بدون مفاتيح أو حسابات مع استهلاك إنترنت بسيط.',
      modeKind: isPro ? 'pro' : 'free_instant'
    };
  }

  if (settings.activeProvider === 'ollama' && !settings.credentials.ollamaApiKey.trim()) {
    return {
      chipLabel: 'الوضع الذكي على جهازك',
      headlineAr: 'الذكاء المحلي على جهازك',
      detailAr: 'يعتمد على تشغيل النماذج مباشرة على جهازك بدون إرسال خارجي.',
      modeKind: 'smart_key'
    };
  }

  if (hasUserKey || openGptStatus?.visionActive) {
    const providerMap: Record<string, string> = {
      gemini: 'الترجمة الذكية (Gemini)',
      groq: 'الترجمة الذكية السريعة (Groq)',
      openrouter: 'الترجمة الذكية (OpenRouter)',
      openai: 'الترجمة الذكية (OpenAI)',
      deepseek: 'الترجمة الذكية (DeepSeek)',
      ollama: 'الترجمة الذكية (Ollama)'
    };
    const chip =
      settings.activeProvider === 'open_gpt'
        ? isPro
          ? 'قَلَم بلس · ترجمة ذكية'
          : 'الترجمة الذكية الفائقة'
        : providerMap[settings.activeProvider] ?? 'الترجمة الذكية الفائقة';

    return {
      chipLabel: chip,
      headlineAr: 'الترجمة الذكية الفائقة مفعّلة',
      detailAr: 'يقرأ الكلام والأسماء مباشرة من شاشة اللعبة بدقة سينمائية عالية.',
      modeKind: isPro ? 'pro' : 'smart_key'
    };
  }

  return {
    chipLabel: isPro ? 'قَلَم بلس · الوضع التلقائي' : 'الوضع المجاني الفوري',
    headlineAr: 'الوضع المجاني الفوري (بدون إعداد)',
    detailAr:
      'يعمل مباشرة من لحظة التثبيت مجاناً. يمكنك إضافة مفتاح Gemini أو Groq المجاني لاحقاً لدقة أكبر مع الخطوط المزخرفة.',
    modeKind: isPro ? 'pro' : 'free_instant'
  };
}

/**
 * Identifies the provider name from a user-pasted key prefix for friendly UI confirmation.
 */
export function detectCredentialPrefixLabel(rawInput: string): string | null {
  const val = rawInput.trim();
  if (!val) return null;
  if (/^AI/i.test(val)) return 'Google Gemini';
  if (/^gsk_/i.test(val)) return 'Groq';
  if (/^sk-or-/i.test(val)) return 'OpenRouter';
  if (/^[0-9a-f]{32}\.[A-Za-z0-9_-]{16,}$/i.test(val)) return 'Ollama Cloud';
  if (/^sk-/i.test(val)) return 'OpenAI';
  return null;
}

/**
 * Explains gently when a user picks an API-key voice without having entered that provider's key yet.
 */
export function getMissingKeyVoiceHint(
  voiceId: ArabicVoiceId,
  settings: AppSettings
): string | null {
  if (
    (voiceId === 'gemini-aoede' || voiceId === 'gemini-kore' || voiceId === 'gemini-leda') &&
    !settings.credentials.geminiApiKey.trim()
  ) {
    return 'هذا الصوت يعمل عند إضافة مفتاح Gemini؛ حالياً سيتحدث برنامجك بصوت «سَناء» المجاني تلقائياً.';
  }
  if (
    (voiceId === 'groq-lulwa' || voiceId === 'groq-noura') &&
    !settings.credentials.groqApiKey.trim()
  ) {
    return 'هذا الصوت يعمل عند إضافة مفتاح Groq؛ حالياً سيتحدث برنامجك بصوت «سَناء» المجاني تلقائياً.';
  }
  if (
    (voiceId === 'openai-coral' || voiceId === 'openai-nova') &&
    !settings.credentials.openaiApiKey.trim()
  ) {
    return 'هذا الصوت يعمل عند إضافة مفتاح OpenAI؛ حالياً سيتحدث برنامجك بصوت «سَناء» المجاني تلقائياً.';
  }
  return null;
}

const IGNORED_MODIFIER_KEYS = new Set([
  'Control',
  'Alt',
  'Shift',
  'Meta',
  'Escape',
  'Tab',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'Pause',
  'PrintScreen',
  'ContextMenu',
  'Dead',
  'Process',
  'Unidentified',
  'OS',
  'AltGraph'
]);

const SPECIAL_KEY_MAP: Record<string, string> = {
  ' ': 'Space',
  Spacebar: 'Space',
  '+': 'Plus',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Enter: 'Return',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown'
};

const CODE_KEY_MAP: Record<string, string> = {
  Space: 'Space',
  Minus: '-',
  Equal: 'Plus',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
  Enter: 'Return',
  NumpadEnter: 'Return',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Insert: 'Insert',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  NumpadAdd: 'numadd',
  NumpadSubtract: 'numsub',
  NumpadMultiply: 'nummult',
  NumpadDivide: 'numdiv',
  NumpadDecimal: 'numdec'
};

const FORBIDDEN_ACCELERATORS = new Set([
  'alt+f4',
  'alt+space',
  'alt+tab',
  'alt+d',
  'ctrl+alt+delete'
]);

function normalizeKeyFromCodeOrKey(key: string, code?: string): { token: string; isFunctionKey: boolean } | null {
  if (code) {
    const keyMatch = code.match(/^Key([A-Z])$/);
    if (keyMatch) return { token: keyMatch[1], isFunctionKey: false };

    const digitMatch = code.match(/^Digit([0-9])$/);
    if (digitMatch) return { token: digitMatch[1], isFunctionKey: false };

    const fnMatch = code.match(/^F([1-9]|1[0-9]|2[0-4])$/);
    if (fnMatch) return { token: `F${fnMatch[1]}`, isFunctionKey: true };

    const numMatch = code.match(/^Numpad([0-9])$/);
    if (numMatch) return { token: `num${numMatch[1]}`, isFunctionKey: false };

    if (CODE_KEY_MAP[code]) {
      return { token: CODE_KEY_MAP[code], isFunctionKey: false };
    }
  }

  const mapped = SPECIAL_KEY_MAP[key] ?? key;
  if (/^F([1-9]|1[0-9]|2[0-4])$/i.test(mapped)) {
    return { token: mapped.toUpperCase(), isFunctionKey: true };
  }
  if (/^[a-z]$/i.test(mapped)) {
    return { token: mapped.toUpperCase(), isFunctionKey: false };
  }
  if (/^[0-9]$/.test(mapped)) {
    return { token: mapped, isFunctionKey: false };
  }
  if (
    SPECIAL_KEY_MAP[key] ||
    /^[-=[\]\\;',./`]$/.test(mapped)
  ) {
    return { token: mapped, isFunctionKey: false };
  }

  return null;
}

/**
 * Converts a browser KeyboardEvent into a valid Electron globalShortcut accelerator
 * (e.g., `Alt+Q`, `Ctrl+Shift+R`, `F9`). Uses `ev.code` when available so Arabic/non-Latin
 * Windows keyboard layouts still record valid ASCII accelerators cleanly.
 */
export function formatKeyboardEventToAccelerator(ev: {
  key: string;
  code?: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}): string | null {
  const key = ev.key;
  if (!key || IGNORED_MODIFIER_KEYS.has(key)) {
    return null;
  }

  const normalized = normalizeKeyFromCodeOrKey(key, ev.code);
  if (!normalized) {
    return null;
  }

  const modifiers: string[] = [];
  if (ev.ctrlKey) modifiers.push('Ctrl');
  if (ev.altKey) modifiers.push('Alt');
  if (ev.shiftKey) modifiers.push('Shift');
  if (ev.metaKey) modifiers.push('Super');

  // Regular letter/digit hotkeys must include a modifier so they don't hijack in-game typing!
  if (modifiers.length === 0 && !normalized.isFunctionKey) {
    return null;
  }

  const accel = [...modifiers, normalized.token].join('+');
  if (FORBIDDEN_ACCELERATORS.has(accel.toLowerCase())) {
    return null;
  }
  return accel;
}
