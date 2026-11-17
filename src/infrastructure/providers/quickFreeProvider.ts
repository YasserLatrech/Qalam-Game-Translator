import { AppError, type AiTranslatorPort } from '../../application/ports';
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

interface MyMemoryApiResponse {
  responseData?: {
    translatedText?: string;
  };
  responseStatus?: number | string;
}

interface NameCarrierPair {
  en: string;
  ar: string;
}

const MALE_CARRIERS: NameCarrierPair[] = [
  { en: 'Adam', ar: 'آدم' },
  { en: 'Omar', ar: 'عمر' },
  { en: 'Sami', ar: 'سامي' },
  { en: 'Mazen', ar: 'مازن' },
  { en: 'Nabil', ar: 'نبيل' },
  { en: 'Fares', ar: 'فارس' }
];

const FEMALE_CARRIERS: NameCarrierPair[] = [
  { en: 'Samira', ar: 'سميرة' },
  { en: 'Nadia', ar: 'نادية' },
  { en: 'Salma', ar: 'سلمى' },
  { en: 'Karima', ar: 'كريمة' }
];

const KNOWN_FEMALE_NAMES = new Set([
  'grace',
  'faith',
  'hope',
  'rose',
  'ciri',
  'yennefer',
  'triss',
  'melina',
  'ranni',
  'malenia',
  'sadie',
  'claire',
  'ada',
  'jill',
  'aerith',
  'tifa',
  'shadowheart',
  'karlach',
  'panam',
  'judy',
  'ellie',
  'abby',
  'freya',
  'lara',
  'chloe',
  'maxine',
  'may',
  'june',
  'april',
  'dawn',
  'march',
  'march 7th',
  'kafka',
  'himeko',
  'firefly',
  'robin',
  'acheron',
  'bronya',
  'seele',
  'tingyun',
  'black',
  'furina',
  'nahida',
  'kiana',
  'jinx',
  'liara',
  'tali',
  'songbird'
]);

function isLikelyFemaleProperName(name: string, glossary: GlossaryEntry[]): boolean {
  const lower = name.trim().toLowerCase();
  const gloss = glossary.find((g) => g.source.trim().toLowerCase() === lower);
  if (gloss?.genderHint === 'female') return true;
  if (gloss?.genderHint === 'male') return false;
  if (KNOWN_FEMALE_NAMES.has(lower)) return true;

  const firstWord = lower.split(/\s+/)[0] ?? '';
  if (firstWord === 'lady' || firstWord === 'queen' || firstWord === 'princess' || firstWord === 'sister' || firstWord === 'mother' || firstWord === 'mrs' || firstWord === 'ms') {
    return true;
  }
  if (KNOWN_FEMALE_NAMES.has(firstWord)) {
    return true;
  }
  // Names ending in -a / -ia (except common male exceptions like Joshua, Luca, Ezra, Akira)
  if (
    firstWord.length >= 4 &&
    /(?:ia|na|la|ra|sa|ta|da|eva|ina|ella)$/.test(firstWord) &&
    !['joshua', 'akira', 'nikola', 'ezra', 'luca'].includes(firstWord)
  ) {
    return true;
  }
  return false;
}

function extractDialogueAndChoicesFromPrompt(userPrompt: string): {
  speaker: string | null;
  dialogue: string;
  choices: string[];
} {
  let speaker: string | null = null;
  const speakerMatch = userPrompt.match(/Speaker:\s*(.+)/i);
  if (speakerMatch) {
    speaker = speakerMatch[1].trim();
  }

  let dialogue = userPrompt;
  const dialogueMatch = userPrompt.match(/Dialogue Text:\s*([\s\S]*?)(?:\n\nPlayer Choices:|$)/i);
  if (dialogueMatch) {
    dialogue = dialogueMatch[1].trim();
  }

  const choices: string[] = [];
  const choicesMatch = userPrompt.match(/Player Choices:\s*([\s\S]*)$/i);
  if (choicesMatch) {
    const rawLines = choicesMatch[1]
      .split(/\r?\n/)
      .map((l) => l.replace(/^\[\d+\]\s*/, '').trim())
      .filter(Boolean);
    choices.push(...rawLines);
  }

  return { speaker, dialogue, choices };
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export class QuickFreeProvider implements AiTranslatorPort {
  public readonly id = 'quick_free' as const;
  private readonly properNameCache = new Map<string, string>();
  private readonly knownCharacterNames = new Set<string>();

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
    if (!cleaned || cleaned.length < 2 || cleaned.length > 28) return;
    if (this.knownCharacterNames.size >= 80) {
      const first = this.knownCharacterNames.values().next().value;
      if (first !== undefined) {
        this.knownCharacterNames.delete(first);
      }
    }
    this.knownCharacterNames.add(cleaned);
    for (const part of cleaned.split(/\s+/)) {
      if (/^[A-ZÀ-Ý][a-zà-ÿ]{2,}$/.test(part)) {
        this.knownCharacterNames.add(part);
      }
    }
  }

  private async callGoogleGtx(maskedText: string, sourceLang: string): Promise<string> {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
      sourceLang
    )}&tl=ar&dt=t&q=${encodeURIComponent(maskedText)}`;

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(7500)
    });

    if (!res.ok) {
      throw new Error(`GTX HTTP ${res.status}`);
    }

    const raw: unknown = await res.json();
    if (!Array.isArray(raw) || !Array.isArray(raw[0])) {
      throw new Error('Unexpected GTX payload shape');
    }

    const segments = raw[0] as unknown[];
    const joined = segments
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('')
      .trim();

    if (!joined) {
      throw new Error('Empty GTX translation');
    }
    return joined;
  }

  private async callMyMemoryFallback(
    maskedText: string,
    sourceLang: 'en' | 'fr'
  ): Promise<string> {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
      maskedText.slice(0, 440)
    )}&langpair=${sourceLang}|ar`;

    const res = await fetch(url, {
      method: 'GET',
      signal: AbortSignal.timeout(9000)
    });

    if (!res.ok) {
      throw new Error(`MyMemory HTTP ${res.status}`);
    }

    const data = (await res.json()) as MyMemoryApiResponse;
    const translated = data.responseData?.translatedText?.trim() ?? '';
    if (
      !translated ||
      /MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(translated)
    ) {
      throw new Error('MyMemory quota or length error');
    }
    return translated;
  }

  /**
   * Transliterates a Proper Name (`Price`, `Soap`, `Dutch`, `Grace`, `Arthur Morgan`)
   * into Arabic without ever translating it as a literal common noun (`سعر`, `صابون`, `هولندي`).
   */
  public async transliterateProperName(
    rawName: string,
    settings: AppSettings
  ): Promise<string> {
    const cleaned = rawName.replace(/['’]s$/i, '').trim();
    if (!cleaned) return '';

    // Already Arabic?
    if (/[\u0600-\u06FF]/.test(cleaned)) {
      return cleaned;
    }

    // 1. User Glossary takes top priority
    const glossHit = settings.glossary.find(
      (g) => g.source.trim().toLowerCase() === cleaned.toLowerCase()
    );
    if (glossHit) {
      return glossHit.target.trim();
    }

    // 2. Cache check
    const cacheKey = cleaned.toLowerCase();
    const cached = this.properNameCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    // 3. Multi-word or single-word exact phonetic override check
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

    // 4. Honorifics/titles ("Captain Price", "Lady Dimitrescu") -> title + name
    const titlePrefixRx =
      /^(Captain|Capt\.?|Doctor|Dr\.?|General|Gen\.?|Commander|Lord|Lady|Sir|King|Queen|Father|Mother|Sister|Brother|Agent|Detective|Officer|Sergeant|Sgt\.?|Lieutenant|Lt\.?)\s+(.+)$/i;
    const titleMatch = cleaned.match(titlePrefixRx);
    if (titleMatch) {
      const arabicTitle = transliterateLatinNameToArabic(titleMatch[1]);
      const arabicRest = await this.transliterateProperName(titleMatch[2], settings);
      const full = `${arabicTitle} ${arabicRest}`.trim();
      this.properNameCache.set(cacheKey, full);
      return full;
    }

    // 5. Query GTX with "Mr. <Name>" so GTX treats it as a person's name rather than a common noun;
    //    if GTX still attaches definite article "ال" (common-noun symptom like "السيد الصابون"),
    //    use our clean phonetic transliterator instead.
    const titleCaseName = words
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ');

    let arabicName = '';
    try {
      const gtxRaw = await this.callGoogleGtx(`Mr. ${titleCaseName}`, 'en');
      const stripped = gtxRaw
        .replace(/^(?:السيد|السيدة|مستر)\s+/u, '')
        .replace(/[.،!؟]/g, '')
        .trim();

      const sourceStartsWithAl = /^(?:al|el)[-\s]/i.test(cleaned);
      if (stripped && (sourceStartsWithAl || !stripped.startsWith('ال'))) {
        arabicName = stripped;
      } else {
        arabicName = transliterateLatinNameToArabic(titleCaseName);
      }
    } catch {
      arabicName = transliterateLatinNameToArabic(titleCaseName);
    }

    if (this.properNameCache.size >= 128) {
      const oldest = this.properNameCache.keys().next().value;
      if (oldest !== undefined) {
        this.properNameCache.delete(oldest);
      }
    }
    this.properNameCache.set(cacheKey, arabicName);
    return arabicName;
  }

  private async translateSingleSegment(
    text: string,
    settings: AppSettings
  ): Promise<string> {
    const repaired = repairOcrPunctuationAndSpacing(text);
    if (!repaired) return '';

    // 1. Protect game button tokens like [RB], [E], [L1]
    const protectedTokens: string[] = [];
    let masked = repaired.replace(/\[[A-Za-z0-9+_/\-\s]{1,14}\]/g, (match) => {
      const idx = protectedTokens.length;
      protectedTokens.push(match);
      return `⟦${idx}⟧`;
    });

    // 2. Apply custom glossary entries
    const sortedGlossary: GlossaryEntry[] = [...settings.glossary].sort(
      (a, b) => b.source.length - a.source.length
    );
    for (const entry of sortedGlossary) {
      const src = entry.source.trim();
      const tgt = entry.target.trim();
      if (!src || !tgt) continue;
      const rx = new RegExp(`\\b${escapeRegExp(src)}\\b`, 'gi');
      masked = masked.replace(rx, () => {
        const idx = protectedTokens.length;
        protectedTokens.push(tgt);
        return `⟦${idx}⟧`;
      });
    }

    // 3. Rewrite idiomatic game phrasing BEFORE name extraction so contractions ("Don't") don't
    //    masquerade as Proper Names and MT produces clean Fusha
    masked = rewriteEnglishGameIdiomsForTranslation(masked);

    // 4. Detect Capitalized Proper Names inside the sentence and swap them with unambiguous
    //    gender-matched Arabic-friendly Name Carriers so vocative "يا", verb gender, and
    //    possessive "'s" ("Rose's camp" -> "معسكر روز") translate with 100% natural grammar!
    const detectedNames = extractProperNamesFromDialogue(
      masked,
      this.knownCharacterNames
    ).sort((a, b) => b.length - a.length);

    const carrierSubstitutions: Array<{ carrierAr: string; targetAr: string }> = [];
    let maleIdx = 0;
    let femaleIdx = 0;

    for (const properName of detectedNames) {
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

      masked = masked.replace(nameRx, (_full, possessiveSuffix?: string) =>
        possessiveSuffix ? `${chosen!.en}'s` : chosen!.en
      );
      carrierSubstitutions.push({ carrierAr: chosen.ar, targetAr });
    }

    const gtxSourceLang =
      settings.sourceLanguage === 'fr-FR'
        ? 'fr'
        : settings.sourceLanguage === 'en-US'
          ? 'en'
          : 'auto';

    let translated = '';
    try {
      translated = await this.callGoogleGtx(masked, gtxSourceLang);
    } catch {
      const isFrench =
        settings.sourceLanguage === 'fr-FR' || /[éèêàùçœîô]/i.test(masked);
      try {
        translated = await this.callMyMemoryFallback(masked, isFrench ? 'fr' : 'en');
      } catch {
        throw new AppError(
          'Free translation endpoints unreachable',
          'FREE_TRANSLATE_ERROR',
          'تعذر الاتصال بخدمة الترجمة المجانية — تأكد من الاتصال بالإنترنت أو أضف مفتاح Gemini / Groq'
        );
      }
    }

    // Restore Proper Name transliterations from carriers (stripping any accidental MT parens)
    for (const sub of carrierSubstitutions) {
      translated = translated.replace(
        new RegExp(`\\(\\s*${escapeRegExp(sub.carrierAr)}\\s*\\)|${escapeRegExp(sub.carrierAr)}`, 'g'),
        sub.targetAr
      );
    }

    // Restore protected button tokens & glossary replacements
    translated = translated.replace(/⟦\s*(\d+)\s*⟧/g, (_, numStr: string) => {
      const idx = Number.parseInt(numStr, 10);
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

    if (speaker) {
      this.rememberCharacterName(speaker);
    }

    const translatedSpeakerPromise =
      speaker && speaker.length >= 2 && speaker.length <= 28
        ? this.transliterateProperName(speaker, settings).catch(() => speaker)
        : Promise.resolve(speaker);

    const [translatedSpeaker, arabicDialogue, translatedChoices] = await Promise.all([
      translatedSpeakerPromise,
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
