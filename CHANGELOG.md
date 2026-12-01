# Changelog

All notable changes to **Qalam HUD** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-01

### Added
- **Windows Desktop Distribution**: Standalone Windows NSIS installer (`Qalam-Setup-1.0.0.exe`) and zero-install portable executable (`Qalam-Portable-1.0.0.exe`) with custom icon, single-instance lock, and system tray controls.
- **Click-Through Floating Arabic HUD**: Transparent always-on-top overlay with `WDA_EXCLUDEFROMCAPTURE` visual cloak so it can sit directly over original game subtitles without blocking capture.
- **Instant Free Mode + Multi-Provider AI Routing**: Works out of the box with Windows WinRT OCR and free translation fallback, plus optional bring-your-own-key support for Google Gemini Vision, Groq Llama 4 Vision, OpenAI GPT-4.1 mini, OpenRouter, DeepSeek V3, and Ollama (Local & Cloud).
- **Studio-Grade Arabic Typography**: 4 curated Arabic fonts (`IBM Plex`, `Readex Pro`, `Changa`, `Amiri`), 3 overlay themes, 4 text color palettes, and strict Unicode BiDi isolation for inline gamepad/keyboard button icons.
- **18 Arabic Neural Voices**: 11 instant-free voices (led by Sana `ar-JO-SanaNeural`) and 7 studio voices via Gemini, Groq, and OpenAI with concurrent clause streaming and repeat suppression.
- **Gaming-First Engine Optimizations**: Zero-LOH O(1) WinRT OCR worker with idle auto-sleep, typewriter-reveal stabilizer, adaptive watch-loop backoff, `PRIORITY_BELOW_NORMAL` scheduling, and 128 MB V8 heap cap.
- **Game Profiles, Context Memory & Export**: Save per-game capture regions and presets, maintain character glossary & gender hints, customize IME-safe global hotkeys, and export session dialogue history as `.txt` or `.srt`.
