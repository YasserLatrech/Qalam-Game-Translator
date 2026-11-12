import React, { useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  Cpu,
  Crosshair,
  Eye,
  EyeOff,
  History,
  Lock,
  Play,
  Plus,
  Radio,
  Sliders,
  Sparkles,
  Trash2,
  Unlock,
  Zap
} from 'lucide-react';
import { SubtitleRendererCard } from '../../components/SubtitleRendererCard';
import type {
  AiProviderId,
  AppSettings,
  ArabicFontFamily,
  ArabicStyleMode,
  GameGenrePreset,
  OverlayTheme,
  RuntimeSnapshot,
  SampleSceneInput,
  SubtitleTextColor
} from '../../../shared/types';

interface ControlDeckViewProps {
  snapshot: RuntimeSnapshot;
}

type DeckTab = 'studio' | 'providers' | 'glossary' | 'history';

const SAMPLE_SCENES: SampleSceneInput[] = [
  {
    id: 'witcher_rpg',
    title: 'مشهد فانتازيا (RPG)',
    genre: 'rpg_fantasy',
    speakerOriginal: 'VESEMIR',
    originalText:
      'Keep your silver blade drawn, Geralt! Hold [RB] to parry its claws before it lunges from the mist.'
  },
  {
    id: 'vn_choices',
    title: 'حوار مع خيارات للاعب',
    genre: 'visual_novel',
    speakerOriginal: 'TAKEMURA',
    originalText:
      'Guards have sealed the main bridge. How do we infiltrate the upper tower?',
    choicesOriginal: [
      'We cut power to the security grid first.',
      'Give me a rifle — I will clear a path.',
      'Wait until midnight for the shift change.'
    ]
  },
  {
    id: 'scifi_tactical',
    title: 'أكشن وخيال علمي',
    genre: 'action_scifi',
    speakerOriginal: 'OTACON',
    originalText:
      'Snake, thermal sensors sweep this corridor every 8 seconds! Stay low and head for Sector B-4.'
  },
  {
    id: 'horror_scene',
    title: 'رعب وغموض',
    genre: 'horror_mystery',
    speakerOriginal: 'LEON',
    originalText:
      'The whole square just went dead silent... Whatever rang that church bell is not human.'
  }
];

const PROVIDER_CARDS: Array<{
  id: AiProviderId;
  title: string;
  badge: string;
  desc: string;
}> = [
  {
    id: 'gemini',
    title: 'Google Gemini Vision',
    badge: 'مُوصى به • مفتاح مجاني',
    desc: 'يقرأ شاشة اللعبة مباشرة بالصورة (Vision) ويفهم المتحدث والخيارات بأعلى دقة عربية.'
  },
  {
    id: 'groq',
    title: 'Groq Cloud (Llama 4 Vision)',
    badge: 'سرعة خارقة ~250ms • مجاني',
    desc: 'استجابة شبه فورية أثناء اللعب السريع مع دعم قراءة الشاشة المباشرة.'
  },
  {
    id: 'openrouter',
    title: 'OpenRouter AI',
    badge: 'كل الموديلات',
    desc: 'بوابة موحّدة لتشغيل Gemini و Claude و GPT-4o والموديلات المجانية.'
  },
  {
    id: 'openai',
    title: 'OpenAI (GPT-4o mini / 4o)',
    badge: 'Vision مدعوم',
    desc: 'دقة ممتازة في قراءة الخطوط المزخرفة والحوارات الأدبية المعقدة.'
  },
  {
    id: 'deepseek',
    title: 'DeepSeek V3 + Windows OCR',
    badge: 'سياق أدبي قوي',
    desc: 'يجمع بين قارئ ويندوز السريع (<50ms) وصياغة DeepSeek الأدبية العميقة.'
  },
  {
    id: 'ollama',
    title: 'Ollama المحلي (بدون إنترنت)',
    badge: '100% Offline',
    desc: 'تشغيل محلي بالكامل على جهازك عبر موديلات مثل gemma3 أو qwen2.5vl.'
  },
  {
    id: 'quick_free',
    title: 'الوضع السريع المجاني بدون مفتاح',
    badge: 'يعمل فوراً',
    desc: 'يعتمد على قارئ شاشة ويندوز المدمج + ترجمة فورية مجانية بدون أي إعداد.'
  }
];

export const ControlDeckView: React.FC<ControlDeckViewProps> = ({ snapshot }) => {
  const { settings, isAutoWatching, overlayState, history, lastCaptureDataUrl } =
    snapshot;

  const [activeTab, setActiveTab] = useState<DeckTab>('studio');
  const [statusBanner, setStatusBanner] = useState<{
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [isTestingConn, setIsTestingConn] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Glossary form state
  const [newSourceTerm, setNewSourceTerm] = useState('');
  const [newTargetTerm, setNewTargetTerm] = useState('');
  const [newGenderHint, setNewGenderHint] = useState<'male' | 'female' | 'neutral'>('neutral');

  const patchSettings = async (patch: Partial<AppSettings>) => {
    const res = await window.qalamApi.updateSettings(patch);
    if (!res.success) {
      setStatusBanner({ kind: 'err', text: res.error.message });
    }
  };

  const handleTranslateNow = async () => {
    setStatusBanner(null);
    const res = await window.qalamApi.translateNow();
    if (!res.success) {
      setStatusBanner({ kind: 'err', text: res.error.message });
      return;
    }
    if (!res.data) {
      setStatusBanner({
        kind: 'err',
        text: 'تم التقاط الشاشة (انظر «آخر لقطة» أسفل القائمة)، لكن لم يُكتشف نص حوار واضح فيها — افتح اللعبة واضغط Alt+R لتحديد منطقة الحوار'
      });
      return;
    }
    setStatusBanner({
      kind: 'ok',
      text: `تمت الترجمة في ${res.data.latencyMs}ms — «${res.data.arabicRaw.slice(0, 72)}»`
    });
  };

  const handleRunSample = async (sample: SampleSceneInput) => {
    setStatusBanner(null);
    const res = await window.qalamApi.runSampleScene(sample);
    if (!res.success) {
      setStatusBanner({ kind: 'err', text: res.error.message });
    }
  };

  const handleTestConnection = async () => {
    setIsTestingConn(true);
    setStatusBanner(null);
    const res = await window.qalamApi.testProviderConnection();
    setIsTestingConn(false);
    if (res.success) {
      setStatusBanner({
        kind: 'ok',
        text: `نجح الاتصال في ${res.data.latencyMs}ms — تجربة: «${res.data.sampleArabic}»`
      });
    } else {
      setStatusBanner({ kind: 'err', text: res.error.message });
    }
  };

  const handleAddGlossary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSourceTerm.trim() || !newTargetTerm.trim()) return;
    const entry = {
      id: `${Date.now()}`,
      source: newSourceTerm.trim(),
      target: newTargetTerm.trim(),
      genderHint: newGenderHint
    };
    await patchSettings({ glossary: [entry, ...settings.glossary] });
    setNewSourceTerm('');
    setNewTargetTerm('');
  };

  const handleCopy = (id: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const activeKeyMissing = (() => {
    const c = settings.credentials;
    switch (settings.activeProvider) {
      case 'gemini':
        return !c.geminiApiKey.trim();
      case 'groq':
        return !c.groqApiKey.trim();
      case 'openrouter':
        return !c.openrouterApiKey.trim();
      case 'openai':
        return !c.openaiApiKey.trim();
      case 'deepseek':
        return !c.deepseekApiKey.trim();
      default:
        return false;
    }
  })();

  return (
    <div
      dir="rtl"
      style={{
        width: '100vw',
        height: '100vh',
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--bg-chassis)',
        color: 'var(--text-primary)',
        overflow: 'hidden'
      }}
    >
      {/* TOP TACTICAL HARDWARE COMMAND BAR */}
      <header
        style={{
          height: '60px',
          minHeight: '60px',
          padding: '0 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'var(--bg-panel)',
          borderBottom: '1px solid var(--border-hairline)',
          gap: '12px'
        }}
      >
        {/* Brand Identity */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '6px',
              background: '#FFB020',
              color: '#0B0C0E',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: 'var(--font-heading)',
              fontWeight: 800,
              fontSize: '18px',
              boxShadow: '0 2px 0 #9E6900'
            }}
          >
            ق
          </div>
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontFamily: 'var(--font-heading)',
                fontSize: '16px',
                fontWeight: 700,
                lineHeight: 1.1
              }}
            >
              <span>قَلَم</span>
              <span
                className="mono-ltr"
                style={{
                  fontSize: '11px',
                  color: 'var(--accent-amber)',
                  fontWeight: 600
                }}
              >
                // QALAM HUD
              </span>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              مترجم حوارات الألعاب الفوري بالذكاء الاصطناعي
            </div>
          </div>
        </div>

        {/* Primary Hardware Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="hw-btn hw-btn-amber"
            onClick={() => void window.qalamApi.openRegionSelector()}
          >
            <Crosshair size={15} />
            <span>تحديد منطقة الحوار</span>
            <span className="kbd-badge">{settings.hotkeys.selectRegion}</span>
          </button>

          <button
            type="button"
            className="hw-btn hw-btn-signal"
            onClick={() => void handleTranslateNow()}
          >
            <Zap size={15} />
            <span>ترجم الشاشة الآن</span>
            <span className="kbd-badge">{settings.hotkeys.translateOnce}</span>
          </button>

          <button
            type="button"
            className={`hw-btn ${isAutoWatching ? 'hw-btn-watch-active' : ''}`}
            onClick={() => void window.qalamApi.toggleAutoWatch()}
          >
            {isAutoWatching ? (
              <span
                className="live-dot"
                style={{ background: 'var(--accent-phosphor)' }}
              />
            ) : (
              <Radio size={15} />
            )}
            <span>{isAutoWatching ? 'المراقبة التلقائية نشطة' : 'مراقبة تلقائية'}</span>
            <span className="kbd-badge">{settings.hotkeys.toggleAutoWatch}</span>
          </button>

          <button
            type="button"
            className="hw-btn"
            title="فتح قفل الشريط لتحريكه بالماوس أو قفله لاختراق ضغطات الماوس نحو اللعبة"
            onClick={() => void window.qalamApi.toggleOverlayLock()}
          >
            {settings.overlayLocked ? <Lock size={14} /> : <Unlock size={14} color="#FFB020" />}
            <span>{settings.overlayLocked ? 'تحريك الشريط' : 'قفل الشريط'}</span>
            <span className="kbd-badge">{settings.hotkeys.toggleOverlayLock}</span>
          </button>

          <button
            type="button"
            className="hw-btn"
            onClick={() => void window.qalamApi.toggleOverlayVisibility()}
          >
            {settings.overlayVisible ? <Eye size={14} /> : <EyeOff size={14} />}
            <span className="kbd-badge">{settings.hotkeys.toggleOverlayVisible}</span>
          </button>
        </div>
      </header>

      {/* Zero-Key Helpful Notice Bar if Active Provider Key Not Yet Entered */}
      {activeKeyMissing && settings.autoFallbackToFree && (
        <div
          style={{
            padding: '7px 18px',
            background: 'rgba(255, 176, 32, 0.1)',
            borderBottom: '1px solid rgba(255, 176, 32, 0.25)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '12px',
            color: '#FDE68A'
          }}
        >
          <span>
            الأداة جاهزة وتعمل الآن تلقائياً بالوضع السريع المجاني — للحصول على أقوى ترجمة سينمائية بالذكاء الاصطناعي وقراءة الشاشة المباشرة، أضف مفتاح Gemini أو Groq المجاني.
          </span>
          <button
            type="button"
            onClick={() => setActiveTab('providers')}
            style={{
              background: '#FFB020',
              color: '#0B0C0E',
              border: 'none',
              borderRadius: '4px',
              padding: '3px 10px',
              fontSize: '11px',
              fontWeight: 700,
              cursor: 'pointer'
            }}
          >
            إعداد مفتاح AI المجاني
          </button>
        </div>
      )}

      {/* Status Alert Banner */}
      {statusBanner && (
        <div
          style={{
            padding: '8px 18px',
            background:
              statusBanner.kind === 'ok'
                ? 'rgba(52, 211, 153, 0.13)'
                : 'rgba(248, 113, 113, 0.15)',
            borderBottom: `1px solid ${
              statusBanner.kind === 'ok'
                ? 'rgba(52, 211, 153, 0.4)'
                : 'rgba(248, 113, 113, 0.45)'
            }`,
            color: statusBanner.kind === 'ok' ? '#6EE7B7' : '#FCA5A5',
            fontSize: '12.5px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}
        >
          <bdi dir="rtl">{statusBanner.text}</bdi>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'inherit',
              cursor: 'pointer',
              fontWeight: 700
            }}
          >
            ✕
          </button>
        </div>
      )}

      {/* MAIN WORKBENCH BODY: SIDEBAR NAVIGATION + CONTENT */}
      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        {/* Right Vertical Navigation Rail (RTL Start) */}
        <aside
          style={{
            width: '210px',
            minWidth: '210px',
            background: 'var(--bg-panel)',
            borderLeft: '1px solid var(--border-hairline)',
            padding: '14px 10px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between'
          }}
        >
          <nav style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {[
              { id: 'studio' as const, label: 'المعاينة وتصميم الخط', icon: Sliders },
              { id: 'providers' as const, label: 'محرّكات الذكاء الاصطناعي', icon: Cpu },
              { id: 'glossary' as const, label: 'قاموس اللعبة والسياق', icon: BookOpen },
              { id: 'history' as const, label: 'سجل الحوارات والاختصارات', icon: History }
            ].map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    padding: '10px 12px',
                    borderRadius: '6px',
                    border: active
                      ? '1px solid rgba(255, 176, 32, 0.45)'
                      : '1px solid transparent',
                    background: active ? 'var(--accent-amber-dim)' : 'transparent',
                    color: active ? 'var(--accent-amber)' : 'var(--text-secondary)',
                    fontFamily: 'var(--font-ui)',
                    fontSize: '13px',
                    fontWeight: active ? 700 : 500,
                    cursor: 'pointer',
                    textAlign: 'right'
                  }}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Region Telemetry Readout */}
          <div
            style={{
              padding: '10px',
              borderRadius: '6px',
              background: 'var(--bg-recessed)',
              border: '1px solid var(--border-hairline)',
              fontSize: '11.5px'
            }}
          >
            <div style={{ color: 'var(--text-muted)', marginBottom: '4px' }}>
              منطقة الالتقاط الحالية:
            </div>
            {settings.captureRegion ? (
              <div className="mono-ltr" style={{ color: 'var(--accent-phosphor)', fontSize: '11px' }}>
                {settings.captureRegion.width}×{settings.captureRegion.height} @ (
                {settings.captureRegion.x}, {settings.captureRegion.y})
              </div>
            ) : (
              <div style={{ color: 'var(--text-secondary)' }}>
                تلقائي (أسفل الشاشة 32%)
              </div>
            )}

            {lastCaptureDataUrl && (
              <div style={{ marginTop: '8px' }}>
                <img
                  src={lastCaptureDataUrl}
                  alt="آخر لقطة"
                  style={{
                    width: '100%',
                    maxHeight: '58px',
                    objectFit: 'contain',
                    borderRadius: '4px',
                    border: '1px solid var(--border-hairline)',
                    background: '#000'
                  }}
                />
              </div>
            )}
          </div>
        </aside>

        {/* Active Tab Workspace */}
        <main
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '20px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '20px'
          }}
        >
          {/* TAB 1: STUDIO & LIVE TYPOGRAPHY */}
          {activeTab === 'studio' && (
            <>
              {/* Live Simulated Game Viewport Preview */}
              <section
                style={{
                  borderRadius: '8px',
                  border: '1px solid var(--border-hairline)',
                  background:
                    'radial-gradient(circle at 50% 25%, #232936 0%, #101319 65%, #090b0e 100%)',
                  padding: '18px 22px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px'
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: '12px',
                    color: 'var(--text-muted)'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Sparkles size={14} color="#FFB020" />
                    <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                      معاينة حية لشكل الترجمة فوق اللعبة
                    </span>
                  </div>

                  {overlayState.current && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span className="kbd-badge">
                        {overlayState.current.providerUsed}
                      </span>
                      <span className="kbd-badge">
                        {overlayState.current.latencyMs} ms
                      </span>
                    </div>
                  )}
                </div>

                <div
                  style={{
                    minHeight: '132px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '8px 12px'
                  }}
                >
                  <SubtitleRendererCard
                    appearance={settings.appearance}
                    overlayState={overlayState}
                    isPreviewStage={true}
                  />
                </div>

                {/* Built-in Interactive Sample Scenes */}
                <div
                  style={{
                    borderTop: '1px solid rgba(255,255,255,0.08)',
                    paddingTop: '12px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '8px'
                  }}
                >
                  <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    جرّب جودة الترجمة والخط فوراً بمشهد لعبة تجريبي:
                  </span>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {SAMPLE_SCENES.map((scene) => (
                      <button
                        key={scene.id}
                        type="button"
                        className="hw-btn"
                        style={{ padding: '5px 10px', fontSize: '12px' }}
                        onClick={() => void handleRunSample(scene)}
                      >
                        <Play size={12} color="#FFB020" />
                        <span>{scene.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              {/* Two-Column Controls: Translation Style + Typography Appearance */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
                  gap: '16px'
                }}
              >
                {/* Style & Genre Card */}
                <section
                  style={{
                    background: 'var(--bg-panel)',
                    border: '1px solid var(--border-hairline)',
                    borderRadius: '8px',
                    padding: '16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '14px'
                  }}
                >
                  <h3
                    style={{
                      fontFamily: 'var(--font-heading)',
                      fontSize: '15px',
                      color: 'var(--accent-amber)'
                    }}
                  >
                    أسلوب التعريب ونوع اللعبة
                  </h3>

                  <div>
                    <label
                      style={{
                        display: 'block',
                        fontSize: '12px',
                        color: 'var(--text-secondary)',
                        marginBottom: '6px'
                      }}
                    >
                      أسلوب الصياغة العربية:
                    </label>
                    <select
                      className="hw-select"
                      value={settings.arabicStyle}
                      onChange={(e) =>
                        void patchSettings({
                          arabicStyle: e.target.value as ArabicStyleMode
                        })
                      }
                    >
                      <option value="cinematic_fusha">
                        الفصحى السينمائية الاحترافية (مثل تعريب الألعاب الرسمية AAA)
                      </option>
                      <option value="clear_fusha">
                        الفصحى المبسّطة السريعة (ممتازة للقوائم والمهام السريعة)
                      </option>
                      <option value="moroccan_darija">
                        الدارجة المغربية الواضحة (مكتوبة بحروف عربية مقروءة)
                      </option>
                    </select>
                  </div>

                  <div>
                    <label
                      style={{
                        display: 'block',
                        fontSize: '12px',
                        color: 'var(--text-secondary)',
                        marginBottom: '6px'
                      }}
                    >
                      عالم ونوع اللعبة (لضبط المصطلحات والنبرة):
                    </label>
                    <select
                      className="hw-select"
                      value={settings.gameGenre}
                      onChange={(e) =>
                        void patchSettings({
                          gameGenre: e.target.value as GameGenrePreset
                        })
                      }
                    >
                      <option value="rpg_fantasy">
                        تقمّص أدوار وفانتازيا (RPG / Souls / Witcher)
                      </option>
                      <option value="visual_novel">
                        رواية مرئية / أنمي / حوارات درامية (JRPG / Visual Novel)
                      </option>
                      <option value="action_scifi">
                        أكشن وخيال علمي وتكتيك (Sci-Fi / Cyberpunk / Shooter)
                      </option>
                      <option value="horror_mystery">
                        رعب وغموض وتحقيق (Survival Horror / Mystery)
                      </option>
                      <option value="general">عام (تلقائي لأي لعبة)</option>
                    </select>
                  </div>

                  <div>
                    <label
                      style={{
                        display: 'block',
                        fontSize: '12px',
                        color: 'var(--text-secondary)',
                        marginBottom: '6px'
                      }}
                    >
                      الخط العربي للترجمة:
                    </label>
                    <select
                      className="hw-select"
                      value={settings.appearance.fontFamily}
                      onChange={(e) =>
                        void patchSettings({
                          appearance: {
                            ...settings.appearance,
                            fontFamily: e.target.value as ArabicFontFamily
                          }
                        })
                      }
                    >
                      <option value="ibm_plex">
                        IBM Plex Sans Arabic — عصري فائق الوضوح (مُوصى به)
                      </option>
                      <option value="changa">
                        Changa — خط ألعاب جريء وبارز
                      </option>
                      <option value="readex">
                        Readex Pro — حروف واسعة مريحة جداً للقراءة السريعة
                      </option>
                      <option value="amiri">
                        Amiri — خط روائي كلاسيكي للألعاب التاريخية والفانتازيا
                      </option>
                    </select>
                  </div>
                </section>

                {/* HUD Visual Styler Card */}
                <section
                  style={{
                    background: 'var(--bg-panel)',
                    border: '1px solid var(--border-hairline)',
                    borderRadius: '8px',
                    padding: '16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px'
                  }}
                >
                  <h3
                    style={{
                      fontFamily: 'var(--font-heading)',
                      fontSize: '15px',
                      color: 'var(--accent-amber)'
                    }}
                  >
                    وضوح الكتابة وتصميم شريط اللعبة
                  </h3>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                    <div>
                      <label
                        style={{
                          display: 'block',
                          fontSize: '12px',
                          color: 'var(--text-secondary)',
                          marginBottom: '5px'
                        }}
                      >
                        تصميم الشريط:
                      </label>
                      <select
                        className="hw-select"
                        value={settings.appearance.theme}
                        onChange={(e) =>
                          void patchSettings({
                            appearance: {
                              ...settings.appearance,
                              theme: e.target.value as OverlayTheme
                            }
                          })
                        }
                      >
                        <option value="cinema_box">صندوق سينمائي داكن</option>
                        <option value="pure_outline">نص عائم محدد (بدون خلفية)</option>
                        <option value="rpg_frame">إطار حوار RPG كلاسيكي</option>
                      </select>
                    </div>

                    <div>
                      <label
                        style={{
                          display: 'block',
                          fontSize: '12px',
                          color: 'var(--text-secondary)',
                          marginBottom: '5px'
                        }}
                      >
                        لون الخط:
                      </label>
                      <select
                        className="hw-select"
                        value={settings.appearance.textColor}
                        onChange={(e) =>
                          void patchSettings({
                            appearance: {
                              ...settings.appearance,
                              textColor: e.target.value as SubtitleTextColor
                            }
                          })
                        }
                      >
                        <option value="pure_white">أبيض ناصع</option>
                        <option value="cinema_gold">ذهبي سينمائي</option>
                        <option value="warm_cream">كريمي دافئ مريح للعين</option>
                        <option value="ice_cyan">سماوي جليدي</option>
                      </select>
                    </div>
                  </div>

                  {/* Sliders */}
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: '12px',
                        marginBottom: '4px'
                      }}
                    >
                      <span style={{ color: 'var(--text-secondary)' }}>حجم الخط العربي:</span>
                      <span className="mono-ltr">{settings.appearance.fontSizePx}px</span>
                    </div>
                    <input
                      type="range"
                      min={18}
                      max={48}
                      value={settings.appearance.fontSizePx}
                      onChange={(e) =>
                        void patchSettings({
                          appearance: {
                            ...settings.appearance,
                            fontSizePx: Number(e.target.value)
                          }
                        })
                      }
                      style={{ width: '100%', accentColor: '#FFB020' }}
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: '12px',
                          marginBottom: '4px'
                        }}
                      >
                        <span style={{ color: 'var(--text-secondary)' }}>سُمك التحديد الأسود:</span>
                        <span className="mono-ltr">{settings.appearance.strokeWidthPx}px</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={9}
                        value={settings.appearance.strokeWidthPx}
                        onChange={(e) =>
                          void patchSettings({
                            appearance: {
                              ...settings.appearance,
                              strokeWidthPx: Number(e.target.value)
                            }
                          })
                        }
                        style={{ width: '100%', accentColor: '#FFB020' }}
                      />
                    </div>

                    <div>
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: '12px',
                          marginBottom: '4px'
                        }}
                      >
                        <span style={{ color: 'var(--text-secondary)' }}>عتامة الخلفية:</span>
                        <span className="mono-ltr">
                          {Math.round(settings.appearance.bgOpacity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(settings.appearance.bgOpacity * 100)}
                        onChange={(e) =>
                          void patchSettings({
                            appearance: {
                              ...settings.appearance,
                              bgOpacity: Number(e.target.value) / 100
                            }
                          })
                        }
                        style={{ width: '100%', accentColor: '#FFB020' }}
                      />
                    </div>
                  </div>

                  {/* Checkboxes */}
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '7px',
                      marginTop: '4px',
                      fontSize: '12.5px'
                    }}
                  >
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={settings.appearance.showOriginalText}
                        onChange={(e) =>
                          void patchSettings({
                            appearance: {
                              ...settings.appearance,
                              showOriginalText: e.target.checked
                            }
                          })
                        }
                        style={{ accentColor: '#FFB020' }}
                      />
                      <span>إظهار النص الأصلي بخط صغير أسفل الترجمة العربية</span>
                    </label>

                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={settings.appearance.excludeOverlayFromCapture}
                        onChange={(e) =>
                          void patchSettings({
                            appearance: {
                              ...settings.appearance,
                              excludeOverlayFromCapture: e.target.checked
                            }
                          })
                        }
                        style={{ accentColor: '#FFB020' }}
                      />
                      <span>
                        اختراق بصري ذكي (يسمح بوضع شريط الترجمة فوق النص الأصلي للعبة دون أن يلتقط نفسه)
                      </span>
                    </label>
                  </div>
                </section>
              </div>
            </>
          )}

          {/* TAB 2: AI PROVIDERS & CREDENTIALS */}
          {activeTab === 'providers' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(275px, 1fr))',
                  gap: '10px'
                }}
              >
                {PROVIDER_CARDS.map((card) => {
                  const selected = settings.activeProvider === card.id;
                  return (
                    <div
                      key={card.id}
                      onClick={() => void patchSettings({ activeProvider: card.id })}
                      style={{
                        padding: '13px 14px',
                        borderRadius: '8px',
                        border: selected
                          ? '1.5px solid #FFB020'
                          : '1px solid var(--border-hairline)',
                        background: selected
                          ? 'rgba(255, 176, 32, 0.09)'
                          : 'var(--bg-panel)',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px'
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '6px'
                        }}
                      >
                        <span
                          className="mono-ltr"
                          style={{
                            fontWeight: 700,
                            fontSize: '13px',
                            color: selected ? '#FFB020' : 'var(--text-primary)'
                          }}
                        >
                          {card.title}
                        </span>
                        <span
                          style={{
                            fontSize: '10.5px',
                            padding: '2px 7px',
                            borderRadius: '4px',
                            background: 'rgba(255,255,255,0.07)',
                            color: 'var(--text-secondary)'
                          }}
                        >
                          {card.badge}
                        </span>
                      </div>
                      <p style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                        {card.desc}
                      </p>
                    </div>
                  );
                })}
              </div>

              {/* Active Provider Configuration Box */}
              <section
                style={{
                  background: 'var(--bg-panel)',
                  border: '1px solid var(--border-hairline)',
                  borderRadius: '8px',
                  padding: '18px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '15px', color: '#FFB020' }}>
                    إعدادات المحرّك المختار ({settings.activeProvider})
                  </h3>

                  {settings.activeProvider === 'gemini' && (
                    <a
                      href="https://aistudio.google.com/apikey"
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: '#FFB020', fontSize: '12px', textDecoration: 'underline' }}
                    >
                      احصل على مفتاح Gemini مجاني من Google AI Studio ↗
                    </a>
                  )}
                  {settings.activeProvider === 'groq' && (
                    <a
                      href="https://console.groq.com/keys"
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: '#FFB020', fontSize: '12px', textDecoration: 'underline' }}
                    >
                      احصل على مفتاح Groq مجاني فائق السرعة ↗
                    </a>
                  )}
                </div>

                {settings.activeProvider === 'gemini' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', marginBottom: '5px' }}>
                        مفتاح Gemini API Key:
                      </label>
                      <input
                        type="password"
                        className="hw-input mono-ltr"
                        placeholder="AIzaSy..."
                        value={settings.credentials.geminiApiKey}
                        onChange={(e) =>
                          void patchSettings({
                            credentials: {
                              ...settings.credentials,
                              geminiApiKey: e.target.value
                            }
                          })
                        }
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', marginBottom: '5px' }}>
                        الموديل:
                      </label>
                      <input
                        type="text"
                        className="hw-input mono-ltr"
                        value={settings.credentials.geminiModel}
                        onChange={(e) =>
                          void patchSettings({
                            credentials: {
                              ...settings.credentials,
                              geminiModel: e.target.value
                            }
                          })
                        }
                      />
                    </div>
                  </div>
                )}

                {settings.activeProvider === 'groq' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', marginBottom: '5px' }}>
                        مفتاح Groq API Key:
                      </label>
                      <input
                        type="password"
                        className="hw-input mono-ltr"
                        placeholder="gsk_..."
                        value={settings.credentials.groqApiKey}
                        onChange={(e) =>
                          void patchSettings({
                            credentials: {
                              ...settings.credentials,
                              groqApiKey: e.target.value
                            }
                          })
                        }
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', marginBottom: '5px' }}>
                        الموديل (Vision أو Text):
                      </label>
                      <input
                        type="text"
                        className="hw-input mono-ltr"
                        value={settings.credentials.groqModel}
                        onChange={(e) =>
                          void patchSettings({
                            credentials: {
                              ...settings.credentials,
                              groqModel: e.target.value
                            }
                          })
                        }
                      />
                    </div>
                  </div>
                )}

                {settings.activeProvider === 'openrouter' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', marginBottom: '5px' }}>
                        مفتاح OpenRouter API Key:
                      </label>
                      <input
                        type="password"
                        className="hw-input mono-ltr"
                        placeholder="sk-or-v1-..."
                        value={settings.credentials.openrouterApiKey}
                        onChange={(e) =>
                          void patchSettings({
                            credentials: {
                              ...settings.credentials,
                              openrouterApiKey: e.target.value
                            }
                          })
                        }
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', marginBottom: '5px' }}>
                        الموديل:
                      </label>
                      <input
                        type="text"
                        className="hw-input mono-ltr"
                        value={settings.credentials.openrouterModel}
                        onChange={(e) =>
                          void patchSettings({
                            credentials: {
                              ...settings.credentials,
                              openrouterModel: e.target.value
                            }
                          })
                        }
                      />
                    </div>
                  </div>
                )}

                {settings.activeProvider === 'openai' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', marginBottom: '5px' }}>
                        مفتاح OpenAI API Key:
                      </label>
                      <input
                        type="password"
                        className="hw-input mono-ltr"
                        placeholder="sk-..."
                        value={settings.credentials.openaiApiKey}
                        onChange={(e) =>
                          void patchSettings({
                            credentials: {
                              ...settings.credentials,
                              openaiApiKey: e.target.value
                            }
                          })
                        }
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', marginBottom: '5px' }}>
                        الموديل:
                      </label>
                      <input
                        type="text"
                        className="hw-input mono-ltr"
                        value={settings.credentials.openaiModel}
                        onChange={(e) =>
                          void patchSettings({
                            credentials: {
                              ...settings.credentials,
                              openaiModel: e.target.value
                            }
                          })
                        }
                      />
                    </div>
                  </div>
                )}

                {settings.activeProvider === 'deepseek' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', marginBottom: '5px' }}>
                        مفتاح DeepSeek API Key:
                      </label>
                      <input
                        type="password"
                        className="hw-input mono-ltr"
                        placeholder="sk-..."
                        value={settings.credentials.deepseekApiKey}
                        onChange={(e) =>
                          void patchSettings({
                            credentials: {
                              ...settings.credentials,
                              deepseekApiKey: e.target.value
                            }
                          })
                        }
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', marginBottom: '5px' }}>
                        الموديل:
                      </label>
                      <input
                        type="text"
                        className="hw-input mono-ltr"
                        value={settings.credentials.deepseekModel}
                        onChange={(e) =>
                          void patchSettings({
                            credentials: {
                              ...settings.credentials,
                              deepseekModel: e.target.value
                            }
                          })
                        }
                      />
                    </div>
                  </div>
                )}

                {settings.activeProvider === 'ollama' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', marginBottom: '5px' }}>
                        عنوان خادم Ollama المحلي:
                      </label>
                      <input
                        type="text"
                        className="hw-input mono-ltr"
                        value={settings.credentials.ollamaBaseUrl}
                        onChange={(e) =>
                          void patchSettings({
                            credentials: {
                              ...settings.credentials,
                              ollamaBaseUrl: e.target.value
                            }
                          })
                        }
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', marginBottom: '5px' }}>
                        اسم الموديل المحلي:
                      </label>
                      <input
                        type="text"
                        className="hw-input mono-ltr"
                        value={settings.credentials.ollamaModel}
                        onChange={(e) =>
                          void patchSettings({
                            credentials: {
                              ...settings.credentials,
                              ollamaModel: e.target.value
                            }
                          })
                        }
                      />
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '4px' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={settings.autoFallbackToFree}
                      onChange={(e) =>
                        void patchSettings({ autoFallbackToFree: e.target.checked })
                      }
                      style={{ accentColor: '#FFB020' }}
                    />
                    <span>التحويل التلقائي للوضع السريع المجاني في حال عدم إدخال مفتاح API</span>
                  </label>

                  <button
                    type="button"
                    className="hw-btn hw-btn-amber"
                    disabled={isTestingConn}
                    onClick={() => void handleTestConnection()}
                  >
                    <Zap size={14} />
                    <span>
                      {isTestingConn ? 'جارٍ اختبار الاتصال...' : 'اختبار الاتصال والسرعة الآن'}
                    </span>
                  </button>
                </div>
              </section>
            </div>
          )}

          {/* TAB 3: GLOSSARY & SCENE MEMORY */}
          {activeTab === 'glossary' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <section
                style={{
                  background: 'var(--bg-panel)',
                  border: '1px solid var(--border-hairline)',
                  borderRadius: '8px',
                  padding: '18px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <div>
                    <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '15px', color: '#FFB020' }}>
                      قاموس أسماء الشخصيات ومصطلحات اللعبة
                    </h3>
                    <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                      أضف أسماء الشخصيات أو مصطلحات عالم اللعبة لضمان توحيد تعريبها وضبط التذكير والتأنيث في كل الحوارات.
                    </p>
                  </div>

                  <button
                    type="button"
                    className="hw-btn"
                    onClick={() => void window.qalamApi.clearContextMemory()}
                  >
                    <Trash2 size={14} />
                    <span>مسح ذاكرة المشهد الحالي</span>
                  </button>
                </div>

                <form
                  onSubmit={(e) => void handleAddGlossary(e)}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr 150px auto',
                    gap: '10px',
                    marginBottom: '16px'
                  }}
                >
                  <input
                    type="text"
                    className="hw-input mono-ltr"
                    placeholder="المصطلح الأصلي (مثال: Tarnished)"
                    value={newSourceTerm}
                    onChange={(e) => setNewSourceTerm(e.target.value)}
                  />
                  <input
                    type="text"
                    className="hw-input"
                    placeholder="التعريب المعتمد (مثال: المشوَّه)"
                    value={newTargetTerm}
                    onChange={(e) => setNewTargetTerm(e.target.value)}
                  />
                  <select
                    className="hw-select"
                    value={newGenderHint}
                    onChange={(e) =>
                      setNewGenderHint(e.target.value as 'male' | 'female' | 'neutral')
                    }
                  >
                    <option value="neutral">عام / محايد</option>
                    <option value="male">شخصية مذكر</option>
                    <option value="female">شخصية مؤنث</option>
                  </select>
                  <button type="submit" className="hw-btn hw-btn-amber">
                    <Plus size={15} />
                    <span>إضافة</span>
                  </button>
                </form>

                {settings.glossary.length === 0 ? (
                  <div
                    style={{
                      padding: '20px',
                      textAlign: 'center',
                      color: 'var(--text-muted)',
                      fontSize: '13px',
                      border: '1px dashed var(--border-hairline)',
                      borderRadius: '6px'
                    }}
                  >
                    لا توجد مصطلحات مخصّصة بعد — أضف أسماء أبطال لعبتك المفضلة أعلاه.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {settings.glossary.map((item) => (
                      <div
                        key={item.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '9px 14px',
                          borderRadius: '6px',
                          background: 'var(--bg-recessed)',
                          border: '1px solid var(--border-hairline)'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <span className="mono-ltr" style={{ color: '#FFB020', fontWeight: 600 }}>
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
                          onClick={() =>
                            void patchSettings({
                              glossary: settings.glossary.filter((g) => g.id !== item.id)
                            })
                          }
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--accent-danger)',
                            cursor: 'pointer'
                          }}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 4: DIALOGUE HISTORY & HOTKEYS */}
          {activeTab === 'history' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              {/* Global Hotkeys & Polling Config */}
              <section
                style={{
                  background: 'var(--bg-panel)',
                  border: '1px solid var(--border-hairline)',
                  borderRadius: '8px',
                  padding: '16px'
                }}
              >
                <h3
                  style={{
                    fontFamily: 'var(--font-heading)',
                    fontSize: '15px',
                    color: '#FFB020',
                    marginBottom: '12px'
                  }}
                >
                  اختصارات لوحة المفاتيح الشاملة وسرعة المراقبة
                </h3>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
                    gap: '10px'
                  }}
                >
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      ترجمة فورية:
                    </label>
                    <input
                      type="text"
                      className="hw-input mono-ltr"
                      value={settings.hotkeys.translateOnce}
                      onChange={(e) =>
                        void patchSettings({
                          hotkeys: { ...settings.hotkeys, translateOnce: e.target.value }
                        })
                      }
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      تشغيل/إيقاف المراقبة التلقائية:
                    </label>
                    <input
                      type="text"
                      className="hw-input mono-ltr"
                      value={settings.hotkeys.toggleAutoWatch}
                      onChange={(e) =>
                        void patchSettings({
                          hotkeys: { ...settings.hotkeys, toggleAutoWatch: e.target.value }
                        })
                      }
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      تحديد منطقة الحوار:
                    </label>
                    <input
                      type="text"
                      className="hw-input mono-ltr"
                      value={settings.hotkeys.selectRegion}
                      onChange={(e) =>
                        void patchSettings({
                          hotkeys: { ...settings.hotkeys, selectRegion: e.target.value }
                        })
                      }
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      فك/قفل تحريك الشريط:
                    </label>
                    <input
                      type="text"
                      className="hw-input mono-ltr"
                      value={settings.hotkeys.toggleOverlayLock}
                      onChange={(e) =>
                        void patchSettings({
                          hotkeys: { ...settings.hotkeys, toggleOverlayLock: e.target.value }
                        })
                      }
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                      فحص التغيّر التلقائي (ms):
                    </label>
                    <input
                      type="number"
                      min={250}
                      max={3000}
                      step={50}
                      className="hw-input mono-ltr"
                      value={settings.watchIntervalMs}
                      onChange={(e) =>
                        void patchSettings({
                          watchIntervalMs: Math.max(250, Number(e.target.value))
                        })
                      }
                    />
                  </div>
                </div>
              </section>

              {/* Dialogue Log */}
              <section
                style={{
                  background: 'var(--bg-panel)',
                  border: '1px solid var(--border-hairline)',
                  borderRadius: '8px',
                  padding: '16px'
                }}
              >
                <h3
                  style={{
                    fontFamily: 'var(--font-heading)',
                    fontSize: '15px',
                    color: '#FFB020',
                    marginBottom: '12px'
                  }}
                >
                  سجل الحوارات المترجمة ({history.length})
                </h3>

                {history.length === 0 ? (
                  <div
                    style={{
                      padding: '24px',
                      textAlign: 'center',
                      color: 'var(--text-muted)',
                      fontSize: '13px'
                    }}
                  >
                    لم يتم تسجيل أي حوار بعد — اضغط Alt+Q أثناء اللعب أو شغّل مشهداً تجريبياً من تبويب المعاينة.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    {history.map((item) => (
                      <div
                        key={item.id}
                        style={{
                          padding: '12px 14px',
                          borderRadius: '6px',
                          background: 'var(--bg-recessed)',
                          border: '1px solid var(--border-hairline)',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          gap: '12px'
                        }}
                      >
                        <div style={{ flex: 1 }}>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              marginBottom: '4px'
                            }}
                          >
                            {item.speaker && (
                              <span
                                style={{
                                  color: '#FFB020',
                                  fontWeight: 700,
                                  fontSize: '13px'
                                }}
                              >
                                <bdi dir="rtl">{item.speaker}</bdi>
                              </span>
                            )}
                            <span className="kbd-badge">{item.providerUsed}</span>
                            <span className="kbd-badge">{item.latencyMs}ms</span>
                          </div>
                          <div
                            style={{
                              fontSize: '15.5px',
                              fontWeight: 600,
                              lineHeight: 1.65,
                              color: '#FFFFFF'
                            }}
                          >
                            <bdi dir="rtl">{item.arabicFormatted}</bdi>
                          </div>
                          {item.originalText && (
                            <div
                              dir="ltr"
                              style={{
                                marginTop: '4px',
                                fontSize: '12px',
                                color: 'var(--text-muted)'
                              }}
                            >
                              {item.originalText}
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          className="hw-btn"
                          style={{ padding: '6px 9px' }}
                          onClick={() => handleCopy(item.id, item.arabicRaw)}
                        >
                          {copiedId === item.id ? (
                            <Check size={14} color="#34D399" />
                          ) : (
                            <Copy size={14} />
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
