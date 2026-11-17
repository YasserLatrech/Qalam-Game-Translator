const COMMON_ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'st',
  'lt',
  'capt',
  'sgt',
  'gen',
  'col',
  'maj',
  'prof',
  'lv',
  'lvl',
  'vs',
  'no',
  'jr',
  'sr'
]);

const NON_NAME_CAPITALIZED_WORDS = new Set([
  'i',
  "i'm",
  "i'll",
  "i've",
  "i'd",
  'ok',
  'okay',
  // Days & months
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
  'january',
  'february',
  'march',
  'april',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
  // Compass & generic titles (translated naturally when preceding a name)
  'north',
  'south',
  'east',
  'west',
  'northern',
  'southern',
  'eastern',
  'western',
  'god',
  'lord',
  'lady',
  'sir',
  'king',
  'queen',
  'prince',
  'princess',
  'captain',
  'general',
  'doctor',
  'father',
  'mother',
  'brother',
  'sister',
  'master',
  'commander',
  'officer',
  'professor',
  'major',
  'colonel',
  'lieutenant',
  'sergeant',
  'agent',
  'detective',
  'chief',
  'boss',
  'mr',
  'mrs',
  'ms',
  'dr',
  'the',
  'a',
  'an',
  'of',
  'and',
  'or',
  'in',
  'on',
  'at',
  'to',
  'for',
  'from',
  // Common UI / choice action verbs and RPG item nouns (prevent Title-Case choice transliteration bugs)
  'draw',
  'drink',
  'open',
  'close',
  'use',
  'equip',
  'check',
  'read',
  'save',
  'load',
  'continue',
  'retry',
  'skip',
  'exit',
  'quit',
  'back',
  'cancel',
  'confirm',
  'accept',
  'refuse',
  'attack',
  'defend',
  'search',
  'inspect',
  'talk',
  'speak',
  'sword',
  'blade',
  'potion',
  'shield',
  'armor',
  'key',
  'door',
  'gate',
  'cat',
  'silver',
  'iron',
  'steel',
  'gold',
  'map',
  'menu',
  'game',
  'quest',
  'journal',
  'power',
  'grid',
  // Common English contractions & RPG faction/title nouns (never mask as person names)
  "don't",
  "doesn't",
  "didn't",
  "won't",
  "wouldn't",
  "can't",
  "couldn't",
  "shouldn't",
  "isn't",
  "aren't",
  "wasn't",
  "weren't",
  "haven't",
  "hasn't",
  "you're",
  "we're",
  "they're",
  "it's",
  "that's",
  "there's",
  "here's",
  "what's",
  "let's",
  "he's",
  "she's",
  'legion',
  'antimatter',
  'astral',
  'express',
  'trailblazer',
  'order',
  'council',
  'empire',
  'republic',
  'alliance',
  'federation',
  'kingdom',
  'company',
  'academy',
  'station',
  'aeon',
  'aeons',
  'society',
  'guild',
  'division',
  'corp'
]);

const SENTENCE_STARTER_NON_NAMES = new Set([
  ...NON_NAME_CAPITALIZED_WORDS,
  'wait',
  'stop',
  'listen',
  'look',
  'watch',
  'hold',
  'stay',
  'keep',
  'come',
  'go',
  'run',
  'move',
  'help',
  'please',
  'sorry',
  'thanks',
  'thank',
  'careful',
  'quick',
  'hurry',
  'easy',
  'calm',
  'quiet',
  'silence',
  'freeze',
  'relax',
  'attention',
  'warning',
  'remember',
  'forget',
  'take',
  'give',
  'tell',
  'ask',
  'leave',
  'let',
  "let's",
  "don't",
  'do',
  'did',
  'does',
  'can',
  'could',
  'would',
  'should',
  'must',
  'may',
  'might',
  'yes',
  'no',
  'yeah',
  'nah',
  'nope',
  'sure',
  'fine',
  'well',
  'alright',
  'hey',
  'hello',
  'hi',
  'greetings',
  'welcome',
  'goodbye',
  'farewell',
  'now',
  'then',
  'here',
  'there',
  'today',
  'tonight',
  'tomorrow',
  'yesterday',
  'however',
  'besides',
  'meanwhile',
  'anyway',
  'actually',
  'honestly',
  'frankly',
  'perhaps',
  'maybe',
  'fortunately',
  'unfortunately',
  'strange',
  'funny',
  'interesting',
  'good',
  'great',
  'nice',
  'damn',
  'hell',
  'what',
  'where',
  'when',
  'why',
  'how',
  'who',
  'which',
  'this',
  'that',
  'these',
  'those',
  'my',
  'your',
  'his',
  'her',
  'our',
  'their',
  'its',
  'we',
  'you',
  'they',
  'he',
  'she',
  'it',
  'someone',
  'everyone',
  'nobody',
  'nothing',
  'something',
  'everything',
  // Common French starters
  'attends',
  'attendez',
  'écoute',
  'écoutez',
  'regarde',
  'regardez',
  'oui',
  'non',
  'merci',
  'pardon',
  'bon',
  'alors',
  'enfin',
  'vite',
  'salut',
  'bonjour'
]);

const EXACT_PHONETIC_OVERRIDES: Record<string, string> = {
  price: 'برايس',
  soap: 'سوب',
  ghost: 'غوست',
  dutch: 'داتش',
  arthur: 'آرثر',
  morgan: 'مورغان',
  john: 'جون',
  marston: 'مارستون',
  sadie: 'سيدي',
  micah: 'مايكا',
  hosea: 'هوزيا',
  geralt: 'جيرالت',
  vesemir: 'فيسيمير',
  ciri: 'سيري',
  yennefer: 'ينيفير',
  triss: 'تريس',
  dandelion: 'داندليون',
  melina: 'ميلينا',
  ranni: 'راني',
  malenia: 'مالينيا',
  radahn: 'رادان',
  blaidd: 'بلايث',
  grace: 'غريس',
  faith: 'فيث',
  hope: 'هوب',
  will: 'ويل',
  bill: 'بيل',
  mark: 'مارك',
  ash: 'آش',
  rose: 'روز',
  hunter: 'هنتر',
  miller: 'ميلر',
  mason: 'ميسون',
  cooper: 'كوبر',
  archer: 'آرتشر',
  taylor: 'تايلور',
  ward: 'وارد',
  reed: 'ريد',
  clay: 'كلاي',
  cole: 'كول',
  wolf: 'وولف',
  sekiro: 'سيكيرو',
  leon: 'ليون',
  claire: 'كلير',
  ada: 'آدا',
  jill: 'جيل',
  chris: 'كريس',
  ethan: 'إيثان',
  snake: 'سنيك',
  otacon: 'أوتاكون',
  raiden: 'رايدن',
  cloud: 'كلاود',
  tifa: 'تيفا',
  aerith: 'آيريث',
  barret: 'باريت',
  shadowheart: 'شادوهارت',
  astarion: 'أستاريون',
  gale: 'غيل',
  karlach: 'كارلاك',
  paimon: 'بايمون',
  takemura: 'تاكيمورا',
  panam: 'بانام',
  judy: 'جودي',
  jackie: 'جاكي',
  ellie: 'إيلي',
  joel: 'جول',
  abby: 'آبي',
  kratos: 'كريتوس',
  atreus: 'أتريوس',
  mimir: 'ميمير',
  freya: 'فريا',
  dawn: 'دون',
  may: 'ماي',
  april: 'أبريل',
  june: 'جون',
  max: 'ماكس',
  chloe: 'كلوي',
  lara: 'لارا',
  croft: 'كروفت',
  // Honkai: Star Rail, JRPG & Story-Mode Names/Terms
  'march 7th': 'مارتش سيفنث',
  march: 'مارتش',
  'astral express': 'الأسترال إكسبرس',
  trailblazer: 'الرائد',
  stellaron: 'ستيلارون',
  kafka: 'كافكا',
  himeko: 'هيميكو',
  welt: 'ويلت',
  'dan heng': 'دان هنغ',
  dan: 'دان',
  heng: 'هنغ',
  'pom-pom': 'بوم بوم',
  firefly: 'فايرفلاي',
  acheron: 'أكيرون',
  robin: 'روبن',
  sunday: 'سانداي',
  aventurine: 'أفينتورين',
  'black swan': 'بلاك سوان',
  bronya: 'برونيا',
  seele: 'سيلي',
  tingyun: 'تينغيون',
  'jing yuan': 'جينغ يوان',
  shepard: 'شيبارد',
  garrus: 'غاروس',
  liara: 'ليارا',
  tali: 'تالي',
  johnny: 'جوني',
  silverhand: 'سيلفرهاند',
  songbird: 'سونغبيرد',
  noctis: 'نوكتيس',
  sephiroth: 'سيفيروث',
  furina: 'فورينا',
  nahida: 'ناهيدا',
  zhongli: 'جونغلي',
  kiana: 'كيانا',
  jinx: 'جينكس'
};

/**
 * Repairs common OCR punctuation & spacing glitches in game subtitles BEFORE translation:
 * - Normalizes spaced dots (`. . .`, `..`, `,..`, `…`) into clean `...`
 * - Inserts missing spaces after `,`, `.`, `!`, `?`, `;`, `:` so MT engines never
 *   confuse `Wait.Don't` or `move,Faith` with domain names/filenames!
 * - Removes stray OCR spaces before punctuation (`Wait , Geralt .` -> `Wait, Geralt.`)
 */
export function repairOcrPunctuationAndSpacing(raw: string): string {
  if (!raw) return '';

  let out = raw
    // Normalize smart quotes & unicode ellipses
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[…‥]+/g, '...');

  // Convert spaced OCR dots like ". . ." or ",.." or ".,." or ".." into "..."
  out = out.replace(/(?:[.,]\s*){2,}\./g, '...');
  out = out.replace(/\.{2,}/g, '...');

  // Remove spaces BEFORE comma, semicolon, colon, !, ?
  out = out.replace(/\s+([,;:!?])/g, '$1');

  // Remove space BEFORE a single period (without breaking "...")
  out = out.replace(/([^\s.])\s+\.(?!\.)/g, '$1.');
  // Remove space BEFORE "..." when attached to a word ("Wait ..." -> "Wait...")
  out = out.replace(/([A-Za-zÀ-ÿ0-9'"])\s+\.\.\./g, '$1...');

  // Ensure a space AFTER "..." when immediately followed by a letter/quote ("Wait...Grace" -> "Wait... Grace")
  out = out.replace(/\.\.\.([A-Za-zÀ-ÿ"'])/g, '... $1');

  // Ensure a space AFTER comma when followed by a letter (preserving numbers like 1,250)
  out = out.replace(/([A-Za-zÀ-ÿ'"\]\)])\s*,\s*([A-Za-zÀ-ÿ"'])/g, '$1, $2');

  // Ensure a space AFTER !, ?, ; when followed by a letter/number
  out = out.replace(/([!?;])([A-Za-zÀ-ÿ0-9"'])/g, '$1 $2');

  // Ensure a space AFTER : when followed by a letter (excluding timestamps like 12:30)
  out = out.replace(/([A-Za-zÀ-ÿ]):([A-Za-zÀ-ÿ"'])/g, '$1: $2');

  // Ensure a space AFTER a single period when glued to the next word:
  // e.g. "Wait.Don't" -> "Wait. Don't", "Mr.Price" -> "Mr. Price", "here.go" -> "here. go"
  // Preserves single-letter initials like "U.S." or "A.J."
  out = out.replace(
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
  );
  // Also handle "Wait.I" or "here.A" (word of 2+ letters followed by '.' and Capital letter)
  out = out.replace(/\b([A-Za-zÀ-ÿ]{2,})\.([A-ZÀ-Ý])\b/g, '$1. $2');

  return out.replace(/[ \t]{2,}/g, ' ').trim();
}

/**
 * Determines if Line 1 of a multi-line OCR block is a Character Nameplate
 * (supports both ALL CAPS like `VESEMIR` and Title Case like `Arthur Morgan` or `Melina`).
 */
export function isLikelySpeakerNameplate(line1: string, line2?: string): boolean {
  const trimmed = line1.trim();
  if (trimmed.length < 2 || trimmed.length > 28) return false;

  // Nameplates do not end with dialogue sentence punctuation
  if (/[.!?,;…"']$/.test(trimmed)) return false;

  // Case A: ALL CAPS nameplate ("VESEMIR", "SOLDIER 76")
  if (/^[A-ZÀ-Ý][A-ZÀ-Ý0-9 _.'-]+$/.test(trimmed)) {
    if (line2 && line2.trim().length <= trimmed.length && trimmed.includes(' ')) {
      return false;
    }
    return true;
  }

  // Case B: Title-Case nameplate ("Arthur Morgan", "Melina", "Captain Price", "Geralt of Rivia")
  const words = trimmed.split(/\s+/);
  if (words.length < 1 || words.length > 4) return false;

  // Single-word line 1 must not be a common dialogue starter ("Wait", "Hello", "Listen")
  if (words.length === 1) {
    const cleanWord = words[0].replace(/['’]s$/i, '').toLowerCase();
    if (SENTENCE_STARTER_NON_NAMES.has(cleanWord)) {
      return false;
    }
    if (!/^[A-ZÀ-Ý][a-zà-ÿ'’-]{1,22}$/.test(words[0])) {
      return false;
    }
    return Boolean(line2 && line2.trim().length > trimmed.length);
  }

  // Multi-word nameplate: every word is either a small name particle ("of", "the", "de", "van", "von")
  // or starts with a Capital Letter (including titles like "Dr.", "Capt.", Roman numerals "II", "VII")
  const particles = new Set(['of', 'the', 'de', 'da', 'di', 'van', 'von', 'al', 'el', 'la', 'le']);
  const firstLower = words[0].replace(/\.$/, '').toLowerCase();
  if (
    firstLower === 'the' &&
    words.length === 2 &&
    SENTENCE_STARTER_NON_NAMES.has(words[1].toLowerCase())
  ) {
    return false;
  }
  // Reject normal sentences whose 2nd word happens to be 'I' ("Wait I...")
  if (words[1] === 'I' || words[1]?.startsWith("I'")) {
    return false;
  }
  // Reject if word 0 is a normal sentence verb/pronoun/question ("Keep Your...", "We Need...")
  const sentenceOpeners = new Set([
    'keep',
    'hold',
    'stay',
    'wait',
    'look',
    'listen',
    'we',
    'you',
    'they',
    'he',
    'she',
    'it',
    'this',
    'that',
    'what',
    'where',
    'when',
    'why',
    'how',
    'who',
    'do',
    'don',
    "don't",
    'can',
    'let',
    "let's"
  ]);
  if (sentenceOpeners.has(firstLower)) {
    return false;
  }

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (i > 0 && particles.has(w.toLowerCase())) continue;
    if (i > 0 && /^\d+(?:st|nd|rd|th)?$/i.test(w)) continue;
    if (!/^[A-ZÀ-Ý][A-Za-zÀ-ÿ0-9.'’-]*$/.test(w)) {
      return false;
    }
  }

  return true;
}

function isSentenceStartBefore(text: string, wordStartIndex: number): boolean {
  let i = wordStartIndex - 1;
  while (i >= 0 && /\s/.test(text[i])) {
    i--;
  }
  if (i < 0) return true;

  const prevChar = text[i];
  // Opening quotes / brackets / dashes before a word
  if (prevChar === '"' || prevChar === "'" || prevChar === '(' || prevChar === '[' || prevChar === '—') {
    let j = i - 1;
    while (j >= 0 && /\s/.test(text[j])) j--;
    if (j < 0) return true;
    if (/[.!?:;\n]/.test(text[j])) return true;
  }

  if (prevChar === '!' || prevChar === '?' || prevChar === ':' || prevChar === '\n') {
    return true;
  }

  if (prevChar === '.') {
    // Check if this period belongs to an abbreviation like "Mr." or "Dr." or "Capt."
    const beforeDot = text.slice(0, i);
    const abbrMatch = beforeDot.match(/\b([A-Za-z]{1,5})$/);
    if (abbrMatch && COMMON_ABBREVIATIONS.has(abbrMatch[1].toLowerCase())) {
      return false; // After "Mr.", the next capitalized word IS a Proper Name!
    }
    return true;
  }

  return false;
}

/**
 * Extracts Proper Names (which always start with a Capital Letter!) from a dialogue line:
 * 1) Mid-sentence Capitalized words/phrases (e.g. after a comma `, Dutch`, `, Soap`, or after verbs/prepositions `until Bill`, `near Rose's`)
 * 2) Vocative Capitalized names at the start of a clause followed immediately by a comma (`Grace, listen to me.`)
 * 3) Sentence-initial `Will` when followed by a verb like `is/was/has` (`Will is still inside`)
 * 4) Any Capitalized word matching `knownNames` from earlier lines in the scene.
 */
export function extractProperNamesFromDialogue(
  repairedText: string,
  knownNames: ReadonlySet<string> = new Set()
): string[] {
  const found = new Set<string>();
  const knownLower = new Set(Array.from(knownNames, (n) => n.toLowerCase()));

  // Preserve ordinal/numbered character names (e.g. "March 7th") and iconic game terms before exclusion runs
  if (/\bMarch\s+7th\b/.test(repairedText)) {
    found.add('March 7th');
  }
  if (/\bAstral\s+Express\b/.test(repairedText)) {
    found.add('Astral Express');
  }

  // When >= 80% of 3+ words are Title-Case (e.g. player choices or UI banners like
  // "Draw Silver Sword"), capitalization loses its proper-noun signal; only match known names.
  const alphaWords = repairedText.match(/[A-Za-zÀ-ÿ]+/g) ?? [];
  const capWordsCount = alphaWords.filter((w) => /^[A-ZÀ-Ý]/.test(w)).length;
  const isTitleCaseBanner = alphaWords.length >= 3 && capWordsCount / alphaWords.length >= 0.8;

  // Match Title-Case words (1 or 2 consecutive Title-Case words like "Arthur Morgan")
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
        const cleanSecOnly = rawSecond.replace(/['’]s$/i, '');
        const secLower = cleanSecOnly.toLowerCase();
        if (knownLower.has(secLower) || EXACT_PHONETIC_OVERRIDES[secLower]) {
          found.add(cleanSecOnly);
        }
      }
      continue;
    }

    const atStart = isSentenceStartBefore(repairedText, startIdx);

    // If two consecutive Title-Case words (e.g., "Arthur Morgan" or "Captain Price")
    if (rawSecond) {
      const cleanSecond = rawSecond.replace(/['’]s$/i, '');
      const secondLower = cleanSecond.toLowerCase();

      // e.g. "Captain Price" -> "Captain" is a title, "Price" is the proper name
      if (NON_NAME_CAPITALIZED_WORDS.has(firstLower)) {
        if (!NON_NAME_CAPITALIZED_WORDS.has(secondLower) && cleanSecond.length >= 2) {
          found.add(cleanSecond);
        }
        continue;
      }

      // If at start of sentence and word 1 is a normal sentence opener ("Keep Your..."), skip word 1
      if (atStart && SENTENCE_STARTER_NON_NAMES.has(firstLower)) {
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

    if (NON_NAME_CAPITALIZED_WORDS.has(firstLower)) {
      continue;
    }

    if (!atStart) {
      // Mid-sentence Capitalized Word -> Proper Name!
      found.add(cleanFirst);
      continue;
    }

    // At sentence start:
    // 1. Known character name from scene/speaker
    if (knownLower.has(firstLower)) {
      found.add(cleanFirst);
      continue;
    }

    // 2. "Will is / was / has / had / said / went / knows / wants / needs"
    if (firstLower === 'will') {
      const after = repairedText.slice(startIdx + rawFirst.length);
      if (/^\s+(?:is|was|has|had|said|went|knows|wants|needs|can|will|died|left)\b/i.test(after)) {
        found.add(cleanFirst);
        continue;
      }
    }

    // 3. Vocative Name at start of sentence followed immediately by a comma: "Grace, listen to me."
    if (!SENTENCE_STARTER_NON_NAMES.has(firstLower)) {
      const after = repairedText.slice(startIdx + rawFirst.length);
      if (/^,\s+[a-zà-ÿ]/i.test(after)) {
        found.add(cleanFirst);
      }
    }
  }

  return Array.from(found);
}

function transliterateSingleWord(word: string): string {
  const clean = word.replace(/['’]s$/i, '').trim();
  if (!clean) return '';

  const lower = clean.toLowerCase();
  if (EXACT_PHONETIC_OVERRIDES[lower]) {
    return EXACT_PHONETIC_OVERRIDES[lower];
  }

  let s = lower;
  // Digraphs & trigraphs first
  s = s
    .replace(/tch/g, 'تش')
    .replace(/sh/g, 'ش')
    .replace(/ch/g, 'تش')
    .replace(/th/g, 'ث')
    .replace(/ph/g, 'ف')
    .replace(/gh/g, 'غ')
    .replace(/kh/g, 'خ')
    .replace(/ck/g, 'ك')
    .replace(/qu/g, 'كو')
    .replace(/oo/g, 'و')
    .replace(/ee/g, 'ي')
    .replace(/ea/g, 'ي')
    .replace(/ai|ay/g, 'اي')
    .replace(/ou|ow/g, 'او');

  // Initial vowel gets Alef/Hamza carrier in Arabic transliteration
  s = s
    .replace(/^a/, 'أ')
    .replace(/^e/, 'إي')
    .replace(/^i/, 'إي')
    .replace(/^o/, 'أو')
    .replace(/^u/, 'أو');

  // Remaining single characters
  const charMap: Record<string, string> = {
    a: 'ا',
    b: 'ب',
    c: 'ك',
    d: 'د',
    e: 'ي',
    f: 'ف',
    g: 'غ',
    h: 'ه',
    i: 'ي',
    j: 'ج',
    k: 'ك',
    l: 'ل',
    m: 'م',
    n: 'ن',
    o: 'و',
    p: 'ب',
    q: 'ك',
    r: 'ر',
    s: 'س',
    t: 'ت',
    u: 'و',
    v: 'ف',
    w: 'و',
    x: 'كس',
    y: 'ي',
    z: 'ز',
    '-': ' '
  };

  let out = '';
  for (const ch of s) {
    out += charMap[ch] ?? ch;
  }

  // Collapse duplicate identical Arabic long vowels ("يي" -> "ي", "اا" -> "ا")
  out = out.replace(/ا{2,}/g, 'ا').replace(/ي{2,}/g, 'ي').replace(/و{2,}/g, 'و');
  return out;
}

/**
 * Clean phonetic Latin-to-Arabic transliterator for Proper Names when offline or when
 * an MT engine mistakenly translates a character's name as a common dictionary noun
 * (e.g. `Soap` -> `سوب`, `Dutch` -> `داتش`, `Price` -> `برايس`, `Faith` -> `فيث`).
 */
export function transliterateLatinNameToArabic(fullName: string): string {
  const trimmedFull = fullName.trim();
  const fullOverride = EXACT_PHONETIC_OVERRIDES[trimmedFull.toLowerCase()];
  if (fullOverride) {
    return fullOverride;
  }

  const titleMap: Record<string, string> = {
    captain: 'الكابتن',
    capt: 'الكابتن',
    doctor: 'الدكتور',
    dr: 'د.',
    professor: 'البروفيسور',
    prof: 'البروفيسور',
    general: 'الجنرال',
    gen: 'الجنرال',
    commander: 'القائد',
    lord: 'اللورد',
    lady: 'الليدي',
    sir: 'السير',
    king: 'الملك',
    queen: 'الملكة',
    prince: 'الأمير',
    princess: 'الأميرة',
    father: 'الأب',
    mother: 'الأم',
    sister: 'الأخت',
    brother: 'الأخ',
    agent: 'العميل',
    detective: 'المحقق',
    officer: 'الضابط',
    sergeant: 'الرقيب',
    sgt: 'الرقيب',
    lieutenant: 'الملازم',
    lt: 'الملازم',
    mr: 'السيد',
    mrs: 'السيدة',
    ms: 'الآنسة'
  };

  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  return parts
    .map((part, idx) => {
      const cleanTitle = part.replace(/\.$/, '').toLowerCase();
      if (idx === 0 && titleMap[cleanTitle]) {
        return titleMap[cleanTitle];
      }
      if (/^(?:of|de|van|von)$/i.test(part)) {
        return 'من';
      }
      if (/^[IVX]+$/.test(part)) {
        return part;
      }
      return transliterateSingleWord(part);
    })
    .filter(Boolean)
    .join(' ');
}

export function hasExactPhoneticOverride(word: string): boolean {
  return Boolean(EXACT_PHONETIC_OVERRIDES[word.trim().toLowerCase()]);
}

const ENGLISH_GAME_IDIOM_REWRITES: ReadonlyArray<[RegExp, string]> = [
  [/\bdon['’]t sweat it\b/gi, 'do not worry'],
  [/\bdo not sweat it\b/gi, 'do not worry'],
  [/\bi['’]?ve got your back\b/gi, 'I will protect you'],
  [/\bwe['’]?ve got your back\b/gi, 'we will protect you'],
  [/\bgot your back\b/gi, 'protect you'],
  [/\bwatch your back\b/gi, 'stay alert'],
  [/\byou['’]ve got to be kidding me\b/gi, 'you must be joking'],
  [/\byou gotta be kidding me\b/gi, 'you must be joking'],
  [/\bcut it out\b/gi, 'stop doing that'],
  [/\bknock it off\b/gi, 'stop doing that'],
  [/\bgive me a break\b/gi, 'spare me this nonsense'],
  [/\btake it easy\b/gi, 'calm down'],
  [/\bpull yourself together\b/gi, 'compose yourself'],
  [/\bkeep it together\b/gi, 'stay composed'],
  [/\bhang in there\b/gi, 'stay strong'],
  [/\b(?:hold|hang) on(?=\s*(?:[,!?.—\-…]|$))/gi, 'wait a moment'],
  [/\bmy bad\b/gi, 'my fault'],
  [/\bfor real\b/gi, 'truly'],
  [/^no way(?=[!.,?—\s]|$)/gi, 'impossible'],
  [/\bnever mind\b/gi, 'forget about it'],
  [/\bpiece of cake\b/gi, 'very easy'],
  [/\bout of the blue\b/gi, 'suddenly'],
  [/\bfair enough\b/gi, 'that is reasonable'],
  [/\bcount me in\b/gi, 'I will join you'],
  [/\bwhat the (?:hell|heck)\b/gi, 'what on earth'],
  [/\bdoes(?:n['’]| no)t make sense\b/gi, 'does not seem logical'],
  [/\bmakes? sense\b/gi, 'seems logical'],
  [/\bkeep your guard up\b/gi, 'stay alert'],
  [/\bkeep your head down\b/gi, 'stay low'],
  [/\byou['’]ve got to be out of your mind\b/gi, 'you must have lost your mind'],
  [/\bout of (?:your|my|his|her|their) mind\b/gi, 'completely insane'],
  [/\bfell for (?:that|it)\b/gi, 'were fooled by that'],
  [/\bfall for (?:that|it)\b/gi, 'be fooled by that'],
  [/\bspill it\b/gi, 'tell me the truth'],
  [/\bone last score\b/gi, 'one final heist'],
  [/\bmake no mistake\b/gi, 'be certain'],
  [/\bgone for good\b/gi, 'gone forever'],
  [/\bseriously\?/gi, 'really?'],
  [/\bi['’]?m not in the mood for\b/gi, 'I have no patience for'],
  [/\bsave your breath\b/gi, 'do not waste your words'],
  [/\bnone of your business\b/gi, 'this does not concern you'],
  [/\blong time no see\b/gi, 'it has been a long time'],
  [/\bmark my words\b/gi, 'remember what I say'],
  [/,\s*sweetie(?=[.!?\s,]|$)/gi, ', my dear'],
  [/,\s*partner(?=[.!?\s]|$)/gi, ', my friend']
];

/**
 * Rewrites common idiomatic English game/RPG expressions into direct phrasing before MT fallback
 * so literary Fusha localization never produces grotesque literal calques.
 */
export function rewriteEnglishGameIdiomsForTranslation(text: string): string {
  let out = text;
  for (const [pattern, replacement] of ENGLISH_GAME_IDIOM_REWRITES) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

const ARABIC_MT_POLISH_REPLACEMENTS: ReadonlyArray<[RegExp, string]> = [
  [/لا تتعرّ?ق/g, 'لا تقلق'],
  [/(?:لقد )?حصلنا على ظهرك/g, 'نحن نحميك'],
  [/(?:لدي|أملك) ظهرك/g, 'أنا أساندك'],
  [/أعطني استراحة/g, 'كفى هذا'],
  [/بجد([.!؟])/g, 'حقاً$1'],
  [/حافظ على حراستك/g, 'ابقَ في حالة تأهب'],
  [/البقاء في حالة تأهب/g, 'ابقَ في حالة تأهب'],
  [/خارج عقلك/g, 'قد فقدت صوابك'],
  [/نتيجة أخيرة/g, 'عملية أخيرة'],
  [/اسكبها/g, 'تكلم بصراحة'],
  [/ألا تقول إنك/g, 'لا تقل لي إنك'],
  [/استرخي يا عزيزتي/g, 'اهدأ يا عزيزي'],
  [/يا\s+شريك(?=[.!؟،,\s]|$)/g, 'يا رفيقي'],
  [/،\s*شريك([.!؟]?)/g, '، يا رفيقي$1']
];

/**
 * Polishes fallback Arabic machine-translated lines to eliminate literal idiom calques.
 */
export function polishArabicGameTranslation(arabic: string): string {
  let out = arabic.trim();
  for (const [pattern, replacement] of ARABIC_MT_POLISH_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}
