# OmniLocal AI

**English** | [Italiano](README.it.md)

Privacy-first, local & self-hosted AI workspace for Windows, Linux, web, and Android under an **Open-Core model (AGPL-3.0 + Commercial License)**:
- **Open-Source Core** (this repo, [AGPL-3.0](LICENSE)): local chat, engine-agnostic model selection (`llama.cpp` / GGUF / Strata / Ollama / LM Studio / vLLM) and optional external APIs, SSE streaming, voice (STT/TTS), OpenAI-compatible gateway (`/v1/chat/completions`), settings, and backups.
- **OmniLocal Pro** (optional closed modules in `omnilocal_pro/`, [Commercial License](LICENSE-COMMERCIAL.md)): Media Studio (image/video/3D), domain agents & isolated memory, multi-device Projects, CAD/PCB integrations, App Factory & built-in apps, semantic memory v2 / RAG, and external integrations (Email, Google, Health, MCP, Device Bridge).

[![CI](https://github.com/todda98/omnilocal-ai/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/todda98/omnilocal-ai/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/todda98/omnilocal-ai)](https://github.com/todda98/omnilocal-ai/releases)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)
[![Commercial License](https://img.shields.io/badge/license-Commercial%20%2F%20Pro-amber.svg)](LICENSE-COMMERCIAL.md)

## Quick Download (Standalone Beta)

Grab the prebuilt packages from [Releases](https://github.com/todda98/omnilocal-ai/releases/tag/v2.12.0-pro-beta) — **no Git clone and no Python setup required**:

- **Windows (x64)**: `OmniLocal-Pro-Windows-2.12.0-pro-beta.zip` — extract and launch **`OmniLocal-Pro.exe`** (includes standalone `omnilocal-server.exe` and `omnilocal-ai.apk`).
- **Linux (x64, untested CI build)**: `OmniLocal-Pro-Linux-2.12.0-pro-beta.tar.gz` — extract and run `./start-omnilocal-pro.sh`.
- **Android**: `OmniLocal-Android-2.12.0-beta.apk` (includes offline LiteRT-LM engine), also downloadable directly from your PC via `/api/download-apk`.

Activate a Pro beta key under **Settings → License / Account** (zero telemetry, offline Ed25519 verification).

## What It Does

- **Any LLM engine**: built-in `llama.cpp` GPU inference, external OpenAI-compatible servers (**Ollama, LM Studio, Strata, vLLM, SGLang, TabbyAPI**), or optional cloud APIs per profile. See [FEATURES](docs/FEATURES.md).
- **Domain agents & isolated memory (`@tags`)**: separate prompts, tools, and memory stores (`@health`, `@coach`, `@home`, `@mail`, `@coder`) with a `local_only` Privacy Lock for sensitive domains. See [PRIVACY_ENFORCEMENT](docs/PRIVACY_ENFORCEMENT.md).
- **6-step First-Run Onboarding**: guided setup for privacy, engines, agents, projects, apps, and licensing (English default, Italian selectable).
- **Extensions & MCP**: `SKILL.md` skills, rules, hooks, plugins, and stdio/HTTP/SSE MCP servers with lazy schemas. See [MCP](docs/MCP.md).
- **Voice & Media**: local/Edge TTS & STT, Qwen3-TTS, Live Voice, and Diffusers/Colab image/video/3D generation.
- **Built-in Apps & App Factory**: **Personal Trainer** (with **Ask @coach**), **WorldFin**, **Pantry**, **Health**, **Dashboard**, **Expense Tracker**, and local HTML/JS micro-apps. See [APP_FACTORY_SECURITY](docs/APP_FACTORY_SECURITY.md).
- **Desktop & Mobile**: Windows WebView2 launcher (`OmniLocal-Pro.exe`), web UI, and Android APK (LAN / Tailscale HTTPS / offline LiteRT-LM `.litertlm`).

## Screenshots & GIFs

Recorded on a clean install with sample data (mock OpenAI-compatible provider, no personal data):

![Local chat with streaming response](docs/media/chat-locale.gif)

![Agents and App Factory](docs/media/agenti-app-factory.gif)

| 6-Step Onboarding | Home & Chat (Dark Forest) | Home & Chat (Light Forest) |
|---|---|---|
| ![6-step Quick Start Guide](docs/screenshots/01-onboarding-guide.png) | ![Home and chat dark theme](docs/screenshots/02-home-chat.png) | ![Home and chat light theme](docs/screenshots/04-home-light.png) |
| **Isolated Agent Memory** | **Apps Hub** | **Built-in Personal Trainer (`@coach`)** |
| ![Agents and isolated memory onboarding](docs/screenshots/07-onboarding-agents.png) | ![Apps hub](docs/screenshots/06-apps-hub.png) | ![Built-in Personal Trainer app](docs/screenshots/03-personal-trainer.png) |
| **API & Providers** | **Agents Studio** | **Programs & App Factory** |
| ![Settings API and providers](docs/screenshots/03-settings-providers.png) | ![Domain agents](docs/screenshots/05-agents-studio.png) | ![Programs and App Factory](docs/screenshots/06-programs-app-factory.png) |

## Run Open-Source Core from Source

- **Windows**: download the latest [release](https://github.com/todda98/omnilocal-ai/releases), verify `SHA256SUMS`, and run `powershell -ExecutionPolicy Bypass -File .\install.ps1` ([INSTALL_WINDOWS](docs/INSTALL_WINDOWS.md)).
- **Linux / Docker**: `install.sh` (or `--docker`), or set `OMNILOCAL_API_TOKEN=...` in `.env` and run `docker compose up -d --build` ([DOCKER](docs/DOCKER.md)).
- **Android**: PWA over HTTPS/Tailscale or Capacitor APK ([ANDROID_BUILD](docs/ANDROID_BUILD.md)).
- **From source**: `pip install --require-hashes -r backend/requirements.lock`, `npm ci && npm run build` in `frontend/`, then `python backend/run_server.py --host 127.0.0.1 --port 8000` ([CONTRIBUTING](CONTRIBUTING.md)).

## Feature Status

| Area | Status | Notes |
|---|---|---|
| Local chat, providers, Personal OS, backups | Stable | [FEATURES](docs/FEATURES.md) |
| Privacy Lock, agents, extensions, MCP, voice, media | Beta | Automated tests & caveats in [FEATURES](docs/FEATURES.md) |
| App Factory, PC control, Live Voice, worker, WebGPU | Beta / Experimental | Local consent gate documented; manual verification recommended |
| Linux Pro CI build | Early Beta (untested) | Built via GitHub Actions; feedback welcome |
| Signed Android builds | Local build only | Not built in public CI |

## Known Limitations

- `local_only` is an application-level backend lock, not an OS firewall: model/runtime downloads and update checks still use the network when triggered.
- App Factory runs same-origin code behind a local consent prompt (no separate origin sandbox); treat generated app code as trusted ([APP_FACTORY_SECURITY](docs/APP_FACTORY_SECURITY.md)).
- CLI agents, MCP servers, and PC control run with your OS user permissions and are not sandboxed.
- SQLite is designed for single-user local installs; use Tailscale HTTPS or a reverse proxy for LAN/remote access.

## Documentation

- [Features](docs/FEATURES.md) · [Architecture](docs/ARCHITECTURE.md) · [Privacy enforcement](docs/PRIVACY_ENFORCEMENT.md) · [Data lifecycle](docs/DATA_LIFECYCLE.md) · [Failure modes](docs/FAILURE_MODES.md)
- [API](docs/API.md) · [Security](SECURITY.md) · [Security model](docs/SECURITY_MODEL.md) · [MCP](docs/MCP.md) · [App Factory](docs/APP_FACTORY_SECURITY.md)
- [Windows Install](docs/INSTALL_WINDOWS.md) · [Windows Desktop](docs/DESKTOP.md) · [Docker](docs/DOCKER.md) · [Android](docs/ANDROID_BUILD.md)
- [Versioning](docs/VERSIONING.md) · [Migration](docs/MIGRATION.md) · [Releasing](docs/RELEASING.md) · [Testing](docs/TESTING.md)
- [AGPL-3.0 License](LICENSE) · [Commercial / Pro License](LICENSE-COMMERCIAL.md) · [Licensing Details](docs/LICENSING.md) · [CLA](CLA.md) · [Roadmap](docs/ROADMAP.md) · [Contributing](CONTRIBUTING.md)
