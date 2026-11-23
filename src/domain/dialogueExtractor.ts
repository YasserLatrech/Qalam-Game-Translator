import type {
  OcrLineBox,
  SourceOcrLanguage,
  StructuredOcrResult
} from '../shared/types';
import {
  areArabicOutputsEquivalent,
  areDialoguesNearDuplicate,
  areDialoguesSameActiveLine,
  canonicalizeArabicForDedup,
  canonicalizeDialogueForDedup,
  computeBigramDiceSimilarity,
  countAlphanumericGrowthChars,
  isDialoguePrefixExtension
} from './dialogueDeduplication';
import {
  isLikelySpeakerNameplate,
  repairOcrPunctuationAndSpacing
} from './dialogueTextNormalizer';
import {
  hasReadableDialogueText,
  isHudTelemetryNoiseLine,
  REAL_WORD_RX
} from './ocrNoiseFilter';

export {
  areArabicOutputsEquivalent,
  areDialoguesNearDuplicate,
  areDialoguesSameActiveLine,
  canonicalizeArabicForDedup,
  canonicalizeDialogueForDedup,
  computeBigramDiceSimilarity,
  countAlphanumericGrowthChars,
  hasReadableDialogueText,
  isDialoguePrefixExtension,
  isHudTelemetryNoiseLine
};

/**
 * Clean dialogue structure extracted from raw or boxed game OCR output.
 */
export interface ExtractedGameDialogue {
  speakerHint: string | null;
  bodyText: string;
  choicesHint: string[];
}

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

function normalizeOcrLineQuirks(line: string): string {
  const fixedBrackets = line
    .trim()
    .replace(/\[([A-Z0-9+]{1,4})[Il|](?=\s|[.,!?:;]|$)/g, '[$1]')
    .replace(/\((RB|LB|RT|LT|RS|LS)[Il|](?=\s|[.,!?:;]|$)/g, '[$1]');
  return repairOcrPunctuationAndSpacing(fixedBrackets);
}

/** Builds a normalized signature string to detect typewriter completion between frames. */
export function buildCompletenessSignature(extracted: ExtractedGameDialogue): string {
  return [
    extracted.speakerHint?.trim() ?? '',
    extracted.bodyText.trim().replace(/\s+/g, ' '),
    extracted.choicesHint.map((c) => c.trim()).join('|')
  ]
    .join('\n')
    .toLowerCase();
}

const CLAUSE_BEFORE_COLON_STOPWORDS =
  /\b(?:is|am|are|was|were|be|been|have|has|had|do|did|does|will|would|can|could|should|may|might|must|why|what|when|where|who|whom|whose|which|how|this|that|these|those|here|there|only|just|all|every|each|some|any|one|two|three|remember|know|knew|say|said|told|mean|means|note|rule|truth|fact|problem|reason|plan|hint|tip|warning|answer|question|step|part|listen|wait)\b/i;

function isValidUnbracketedColonSpeaker(prefix: string, bodyRest: string): boolean {
  const trimmed = prefix.trim();
  if (trimmed.length < 2 || trimmed.length > 26 || bodyRest.length === 0) {
    return false;
  }
  if (/^\d+$/.test(trimmed) || /(?:[.]{2,}|[,!?;—"“”'()])/.test(trimmed)) {
    return false;
  }
  if (/\.(?!\s|$)/.test(trimmed)) {
    return false;
  }
  if (CLAUSE_BEFORE_COLON_STOPWORDS.test(trimmed)) {
    return false;
  }
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length > 3) {
    return false;
  }
  return isLikelySpeakerNameplate(trimmed, bodyRest);
}

/**
 * Extracts speaker, dialogue body, and numbered choices from OCR output while isolating
 * the lower subtitle band when capturing full-screen frames without a manual region.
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
      const dialogueBandCutoffY = ocrInput.bitmapHeight * 0.4;
      candidateLines = validBoxes
        .filter((b) => b.y + b.h >= dialogueBandCutoffY)
        .map((b) => b.text);
    } else {
      candidateLines = validBoxes.map((b) => b.text);
    }
  }

  if (candidateLines.length === 0) {
    return { speakerHint: null, bodyText: '', choicesHint: [] };
  }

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

  const bracketColonMatch = narrativeLines[0].match(
    /^\[([A-Za-zÀ-ÿ0-9 .'_’-]{2,26})\]:\s*(.*)$/
  );
  const rawColonMatch =
    bracketColonMatch ?? narrativeLines[0].match(/^([A-Za-zÀ-ÿ0-9 .'_’-]{2,28}):\s*(.*)$/);
  if (rawColonMatch) {
    const speaker = rawColonMatch[1].trim();
    const restFirstLine = rawColonMatch[2].trim();
    const remaining = joinDialogueLinesCleanly(
      [restFirstLine, ...narrativeLines.slice(1)].filter(Boolean)
    );
    const isValidSpeaker =
      bracketColonMatch !== null ||
      (remaining.length > 0 && isValidUnbracketedColonSpeaker(speaker, remaining));
    if (isValidSpeaker && (remaining.length > 0 || choicesHint.length > 0)) {
      return { speakerHint: speaker, bodyText: remaining, choicesHint };
    }
  }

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

/** Convenience helper returning speaker hint and normalized dialogue body from raw OCR text. */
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
 * Guards AI Vision/text responses against prompt leakage, meta-refusal messages,
 * ungrounded empty-original hallucinations, and pure HUD telemetry.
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
  if (!payload.hasDialogue) return true;

  const arabicTrimmed = payload.arabic.trim();
  const hasChoices = payload.choices.length > 0;
  if (!arabicTrimmed && !hasChoices) return true;
  if (META_REFUSAL_PATTERNS.some((rx) => rx.test(arabicTrimmed))) return true;
  if (!hasChoices && !REAL_WORD_RX.test(arabicTrimmed)) return true;

  const origTrimmed = payload.original.trim();
  if (!hasChoices) {
    if (!REAL_WORD_RX.test(origTrimmed)) return true;
    const checked = extractCleanGameDialogue(
      origTrimmed,
      sourceLanguage,
      isFullScreenFallbackRegion
    );
    if (!hasReadableDialogueText(checked)) return true;
  }

  return false;
}
