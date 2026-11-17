import type {
  OcrLineBox,
  SourceOcrLanguage,
  StructuredOcrResult
} from '../shared/types';
import {
  isLikelySpeakerNameplate,
  repairOcrPunctuationAndSpacing
} from './dialogueTextNormalizer';

const ARABIC_SCRIPT_RX = /[\u0600-\u06FF\u0750-\u077F]/g;
const LATIN_LETTER_RX = /[A-Za-zÀ-ÿ]/g;
const REAL_WORD_RX = /[A-Za-zÀ-ÿ]{2,}|[\u3040-\u30ff\u4e00-\u9faf]{1,}|[\u0600-\u06FF]{2,}/;

/**
 * Clean dialogue structure extracted from raw or boxed game OCR output.
 */
export interface ExtractedGameDialogue {
  speakerHint: string | null;
  bodyText: string;
  choicesHint: string[];
}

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

function isIconGlyphArtifactToken(token: string): boolean {
  if (!token) return false;
  // Matches WinRT OCR misreads of Search/Taskbar/UI icons such as "p:-CD", "0:-CD", ":-CD", "q:-", "|:-", "p:", "-CD"
  if (/^[A-Za-z0-9]{0,3}[:;=][\-_+<>\\/|]{1,2}[A-Za-z0-9]{0,4}$/.test(token)) {
    return true;
  }
  if (/^[\\/|~_*^]{1,3}[A-Za-z0-9]{0,2}$/.test(token)) {
    return true;
  }
  if (/^[-+*=<>|\\\/~^]{1,2}[A-Za-z0-9]{1,3}$/.test(token) || /^[A-Za-z0-9]:$/.test(token)) {
    return true;
  }
  return false;
}

function splitCleanWordsAndIconArtifacts(text: string): {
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
    const stripped = tok.replace(/^[("'“‘]+|[)"'”’.,!?;:…]+$/g, '');
    if (/^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’\-]*$/.test(stripped) && stripped.length >= 2) {
      cleanWords.push(stripped.toLowerCase());
    }
  }

  return { cleanWords, artifactCount };
}

/**
 * Filters out non-dialogue game HUD telemetry (FPS, GPU stats, compass letters,
 * resolution badges, OCR foliage hallucinations, taskbar/icon noise, and Arabic overlay feedback loops).
 */
export function isHudTelemetryNoiseLine(
  line: string,
  sourceLanguage: SourceOcrLanguage
): boolean {
  const trimmed = line.trim();
  if (trimmed.length <= 1) return true;

  // Prevent feedback loops: if source language is Latin (auto/en/fr), ignore predominantly Arabic lines
  if (sourceLanguage === 'auto' || sourceLanguage === 'en-US' || sourceLanguage === 'fr-FR') {
    const arMatches = trimmed.match(ARABIC_SCRIPT_RX)?.length ?? 0;
    const latMatches = trimmed.match(LATIN_LETTER_RX)?.length ?? 0;
    if (arMatches >= 3 && arMatches > latMatches) {
      return true;
    }
  }

  // Ignore URLs, FPS/GPU/Ping overlays, bare stats/counters, or single compass letters
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (/\b\d+\s*fps\b|\bfps\s*[:.]?\s*\d+\b/i.test(trimmed)) return true;
  if (/\b(?:gpu|cpu|ping|ms|ram)\b.*\d+/i.test(trimmed) && trimmed.length < 36) return true;
  if (/^(?:HP|MP|SP|XP|AP|LV|LVL)\s*[:.]?\s*\d[\d\s/%]*$/i.test(trimmed)) return true;
  // Combined HUD telemetry bars (e.g. "FPS 144  HP 100  LV 45") that leave zero conversational words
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
  if (/^\d{1,4}\s*[x×/]\s*\d{1,4}$/i.test(trimmed)) return true;
  if (/^[\d\s.,:%/+\-x×|()[\]]+$/.test(trimmed)) return true;
  if (/^(?:N|S|E|W|NE|NW|SE|SW)$/i.test(trimmed)) return true;
  // Ignore UIDs, versions, waves/turns/combat meters, and JRPG/story-mode persistent dialogue HUD buttons
  if (/^(?:UID|User\s*ID|Ver\.?|Version)\s*[•·.,:#\-]*\s*[A-Za-z0-9._-]{3,}$/i.test(trimmed)) {
    return true;
  }
  if (
    /^(?:Wave|Cycle|Turn|Phase|Round|Stage|Floor|Score|EP|DP|ATK|DEF|SPD|CRIT)\s*[:#]?\s*\d[\d\s/%.,]*$/i.test(
      trimmed
    )
  ) {
    return true;
  }
  if (/^(?:[12]x\s*(?:Speed)?|Auto\s*-?\s*Battle)$/i.test(trimmed)) return true;
  if (
    /^(?:Auto(?:\s*-?\s*Play)?|Log|Logs|Hide(?:\s+UI)?|Skip|History|Review|Transcript|Playback|Pause|Paused|Resume|Continue|Next|Prev|Back|Close|Menu|Settings|Options|Save|Load|Confirm|Cancel|Replay|Loading\.{0,3}|Connecting\.{0,3})(?:[\s|•/·\-]+(?:Auto(?:\s*-?\s*Play)?|Log|Hide(?:\s+UI)?|Skip|History|Review|Continue|Next|Back|Close|Pause))*$/i.test(
      trimmed
    )
  ) {
    return true;
  }
  if (
    /^(?:Tap|Click|Press|Hold)(?:\s+\[?[A-Za-z0-9+/]+\]?|\s+anywhere|\s+any\s+key){0,3}\s+to\s+(?:continue|skip|hide|close|next|confirm|proceed|advance)\.?$/i.test(
      trimmed
    )
  ) {
    return true;
  }
  if (
    /^(?:\[(?:Space|Esc|Escape|Enter|Tab|Shift|Ctrl|Alt|F|E|Q|R|G|X|Y|A|B)\]\s+(?:Skip|Next|Continue|Hide|Log|Auto|Talk|Open|Interact|Close|Confirm|Cancel|Map|Bag|Examine|Investigate)\.?[\s|•/·]*){1,4}$/i.test(
      trimmed
    )
  ) {
    return true;
  }
  // Ignore taskbar clocks, dates, language tray badges, Windows Search bar chrome & OCR icon artifacts
  if (/^\d{1,2}:\d{2}(?:\s*(?:AM|PM))?$/i.test(trimmed)) return true;
  if (/^\d{1,4}[\/\-]\d{1,2}[\/\-]\d{1,4}$/.test(trimmed)) return true;
  if (/^(?:ENG|ARA|FRA|JPN|CHN|KOR|USB|Wi-Fi)$/i.test(trimmed)) return true;
  if (/^(?:Type here to search|Search Windows|Ask me anything|Search the web)/i.test(trimmed)) {
    return true;
  }

  // Ignore stroke-like OCR hallucinations on foliage/textures (e.g. "II", "ll", "vv", "| l")
  if (/^[ilI|!1oO0.,\-_*~`'"\/\\:;()+=\s]+$/.test(trimmed)) return true;

  const { cleanWords, artifactCount } = splitCleanWordsAndIconArtifacts(trimmed);
  if (artifactCount > 0 && cleanWords.length < 3) return true;
  if (
    cleanWords.length >= 1 &&
    cleanWords.length <= 4 &&
    !/[!?…]$/.test(trimmed) &&
    cleanWords.every((w) => STANDALONE_UI_LABELS.has(w))
  ) {
    return true;
  }

  const letterCount = trimmed.match(LATIN_LETTER_RX)?.length ?? 0;
  if (letterCount < 2 || !REAL_WORD_RX.test(trimmed)) return true;

  return false;
}

/**
 * Verifies that extracted OCR content contains genuine dialogue or choice lines
 * rather than visual noise or punctuation artifacts.
 */
export function hasReadableDialogueText(extracted: ExtractedGameDialogue): boolean {
  if (extracted.choicesHint.length > 0) {
    return true;
  }
  const body = extracted.bodyText.trim();
  if (!body) {
    return false;
  }
  if (/^[ilI|!1oO0.,\-_*~`'"\/\\:;()+=\s]+$/.test(body)) {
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
    if (STANDALONE_UI_LABELS.has(cleanWords[0]) || !/[.!?…]$/.test(body)) {
      return false;
    }
  }
  return REAL_WORD_RX.test(body);
}

/**
 * Canonicalizes game source text (Latin, French, Japanese, CJK) for OCR-resilient
 * duplicate suppression by stripping trailing/inline punctuation jitter and whitespace.
 */
export function canonicalizeDialogueForDedup(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-zà-ÿ0-9\u0600-\u06FF\u3040-\u30ff\u4e00-\u9faf]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Canonicalizes Arabic dialogue text by stripping BiDi isolates, Arabic diacritics
 * (tashkeel), alef/yaa/taa-marbouta variants, and punctuation for voice/subtitle dedup.
 */
export function canonicalizeArabicForDedup(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\u2066\u2067\u2068\u2069\u200E\u200F\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\u0600-\u06FFa-zA-Z0-9]+/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Counts alphanumeric/script characters used to detect genuine typewriter growth
 * while ignoring punctuation flicker between consecutive OCR passes.
 */
export function countAlphanumericGrowthChars(text: string): number {
  const matches = text.match(/[A-Za-zÀ-ÿ0-9\u0600-\u06FF\u3040-\u30ff\u4e00-\u9faf]/g);
  return matches ? matches.length : 0;
}

/**
 * Computes character-bigram Dice similarity coefficient in [0, 1].
 */
export function computeBigramDiceSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;

  const bigramsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    bigramsA.set(bg, (bigramsA.get(bg) ?? 0) + 1);
  }

  let intersections = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const count = bigramsA.get(bg) ?? 0;
    if (count > 0) {
      bigramsA.set(bg, count - 1);
      intersections += 1;
    }
  }

  return (2 * intersections) / (a.length - 1 + (b.length - 1));
}

/**
 * Returns true if two dialogue extractions represent the same on-screen line even under
 * WinRT OCR punctuation variance or 1-3 character glyph jitter over moving 3D backgrounds,
 * while strictly keeping typewriter prefixes and genuinely distinct lines separate.
 */
export function areDialoguesNearDuplicate(a: string, b: string): boolean {
  const canonA = canonicalizeDialogueForDedup(a);
  const canonB = canonicalizeDialogueForDedup(b);
  if (!canonA || !canonB) return false;
  if (canonA === canonB) return true;

  const compactA = canonA.replace(/\s+/g, '');
  const compactB = canonB.replace(/\s+/g, '');
  if (!compactA || !compactB) return false;
  if (compactA === compactB) return true;

  const minLen = Math.min(compactA.length, compactB.length);
  const maxLen = Math.max(compactA.length, compactB.length);
  if (minLen < 14) {
    return false;
  }

  // Reject typewriter growth where one string is meaningfully shorter than the complete line
  if (minLen / maxLen < 0.85) {
    return false;
  }

  return computeBigramDiceSimilarity(compactA, compactB) >= 0.88;
}

/**
 * Returns true when `longerBody` is a direct typewriter continuation/extension of an
 * incomplete `shorterBody` fragment (same opening prefix, strictly longer text).
 */
export function isDialoguePrefixExtension(shorterBody: string, longerBody: string): boolean {
  const shortCompact = canonicalizeDialogueForDedup(shorterBody).replace(/\s+/g, '');
  const longCompact = canonicalizeDialogueForDedup(longerBody).replace(/\s+/g, '');
  if (shortCompact.length < 6 || longCompact.length <= shortCompact.length + 2) {
    return false;
  }
  const probeLen = Math.max(6, Math.min(shortCompact.length - 1, 18));
  return longCompact.startsWith(shortCompact.slice(0, probeLen));
}

/**
 * Compares two translated Arabic outputs (main subtitle + choices) for spoken/semantic equivalence.
 */
export function areArabicOutputsEquivalent(
  aArabic: string,
  aChoices: ReadonlyArray<{ arabic: string }>,
  bArabic: string,
  bChoices: ReadonlyArray<{ arabic: string }>
): boolean {
  if (aChoices.length !== bChoices.length) {
    return false;
  }
  const canonA = canonicalizeArabicForDedup(aArabic);
  const canonB = canonicalizeArabicForDedup(bArabic);
  if (canonA !== canonB) {
    const minLen = Math.min(canonA.length, canonB.length);
    const maxLen = Math.max(canonA.length, canonB.length);
    if (!canonA || !canonB || minLen < 12 || minLen / maxLen < 0.88) {
      return false;
    }
    if (computeBigramDiceSimilarity(canonA, canonB) < 0.9) {
      return false;
    }
  }

  for (let i = 0; i < aChoices.length; i++) {
    if (
      canonicalizeArabicForDedup(aChoices[i].arabic) !==
      canonicalizeArabicForDedup(bChoices[i].arabic)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Normalizes line breaks from multi-line game subtitles while rejoining words split across
 * lines with a soft trailing hyphen (e.g. `sit-\nting` -> `sitting`).
 */
function joinDialogueLinesCleanly(lines: string[]): string {
  if (lines.length === 0) return '';
  let joined = lines[0];
  for (let i = 1; i < lines.length; i++) {
    const next = lines[i];
    if (/[A-Za-zÀ-ÿ]-$/.test(joined) && /^[a-zà-ÿ]/.test(next)) {
      joined = `${joined.slice(0, -1)}${next}`;
    } else {
      joined = `${joined} ${next}`;
    }
  }
  return repairOcrPunctuationAndSpacing(joined);
}

/**
 * Builds a normalized signature string to detect typewriter completion between consecutive frames.
 */
export function buildCompletenessSignature(extracted: ExtractedGameDialogue): string {
  const parts = [
    extracted.speakerHint?.trim() ?? '',
    extracted.bodyText.trim().replace(/\s+/g, ' '),
    extracted.choicesHint.map((c) => c.trim()).join('|')
  ];
  return parts.join('\n').toLowerCase();
}

function normalizeOcrLineQuirks(line: string): string {
  // WinRT OCR occasionally reads a closing bracket ']' after uppercase button labels ([RB], [LB], [LT], [RT]) as 'I' or '|'
  const fixedBrackets = line
    .trim()
    .replace(/\[([A-Z0-9+]{1,4})[Il|](?=\s|[.,!?:;]|$)/g, '[$1]');
  return repairOcrPunctuationAndSpacing(fixedBrackets);
}

/**
 * Extracts clean speaker, dialogue body, and numbered choices from OCR output,
 * including spatial filtering when capturing a full game window so HUD noise is ignored.
 */
export function extractCleanGameDialogue(
  ocrInput: StructuredOcrResult | string,
  sourceLanguage: SourceOcrLanguage = 'auto',
  restrictToLowerBandIfFullScreen = true
): ExtractedGameDialogue {
  let candidateLines: string[];

  if (typeof ocrInput === 'string') {
    candidateLines = ocrInput
      .split(/\r?\n/)
      .map((l) => normalizeOcrLineQuirks(l))
      .filter((l) => !isHudTelemetryNoiseLine(l, sourceLanguage));
  } else {
    const validBoxes: OcrLineBox[] = ocrInput.lines
      .map((b) => ({ ...b, text: normalizeOcrLineQuirks(b.text) }))
      .filter((b) => !isHudTelemetryNoiseLine(b.text, sourceLanguage));

    if (validBoxes.length === 0 && ocrInput.text.trim()) {
      candidateLines = ocrInput.text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => !isHudTelemetryNoiseLine(l, sourceLanguage));
    } else if (
      restrictToLowerBandIfFullScreen &&
      ocrInput.bitmapHeight >= 360 &&
      validBoxes.length > 0
    ) {
      // Full-window fallback capture (when no region is drawn): strictly isolate the bottom
      // subtitle/choice band so top corner quest trackers, UIDs, or Auto/Log/Skip HUD bars never speak spontaneously
      const dialogueBandCutoffY = ocrInput.bitmapHeight * 0.4;
      const lowerBand = validBoxes.filter((b) => b.y + b.h >= dialogueBandCutoffY);
      candidateLines = lowerBand.map((b) => b.text);
    } else {
      candidateLines = validBoxes.map((b) => b.text);
    }
  }

  if (candidateLines.length === 0) {
    return { speakerHint: null, bodyText: '', choicesHint: [] };
  }

  // Separate numbered/bulleted player choice lines if present at the end
  const choicesHint: string[] = [];
  const narrativeLines: string[] = [];
  const choicePattern = /^(?:\[(\d+)\]|(\d+)[.)]|([▸►>•]))\s+(.{2,})$/;

  for (const line of candidateLines) {
    const m = line.match(choicePattern);
    if (m) {
      choicesHint.push(m[4].trim());
    } else {
      narrativeLines.push(line);
    }
  }

  if (narrativeLines.length === 0) {
    return { speakerHint: null, bodyText: '', choicesHint };
  }

  // Case 1: "[SPEAKER]: Dialogue..." or "SPEAKER: Dialogue..." on first narrative line
  const bracketColonMatch = narrativeLines[0].match(
    /^\[([A-Za-zÀ-ÿ0-9 .'_’-]{2,26})\]:\s*(.*)$/
  );
  const colonMatch =
    bracketColonMatch ?? narrativeLines[0].match(/^([A-Za-zÀ-ÿ0-9 .'_’-]{2,28}):\s*(.*)$/);
  if (colonMatch) {
    const speaker = colonMatch[1].trim();
    const restFirstLine = colonMatch[2].trim();
    const remaining = joinDialogueLinesCleanly(
      [restFirstLine, ...narrativeLines.slice(1)].filter(Boolean)
    );
    if (remaining.length > 0 || choicesHint.length > 0) {
      return { speakerHint: speaker, bodyText: remaining, choicesHint };
    }
  }

  // Case 2: Short ALL-CAPS or Title-Case character nameplate on line 1 followed by dialogue on line 2+
  if (
    narrativeLines.length >= 2 &&
    isLikelySpeakerNameplate(narrativeLines[0], narrativeLines[1])
  ) {
    return {
      speakerHint: narrativeLines[0].trim(),
      bodyText: joinDialogueLinesCleanly(narrativeLines.slice(1)),
      choicesHint
    };
  }

  return {
    speakerHint: null,
    bodyText: joinDialogueLinesCleanly(narrativeLines),
    choicesHint
  };
}

/**
 * Convenience helper returning speaker hint and normalized dialogue body from raw OCR text.
 */
export function splitSpeakerFromOcrText(rawOcr: string): {
  speakerHint: string | null;
  bodyText: string;
} {
  const res = extractCleanGameDialogue(rawOcr, 'auto');
  return { speakerHint: res.speakerHint, bodyText: res.bodyText };
}

const META_REFUSAL_PATTERNS = [
  /لا يوجد (?:نص|حوار|ترجمة|كلام)/i,
  /(?:الصورة|المشهد) (?:فارغ|فارغة|لا يحتو|لا تتضمن)/i,
  /لم (?:يتم العثور|أجد|يظهر) (?:على )?(?:أي )?(?:نص|حوار)/i,
  /الترجمة العربية السلسة/i,
  /الترجمة العربية الطبيعية السلسة/i,
  /\bno\s+(?:visible\s+)?(?:dialogue|text|subtitles?)\b/i,
  /\bi\s+(?:cannot|can't|unable)\s+(?:see|read|extract)\b/i
];

/**
 * Guards AI Vision responses against prompt leakage, meta-refusal messages,
 * ungrounded empty-original hallucinations, and pure HUD telemetry strings (FPS/HP/keys).
 */
export function isInvalidOrHallucinatedVisionOutput(
  payload: {
    hasDialogue: boolean;
    arabic: string;
    original: string;
    choices: ReadonlyArray<unknown>;
  },
  sourceLanguage: SourceOcrLanguage,
  isFullScreenFallbackRegion: boolean
): boolean {
  if (!payload.hasDialogue) {
    return true;
  }

  const arabicTrimmed = payload.arabic.trim();
  const hasChoices = payload.choices.length > 0;
  if (!arabicTrimmed && !hasChoices) {
    return true;
  }

  if (META_REFUSAL_PATTERNS.some((rx) => rx.test(arabicTrimmed))) {
    return true;
  }

  if (!hasChoices && !REAL_WORD_RX.test(arabicTrimmed)) {
    return true;
  }

  // Enforce visual grounding: if no dialogue choices exist, Vision must report readable source text
  const origTrimmed = payload.original.trim();
  if (!hasChoices) {
    if (!REAL_WORD_RX.test(origTrimmed)) {
      return true;
    }
    const checked = extractCleanGameDialogue(
      origTrimmed,
      sourceLanguage,
      isFullScreenFallbackRegion
    );
    if (!hasReadableDialogueText(checked)) {
      return true;
    }
  }

  return false;
}
