# Security Policy

## Privacy & Local-First Design

- **No telemetry or analytics**: Qalam does not collect gameplay recordings, telemetry, or usage analytics.
- **Local configuration**: Settings, profiles, and optional user-provided API keys are stored locally under `%APPDATA%\qalam-game-translator` on your PC and are never sent anywhere other than the AI/TTS provider you explicitly configure.
- **Safe external links**: All outbound URLs opened from the UI are strictly validated as `https://`.
- **Context-isolated Electron renderer**: Renderer windows run with `contextIsolation: true` and `nodeIntegration: false`, communicating strictly through the scoped preload IPC bridge.

## Reporting a Vulnerability

If you discover a security vulnerability (such as an IPC escape, credential leak, or unsafe command execution):

1. **Do not** open a public issue with exploit details.
2. Report it privately using GitHub's **Security → Advisories → Report a vulnerability** tab on this repository (or contact the maintainer via GitHub).
3. Include clear reproduction steps and the affected Qalam version. We aim to acknowledge reports promptly and ship a patched release as quickly as possible.
