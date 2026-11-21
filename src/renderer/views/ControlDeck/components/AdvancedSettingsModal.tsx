import React, { useEffect, useState } from 'react';
import { BookOpen, Check, Copy, Cpu, History, Trash2, X, Zap } from 'lucide-react';
import type {
  AppSettings,
  DialogueTranslation,
  GameGenrePreset,
  OpenGptStatusInfo,
  SourceOcrLanguage
} from '../../../../shared/types';
import {
  buildOpenGptCredentialPatch,
  GAME_GENRE_OPTIONS,
  HOTKEY_FIELDS,
  PROVIDER_CARDS,
  PROVIDER_CREDENTIAL_FORMS,
  SOURCE_LANGUAGE_OPTIONS
} from '../../../constants/deckPresets';
import type { AdvancedModalTab } from './EngineSummaryCard';

interface AdvancedSettingsModalProps {
  isOpen: boolean;
  activeTab: AdvancedModalTab;
  settings: AppSettings;
  openGptStatus?: OpenGptStatusInfo;
  history: DialogueTranslation[];
  lastCaptureDataUrl: string | null;
  isTestingConn: boolean;
  onClose: () => void;
  onChangeTab: (tab: AdvancedModalTab) => void;
  onPatchSettings: (patch: Partial<AppSettings>) => void;
  onTestConnection: () => void;
}

/**
 * Parameterized Advanced Settings modal isolating provider credentials,
 * character glossary management, and session history/hotkeys.
 */
export const AdvancedSettingsModal: React.FC<AdvancedSettingsModalProps> = ({
  isOpen,
  activeTab,
  settings,
  openGptStatus,
  history,
  lastCaptureDataUrl,
  isTestingConn,
  onClose,
  onChangeTab,
  onPatchSettings,
  onTestConnection
}) => {
  const [newSourceTerm, setNewSourceTerm] = useState('');
  const [newTargetTerm, setNewTargetTerm] = useState('');
  const [newGenderHint, setNewGenderHint] = useState<'male' | 'female' | 'neutral'>('neutral');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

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
    if (!newSourceTerm.trim() || !newTargetTerm.trim()) return;
    const entry = {
      id: `${Date.now()}`,
      source: newSourceTerm.trim(),
      target: newTargetTerm.trim(),
      genderHint: newGenderHint
    };
    onPatchSettings({ glossary: [entry, ...settings.glossary] });
    setNewSourceTerm('');
    setNewTargetTerm('');
  };

  const handleCopy = (id: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const credentialForm = PROVIDER_CREDENTIAL_FORMS[settings.activeProvider];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 className="modal-title">الإعدادات المتقدمة</h3>
          <button
            type="button"
            className="ag-btn ag-btn-ghost"
            onClick={onClose}
            aria-label="إغلاق الإعدادات المتقدمة"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-tabs-wrap">
          <div className="ag-segmented">
            <button
              type="button"
              className={`ag-segment-btn ${activeTab === 'providers' ? 'active' : ''}`}
              onClick={() => onChangeTab('providers')}
            >
              <span className="modal-tab-inner">
                <Cpu size={15} />
                <span>محرّك الذكاء الاصطناعي</span>
              </span>
            </button>

            <button
              type="button"
              className={`ag-segment-btn ${activeTab === 'glossary' ? 'active' : ''}`}
              onClick={() => onChangeTab('glossary')}
            >
              <span className="modal-tab-inner">
                <BookOpen size={15} />
                <span>قاموس الأسماء</span>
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
          </div>
        </div>

        <div className="modal-body">
          {activeTab === 'providers' && (
            <>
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

              {settings.activeProvider !== 'quick_free' && (
                <div className="provider-config-box">
                  {settings.activeProvider === 'open_gpt' && (
                    <>
                      <div className="provider-status-banner">
                        <span>
                          الحالة الحالية:{' '}
                          <strong
                            style={{
                              color:
                                openGptStatus?.visionActive === false ? '#FBBF24' : '#6EE7B7'
                            }}
                          >
                            <bdi dir="auto">
                              {openGptStatus?.activeTierLabel ?? 'Open GPT نشط تلقائياً'}
                            </bdi>
                          </strong>
                        </span>
                        <span style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                          {openGptStatus?.warningAr ??
                            'يكتشف مفاتيحك المفتوحة أو Ollama المحلي تلقائياً للرؤية والترجمة'}
                        </span>
                      </div>

                      <div className="deck-grid-2">
                        <div>
                          <label className="field-label">
                            موديل GPT المفضّل (عبر OpenRouter):
                          </label>
                          <input
                            type="text"
                            className="ag-input mono-ltr"
                            value={settings.credentials.openrouterModel}
                            onChange={(e) =>
                              updateCredentials({ openrouterModel: e.target.value })
                            }
                          />
                        </div>

                        <div>
                          <label className="field-label">
                            مفتاح AI مجاني / اختياري (Gemini أو Groq أو Ollama Cloud أو OpenRouter أو OpenAI):
                          </label>
                          <input
                            type="password"
                            className="ag-input mono-ltr"
                            placeholder={
                              openGptStatus?.visionActive ||
                              openGptStatus?.hasOpenRouterKey ||
                              openGptStatus?.hasOpenAiKey
                                ? 'مكتشف تلقائياً ومفعّل ✓ (أو الصق مفتاحك هنا)'
                                : 'AIza... (Gemini) أو gsk_... (Groq) أو مفتاح Ollama / OpenRouter'
                            }
                            value={
                              settings.credentials.geminiApiKey ||
                              settings.credentials.groqApiKey ||
                              settings.credentials.ollamaApiKey ||
                              settings.credentials.openrouterApiKey ||
                              settings.credentials.openaiApiKey
                            }
                            onChange={(e) =>
                              updateCredentials(buildOpenGptCredentialPatch(e.target.value))
                            }
                          />
                        </div>
                      </div>
                    </>
                  )}

                  {credentialForm && (
                    <>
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
                    </>
                  )}

                  <div className="provider-config-footer">
                    <label className="inline-check-label">
                      <input
                        type="checkbox"
                        checked={settings.autoFallbackToFree}
                        onChange={(e) =>
                          onPatchSettings({ autoFallbackToFree: e.target.checked })
                        }
                      />
                      <span>التحويل التلقائي للوضع المجاني إذا كان المفتاح فارغاً</span>
                    </label>

                    <button
                      type="button"
                      className="ag-btn"
                      disabled={isTestingConn}
                      onClick={onTestConnection}
                    >
                      <Zap size={15} />
                      <span>{isTestingConn ? 'جارٍ الاختبار...' : 'اختبار المفتاح'}</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {activeTab === 'glossary' && (
            <>
              <p className="panel-subtitle">
                الأسماء التي تبدأ بحرف كبير تُنقحر تلقائياً إلى العربية؛ ويمكنك إضافة أسماء خاصة
                هنا لتثبيت كتابتها أو جنس الشخصية.
              </p>

              <form onSubmit={handleAddGlossary} className="glossary-form">
                <input
                  type="text"
                  className="ag-input mono-ltr"
                  placeholder="الاسم الأصلي (مثال: Tarnished)"
                  value={newSourceTerm}
                  onChange={(e) => setNewSourceTerm(e.target.value)}
                />
                <input
                  type="text"
                  className="ag-input"
                  placeholder="التعريب (مثال: المشوَّه)"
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
                <div className="modal-empty-state">لا توجد مصطلحات مخصّصة حالياً.</div>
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
              <div className="hotkey-grid">
                {HOTKEY_FIELDS.map((field) => (
                  <div key={field.key}>
                    <label className="field-label">{field.label}</label>
                    <input
                      type="text"
                      className="ag-input mono-ltr"
                      value={settings.hotkeys[field.key]}
                      onChange={(e) =>
                        onPatchSettings({
                          hotkeys: {
                            ...settings.hotkeys,
                            [field.key]: e.target.value
                          }
                        })
                      }
                    />
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
                <label className="inline-check-label">
                  <input
                    type="checkbox"
                    checked={settings.voice.readChoices}
                    onChange={(e) =>
                      onPatchSettings({
                        voice: { ...settings.voice, readChoices: e.target.checked }
                      })
                    }
                  />
                  <span>قراءة خيارات اللاعب صوتياً</span>
                </label>

                <label className="inline-check-label">
                  <input
                    type="checkbox"
                    checked={settings.appearance.showOriginalText}
                    onChange={(e) =>
                      onPatchSettings({
                        appearance: {
                          ...settings.appearance,
                          showOriginalText: e.target.checked
                        }
                      })
                    }
                  />
                  <span>إظهار النص الأصلي أسفل الترجمة</span>
                </label>
              </div>

              {lastCaptureDataUrl && (
                <div>
                  <div className="field-label">آخر لقطة ملتقطة من اللعبة:</div>
                  <img
                    src={lastCaptureDataUrl}
                    alt="آخر لقطة"
                    className="capture-preview-img"
                  />
                </div>
              )}

              <div className="panel-head">
                <span style={{ fontWeight: 700, fontSize: '15px' }}>
                  آخر الجمل المترجمة ({history.length})
                </span>
                {history.length > 0 && (
                  <button
                    type="button"
                    className="ag-btn ag-btn-ghost"
                    onClick={() => void window.qalamApi.clearContextMemory()}
                  >
                    <Trash2 size={15} />
                    <span>مسح السجل</span>
                  </button>
                )}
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
        </div>
      </div>
    </div>
  );
};
