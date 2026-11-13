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

/**
 * Filters out non-dialogue game HUD telemetry (FPS, GPU stats, compass letters,
 * resolution badges, OCR foliage hallucinations, and Arabic overlay feedback loops).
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
  // Ignore stroke-like OCR hallucinations on foliage/textures (e.g. "II", "ll", "vv", "| l")
  if (/^[ilI|!1oO0.,\-_*~`'"\/\\:;()+=\s]+$/.test(trimmed)) return true;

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
  return REAL_WORD_RX.test(body);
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
      validBoxes.length > 1
    ) {
      // Full-window fallback capture (when no region is drawn): focus on lower subtitle band
      const dialogueBandCutoffY = ocrInput.bitmapHeight * 0.45;
      const lowerBand = validBoxes.filter((b) => b.y + b.h >= dialogueBandCutoffY);
      const lowerCharCount = lowerBand.reduce((acc, b) => acc + b.text.length, 0);

      candidateLines =
        lowerBand.length > 0 && lowerCharCount >= 4
          ? lowerBand.map((b) => b.text)
          : validBoxes.map((b) => b.text);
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

  // Case 1: "SPEAKER: Dialogue..." on first narrative line
  const colonMatch = narrativeLines[0].match(/^([A-Za-zÀ-ÿ0-9 .'_’-]{2,28}):\s*(.*)$/);
  if (colonMatch) {
    const speaker = colonMatch[1].trim();
    const restFirstLine = colonMatch[2].trim();
    const remaining = repairOcrPunctuationAndSpacing(
      [restFirstLine, ...narrativeLines.slice(1)].filter(Boolean).join(' ')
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
      bodyText: repairOcrPunctuationAndSpacing(narrativeLines.slice(1).join(' ')),
      choicesHint
    };
  }

  return {
    speakerHint: null,
    bodyText: repairOcrPunctuationAndSpacing(narrativeLines.join(' ')),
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
