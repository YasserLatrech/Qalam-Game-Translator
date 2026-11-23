import { z } from 'zod';
import type { AppSettings, LicenseState } from './types';

export const OLLAMA_CLOUD_KEY_RX = /^[0-9a-f]{32}\.[A-Za-z0-9_-]{16,}$/i;

export const AiProviderIdSchema = z.enum([
  'open_gpt',
  'gemini',
  'groq',
  'openrouter',
  'openai',
  'deepseek',
  'ollama',
  'quick_free'
]);

export const ArabicStyleModeSchema = z.enum([
  'cinematic_fusha',
  'clear_fusha',
  'moroccan_darija'
]);

export const GameGenrePresetSchema = z.enum([
  'rpg_fantasy',
  'action_scifi',
  'visual_novel',
  'horror_mystery',
  'general'
]);

export const ArabicFontFamilySchema = z.enum([
  'ibm_plex',
  'changa',
  'readex',
  'amiri'
]);

export const OverlayThemeSchema = z.enum([
  'cinema_box',
  'pure_outline',
  'rpg_frame'
]);

export const SubtitleTextColorSchema = z.enum([
  'pure_white',
  'cinema_gold',
  'ice_cyan',
  'warm_cream'
]);

export const SourceOcrLanguageSchema = z.enum(['auto', 'en-US', 'fr-FR']);

export const ArabicVoiceIdSchema = z.enum([
  'ar-JO-SanaNeural',
  'gemini-aoede',
  'gemini-kore',
  'gemini-leda',
  'groq-lulwa',
  'groq-noura',
  'ar-BH-LailaNeural',
  'ar-LB-LaylaNeural',
  'ar-SA-ZariyahNeural',
  'ar-EG-SalmaNeural',
  'ar-MA-MounaNeural',
  'ar-AE-FatimaNeural',
  'ar-DZ-AminaNeural',
  'ar-KW-NouraNeural',
  'ar-LY-ImanNeural',
  'ar-TN-ReemNeural',
  'openai-coral',
  'openai-nova'
]);

export const CaptureRegionSchema = z.object({
  displayId: z.number(),
  x: z.number(),
  y: z.number(),
  width: z.number().min(20),
  height: z.number().min(20),
  scaleFactor: z.number().positive()
});

export const OverlayBoundsSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().min(280),
  height: z.number().min(90)
});

export const GlossaryEntrySchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  genderHint: z.enum(['male', 'female', 'neutral']).optional()
});

export const GameProfileSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(60),
  gameGenre: GameGenrePresetSchema.default('general'),
  sourceLanguage: SourceOcrLanguageSchema.default('auto'),
  arabicStyle: ArabicStyleModeSchema.default('cinematic_fusha'),
  captureRegion: CaptureRegionSchema.nullable().default(null),
  overlayBounds: OverlayBoundsSchema.nullable().default(null),
  updatedAt: z.number().nonnegative().default(0)
});

export const LicensePlanTierSchema = z.enum(['free', 'pro']);
export const LicenseProviderIdSchema = z.enum(['lemonsqueezy', 'gumroad', 'custom_gateway']);

export const LicenseStateSchema = z.object({
  tier: LicensePlanTierSchema.default('free'),
  provider: LicenseProviderIdSchema.nullable().default(null),
  status: z.enum(['inactive', 'active', 'expired', 'invalid']).default('inactive'),
  licenseKeyMasked: z.string().default(''),
  instanceId: z.string().default(''),
  customerLabel: z.string().default(''),
  verifiedAt: z.number().nullable().default(null)
});

export const DEFAULT_LICENSE_STATE: LicenseState = {
  tier: 'free',
  provider: null,
  status: 'inactive',
  licenseKeyMasked: '',
  instanceId: '',
  customerLabel: '',
  verifiedAt: null
};

export const AiStructuredPayloadSchema = z.object({
  hasDialogue: z.boolean().default(true),
  kind: z.enum(['dialogue', 'choices', 'system', 'lore']).default('dialogue'),
  speaker: z.string().nullable().optional().default(null),
  speakerOriginal: z.string().nullable().optional().default(null),
  arabic: z.string().default(''),
  arabicSpoken: z.string().optional(),
  choices: z
    .array(
      z.object({
        index: z.number().int().positive().optional(),
        arabic: z.string(),
        original: z.string().optional()
      })
    )
    .optional()
    .default([]),
  original: z.string().optional().default(''),
  isFallback: z.boolean().optional()
});

export type AiStructuredPayload = z.infer<typeof AiStructuredPayloadSchema>;

export const DEFAULT_APP_SETTINGS: AppSettings = {
  activeProvider: 'open_gpt',
  autoFallbackToFree: true,
  arabicStyle: 'cinematic_fusha',
  gameGenre: 'rpg_fantasy',
  sourceLanguage: 'auto',
  watchIntervalMs: 340,
  captureRegion: null,
  overlayBounds: null,
  overlayVisible: true,
  overlayLocked: true,
  onboardingDismissed: false,
  activeProfileId: null,
  profiles: [],
  license: DEFAULT_LICENSE_STATE,
  credentials: {
    geminiApiKey: '',
    geminiModel: 'gemini-2.5-flash',
    groqApiKey: '',
    groqModel: 'meta-llama/llama-4-scout-17b-16e-instruct',
    openrouterApiKey: '',
    openrouterModel: 'google/gemini-2.5-flash',
    openaiApiKey: '',
    openaiModel: 'gpt-4.1-mini',
    deepseekApiKey: '',
    deepseekModel: 'deepseek-chat',
    ollamaApiKey: '',
    ollamaBaseUrl: 'http://127.0.0.1:11434',
    ollamaModel: 'gemma3:12b'
  },
  appearance: {
    theme: 'cinema_box',
    fontFamily: 'ibm_plex',
    fontSizePx: 34,
    textColor: 'pure_white',
    bgOpacity: 0.86,
    strokeWidthPx: 4,
    showOriginalText: false,
    showSpeakerOriginal: true,
    balanceLines: true,
    maxCharsPerLine: 52,
    excludeOverlayFromCapture: true,
    uiZoom: 1.0
  },
  voice: {
    enabled: true,
    voiceId: 'ar-JO-SanaNeural',
    volume: 0.9,
    rate: 0.98,
    readChoices: false
  },
  hotkeys: {
    translateOnce: 'Alt+Q',
    toggleAutoWatch: 'Alt+W',
    selectRegion: 'Alt+R',
    toggleOverlayLock: 'Alt+L',
    toggleOverlayVisible: 'Alt+H',
    toggleVoice: 'Alt+V'
  },
  glossary: []
};

export const AppSettingsSchema = z.object({
  activeProvider: AiProviderIdSchema.default(DEFAULT_APP_SETTINGS.activeProvider),
  autoFallbackToFree: z.boolean().default(DEFAULT_APP_SETTINGS.autoFallbackToFree),
  arabicStyle: ArabicStyleModeSchema.default(DEFAULT_APP_SETTINGS.arabicStyle),
  gameGenre: GameGenrePresetSchema.default(DEFAULT_APP_SETTINGS.gameGenre),
  sourceLanguage: SourceOcrLanguageSchema.default(DEFAULT_APP_SETTINGS.sourceLanguage),
  watchIntervalMs: z.number().min(180).max(5000).default(DEFAULT_APP_SETTINGS.watchIntervalMs),
  captureRegion: CaptureRegionSchema.nullable().default(null),
  overlayBounds: OverlayBoundsSchema.nullable().default(null),
  overlayVisible: z.boolean().default(true),
  overlayLocked: z.boolean().default(true),
  onboardingDismissed: z.boolean().default(false),
  activeProfileId: z.string().nullable().default(null),
  profiles: z.array(GameProfileSchema).default([]),
  license: LicenseStateSchema.default(DEFAULT_LICENSE_STATE),
  credentials: z
    .object({
      geminiApiKey: z.string().default(''),
      geminiModel: z.string().default('gemini-2.5-flash'),
      groqApiKey: z.string().default(''),
      groqModel: z.string().default('meta-llama/llama-4-scout-17b-16e-instruct'),
      openrouterApiKey: z.string().default(''),
      openrouterModel: z.string().default('google/gemini-2.5-flash'),
      openaiApiKey: z.string().default(''),
      openaiModel: z.string().default('gpt-4.1-mini'),
      deepseekApiKey: z.string().default(''),
      deepseekModel: z.string().default('deepseek-chat'),
      ollamaApiKey: z.string().default(''),
      ollamaBaseUrl: z.string().default('http://127.0.0.1:11434'),
      ollamaModel: z.string().default('gemma3:12b')
    })
    .default(DEFAULT_APP_SETTINGS.credentials),
  appearance: z
    .object({
      theme: OverlayThemeSchema.default('cinema_box'),
      fontFamily: ArabicFontFamilySchema.default('ibm_plex'),
      fontSizePx: z.number().min(16).max(64).default(34),
      textColor: SubtitleTextColorSchema.default('pure_white'),
      bgOpacity: z.number().min(0).max(1).default(0.86),
      strokeWidthPx: z.number().min(0).max(10).default(4),
      showOriginalText: z.boolean().default(false),
      showSpeakerOriginal: z.boolean().default(true),
      balanceLines: z.boolean().default(true),
      maxCharsPerLine: z.number().min(28).max(110).default(52),
      excludeOverlayFromCapture: z.boolean().default(true),
      uiZoom: z.number().min(0.85).max(1.65).default(1.0)
    })
    .default(DEFAULT_APP_SETTINGS.appearance),
  voice: z
    .object({
      enabled: z.boolean().default(true),
      voiceId: ArabicVoiceIdSchema.default('ar-JO-SanaNeural'),
      volume: z.number().min(0).max(1).default(0.9),
      rate: z.number().min(0.7).max(1.5).default(0.98),
      readChoices: z.boolean().default(false)
    })
    .default(DEFAULT_APP_SETTINGS.voice),
  hotkeys: z
    .object({
      translateOnce: z.string().default('Alt+Q'),
      toggleAutoWatch: z.string().default('Alt+W'),
      selectRegion: z.string().default('Alt+R'),
      toggleOverlayLock: z.string().default('Alt+L'),
      toggleOverlayVisible: z.string().default('Alt+H'),
      toggleVoice: z.string().default('Alt+V')
    })
    .default(DEFAULT_APP_SETTINGS.hotkeys),
  glossary: z.array(GlossaryEntrySchema).default([])
});
