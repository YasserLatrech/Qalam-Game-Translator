import {
  ARABIC_MT_POLISH_REPLACEMENTS,
  ENGLISH_GAME_IDIOM_REWRITES
} from './dictionaries/gameLexicon';
import {
  extractProperNamesFromDialogue,
  hasExactPhoneticOverride,
  isLikelySpeakerNameplate,
  transliterateLatinNameToArabic
} from './phoneticNames';

export {
  extractProperNamesFromDialogue,
  hasExactPhoneticOverride,
  isLikelySpeakerNameplate,
  transliterateLatinNameToArabic
};

/**
 * Repairs OCR punctuation and spacing glitches before translation:
 * normalizes ellipses/quotes and inserts missing word boundaries after punctuation
 * without breaking decimals (`1,250`) or initials (`U.S.`).
 */
export function repairOcrPunctuationAndSpacing(raw: string): string {
  if (!raw) return '';

  let out = raw
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    // Repair stray OCR spaces inside English & French contractions ("don 't", "can' t", "I 'm", "qu 'on", "l 'aube")
    .replace(/\b([A-Za-zÀ-ÿ]+)\s+'\s*(t|s|re|ve|ll|d|m)\b/gi, "$1'$2")
    .replace(/\b([A-Za-zÀ-ÿ]+)'\s+(t|s|re|ve|ll|d|m)\b/gi, "$1'$2")
    .replace(/\b(qu|l|d|n|c|j|m|t|s)\s+'\s*([a-zà-ÿ])/gi, "$1'$2")
    .replace(/\b(qu|l|d|n|c|j|m|t|s)'\s+([a-zà-ÿ])/gi, "$1'$2")
    // Repair WinRT OCR misreads of "I'm", "I'll", "I've", "I'd" as "l'm" / "|'m"
    .replace(/(?<![A-Za-zÀ-ÿ])[l|]\s*'\s*(m|ll|ve|d)\b/g, "I'$1")
    // Strip stray OCR box-border pipe artifacts at line edges (recovering "| don't" -> "I don't")
    .replace(/^\s*\|+\s*(?=[A-Za-zÀ-ÿ0-9"'(\[])/g, (m, _off, full) => {
      const after = String(full).slice(m.length);
      return /^(?:don't|do|did|didn't|think|know|am|was|will|won't|can|can't|could|couldn't|would|wouldn't|have|haven't|had|need|want|must|should|see|hear|feel|just|never|always|still|really|guess|swear|promise|hate|love|mean|hope|wish|believe|thought|knew|saw|heard|told|said)\b/i.test(
        after
      )
        ? 'I '
        : '';
    })
    .replace(/\s*\|+\s*$/g, '')
    .replace(/[…‥]+/g, '...')
    .replace(/(?:[.,]\s*){2,}\./g, '...')
    .replace(/\.{2,}/g, '...')
    .replace(/\s+([,;:!?])/g, '$1')
    .replace(/([^\s.])\s+\.(?!\.)/g, '$1.')
    .replace(/([A-Za-zÀ-ÿ0-9'"])\s+\.\.\./g, '$1...')
    // Never insert a space before closing quotes/brackets after punctuation or ellipses!
    .replace(/\.\.\.([A-Za-zÀ-ÿ(\[])/g, '... $1')
    .replace(/([A-Za-zÀ-ÿ'"\]\)])\s*,\s*([A-Za-zÀ-ÿ(\[])/g, '$1, $2')
    .replace(/([!?;])([A-Za-zÀ-ÿ0-9(\[])/g, '$1 $2')
    .replace(/([A-Za-zÀ-ÿ]):([A-Za-zÀ-ÿ(\[])/g, '$1: $2')
    .replace(
      /\b([A-Za-zÀ-ÿ]{2,})\.([A-Za-zÀ-ÿ]{2,})/g,
      (full, left: string, right: string) => {
        const rightLower = right.toLowerCase();
        if (
          rightLower === 'com' ||
          rightLower === 'net' ||
          rightLower === 'org' ||
          rightLower === 'exe'
        ) {
          return full;
        }
        return `${left}. ${right}`;
      }
    )
    .replace(/\b([A-Za-zÀ-ÿ]{2,})\.([A-ZÀ-Ý])\b/g, '$1. $2');

  return out.replace(/[ \t]{2,}/g, ' ').trim();
}

/**
 * Rewrites idiomatic English game/RPG expressions into direct phrasing before MT fallback.
 */
export function rewriteEnglishGameIdiomsForTranslation(text: string): string {
  let out = text;
  for (const [pattern, replacement] of ENGLISH_GAME_IDIOM_REWRITES) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/**
 * Polishes fallback or lightly-reworded Arabic lines to remove literal idiom calques.
 */
export function polishArabicGameTranslation(arabic: string): string {
  let out = arabic.trim();
  for (const [pattern, replacement] of ARABIC_MT_POLISH_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}
