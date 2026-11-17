/**
 * Pure domain linguistic data dictionaries for proper-name detection, RPG/story-mode
 * phonetic overrides, and idiomatic MT pre/post-localization rules.
 */

export const COMMON_ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'st', 'lt', 'capt', 'sgt', 'gen',
  'col', 'maj', 'prof', 'lv', 'lvl', 'vs', 'no', 'jr', 'sr'
]);

export const NON_NAME_CAPITALIZED_WORDS = new Set([
  'i', "i'm", "i'll", "i've", "i'd", 'ok', 'okay',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'january', 'february', 'march', 'april', 'june', 'july', 'august',
  'september', 'october', 'november', 'december',
  'north', 'south', 'east', 'west', 'northern', 'southern', 'eastern', 'western',
  'god', 'lord', 'lady', 'sir', 'king', 'queen', 'prince', 'princess',
  'captain', 'general', 'doctor', 'father', 'mother', 'brother', 'sister',
  'master', 'commander', 'officer', 'professor', 'major', 'colonel',
  'lieutenant', 'sergeant', 'agent', 'detective', 'chief', 'boss',
  'mr', 'mrs', 'ms', 'dr', 'the', 'a', 'an', 'of', 'and', 'or', 'in', 'on', 'at', 'to', 'for', 'from',
  // Common UI/choice verbs & item nouns
  'draw', 'drink', 'open', 'close', 'use', 'equip', 'check', 'read', 'save', 'load',
  'continue', 'retry', 'skip', 'exit', 'quit', 'back', 'cancel', 'confirm', 'accept', 'refuse',
  'attack', 'defend', 'search', 'inspect', 'talk', 'speak', 'sword', 'blade', 'potion',
  'shield', 'armor', 'key', 'door', 'gate', 'cat', 'silver', 'iron', 'steel', 'gold',
  'map', 'menu', 'game', 'quest', 'journal', 'power', 'grid',
  // English contractions & RPG organization nouns
  "don't", "doesn't", "didn't", "won't", "wouldn't", "can't", "couldn't", "shouldn't",
  "isn't", "aren't", "wasn't", "weren't", "haven't", "hasn't", "you're", "we're", "they're",
  "it's", "that's", "there's", "here's", "what's", "let's", "he's", "she's",
  'legion', 'antimatter', 'astral', 'express', 'trailblazer', 'order', 'council', 'empire',
  'republic', 'alliance', 'federation', 'kingdom', 'company', 'academy', 'station', 'aeon',
  'aeons', 'society', 'guild', 'division', 'corp',
  // Capitalized literary/philosophical/RPG nouns that must stay translated by meaning, never phoneticized as people
  'destiny', 'fate', 'fortune', 'time', 'memory', 'memories', 'destruction', 'preservation',
  'abundance', 'harmony', 'nihility', 'elation', 'hunt', 'erudition', 'finality', 'remembrance',
  'death', 'life', 'truth', 'void', 'abyss', 'dawn', 'dusk', 'light', 'darkness', 'shadow',
  'chaos', 'honor', 'justice', 'mercy', 'peace', 'war', 'freedom', 'wisdom', 'courage',
  'pain', 'sorrow', 'joy', 'fear', 'hope', 'dream', 'dreams', 'soul', 'spirit', 'elder', 'high',
  'system', 'narrator', 'unknown', 'guard', 'soldier', 'merchant', 'stranger', 'villager', 'voice'
]);

export const SPEAKER_ROLE_ARABIC: Record<string, string> = {
  narrator: 'الراوي',
  system: 'النظام',
  unknown: 'مجهول',
  stranger: 'الغريب',
  voice: 'صوت',
  'mysterious voice': 'صوت غامض',
  'mystery voice': 'صوت غامض',
  guard: 'الحارس',
  soldier: 'الجندي',
  knight: 'الفارس',
  merchant: 'التاجر',
  shopkeeper: 'البائع',
  innkeeper: 'صاحب النُزُل',
  villager: 'القروي',
  elder: 'الشيخ',
  'old man': 'الرجل العجوز',
  'old woman': 'المرأة العجوز',
  child: 'الطفل',
  boy: 'الفتى',
  girl: 'الفتاة',
  crowd: 'الحشد',
  announcer: 'المُذيع',
  messenger: 'الرسول',
  spy: 'الجاسوس',
  priest: 'الكاهن',
  trailblazer: 'الرائد',
  protagonist: 'البطل',
  hero: 'البطل'
};

export const SENTENCE_STARTER_NON_NAMES = new Set([
  ...NON_NAME_CAPITALIZED_WORDS,
  'wait', 'stop', 'listen', 'look', 'watch', 'hold', 'stay', 'keep', 'come', 'go', 'run',
  'move', 'help', 'please', 'sorry', 'thanks', 'thank', 'careful', 'quick', 'hurry', 'easy',
  'calm', 'quiet', 'silence', 'freeze', 'relax', 'attention', 'warning', 'remember', 'forget',
  'take', 'give', 'tell', 'ask', 'leave', 'let', 'do', 'did', 'does', 'can', 'could',
  'would', 'should', 'must', 'may', 'might', 'yes', 'no', 'yeah', 'nah', 'nope', 'sure',
  'fine', 'well', 'alright', 'hey', 'hello', 'hi', 'greetings', 'welcome', 'goodbye', 'farewell',
  'now', 'then', 'here', 'there', 'today', 'tonight', 'tomorrow', 'yesterday', 'however',
  'besides', 'meanwhile', 'anyway', 'actually', 'honestly', 'frankly', 'perhaps', 'maybe',
  'fortunately', 'unfortunately', 'strange', 'funny', 'interesting', 'good', 'great', 'nice',
  'damn', 'hell', 'what', 'where', 'when', 'why', 'how', 'who', 'which', 'this', 'that',
  'these', 'those', 'my', 'your', 'his', 'her', 'our', 'their', 'its', 'we', 'you', 'they',
  'he', 'she', 'it', 'someone', 'everyone', 'nobody', 'nothing', 'something', 'everything',
  'attends', 'attendez', 'écoute', 'écoutez', 'regarde', 'regardez', 'oui', 'non',
  'merci', 'pardon', 'bon', 'alors', 'enfin', 'vite', 'salut', 'bonjour'
]);

export const TITLE_PREFIX_ARABIC: Record<string, string> = {
  captain: 'الكابتن', capt: 'الكابتن', doctor: 'الدكتور', dr: 'د.',
  professor: 'البروفيسور', prof: 'البروفيسور', general: 'الجنرال', gen: 'الجنرال',
  commander: 'القائد', lord: 'اللورد', lady: 'الليدي', sir: 'السير',
  king: 'الملك', queen: 'الملكة', prince: 'الأمير', princess: 'الأميرة',
  father: 'الأب', mother: 'الأم', sister: 'الأخت', brother: 'الأخ',
  agent: 'العميل', detective: 'المحقق', officer: 'الضابط', sergeant: 'الرقيب',
  sgt: 'الرقيب', lieutenant: 'الملازم', lt: 'الملازم', mr: 'السيد',
  mrs: 'السيدة', ms: 'الآنسة'
};

export const EXACT_PHONETIC_OVERRIDES: Record<string, string> = {
  price: 'برايس', soap: 'سوب', ghost: 'غوست', dutch: 'داتش', arthur: 'آرثر',
  morgan: 'مورغان', john: 'جون', marston: 'مارستون', sadie: 'سيدي', micah: 'مايكا',
  hosea: 'هوزيا', geralt: 'جيرالت', vesemir: 'فيسيمير', ciri: 'سيري', yennefer: 'ينيفير',
  triss: 'تريس', dandelion: 'داندليون', melina: 'ميلينا', ranni: 'راني', malenia: 'مالينيا',
  radahn: 'رادان', blaidd: 'بلايث', grace: 'غريس', faith: 'فيث', hope: 'هوب', will: 'ويل',
  bill: 'بيل', mark: 'مارك', ash: 'آش', rose: 'روز', hunter: 'هنتر', miller: 'ميلر',
  mason: 'ميسون', cooper: 'كوبر', archer: 'آرتشر', taylor: 'تايلور', ward: 'وارد',
  reed: 'ريد', clay: 'كلاي', cole: 'كول', wolf: 'وولف', sekiro: 'سيكيرو', leon: 'ليون',
  claire: 'كلير', ada: 'آدا', jill: 'جيل', chris: 'كريس', ethan: 'إيثان', snake: 'سنيك',
  otacon: 'أوتاكون', raiden: 'رايدن', cloud: 'كلاود', tifa: 'تيفا', aerith: 'آيريث',
  barret: 'باريت', shadowheart: 'شادوهارت', astarion: 'أستاريون', gale: 'غيل',
  karlach: 'كارلاك', paimon: 'بايمون', takemura: 'تاكيمورا', panam: 'بانام', judy: 'جودي',
  jackie: 'جاكي', ellie: 'إيلي', joel: 'جول', abby: 'آبي', kratos: 'كريتوس',
  atreus: 'أتريوس', mimir: 'ميمير', freya: 'فريا', dawn: 'دون', may: 'ماي',
  april: 'أبريل', june: 'جون', max: 'ماكس', chloe: 'كلوي', lara: 'لارا', croft: 'كروفت',
  // Star Rail & story-mode proper names
  'march 7th': 'مارتش سيفنث', march: 'مارتش', 'astral express': 'الأسترال إكسبرس',
  trailblazer: 'الرائد', stellaron: 'ستيلارون', kafka: 'كافكا', himeko: 'هيميكو',
  welt: 'ويلت', 'dan heng': 'دان هنغ', dan: 'دان', heng: 'هنغ', 'pom-pom': 'بوم بوم',
  firefly: 'فايرفلاي', acheron: 'أكيرون', robin: 'روبن', sunday: 'سانداي',
  aventurine: 'أفينتورين', 'black swan': 'بلاك سوان', bronya: 'برونيا', seele: 'سيلي',
  tingyun: 'تينغيون', 'jing yuan': 'جينغ يوان', shepard: 'شيبارد', garrus: 'غاروس',
  liara: 'ليارا', tali: 'تالي', johnny: 'جوني', silverhand: 'سيلفرهاند',
  songbird: 'سونغبيرد', noctis: 'نوكتيس', sephiroth: 'سيفيروث', furina: 'فورينا',
  nahida: 'ناهيدا', zhongli: 'جونغلي', kiana: 'كيانا', jinx: 'جينكس'
};

export const ENGLISH_GAME_IDIOM_REWRITES: ReadonlyArray<[RegExp, string]> = [
  [/\bdon['’]t sweat it\b/gi, 'do not worry'],
  [/\bdo not sweat it\b/gi, 'do not worry'],
  [/\bi['’]?ve got your back\b/gi, 'I will protect you'],
  [/\bwe['’]?ve got your back\b/gi, 'we will protect you'],
  [/\bgot your back\b/gi, 'protect you'],
  [/\bwatch your back\b/gi, 'stay alert'],
  [/\bkeep your guard up\b/gi, 'stay alert'],
  [/\bkeep your head down\b/gi, 'stay low'],
  [/\byou['’]ve got to be kidding me\b/gi, 'you must be joking'],
  [/\byou gotta be kidding me\b/gi, 'you must be joking'],
  [/\byou['’]ve got to be out of your mind\b/gi, 'you must have lost your mind'],
  [/\bout of (?:your|my|his|her|their) mind\b/gi, 'completely insane'],
  [/\bfell for (?:that|it)\b/gi, 'were fooled by that'],
  [/\bfall for (?:that|it)\b/gi, 'be fooled by that'],
  [/\bspill it\b/gi, 'tell me the truth'],
  [/\bone last score\b/gi, 'one final heist'],
  [/\bmake no mistake\b/gi, 'be certain'],
  [/\bgone for good\b/gi, 'gone forever'],
  [/\b((?:left|leave|leaving|quit|quitting|stopped|vanished|disappeared|closed|ended)(?:\s+[^.!?,;]{1,22})?)\s+for good(?=[.!?;,]|\s*$)/gi, '$1 forever'],
  [/\bseriously\?/gi, 'really?'],
  [/\bi['’]?m not in the mood for\b/gi, 'I have no patience for'],
  [/\bcut it out\b/gi, 'stop doing that'],
  [/\bknock it off\b/gi, 'stop doing that'],
  [/\bgive me a break\b/gi, 'spare me this nonsense'],
  [/\bsave your breath\b/gi, 'do not waste your words'],
  [/\bnone of your business\b/gi, 'this does not concern you'],
  [/\blong time no see\b/gi, 'it has been a long time'],
  [/\bmark my words\b/gi, 'remember what I say'],
  [/\bno hard feelings\b/gi, 'no resentment between us'],
  [/\btake it easy\b/gi, 'calm down'],
  [/\bpull yourself together\b/gi, 'compose yourself'],
  [/\bkeep it together\b/gi, 'stay composed'],
  [/\bhang in there\b/gi, 'stay strong'],
  [/\b(?:hold|hang) on(?=\s*(?:[,!?.—\-…]|$))/gi, 'wait a moment'],
  [/\bmy bad\b/gi, 'my fault'],
  [/\bfor real(?=[!.,?—]|$)/gi, 'truly'],
  [/^no way(?=[!.,?—]|$)/gi, 'impossible'],
  [/\bnever mind\b/gi, 'forget about it'],
  [/\bpiece of cake\b/gi, 'very easy'],
  [/\bout of the blue\b/gi, 'unexpectedly'],
  [/\bfair enough\b/gi, 'that is reasonable'],
  [/\bcount me in\b/gi, 'I will join you'],
  [/\bwhat the (?:hell|heck)\b/gi, 'what on earth'],
  [/\bdoes(?:n['’]| no)t make sense\b/gi, 'does not seem logical'],
  [/\bmakes? sense(?!\s+of\b)\b/gi, 'seems logical'],
  [/,\s*sweetie(?=[.!?\s,]|$)/gi, ', my dear'],
  [/,\s*partner(?=[.!?\s]|$)/gi, ', my friend']
];

export const ARABIC_MT_POLISH_REPLACEMENTS: ReadonlyArray<[RegExp, string]> = [
  [/لا تتعرّ?ق/g, 'لا تقلق'],
  [/(?:لقد )?حصلنا على ظهرك/g, 'نحن نحميك'],
  [/(?:لدي|أملك) ظهرك/g, 'أنا أساندك'],
  [/أعطني استراحة/g, 'كفى هذا'],
  [/بجد([.!؟,\s]|$)/g, 'حقاً$1'],
  [/حافظ على حراستك/g, 'ابقَ في حالة تأهب'],
  [/البقاء في حالة تأهب/g, 'ابقَ في حالة تأهب'],
  [/خارج عقلك/g, 'قد فقدت صوابك'],
  [/نتيجة أخيرة/g, 'عملية أخيرة'],
  [/اسكبها/g, 'تكلم بصراحة'],
  [/ألا تقول إنك/g, 'لا تقل لي إنك'],
  [/استرخي يا عزيزتي/g, 'اهدأ يا عزيزي'],
  [/يا\s+شريك(?=[.!؟،,\s]|$)/g, 'يا رفيقي'],
  [/،\s*شريك([.!؟]?)/g, '، يا رفيقي$1'],
  // Neutralize any colloquial/Egyptian MT leakage back into crisp Modern Standard Arabic
  [/قلتلك/g, 'قلت لك'],
  [/قبل\s+كده/g, 'من قبل'],
  [/بعد\s+كده/g, 'بعد ذلك'],
  [/(?<![\u0600-\u06FF])كده(?=[.!؟،,\s]|$)/g, 'هكذا'],
  [/(?<![\u0600-\u06FF])خليك(?=\s|$)/g, 'كن'],
  [/(?<![\u0600-\u06FF])[إأا]?ستنّ?[ىي](?=[.!؟،,\s…]|$)/g, 'انتظر'],
  [/(?<![\u0600-\u06FF])(?:عشان|علشان)(?=\s|$)/g, 'لكي'],
  [/(?<![\u0600-\u06FF])دلوقتي(?=[.!؟،,\s]|$)/g, 'الآن'],
  [/(?<![\u0600-\u06FF])مفيش(?=\s|$)/g, 'لا يوجد'],
  [/(?<![\u0600-\u06FF])(?:عايز|عاوز)(?=\s|$)/g, 'أريد'],
  [/لا داعي للذعر من\s+(الرائد|مارتش(?:\s+سيفنث)?|تريل بليزر|دان هنغ|هيميكو|ويلت)/g, 'لا تذعر يا $1']
];
