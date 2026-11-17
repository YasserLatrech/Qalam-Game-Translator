import {
  COMMON_ABBREVIATIONS,
  EXACT_PHONETIC_OVERRIDES,
  NON_NAME_CAPITALIZED_WORDS,
  SENTENCE_STARTER_NON_NAMES,
  SPEAKER_ROLE_ARABIC,
  TITLE_PREFIX_ARABIC
} from './dictionaries/gameLexicon';

const PARTICLES = new Set(['of', 'the', 'de', 'da', 'di', 'van', 'von', 'al', 'el', 'la', 'le']);
const NAMEPLATE_OPENERS = new Set([
  'keep', 'hold', 'stay', 'wait', 'look', 'listen', 'we', 'you', 'they', 'he', 'she',
  'it', 'this', 'that', 'what', 'where', 'when', 'why', 'how', 'who', 'do', 'don',
  "don't", 'can', 'let', "let's"
]);

/** Determines whether Line 1 of a multi-line OCR block is a Character Nameplate. */
export function isLikelySpeakerNameplate(line1: string, line2?: string): boolean {
  const trimmed = line1.trim();
  if (trimmed.length < 2 || trimmed.length > 28 || /[.!?,;…"']$/.test(trimmed)) {
    return false;
  }
  if (SPEAKER_ROLE_ARABIC[trimmed.toLowerCase()]) {
    return true;
  }

  if (/^[A-ZÀ-Ý][A-ZÀ-Ý0-9 _.'-]+$/.test(trimmed)) {
    return !(line2 && line2.trim().length <= trimmed.length && trimmed.includes(' '));
  }

  const words = trimmed.split(/\s+/);
  if (words.length < 1 || words.length > 4) return false;

  if (words.length === 1) {
    const cleanWord = words[0].replace(/['’]s$/i, '').toLowerCase();
    return !SENTENCE_STARTER_NON_NAMES.has(cleanWord) && /^[A-ZÀ-Ý][A-Za-zÀ-ÿ0-9.'’-]*$/.test(words[0]);
  }

  const firstLower = words[0].replace(/\.$/, '').toLowerCase();
  if (
    firstLower === 'the' &&
    words.length === 2 &&
    SENTENCE_STARTER_NON_NAMES.has(words[1].toLowerCase())
  ) {
    return false;
  }
  if (words[1] === 'I' || words[1]?.startsWith("I'") || NAMEPLATE_OPENERS.has(firstLower)) {
    return false;
  }

  return words.every((w, idx) => {
    if (idx > 0 && (PARTICLES.has(w.toLowerCase()) || /^\d+(?:st|nd|rd|th)?$/i.test(w))) {
      return true;
    }
    return /^[A-ZÀ-Ý][A-Za-zÀ-ÿ0-9.'’-]*$/.test(w);
  });
}

function isSentenceStartBefore(text: string, wordStartIndex: number): boolean {
  let i = wordStartIndex - 1;
  while (i >= 0 && /\s/.test(text[i])) i--;
  if (i < 0) return true;

  const prevChar = text[i];
  if (prevChar === '"' || prevChar === "'" || prevChar === '(' || prevChar === '[' || prevChar === '—') {
    let j = i - 1;
    while (j >= 0 && /\s/.test(text[j])) j--;
    return j < 0 || /[.!?:;\n]/.test(text[j]);
  }
  if (prevChar === '!' || prevChar === '?' || prevChar === ':' || prevChar === '\n') {
    return true;
  }
  if (prevChar === '.') {
    const abbrMatch = text.slice(0, i).match(/\b([A-Za-z]{1,5})$/);
    return !(abbrMatch && COMMON_ABBREVIATIONS.has(abbrMatch[1].toLowerCase()));
  }
  return false;
}

/** Extracts proper character names while ignoring pronouns, contractions, and Title-Case UI items. */
export function extractProperNamesFromDialogue(
  repairedText: string,
  knownNames: ReadonlySet<string> = new Set()
): string[] {
  const found = new Set<string>();
  const knownLower = new Set(Array.from(knownNames, (n) => n.toLowerCase()));

  if (/\bMarch\s+7th\b/.test(repairedText)) found.add('March 7th');
  if (/\bAstral\s+Express\b/.test(repairedText)) found.add('Astral Express');

  const alphaWords = repairedText.match(/[A-Za-zÀ-ÿ]+/g) ?? [];
  const capWordsCount = alphaWords.filter((w) => /^[A-ZÀ-Ý]/.test(w)).length;
  const isTitleCaseBanner = alphaWords.length >= 3 && capWordsCount / alphaWords.length >= 0.8;

  const wordRegex = /\b([A-ZÀ-Ý][a-zà-ÿ'’-]{1,22})(?:\s+([A-ZÀ-Ý][a-zà-ÿ'’-]{1,22}))?\b/g;
  let match: RegExpExecArray | null;

  while ((match = wordRegex.exec(repairedText)) !== null) {
    const startIdx = match.index;
    const rawFirst = match[1];
    const rawSecond = match[2];
    const cleanFirst = rawFirst.replace(/['’]s$/i, '');
    const firstLower = cleanFirst.toLowerCase();

    if (isTitleCaseBanner) {
      if (knownLower.has(firstLower) || EXACT_PHONETIC_OVERRIDES[firstLower]) {
        found.add(cleanFirst);
      }
      if (rawSecond) {
        const cleanSec = rawSecond.replace(/['’]s$/i, '');
        const secLower = cleanSec.toLowerCase();
        if (knownLower.has(secLower) || EXACT_PHONETIC_OVERRIDES[secLower]) {
          found.add(cleanSec);
        }
      }
      continue;
    }

    const atStart = isSentenceStartBefore(repairedText, startIdx);
    if (rawSecond) {
      const cleanSecond = rawSecond.replace(/['’]s$/i, '');
      const secondLower = cleanSecond.toLowerCase();
      if (NON_NAME_CAPITALIZED_WORDS.has(firstLower) || (atStart && SENTENCE_STARTER_NON_NAMES.has(firstLower))) {
        if (!NON_NAME_CAPITALIZED_WORDS.has(secondLower) && cleanSecond.length >= 2) {
          found.add(cleanSecond);
        }
        continue;
      }
      if (!NON_NAME_CAPITALIZED_WORDS.has(secondLower)) {
        found.add(`${cleanFirst} ${cleanSecond}`);
        continue;
      }
    }

    if (NON_NAME_CAPITALIZED_WORDS.has(firstLower)) continue;
    if (!atStart || knownLower.has(firstLower)) {
      found.add(cleanFirst);
      continue;
    }
    if (
      firstLower === 'will' &&
      /^\s+(?:is|was|has|had|said|went|knows|wants|needs|can|will|died|left)\b/i.test(
        repairedText.slice(startIdx + rawFirst.length)
      )
    ) {
      found.add(cleanFirst);
      continue;
    }
    if (
      !SENTENCE_STARTER_NON_NAMES.has(firstLower) &&
      /^,\s+[a-zà-ÿ]/i.test(repairedText.slice(startIdx + rawFirst.length))
    ) {
      found.add(cleanFirst);
    }
  }

  return Array.from(found);
}

function transliterateSingleWord(word: string): string {
  const clean = word.replace(/['’]s$/i, '').trim();
  if (!clean) return '';
  const lower = clean.toLowerCase();
  if (EXACT_PHONETIC_OVERRIDES[lower]) return EXACT_PHONETIC_OVERRIDES[lower];

  let s = lower
    .replace(/tch/g, 'تش').replace(/sh/g, 'ش').replace(/ch/g, 'تش')
    .replace(/th/g, 'ث').replace(/ph/g, 'ف').replace(/gh/g, 'غ')
    .replace(/kh/g, 'خ').replace(/ck/g, 'ك').replace(/qu/g, 'كو')
    .replace(/oo/g, 'و').replace(/ee/g, 'ي').replace(/ea/g, 'ي')
    .replace(/ai|ay/g, 'اي').replace(/ou|ow/g, 'او')
    .replace(/^a/, 'أ').replace(/^e/, 'إي').replace(/^i/, 'إي')
    .replace(/^o/, 'أو').replace(/^u/, 'أو');

  const charMap: Record<string, string> = {
    a: 'ا', b: 'ب', c: 'ك', d: 'د', e: 'ي', f: 'ف', g: 'غ', h: 'ه', i: 'ي',
    j: 'ج', k: 'ك', l: 'ل', m: 'م', n: 'ن', o: 'و', p: 'ب', q: 'ك', r: 'ر',
    s: 'س', t: 'ت', u: 'و', v: 'ف', w: 'و', x: 'كس', y: 'ي', z: 'ز', '-': ' '
  };

  let out = '';
  for (const ch of s) out += charMap[ch] ?? ch;
  return out.replace(/ا{2,}/g, 'ا').replace(/ي{2,}/g, 'ي').replace(/و{2,}/g, 'و');
}

/** Phonetic Latin-to-Arabic transliterator for character names and titles. */
export function transliterateLatinNameToArabic(fullName: string): string {
  const trimmedFull = fullName.trim();
  const lowerFull = trimmedFull.toLowerCase();
  if (SPEAKER_ROLE_ARABIC[lowerFull]) return SPEAKER_ROLE_ARABIC[lowerFull];
  const fullOverride = EXACT_PHONETIC_OVERRIDES[lowerFull];
  if (fullOverride) return fullOverride;

  const parts = trimmedFull.split(/\s+/).filter(Boolean);
  return parts
    .map((part, idx) => {
      const cleanTitle = part.replace(/\.$/, '').toLowerCase();
      if (idx === 0 && TITLE_PREFIX_ARABIC[cleanTitle]) return TITLE_PREFIX_ARABIC[cleanTitle];
      if (/^(?:of|de|van|von)$/i.test(part)) return 'من';
      if (idx > 0 && idx === parts.length - 1 && /^[IVX]{1,4}$/.test(part)) return part;
      return transliterateSingleWord(part);
    })
    .filter(Boolean)
    .join(' ');
}

export function hasExactPhoneticOverride(word: string): boolean {
  const lower = word.trim().toLowerCase();
  return Boolean(SPEAKER_ROLE_ARABIC[lower] || EXACT_PHONETIC_OVERRIDES[lower]);
}
