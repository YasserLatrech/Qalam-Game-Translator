import { z } from 'zod';
import type { AppSettings } from './types';

export const AiProviderIdSchema = z.enum([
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

export const AiStructuredPayloadSchema = z.object({
  hasDialogue: z.boolean().default(true),
  kind: z.enum(['dialogue', 'choices', 'system', 'lore']).default('dialogue'),
  speaker: z.string().nullable().optional().default(null),
  speakerOriginal: z.string().nullable().optional().default(null),
  arabic: z.string().default(''),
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
  original: z.string().optional().default('')
});

export type AiStructuredPayload = z.infer<typeof AiStructuredPayloadSchema>;

export const DEFAULT_APP_SETTINGS: AppSettings = {
  activeProvider: 'gemini',
  autoFallbackToFree: true,
  arabicStyle: 'cinematic_fusha',
  gameGenre: 'rpg_fantasy',
  sourceLanguage: 'auto',
  watchIntervalMs: 450,
  captureRegion: null,
  overlayBounds: null,
  overlayVisible: true,
  overlayLocked: true,
  credentials: {
    geminiApiKey: '',
    geminiModel: 'gemini-2.5-flash',
    groqApiKey: '',
    groqModel: 'meta-llama/llama-4-scout-17b-16e-instruct',
    openrouterApiKey: '',
    openrouterModel: 'google/gemini-2.5-flash',
    openaiApiKey: '',
    openaiModel: 'gpt-4o-mini',
    deepseekApiKey: '',
    deepseekModel: 'deepseek-chat',
    ollamaBaseUrl: 'http://127.0.0.1:11434',
    ollamaModel: 'gemma3:12b'
  },
  appearance: {
    theme: 'cinema_box',
    fontFamily: 'ibm_plex',
    fontSizePx: 27,
    textColor: 'pure_white',
    bgOpacity: 0.86,
    strokeWidthPx: 4,
    showOriginalText: false,
    showSpeakerOriginal: true,
    balanceLines: true,
    maxCharsPerLine: 54,
    excludeOverlayFromCapture: true
  },
  hotkeys: {
    translateOnce: 'Alt+Q',
    toggleAutoWatch: 'Alt+W',
    selectRegion: 'Alt+R',
    toggleOverlayLock: 'Alt+L',
    toggleOverlayVisible: 'Alt+H'
  },
  glossary: []
};

export const AppSettingsSchema = z.object({
  activeProvider: AiProviderIdSchema.default(DEFAULT_APP_SETTINGS.activeProvider),
  autoFallbackToFree: z.boolean().default(DEFAULT_APP_SETTINGS.autoFallbackToFree),
  arabicStyle: ArabicStyleModeSchema.default(DEFAULT_APP_SETTINGS.arabicStyle),
  gameGenre: GameGenrePresetSchema.default(DEFAULT_APP_SETTINGS.gameGenre),
  sourceLanguage: SourceOcrLanguageSchema.default(DEFAULT_APP_SETTINGS.sourceLanguage),
  watchIntervalMs: z.number().min(250).max(5000).default(DEFAULT_APP_SETTINGS.watchIntervalMs),
  captureRegion: CaptureRegionSchema.nullable().default(null),
  overlayBounds: OverlayBoundsSchema.nullable().default(null),
  overlayVisible: z.boolean().default(true),
  overlayLocked: z.boolean().default(true),
  credentials: z
    .object({
      geminiApiKey: z.string().default(''),
      geminiModel: z.string().default('gemini-2.5-flash'),
      groqApiKey: z.string().default(''),
      groqModel: z.string().default('meta-llama/llama-4-scout-17b-16e-instruct'),
      openrouterApiKey: z.string().default(''),
      openrouterModel: z.string().default('google/gemini-2.5-flash'),
      openaiApiKey: z.string().default(''),
      openaiModel: z.string().default('gpt-4o-mini'),
      deepseekApiKey: z.string().default(''),
      deepseekModel: z.string().default('deepseek-chat'),
      ollamaBaseUrl: z.string().default('http://127.0.0.1:11434'),
      ollamaModel: z.string().default('gemma3:12b')
    })
    .default(DEFAULT_APP_SETTINGS.credentials),
  appearance: z
    .object({
      theme: OverlayThemeSchema.default('cinema_box'),
      fontFamily: ArabicFontFamilySchema.default('ibm_plex'),
      fontSizePx: z.number().min(16).max(56).default(27),
      textColor: SubtitleTextColorSchema.default('pure_white'),
      bgOpacity: z.number().min(0).max(1).default(0.86),
      strokeWidthPx: z.number().min(0).max(10).default(4),
      showOriginalText: z.boolean().default(false),
      showSpeakerOriginal: z.boolean().default(true),
      balanceLines: z.boolean().default(true),
      maxCharsPerLine: z.number().min(28).max(110).default(54),
      excludeOverlayFromCapture: z.boolean().default(true)
    })
    .default(DEFAULT_APP_SETTINGS.appearance),
  hotkeys: z
    .object({
      translateOnce: z.string().default('Alt+Q'),
      toggleAutoWatch: z.string().default('Alt+W'),
      selectRegion: z.string().default('Alt+R'),
      toggleOverlayLock: z.string().default('Alt+L'),
      toggleOverlayVisible: z.string().default('Alt+H')
    })
    .default(DEFAULT_APP_SETTINGS.hotkeys),
  glossary: z.array(GlossaryEntrySchema).default([])
});
