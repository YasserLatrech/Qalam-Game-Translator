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

export interface VoiceOptionItem {
  id: ArabicVoiceId;
  label: string;
  tier: 'free_instant' | 'requires_key';
}

export const VOICE_OPTIONS_GROUPED: ReadonlyArray<VoiceOptionItem> = [
  {
    id: 'ar-JO-SanaNeural',
    label: 'سَناء — فصحى أنثوية دافئة وواضحة (مُوصى به)',
    tier: 'free_instant'
  },
  {
    id: 'ar-EG-SalmaNeural',
    label: 'سلمى — نبرة فصحى إذاعية ناعمة وواضحة',
    tier: 'free_instant'
  },
  {
    id: 'ar-AE-FatimaNeural',
    label: 'فاطمة — نبرة عربية صافية وهادئة',
    tier: 'free_instant'
  },
  {
    id: 'ar-LB-LaylaNeural',
    label: 'ليلى — أداء قصصي روائي دافئ',
    tier: 'free_instant'
  },
  {
    id: 'ar-SA-ZariyahNeural',
    label: 'زارية — صوت عربي فصيح ومتزن',
    tier: 'free_instant'
  },
  {
    id: 'ar-BH-LailaNeural',
    label: 'ليلى المخملية — نبرة هادئة ناعمة',
    tier: 'free_instant'
  },
  {
    id: 'ar-MA-MounaNeural',
    label: 'مُنى — صوت نسائي مغربي واضح',
    tier: 'free_instant'
  },
  {
    id: 'ar-DZ-AminaNeural',
    label: 'أمينة — صوت نسائي مغاربي سلس',
    tier: 'free_instant'
  },
  {
    id: 'ar-KW-NouraNeural',
    label: 'نورة — نبرة عربية انسيابية مريحة',
    tier: 'free_instant'
  },
  {
    id: 'ar-LY-ImanNeural',
    label: 'إيمان — صوت أنثوي لطيف ومريح',
    tier: 'free_instant'
  },
  {
    id: 'ar-TN-ReemNeural',
    label: 'ريم — نبرة مغاربية ناعمة',
    tier: 'free_instant'
  },
  {
    id: 'gemini-aoede',
    label: 'Aoede (Gemini) — أداء سينمائي معبّر',
    tier: 'requires_key'
  },
  {
    id: 'gemini-kore',
    label: 'Kore (Gemini) — نبرة رصينة وواثقة',
    tier: 'requires_key'
  },
  {
    id: 'gemini-leda',
    label: 'Leda (Gemini) — صوت شاب وحيوي',
    tier: 'requires_key'
  },
  {
    id: 'groq-lulwa',
    label: 'لولوة (Groq) — نبرة عربية واقعية جداً',
    tier: 'requires_key'
  },
  {
    id: 'groq-noura',
    label: 'نورة (Groq) — أداء نسائي دافئ وسلس',
    tier: 'requires_key'
  },
  {
    id: 'openai-coral',
    label: 'Coral (OpenAI) — أداء صوتي سينمائي',
    tier: 'requires_key'
  },
  {
    id: 'openai-nova',
    label: 'Nova (OpenAI) — صوت حيوي ناعم',
    tier: 'requires_key'
  }
];

export const INSTANT_FREE_VOICES = VOICE_OPTIONS_GROUPED.filter(
  (v) => v.tier === 'free_instant'
);

export const STUDIO_KEY_VOICES = VOICE_OPTIONS_GROUPED.filter(
  (v) => v.tier === 'requires_key'
);

export const ARABIC_VOICES: ReadonlyArray<{
  id: ArabicVoiceId;
  label: string;
}> = VOICE_OPTIONS_GROUPED;

export const PROVIDER_CARDS: ReadonlyArray<{
  id: AiProviderId;
  title: string;
  badge: string;
  desc: string;
}> = [
  {
    id: 'open_gpt',
    title: 'المحرّك البصري الذكي (تلقائي)',
    badge: 'قراءة ذكية مباشرة',
    desc: 'يقرأ شاشة اللعبة ويفهمها ويترجمها مباشرةً بالذكاء الاصطناعي في خطوة واحدة بأعلى دقة ممكنة.'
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

export const GAME_PERF_PRESETS: ReadonlyArray<{
  intervalMs: number;
  label: string;
  hint: string;
}> = [
  { intervalMs: 340, label: 'متوازن للألعاب', hint: 'سريع وخفيف جداً على كرت الشاشة' },
  { intervalMs: 580, label: 'أقصى توفير للموارد', hint: 'مثالي للألعاب الثقيلة والأجهزة الضعيفة' },
  { intervalMs: 220, label: 'استجابة فائقة', hint: 'للروايات المرئية والحوارات السريعة' }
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
  { key: 'toggleOverlayLock', label: 'تحريك / تثبيت الشريط:' },
  { key: 'toggleOverlayVisible', label: 'إظهار / إخفاء الشريط:' },
  { key: 'toggleVoice', label: 'تشغيل / كتم الصوت:' }
];

export const FREE_FEATURE_LIST: ReadonlyArray<string> = [
  'تحديد صندوق الحوار وترجمة الألعاب فورياً ومجاناً',
  'شريط ترجمة عائم يخترق الماوس ولا يخرجك من اللعبة',
  'صوت عربي طبيعي مباشر (سَناء و 10 أصوات فورية)',
  'استخدام مفاتيحك المجانية (Gemini / Groq) أو المحلي مجاناً',
  'حفظ ملفّي لعبة + قاموس أسماء مخصّص'
];

export const PRO_FEATURE_LIST: ReadonlyArray<string> = [
  'ملفات ألعاب غير محدودة (حفظ مكان الحوار والخط لكل لعبة)',
  'تصدير سجل الحوارات والقصص بصيغتي TXT و SRT',
  'استيراد وتصدير حِزم قاموس الشخصيات لمشاركتها مع أصدقائك',
  'دعم استمرار تطوير الأداة وأولوية الميزات القادمة'
];

export const FREE_KEY_GUIDES: ReadonlyArray<{
  id: 'gemini' | 'groq';
  title: string;
  subtitle: string;
  url: string;
}> = [
  {
    id: 'gemini',
    title: 'احصل على مفتاح Google Gemini المجاني',
    subtitle: 'سجّل بحساب Gmail، اضغط Create API key، ثم انسخه والصقه هنا.',
    url: 'https://aistudio.google.com/apikey'
  },
  {
    id: 'groq',
    title: 'أو مفتاح Groq السريع المجاني',
    subtitle: 'استجابة فائقة السرعة للألعاب السريعة عبر حساب مجاني.',
    url: 'https://console.groq.com/keys'
  }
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
