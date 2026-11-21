import { OLLAMA_CLOUD_KEY_RX } from '../../shared/schemas';
import type {
  AiProviderId,
  ArabicFontFamily,
  ArabicStyleMode,
  ArabicVoiceId,
  GameGenrePreset,
  HotkeyConfig,
  OverlayTheme,
  ProviderCredentials,
  SampleSceneInput,
  SourceOcrLanguage,
  SubtitleTextColor
} from '../../shared/types';

export const SAMPLE_SCENES: SampleSceneInput[] = [
  {
    id: 'witcher_rpg',
    title: 'مشهد فانتازيا (RPG)',
    genre: 'rpg_fantasy',
    speakerOriginal: 'Vesemir',
    originalText:
      'Keep your silver blade drawn, Geralt! Hold [RB] to parry its claws before it lunges from the mist.'
  },
  {
    id: 'rdr_names',
    title: 'حوار شخصيات وأسماء',
    genre: 'general',
    speakerOriginal: 'Arthur Morgan',
    originalText:
      'Wait... Grace, listen to me. We need to move before dawn, Dutch, before Bill spots us.'
  },
  {
    id: 'vn_choices',
    title: 'حوار مع خيارات للاعب',
    genre: 'visual_novel',
    speakerOriginal: 'Takemura',
    originalText:
      'Guards have sealed the main bridge. How do we infiltrate the upper tower?',
    choicesOriginal: [
      'We cut power to the security grid first.',
      'Give me a rifle — I will clear a path.',
      'Wait until midnight for the shift change.'
    ]
  }
];

export const ARABIC_VOICES: ReadonlyArray<{
  id: ArabicVoiceId;
  label: string;
}> = [
  {
    id: 'ar-JO-SanaNeural',
    label: 'سَناء HD — فصحى أنثوية طبيعية ودافئة (مجاني فوراً - مُوصى به)'
  },
  {
    id: 'gemini-aoede',
    label: 'Gemini Aoede HD — صوت نسائي عربي طبيعي ومعبّر جداً (مفتاح Gemini)'
  },
  {
    id: 'gemini-kore',
    label: 'Gemini Kore HD — نبرة نسائية رصينة وواثقة (مفتاح Gemini)'
  },
  {
    id: 'gemini-leda',
    label: 'Gemini Leda HD — صوت نسائي شاب وحيوي (مفتاح Gemini)'
  },
  {
    id: 'groq-lulwa',
    label: 'Groq Orpheus لولوة — نبرة عربية نسائية واقعية جداً (مفتاح Groq)'
  },
  {
    id: 'groq-noura',
    label: 'Groq Orpheus نورة — أداء نسائي دافئ وسلس (مفتاح Groq)'
  },
  {
    id: 'ar-EG-SalmaNeural',
    label: 'سلمى HD — نبرة فصحى إذاعية ناعمة وواضحة'
  },
  {
    id: 'ar-AE-FatimaNeural',
    label: 'فاطمة HD — نبرة عربية صافية وهادئة'
  },
  {
    id: 'ar-LB-LaylaNeural',
    label: 'ليلى روائي HD — أداء تمثيلي عذب ودافئ (للقصص)'
  },
  {
    id: 'ar-SA-ZariyahNeural',
    label: 'زارية HD — صوت عربي فصيح ودافئ'
  },
  {
    id: 'ar-BH-LailaNeural',
    label: 'ليلى المخملية HD — نبرة هادئة فائقة النعومة'
  },
  {
    id: 'ar-MA-MounaNeural',
    label: 'مُنى HD — صوت نسائي مغربي رقيق وواضح'
  },
  {
    id: 'ar-DZ-AminaNeural',
    label: 'أمينة HD — صوت نسائي مغاربي طبيعي وسلس'
  },
  {
    id: 'ar-KW-NouraNeural',
    label: 'نورة ستوديو — نبرة عربية انسيابية مريحة'
  },
  {
    id: 'ar-LY-ImanNeural',
    label: 'إيمان — صوت أنثوي لطيف ومريح للأذن'
  },
  {
    id: 'ar-TN-ReemNeural',
    label: 'ريم — نبرة مغاربية ناعمة'
  },
  {
    id: 'openai-coral',
    label: 'OpenAI Coral HD — أداء صوتي سينمائي (مفتاح OpenAI)'
  },
  {
    id: 'openai-nova',
    label: 'OpenAI Nova HD — صوت أنثوي حيوي ناعم (مفتاح OpenAI)'
  }
];

export const PROVIDER_CARDS: ReadonlyArray<{
  id: AiProviderId;
  title: string;
  badge: string;
  desc: string;
}> = [
  {
    id: 'open_gpt',
    title: 'المحرّك البصري الذكي (AI Vision)',
    badge: 'بدون OCR عادي',
    desc: 'يقرأ شاشة اللعبة ويفهمها ويترجمها مباشرةً بالذكاء الاصطناعي في خطوة واحدة بدون أخطاء أو هلوسة القارئ التقليدي.'
  },
  {
    id: 'openai',
    title: 'OpenAI (GPT-4.1 mini)',
    badge: 'Vision + GPT',
    desc: 'قراءة بصرية وصياغة أدبية فائقة عبر مفتاح OpenAI المباشر.'
  },
  {
    id: 'openrouter',
    title: 'OpenRouter AI',
    badge: 'GPT-5.4 / Claude',
    desc: 'لتشغيل أحدث موديلات GPT-5.4 mini و Claude و Gemini بمفتاح موحّد.'
  },
  {
    id: 'gemini',
    title: 'Google Gemini Vision',
    badge: 'مفتاح مجاني',
    desc: 'يقرأ شاشة اللعبة بالصورة مباشرة ويفهم المتحدث والسياق بدقة سينمائية.'
  },
  {
    id: 'groq',
    title: 'Groq (Llama 4 Vision)',
    badge: 'سريع جداً',
    desc: 'استجابة شبه لحظية أثناء اللعب السريع.'
  },
  {
    id: 'deepseek',
    title: 'DeepSeek V3',
    badge: 'سياق أدبي',
    desc: 'صياغة عربية بليغة مع قارئ شاشة ويندوز السريع.'
  },
  {
    id: 'ollama',
    title: 'Ollama (محلي / سحابي)',
    badge: 'محلي أو مفتاح سحابي',
    desc: 'تشغيل محلي على جهازك أو سحابياً عبر ollama.com بموديلات gemma4 و kimi للرؤية البصرية.'
  },
  {
    id: 'quick_free',
    title: 'ترجمة فورية خفيفة',
    badge: 'طوارئ',
    desc: 'ترجمة سريعة خفيفة بدون ذكاء سياقي عند ضعف الاتصال.'
  }
];

export interface ProviderCredentialConfig {
  primaryKey: keyof ProviderCredentials;
  primaryLabel: string;
  primaryType: 'password' | 'text';
  primaryPlaceholder?: string;
  modelKey: keyof ProviderCredentials;
  modelLabel: string;
  secretKey?: keyof ProviderCredentials;
  secretLabel?: string;
  secretPlaceholder?: string;
}

export const PROVIDER_CREDENTIAL_FORMS: Readonly<
  Partial<Record<AiProviderId, ProviderCredentialConfig>>
> = {
  gemini: {
    primaryKey: 'geminiApiKey',
    primaryLabel: 'مفتاح Gemini API:',
    primaryType: 'password',
    primaryPlaceholder: 'AIzaSy...',
    modelKey: 'geminiModel',
    modelLabel: 'الموديل:'
  },
  groq: {
    primaryKey: 'groqApiKey',
    primaryLabel: 'مفتاح Groq API:',
    primaryType: 'password',
    primaryPlaceholder: 'gsk_...',
    modelKey: 'groqModel',
    modelLabel: 'الموديل:'
  },
  openrouter: {
    primaryKey: 'openrouterApiKey',
    primaryLabel: 'مفتاح OpenRouter API:',
    primaryType: 'password',
    primaryPlaceholder: 'sk-or-v1-...',
    modelKey: 'openrouterModel',
    modelLabel: 'الموديل:'
  },
  openai: {
    primaryKey: 'openaiApiKey',
    primaryLabel: 'مفتاح OpenAI API:',
    primaryType: 'password',
    primaryPlaceholder: 'sk-...',
    modelKey: 'openaiModel',
    modelLabel: 'الموديل:'
  },
  deepseek: {
    primaryKey: 'deepseekApiKey',
    primaryLabel: 'مفتاح DeepSeek API:',
    primaryType: 'password',
    primaryPlaceholder: 'sk-...',
    modelKey: 'deepseekModel',
    modelLabel: 'الموديل:'
  },
  ollama: {
    primaryKey: 'ollamaBaseUrl',
    primaryLabel: 'عنوان خادم Ollama:',
    primaryType: 'text',
    primaryPlaceholder: 'http://127.0.0.1:11434 (أو https://ollama.com)',
    modelKey: 'ollamaModel',
    modelLabel: 'الموديل (مثال: gemma4:31b):',
    secretKey: 'ollamaApiKey',
    secretLabel: 'مفتاح Ollama Cloud (اختياري للسحابة):',
    secretPlaceholder: 'اتركه فارغاً للتشغيل المحلي أو الصق مفتاح ollama.com'
  }
};

export const ARABIC_STYLE_OPTIONS: ReadonlyArray<{
  id: ArabicStyleMode;
  label: string;
}> = [
  { id: 'cinematic_fusha', label: 'فصحى سينمائية' },
  { id: 'clear_fusha', label: 'فصحى مبسّطة' }
];

export const FONT_OPTIONS: ReadonlyArray<{
  value: ArabicFontFamily;
  label: string;
}> = [
  { value: 'ibm_plex', label: 'IBM Plex — واضح' },
  { value: 'readex', label: 'Readex Pro — مريح' },
  { value: 'changa', label: 'Changa — ألعاب بارز' },
  { value: 'amiri', label: 'Amiri — كلاسيكي' }
];

export const COLOR_OPTIONS: ReadonlyArray<{
  value: SubtitleTextColor;
  label: string;
}> = [
  { value: 'pure_white', label: 'أبيض ناصع' },
  { value: 'cinema_gold', label: 'ذهبي سينمائي' },
  { value: 'warm_cream', label: 'كريمي مريح للعين' },
  { value: 'ice_cyan', label: 'سماوي هادئ' }
];

export const THEME_OPTIONS: ReadonlyArray<{
  value: OverlayTheme;
  label: string;
}> = [
  { value: 'cinema_box', label: 'صندوق سينمائي داكن' },
  { value: 'pure_outline', label: 'نص شفاف محدد (بدون خلفية)' },
  { value: 'rpg_frame', label: 'إطار RPG كلاسيكي' }
];

export const SOURCE_LANGUAGE_OPTIONS: ReadonlyArray<{
  value: SourceOcrLanguage;
  label: string;
}> = [
  { value: 'auto', label: 'تلقائي (English / Français)' },
  { value: 'en-US', label: 'الإنجليزية (English)' },
  { value: 'fr-FR', label: 'الفرنسية (Français)' }
];

export const GAME_GENRE_OPTIONS: ReadonlyArray<{
  value: GameGenrePreset;
  label: string;
  shortLabel: string;
}> = [
  { value: 'rpg_fantasy', label: 'فانتازيا وتقمّص أدوار (RPG)', shortLabel: 'فانتازيا (RPG)' },
  { value: 'visual_novel', label: 'رواية مرئية / أنمي / دراما', shortLabel: 'رواية مرئية' },
  { value: 'action_scifi', label: 'أكشن وخيال علمي', shortLabel: 'أكشن وخيال علمي' },
  { value: 'horror_mystery', label: 'رعب وغموض', shortLabel: 'رعب وغموض' },
  { value: 'general', label: 'عام (لأي لعبة)', shortLabel: 'عام' }
];

export const HOTKEY_FIELDS: ReadonlyArray<{
  key: keyof HotkeyConfig;
  label: string;
}> = [
  { key: 'selectRegion', label: 'تحديد منطقة الحوار:' },
  { key: 'translateOnce', label: 'ترجمة فورية:' },
  { key: 'toggleAutoWatch', label: 'المراقبة التلقائية:' },
  { key: 'toggleVoice', label: 'تشغيل/كتم الصوت:' }
];

/**
 * Routes any pasted API key in the unified Open GPT settings input directly
 * to the matching provider credential slot (`AIza...` -> Gemini, `gsk_...` -> Groq,
 * `sk-or-...` -> OpenRouter, `sk-...` -> OpenAI).
 */
export function buildOpenGptCredentialPatch(
  rawInput: string
): Pick<
  ProviderCredentials,
  'geminiApiKey' | 'groqApiKey' | 'openrouterApiKey' | 'openaiApiKey' | 'ollamaApiKey'
> {
  const val = rawInput.trim();
  const empty = {
    geminiApiKey: '',
    groqApiKey: '',
    openrouterApiKey: '',
    openaiApiKey: '',
    ollamaApiKey: ''
  };
  if (!val) return empty;
  if (/^AI/i.test(val)) return { ...empty, geminiApiKey: val };
  if (/^gsk/i.test(val)) return { ...empty, groqApiKey: val };
  if (/^sk-or/i.test(val)) return { ...empty, openrouterApiKey: val };
  if (OLLAMA_CLOUD_KEY_RX.test(val)) return { ...empty, ollamaApiKey: val };
  return { ...empty, openaiApiKey: val };
}
