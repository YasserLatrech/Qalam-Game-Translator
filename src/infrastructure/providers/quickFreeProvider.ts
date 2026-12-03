import { AppError, type AiTranslatorPort } from '../../application/ports';
import {
  EXACT_PHONETIC_OVERRIDES,
  SPEAKER_ROLE_ARABIC
} from '../../domain/dictionaries/gameLexicon';
import {
  extractProperNamesFromDialogue,
  hasExactPhoneticOverride,
  polishArabicGameTranslation,
  repairOcrPunctuationAndSpacing,
  rewriteEnglishGameIdiomsForTranslation,
  transliterateLatinNameToArabic
} from '../../domain/dialogueTextNormalizer';
import type { AiStructuredPayload } from '../../shared/schemas';
import type { AppSettings, GlossaryEntry } from '../../shared/types';
import { EndpointCircuitBreaker } from './circuitBreaker';

export interface QuickFreeProviderOptions {
  fetchImpl?: typeof fetch;
}

interface MyMemoryApiResponse {
  responseData?: { translatedText?: string };
}

interface GoogleMirrorDescriptor {
  readonly slot: string;
  readonly format: 'single' | 't';
  buildUrl(text: string, sourceLang: string): string;
}

const FREE_MIRROR_TIMINGS = {
  GOOGLE_TIMEOUT_MS: 4500,
  GOOGLE_RATE_COOLDOWN_MS: 30_000,
  MYMEMORY_TIMEOUT_MS: 4500,
  MYMEMORY_DAILY_COOLDOWN_MS: 60 * 60_000
} as const;

const GOOGLE_TRANSLATE_MIRRORS: readonly GoogleMirrorDescriptor[] = [
  {
    slot: 'google:gtx',
    format: 'single',
    buildUrl: (text, sl) =>
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
        sl
      )}&tl=ar&dt=t&q=${encodeURIComponent(text)}`
  },
  {
    slot: 'google:dict_chrome',
    format: 'single',
    buildUrl: (text, sl) =>
      `https://translate.googleapis.com/translate_a/single?client=dict-chrome-ex&sl=${encodeURIComponent(
        sl
      )}&tl=ar&dt=t&q=${encodeURIComponent(text)}`
  },
  {
    slot: 'google:clients5',
    format: 't',
    buildUrl: (text, sl) =>
      `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${encodeURIComponent(
        sl
      )}&tl=ar&q=${encodeURIComponent(text)}`
  }
];

function parseGoogleTranslatePayload(raw: unknown, format: 'single' | 't'): string {
  if (!Array.isArray(raw)) {
    throw new Error('Unexpected Google Translate payload');
  }

  if (format === 'single') {
    if (!Array.isArray(raw[0])) {
      throw new Error('Unexpected GTX payload');
    }
    const joined = (raw[0] as unknown[])
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('')
      .trim();
    if (!joined) throw new Error('Empty GTX translation');
    return joined;
  }

  const joined = raw
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      if (Array.isArray(item) && typeof item[0] === 'string') return item[0].trim();
      return '';
    })
    .filter(Boolean)
    .join(' ')
    .trim();
  if (!joined) throw new Error('Empty clients5 translation');
  return joined;
}

/** Splits long multi-sentence passages cleanly at natural sentence boundaries without clipping words. */
export function splitTextIntoSentenceChunks(text: string, maxChunkLen: number): string[] {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length <= maxChunkLen) {
    return trimmed ? [trimmed] : [];
  }

  const rawSentences = trimmed.split(/(?<=[.!?…؛؟])\s+(?=\S)/);
  const chunks: string[] = [];
  let current = '';

  const pushOversized = (part: string) => {
    const words = part.split(/\s+/).filter(Boolean);
    let piece = '';
    for (const w of words) {
      const candidate = piece ? `${piece} ${w}` : w;
      if (candidate.length > maxChunkLen && piece) {
        chunks.push(piece);
        piece = w;
      } else {
        piece = candidate;
      }
    }
    if (piece) chunks.push(piece);
  };

  for (const sentence of rawSentences) {
    if (sentence.length > maxChunkLen) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      pushOversized(sentence);
      continue;
    }
    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length > maxChunkLen && current) {
      chunks.push(current);
      current = sentence;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

interface NameCarrierPair {
  en: string;
  ar: string;
}

const MALE_CARRIERS: NameCarrierPair[] = [
  { en: 'Arthur', ar: 'آرثر' }, { en: 'Tariq', ar: 'طارق' }, { en: 'Nizar', ar: 'نزار' },
  { en: 'Julian', ar: 'جوليان' }, { en: 'Victor', ar: 'فيكتور' }, { en: 'Marcus', ar: 'ماركوس' }
];

const FEMALE_CARRIERS: NameCarrierPair[] = [
  { en: 'Clara', ar: 'كلارا' }, { en: 'Elena', ar: 'إيلينا' },
  { en: 'Layla', ar: 'ليلى' }, { en: 'Nora', ar: 'نورا' }
];

const NON_PERSON_NOUN_SUFFIX_RX =
  /\b(?:Prison|Station|Express|Chamber|Palace|City|Order|Legion|Council|Guild|Division|Academy|Hall|Ruins|Temple|Forest|Gate|Core|Ship|Tower|Harbor|Citadel|Sanctuary|Empire|Republic|Company)\b$/i;

// Only substitute carrier names for verified/ambiguous character names so MT never
// corrupts ordinary capitalized literary nouns (Destiny, Time, Memory, Destruction) into people!
const AMBIGUOUS_PERSON_OVERRIDES = new Set([
  'soap', 'ghost', 'dutch', 'grace', 'faith', 'hope', 'rose', 'will',
  'bill', 'mark', 'ash', 'march', 'march 7th', 'black swan', 'sunday',
  'robin', 'firefly', 'blade', 'sparkle'
]);

function isLikelyPlaceOrObjectName(properName: string, fullText: string): boolean {
  if (NON_PERSON_NOUN_SUFFIX_RX.test(properName)) {
    return true;
  }
  const lower = properName.trim().toLowerCase();
  if (lower === 'march' && new RegExp(`\\b(?:in|on|during|before|after|since|until)\\s+March\\b`, 'i').test(fullText)) {
    return true;
  }
  const precededByArticle = new RegExp(
    `\\b(?:the|a|an|this|that|enter|inside|within|toward|towards|into|of)\\s+${escapeRegExp(properName)}\\b`,
    'i'
  );
  return precededByArticle.test(fullText);
}

function shouldSubstituteWithCarrier(
  properName: string,
  knownNames: ReadonlySet<string>,
  glossary: GlossaryEntry[]
): boolean {
  const lower = properName.trim().toLowerCase();
  if (SPEAKER_ROLE_ARABIC[lower]) return false;
  if (glossary.some((g) => g.source.trim().toLowerCase() === lower)) return true;
  if (AMBIGUOUS_PERSON_OVERRIDES.has(lower)) return true;
  if (EXACT_PHONETIC_OVERRIDES[lower]) return true;
  for (const k of knownNames) {
    if (k.toLowerCase() === lower) return true;
  }
  return false;
}

const KNOWN_FEMALE_NAMES = new Set([
  'grace', 'faith', 'hope', 'rose', 'ciri', 'yennefer', 'triss', 'melina', 'ranni',
  'malenia', 'sadie', 'claire', 'ada', 'jill', 'aerith', 'tifa', 'shadowheart',
  'karlach', 'panam', 'judy', 'ellie', 'abby', 'freya', 'lara', 'chloe', 'maxine',
  'may', 'june', 'april', 'dawn', 'march', 'march 7th', 'kafka', 'himeko', 'firefly',
  'robin', 'acheron', 'bronya', 'seele', 'tingyun', 'black', 'furina', 'nahida',
  'kiana', 'jinx', 'liara', 'tali', 'songbird'
]);

const HONORIFIC_PREFIX_RX =
  /^(Captain|Capt\.?|Doctor|Dr\.?|General|Gen\.?|Commander|Lord|Lady|Sir|King|Queen|Father|Mother|Sister|Brother|Agent|Detective|Officer|Sergeant|Sgt\.?|Lieutenant|Lt\.?)\s+(.+)$/i;

function isLikelyFemaleProperName(name: string, glossary: GlossaryEntry[]): boolean {
  const lower = name.trim().toLowerCase();
  const gloss = glossary.find((g) => g.source.trim().toLowerCase() === lower);
  if (gloss?.genderHint === 'female') return true;
  if (gloss?.genderHint === 'male') return false;
  if (KNOWN_FEMALE_NAMES.has(lower)) return true;

  const firstWord = lower.split(/\s+/)[0] ?? '';
  if (
    ['lady', 'queen', 'princess', 'sister', 'mother', 'mrs', 'ms'].includes(firstWord) ||
    KNOWN_FEMALE_NAMES.has(firstWord)
  ) {
    return true;
  }
  return (
    firstWord.length >= 4 &&
    /(?:ia|na|la|ra|sa|ta|da|eva|ina|ella)$/.test(firstWord) &&
    !['joshua', 'akira', 'nikola', 'ezra', 'luca'].includes(firstWord)
  );
}

function extractDialogueAndChoicesFromPrompt(userPrompt: string): {
  speaker: string | null;
  dialogue: string;
  choices: string[];
} {
  const speakerMatch = userPrompt.match(/Speaker:\s*(.+)/i);
  const dialogueMatch = userPrompt.match(
    /Dialogue Text:\s*([\s\S]*?)(?:\n\nPlayer Choices:|$)/i
  );
  const choicesMatch = userPrompt.match(/Player Choices:\s*([\s\S]*)$/i);

  const choices = choicesMatch
    ? choicesMatch[1].split(/\r?\n/).map((l) => l.replace(/^\[\d+\]\s*/, '').trim()).filter(Boolean)
    : [];

  return {
    speaker: speakerMatch ? speakerMatch[1].trim() : null,
    dialogue: dialogueMatch ? dialogueMatch[1].trim() : userPrompt,
    choices
  };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const FRENCH_STRONG_WORD_RX =
  /\b(?:c'est|qu'|l'|d'|n'|je|tu|nous|vous|cette|mais|avec|pour|dans|très|être|avoir|crois|vraiment|toujours|jamais|avant|après|encore|rien|tout|suis|sommes|êtes|sont|peux|dois|vais)\b/i;

const NON_EN_FR_SCRIPT_RX = /[\u3040-\u30ff\u4e00-\u9faf\uAC00-\uD7AF\u0400-\u04FF¿¡ñÑßäöüÄÖÜ]/;

function detectFreeSourceLang(
  text: string,
  settingLang: AppSettings['sourceLanguage']
): { googleLang: string; myMemoryLang: 'en' | 'fr' } {
  if (settingLang === 'fr-FR') {
    return { googleLang: 'fr', myMemoryLang: 'fr' };
  }
  if (settingLang === 'en-US') {
    return { googleLang: 'en', myMemoryLang: 'en' };
  }
  if (NON_EN_FR_SCRIPT_RX.test(text)) {
    return { googleLang: 'auto', myMemoryLang: 'en' };
  }
  const frAccentCount = (text.match(/[éèêàùçœîôÉÈÊÀÙÇŒÎÔ]/g) ?? []).length;
  const looksFrench =
    frAccentCount >= 2 || (frAccentCount >= 1 && FRENCH_STRONG_WORD_RX.test(text)) ||
    (/\b(?:c'est|qu'|vous|nous|cette|très|vraiment|toujours|jamais)\b/i.test(text) &&
      !/\b(?:the|and|with|this|that|you|are|have|from|what|where)\b/i.test(text));
  if (looksFrench) {
    return { googleLang: 'fr', myMemoryLang: 'fr' };
  }
  if (/[A-Za-z]{2,}/.test(text)) {
    return { googleLang: 'en', myMemoryLang: 'en' };
  }
  return { googleLang: 'auto', myMemoryLang: 'en' };
}

function normalizeArabicIndicDigits(raw: string): string {
  return raw.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

const PRESERVED_GAMING_LATIN_ACRONYMS = new Set([
  'hp', 'mp', 'sp', 'xp', 'ep', 'dp', 'ap', 'lp', 'bp', 'lv', 'lvl', 'atk', 'def', 'spd',
  'crit', 'fps', 'ms', 'npc', 'rpg', 'jrpg', 'ai', 'ui', 'ux', 'ok', 'id', 'uid', 'vr',
  'pc', 'gpu', 'cpu', 'ram', 'vram', 'url', 'vip', 'dlc', 'pvp', 'pve', 'hud', 'usb',
  'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'
]);

function isUntranslatedEcho(source: string, output: string): boolean {
  const srcWords = source.match(/[A-Za-zÀ-ÿ]{2,}/g) ?? [];
  if (srcWords.length < 2) return false;
  if (/[\u0600-\u06FF]/.test(output)) return false;
  const cleanSrc = source.replace(/[^A-Za-zÀ-ÿ]+/g, '').toLowerCase();
  const cleanOut = output.replace(/[^A-Za-zÀ-ÿ]+/g, '').toLowerCase();
  return cleanOut.length > 0 && cleanOut === cleanSrc;
}

/** Emergency offline/keyless neural MT fallback with proper-name & idiom preservation. */
export class QuickFreeProvider implements AiTranslatorPort {
  public readonly id = 'quick_free' as const;
  private readonly properNameCache = new Map<string, string>();
  private readonly knownCharacterNames = new Set<string>();
  private readonly breaker = new EndpointCircuitBreaker();
  private readonly fetchFn: typeof fetch;

  constructor(options: QuickFreeProviderOptions = {}) {
    this.fetchFn = options.fetchImpl ?? fetch;
  }

  public resetCooldowns(): void {
    this.breaker.reset();
  }

  public supportsVision(): boolean {
    return false;
  }

  public isConfigured(): boolean {
    return true;
  }

  public async translateFromVision(): Promise<AiStructuredPayload> {
    throw new AppError(
      'QuickFreeProvider requires local OCR text extraction first',
      'VISION_UNSUPPORTED',
      'الوضع السريع يعتمد على القراءة النصية المحلية'
    );
  }

  private rememberCharacterName(rawName: string): void {
    const cleaned = rawName.trim();
    if (cleaned.length < 2 || cleaned.length > 28) return;
    if (SPEAKER_ROLE_ARABIC[cleaned.toLowerCase()]) return;
    if (this.knownCharacterNames.size >= 80) {
      const oldest = this.knownCharacterNames.values().next().value;
      if (oldest !== undefined) this.knownCharacterNames.delete(oldest);
    }
    this.knownCharacterNames.add(cleaned);
    for (const part of cleaned.split(/\s+/)) {
      if (/^[A-ZÀ-Ý][a-zà-ÿ]{2,}$/.test(part)) this.knownCharacterNames.add(part);
    }
  }

  private async translateSingleGoogleChunk(chunkText: string, sourceLang: string): Promise<string> {
    let lastError: unknown = new Error('No free Google Translate mirror available');

    for (const mirror of GOOGLE_TRANSLATE_MIRRORS) {
      if (this.breaker.isOpen(mirror.slot)) continue;

      try {
        const res = await this.fetchFn(mirror.buildUrl(chunkText, sourceLang), {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(FREE_MIRROR_TIMINGS.GOOGLE_TIMEOUT_MS)
        });
        if (!res.ok) {
          if (res.status === 429 || res.status === 403) {
            this.breaker.trip(
              mirror.slot,
              FREE_MIRROR_TIMINGS.GOOGLE_RATE_COOLDOWN_MS,
              undefined,
              `HTTP ${res.status}`
            );
          }
          throw new Error(`${mirror.slot} HTTP ${res.status}`);
        }

        const raw: unknown = await res.json();
        const parsed = parseGoogleTranslatePayload(raw, mirror.format);
        if (isUntranslatedEcho(chunkText, parsed)) {
          throw new Error(`${mirror.slot} echoed untranslated text`);
        }
        return parsed;
      } catch (err) {
        lastError = err;
      }
    }

    throw lastError;
  }

  private async translateViaGoogleMirrors(maskedText: string, sourceLang: string): Promise<string> {
    const chunks = splitTextIntoSentenceChunks(maskedText, 620);
    if (chunks.length <= 1) {
      return this.translateSingleGoogleChunk(maskedText, sourceLang);
    }
    const out: string[] = [];
    for (const chunk of chunks) {
      out.push(await this.translateSingleGoogleChunk(chunk, sourceLang));
    }
    return out.join(' ').trim();
  }

  private async callMyMemorySingleChunk(chunkText: string, sourceLang: 'en' | 'fr'): Promise<string> {
    if (this.breaker.isOpen('mymemory')) {
      throw new Error('MyMemory daily quota cooling');
    }

    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
      chunkText
    )}&langpair=${sourceLang}|ar`;
    const res = await this.fetchFn(url, {
      method: 'GET',
      signal: AbortSignal.timeout(FREE_MIRROR_TIMINGS.MYMEMORY_TIMEOUT_MS)
    });
    if (!res.ok) {
      if (res.status === 429 || res.status === 402 || res.status === 403) {
        this.breaker.trip(
          'mymemory',
          FREE_MIRROR_TIMINGS.MYMEMORY_DAILY_COOLDOWN_MS,
          undefined,
          `HTTP ${res.status}`
        );
      }
      throw new Error(`MyMemory HTTP ${res.status}`);
    }

    const data = (await res.json()) as MyMemoryApiResponse;
    const translated = data.responseData?.translatedText?.trim() ?? '';
    if (/MYMEMORY WARNING|YOU USED ALL AVAILABLE/i.test(translated)) {
      this.breaker.trip(
        'mymemory',
        FREE_MIRROR_TIMINGS.MYMEMORY_DAILY_COOLDOWN_MS,
        undefined,
        'daily_quota'
      );
      throw new Error('MyMemory quota exceeded');
    }
    if (!translated || /QUERY LENGTH LIMIT/i.test(translated)) {
      throw new Error('MyMemory length or empty error');
    }
    return translated;
  }

  private async callMyMemoryFallback(maskedText: string, sourceLang: 'en' | 'fr'): Promise<string> {
    const chunks = splitTextIntoSentenceChunks(maskedText, 440);
    const out: string[] = [];
    for (const chunk of chunks) {
      out.push(await this.callMyMemorySingleChunk(chunk, sourceLang));
    }
    return out.join(' ').trim();
  }

  public async transliterateProperName(rawName: string, settings: AppSettings): Promise<string> {
    const cleaned = rawName.replace(/['’]s$/i, '').trim();
    if (!cleaned) return '';
    if (/[\u0600-\u06FF]/.test(cleaned)) return cleaned;

    const glossHit = settings.glossary.find(
      (g) => g.source.trim().toLowerCase() === cleaned.toLowerCase()
    );
    if (glossHit) return glossHit.target.trim();

    const cacheKey = cleaned.toLowerCase();
    const cached = this.properNameCache.get(cacheKey);
    if (cached) return cached;

    if (SPEAKER_ROLE_ARABIC[cacheKey]) {
      return SPEAKER_ROLE_ARABIC[cacheKey];
    }
    if (hasExactPhoneticOverride(cleaned)) {
      const exact = transliterateLatinNameToArabic(cleaned);
      this.properNameCache.set(cacheKey, exact);
      return exact;
    }

    const words = cleaned.split(/\s+/);
    if (words.every((w) => hasExactPhoneticOverride(w))) {
      const exact = words.map((w) => transliterateLatinNameToArabic(w)).join(' ');
      this.properNameCache.set(cacheKey, exact);
      return exact;
    }

    const titleMatch = cleaned.match(HONORIFIC_PREFIX_RX);
    if (titleMatch) {
      const full = `${transliterateLatinNameToArabic(titleMatch[1])} ${await this.transliterateProperName(
        titleMatch[2],
        settings
      )}`.trim();
      this.properNameCache.set(cacheKey, full);
      return full;
    }

    const titleCaseName = words
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ');
    let arabicName = '';
    try {
      const stripped = (await this.translateViaGoogleMirrors(`Mr. ${titleCaseName}`, 'en'))
        .replace(/^(?:السيد|السيدة|مستر)\s+/u, '')
        .replace(/[.،!؟]/g, '')
        .trim();
      arabicName =
        stripped && (/^(?:al|el)[-\s]/i.test(cleaned) || !stripped.startsWith('ال'))
          ? stripped
          : transliterateLatinNameToArabic(titleCaseName);
    } catch {
      arabicName = transliterateLatinNameToArabic(titleCaseName);
    }

    if (this.properNameCache.size >= 128) {
      const oldest = this.properNameCache.keys().next().value;
      if (oldest !== undefined) this.properNameCache.delete(oldest);
    }
    this.properNameCache.set(cacheKey, arabicName);
    return arabicName;
  }

  private maskTokensAndGlossary(
    repaired: string,
    glossary: GlossaryEntry[]
  ): { masked: string; protectedTokens: string[] } {
    const protectedTokens: string[] = [];
    let masked = repaired.replace(/\[[A-Za-z0-9+_/\-\s]{1,14}\]/g, (match) => {
      protectedTokens.push(match);
      return `⟦${protectedTokens.length - 1}⟧`;
    });

    const sorted = [...glossary].sort((a, b) => b.source.length - a.source.length);
    for (const entry of sorted) {
      const src = entry.source.trim();
      const tgt = entry.target.trim();
      if (!src || !tgt) continue;
      masked = masked.replace(new RegExp(`\\b${escapeRegExp(src)}\\b`, 'gi'), () => {
        protectedTokens.push(tgt);
        return `⟦${protectedTokens.length - 1}⟧`;
      });
    }
    return { masked, protectedTokens };
  }

  private async translateSingleSegment(text: string, settings: AppSettings): Promise<string> {
    const repaired = repairOcrPunctuationAndSpacing(text)
      .replace(/([A-Za-zÀ-ÿ,"'”])—([A-Za-zÀ-ÿ"“])/g, '$1 — $2');
    if (!repaired) return '';

    const { masked: tokenMasked, protectedTokens } = this.maskTokensAndGlossary(
      repaired,
      settings.glossary
    );
    let masked = rewriteEnglishGameIdiomsForTranslation(tokenMasked);

    const detectedNames = extractProperNamesFromDialogue(
      masked,
      this.knownCharacterNames
    ).sort((a, b) => b.length - a.length);

    const carrierSubstitutions: Array<{ carrierAr: string; targetAr: string }> = [];
    let maleIdx = 0;
    let femaleIdx = 0;

    for (const properName of detectedNames) {
      // Never replace literary nouns, places, or unverified non-character tokens with fake person names
      if (
        isLikelyPlaceOrObjectName(properName, masked) ||
        !shouldSubstituteWithCarrier(properName, this.knownCharacterNames, settings.glossary)
      ) {
        continue;
      }

      const isFemale = isLikelyFemaleProperName(properName, settings.glossary);
      const pool = isFemale ? FEMALE_CARRIERS : MALE_CARRIERS;

      let chosen: NameCarrierPair | null = null;
      while ((isFemale ? femaleIdx : maleIdx) < pool.length) {
        const candidate = pool[isFemale ? femaleIdx++ : maleIdx++];
        if (!new RegExp(`\\b${candidate.en}\\b`, 'i').test(masked)) {
          chosen = candidate;
          break;
        }
      }
      if (!chosen) continue;

      const nameRx = new RegExp(`\\b${escapeRegExp(properName)}(['’]s)?\\b`, 'g');
      if (!nameRx.test(masked)) continue;

      const targetAr = await this.transliterateProperName(properName, settings);
      this.rememberCharacterName(properName);

      masked = masked.replace(nameRx, (_full, possessive?: string) =>
        possessive ? `${chosen!.en}'s` : chosen!.en
      );
      carrierSubstitutions.push({ carrierAr: chosen.ar, targetAr });
    }

    const { googleLang, myMemoryLang } = detectFreeSourceLang(masked, settings.sourceLanguage);

    let translated = '';
    try {
      translated = await this.translateViaGoogleMirrors(masked, googleLang);
    } catch {
      try {
        translated = await this.callMyMemoryFallback(masked, myMemoryLang);
      } catch {
        throw new AppError(
          'Free translation endpoints unreachable',
          'FREE_TRANSLATE_ERROR',
          'تعذر الاتصال بخدمة الترجمة المجانية — تأكد من الاتصال بالإنترنت أو أضف مفتاح Gemini / Groq'
        );
      }
    }

    for (const sub of carrierSubstitutions) {
      translated = translated.replace(
        new RegExp(`\\(\\s*${escapeRegExp(sub.carrierAr)}\\s*\\)|${escapeRegExp(sub.carrierAr)}`, 'g'),
        sub.targetAr
      );
    }

    // Localize any leaked untranslated Latin proper nouns (e.g. "Luofu", "Belobog", "Kaer Morhen")
    // BEFORE restoring protected button tokens ([RB], [X]) so gamepad prompts stay intact.
    if (/[\u0600-\u06FF]/.test(translated) && /[A-Za-z]{2,}/.test(translated)) {
      translated = translated.replace(
        /\b([A-ZÀ-Ý][A-Za-zÀ-ÿ'’-]{1,22}(?:\s+[A-ZÀ-Ý][A-Za-zÀ-ÿ'’-]{1,22})?)\b/g,
        (fullMatch) => {
          const lower = fullMatch.trim().toLowerCase();
          if (PRESERVED_GAMING_LATIN_ACRONYMS.has(lower)) {
            return fullMatch;
          }
          const glossHit = settings.glossary.find(
            (g) => g.source.trim().toLowerCase() === lower
          );
          if (glossHit) return glossHit.target.trim();
          if (SPEAKER_ROLE_ARABIC[lower]) return SPEAKER_ROLE_ARABIC[lower];
          if (EXACT_PHONETIC_OVERRIDES[lower]) return EXACT_PHONETIC_OVERRIDES[lower];
          return transliterateLatinNameToArabic(fullMatch);
        }
      );
    }

    translated = translated.replace(/[⟦【《]\s*([0-9٠-٩]+)\s*[⟧】》]/g, (_, numStr: string) => {
      const idx = Number.parseInt(normalizeArabicIndicDigits(numStr), 10);
      return protectedTokens[idx] ?? '';
    });

    return polishArabicGameTranslation(translated);
  }

  public async translateFromText(
    userPrompt: string,
    _systemPrompt: string,
    settings: AppSettings
  ): Promise<AiStructuredPayload> {
    const { speaker, dialogue, choices } = extractDialogueAndChoicesFromPrompt(userPrompt);
    const meaningfulBody = dialogue
      .replace(/[^A-Za-zÀ-ÿ\u3040-\u30ff\u4e00-\u9faf]/g, '')
      .trim();

    if ((!dialogue.trim() || meaningfulBody.length < 2) && choices.length === 0) {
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

    if (speaker) this.rememberCharacterName(speaker);

    const [translatedSpeaker, arabicDialogue, translatedChoices] = await Promise.all([
      speaker && speaker.length >= 2 && speaker.length <= 28
        ? this.transliterateProperName(speaker, settings).catch(() => speaker)
        : Promise.resolve(speaker),
      dialogue.trim() ? this.translateSingleSegment(dialogue, settings) : Promise.resolve(''),
      Promise.all(
        choices.map(async (c, index) => ({
          index: index + 1,
          arabic: await this.translateSingleSegment(c, settings),
          original: c
        }))
      )
    ]);

    return {
      hasDialogue: arabicDialogue.length > 0 || translatedChoices.length > 0,
      kind: translatedChoices.length > 0 ? 'choices' : 'dialogue',
      speaker: translatedSpeaker || speaker,
      speakerOriginal: speaker,
      arabic: arabicDialogue,
      choices: translatedChoices,
      original: dialogue
    };
  }
}
