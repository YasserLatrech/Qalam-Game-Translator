import { AiStructuredPayloadSchema, type AiStructuredPayload } from '../shared/schemas';

const RLI = '\u2067'; // Right-to-Left Isolate
const LRI = '\u2066'; // Left-to-Right Isolate
const PDI = '\u2069'; // Pop Directional Isolate

const ARABIC_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

export function stripDirectionalIsolates(input: string): string {
  return input.replace(/[\u2066\u2067\u2068\u2069\u200E\u200F]/g, '');
}

export function cleanMarkdownAndQuotes(raw: string): string {
  let cleaned = stripDirectionalIsolates(raw).trim();

  // Remove markdown bold/italic asterisks
  cleaned = cleaned.replace(/\*\*([^*]+)\*\*/g, '$1');
  cleaned = cleaned.replace(/\*([^*]+)\*/g, '$1');

  // Remove wrapping outer quotes if the whole string is quoted
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"') && cleaned.length > 2) ||
    (cleaned.startsWith('“') && cleaned.endsWith('”') && cleaned.length > 2)
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  // Collapse multiple spaces while preserving intentional single spaces
  cleaned = cleaned.replace(/[ \t]{2,}/g, ' ');
  return cleaned.trim();
}

/**
 * Strips an accidentally echoed speaker prefix (`داتش: ...` or `DUTCH: ...`) from the start of
 * the localized dialogue body when the speaker badge is already populated separately.
 */
export function stripRedundantSpeakerPrefix(
  arabicText: string,
  speakerAr: string | null | undefined,
  speakerOriginal: string | null | undefined
): string {
  let trimmed = arabicText.trim();
  const candidates = [speakerAr?.trim(), speakerOriginal?.trim()].filter(
    (s): s is string => Boolean(s && s.length >= 2)
  );
  if (candidates.length === 0 || !trimmed) {
    return trimmed;
  }

  for (const name of candidates) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const prefixRx = new RegExp(`^${escaped}\\s*[:：\\-—]\\s*(.+)$`, 'i');
    const match = trimmed.match(prefixRx);
    if (match && match[1].trim().length > 0) {
      trimmed = match[1].trim();
      break;
    }
  }
  return trimmed;
}

export function normalizeArabicPunctuation(input: string): string {
  if (!ARABIC_CHAR_REGEX.test(input)) {
    return input;
  }

  let out = input;

  // Normalize spaced OCR dots (". . ." or "..") and unicode ellipsis into clean "..."
  out = out.replace(/…/g, '...');
  out = out.replace(/(?:\.\s+){2,}\./g, '...');
  out = out.replace(/\.{4,}/g, '...');

  // Remove stray spaces BEFORE punctuation marks (including after closing quotes/parens)
  out = out.replace(/([\u0600-\u06FF"”»)\]])\s+(\.{3}|[.,،;؛?؟!:])/g, '$1$2');

  // Convert ANY non-numeric Latin comma in an Arabic line into Arabic comma '،'
  out = out.replace(/(?<!\d),(?!\d)/g, '،');
  out = out.replace(/([\u0600-\u06FFA-Za-z0-9"”’»)\]])\s*;/g, '$1؛');
  out = out.replace(/([\u0600-\u06FFA-Za-z0-9"”’»)\]])\s*\?/g, '$1؟');

  // Clean stray internal spacing inside parentheses and quotation marks
  out = out.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
  out = out.replace(/«\s+/g, '«').replace(/\s+»/g, '»');

  // Ensure a clean single space AFTER Arabic punctuation before an Arabic word, opening quote/paren, or colon-quote
  out = out.replace(/(\.{3}|[،؛.!؟:])([\u0600-\u06FF«(])/g, '$1 $2');
  out = out.replace(/:\s*"/g, ': "');

  return out.replace(/[ \t]{2,}/g, ' ').trim();
}

/**
 * Isolates embedded game button prompts ([RB], [L1], (Lv. 12), +250 HP) and
 * multi-word Latin titles ("Astral Express") inside a single Unicode LRI...PDI island
 * so multi-word English phrases never invert order inside RTL Arabic lines.
 */
export function isolateEmbeddedLatinTokens(input: string): string {
  if (!ARABIC_CHAR_REGEX.test(input)) {
    return input;
  }

  const tokenPattern =
    /(\[[A-Za-z0-9+_/\-\s]+\]|\([A-Za-z0-9+_.,/\-\s]+\)|[+-]?\d[\d,.]*\s*[A-Za-z%]+|[A-Za-z](?:[A-Za-z0-9_+.:'’/-]*[A-Za-z0-9_+%])?(?:[ \t]+[A-Za-z0-9](?:[A-Za-z0-9_+.:'’/-]*[A-Za-z0-9_+%])?)*)/g;

  const isolated = input.replace(tokenPattern, (match) => `${LRI}${match}${PDI}`);
  return `${RLI}${isolated}${PDI}`;
}

export function formatArabicSubtitle(raw: string): string {
  const cleaned = cleanMarkdownAndQuotes(raw);
  if (!cleaned) {
    return '';
  }
  const punctuated = normalizeArabicPunctuation(cleaned);
  return isolateEmbeddedLatinTokens(punctuated);
}

/**
 * Splits long Arabic subtitles into visually balanced lines (cinema subtitle standard),
 * preferring natural pause punctuation (، ؛ . — !) near the midpoint.
 */
export function balanceArabicSubtitleLines(
  rawOrFormatted: string,
  maxCharsPerLine = 54
): string[] {
  const plain = normalizeArabicPunctuation(cleanMarkdownAndQuotes(rawOrFormatted));
  if (!plain) {
    return [];
  }

  // Respect explicit newlines if multi-speaker dialogue
  if (plain.includes('\n')) {
    return plain
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .flatMap((line) => balanceSingleParagraph(line, maxCharsPerLine));
  }

  return balanceSingleParagraph(plain, maxCharsPerLine);
}

function balanceSingleParagraph(plain: string, maxCharsPerLine: number): string[] {
  if (plain.length <= maxCharsPerLine) {
    return [isolateEmbeddedLatinTokens(plain)];
  }

  const words = plain.split(/\s+/).filter(Boolean);
  if (words.length <= 2) {
    return [isolateEmbeddedLatinTokens(plain)];
  }

  // For typical 2-line subtitles (up to 2.2x maxCharsPerLine), find optimal balanced split
  if (plain.length <= maxCharsPerLine * 2.25) {
    const midpoint = plain.length / 2;
    let bestSplitIndex = 1;
    let bestScore = Number.POSITIVE_INFINITY;

    let runningLen = 0;
    for (let i = 1; i < words.length; i++) {
      runningLen += (i === 1 ? 0 : 1) + words[i - 1].length;
      const distance = Math.abs(runningLen - midpoint);
      const prevWord = words[i - 1];
      const endsWithPause = /[،؛.!؟—:]$/.test(prevWord);
      // Reward splitting right after a natural punctuation pause
      const score = endsWithPause ? distance * 0.55 : distance;

      if (score < bestScore) {
        bestScore = score;
        bestSplitIndex = i;
      }
    }

    const line1 = words.slice(0, bestSplitIndex).join(' ');
    const line2 = words.slice(bestSplitIndex).join(' ');
    return [isolateEmbeddedLatinTokens(line1), isolateEmbeddedLatinTokens(line2)];
  }

  // Longer lore paragraphs: greedy balanced chunks
  const targetLines = Math.ceil(plain.length / maxCharsPerLine);
  const idealLineLen = Math.ceil(plain.length / targetLines);
  const lines: string[] = [];
  let currentWords: string[] = [];
  let currentLen = 0;

  for (const word of words) {
    const nextLen = currentLen === 0 ? word.length : currentLen + 1 + word.length;
    if (currentWords.length > 0 && nextLen > idealLineLen + 6 && lines.length < targetLines - 1) {
      lines.push(isolateEmbeddedLatinTokens(currentWords.join(' ')));
      currentWords = [word];
      currentLen = word.length;
    } else {
      currentWords.push(word);
      currentLen = nextLen;
    }
  }
  if (currentWords.length > 0) {
    lines.push(isolateEmbeddedLatinTokens(currentWords.join(' ')));
  }

  return lines;
}

/**
 * Resiliently parses structured JSON returned by Vision/Text AI models,
 * handling markdown code fences or falling back cleanly to plain Arabic text.
 */
export function parseAiStructuredResponse(rawText: string): AiStructuredPayload {
  // Strip reasoning <think> / <thinking> blocks emitted by reasoning models before extracting JSON
  const withoutThinking = rawText
    .replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '')
    .replace(/<think(?:ing)?>[\s\S]*$/gi, '')
    .trim();

  if (!withoutThinking) {
    return {
      hasDialogue: false,
      kind: 'dialogue',
      speaker: null,
      speakerOriginal: null,
      arabic: '',
      choices: [],
      original: ''
    };
  }

  // Strip ```json ... ``` fences if present
  const fenceMatch = withoutThinking.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : withoutThinking;

  // Locate outermost JSON object `{...}` or single-element JSON array `[{...}]`
  const firstBracket = candidate.indexOf('[');
  const lastBracket = candidate.lastIndexOf(']');
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');

  if (
    firstBracket !== -1 &&
    lastBracket > firstBracket &&
    (firstBrace === -1 || firstBracket < firstBrace)
  ) {
    try {
      const parsedArr: unknown = JSON.parse(candidate.slice(firstBracket, lastBracket + 1));
      if (Array.isArray(parsedArr) && parsedArr.length > 0) {
        const validatedArrItem = AiStructuredPayloadSchema.safeParse(parsedArr[0]);
        if (validatedArrItem.success) {
          return validatedArrItem.data;
        }
      }
    } catch {
      // Fall through to object brace extraction
    }
  }

  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const jsonSlice = candidate.slice(firstBrace, lastBrace + 1);
    try {
      const rawObj: unknown = JSON.parse(jsonSlice);
      const unwrapped = Array.isArray(rawObj) && rawObj.length > 0 ? rawObj[0] : rawObj;
      const validated = AiStructuredPayloadSchema.safeParse(unwrapped);
      if (validated.success) {
        return validated.data;
      }
    } catch {
      // Fall through to truncated JSON recovery
    }
  }

  // Recover cleanly if a Vision/LLM response truncated before closing braces
  if (candidate.startsWith('{') || candidate.includes('"hasDialogue"')) {
    const hasDialogueMatch = candidate.match(/"hasDialogue"\s*:\s*(true|false)/i);
    if (hasDialogueMatch && hasDialogueMatch[1].toLowerCase() === 'false') {
      return {
        hasDialogue: false,
        kind: 'dialogue',
        speaker: null,
        speakerOriginal: null,
        arabic: '',
        choices: [],
        original: ''
      };
    }

    const extractJsonStrField = (field: string): string => {
      // Match strictly up to the closing delimiter before the next JSON key/brace so unescaped inner dialogue quotes survive
      const delimitedRx = new RegExp(
        `"${field}"\\s*:\\s*"([\\s\\S]*?)"\\s*(?=,\\s*"(?:hasDialogue|kind|speaker|speakerOriginal|arabic|arabicSpoken|choices|original)"\\s*:|\\}\\s*$)`,
        's'
      );
      const dm = candidate.match(delimitedRx);
      if (dm) {
        return dm[1].replace(/\\"/g, '"').replace(/\\n/g, '\n');
      }
      const rx = new RegExp(`"${field}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`, 's');
      const m = candidate.match(rx);
      if (!m) return '';
      try {
        return JSON.parse(`"${m[1]}"`) as string;
      } catch {
        return m[1];
      }
    };

    const recoveredArabic = extractJsonStrField('arabic').trim();
    const recoveredOriginal = extractJsonStrField('original').trim();
    const recoveredSpeaker = extractJsonStrField('speaker').trim() || null;
    const recoveredSpeakerOrig = extractJsonStrField('speakerOriginal').trim() || null;
    const recoveredSpoken = extractJsonStrField('arabicSpoken').trim() || undefined;

    if (recoveredArabic.length > 0) {
      return {
        hasDialogue: true,
        kind: 'dialogue',
        speaker: recoveredSpeaker && recoveredSpeaker !== 'null' ? recoveredSpeaker : null,
        speakerOriginal:
          recoveredSpeakerOrig && recoveredSpeakerOrig !== 'null' ? recoveredSpeakerOrig : null,
        arabic: recoveredArabic,
        arabicSpoken: recoveredSpoken,
        choices: [],
        original: recoveredOriginal
      };
    }

    return {
      hasDialogue: false,
      kind: 'dialogue',
      speaker: null,
      speakerOriginal: null,
      arabic: '',
      choices: [],
      original: ''
    };
  }

  // Plain text fallback (never leak partial/broken JSON syntax as game subtitles)
  const cleanedPlain = cleanMarkdownAndQuotes(withoutThinking);
  if (
    !cleanedPlain ||
    /^[{[\]"`]/.test(cleanedPlain) ||
    /"(?:hasDialogue|arabic|speakerOriginal|choices)"\s*:/.test(cleanedPlain)
  ) {
    return {
      hasDialogue: false,
      kind: 'dialogue',
      speaker: null,
      speakerOriginal: null,
      arabic: '',
      choices: [],
      original: ''
    };
  }
  return {
    hasDialogue: true,
    kind: 'dialogue',
    speaker: null,
    speakerOriginal: null,
    arabic: cleanedPlain,
    choices: [],
    original: ''
  };
}
