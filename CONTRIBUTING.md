# Contributing to Qalam HUD

Thank you for helping make **Qalam HUD** even better for Arab gamers!

## Ways to Contribute

- **Report bugs** with reproduction steps, game title, display mode, and Windows version via [GitHub Issues](https://github.com/YasserLatrech/Qalam-Game-Translator/issues).
- **Improve game lexicons & Arabic phrasing** in `src/domain/dictionaries/gameLexicon.ts`.
- **Add tests or fixes** for OCR edge cases, typewriter stabilization, provider routing, or UI accessibility.

## Development Setup

1. Fork and clone the repository on Windows 10/11 (x64) with Node.js 20+.
2. Install dependencies:
   ```bash
   npm ci
   ```
3. Run the app in development mode:
   ```bash
   npm run dev
   ```

## Architecture Guidelines

Keep module boundaries clean:
- `src/domain/` — Pure TypeScript logic only (no Electron, filesystem, or network dependencies).
- `src/application/` — Orchestration services interacting only through interfaces in `ports.ts`.
- `src/infrastructure/` — Concrete adapters (WinRT OCR worker, AI HTTP clients, neural TTS, JSON config store).
- `src/main/` & `src/preload/` — Electron process lifecycle, windows, tray, global shortcuts, and IPC bridge.
- `src/renderer/` — React UI views (`ControlDeck`, `SubtitleOverlay`, `RegionSelector`).

## Pull Request Checklist

Before opening a pull request, make sure all checks pass cleanly:

```bash
npm run typecheck
npm test
npm run build
```

- Never commit `.env` files, personal API keys, or local build artifacts (`dist/`, `dist-electron/`, `release/`).
- Add or update unit tests in `tests/` when changing domain, translation, OCR, or IPC logic.
- Keep user-facing UI labels friendly and jargon-free in Arabic.
