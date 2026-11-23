export type AiProviderId =
  | 'open_gpt'
  | 'gemini'
  | 'groq'
  | 'openrouter'
  | 'openai'
  | 'deepseek'
  | 'ollama'
  | 'quick_free';

export type ArabicStyleMode =
  | 'cinematic_fusha'
  | 'clear_fusha'
  | 'moroccan_darija';

export type GameGenrePreset =
  | 'rpg_fantasy'
  | 'action_scifi'
  | 'visual_novel'
  | 'horror_mystery'
  | 'general';

export type ArabicFontFamily =
  | 'ibm_plex'
  | 'changa'
  | 'readex'
  | 'amiri';

export type OverlayTheme =
  | 'cinema_box'
  | 'pure_outline'
  | 'rpg_frame';

export type SubtitleTextColor =
  | 'pure_white'
  | 'cinema_gold'
  | 'ice_cyan'
  | 'warm_cream';

export type SourceOcrLanguage = 'auto' | 'en-US' | 'fr-FR';

export type ArabicVoiceId =
  | 'ar-JO-SanaNeural'
  | 'gemini-aoede'
  | 'gemini-kore'
  | 'gemini-leda'
  | 'groq-lulwa'
  | 'groq-noura'
  | 'ar-BH-LailaNeural'
  | 'ar-LB-LaylaNeural'
  | 'ar-SA-ZariyahNeural'
  | 'ar-EG-SalmaNeural'
  | 'ar-MA-MounaNeural'
  | 'ar-AE-FatimaNeural'
  | 'ar-DZ-AminaNeural'
  | 'ar-KW-NouraNeural'
  | 'ar-LY-ImanNeural'
  | 'ar-TN-ReemNeural'
  | 'openai-coral'
  | 'openai-nova';

export interface CaptureRegion {
  displayId: number;
  x: number;
  y: number;
  width: number;
  height: number;
  scaleFactor: number;
}

export interface OcrLineBox {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StructuredOcrResult {
  text: string;
  bitmapWidth: number;
  bitmapHeight: number;
  lines: OcrLineBox[];
}

export interface OverlayBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GlossaryEntry {
  id: string;
  source: string;
  target: string;
  genderHint?: 'male' | 'female' | 'neutral';
}

export interface GameProfile {
  id: string;
  name: string;
  gameGenre: GameGenrePreset;
  sourceLanguage: SourceOcrLanguage;
  arabicStyle: ArabicStyleMode;
  captureRegion: CaptureRegion | null;
  overlayBounds: OverlayBounds | null;
  updatedAt: number;
}

export type LicensePlanTier = 'free' | 'pro';
export type LicenseProviderId = 'lemonsqueezy' | 'gumroad' | 'custom_gateway';

export interface LicenseState {
  tier: LicensePlanTier;
  provider: LicenseProviderId | null;
  status: 'inactive' | 'active' | 'expired' | 'invalid';
  licenseKeyMasked: string;
  instanceId: string;
  customerLabel: string;
  verifiedAt: number | null;
}

export interface MonetizationPublicStatus {
  supportUrl: string;
  proCheckoutUrl: string;
  cloudPassUrl: string;
  repoUrl: string;
  licenseProvider: LicenseProviderId;
  isCheckoutConfigured: boolean;
  isSupportConfigured: boolean;
  isCloudPassConfigured: boolean;
  isLicenseStoreConfigured: boolean;
  freeProfileLimit: number;
}

export interface TranslatedChoice {
  index: number;
  arabic: string;
  original?: string;
}

export interface DialogueTranslation {
  id: string;
  timestamp: number;
  hasDialogue: boolean;
  kind: 'dialogue' | 'choices' | 'system' | 'lore';
  speaker: string | null;
  speakerOriginal: string | null;
  arabicRaw: string;
  arabicSpoken?: string;
  arabicFormatted: string;
  arabicLines: string[];
  choices: TranslatedChoice[];
  originalText: string;
  providerUsed: AiProviderId;
  latencyMs: number;
  fromCache: boolean;
  previewDataUrl?: string;
}

export type OverlayTranslationState =
  | { status: 'idle'; current: DialogueTranslation | null }
  | { status: 'stabilizing'; current: DialogueTranslation | null }
  | { status: 'translating'; current: DialogueTranslation | null }
  | { status: 'ready'; current: DialogueTranslation }
  | {
      status: 'error';
      current: DialogueTranslation | null;
      code: string;
      messageAr: string;
      messageDetail: string;
    };

export interface ProviderCredentials {
  geminiApiKey: string;
  geminiModel: string;
  groqApiKey: string;
  groqModel: string;
  openrouterApiKey: string;
  openrouterModel: string;
  openaiApiKey: string;
  openaiModel: string;
  deepseekApiKey: string;
  deepseekModel: string;
  ollamaApiKey: string;
  ollamaBaseUrl: string;
  ollamaModel: string;
}

export interface OverlayAppearance {
  theme: OverlayTheme;
  fontFamily: ArabicFontFamily;
  fontSizePx: number;
  textColor: SubtitleTextColor;
  bgOpacity: number;
  strokeWidthPx: number;
  showOriginalText: boolean;
  showSpeakerOriginal: boolean;
  balanceLines: boolean;
  maxCharsPerLine: number;
  excludeOverlayFromCapture: boolean;
  uiZoom: number;
}

export interface VoiceSettings {
  enabled: boolean;
  voiceId: ArabicVoiceId;
  volume: number;
  rate: number;
  readChoices: boolean;
}

export interface HotkeyConfig {
  translateOnce: string;
  toggleAutoWatch: string;
  selectRegion: string;
  toggleOverlayLock: string;
  toggleOverlayVisible: string;
  toggleVoice: string;
}

export interface AppSettings {
  activeProvider: AiProviderId;
  autoFallbackToFree: boolean;
  arabicStyle: ArabicStyleMode;
  gameGenre: GameGenrePreset;
  sourceLanguage: SourceOcrLanguage;
  watchIntervalMs: number;
  captureRegion: CaptureRegion | null;
  overlayBounds: OverlayBounds | null;
  overlayVisible: boolean;
  overlayLocked: boolean;
  onboardingDismissed?: boolean;
  activeProfileId?: string | null;
  profiles?: GameProfile[];
  license?: LicenseState;
  credentials: ProviderCredentials;
  appearance: OverlayAppearance;
  voice: VoiceSettings;
  hotkeys: HotkeyConfig;
  glossary: GlossaryEntry[];
}

export interface OpenGptStatusInfo {
  activeTierLabel: string;
  hasOpenAiKey: boolean;
  hasOpenRouterKey: boolean;
  visionActive?: boolean;
  aiActive?: boolean;
  warningAr?: string;
}

export interface RuntimeSnapshot {
  settings: AppSettings;
  isAutoWatching: boolean;
  overlayState: OverlayTranslationState;
  history: DialogueTranslation[];
  lastCaptureDataUrl: string | null;
  openGptStatus?: OpenGptStatusInfo;
  monetization?: MonetizationPublicStatus;
  hotkeyConflicts?: Array<keyof HotkeyConfig>;
}

export interface VoiceAudioPayload {
  id: string;
  audioBase64: string;
  mimeType?: 'audio/webm' | 'audio/mpeg' | 'audio/wav';
  volume: number;
  append?: boolean;
}

export interface SelectorDisplayPayload {
  displayId: number;
  boundsX: number;
  boundsY: number;
  boundsWidth: number;
  boundsHeight: number;
  scaleFactor: number;
}

export type ApiResponse<T> =
  | { success: true; data: T }
  | { success: false; error: { code: string; message: string } };

export interface SampleSceneInput {
  id: string;
  title: string;
  genre: GameGenrePreset;
  speakerOriginal: string | null;
  originalText: string;
  choicesOriginal?: string[];
}

export interface QalamIpcBridge {
  getSnapshot: () => Promise<RuntimeSnapshot>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<ApiResponse<AppSettings>>;
  translateNow: () => Promise<ApiResponse<DialogueTranslation | null>>;
  toggleAutoWatch: () => Promise<ApiResponse<boolean>>;
  openRegionSelector: () => Promise<ApiResponse<boolean>>;
  getSelectorBackdrop: () => Promise<string | null>;
  submitRegionSelection: (region: CaptureRegion | null) => Promise<ApiResponse<CaptureRegion | null>>;
  toggleOverlayLock: () => Promise<ApiResponse<boolean>>;
  toggleOverlayVisibility: () => Promise<ApiResponse<boolean>>;
  clearContextMemory: () => Promise<ApiResponse<boolean>>;
  runSampleScene: (sample: SampleSceneInput) => Promise<ApiResponse<DialogueTranslation>>;
  testProviderConnection: () => Promise<ApiResponse<{ latencyMs: number; sampleArabic: string }>>;
  previewVoice: (sampleText?: string) => Promise<ApiResponse<boolean>>;
  stopVoice: () => Promise<ApiResponse<boolean>>;
  saveGameProfile: (name: string) => Promise<ApiResponse<GameProfile>>;
  loadGameProfile: (profileId: string) => Promise<ApiResponse<AppSettings>>;
  deleteGameProfile: (profileId: string) => Promise<ApiResponse<AppSettings>>;
  exportHistory: (format: 'txt' | 'srt') => Promise<ApiResponse<{ filePath: string; count: number }>>;
  exportGlossary: () => Promise<ApiResponse<{ filePath: string; count: number }>>;
  importGlossary: () => Promise<ApiResponse<{ added: number; total: number }>>;
  activateLicense: (licenseKey: string) => Promise<ApiResponse<LicenseState>>;
  deactivateLicense: () => Promise<ApiResponse<LicenseState>>;
  openExternalUrl: (url: string) => Promise<ApiResponse<boolean>>;
  minimizeDeckForPlay: () => Promise<ApiResponse<boolean>>;
  onSnapshotChanged: (callback: (snapshot: RuntimeSnapshot) => void) => () => void;
  onVoiceAudio: (callback: (payload: VoiceAudioPayload) => void) => () => void;
  onVoiceStop: (callback: () => void) => () => void;
  onSelectorInit: (callback: (meta: SelectorDisplayPayload) => void) => () => void;
}
