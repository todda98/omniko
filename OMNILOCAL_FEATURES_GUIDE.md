# Guida Completa alle Funzioni di OmniLocal AI

Benvenuto nella guida ufficiale di **OmniLocal AI** — la tua piattaforma AI locale e self-hosted in modello **Open-Core (AGPL-3.0 + moduli Pro opzionali)**.

---

## 1. Architettura Open-Core: Core vs Pro

| Area | Open-Source Core (AGPL-3.0) | OmniLocal Pro (`omnilocal_pro/`) |
| :--- | :---: | :---: |
| Chat locale, streaming SSE e cronologia SQLite | ✅ | ✅ |
| Provider LLM locali (`llama.cpp` / GGUF / Strata / Ollama / LM Studio) e API esterne | ✅ | ✅ |
| Voce completa (STT Whisper, TTS Edge / Qwen3-TTS / LuxTTS, Qwen-Omni, Live Voice) | ✅ | ✅ |
| Gateway OpenAI-compatible (`/v1/models`, `/v1/chat/completions`) | ✅ | ✅ |
| Allegati immagini, documenti testuali, codice e PDF multi-pagina (`pypdf`) | ✅ | ✅ |
| Compattazione intelligente a 3 livelli (`/compact`), `/goal`, Fork chat, Feedback 👍/👎 | ✅ | ✅ |
| Strumenti base chat/workspace, ricerca web, meteo, `apply_patch`, `browser_inspect` | ✅ | ✅ |
| Sampling avanzato Qwen/GGUF (`top_p`, `min_p`, `top_k`, `repeat_penalty`), Auxiliary Model, Backup | ✅ | ✅ |
| Media Studio (Diffusers / FLUX, Img2Img, Inpainting, LoRA, `/v1/images/generations`) | 🔒 Pro | ✅ |
| Agenti di dominio (`@tag` multipli), Scheduler, Subagenti continuabili & Team Task Board | 🔒 Pro | ✅ |
| PC Computer-Use Agent (Windows UIA + overlay visivo + widget desktop + `/loop`) | 🔒 Pro | ✅ |
| Progetti multi-dispositivo (Git, LAN, file explorer, contesto codebase) | 🔒 Pro | ✅ |
| App Factory & Personal OS (`Expense Tracker`, `Allenamento Pro`, `Dispensa`, `Finanza`, `Training Personale`) | 🔒 Pro | ✅ |
| Memoria semantica v2 (FTS5 + Embeddings + supersede + export cifrato) & RAG | 🔒 Pro | ✅ |
| Integrazioni esterne (Email IMAP/SMTP, Google Gmail/Calendar, Samsung Health, MCP, Plugin/Skills, Device Bridge, GPU Mesh) | 🔒 Pro | ✅ |
| LSP Bridge (`lsp`) & PTC Python Runtime sandboxato (`run_code`) | 🔒 Pro | ✅ |
| **CAD 3D Parametrico, PCB, Fusion 360 MCP & Stampa 3D** (Build123d `.STEP`/`.STL`/`.DXF`, preview 4-viste PNG, `cad_fetch_datasheet` PDF, KiCad `.kicad_sch`/`.kicad_pcb`/BOM/ERC, SPICE, Viewer 3D interattivo, ponte **Autodesk Fusion 360** locale/remoto, **Slicer & Stampanti 3D universali**, `/cad`) | 🔒 Pro | ✅ |
| **Plugin & Skill Packs Modulari (`SKILL.md`)** (`Hardware & CAD`, `Senior Dev & QA`, `Scientific Research` con arXiv/PubMed/OpenAlex, `Design & Brand`, `Automation & Subagents`) | 🔒 Pro | ✅ |

---

## 2. Come usarmi al meglio (Consigli pratici)

1. **Scegli il profilo o modello giusto:**
   - Per risposte rapide o chat quotidiane usa un modello locale veloce (`Strata` o `llama.cpp`) con `temperature: 0.45–0.55` e `min_p: 0.05`.
   - Per ragionamenti profondi o coding complesso alza `reasoning_effort` su `medium` o `high` oppure imposta un **Auxiliary Model** leggero per titoli/compattazione.
2. **Usa gli allegati (anche da APK Android):**
   - Premi `+` nel composer e scegli **Foto / Galleria** (immagini/screenshot con OCR/Vision) oppure **Documento / PDF / File** (PDF fino a **250 MB** e 500 pagine con upload streaming ed estrazione testo/RAG automatica, CSV, codice, Markdown, JSON).
3. **Sfrutta il mid-turn steering (`/btw` / invio mentre sta rispondendo):**
   - Se hai dimenticato un dettaglio mentre sto ancora lavorando, scrivi pure nella chat: la nota viene iniettata nel turno in corso (oppure usa la corsia laterale `/btw` per domande parallele senza sporcare il contesto).
4. **Usa `/compact` nelle chat lunghe:**
   - Comprime automaticamente i vecchi output lunghi dei tool, offloada le immagini datate in placeholder testuali e crea un checkpoint strutturato preservando obiettivo, file verificati e prossimi passi.
5. **Usa `/goal` per obiettivi multi-step:**
   - Salva un obiettivo persistente legato alla sessione così anche dopo compattazioni o pause so sempre cosa stiamo costruendo e quali criteri di completamento verificare.
6. **Valuta le risposte con 👍 / 👎 e usa "Forka da qui":**
   - 👍 promuove l'interazione come esempio curato per il Training Personale (Pro).
   - 👎 impedisce che risposte errate entrino nel dataset di training o nella memoria persistente.
   - **Forka da qui** duplica la conversazione da un messaggio preciso per esplorare un'alternativa senza perdere il filo originale.
7. **Richiama questa guida quando vuoi:**
   - Scrivi *"come usarti meglio"*, *"cosa sai fare"*, *"quali funzioni hai"* o *"guida omnilocal"* in qualsiasi momento.

---

## 3. Comandi Slash (`/`)

| Comando | Effetto | Disponibilità |
| :--- | :--- | :---: |
| `/compact` | Compatta la chat corrente (3 livelli: pruning tool, offload immagini, checkpoint strutturato) | Core |
| `/goal <testo>` | Imposta, consulta o aggiorna l'obiettivo persistente della chat corrente | Core |
| `/plan <obiettivo>` | Modalità Planner & Architetto: ispeziona file e prepara un piano operativo passo-passo | Core |
| `/audit [ambito]` | Modalità Security & Network Auditor: analisi sicurezza, porte e configurazioni | Core |
| `/research <tema>` | Ricerca approfondita sul web con sintesi citata | Core |
| `/code <richiesta>` | Modalità Senior Coder focalizzata su codice pulito, patch e test | Core |
| `/loop <obiettivo>` | Avvia un loop autonomo supervisionato multi-step | Pro |
| `/cad <richiesta>` | Progetta modelli 3D parametrici (`.STEP`/`.STL`) e schede elettroniche KiCad + SPICE | Pro |
| `/salute <domanda>` | Attiva il profilo Salute/Fitness con accesso ai dati locali Health Connect | Pro |
| `/<nome-skill>` | Invoca direttamente una skill `SKILL.md` caricata nelle Estensioni | Pro |
| `@<agente>` | Indirizza il turno a uno o più agenti di dominio (anche multipli: `@coach @jarvis`) | Pro |
| `@file:<percorso>` | Suggerisce e allega rapidamente un file dal workspace/progetto | Pro |
| `@session:<id>` | Richiama un estratto read-only di una conversazione passata | Core / Pro |

---

## 4. Strumenti (Tool) dell'Agente

### Core (sempre disponibili)
- **Workspace & File Sicuri:** `list_dir`, `read_file` (con tracking `mtime`/SHA-256 *read-before-edit*), `grep_search`, `write_file`, `edit_file`, `apply_patch` (multi-hunk atomico), `delete_path`.
- **Shell & Processi:** `run_command` (con supporto `persistent: true` per mantenere `cwd`/env per sessione e `background: true` con consegna automatica a fine job), `manage_task`, `get_system_info`.
- **Web & Browser:** `web_search`, `fetch_url`, `browser_inspect` (screenshot + console + azioni interattive `click`, `fill`, `wait`, `scroll`, `press`, `assert_text`).
- **Sessione & Conversazioni:** `update_steps`, `get_goal`, `set_goal`, `update_goal`, `present_deliverable`, `search_conversations`, `read_conversation_excerpt`, `get_omnilocal_guide`.
- **Visione & OCR:** `ocr_image`, `vision_describe`.

### Pro (`omnilocal_pro/`)
- **Codice & Analisi Avanzata:** `lsp` (`goto_definition`, `find_references`, `hover`, `diagnostics`), `run_code` (runtime Python PTC sandboxato read-only per elaborare file/JSON/CSV in un solo turno).
- **Agenti, Team & Pianificazione:** `ask_agent` (subagenti continuabili con `subagent_id` e `fork_history`), `team_tasks`, `schedule_create`, `schedule_list`, `schedule_toggle`, `schedule_delete`, `schedule_run_now`.
- **Controllo Desktop PC:** `computer_control` (con Windows UI Automation `uia_inspect_window`, overlay visivo di target e action gate con conferma).
- **Memoria & Skills:** `save_memory`, `search_memory`, `forget_memory`, `read_skill`, `mcp_get_tool_schema`, `mcp_call_tool`.
- **Personal OS & Integrazioni:** `email_*`, `google_calendar_*`, `health_*`, `worldfin_*`, tool `Dispensa` (`pantry_*`) e `App Factory` (`program_factory_*`, `app_state_*`).

---

## 5. Impostazioni, Scorciatoie e Mobile (Android APK / Desktop)

- **Scorciatoie Desktop:**
  - `Alt + Spazio` — Mostra/nasconde la finestra OmniLocal da qualsiasi app Windows.
  - `Ctrl + K` — Ricerca rapida tra chat, progetti e sezioni.
  - `Invio` invia, `Shift + Invio` va a capo.
- **Impostazioni Inferenza & Qualità:**
  - `temperature`, `top_p`, `min_p`, `top_k`, `repeat_penalty`, `presence_penalty` (con preset automatico anti-drift CJK per modelli locali quantizzati Qwen/IQ4/Q4).
  - **Auxiliary Model:** modello leggero opzionale per compattazione, titoli chat ed estrazione memorie.
  - **Policy Sandbox Sessione:** `read-only` (solo lettura), `workspace-write` (scrittura nel workspace), `full-access` (con approvazione per azioni sensibili).
- **Android APK (Capacitor):**
  - Riconnessione trasparente ai task attivi al rientro dal background (`GET /api/conversations/{id}/active?after_seq=N`), senza falsi errori di rete.
  - Fallback automatico tra **LAN** e **Tailscale** e aggiornamento rapido da **Impostazioni → Aggiorna app**.
  - Gesture indietro nativa coerente su tutte le viste e micro-app interne.
