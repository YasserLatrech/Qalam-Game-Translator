<div align="center">

<img src="resources/icon.png" alt="Qalam HUD Logo" width="112" height="112" />

# قَلَم // QALAM HUD

**Real-Time AI Game Screen Dialogue Translator & Arabic Neural Voice HUD for Windows**
**مترجم حوارات الألعاب الفوري بالذكاء الاصطناعي وقارئ الصوت العربي لنظام Windows**

[![Latest Release](https://img.shields.io/github/v/release/YasserLatrech/Qalam-Game-Translator?style=for-the-badge&color=E5B567&label=Release)](https://github.com/YasserLatrech/Qalam-Game-Translator/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/YasserLatrech/Qalam-Game-Translator/total?style=for-the-badge&color=34D399)](https://github.com/YasserLatrech/Qalam-Game-Translator/releases)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011%20(x64)-0078D6?style=for-the-badge&logo=windows)](https://github.com/YasserLatrech/Qalam-Game-Translator/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)](LICENSE)
[![CI](https://img.shields.io/github/actions/workflow/status/YasserLatrech/Qalam-Game-Translator/ci.yml?style=for-the-badge&label=CI)](https://github.com/YasserLatrech/Qalam-Game-Translator/actions/workflows/ci.yml)

[Download (.exe)](#-download-for-windows) · [English Guide](#-english) · [الدليل العربي](#-العربية) · [Hotkeys](#-in-game-hotkeys) · [Build from Source](#-build--develop-from-source)

</div>

---

## Download for Windows

No coding, no Python setup, and **no API key required** to get started. Qalam works out of the box in **Instant Free Mode** with native Windows OCR and 11 built-in Arabic Neural voices.

| Edition | File | Best For | Direct Download |
| :--- | :--- | :--- | :--- |
| **Windows Installer** *(Recommended)* | `Qalam-Setup-1.0.0.exe` | One-click setup with Desktop & Start Menu shortcuts and clean uninstall | **[Download Installer](https://github.com/YasserLatrech/Qalam-Game-Translator/releases/latest/download/Qalam-Setup-1.0.0.exe)** |
| **Portable Edition** | `Qalam-Portable-1.0.0.exe` | Zero-install standalone `.exe` — run directly from any folder or USB drive | **[Download Portable](https://github.com/YasserLatrech/Qalam-Game-Translator/releases/latest/download/Qalam-Portable-1.0.0.exe)** |

> **All releases & SHA-256 checksums:** [GitHub Releases](https://github.com/YasserLatrech/Qalam-Game-Translator/releases/latest)
>
> **Note on Windows SmartScreen:** Because Qalam is an independent open-source release without a commercial EV code-signing certificate, Windows Defender SmartScreen may display *"Windows protected your PC"* on first launch. Click **More info → Run anyway**, verify hashes via `SHA256SUMS.txt`, or inspect and build the `.exe` directly from this repository.

---

## English

### What is Qalam?

**Qalam HUD** is a lightweight Windows desktop overlay built specifically for Arab gamers. It reads dialogue boxes, RPG choices, and story menus straight from your game screen in real time, translates them into crisp, natural Arabic (Cinematic Fusha or Clear Fusha), renders them in a **click-through floating HUD** over your game, and optionally narrates every line aloud using natural Arabic neural speech.

### Quick Start (3 Steps)

1. **Install or Run Qalam** — Download [`Qalam-Setup-1.0.0.exe`](https://github.com/YasserLatrech/Qalam-Game-Translator/releases/latest/download/Qalam-Setup-1.0.0.exe) (or the [Portable `.exe`](https://github.com/YasserLatrech/Qalam-Game-Translator/releases/latest/download/Qalam-Portable-1.0.0.exe)) and open it. Instant Free Mode works right away without creating an account.
2. **Set Your Game to Borderless Windowed** — In your game's display settings, choose **Borderless Windowed** (or Windowed) so the subtitle overlay floats smoothly on top.
3. **Select the Dialogue Box (`Alt + R`)** — Press **`Alt + R`** (or click **تحديد الحوار**), drag a rectangle around the game's subtitle area once, and Qalam immediately starts translating and speaking dialogue as it appears.

---

### Key Features

- **Click-Through Floating HUD + Visual Cloak (`WDA_EXCLUDEFROMCAPTURE`)**
  - Stays on top of your game without stealing mouse clicks or keyboard focus.
  - Because Windows excludes the HUD from screen capture, you can place the Arabic overlay **directly over the original English/French subtitle box**—Qalam covers the original text for your eyes while continuing to read new lines underneath.
- **Instant Free Mode + Optional High-Accuracy AI Vision**
  - Works immediately out of the box with zero account or billing setup.
  - Want cinematic literary fidelity or stylized game-font reading? Paste a free API key from **Google Gemini** or **Groq** (auto-detected by prefix), or connect **OpenAI**, **OpenRouter**, **DeepSeek**, or **Ollama** (local or Ollama Cloud).
- **Studio-Grade Arabic Typography**
  - 4 curated Arabic fonts (`IBM Plex Sans Arabic`, `Readex Pro`, `Changa`, `Amiri`), 3 overlay themes (`Cinema Box`, `Pure Outline`, `RPG Frame`), 4 readable text palettes, and strict Unicode BiDi isolation so inline button prompts like `[RB]` or `E` never scramble Arabic word order.
- **18 Natural Arabic Neural Voices**
  - **11 Instant-Free Voices** led by **Sana (`ar-JO-SanaNeural`)**, Salma, Fatima, Layla, Zariyah, Mouna, Amina, Noura, Iman, and Reem.
  - **7 Studio Key Voices** via Gemini (`Aoede`, `Kore`, `Leda`), Groq (`Lulwa`, `Noura`), and OpenAI (`Coral`, `Nova`), with concurrent clause streaming and automatic repeat suppression.
- **Gaming-First Low-Overhead Architecture**
  - Runs at `PRIORITY_BELOW_NORMAL` with a capped 128 MB V8 heap, compact disk/GPU caches, adaptive idle polling (`220ms`–`850ms`), typewriter-reveal stabilization (waits for scrolling text to finish before translating), and a persistent WinRT OCR worker that sleeps automatically when idle.
- **Per-Game Profiles, Context Memory & Character Glossary**
  - Save separate capture regions, overlay positions, genres, and languages per game, maintain speaker gender/context memory across dialogue lines, lock character name transliterations in a glossary, and export dialogue history to `.txt` or `.srt` subtitles.

---

### In-Game Hotkeys

All hotkeys can be customized from Settings with Arabic/non-Latin IME-safe key recording:

| Default Shortcut | Action |
| :---: | :--- |
| `Alt + R` | Draw / re-select the game dialogue capture region |
| `Alt + W` | Start / pause continuous Auto-Watch translation |
| `Alt + Q` | Translate the currently visible screen line once |
| `Alt + L` | Unlock / lock the subtitle overlay to drag & resize it |
| `Alt + H` | Temporarily hide / show the subtitle HUD |
| `Alt + V` | Mute / unmute Arabic voice narration |
| `Alt + D` | Open or focus the Qalam Control Deck window |

---

### Supported Translation Engines

| Engine | Mode | API Key Required | Highlights |
| :--- | :--- | :---: | :--- |
| **Instant Free Mode** | Local WinRT OCR + Free Translation | No | Works immediately on launch; zero setup |
| **Google Gemini Vision** | Direct Vision AI | Free tier available | Reads stylized game fonts directly with rich story context |
| **Groq (Llama 4 Vision)** | Direct Vision AI | Free tier available | Ultra-low latency for fast-paced action & RPGs |
| **OpenAI (GPT-4.1 mini)** | Direct Vision AI | Optional | High literary accuracy + Cinema voices |
| **OpenRouter** | Multi-Model Vision / LLM | Optional | Unified access to GPT, Claude, and Gemini models |
| **DeepSeek V3** | WinRT OCR + LLM | Optional | Expressive literary Arabic phrasing |
| **Ollama (Local / Cloud)** | Local or `ollama.com` | Optional | Run `gemma3` / `gemma4` locally or via Ollama Cloud |

---

### Architecture Overview

Qalam follows clean layered separation between domain logic, application orchestration, platform infrastructure, and Electron UI:

```text
Qalam-Game-Translator/
├── resources/
│   ├── icon.ico / icon.png          # App & Windows installer icons
│   └── win-ocr-worker.ps1           # Persistent Windows WinRT OCR worker
├── src/
│   ├── domain/                      # Pure dialogue extraction, BiDi Arabic formatter,
│   │                                # frame stability, noise filter, memory, SRT/TXT export
│   ├── application/                 # TranslationService, typewriter stabilizer, dedup gate
│   ├── infrastructure/              # Screen capture, WinRT OCR bridge, AI providers,
│   │                                # circuit breaker, Arabic neural TTS, JSON store
│   ├── main/                        # Electron lifecycle, tray, hotkeys, HUD & Deck windows
│   ├── preload/                     # Context-isolated IPC bridge
│   ├── renderer/                    # React 19 + Vite UI (ControlDeck, Overlay, RegionSelector)
│   └── shared/                      # Zod schemas, shared types, monetization/license config
├── tests/                           # Vitest unit & integration test suite (69 tests)
└── electron-builder.yml             # Windows NSIS Installer & Portable .exe packaging config
```

---

### Build & Develop from Source

**Requirements:** Windows 10/11 (x64) and Node.js 20+ (tested on Node 24).

```bash
# 1. Clone the repository
git clone https://github.com/YasserLatrech/Qalam-Game-Translator.git
cd Qalam-Game-Translator

# 2. Install dependencies (automatically ensures Electron binary is present)
npm ci

# 3. Run in live development mode
npm run dev

# 4. Run typecheck and unit tests
npm run typecheck
npm test

# 5. Build Windows Installer & Portable .exe into release/
npm run dist:exe
```

#### Optional Storefront / License Environment Variables

Before packaging custom builds, optional HTTPS URLs and license store IDs can be configured via [`src/shared/monetization.ts`](src/shared/monetization.ts) or environment variables:
- `QALAM_SUPPORT_URL` — Voluntary support / donation page (`https://...`)
- `QALAM_PRO_CHECKOUT_URL` — Qalam Plus checkout URL (`https://...`)
- `QALAM_CLOUD_PASS_URL` — Managed cloud pass URL (`https://...`)
- `QALAM_PUBLIC_REPO_URL` — Project & updates page URL (`https://...`)
- `QALAM_LICENSE_PROVIDER` — `lemonsqueezy`, `gumroad`, or `custom_gateway`
- `QALAM_LEMONSQUEEZY_STORE_ID` / `QALAM_LEMONSQUEEZY_PRODUCT_ID` / `QALAM_GUMROAD_PRODUCT_ID` / `QALAM_LICENSE_API_URL`

---

### Troubleshooting

- **Overlay doesn't appear on top of my game:** Switch the game's display mode from *Exclusive Fullscreen* to **Borderless Windowed**.
- **Stylized or low-contrast game fonts are misread by OCR:** Paste a free **Google Gemini** or **Groq** API key in *Translation Quality* (`جودة الترجمة`) to enable direct AI Vision reading.
- **Hotkeys conflict with a game:** Open *Settings → Shortcuts* and record custom bindings (Arabic keyboard layout is automatically normalized).

---

<div dir="rtl">

## العربية

### ما هو برنامج «قَلَم»؟

**قَلَم (QALAM HUD)** أداة سطح مكتب خفيفة لنظام **Windows** مصمّمة خصيصاً للاعبين العرب لترجمة حوارات وقوائم وخيارات الألعاب مباشرة من الشاشة إلى اللغة العربية، بخط عربي سينمائي واضح وصوت عربي طبيعي — **بدون أي إعداد معقّد أو خبرة برمجية**.

### التحميل المباشر لنظام Windows

| النسخة | اسم الملف | الوصف | رابط التحميل |
| :--- | :--- | :--- | :--- |
| **المثبّت الرسمي** *(مُوصى به)* | `Qalam-Setup-1.0.0.exe` | تثبيت بنقرة مزدوجة مع اختصار على سطح المكتب وقائمة ابدأ | **[تحميل المثبّت (.exe)](https://github.com/YasserLatrech/Qalam-Game-Translator/releases/latest/download/Qalam-Setup-1.0.0.exe)** |
| **النسخة المحمولة** | `Qalam-Portable-1.0.0.exe` | تعمل مباشرة بدون تثبيت من أي مجلد أو فلاشة USB | **[تحميل المحمولة (.exe)](https://github.com/YasserLatrech/Qalam-Game-Translator/releases/latest/download/Qalam-Portable-1.0.0.exe)** |

> **تنبيه Windows SmartScreen:** لأن البرنامج مشروع مفتوح المصدر بدون شهادة توقيع تجارية مدفوعة، قد يعرض Windows رسالة حماية عند التشغيل الأول. اضغط **معلومات إضافية (More info) ← التشغيل على أي حال (Run anyway)**، ويمكنك دائماً التحقق من بصمة الملف عبر `SHA256SUMS.txt` أو بناء البرنامج بنفسك من الكود المصدري.

### التشغيل في 3 خطوات بسيطة

1. **التنزيل والتشغيل:** حمّل [`Qalam-Setup-1.0.0.exe`](https://github.com/YasserLatrech/Qalam-Game-Translator/releases/latest/download/Qalam-Setup-1.0.0.exe) وشغّله. يعمل البرنامج فوراً مجاناً بدون أي حساب أو مفتاح (`الوضع المجاني الفوري`).
2. **ضبط شاشة اللعبة:** من إعدادات الفيديو داخل لعبتك اختر وضع **نافذة بلا حدود (`Borderless Windowed`)** ليطفو شريط الترجمة فوق اللعبة بسلاسة.
3. **تحديد مكان الحوار (`Alt + R`):** اضغط **«تحديد الحوار»** وارسم مربعاً بالماوس حول صندوق الكلام مرّة واحدة، لتبدأ المراقبة التلقائية والقراءة الصوتية العربية مباشرةً.

### أبرز المميزات

- **شريط ترجمة عائم يخترق ضغطات الماوس (`Click-Through HUD`):** يطفو فوق اللعبة دون سرقة التركيز، ومع تقنية العزل البصري (`WDA_EXCLUDEFROMCAPTURE`) يمكنك وضعه فوق النص الإنجليزي الأصلي لتغطيته مع استمرار قراءة النص الجديد تحته.
- **يعمل فوراً مجاناً + دعم مفاتيح AI اختيارياً:** يعمل بالوضع المجاني الفوري، وللخطوط المزخرفة أو الدقة السينمائية القصوى يمكنك لصق مفتاح مجاني من **Google Gemini** أو **Groq** أو ربط **OpenAI / OpenRouter / DeepSeek / Ollama**.
- **خطوط عربية احترافية + 18 صوتاً عربياً طبيعياً:** 4 خطوط عربية مختارة (`IBM Plex`، `Readex Pro`، `Changa`، `Amiri`) و3 أنماط عرض و11 صوتاً فورياً مجانياً بقيادة **سَناء** بالإضافة إلى 7 أصوات استوديو عبر Gemini و Groq و OpenAI.
- **خفيف جداً أثناء اللعب:** مصمّم بأولوية معالج منخفضة وذاكرة مضغوطة وتثبيت ذكي للكتابة المتدرجة حتى لا يؤثر على إطارات اللعبة (`FPS`).
- **ملفات ألعاب محفوظة + قاموس شخصيات + تصدير السجل:** احفظ إعدادات ومكان الحوار لكل لعبة، واضبط أسماء الشخصيات والتذكير والتأنيث، وصدّر سجل الحوارات بصيغتي `.txt` و `.srt`.

### اختصارات لوحة المفاتيح داخل اللعبة

| الاختصار الافتراضي | الوظيفة |
| :---: | :--- |
| `Alt + R` | تحديد منطقة صندوق الحوار في اللعبة بالماوس |
| `Alt + W` | تشغيل / إيقاف المراقبة التلقائية للحوارات |
| `Alt + Q` | ترجمة فورية للسطر الظاهر الآن |
| `Alt + L` | فك قفل الشريط لتحريكه وتغيير حجمه / إعادة تثبيته |
| `Alt + H` | إظهار / إخفاء شريط الترجمة مؤقتاً |
| `Alt + V` | تشغيل / كتم القراءة الصوتية العربية |
| `Alt + D` | فتح أو إظهار نافذة التحكم الرئيسية |

</div>

---

## Contributing & License

Contributions, bug reports, and game-lexicon improvements are warmly welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md) before opening a pull request.

Released under the [MIT License](LICENSE) — © 2026 Yasser Latrech (Qalam Studio).
