import crypto from 'node:crypto';
import type { AiStructuredPayload } from '../shared/schemas';
import type { AiProviderId, AppSettings, DialogueTranslation } from '../shared/types';
import {
  balanceArabicSubtitleLines,
  cleanMarkdownAndQuotes,
  formatArabicSubtitle,
  normalizeArabicPunctuation,
  stripRedundantSpeakerPrefix
} from './arabicFormatter';
import { polishArabicGameTranslation } from './dialogueTextNormalizer';

/**
 * Pure domain builder converting an AI structured localization payload into a display-ready
 * DialogueTranslation entity with polished Fusha, formatted subtitles, balanced lines, and speaker hygiene.
 */
export function buildDialogueTranslation(
  payload: AiStructuredPayload,
  providerId: AiProviderId,
  latencyMs: number,
  appearance: AppSettings['appearance'],
  previewDataUrl?: string
): DialogueTranslation {
  const cleanArabic = polishArabicGameTranslation(
    normalizeArabicPunctuation(cleanMarkdownAndQuotes(payload.arabic))
  );
  const cleanSpoken = payload.arabicSpoken?.trim()
    ? polishArabicGameTranslation(
        normalizeArabicPunctuation(cleanMarkdownAndQuotes(payload.arabicSpoken))
      )
    : undefined;
  const maxChars = appearance.balanceLines ? appearance.maxCharsPerLine : 500;

  const cleanSpeaker = payload.speaker
    ? normalizeArabicPunctuation(cleanMarkdownAndQuotes(payload.speaker))
    : null;

  const dedupedBodyArabic = stripRedundantSpeakerPrefix(
    cleanArabic,
    cleanSpeaker,
    payload.speakerOriginal
  );

  const formattedChoices = (payload.choices ?? []).map((c, idx) => ({
    index: c.index ?? idx + 1,
    arabic: formatArabicSubtitle(c.arabic),
    original: c.original
  }));

  return {
    id: crypto.randomUUID(),
    timestamp: Date.now(),
    hasDialogue: true,
    kind: formattedChoices.length > 0 ? 'choices' : payload.kind,
    speaker: cleanSpeaker && cleanSpeaker !== 'null' ? cleanSpeaker : null,
    speakerOriginal:
      payload.speakerOriginal && payload.speakerOriginal !== 'null'
        ? payload.speakerOriginal
        : null,
    arabicRaw: dedupedBodyArabic,
    arabicSpoken: cleanSpoken,
    arabicFormatted: formatArabicSubtitle(dedupedBodyArabic),
    arabicLines: balanceArabicSubtitleLines(dedupedBodyArabic, maxChars),
    choices: formattedChoices,
    originalText: payload.original,
    providerUsed: providerId,
    latencyMs,
    fromCache: false,
    previewDataUrl
  };
}
