/**
 * Pure dialogue deduplication, fuzzy Dice similarity, and typewriter extension
 * helpers with zero external or runtime side effects.
 */

/**
 * Canonicalizes game source text (Latin, French, Japanese, CJK) for OCR-resilient
 * duplicate suppression by stripping punctuation jitter and normalizing whitespace.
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
 * Canonicalizes Arabic dialogue text by stripping BiDi isolates, tashkeel,
 * alef/yaa/taa-marbouta variants, and punctuation for voice/subtitle dedup.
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
 * WinRT OCR punctuation jitter over moving 3D scenes, while rejecting short prefixes.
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
  if (minLen < 14 || minLen / maxLen < 0.85) {
    return false;
  }

  return computeBigramDiceSimilarity(compactA, compactB) >= 0.88;
}

function tokenizeOverlapWords(text: string): string[] {
  const words = canonicalizeDialogueForDedup(text)
    .split(/\s+/)
    .filter((w) => w.length >= 2 || /^\d+$/.test(w));
  return words;
}

/**
 * Noise-tolerant check used ONLY when an active sentence is already displayed uninterrupted on screen.
 * Rejects shorter/glitched WinRT OCR dropouts over moving 3D scenes without merging genuinely new lines
 * or blocking longer typewriter sentence completions.
 */
export function areDialoguesSameActiveLine(activeBody: string, incomingBody: string): boolean {
  if (areDialoguesNearDuplicate(activeBody, incomingBody)) {
    return true;
  }

  const activeCanon = canonicalizeDialogueForDedup(activeBody);
  const incomingCanon = canonicalizeDialogueForDedup(incomingBody);
  if (!activeCanon || !incomingCanon) return false;

  const activeWords = tokenizeOverlapWords(activeBody);
  const incomingWords = tokenizeOverlapWords(incomingBody);
  // Keep very short replies (< 4 words) strictly on exact/high-Dice matching
  if (activeWords.length < 4 || incomingWords.length < 4) {
    return false;
  }

  const activeCompact = activeCanon.replace(/\s+/g, '');
  const incomingCompact = incomingCanon.replace(/\s+/g, '');
  // Never suppress a genuinely growing typewriter completion or added second sentence
  if (
    (incomingCompact.length > activeCompact.length + 3 &&
      isDialoguePrefixExtension(activeBody, incomingBody)) ||
    (incomingWords.length >= activeWords.length + 2 &&
      incomingCompact.length >= activeCompact.length + 6)
  ) {
    return false;
  }

  const activeSet = new Set(activeWords);
  const incomingSet = new Set(incomingWords);
  let shared = 0;
  for (const w of incomingSet) {
    if (activeSet.has(w)) shared += 1;
  }

  const minUnique = Math.min(activeSet.size, incomingSet.size);
  const unionSize = activeSet.size + incomingSet.size - shared;
  if (minUnique === 0 || unionSize === 0) return false;

  const containRatio = shared / minUnique;
  const jaccard = shared / unionSize;
  const dice = computeBigramDiceSimilarity(activeCompact, incomingCompact);
  const lenRatio =
    Math.min(activeCompact.length, incomingCompact.length) /
    Math.max(activeCompact.length, incomingCompact.length);

  // Shrank/truncated glitch of the active longer subtitle (missing trailing words due to scene particles)
  if (incomingWords.length <= activeWords.length + 1 && containRatio >= 0.78 && dice >= 0.68) {
    return true;
  }

  // Same-length line with 1-2 OCR character/word wobbles over animated backgrounds
  return jaccard >= 0.66 && lenRatio >= 0.74 && dice >= 0.78;
}

/**
 * Returns true when `longerBody` is a direct typewriter continuation of an
 * incomplete `shorterBody` fragment sharing the same opening prefix.
 */
export function isDialoguePrefixExtension(shorterBody: string, longerBody: string): boolean {
  const shortCompact = canonicalizeDialogueForDedup(shorterBody).replace(/\s+/g, '');
  const longCompact = canonicalizeDialogueForDedup(longerBody).replace(/\s+/g, '');
  if (shortCompact.length < 6 || longCompact.length <= shortCompact.length + 2) {
    return false;
  }
  const probeLen = Math.max(6, Math.min(shortCompact.length - 1, 18));
  if (longCompact.startsWith(shortCompact.slice(0, probeLen))) {
    return true;
  }
  // Tolerate 1-2 OCR char wobbles inside the shared opening when several trailing words appeared
  if (longCompact.length >= shortCompact.length + 5) {
    const cmpLen = Math.min(shortCompact.length, longCompact.length);
    return (
      computeBigramDiceSimilarity(shortCompact.slice(0, cmpLen), longCompact.slice(0, cmpLen)) >=
      0.82
    );
  }
  return false;
}

/**
 * Compares two translated Arabic outputs (main subtitle + choices) for equivalence.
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
