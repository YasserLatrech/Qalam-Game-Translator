import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  HeartHandshake,
  History,
  KeyRound,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
  Zap
} from 'lucide-react';
import type {
  AppSettings,
  DialogueTranslation,
  GameGenrePreset,
  HotkeyConfig,
  MonetizationPublicStatus,
  OpenGptStatusInfo,
  ProviderCredentials,
  SourceOcrLanguage
} from '../../../../shared/types';
import {
  buildOpenGptCredentialPatch,
  FREE_FEATURE_LIST,
  FREE_KEY_GUIDES,
  GAME_GENRE_OPTIONS,
  HOTKEY_FIELDS,
  PRO_FEATURE_LIST,
  PROVIDER_CARDS,
  PROVIDER_CREDENTIAL_FORMS,
  SOURCE_LANGUAGE_OPTIONS
} from '../../../constants/deckPresets';
import {
  detectCredentialPrefixLabel,
  formatKeyboardEventToAccelerator,
  hasUserAiKeyConfigured,
  resolveFriendlyEngineDisplay
} from '../../../utils/friendlyLabels';
import { ToggleSwitch } from '../../../components/ui/ToggleSwitch';
import type { StatusBannerState } from '../../../hooks/useQalamActions';
import type { AdvancedModalTab } from './GameSetupCard';

interface AdvancedSettingsModalProps {
  isOpen: boolean;
  activeTab: AdvancedModalTab;
  settings: AppSettings;
  openGptStatus?: OpenGptStatusInfo;
  monetization?: MonetizationPublicStatus;
  hotkeyConflicts?: Array<keyof HotkeyConfig>;
  history: DialogueTranslation[];
  lastCaptureDataUrl: string | null;
  isTestingConn: boolean;
  isActivatingLicense: boolean;
  statusBanner?: StatusBannerState | null;
  onDismissStatusBanner?: () => void;
  onClose: () => void;
  onChangeTab: (tab: AdvancedModalTab) => void;
  onPatchSettings: (patch: Partial<AppSettings>) => void;
  onTestConnection: () => void;
  onClearHistory: () => void;
  onExportHistory: (format: 'txt' | 'srt') => void;
  onExportGlossary: () => void;
  onImportGlossary: () => void;
  onActivateLicense: (licenseKey: string) => Promise<boolean>;
  onDeactivateLicense: () => void;
  onOpenExternal: (url: string) => void;
  onResetHotkeys: () => void;
}

const UNIFIED_CREDENTIAL_SLOTS: ReadonlyArray<keyof ProviderCredentials> = [
  'geminiApiKey',
  'groqApiKey',
  'ollamaApiKey',
  'openrouterApiKey',
  'openaiApiKey'
];

/**
 * Simplified 4-tab Settings & Support dialog featuring progressive disclosure:
 * gamer-friendly quality & free key guide upfront, expert providers neatly tucked away,
 * IME-safe press-to-record hotkeys, transcript/glossary export, and honest monetization/support.
 */
export const AdvancedSettingsModal: React.FC<AdvancedSettingsModalProps> = ({
  isOpen,
  activeTab,
  settings,
  openGptStatus,
  monetization,
  hotkeyConflicts = [],
  history,
  lastCaptureDataUrl,
  isTestingConn,
  isActivatingLicense,
  statusBanner = null,
  onDismissStatusBanner,
  onClose,
  onChangeTab,
  onPatchSettings,
  onTestConnection,
  onClearHistory,
  onExportHistory,
  onExportGlossary,
  onImportGlossary,
  onActivateLicense,
  onDeactivateLicense,
  onOpenExternal,
  onResetHotkeys
}) => {
  const [newSourceTerm, setNewSourceTerm] = useState('');
  const [newTargetTerm, setNewTargetTerm] = useState('');
  const [newGenderHint, setNewGenderHint] = useState<'male' | 'female' | 'neutral'>('neutral');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showDeveloperOptions, setShowDeveloperOptions] = useState(false);
  const [showUnifiedKey, setShowUnifiedKey] = useState(false);
  const [smartCardPrompt, setSmartCardPrompt] = useState(false);
  const [recordingHotkeyKey, setRecordingHotkeyKey] = useState<keyof HotkeyConfig | null>(null);
  const [hotkeyError, setHotkeyError] = useState<string | null>(null);
  const [licenseInput, setLicenseInput] = useState('');
  const keyInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen || activeTab !== 'history') {
      setRecordingHotkeyKey(null);
      setHotkeyError(null);
    }
    if (!isOpen || activeTab !== 'quality') {
      setSmartCardPrompt(false);
      setShowUnifiedKey(false);
    }
  }, [isOpen, activeTab]);

  useEffect(() => {
    if (!isOpen) return;

    const onKeyDown = (ev: KeyboardEvent) => {
      if (recordingHotkeyKey) {
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.key === 'Escape') {
          setRecordingHotkeyKey(null);
          setHotkeyError(null);
          return;
        }
        if (['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'].includes(ev.key)) {
          return;
        }
        const accel = formatKeyboardEventToAccelerator({
          key: ev.key,
          code: ev.code,
          ctrlKey: ev.ctrlKey,
          altKey: ev.altKey,
          shiftKey: ev.shiftKey,
          metaKey: ev.metaKey
        });
        if (!accel) {
          setHotkeyError(
            'استخدم Alt أو Ctrl أو Shift مع زر، أو F1–F12 (وتجنّب Alt+F4 و Alt+D).'
          );
          return;
        }
        const duplicateField = (Object.keys(settings.hotkeys) as Array<keyof HotkeyConfig>).find(
          (k) => k !== recordingHotkeyKey && settings.hotkeys[k].toLowerCase() === accel.toLowerCase()
        );
        if (duplicateField) {
          setHotkeyError(`الاختصار ${accel} مُستخدم بالفعل لوظيفة أخرى — جرّب زراً مختلفاً.`);
          return;
        }
        setHotkeyError(null);
        onPatchSettings({
          hotkeys: {
            ...settings.hotkeys,
            [recordingHotkeyKey]: accel
          }
        });
        setRecordingHotkeyKey(null);
        return;
      }

      if (ev.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, recordingHotkeyKey, settings.hotkeys, onPatchSettings, onClose]);

  useEffect(() => {
    if (!isOpen || !recordingHotkeyKey) return;
    const onWindowBlur = () => {
      setRecordingHotkeyKey(null);
      setHotkeyError(null);
    };
    window.addEventListener('blur', onWindowBlur);
    return () => window.removeEventListener('blur', onWindowBlur);
  }, [isOpen, recordingHotkeyKey]);

  if (!isOpen) return null;

  const isPro = settings.license?.tier === 'pro' && settings.license.status === 'active';
  const hasUserKey = hasUserAiKeyConfigured(settings);
  const isSmartActive =
    settings.activeProvider !== 'quick_free' &&
    (hasUserKey || Boolean(openGptStatus?.visionActive) || settings.activeProvider === 'ollama');

  const friendlyDisplay = resolveFriendlyEngineDisplay({
    settings,
    isAutoWatching: false,
    overlayState: { status: 'idle', current: null },
    history,
    lastCaptureDataUrl,
    openGptStatus,
    monetization
  });

  const updateCredentials = (patch: Partial<AppSettings['credentials']>) => {
    onPatchSettings({
      credentials: {
        ...settings.credentials,
        ...patch
      }
    });
  };

  const handleAddGlossary = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSource = newSourceTerm.trim();
    const cleanTarget = newTargetTerm.trim();
    if (!cleanSource || !cleanTarget) return;

    const existingIdx = settings.glossary.findIndex(
      (g) => g.source.trim().toLowerCase() === cleanSource.toLowerCase()
    );
    const nextGlossary = [...settings.glossary];
    const entry = {
      id: existingIdx >= 0 ? nextGlossary[existingIdx].id : `${Date.now()}`,
      source: cleanSource,
      target: cleanTarget,
      genderHint: newGenderHint
    };
    if (existingIdx >= 0) {
      nextGlossary[existingIdx] = entry;
    } else {
      nextGlossary.unshift(entry);
    }
    onPatchSettings({ glossary: nextGlossary });
    setNewSourceTerm('');
    setNewTargetTerm('');
  };

  const handleCopy = (id: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleActivateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!licenseInput.trim()) return;
    const ok = await onActivateLicense(licenseInput.trim());
    if (ok) {
      setLicenseInput('');
    }
  };

  const credentialForm = PROVIDER_CREDENTIAL_FORMS[settings.activeProvider];
  const activeUnifiedSlot =
    UNIFIED_CREDENTIAL_SLOTS.find((slot) => settings.credentials[slot].trim().length > 0) ?? null;
  const unifiedKeyValue = activeUnifiedSlot ? settings.credentials[activeUnifiedSlot] : '';
  const otherUnifiedKeysCount = UNIFIED_CREDENTIAL_SLOTS.filter(
    (slot) => slot !== activeUnifiedSlot && settings.credentials[slot].trim().length > 0
  ).length;
  const detectedKeyLabel = detectCredentialPrefixLabel(unifiedKeyValue);

  const handleUnifiedKeyChange = (nextVal: string) => {
    const trimmed = nextVal.trim();
    if (!trimmed) {
      if (otherUnifiedKeysCount > 0 && activeUnifiedSlot) {
        updateCredentials({ [activeUnifiedSlot]: '' });
      } else {
        updateCredentials(buildOpenGptCredentialPatch(''));
      }
      return;
    }

    const patchCreds = buildOpenGptCredentialPatch(nextVal);
    const mergedCreds =
      otherUnifiedKeysCount > 0 && activeUnifiedSlot
        ? (() => {
            const targetEntry = (Object.entries(patchCreds) as Array<[keyof ProviderCredentials, string]>).find(
              ([, v]) => v.length > 0
            );
            return targetEntry
              ? {
                  ...(targetEntry[0] !== activeUnifiedSlot ? { [activeUnifiedSlot]: '' } : {}),
                  [targetEntry[0]]: targetEntry[1]
                }
              : patchCreds;
          })()
        : patchCreds;

    if (settings.activeProvider === 'quick_free') {
      onPatchSettings({
        activeProvider: 'open_gpt',
        credentials: {
          ...settings.credentials,
          ...mergedCreds
        }
      });
    } else {
      updateCredentials(mergedCreds);
    }
    setSmartCardPrompt(false);
  };

  const hasAnyLiveStoreFeature = Boolean(
    monetization?.isSupportConfigured ||
      monetization?.isCheckoutConfigured ||
      monetization?.isCloudPassConfigured ||
      monetization?.isLicenseStoreConfigured
  );
  const publicRepoUrl = monetization?.repoUrl?.trim() ?? '';
  const hasAnySupportActionButton = Boolean(
    monetization?.isSupportConfigured ||
      (monetization?.isCheckoutConfigured && !isPro) ||
      monetization?.isCloudPassConfigured ||
      publicRepoUrl
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">إعدادات قَلَم</h3>
          <button
            type="button"
            className="ag-btn ag-btn-ghost"
            onClick={onClose}
            aria-label="إغلاق الإعدادات"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-tabs-wrap">
          <div className="ag-segmented">
            <button
              type="button"
              className={`ag-segment-btn ${activeTab === 'quality' ? 'active' : ''}`}
              onClick={() => onChangeTab('quality')}
            >
              <span className="modal-tab-inner">
                <Sparkles size={15} />
                <span>جودة الترجمة</span>
              </span>
            </button>

            <button
              type="button"
              className={`ag-segment-btn ${activeTab === 'glossary' ? 'active' : ''}`}
              onClick={() => onChangeTab('glossary')}
            >
              <span className="modal-tab-inner">
                <BookOpen size={15} />
                <span>أسماء الشخصيات</span>
              </span>
            </button>

            <button
              type="button"
              className={`ag-segment-btn ${activeTab === 'history' ? 'active' : ''}`}
              onClick={() => onChangeTab('history')}
            >
              <span className="modal-tab-inner">
                <History size={15} />
                <span>السجل والاختصارات</span>
              </span>
            </button>

            <button
              type="button"
              className={`ag-segment-btn ${activeTab === 'support' ? 'active' : ''}`}
              onClick={() => onChangeTab('support')}
            >
              <span className="modal-tab-inner">
                <HeartHandshake size={15} />
                <span>{isPro ? 'قَلَم بلس ✓' : 'دعم وبلس'}</span>
              </span>
            </button>
          </div>
        </div>

        {statusBanner && (
          <div
            className={`deck-toast modal-inline-toast ${
              statusBanner.kind === 'ok' ? 'deck-toast--ok' : 'deck-toast--err'
            }`}
          >
            <bdi dir="auto">{statusBanner.text}</bdi>
            {onDismissStatusBanner && (
              <button
                type="button"
                onClick={onDismissStatusBanner}
                className="ag-btn ag-btn-ghost deck-toast-close"
                aria-label="إغلاق التنبيه"
              >
                <X size={15} />
              </button>
            )}
          </div>
        )}

        <div className="modal-body">
          {activeTab === 'quality' && (
            <>
              <div className="provider-status-banner">
                <div>
                  <strong>{friendlyDisplay.headlineAr}</strong>
                  <p style={{ fontSize: '12.5px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                    {friendlyDisplay.detailAr}
                  </p>
                </div>
              </div>

              <div className="deck-grid-2">
                <div>
                  <label className="field-label">لغة نص اللعبة الأصلي:</label>
                  <select
                    className="ag-select"
                    value={settings.sourceLanguage}
                    onChange={(e) =>
                      onPatchSettings({
                        sourceLanguage: e.target.value as SourceOcrLanguage
                      })
                    }
                  >
                    {SOURCE_LANGUAGE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="field-label">نوع وعالم اللعبة:</label>
                  <select
                    className="ag-select"
                    value={settings.gameGenre}
                    onChange={(e) =>
                      onPatchSettings({
                        gameGenre: e.target.value as GameGenrePreset
                      })
                    }
                  >
                    {GAME_GENRE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="deck-grid-2">
                <button
                  type="button"
                  className={`provider-card ${
                    !isSmartActive && !smartCardPrompt ? 'provider-card--selected' : ''
                  }`}
                  onClick={() => {
                    setSmartCardPrompt(false);
                    onPatchSettings({
                      activeProvider:
                        hasUserKey || openGptStatus?.visionActive ? 'quick_free' : 'open_gpt',
                      autoFallbackToFree: true
                    });
                  }}
                >
                  <div className="provider-card-head">
                    <span className="provider-card-title">الوضع المجاني الفوري</span>
                    <span className="provider-card-badge">تلقائي بدون إعداد</span>
                  </div>
                  <p className="provider-card-desc">
                    يقرأ كلام اللعبة ويترجمه مباشرة من لحظة التثبيت دون إنشاء أي حساب.
                  </p>
                </button>

                <button
                  type="button"
                  className={`provider-card ${
                    isSmartActive || smartCardPrompt ? 'provider-card--selected' : ''
                  }`}
                  onClick={() => {
                    onPatchSettings({ activeProvider: 'open_gpt' });
                    if (!isSmartActive) {
                      setSmartCardPrompt(true);
                      setTimeout(() => keyInputRef.current?.focus(), 20);
                    }
                  }}
                >
                  <div className="provider-card-head">
                    <span className="provider-card-title">الوضع الذكي الفائق (بمفتاح مجاني)</span>
                    <span className="provider-card-badge">دقة سينمائية أعلى</span>
                  </div>
                  <p className="provider-card-desc">
                    ممتاز للألعاب ذات الخطوط المزخرفة والقصص الطويلة — الصق مفتاح Gemini أو Groq المجاني بالأسفل.
                  </p>
                </button>
              </div>

              <div
                className={`provider-config-box ${
                  smartCardPrompt && !isSmartActive ? 'provider-config-box--highlight' : ''
                }`}
              >
                <div>
                  <div className="slider-head" style={{ marginBottom: '5px' }}>
                    <label className="field-label" style={{ marginBottom: 0 }}>
                      أضف مفتاح ترجمة مجاني أو مدفوع (اختياري — يُكتشف نوعه تلقائياً):
                    </label>
                    {detectedKeyLabel && (
                      <span className="panel-meta-pill panel-meta-pill--ok">
                        <Check size={12} />
                        <span>{detectedKeyLabel}</span>
                      </span>
                    )}
                  </div>
                  <div className="key-input-row">
                    <input
                      ref={keyInputRef}
                      type={showUnifiedKey ? 'text' : 'password'}
                      className="ag-input mono-ltr"
                      placeholder="الصق مفتاح Google Gemini (AIza...) أو Groq (gsk_...) هنا"
                      value={unifiedKeyValue}
                      onChange={(e) => handleUnifiedKeyChange(e.target.value)}
                    />
                    {unifiedKeyValue && (
                      <>
                        <button
                          type="button"
                          className="ag-btn ag-btn-ghost panel-compact-btn"
                          onClick={() => setShowUnifiedKey((v) => !v)}
                          aria-label={showUnifiedKey ? 'إخفاء المفتاح' : 'إظهار المفتاح'}
                          title={showUnifiedKey ? 'إخفاء المفتاح' : 'إظهار المفتاح'}
                        >
                          {showUnifiedKey ? <EyeOff size={14} /> : <Eye size={14} />}
                        </button>
                        <button
                          type="button"
                          className="ag-btn ag-btn-ghost panel-compact-btn"
                          onClick={() => {
                            setShowUnifiedKey(false);
                            handleUnifiedKeyChange('');
                          }}
                          aria-label="مسح المفتاح"
                          title="مسح المفتاح"
                        >
                          <X size={14} />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="ag-btn"
                      disabled={isTestingConn}
                      onClick={onTestConnection}
                    >
                      <Zap size={15} />
                      <span>{isTestingConn ? 'جارٍ الفحص...' : 'تجربة الآن'}</span>
                    </button>
                  </div>
                  {smartCardPrompt && !isSmartActive && (
                    <p className="inline-hint-warn">
                      للتفعيل: انسخ مفتاحك المجاني من Google Gemini أو Groq بالأسفل والصقه في الخانة أعلاه، ثم اضغط «تجربة الآن».
                    </p>
                  )}
                  {unifiedKeyValue.trim().length > 0 && !detectedKeyLabel && (
                    <p className="inline-hint-warn">
                      تحقق من صيغة المفتاح: مفاتيح Gemini تبدأ بـ <bdi dir="ltr">AIza</bdi> ومفاتيح Groq تبدأ بـ{' '}
                      <bdi dir="ltr">gsk_</bdi>.
                    </p>
                  )}
                </div>

                <div className="free-key-guides">
                  {FREE_KEY_GUIDES.map((guide) => (
                    <button
                      key={guide.id}
                      type="button"
                      className="guide-link-card"
                      onClick={() => onOpenExternal(guide.url)}
                    >
                      <div className="guide-link-head">
                        <span>{guide.title}</span>
                        <ExternalLink size={13} />
                      </div>
                      <p className="guide-link-sub">{guide.subtitle}</p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="dev-accordion">
                <button
                  type="button"
                  className="dev-accordion-trigger"
                  onClick={() => setShowDeveloperOptions((prev) => !prev)}
                >
                  <span>خيارات متقدمة للخبراء (تحديد محرّك معيّن أو التشغيل المحلي على جهازك)</span>
                  {showDeveloperOptions ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>

                {showDeveloperOptions && (
                  <div className="dev-accordion-body">
                    <div className="provider-grid">
                      {PROVIDER_CARDS.map((card) => {
                        const selected = settings.activeProvider === card.id;
                        return (
                          <button
                            type="button"
                            key={card.id}
                            onClick={() => onPatchSettings({ activeProvider: card.id })}
                            className={`provider-card ${selected ? 'provider-card--selected' : ''}`}
                          >
                            <div className="provider-card-head">
                              <bdi dir="auto" className="provider-card-title">
                                {card.title}
                              </bdi>
                              <span className="provider-card-badge">{card.badge}</span>
                            </div>
                            <p className="provider-card-desc">{card.desc}</p>
                          </button>
                        );
                      })}
                    </div>

                    {settings.activeProvider !== 'quick_free' && credentialForm && (
                      <div className="provider-config-box">
                        <div className="deck-grid-2-1">
                          <div>
                            <label className="field-label">{credentialForm.primaryLabel}</label>
                            <input
                              type={credentialForm.primaryType}
                              className="ag-input mono-ltr"
                              placeholder={credentialForm.primaryPlaceholder}
                              value={settings.credentials[credentialForm.primaryKey]}
                              onChange={(e) =>
                                updateCredentials({
                                  [credentialForm.primaryKey]: e.target.value
                                })
                              }
                            />
                          </div>

                          <div>
                            <label className="field-label">{credentialForm.modelLabel}</label>
                            <input
                              type="text"
                              className="ag-input mono-ltr"
                              value={settings.credentials[credentialForm.modelKey]}
                              onChange={(e) =>
                                updateCredentials({
                                  [credentialForm.modelKey]: e.target.value
                                })
                              }
                            />
                          </div>
                        </div>

                        {credentialForm.secretKey && (
                          <div>
                            <label className="field-label">{credentialForm.secretLabel}</label>
                            <input
                              type="password"
                              className="ag-input mono-ltr"
                              placeholder={credentialForm.secretPlaceholder}
                              value={settings.credentials[credentialForm.secretKey]}
                              onChange={(e) =>
                                updateCredentials({
                                  [credentialForm.secretKey!]: e.target.value
                                })
                              }
                            />
                          </div>
                        )}
                      </div>
                    )}

                    <div
                      className="switch-row"
                      onClick={() =>
                        onPatchSettings({ autoFallbackToFree: !settings.autoFallbackToFree })
                      }
                    >
                      <span>التحويل التلقائي للوضع المجاني إذا تعذّر الاتصال بالمزوّد المختار</span>
                      <span onClick={(e) => e.stopPropagation()}>
                        <ToggleSwitch
                          size="sm"
                          checked={settings.autoFallbackToFree}
                          label="التحويل التلقائي للوضع المجاني"
                          onToggle={() =>
                            onPatchSettings({ autoFallbackToFree: !settings.autoFallbackToFree })
                          }
                        />
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {activeTab === 'glossary' && (
            <>
              <div className="panel-head" style={{ flexWrap: 'wrap' }}>
                <p className="panel-subtitle" style={{ flex: 1 }}>
                  ثبّت هنا تعريب أسماء الشخصيات والأماكن وجنس المتحدث (مثل <bdi dir="ltr">Tarnished ← المشوَّه</bdi>).
                </p>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="ag-btn panel-compact-btn"
                    onClick={onImportGlossary}
                  >
                    <Upload size={14} />
                    <span>استيراد حزمة</span>
                    {!isPro && <span className="pro-mini-tag">بلس</span>}
                  </button>

                  <button
                    type="button"
                    className="ag-btn panel-compact-btn"
                    onClick={onExportGlossary}
                  >
                    <Download size={14} />
                    <span>تصدير</span>
                    {!isPro && <span className="pro-mini-tag">بلس</span>}
                  </button>
                </div>
              </div>

              <form onSubmit={handleAddGlossary} className="glossary-form">
                <input
                  type="text"
                  className="ag-input mono-ltr"
                  placeholder="الاسم في اللعبة (مثال: Tarnished)"
                  value={newSourceTerm}
                  onChange={(e) => setNewSourceTerm(e.target.value)}
                />
                <input
                  type="text"
                  className="ag-input"
                  placeholder="الكتابة العربية (مثال: المشوَّه)"
                  value={newTargetTerm}
                  onChange={(e) => setNewTargetTerm(e.target.value)}
                />
                <select
                  className="ag-select"
                  value={newGenderHint}
                  onChange={(e) =>
                    setNewGenderHint(e.target.value as 'male' | 'female' | 'neutral')
                  }
                >
                  <option value="neutral">محايد</option>
                  <option value="male">مذكر</option>
                  <option value="female">مؤنث</option>
                </select>
                <button type="submit" className="ag-btn ag-btn-primary">
                  <span>إضافة</span>
                </button>
              </form>

              {settings.glossary.length === 0 ? (
                <div className="modal-empty-state">لا توجد أسماء مخصّصة حالياً — أضف أول اسم بالأعلى.</div>
              ) : (
                <div className="modal-list-stack">
                  {settings.glossary.map((item) => (
                    <div key={item.id} className="modal-list-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span className="mono-ltr" style={{ fontWeight: 700 }}>
                          {item.source}
                        </span>
                        <span style={{ color: 'var(--text-muted)' }}>←</span>
                        <span style={{ fontWeight: 600 }}>{item.target}</span>
                        {item.genderHint && item.genderHint !== 'neutral' && (
                          <span className="kbd-badge">
                            {item.genderHint === 'male' ? 'مذكر' : 'مؤنث'}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="ag-btn ag-btn-ghost"
                        aria-label={`حذف ${item.source}`}
                        onClick={() =>
                          onPatchSettings({
                            glossary: settings.glossary.filter((g) => g.id !== item.id)
                          })
                        }
                      >
                        <Trash2 size={15} color="var(--accent-danger)" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {activeTab === 'history' && (
            <>
              <div className="panel-head">
                <div>
                  <div style={{ fontWeight: 700, fontSize: '14.5px' }}>اختصارات لوحة المفاتيح داخل اللعب</div>
                  <p className="panel-subtitle">اضغط على أي اختصار ثم اضغط الأزرار الجديدة لتغييره فوراً.</p>
                </div>
                <button
                  type="button"
                  className="ag-btn panel-compact-btn"
                  onClick={onResetHotkeys}
                >
                  <RotateCcw size={13} />
                  <span>استعادة الافتراضي</span>
                </button>
              </div>

              <div className="hotkey-grid">
                {HOTKEY_FIELDS.map((field) => {
                  const isRecording = recordingHotkeyKey === field.key;
                  const hasConflict = hotkeyConflicts.includes(field.key);
                  return (
                    <div key={field.key} className="hotkey-item">
                      <label className="field-label">{field.label}</label>
                      <button
                        type="button"
                        className={`hotkey-record-btn mono-ltr ${
                          isRecording
                            ? 'hotkey-record-btn--active'
                            : hasConflict
                              ? 'hotkey-record-btn--warn'
                              : ''
                        }`}
                        onClick={() => {
                          setHotkeyError(null);
                          setRecordingHotkeyKey((prev) =>
                            prev === field.key ? null : field.key
                          );
                        }}
                        onBlur={() => {
                          setRecordingHotkeyKey((prev) =>
                            prev === field.key ? null : prev
                          );
                          if (recordingHotkeyKey === field.key) {
                            setHotkeyError(null);
                          }
                        }}
                      >
                        {isRecording
                          ? 'اضغط الاختصار... (Esc)'
                          : settings.hotkeys[field.key]}
                      </button>
                    </div>
                  );
                })}
              </div>

              <p
                className={
                  hotkeyError
                    ? 'inline-hint-warn hotkey-status-slot'
                    : 'inline-hint-muted hotkey-status-slot'
                }
              >
                {hotkeyError ??
                  'استخدم Alt أو Ctrl أو Shift مع زر، أو F1–F12 (اضغط Esc للإلغاء).'}
              </p>

              {hotkeyConflicts.length > 0 && (
                <div className="provider-status-banner provider-status-banner--warn">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                    <AlertTriangle size={15} />
                    <span>
                      بعض الاختصارات ({hotkeyConflicts.map((k) => settings.hotkeys[k]).join('، ')}) محجوزة من برنامج آخر في ويندوز — اضغط عليها لتغييرها.
                    </span>
                  </span>
                </div>
              )}

              {lastCaptureDataUrl && (
                <div>
                  <div className="field-label">آخر لقطة قرأها قَلَم من اللعبة:</div>
                  <img
                    src={lastCaptureDataUrl}
                    alt="آخر لقطة"
                    className="capture-preview-img"
                  />
                </div>
              )}

              <div className="panel-head" style={{ flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 700, fontSize: '15px' }}>
                  سجل حوارات هذه الجلسة ({history.length})
                </span>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="ag-btn panel-compact-btn"
                    onClick={() => onExportHistory('txt')}
                  >
                    <Download size={14} />
                    <span>تصدير TXT</span>
                    {!isPro && <span className="pro-mini-tag">بلس</span>}
                  </button>

                  <button
                    type="button"
                    className="ag-btn panel-compact-btn"
                    onClick={() => onExportHistory('srt')}
                  >
                    <Download size={14} />
                    <span>تصدير SRT</span>
                    {!isPro && <span className="pro-mini-tag">بلس</span>}
                  </button>

                  {history.length > 0 && (
                    <button
                      type="button"
                      className="ag-btn ag-btn-ghost panel-compact-btn"
                      onClick={onClearHistory}
                    >
                      <Trash2 size={14} />
                      <span>مسح السجل</span>
                    </button>
                  )}
                </div>
              </div>

              {history.length === 0 ? (
                <div className="modal-empty-state">لا توجد ترجمات محفوظة في هذه الجلسة بعد.</div>
              ) : (
                <div className="modal-list-stack">
                  {history.map((item) => (
                    <div
                      key={item.id}
                      className="modal-list-row"
                      style={{ alignItems: 'flex-start' }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        {item.speaker && (
                          <bdi
                            dir="auto"
                            style={{
                              fontSize: '13px',
                              color: 'var(--accent-warm)',
                              fontWeight: 700
                            }}
                          >
                            {item.speaker}
                          </bdi>
                        )}
                        <bdi dir="rtl" style={{ fontSize: '15px', fontWeight: 600 }}>
                          {item.arabicRaw}
                        </bdi>
                        {item.originalText && (
                          <bdi
                            dir="ltr"
                            style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}
                          >
                            {item.originalText}
                          </bdi>
                        )}
                      </div>

                      <button
                        type="button"
                        className="ag-btn ag-btn-ghost"
                        onClick={() => handleCopy(item.id, item.arabicRaw)}
                        aria-label="نسخ الترجمة"
                      >
                        {copiedId === item.id ? (
                          <Check size={15} color="#34d399" />
                        ) : (
                          <Copy size={15} />
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {activeTab === 'support' && (
            <>
              <div
                className={`support-hero-card ${
                  isPro ? 'support-hero-card--pro' : ''
                }`}
              >
                <div className="support-hero-head">
                  <div>
                    <div className="support-hero-title">
                      {isPro
                        ? 'شكراً لك! نسخة «قَلَم بلس» مفعّلة على هذا الجهاز'
                        : 'أعجبك قَلَم؟ ادعم تطويره أو افتح مزايا «قَلَم بلس»'}
                    </div>
                    <p className="panel-subtitle" style={{ marginTop: '4px' }}>
                      {isPro
                        ? `الحساب: ${settings.license?.customerLabel || 'داعم قَلَم'} (${settings.license?.licenseKeyMasked})`
                        : 'الترجمة الأساسية والصوت تبقى مجانية للجميع — دعمك المادي أو اشتراكك في قَلَم بلس يساعدنا على تطوير الأداة وتغطية التكاليف.'}
                    </p>
                  </div>

                  {isPro ? (
                    <span className="pro-active-pill">
                      <ShieldCheck size={15} />
                      <span>مفعّل</span>
                    </span>
                  ) : null}
                </div>

                {hasAnySupportActionButton && (
                  <div className="support-action-row">
                    {monetization?.isSupportConfigured && (
                      <button
                        type="button"
                        className="ag-btn ag-btn-primary"
                        onClick={() => onOpenExternal(monetization.supportUrl)}
                      >
                        <HeartHandshake size={15} />
                        <span>قدّم دعماً مادياً اختيارياً</span>
                        <ExternalLink size={13} />
                      </button>
                    )}

                    {monetization?.isCheckoutConfigured && !isPro && (
                      <button
                        type="button"
                        className="ag-btn"
                        onClick={() => onOpenExternal(monetization.proCheckoutUrl)}
                      >
                        <Sparkles size={15} color="#E5B567" />
                        <span>احصل على مفتاح قَلَم بلس</span>
                        <ExternalLink size={13} />
                      </button>
                    )}

                    {monetization?.isCloudPassConfigured && (
                      <button
                        type="button"
                        className="ag-btn"
                        onClick={() => onOpenExternal(monetization.cloudPassUrl)}
                      >
                        <Cloud size={15} color="#34D399" />
                        <span>الباقة السحابية بدون مفاتيح</span>
                        <ExternalLink size={13} />
                      </button>
                    )}

                    {publicRepoUrl && (
                      <button
                        type="button"
                        className="ag-btn"
                        onClick={() => onOpenExternal(publicRepoUrl)}
                      >
                        <span>صفحة المشروع والتحديثات</span>
                        <ExternalLink size={13} />
                      </button>
                    )}
                  </div>
                )}

                {!hasAnyLiveStoreFeature && !isPro && (
                  <p className="inline-hint-muted">
                    {publicRepoUrl
                      ? 'روابط الدعم المباشر وبوابة «قَلَم بلس» ستُفعَّل قريباً — يمكنك متابعة التحديثات عبر صفحة المشروع أعلاه.'
                      : 'روابط الدعم المباشر وبوابة «قَلَم بلس» ستُفعَّل قريباً مع الإصدار الرسمي — النسخة المجانية الكاملة تعمل معك الآن بدون قيود.'}
                  </p>
                )}
              </div>

              <div className="deck-grid-2">
                <div className="plan-box">
                  <div className="plan-box-title">النسخة المجانية (مجاناً للأبد)</div>
                  <ul className="plan-feature-list">
                    {FREE_FEATURE_LIST.map((feat) => (
                      <li key={feat}>
                        <Check size={14} color="#34D399" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="plan-box plan-box--pro">
                  <div className="plan-box-title">مزايا قَلَم بلس الإضافية</div>
                  <ul className="plan-feature-list">
                    {PRO_FEATURE_LIST.map((feat) => (
                      <li key={feat}>
                        <Sparkles size={14} color="#E5B567" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {(isPro || monetization?.isLicenseStoreConfigured) && (
                <div className="provider-config-box">
                  <div className="panel-head-title-row">
                    <KeyRound size={15} color="#E5B567" />
                    <span style={{ fontWeight: 700, fontSize: '14px' }}>
                      {isPro ? 'إدارة مفتاح التفعيل' : 'لديك مفتاح تفعيل قَلَم بلس؟'}
                    </span>
                  </div>

                  {isPro ? (
                    <div className="provider-config-footer">
                      <span className="panel-subtitle">
                        المفتاح المفعّل:{' '}
                        <span className="mono-ltr">{settings.license?.licenseKeyMasked}</span>
                      </span>
                      <button
                        type="button"
                        className="ag-btn"
                        onClick={onDeactivateLicense}
                      >
                        <span>إلغاء التفعيل من هذا الجهاز</span>
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={(e) => void handleActivateSubmit(e)} className="key-input-row">
                      <input
                        type="text"
                        className="ag-input mono-ltr"
                        placeholder="أدخل مفتاح التفعيل (مثال: QLM-XXXX-XXXX-XXXX)"
                        value={licenseInput}
                        onChange={(e) => setLicenseInput(e.target.value)}
                      />
                      <button
                        type="submit"
                        className="ag-btn ag-btn-primary"
                        disabled={isActivatingLicense || !licenseInput.trim()}
                      >
                        <span>{isActivatingLicense ? 'جارٍ التحقق...' : 'تفعيل'}</span>
                      </button>
                    </form>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
