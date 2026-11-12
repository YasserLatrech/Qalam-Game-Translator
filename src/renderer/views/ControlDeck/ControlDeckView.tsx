import React, { useEffect, useRef, useState } from 'react';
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
  Minus,
  Play,
  Plus,
  Radio,
  Settings2,
  Square,
  Trash2,
  Unlock,
  Volume2,
  VolumeX,
  X,
  Zap
} from 'lucide-react';
import { SubtitleRendererCard } from '../../components/SubtitleRendererCard';
import type {
  AiProviderId,
  AppSettings,
  ArabicFontFamily,
  ArabicStyleMode,
  ArabicVoiceId,
  GameGenrePreset,
  OverlayTheme,
  RuntimeSnapshot,
  SampleSceneInput,
  SourceOcrLanguage,
  SubtitleTextColor,
  VoiceAudioPayload
} from '../../../shared/types';

interface ControlDeckViewProps {
  snapshot: RuntimeSnapshot;
}

type AdvancedModalTab = 'providers' | 'glossary' | 'history';

const SAMPLE_SCENES: SampleSceneInput[] = [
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

const ARABIC_VOICES: Array<{
  id: ArabicVoiceId;
  label: string;
}> = [
  {
    id: 'ar-JO-SanaNeural',
    label: 'سَناء ستوديو HD — صوت روائي دافئ وحنون وسريع جداً (مُوصى به)'
  },
  {
    id: 'ar-BH-LailaNeural',
    label: 'ليلى المخملية HD — نبرة أنثوية هادئة وفائقة النعومة'
  },
  {
    id: 'ar-LB-LaylaNeural',
    label: 'ليلى روائي HD — أداء تمثيلي عذب ودافئ (للقصص)'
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
    id: 'ar-SA-ZariyahNeural',
    label: 'زارية HD — صوت عربي فصيح ودافئ'
  },
  {
    id: 'ar-EG-SalmaNeural',
    label: 'سلمى HD — نبرة سينمائية ناعمة وهادئة'
  },
  {
    id: 'ar-AE-FatimaNeural',
    label: 'فاطمة HD — نبرة عربية صافية وهادئة'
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

const PROVIDER_CARDS: Array<{
  id: AiProviderId;
  title: string;
  badge: string;
  desc: string;
}> = [
  {
    id: 'open_gpt',
    title: 'المحرّك الذكي السريع (Open Keys)',
    badge: 'أقل من ثانية',
    desc: 'تعريب ألعاب سينمائي طبيعي 100% بسرعة فائقة (~0.7 ثانية) عبر Gemini 2.5 Flash و GPT-4.1 mini بمفاتيحك المفتوحة تلقائياً.'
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
    title: 'Ollama محلي (Offline)',
    badge: 'بدون إنترنت',
    desc: 'تشغيل محلي على جهازك عبر gemma3 أو qwen2.5vl.'
  },
  {
    id: 'quick_free',
    title: 'ترجمة فورية خفيفة',
    badge: 'طوارئ',
    desc: 'ترجمة سريعة خفيفة بدون ذكاء سياقي عند ضعف الاتصال.'
  }
];

export const ControlDeckView: React.FC<ControlDeckViewProps> = ({ snapshot }) => {
  const {
    settings,
    isAutoWatching,
    overlayState,
    history,
    lastCaptureDataUrl,
    openGptStatus
  } = snapshot;

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [advancedTab, setAdvancedTab] = useState<AdvancedModalTab>('providers');
  const [sampleIdx, setSampleIdx] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPreviewingVoice, setIsPreviewingVoice] = useState(false);
  const [isTestingConn, setIsTestingConn] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<{
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Glossary form state
  const [newSourceTerm, setNewSourceTerm] = useState('');
  const [newTargetTerm, setNewTargetTerm] = useState('');
  const [newGenderHint, setNewGenderHint] = useState<'male' | 'female' | 'neutral'>(
    'neutral'
  );

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioQueueRef = useRef<VoiceAudioPayload[]>([]);

  // Studio-Mastered HTML5 + WebAudio Playback (Warmth Shelf + Silk De-Esser + Gapless Clause Streaming)
  useEffect(() => {
    let audioCtx: AudioContext | null = null;
    let masteringInput: BiquadFilterNode | null = null;
    let currentSourceNode: MediaElementAudioSourceNode | null = null;

    const ensureStudioMasteringInput = (): {
      ctx: AudioContext;
      input: BiquadFilterNode;
    } | null => {
      try {
        if (!audioCtx) {
          const Ctx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext })
              .webkitAudioContext;
          if (!Ctx) return null;
          audioCtx = new Ctx();

          // +2.2dB gentle chest warmth at 190Hz
          const warmth = audioCtx.createBiquadFilter();
          warmth.type = 'lowshelf';
          warmth.frequency.value = 190;
          warmth.gain.value = 2.2;

          // -2.5dB silk de-esser at 5.8kHz to remove digital sibilance on 'س/ص/ش'
          const deEsser = audioCtx.createBiquadFilter();
          deEsser.type = 'peaking';
          deEsser.frequency.value = 5800;
          deEsser.Q.value = 1.25;
          deEsser.gain.value = -2.5;

          // Smooth 11.5kHz studio ribbon rolloff
          const silkTop = audioCtx.createBiquadFilter();
          silkTop.type = 'lowpass';
          silkTop.frequency.value = 11500;
          silkTop.Q.value = 0.7;

          warmth.connect(deEsser);
          deEsser.connect(silkTop);
          silkTop.connect(audioCtx.destination);
          masteringInput = warmth;
        }
        if (audioCtx.state === 'suspended') {
          void audioCtx.resume().catch(() => undefined);
        }
        return masteringInput ? { ctx: audioCtx, input: masteringInput } : null;
      } catch {
        return null;
      }
    };

    const disconnectCurrentSource = () => {
      if (currentSourceNode) {
        try {
          currentSourceNode.disconnect();
        } catch {
          // ignore
        }
        currentSourceNode = null;
      }
    };

    const stopCurrentAudio = () => {
      audioQueueRef.current = [];
      const prev = audioRef.current;
      if (prev) {
        audioRef.current = null;
        if (!prev.paused && prev.volume > 0.05) {
          prev.volume = Math.max(0, prev.volume * 0.25);
          const nodeToFree = currentSourceNode;
          currentSourceNode = null;
          setTimeout(() => {
            prev.pause();
            prev.src = '';
            try {
              nodeToFree?.disconnect();
            } catch {
              // ignore
            }
          }, 28);
        } else {
          prev.pause();
          prev.src = '';
          disconnectCurrentSource();
        }
      } else {
        disconnectCurrentSource();
      }
      setIsSpeaking(false);
    };

    const playSinglePayload = (payload: VoiceAudioPayload) => {
      disconnectCurrentSource();
      const mime = payload.mimeType ?? 'audio/mpeg';
      const audio = new Audio(`data:${mime};base64,${payload.audioBase64}`);
      audio.volume = Math.max(0, Math.min(1, payload.volume));

      const chain = ensureStudioMasteringInput();
      if (chain) {
        try {
          currentSourceNode = chain.ctx.createMediaElementSource(audio);
          currentSourceNode.connect(chain.input);
        } catch {
          currentSourceNode = null;
        }
      }

      audioRef.current = audio;
      setIsSpeaking(true);

      const playNextOrFinish = () => {
        if (audioRef.current !== audio) return;
        disconnectCurrentSource();
        const nextQueued = audioQueueRef.current.shift();
        if (nextQueued) {
          playSinglePayload(nextQueued);
        } else {
          audioRef.current = null;
          setIsSpeaking(false);
        }
      };

      audio.onended = playNextOrFinish;
      audio.onerror = playNextOrFinish;

      void audio.play().catch(() => {
        playNextOrFinish();
      });
    };

    const unsubSpeak = window.qalamApi.onVoiceAudio((payload) => {
      if (payload.append && audioRef.current && !audioRef.current.paused) {
        audioQueueRef.current.push(payload);
        return;
      }
      stopCurrentAudio();
      playSinglePayload(payload);
    });

    const unsubStop = window.qalamApi.onVoiceStop(() => {
      stopCurrentAudio();
    });

    return () => {
      unsubSpeak();
      unsubStop();
      stopCurrentAudio();
      if (audioCtx) {
        void audioCtx.close().catch(() => undefined);
        audioCtx = null;
      }
    };
  }, []);

  // Close Advanced Modal on Escape
  useEffect(() => {
    if (!advancedOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAdvancedOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [advancedOpen]);

  const patchSettings = async (patch: Partial<AppSettings>) => {
    const res = await window.qalamApi.updateSettings(patch);
    if (!res.success) {
      setStatusBanner({ kind: 'err', text: res.error.message });
    }
  };

  const adjustUiZoom = (delta: number) => {
    const current = settings.appearance.uiZoom ?? 1.25;
    const next = Math.round(Math.max(0.9, Math.min(1.6, current + delta)) * 100) / 100;
    void patchSettings({
      appearance: {
        ...settings.appearance,
        uiZoom: next
      }
    });
  };

  const resetUiZoom = () => {
    void patchSettings({
      appearance: {
        ...settings.appearance,
        uiZoom: 1.25
      }
    });
  };

  const adjustSubtitleFontSize = (delta: number) => {
    const next = Math.max(20, Math.min(58, settings.appearance.fontSizePx + delta));
    void patchSettings({
      appearance: {
        ...settings.appearance,
        fontSizePx: next
      }
    });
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
        text: 'لم يظهر نص حوار واضح في المنطقة المحددة — افتح اللعبة واضغط Alt+R لتحديد صندوق الحوار.'
      });
      return;
    }
    setStatusBanner({
      kind: 'ok',
      text: `تمت الترجمة (${res.data.latencyMs}ms): «${res.data.arabicRaw.slice(0, 80)}»`
    });
  };

  const handleCycleSample = async () => {
    setStatusBanner(null);
    const scene = SAMPLE_SCENES[sampleIdx % SAMPLE_SCENES.length];
    setSampleIdx((prev) => prev + 1);
    const res = await window.qalamApi.runSampleScene(scene);
    if (!res.success) {
      setStatusBanner({ kind: 'err', text: res.error.message });
    }
  };

  const handlePreviewOrStopVoice = async () => {
    if (isSpeaking) {
      await window.qalamApi.stopVoice();
      return;
    }
    setIsPreviewingVoice(true);
    const sampleText =
      overlayState.current?.arabicSpoken?.trim() ||
      overlayState.current?.arabicRaw?.trim();
    const res = await window.qalamApi.previewVoice(sampleText || undefined);
    setIsPreviewingVoice(false);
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
        text: `الاتصال ممتاز (${res.data.latencyMs}ms) — «${res.data.sampleArabic}»`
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

  const uiZoom = Math.max(0.9, Math.min(1.6, settings.appearance.uiZoom ?? 1.25));
  const zoomPercent = Math.round(uiZoom * 100);

  return (
    <div
      dir="rtl"
      style={{
        zoom: uiZoom,
        width: `${100 / uiZoom}vw`,
        height: `${100 / uiZoom}vh`,
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--bg-canvas)',
        color: 'var(--text-primary)',
        overflow: 'hidden'
      }}
    >
      {/* CLEAN MINIMAL HEADER BAR */}
      <header
        style={{
          height: '64px',
          minHeight: '64px',
          padding: '0 28px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-canvas)'
        }}
      >
        {/* Right: Calm Brand Identity + Live Status */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '9px',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-strong)',
              color: 'var(--text-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontFamily: 'var(--font-heading)',
              fontWeight: 700,
              fontSize: '19px'
            }}
          >
            ق
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span
              style={{
                fontFamily: 'var(--font-heading)',
                fontSize: '19px',
                fontWeight: 700
              }}
            >
              قَلَم
            </span>

            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                padding: '4px 11px',
                borderRadius: '999px',
                fontSize: '13.5px',
                fontWeight: 600,
                background: isAutoWatching
                  ? 'var(--accent-live-soft)'
                  : 'rgba(255, 255, 255, 0.05)',
                color: isAutoWatching ? 'var(--accent-live)' : 'var(--text-secondary)',
                border: `1px solid ${
                  isAutoWatching
                    ? 'rgba(52, 211, 153, 0.32)'
                    : 'rgba(255, 255, 255, 0.08)'
                }`
              }}
            >
              {isAutoWatching && (
                <span
                  className="live-dot"
                  style={{ background: 'var(--accent-live)' }}
                />
              )}
              <span>{isAutoWatching ? 'المراقبة التلقائية شغّالة' : 'جاهز للترجمة'}</span>
            </span>
          </div>
        </div>

        {/* Left: UI Zoom Control + Advanced Settings */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {/* UI Zoom Stepper */}
          <div
            title="تكبير أو تصغير واجهة البرنامج"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              borderRadius: 'var(--radius-control)',
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-surface)',
              padding: '2px'
            }}
          >
            <button
              type="button"
              className="ag-btn ag-btn-ghost"
              style={{ padding: '5px 10px' }}
              onClick={() => adjustUiZoom(-0.1)}
              aria-label="تصغير الواجهة"
            >
              <Minus size={15} />
            </button>
            <button
              type="button"
              onClick={resetUiZoom}
              className="mono-ltr"
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-secondary)',
                fontSize: '13px',
                fontWeight: 600,
                padding: '0 8px',
                cursor: 'pointer'
              }}
              title="إعادة التكبير الافتراضي (125%)"
            >
              {zoomPercent}%
            </button>
            <button
              type="button"
              className="ag-btn ag-btn-ghost"
              style={{ padding: '5px 10px' }}
              onClick={() => adjustUiZoom(0.1)}
              aria-label="تكبير الواجهة"
            >
              <Plus size={15} />
            </button>
          </div>

          <button
            type="button"
            className="ag-btn"
            onClick={() => setAdvancedOpen(true)}
          >
            <Settings2 size={17} />
            <span>الإعدادات المتقدمة</span>
          </button>
        </div>
      </header>

      {/* Subtle Dismissible Status Toast */}
      {statusBanner && (
        <div
          style={{
            padding: '10px 28px',
            background:
              statusBanner.kind === 'ok'
                ? 'rgba(52, 211, 153, 0.11)'
                : 'rgba(248, 113, 113, 0.13)',
            borderBottom: `1px solid ${
              statusBanner.kind === 'ok'
                ? 'rgba(52, 211, 153, 0.3)'
                : 'rgba(248, 113, 113, 0.35)'
            }`,
            color: statusBanner.kind === 'ok' ? '#6EE7B7' : '#FCA5A5',
            fontSize: '14.5px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}
        >
          <bdi dir="auto">{statusBanner.text}</bdi>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="ag-btn ag-btn-ghost"
            style={{ padding: '2px 8px', color: 'inherit' }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* CENTERED CALM SINGLE-PAGE WORKSPACE */}
      <main
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '26px 28px 36px'
        }}
      >
        <div
          style={{
            maxWidth: '860px',
            margin: '0 auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '18px'
          }}
        >
          {/* CARD 1: QUICK START & GAME CONTROLS */}
          <section className="ag-card" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '10px'
              }}
            >
              <div>
                <h2
                  style={{
                    fontFamily: 'var(--font-heading)',
                    fontSize: '18.5px',
                    fontWeight: 700,
                    marginBottom: '2px'
                  }}
                >
                  التحكم السريع
                </h2>
                <p style={{ fontSize: '14.5px', color: 'var(--text-secondary)' }}>
                  حدّد مكان حوار اللعبة مرّة واحدة، وستظهر الترجمة وتُقرأ تلقائياً أثناء اللعب.
                </p>
              </div>

              {settings.captureRegion && (
                <span
                  className="mono-ltr"
                  style={{
                    fontSize: '12.5px',
                    padding: '4px 10px',
                    borderRadius: '8px',
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-secondary)'
                  }}
                >
                  {settings.captureRegion.width} × {settings.captureRegion.height} px
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="ag-btn ag-btn-primary"
                onClick={() => void window.qalamApi.openRegionSelector()}
              >
                <Crosshair size={18} />
                <span>حدّد مكان الحوار في اللعبة</span>
                <span className="kbd-badge">{settings.hotkeys.selectRegion}</span>
              </button>

              <button
                type="button"
                className="ag-btn"
                onClick={() => void handleTranslateNow()}
              >
                <Zap size={17} />
                <span>ترجم الآن</span>
                <span className="kbd-badge">{settings.hotkeys.translateOnce}</span>
              </button>

              <button
                type="button"
                className={`ag-btn ${isAutoWatching ? 'ag-btn-live' : ''}`}
                onClick={() => void window.qalamApi.toggleAutoWatch()}
              >
                <Radio size={17} />
                <span>{isAutoWatching ? 'إيقاف المراقبة' : 'مراقبة تلقائية'}</span>
                <span className="kbd-badge">{settings.hotkeys.toggleAutoWatch}</span>
              </button>

              <button
                type="button"
                className="ag-btn"
                onClick={() => void window.qalamApi.toggleOverlayLock()}
                title="فتح قفل الشريط لتحريكه بالماوس فوق اللعبة"
              >
                {settings.overlayLocked ? <Lock size={16} /> : <Unlock size={16} color="#E5B567" />}
                <span>{settings.overlayLocked ? 'تحريك الشريط' : 'تثبيت الشريط'}</span>
                <span className="kbd-badge">{settings.hotkeys.toggleOverlayLock}</span>
              </button>

              <button
                type="button"
                className="ag-btn"
                onClick={() => void window.qalamApi.toggleOverlayVisibility()}
                title="إظهار أو إخفاء شريط الترجمة"
              >
                {settings.overlayVisible ? <Eye size={16} /> : <EyeOff size={16} />}
                <span className="kbd-badge">{settings.hotkeys.toggleOverlayVisible}</span>
              </button>
            </div>
          </section>

          {/* CARD 2: FEMININE ARABIC VOICE (TTS) */}
          <section className="ag-card" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '12px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.voice.enabled}
                  className={`ag-switch ${settings.voice.enabled ? 'checked' : ''}`}
                  onClick={() =>
                    void patchSettings({
                      voice: {
                        ...settings.voice,
                        enabled: !settings.voice.enabled
                      }
                    })
                  }
                >
                  <span className="ag-switch-thumb" />
                </button>

                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <h2
                      style={{
                        fontFamily: 'var(--font-heading)',
                        fontSize: '18px',
                        fontWeight: 700
                      }}
                    >
                      القراءة الصوتية بالعربية
                    </h2>
                    <span className="kbd-badge">{settings.hotkeys.toggleVoice}</span>
                  </div>
                  <p style={{ fontSize: '14px', color: 'var(--text-secondary)' }}>
                    قراءة الترجمة تلقائياً بصوت نسائي عربي طبيعي وواضح.
                  </p>
                </div>
              </div>

              <button
                type="button"
                className={`ag-btn ${isSpeaking ? 'ag-btn-live' : ''}`}
                disabled={isPreviewingVoice}
                onClick={() => void handlePreviewOrStopVoice()}
              >
                {isSpeaking ? (
                  <>
                    <Square size={15} />
                    <span>إيقاف الصوت</span>
                  </>
                ) : settings.voice.enabled ? (
                  <>
                    <Volume2 size={17} />
                    <span>{isPreviewingVoice ? 'جارٍ التحضير...' : 'سمّعني الصوت'}</span>
                  </>
                ) : (
                  <>
                    <VolumeX size={17} />
                    <span>تجربة الصوت</span>
                  </>
                )}
              </button>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1.35fr 1fr',
                gap: '18px',
                alignItems: 'end'
              }}
            >
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '14px',
                    color: 'var(--text-secondary)',
                    marginBottom: '7px'
                  }}
                >
                  الصوت النسائي:
                </label>
                <select
                  className="ag-select"
                  value={settings.voice.voiceId}
                  onChange={(e) =>
                    void patchSettings({
                      voice: {
                        ...settings.voice,
                        voiceId: e.target.value as ArabicVoiceId
                      }
                    })
                  }
                >
                  {ARABIC_VOICES.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '13.5px',
                      marginBottom: '8px'
                    }}
                  >
                    <span style={{ color: 'var(--text-secondary)' }}>مستوى الصوت</span>
                    <span className="mono-ltr">{Math.round(settings.voice.volume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    className="ag-range"
                    min={10}
                    max={100}
                    value={Math.round(settings.voice.volume * 100)}
                    onChange={(e) =>
                      void patchSettings({
                        voice: {
                          ...settings.voice,
                          volume: Number(e.target.value) / 100
                        }
                      })
                    }
                  />
                </div>

                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '13.5px',
                      marginBottom: '8px'
                    }}
                  >
                    <span style={{ color: 'var(--text-secondary)' }}>سرعة القراءة</span>
                    <span className="mono-ltr">{settings.voice.rate.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    className="ag-range"
                    min={80}
                    max={135}
                    value={Math.round(settings.voice.rate * 100)}
                    onChange={(e) =>
                      void patchSettings({
                        voice: {
                          ...settings.voice,
                          rate: Number(e.target.value) / 100
                        }
                      })
                    }
                  />
                </div>
              </div>
            </div>
          </section>

          {/* CARD 3: SUBTITLE PREVIEW, FONT SIZE & STYLE */}
          <section className="ag-card" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '10px'
              }}
            >
              <h2
                style={{
                  fontFamily: 'var(--font-heading)',
                  fontSize: '18px',
                  fontWeight: 700
                }}
              >
                معاينة الترجمة وحجم الخط
              </h2>

              <button
                type="button"
                className="ag-btn"
                style={{ padding: '8px 14px', fontSize: '14px' }}
                onClick={() => void handleCycleSample()}
              >
                <Play size={15} />
                <span>جرّب جملة تجريبية</span>
              </button>
            </div>

            {/* Clean Dark Subtitle Preview Stage */}
            <div
              style={{
                borderRadius: '12px',
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-input)',
                minHeight: '148px',
                padding: '18px 20px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <SubtitleRendererCard
                appearance={settings.appearance}
                overlayState={overlayState}
                isPreviewStage={true}
              />
            </div>

            {/* Big Easy Font Size Control */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '16px',
                padding: '12px 16px',
                borderRadius: 'var(--radius-control)',
                background: 'var(--bg-input)',
                border: '1px solid var(--border-subtle)'
              }}
            >
              <span style={{ fontSize: '15px', fontWeight: 600, whiteSpace: 'nowrap' }}>
                حجم خط الترجمة:
              </span>

              <button
                type="button"
                className="ag-btn"
                style={{ padding: '6px 12px' }}
                onClick={() => adjustSubtitleFontSize(-2)}
                aria-label="تصغير خط الترجمة"
              >
                <Minus size={16} />
              </button>

              <input
                type="range"
                className="ag-range"
                min={20}
                max={58}
                value={settings.appearance.fontSizePx}
                onChange={(e) =>
                  void patchSettings({
                    appearance: {
                      ...settings.appearance,
                      fontSizePx: Number(e.target.value)
                    }
                  })
                }
              />

              <button
                type="button"
                className="ag-btn"
                style={{ padding: '6px 12px' }}
                onClick={() => adjustSubtitleFontSize(2)}
                aria-label="تكبير خط الترجمة"
              >
                <Plus size={16} />
              </button>

              <span
                className="mono-ltr"
                style={{
                  minWidth: '54px',
                  textAlign: 'center',
                  fontSize: '15px',
                  fontWeight: 700
                }}
              >
                {settings.appearance.fontSizePx}px
              </span>
            </div>

            {/* Clean Arabic Style Segmented Switcher */}
            <div>
              <label
                style={{
                  display: 'block',
                  fontSize: '14px',
                  color: 'var(--text-secondary)',
                  marginBottom: '8px'
                }}
              >
                أسلوب الصياغة العربية:
              </label>
              <div className="ag-segmented">
                {(
                  [
                    { id: 'cinematic_fusha', label: 'فصحى سينمائية' },
                    { id: 'moroccan_darija', label: 'دارجة مغربية' },
                    { id: 'clear_fusha', label: 'فصحى مبسّطة' }
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    className={`ag-segment-btn ${
                      settings.arabicStyle === mode.id ? 'active' : ''
                    }`}
                    onClick={() =>
                      void patchSettings({ arabicStyle: mode.id as ArabicStyleMode })
                    }
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Clean 3-Column Row: Font, Text Color, Box Style */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                gap: '14px'
              }}
            >
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '13.5px',
                    color: 'var(--text-secondary)',
                    marginBottom: '6px'
                  }}
                >
                  نوع الخط:
                </label>
                <select
                  className="ag-select"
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
                  <option value="ibm_plex">IBM Plex Sans — واضح وعصري</option>
                  <option value="readex">Readex Pro — مريح وكبير</option>
                  <option value="changa">Changa — خط ألعاب بارز</option>
                  <option value="amiri">Amiri — روائي كلاسيكي</option>
                </select>
              </div>

              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '13.5px',
                    color: 'var(--text-secondary)',
                    marginBottom: '6px'
                  }}
                >
                  لون النص:
                </label>
                <select
                  className="ag-select"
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
                  <option value="warm_cream">كريمي مريح للعين</option>
                  <option value="ice_cyan">سماوي هادئ</option>
                </select>
              </div>

              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '13.5px',
                    color: 'var(--text-secondary)',
                    marginBottom: '6px'
                  }}
                >
                  خلفية الشريط:
                </label>
                <select
                  className="ag-select"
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
                  <option value="pure_outline">نص شفاف محدد (بدون خلفية)</option>
                  <option value="rpg_frame">إطار RPG كلاسيكي</option>
                </select>
              </div>
            </div>
          </section>

          {/* Subtle Footer Status Line */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '2px 6px',
              fontSize: '13.5px',
              color: 'var(--text-muted)'
            }}
          >
            <span>
              المحرّك النشط:{' '}
              <bdi dir="auto" style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                {settings.activeProvider === 'open_gpt'
                  ? openGptStatus?.activeTierLabel ?? 'GPT الذكي المفتوح'
                  : settings.activeProvider === 'gemini' &&
                      !settings.credentials.geminiApiKey.trim()
                    ? openGptStatus?.activeTierLabel ?? 'GPT الذكي المفتوح'
                    : settings.activeProvider}
              </bdi>
            </span>

            <button
              type="button"
              onClick={() => {
                setAdvancedTab('providers');
                setAdvancedOpen(true);
              }}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-secondary)',
                fontSize: '13.5px',
                cursor: 'pointer',
                textDecoration: 'underline'
              }}
            >
              إعداد مفتاح ذكاء اصطناعي أو قاموس الأسماء
            </button>
          </div>
        </div>
      </main>

      {/* CLEAN ADVANCED SETTINGS MODAL */}
      {advancedOpen && (
        <div
          onClick={() => setAdvancedOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 50,
            background: 'rgba(0, 0, 0, 0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '24px'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '780px',
              maxHeight: '86vh',
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-strong)',
              borderRadius: '16px',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.65)'
            }}
          >
            {/* Modal Header */}
            <div
              style={{
                padding: '18px 24px',
                borderBottom: '1px solid var(--border-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between'
              }}
            >
              <h3
                style={{
                  fontFamily: 'var(--font-heading)',
                  fontSize: '18px',
                  fontWeight: 700
                }}
              >
                الإعدادات المتقدمة
              </h3>
              <button
                type="button"
                className="ag-btn ag-btn-ghost"
                onClick={() => setAdvancedOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Segmented Tabs */}
            <div style={{ padding: '14px 24px 0' }}>
              <div className="ag-segmented">
                <button
                  type="button"
                  className={`ag-segment-btn ${advancedTab === 'providers' ? 'active' : ''}`}
                  onClick={() => setAdvancedTab('providers')}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                    <Cpu size={15} />
                    <span>محرّك الذكاء الاصطناعي</span>
                  </span>
                </button>
                <button
                  type="button"
                  className={`ag-segment-btn ${advancedTab === 'glossary' ? 'active' : ''}`}
                  onClick={() => setAdvancedTab('glossary')}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                    <BookOpen size={15} />
                    <span>قاموس الأسماء</span>
                  </span>
                </button>
                <button
                  type="button"
                  className={`ag-segment-btn ${advancedTab === 'history' ? 'active' : ''}`}
                  onClick={() => setAdvancedTab('history')}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                    <History size={15} />
                    <span>السجل والاختصارات</span>
                  </span>
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div
              style={{
                flex: 1,
                overflowY: 'auto',
                padding: '20px 24px 24px',
                display: 'flex',
                flexDirection: 'column',
                gap: '18px'
              }}
            >
              {/* TAB 1: AI PROVIDERS & LANGUAGE */}
              {advancedTab === 'providers' && (
                <>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: '12px'
                    }}
                  >
                    <div>
                      <label
                        style={{
                          display: 'block',
                          fontSize: '13.5px',
                          color: 'var(--text-secondary)',
                          marginBottom: '6px'
                        }}
                      >
                        لغة نص اللعبة الأصلي:
                      </label>
                      <select
                        className="ag-select"
                        value={settings.sourceLanguage}
                        onChange={(e) =>
                          void patchSettings({
                            sourceLanguage: e.target.value as SourceOcrLanguage
                          })
                        }
                      >
                        <option value="auto">تلقائي (English / Français)</option>
                        <option value="en-US">الإنجليزية (English)</option>
                        <option value="fr-FR">الفرنسية (Français)</option>
                      </select>
                    </div>

                    <div>
                      <label
                        style={{
                          display: 'block',
                          fontSize: '13.5px',
                          color: 'var(--text-secondary)',
                          marginBottom: '6px'
                        }}
                      >
                        نوع وعالم اللعبة:
                      </label>
                      <select
                        className="ag-select"
                        value={settings.gameGenre}
                        onChange={(e) =>
                          void patchSettings({
                            gameGenre: e.target.value as GameGenrePreset
                          })
                        }
                      >
                        <option value="rpg_fantasy">فانتازيا وتقمّص أدوار (RPG)</option>
                        <option value="visual_novel">رواية مرئية / أنمي / دراما</option>
                        <option value="action_scifi">أكشن وخيال علمي</option>
                        <option value="horror_mystery">رعب وغموض</option>
                        <option value="general">عام (لأي لعبة)</option>
                      </select>
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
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
                            borderRadius: '10px',
                            border: selected
                              ? '1.5px solid var(--text-primary)'
                              : '1px solid var(--border-subtle)',
                            background: selected ? 'var(--bg-elevated)' : 'var(--bg-input)',
                            cursor: 'pointer',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '5px'
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: '6px'
                            }}
                          >
                            <bdi
                              dir="auto"
                              style={{ fontWeight: 700, fontSize: '14px' }}
                            >
                              {card.title}
                            </bdi>
                            <span
                              style={{
                                fontSize: '11.5px',
                                padding: '2px 7px',
                                borderRadius: '6px',
                                background: 'rgba(255,255,255,0.07)',
                                color: 'var(--text-secondary)'
                              }}
                            >
                              {card.badge}
                            </span>
                          </div>
                          <p style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                            {card.desc}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  {settings.activeProvider !== 'quick_free' && (
                    <div
                      style={{
                        padding: '16px',
                        borderRadius: '12px',
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border-subtle)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '12px'
                      }}
                    >
                      {settings.activeProvider === 'open_gpt' && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                          <div
                            style={{
                              padding: '10px 14px',
                              borderRadius: '8px',
                              background: 'rgba(52, 211, 153, 0.08)',
                              border: '1px solid rgba(52, 211, 153, 0.25)',
                              fontSize: '13.5px',
                              color: 'var(--text-primary)',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              flexWrap: 'wrap',
                              gap: '8px'
                            }}
                          >
                            <span>
                              الحالة الحالية:{' '}
                              <strong style={{ color: '#6EE7B7' }}>
                                {openGptStatus?.activeTierLabel ?? 'Open GPT نشط تلقائياً'}
                              </strong>
                            </span>
                            <span style={{ fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                              يكتشف مفاتيحك المفتوحة تلقائياً أو يعمل بدون إعداد
                            </span>
                          </div>

                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                            <div>
                              <label style={{ display: 'block', fontSize: '13px', marginBottom: '5px', color: 'var(--text-secondary)' }}>
                                موديل GPT المفضّل (عبر OpenRouter):
                              </label>
                              <input
                                type="text"
                                className="ag-input mono-ltr"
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
                            <div>
                              <label style={{ display: 'block', fontSize: '13px', marginBottom: '5px', color: 'var(--text-secondary)' }}>
                                مفتاح إضافي اختياري (إن رغبت):
                              </label>
                              <input
                                type="password"
                                className="ag-input mono-ltr"
                                placeholder={
                                  openGptStatus?.hasOpenRouterKey || openGptStatus?.hasOpenAiKey
                                    ? 'مكتشف تلقائياً من النظام ✓'
                                    : 'sk-or-v1-... أو sk-... (اختياري)'
                                }
                                value={
                                  settings.credentials.openrouterApiKey ||
                                  settings.credentials.openaiApiKey
                                }
                                onChange={(e) => {
                                  const val = e.target.value.trim();
                                  if (val.startsWith('sk-or-')) {
                                    void patchSettings({
                                      credentials: {
                                        ...settings.credentials,
                                        openrouterApiKey: e.target.value
                                      }
                                    });
                                  } else {
                                    void patchSettings({
                                      credentials: {
                                        ...settings.credentials,
                                        openaiApiKey: e.target.value,
                                        openrouterApiKey: val ? settings.credentials.openrouterApiKey : ''
                                      }
                                    });
                                  }
                                }}
                              />
                            </div>
                          </div>
                        </div>
                      )}

                      {settings.activeProvider === 'gemini' && (
                        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                          <div>
                            <label style={{ display: 'block', fontSize: '13.5px', marginBottom: '5px' }}>
                              مفتاح Gemini API:
                            </label>
                            <input
                              type="password"
                              className="ag-input mono-ltr"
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
                            <label style={{ display: 'block', fontSize: '13.5px', marginBottom: '5px' }}>
                              الموديل:
                            </label>
                            <input
                              type="text"
                              className="ag-input mono-ltr"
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
                            <label style={{ display: 'block', fontSize: '13.5px', marginBottom: '5px' }}>
                              مفتاح Groq API:
                            </label>
                            <input
                              type="password"
                              className="ag-input mono-ltr"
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
                            <label style={{ display: 'block', fontSize: '13.5px', marginBottom: '5px' }}>
                              الموديل:
                            </label>
                            <input
                              type="text"
                              className="ag-input mono-ltr"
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
                            <label style={{ display: 'block', fontSize: '13.5px', marginBottom: '5px' }}>
                              مفتاح OpenRouter API:
                            </label>
                            <input
                              type="password"
                              className="ag-input mono-ltr"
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
                            <label style={{ display: 'block', fontSize: '13.5px', marginBottom: '5px' }}>
                              الموديل:
                            </label>
                            <input
                              type="text"
                              className="ag-input mono-ltr"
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
                            <label style={{ display: 'block', fontSize: '13.5px', marginBottom: '5px' }}>
                              مفتاح OpenAI API:
                            </label>
                            <input
                              type="password"
                              className="ag-input mono-ltr"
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
                            <label style={{ display: 'block', fontSize: '13.5px', marginBottom: '5px' }}>
                              الموديل:
                            </label>
                            <input
                              type="text"
                              className="ag-input mono-ltr"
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
                            <label style={{ display: 'block', fontSize: '13.5px', marginBottom: '5px' }}>
                              مفتاح DeepSeek API:
                            </label>
                            <input
                              type="password"
                              className="ag-input mono-ltr"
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
                            <label style={{ display: 'block', fontSize: '13.5px', marginBottom: '5px' }}>
                              الموديل:
                            </label>
                            <input
                              type="text"
                              className="ag-input mono-ltr"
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
                            <label style={{ display: 'block', fontSize: '13.5px', marginBottom: '5px' }}>
                              عنوان خادم Ollama:
                            </label>
                            <input
                              type="text"
                              className="ag-input mono-ltr"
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
                            <label style={{ display: 'block', fontSize: '13.5px', marginBottom: '5px' }}>
                              الموديل المحلي:
                            </label>
                            <input
                              type="text"
                              className="ag-input mono-ltr"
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

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13.5px', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={settings.autoFallbackToFree}
                            onChange={(e) =>
                              void patchSettings({ autoFallbackToFree: e.target.checked })
                            }
                          />
                          <span>التحويل التلقائي للوضع المجاني إذا كان المفتاح فارغاً</span>
                        </label>

                        <button
                          type="button"
                          className="ag-btn"
                          disabled={isTestingConn}
                          onClick={() => void handleTestConnection()}
                        >
                          <Zap size={15} />
                          <span>{isTestingConn ? 'جارٍ الاختبار...' : 'اختبار المفتاح'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* TAB 2: GLOSSARY */}
              {advancedTab === 'glossary' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <p style={{ fontSize: '14px', color: 'var(--text-secondary)' }}>
                    الأسماء التي تبدأ بحرف كبير تُنقحر تلقائياً إلى العربية؛ ويمكنك إضافة أسماء خاصة هنا لتثبيت كتابتها أو جنس الشخصية.
                  </p>

                  <form
                    onSubmit={(e) => void handleAddGlossary(e)}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr 140px auto',
                      gap: '10px'
                    }}
                  >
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
                    <button type="submit" className="ag-btn ag-btn-primary" style={{ padding: '10px 18px' }}>
                      <span>إضافة</span>
                    </button>
                  </form>

                  {settings.glossary.length === 0 ? (
                    <div
                      style={{
                        padding: '24px',
                        textAlign: 'center',
                        color: 'var(--text-muted)',
                        borderRadius: '10px',
                        border: '1px dashed var(--border-subtle)'
                      }}
                    >
                      لا توجد مصطلحات مخصّصة حالياً.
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
                            padding: '10px 14px',
                            borderRadius: '10px',
                            background: 'var(--bg-input)',
                            border: '1px solid var(--border-subtle)'
                          }}
                        >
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
                            onClick={() =>
                              void patchSettings({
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
                </div>
              )}

              {/* TAB 3: HOTKEYS, CAPTURE PREVIEW & HISTORY */}
              {advancedTab === 'history' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                      gap: '10px'
                    }}
                  >
                    <div>
                      <label style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                        تحديد منطقة الحوار:
                      </label>
                      <input
                        type="text"
                        className="ag-input mono-ltr"
                        value={settings.hotkeys.selectRegion}
                        onChange={(e) =>
                          void patchSettings({
                            hotkeys: { ...settings.hotkeys, selectRegion: e.target.value }
                          })
                        }
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                        ترجمة فورية:
                      </label>
                      <input
                        type="text"
                        className="ag-input mono-ltr"
                        value={settings.hotkeys.translateOnce}
                        onChange={(e) =>
                          void patchSettings({
                            hotkeys: { ...settings.hotkeys, translateOnce: e.target.value }
                          })
                        }
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                        المراقبة التلقائية:
                      </label>
                      <input
                        type="text"
                        className="ag-input mono-ltr"
                        value={settings.hotkeys.toggleAutoWatch}
                        onChange={(e) =>
                          void patchSettings({
                            hotkeys: { ...settings.hotkeys, toggleAutoWatch: e.target.value }
                          })
                        }
                      />
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: '12.5px', color: 'var(--text-secondary)', marginBottom: '4px' }}>
                        تشغيل/كتم الصوت:
                      </label>
                      <input
                        type="text"
                        className="ag-input mono-ltr"
                        value={settings.hotkeys.toggleVoice}
                        onChange={(e) =>
                          void patchSettings({
                            hotkeys: { ...settings.hotkeys, toggleVoice: e.target.value }
                          })
                        }
                      />
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '14px' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={settings.voice.readChoices}
                        onChange={(e) =>
                          void patchSettings({
                            voice: { ...settings.voice, readChoices: e.target.checked }
                          })
                        }
                      />
                      <span>قراءة خيارات اللاعب صوتياً</span>
                    </label>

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
                      />
                      <span>إظهار النص الأصلي أسفل الترجمة</span>
                    </label>
                  </div>

                  {lastCaptureDataUrl && (
                    <div>
                      <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '6px' }}>
                        آخر لقطة ملتقطة من اللعبة:
                      </div>
                      <img
                        src={lastCaptureDataUrl}
                        alt="آخر لقطة"
                        style={{
                          width: '100%',
                          maxHeight: '90px',
                          objectFit: 'contain',
                          borderRadius: '8px',
                          border: '1px solid var(--border-subtle)',
                          background: '#08090b'
                        }}
                      />
                    </div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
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
                    <div
                      style={{
                        padding: '20px',
                        textAlign: 'center',
                        color: 'var(--text-muted)',
                        borderRadius: '10px',
                        border: '1px dashed var(--border-subtle)'
                      }}
                    >
                      لا توجد ترجمات محفوظة في هذه الجلسة بعد.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {history.map((item) => (
                        <div
                          key={item.id}
                          style={{
                            padding: '12px 14px',
                            borderRadius: '10px',
                            background: 'var(--bg-input)',
                            border: '1px solid var(--border-subtle)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'flex-start',
                            gap: '12px'
                          }}
                        >
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            {item.speaker && (
                              <bdi dir="auto" style={{ fontSize: '13px', color: 'var(--accent-warm)', fontWeight: 700 }}>
                                {item.speaker}
                              </bdi>
                            )}
                            <bdi dir="rtl" style={{ fontSize: '15.5px', fontWeight: 600 }}>
                              {item.arabicRaw}
                            </bdi>
                            {item.originalText && (
                              <bdi dir="ltr" style={{ fontSize: '12.5px', color: 'var(--text-muted)' }}>
                                {item.originalText}
                              </bdi>
                            )}
                          </div>

                          <button
                            type="button"
                            className="ag-btn ag-btn-ghost"
                            onClick={() => handleCopy(item.id, item.arabicRaw)}
                          >
                            {copiedId === item.id ? <Check size={15} color="#34d399" /> : <Copy size={15} />}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
