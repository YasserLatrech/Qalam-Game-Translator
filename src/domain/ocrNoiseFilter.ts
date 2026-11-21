import type { SourceOcrLanguage } from '../shared/types';

export const ARABIC_SCRIPT_RX = /[\u0600-\u06FF\u0750-\u077F]/g;
export const LATIN_LETTER_RX = /[A-Za-zÀ-ÿ]/g;
export const REAL_WORD_RX =
  /[A-Za-zÀ-ÿ]{2,}|[\u3040-\u30ff\u4e00-\u9faf]{1,}|[\u0600-\u06FF]{2,}/;

const STANDALONE_UI_LABELS = new Set([
  'search',
  'start',
  'taskbar',
  'desktop',
  'copilot',
  'widgets',
  'pinned',
  'recommended',
  'auto',
  'log',
  'logs',
  'hide',
  'skip',
  'history',
  'review',
  'transcript',
  'playback',
  'pause',
  'paused',
  'resume',
  'continue',
  'next',
  'prev',
  'back',
  'close',
  'menu',
  'settings',
  'options',
  'save',
  'load',
  'confirm',
  'cancel',
  'replay',
  'loading',
  'connecting',
  'map',
  'quests',
  'missions',
  'inventory',
  'bag',
  'party',
  'team',
  'character',
  'characters',
  'shop',
  'store',
  'mail',
  'friends',
  'notice',
  'events',
  'warp',
  'archive',
  'tutorials',
  'talk',
  'open',
  'interact',
  'examine',
  'investigate',
  'exit',
  'quit',
  'uid',
  'cd'
]);

const HUD_NOISE_PATTERNS: ReadonlyArray<RegExp> = [
  /^https?:\/\//i,
  /\b\d+\s*fps\b|\bfps\s*[:.]?\s*\d+\b/i,
  /^(?:HP|MP|SP|XP|AP|LV|LVL)\s*[:.]?\s*\d[\d\s/%]*$/i,
  /^\d{1,4}\s*[x×/]\s*\d{1,4}$/i,
  /^[\d\s.,:%/+\-x×|()[\]]+$/,
  /^(?:N|S|E|W|NE|NW|SE|SW)$/i,
  /^(?:UID|User\s*ID|Ver\.?|Version)\s*[•·.,:#\-]*\s*[A-Za-z0-9._-]{3,}$/i,
  /^(?:Wave|Cycle|Turn|Phase|Round|Stage|Floor|Score|EP|DP|ATK|DEF|SPD|CRIT)\s*[:#]?\s*\d[\d\s/%.,]*$/i,
  /^(?:[12]x\s*(?:Speed)?|Auto\s*-?\s*Battle)$/i,
  /^(?:Auto(?:\s*-?\s*Play)?|Log|Logs|Hide(?:\s+UI)?|Skip|History|Review|Transcript|Playback|Pause|Paused|Resume|Continue|Next|Prev|Back|Close|Menu|Settings|Options|Save|Load|Confirm|Cancel|Replay|Loading\.{0,3}|Connecting\.{0,3})(?:[\s|•/·\-]+(?:Auto(?:\s*-?\s*Play)?|Log|Hide(?:\s+UI)?|Skip|History|Review|Continue|Next|Back|Close|Pause))*$/i,
  /^(?:Tap|Click|Press|Hold)(?:\s+\[?[A-Za-z0-9+/]+\]?|\s+anywhere|\s+any\s+key){0,3}\s+to\s+(?:continue|skip|hide|close|next|confirm|proceed|advance)\.?$/i,
  /^(?:\[(?:Space|Esc|Escape|Enter|Tab|Shift|Ctrl|Alt|F|E|Q|R|G|X|Y|A|B)\]\s+(?:Skip|Next|Continue|Hide|Log|Auto|Talk|Open|Interact|Close|Confirm|Cancel|Map|Bag|Examine|Investigate)\.?[\s|•/·]*){1,4}$/i,
  /^\d{1,2}:\d{2}(?:\s*(?:AM|PM))?$/i,
  /^\d{1,4}[\/\-]\d{1,2}[\/\-]\d{1,4}$/,
  /^(?:ENG|ARA|FRA|JPN|CHN|KOR|USB|Wi-Fi)$/i,
  /^(?:Type here to search|Search Windows|Ask me anything|Search the web)/i
];

function isIconGlyphArtifactToken(token: string): boolean {
  if (!token) return false;
  return (
    /^[A-Za-z0-9]{0,3}[:;=][\-_+<>\\/|]{1,2}[A-Za-z0-9]{0,4}$/.test(token) ||
    /^[\\/|~_*^]{1,3}[A-Za-z0-9]{0,2}$/.test(token) ||
    // Never classify literary dashed interjections (`-No.`, `-Why?`, `-I`) as HUD artifacts
    /^[+=<>|\\\/~^]{1,2}[A-Za-z0-9]{1,3}$/.test(token) ||
    /^-[A-Z0-9]{2,3}$/.test(token) ||
    /^[A-Za-z0-9]:$/.test(token)
  );
}

function isPureStrokeHallucination(text: string): boolean {
  if (!/^[ilI|!1oO0.,\-_*~`'"\/\\:;()+=\s]+$/.test(text)) {
    return false;
  }
  // Preserve genuine English lines/contractions like `"I..."` or `"I'll..."` or `"Ill."`
  if (/(?:\bI(?:'(?:ll|m|d|ve))?[.!?…]+|^["'“]?(?:Ill|Lo|Oil)[.!?…]?["'”]?$)/i.test(text.trim())) {
    return false;
  }
  return true;
}

/** Splits non-button words while counting taskbar/HUD OCR icon-glyph artifact tokens. */
export function splitCleanWordsAndIconArtifacts(text: string): {
  cleanWords: string[];
  artifactCount: number;
} {
  const withoutButtons = text.replace(/\[[^\]]+\]/g, ' ').trim();
  const tokens = withoutButtons.split(/\s+/).filter(Boolean);
  let artifactCount = 0;
  const cleanWords: string[] = [];

  for (const tok of tokens) {
    if (isIconGlyphArtifactToken(tok)) {
      artifactCount += 1;
      continue;
    }
    const stripped = tok.replace(/^[("'“‘«—–\-]+|[)"'”’»—–\-.,!?;:…]+$/g, '');
    if (/^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’\-]*$/.test(stripped) && stripped.length >= 2) {
      cleanWords.push(stripped.toLowerCase());
    } else if (/^["'“‘«]?I(?:'(?:ll|m|d|ve))?[)"'”’».,!?…—–]*$/.test(tok)) {
      cleanWords.push(stripped.toLowerCase() || 'i');
    }
  }

  return { cleanWords, artifactCount };
}

/**
 * Filters out non-dialogue HUD telemetry, JRPG bar buttons, Windows Taskbar Search
 * chrome, OCR stroke hallucinations, and Arabic overlay feedback loops.
 */
export function isHudTelemetryNoiseLine(
  line: string,
  sourceLanguage: SourceOcrLanguage
): boolean {
  const trimmed = line.trim();
  if (trimmed.length <= 1) return true;

  if (sourceLanguage === 'auto' || sourceLanguage === 'en-US' || sourceLanguage === 'fr-FR') {
    const arMatches = trimmed.match(ARABIC_SCRIPT_RX)?.length ?? 0;
    const latMatches = trimmed.match(LATIN_LETTER_RX)?.length ?? 0;
    if (arMatches >= 3 && arMatches > latMatches) {
      return true;
    }
  }

  if (/\b(?:gpu|cpu|ping|ms|ram)\b.*\d+/i.test(trimmed) && trimmed.length < 36) {
    return true;
  }

  if (
    /\d/.test(trimmed) &&
    trimmed
      .replace(
        /\b(?:FPS|HP|MP|SP|XP|AP|LP|BP|LV|LVL|GPU|CPU|PING|MS|RAM|VRAM|AMMO|KM|MPH|KPH)\b/gi,
        ''
      )
      .replace(/[\d\s.,:%/+\-x×|()[\]°]/g, '').length === 0
  ) {
    return true;
  }

  if (isPureStrokeHallucination(trimmed) || HUD_NOISE_PATTERNS.some((rx) => rx.test(trimmed))) {
    return true;
  }

  const { cleanWords, artifactCount } = splitCleanWordsAndIconArtifacts(trimmed);
  if (artifactCount > 0 && cleanWords.length < 3) return true;
  if (
    cleanWords.length >= 1 &&
    cleanWords.length <= 4 &&
    !/^[a-zà-ÿ]/.test(trimmed) &&
    !/[.!?…—]["'”’»)\]]*$/.test(trimmed) &&
    cleanWords.every((w) => STANDALONE_UI_LABELS.has(w))
  ) {
    return true;
  }

  const letterCount = trimmed.match(LATIN_LETTER_RX)?.length ?? 0;
  return cleanWords.length === 0 && (letterCount < 2 || !REAL_WORD_RX.test(trimmed));
}

/**
 * Verifies assembled OCR output contains readable story dialogue or player choices.
 */
export function hasReadableDialogueText(extracted: {
  speakerHint: string | null;
  bodyText: string;
  choicesHint: string[];
}): boolean {
  if (extracted.choicesHint.length > 0) {
    return true;
  }
  const body = extracted.bodyText.trim();
  if (!body || isPureStrokeHallucination(body)) {
    return false;
  }

  const { cleanWords, artifactCount } = splitCleanWordsAndIconArtifacts(body);
  if (artifactCount > 0 && cleanWords.length < 3) {
    return false;
  }
  if (cleanWords.length === 0 && !/[\u3040-\u30ff\u4e00-\u9faf]/.test(body)) {
    return false;
  }
  if (!extracted.speakerHint && cleanWords.length === 1) {
    if (STANDALONE_UI_LABELS.has(cleanWords[0]) || !/[.!?…—]["'”’»)\]]*$/.test(body)) {
      return false;
    }
  }
  return REAL_WORD_RX.test(body) || cleanWords.length >= 1;
}
