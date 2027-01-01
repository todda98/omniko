# Hybrid Decision Engine & Adaptive Personal OS Architecture

**Product:** Omniko (`omnilocal.ai`)  
**Scope:** Hybrid Decision Engine (Algorithm vs. Local AI), Polymorphic Adaptive Profile & UI Manifest, Core Personal OS Pillars, Out-of-the-Box Capabilities, Platform Integrations, and Open-Core vs. Pro Boundaries.

---

## 1. Executive Summary & Architectural Thesis

Generic AI assistants route nearly every user interaction through an LLM prompt—burning tokens, adding multi-second latency, producing non-reproducible rankings, and failing whenever models are unloaded or offline.

Omniko separates **deterministic computation** from **semantic AI synthesis** at the architectural level:

> **Core Invariant:** *Algorithms decide, score, budget, schedule, and explain; Local AI enriches, reflects, tags, and phrases—and is strictly optional.*

This separation yields five measurable engineering properties across Windows Desktop (`WebView2`) and Android (`Capacitor`):

1. **Sub-50 ms Core Intelligence:** Every deterministic pipeline completes in `< 50 ms` (typically `< 5 ms`), consumes zero LLM tokens, and works 100% offline.
2. **Explainability by Construction:** Every recommendation and state transition returns a structured `DecisionTrace` (`backend/hybrid_engine/schemas.py`) detailing exact numerical factors, weights, contributions, latency, and any AI fallback reason.
3. **Polymorphic Identity Without Rigid Schemas:** Users can select one of six starter archetypes (`athlete`, `musician`, `entrepreneur`, `student`, `creative`, `balanced`) or compose arbitrary multi-role profiles (e.g., *"Trail Running · Jazz Guitarist · Startup Founder"*). The backend compiles a deterministic `AdaptiveUiManifest` that dynamically reorders modules, dashboard cards, KPI metrics, briefing tone, and domain terminology.
4. **Graceful Offline & `local_only` Fallbacks:** When the local LLM is unloaded, times out (`MAX_LLM_TIMEOUT_S = 12.0`), or `local_only=True` blocks external providers, every AI-augmented workflow seamlessly falls back to a complete deterministic baseline.
5. **Open-Core Privacy Boundary:** All Adaptive Personal OS modules (`hybrid_engine`, `profile`, `calendar`, `wardrobe`, `journal`, `briefing`) live in the AGPL-3.0 Core (`backend/`), boot cleanly with `OMNILOCAL_DISABLE_PRO=1`, and enforce per-owner SQLite isolation (`resolve_active_owner_id`).

---

## 2. Algorithm vs. AI Decision Architecture

### 2.1 Execution Tiers & Exact Boundaries

```text
+-----------------------------------------------------------------------------+
|                  INCOMING CONTEXT (SQLite Local Data + Weather Cache)       |
|  indirect_signal_snapshots · calendar_events · occasions_people             |
|  wardrobe_items · daily_journal_entries · memories · user_adaptive_profiles |
+--------------------------------------+--------------------------------------+
                                       |
                                       v
+-----------------------------------------------------------------------------+
|        TIER 1: DETERMINISTIC / STATISTICAL / GRAPH ENGINE                   |
|        `backend/hybrid_engine/deterministic.py` (< 50 ms, 0 tokens)        |
|                                                                             |
|  1. compute_indirect_indices()    -> readiness, rhythm, load (0-100)        |
|  2. match_outfits()               -> weather + dress_code + freshness rank  |
|  3. compute_energy_budget()       -> physical / cognitive / creative budget |
|  4. compute_prep_cascades()       -> 72h lookahead (wardrobe/gift/pantry)   |
|  5. compute_craft_cadence()       -> multi-role 7d/30d momentum & drift     |
|  6. compute_gift_memory_links()   -> bounded memory/journal entity matching |
|  7. evolve_profile_weights()      -> bounded EMA (alpha=0.15, [0.1, 2.0])   |
|                                                                             |
|  Output: Complete baseline payload + `DecisionTrace` (ai_augmented=False)   |
+--------------------------------------+--------------------------------------+
                                       |
                                       v (Optional, bounded <= 12s, privacy-gated)
+-----------------------------------------------------------------------------+
|        TIER 2: OPTIONAL LOCAL AI / LLM ORCHESTRATOR                         |
|        `backend/hybrid_engine/orchestrator.py`                              |
|                                                                             |
|  - polish_journal_reflection()    -> warm narrative over real signal numbers|
|  - polish_briefing_prose()        -> profile-toned text_md & spoken_script  |
|  - synthesize_gift_ideas()        -> 3 grounded gift ideas from evidence    |
|  - tag_wardrobe_photo()           -> vision/LLM draft (needs_confirmation)  |
|                                                                             |
|  Guard: `llm_providers.enforce_local_only_target()` + `check_health()`      |
|  Fallback: Returns Tier-1 deterministic output + `ai_fallback_reason`       |
+-----------------------------------------------------------------------------+
```

### 2.2 Why Each Responsibility Lives Where It Does

| Pipeline / Capability | Module & Function | Tier | Latency Budget | Why Deterministic vs. AI | Offline / `local_only` Fallback |
|---|---|---|---|---|---|
| **Indirect Signal Indices** | `deterministic.py::compute_indirect_indices` | Deterministic | `< 15 ms` | Reproducible `0–100` normalization of sleep, HRV/RHR, steps, workouts, calendar load, and craft minutes using profile weights | Neutral baseline (`sleep=65`, `recovery=65`, `activity=55`) when no passive signals exist |
| **Smart Wardrobe Outfit Matching** | `deterministic.py::match_outfits` | Deterministic | `< 15 ms` | Multi-factor weighted scoring (`weather_fit` 0–35, `context_fit` 0–30, `freshness` 0–20, `style_match` 0–15) excluding `laundry` items | Neutral warmth (`2.5`) if weather is uncached/offline; single-item fallback if wardrobe categories are incomplete |
| **Energy & Cognitive Budgeter** | `deterministic.py::compute_energy_budget` | Deterministic | `< 15 ms` | Arithmetic strain deduction from readiness & rhythm across physical, cognitive, and creative channels + deterministic conflict rules | Computes baseline budgets solely from available calendar/snapshot fields |
| **Preparation Cascades (72h)** | `deterministic.py::compute_prep_cascades` | Deterministic | `< 20 ms` | Graph/cross-domain lookahead linking Calendar -> Wardrobe (`laundry_needed`, `weather_gear_prep`), Occasions (`gift_prep`), and optional Pro Pantry (`nutrition_prep`) | Skips Pro pantry step automatically when `OMNILOCAL_DISABLE_PRO=1` |
| **Craft & Passion Cadence** | `deterministic.py::compute_craft_cadence` | Deterministic | `< 15 ms` | Rolling 7d/30d token & category matching across events, journal entries, and signal snapshots for arbitrary user roles | Returns `resting` / `drifting` states deterministically without LLM guessing |
| **Gift-Memory Linker** | `deterministic.py::compute_gift_memory_links` + `orchestrator.py::synthesize_gift_ideas` | Deterministic scan + Optional AI | Algo `< 20 ms`; AI `<= 8s` | SQL scan bounded to `LIMIT 200` memories and `90` journal entries with recency decay (`1 / (1 + age_days/45)`), plus optional LLM ideation | Deterministic baseline gift ideas generated from matched memory snippets and `interests_json` |
| **Profile Weight Evolution** | `deterministic.py::evolve_profile_weights` | Deterministic EMA | `< 5 ms` | Bounded Exponential Moving Average (`alpha = 0.15`, clamped `[0.1, 2.0]`) over up to 14 snapshots; every mutation logged to `profile_signal_history` | Unchanged weights when `snapshots_used == 0` |
| **Daily Journal Reflection** | `journal/service.py::_build_deterministic_draft` + `orchestrator.py::polish_journal_reflection` | Deterministic base + Optional AI | Base `< 10 ms`; AI `<= 8s` | Structured Markdown draft preserves exact real metrics; LLM only polishes tone and prose without inventing figures | Returns deterministic Markdown draft with `generation_mode="deterministic"` and `ai_fallback_reason` |
| **Morning Briefing Prose** | `briefing/service.py::_compose_deterministic_briefing` + `orchestrator.py::polish_briefing_prose` | Deterministic base + Optional AI | Base `< 30 ms`; AI `<= 8s` | Section order and greeting/closing follow `AdaptiveUiManifest`; LLM refines natural phrasing for text and TTS | Returns complete deterministic `text_md` and `spoken_script` |
| **Wardrobe Photo Tagging** | `orchestrator.py::tag_wardrobe_photo` | Local Vision/LLM -> Heuristic Fallback | AI `<= 10s`; Fallback `< 10 ms` | Multimodal attribute extraction (`name`, `category`, `colors`, `seasons`, `styles`, `warmth`, `waterproof`, `tags`) as an unpersisted draft (`needs_confirmation=True`) | `_heuristic_wardrobe_draft()` parses hint/filename keywords deterministically; never writes DB until `/import/confirm` with `confirmed=True` |

### 2.3 Explainability Contract (`DecisionTrace`)

Every Hybrid Engine endpoint and service returns a `DecisionTrace` object (`backend/hybrid_engine/schemas.py`):

- `engine_mode`: `"deterministic"` or `"hybrid"`
- `latency_ms`: measured execution duration in milliseconds
- `deterministic_factors`: list of `DecisionFactor` objects (`name`, `value`, `weight`, `contribution`, `detail`)
- `ai_augmented`: boolean indicating whether a local/privacy-approved LLM modified the output
- `ai_fallback_reason`: explicit diagnostic string when AI was skipped or failed (e.g., `"local_only_blocked_external_llm"`, `"llm_not_configured"`, `"local_llama_offline"`, `"llm_timeout"`, `"llm_invalid_json"`, `"no_image_data_provided"`)
- `confidence`: bounded float in `[0.0, 1.0]`

Users can inspect any decision interactively via `POST /api/hybrid/explain` or the **Explainability Modal** inside `frontend/src/components/AdaptiveInsightCards.tsx`.

---

## 3. Polymorphic Adaptive Profile & UI Model

### 3.1 Starter Archetypes + Arbitrary Multi-Role Composition

Implemented in `backend/features/profile/service.py` and persisted in `user_adaptive_profiles`:

- **6 Built-in Starter Presets (`STARTER_PRESETS`):**
  - `athlete` (`coach_energetic` tone, `health` top module, metrics: *Readiness / Training Budget / Training Cadence*)
  - `musician` (`creative_warm` tone, `calendar` & `journal` priority, metrics: *Practice Streak / Creative Energy / Rehearsal Prep*)
  - `entrepreneur` (`executive_crisp` tone, `calendar` & `energy_budgeter` priority, metrics: *Cognitive Budget / Focus Window / Prep Cascades*)
  - `student` (`mentor_clear` tone, study cadence & sleep rhythm)
  - `creative` (`creative_warm` tone, reflection & studio momentum)
  - `balanced` (`neutral_warm` tone, all-around Personal OS baseline)
- **Arbitrary Multi-Role Profiles (`archetype: "custom"` or merged preset):**
  - Users can define any list of `roles[]` (`{id, label, category, priority_weight, cadence_target_per_week, keywords[]}`).
  - `_infer_role_category()` maps explicit categories or label/keyword regexes across `_CATEGORY_AFFINITIES` (`fitness`, `health`, `music`, `creative`, `work`, `dev`, `study`, `home`).
  - `compute_ui_manifest()` blends module scores, dashboard card scores, signal weights (`55%` persisted + `45%` role-affinity blend), dominant briefing tone, KPI labels, and craft terminology deterministically.

### 3.2 Bounded Indirect Signal Evolution (EMA)

`evolve_profile_weights()` in `backend/hybrid_engine/deterministic.py` updates the 7 canonical `WEIGHT_KEYS` (`sleep`, `recovery`, `activity`, `calendar_load`, `craft_cadence`, `wardrobe_weather`, `gift_lookahead`):

$$\text{new\_weight}_k = \operatorname{clamp}\big(\text{prev}_k \cdot (1 - \alpha) + \operatorname{clamp}(\text{target}_k, 0.1, 2.0) \cdot \alpha,\; 0.1,\; 2.0\big), \quad \alpha = 0.15$$

- Inspects up to the last `14` rows of `indirect_signal_snapshots`.
- Never mutates weights silently: `features/profile/service.py::evolve_profile()` appends every delta (`signal_type`, `delta`, `new_weight`, `reason`, `date`) to `profile_signal_history` (skipped when `dry_run=True`).

### 3.3 `AdaptiveUiManifest` -> Polymorphic Frontend Wiring

1. `frontend/src/hooks/useAdaptiveProfile.ts` fetches `/api/profile/adaptive` and `/api/hybrid/insights` on boot and on `SESSION_CHANGED_EVENT` (plus `refreshManifest()` via `/api/profile/adaptive/ui-manifest`).
2. `frontend/src/views/ProfileStudioView.tsx` provides preset switching (replace or merge), arbitrary custom role authoring, `local_only` toggle, city/wake-time/tone preferences, `profile_signal_history` table, and live `/api/hybrid/explain` inspection.
3. `frontend/src/views/DashboardView.tsx` renders `BriefingBanner`, the `manifest.key_metrics` KPI strip, and `AdaptiveInsightCards` ordered strictly by `manifest.dashboard_cards`.
4. `frontend/src/views/AppsView.tsx` orders Core tiles (`calendar`, `wardrobe`, `journal`, `profile`, `dashboard`) by `manifest.module_priority`, filters `manifest.hidden_modules` while protecting `PROTECTED_VISIBLE_MODULES = {"profile", "chat"}`, and injects `manifest.terminology`.
5. `frontend/src/components/Sidebar.tsx` displays the active `display_role_summary` badge, orders App sub-navigation links by `manifest.module_priority`, and keeps Core `Apps` unlocked even when `proAvailable === false`.
6. `backend/personas.py::adapt_persona_prompt_for_profile()` enriches chat/agent system prompts with the active profile's roles, goals, preferred tone, and `local_only` constraint without mutating `PERSONAS` or tool whitelists.

---

## 4. Core Personal OS Pillars (R2.1) & Platform Integrations (R3)

### 4.1 Pillar 1: Calendar & Occasions (`backend/features/calendar/`, `CalendarView.tsx`)

- **Local Agenda + Bounded Recurrence:** `calendar_events` stores local events with `category`, `dress_code`, `energy_cost` (`1–5`), `reminder_minutes`, and `recurrence` (`daily`, `weekly`, `monthly`, `yearly`). `expand_events_in_range()` caps expansion at `MAX_RECURRENCE_OCCURRENCES = 366` per event.
- **RFC-5545 `.ics` Codec (`ics_codec.py`):** Pure-Python parser and exporter supporting `\r\n ` / `\r\n\t` line unfolding, `VALUE=DATE` all-day events, `TZID` / UTC `Z` normalization, `RRULE`, `VALARM` triggers, deterministic fallback `UID` synthesis (`sha256(summary|start_at|location)[:24]@omniko.local`), idempotent upsert on `(owner_id, uid)`, and strict payload guards (`MAX_ICS_BYTES = 1_048_576`, `MAX_ICS_VEVENTS = 2000`).
- **Occasions & Circular Lookahead:** `occasions_people` tracks birthdays, anniversaries, and milestones using `circular_month_day_delta()` (handles Dec->Jan year rollover and `02-29` -> `02-28` in non-leap years) and connects to `suggest_gifts_for_occasion()`.
- **Optional Google Sync (Pro):** `POST /api/calendar/google/sync` bridges `google_connector` via `pro_bridge`, strictly returning HTTP `400` if `local_only=True` and HTTP `503` if Pro is absent.

### 4.2 Pillar 2: Smart Wardrobe (`backend/features/wardrobe/`, `WardrobeView.tsx`)

- **Evolving Pantry's Draft-Confirmation Safety:** Photo/hint analysis (`POST /api/wardrobe/import/photo`) only returns a draft (`needs_confirmation=True`); database persistence occurs solely on `POST /api/wardrobe/import/confirm` with `confirmed=True`.
- **Image Payload Guard:** `MAX_WARDROBE_IMAGE_CHARS = 750_000` enforced in backend; `WardrobeView.tsx` resizes uploads client-side via `imageFileToResizedDataUrl(..., 768, 0.8)`.
- **Weather + Calendar + Profile Matching:** `suggest_outfit()` combines `weather.get_weather_struct()`, today's `calendar_events`, and `user_adaptive_profiles` inside `det.match_outfits()`. Wear logging (`POST /api/wardrobe/items/{id}/wear`) increments `wear_count` and updates `clean_status` (`clean` / `worn` / `laundry`).

### 4.3 Pillar 3: Daily Journal & Indirect Signals (`backend/features/journal/`, `JournalView.tsx`)

- **Replaces Raw Geofencing as Primary Signal:** `signals.py` aggregates non-GPS local signals from optional Pro `health_connector` (sleep, steps, active kcal, workouts, resting HR, HRV), `calendar_events` (event count, busy/craft minutes), `llm_usage` / `messages` (local interaction turns), `wardrobe_outfits`, and manual/device check-ins (`POST /api/journal/signals/ingest`).
- **Strict GPS Stripping:** `_FORBIDDEN_GPS_KEYS` (`lat`, `lon`, `lng`, `latitude`, `longitude`, `gps`, `coords`, `coordinates`, `geofence`, `zone_id`, `location_history`) are stripped on ingestion in both `journal/signals.py` and `omnilocal_pro/backend/device_bridge.py::emit_indirect_device_signal()`.
- **Full User Ownership:** Users can edit (`PUT /api/journal/entries/{id}`, setting `user_edited=1` so automated regeneration preserves manual edits unless `overwrite=True`) or permanently delete (`DELETE /api/journal/entries/{id}`) any journal entry.

### 4.4 Pillar 4: Morning Voice & Text Briefing (`backend/features/briefing/`, `BriefingBanner.tsx`)

- **Once-Per-Day Wake Check:** `POST /api/briefing/wake-check` checks `wake_briefing_enabled` and `wake_briefing_time` (default `07:30`), uses atomic `insert_briefing_if_absent` (`ON CONFLICT(owner_id, date) DO NOTHING`) to prevent duplicate race conditions across concurrent Desktop/Android clients, and skips once `acknowledged_at` is set.
- **OS Notification & Local TTS Integration:**
  - Frontend `App.tsx` triggers `wake-check` on boot/focus and calls `notifyCompletion(..., { forceForeground: true })` (`frontend/src/lib/notifications.ts`), routing to `@capacitor/local-notifications` on Android or `window.pywebview.api.notify` -> `tray_icon.notify()` (`DesktopJsApi.notify` in `desktop/omnilocal_desktop.py`) on Windows Desktop.
  - `voice_engine.synthesize_briefing_audio(..., local_only=...)` synthesizes speech; when `local_only=True` and the configured voice is empty or cloud (`edge:` / `tars:`), it falls back deterministically across installed local engines (`piper:` -> `qwen3:` -> `luxtts:`), returning `{ok: false, reason: "audio_unavailable_local_only"}` cleanly if none is installed (with browser `speechSynthesis` text fallback in `BriefingBanner.tsx`).

### 4.5 Pillar 5: Media Studio "New Chat" Redesign (`frontend/src/views/MediaStudioView.tsx`)

- Opens directly on a **"New Chat"-style image composer** (`textarea` + `Enhance with AI` + reference photo attach pill + `Generate` CTA).
- Replaces the sprawling multi-card model wall with a **single `<select id="media-model-select">` dropdown** in the composer toolbar (automatically syncing `selectedImageModel`, `mediaSteps`, `mediaGuidance`, and `computeBackend`).
- Displays a **5-slot Quick Gallery** (`getQuickGalleryItems(gallery, 5)` in `frontend/src/lib/mediaStudioState.ts`) immediately below the composer with 1-click `Use as Reference`, `Reuse Prompt`, `Download`, `Delete`, and a modal for full searchable gallery + 2-image parameter diff.
- Keeps secondary controls (aspect ratio, steps, CFG, seed, LoRA, inpainting mask, `ModelDiscoverBar`, `Set as Default`) collapsed by default (`showAdvancedMedia = false`).

### 4.6 Platform Integration, `local_only`, Open-Core vs. Pro & i18n (R3)

- **Open-Core vs. Pro (`backend/pro_bridge.py`):**
  - Core routers (`profile`, `hybrid`, `calendar`, `wardrobe`, `journal`, `briefing`) are mounted unconditionally in `backend/main.py` and verified with `OMNILOCAL_DISABLE_PRO=1` (`test_pro_bridge.py`, `test_calendar_wardrobe_journal_briefing.py`).
  - Pro integrations use `pro_bridge.optional_import(...)`: `features.pantry.service::get_cascade_pantry_signals`, `health_connector`, `google_connector`, `scheduled_blueprints.py` (`morning-brief`, `evening-winddown`), `agent_scheduler.py` (`maybe_adaptive_morning_briefing`, `maybe_daily_journal_rollup`), `device_bridge.py` (`emit_indirect_device_signal`, legacy geofence triggers flagged `deprecated_geofence: True`), and `teams_manager.py`.
- **`local_only` Guardrails:**
  - `weather.py::get_weather_struct()` uses `weather_cache` (TTL `1800s`) and returns `reason="local_only"` with zero outbound HTTP when uncached and `local_only=True`.
  - `voice_engine.synthesize_briefing_audio()` blocks `edge:`/`tars:` under `local_only=True`.
  - `hybrid_engine/orchestrator.py` routes through `llm_providers.enforce_local_only_target()`.
  - `omnilocal_pro/backend/agent_scheduler.py::maybe_adaptive_morning_briefing()` blocks `messaging_gateway` egress when `profile.local_only` is true.
- **Owner Isolation & Team Hub Boundary:**
  - `backend/services/request_auth.py::resolve_active_owner_id()` resolves `X-Omniko-Session` via `teams_manager.resolve_request_user`, raising HTTP `401` on missing/invalid auth and HTTP `403` on `owner_id` spoofing, while operating cleanly in single-user or Open-Core mode.
  - `database.delete_owner_data()` cleans up all 9 `owner_id`-scoped tables from migration `007` when a secondary local user is deleted.
  - `teams_manager.py` blocks `@health`, `@salute`, `@journal`, `@profile`, and `@briefing` in shared team channels (`PRIVATE_BLOCKED_AGENTS`), and `X-Omniko-Team-Token` remains restricted to `/api/teams*`.
- **Chat Agent Tools (`backend/pc_agent_catalog.py`, `backend/pc_agent.py`):**
  - Core tools registered: `calendar_list`, `calendar_create_event` (requires approval; allowed under `local_only=True` because 100% local SQLite), `wardrobe_list`, `wardrobe_suggest_outfit`, `journal_summary`, `briefing_today`, `profile_get`.
- **Bilingual UI (EN Default + IT):** `frontend/src/lib/i18n.tsx` defaults to `'en'` with full Italian translations via `useI18n()` / `L(it, en)` across all new views, components, navigation items, and redesigned `MediaStudioView.tsx`.

---

## 5. Four Original Out-of-the-Box Capabilities (R2.2) & Competitive Differentiation

| Capability | Deterministic / Hybrid Mechanism | Competitive Differentiation vs. Standard Assistants |
|---|---|---|
| **1. Cross-Domain Energy & Cognitive Budgeter** (`compute_energy_budget`) | Combines `indirect_signal_snapshots` (sleep, HRV/RHR, steps, workouts) with `calendar_events` (`energy_cost` 1–5 + busy minutes) and profile `signal_weights` to compute `energy_envelope`, `physical_budget`, `cognitive_budget`, `creative_budget`, `recommended_focus_window`, and conflict warnings (`recovery_conflict`, `cognitive_overload`, `fragmented_day`). | Standard calendar/fitness apps live in silos and never warn you that a high-intensity workout or 5-meeting day collides with low physiological readiness—all computed locally in `< 15 ms`. |
| **2. Frictionless Preparation Cascades** (`compute_prep_cascades`) | 72-hour forward graph scan correlating upcoming `calendar_events` + `occasions_people` with `wardrobe_items` (`clean_status`, `dress_code`, `waterproof`), `weather_cache`, and optional Pro `pantry` (`get_cascade_pantry_signals`), emitting prioritized steps (`laundry_needed`, `weather_gear_prep`, `gift_prep`, `nutrition_prep`). | Moves beyond reactive reminders to physical logistics anticipation 48–72 hours ahead (e.g., flagging laundry needed before a formal/stage event or rain shell prep). |
| **3. Passive-Signal Craft & Passion Cadence Tracker** (`compute_craft_cadence`) | Evaluates any user-defined `roles[]` (professional, athletic, artistic, or hobbyist) across 7d/30d calendar events, journal tags/notes, and passive signal snapshots to compute `momentum_score (0–100)`, `sessions_last_7d`, `streak_days`, `drift_days`, and `status` (`on_track`, `warming_up`, `drifting`, `resting`). | Eliminates rigid habit-tracker templates: adapts natively to arbitrary combinations like *Jazz Guitar + Trail Running + Rust Compiler* without manual checkbox chores. |
| **4. Serendipity & Gift-Memory Linker** (`compute_gift_memory_links` + `synthesize_gift_ideas`) | Circular `MM-DD` occasion lookahead matches `occasions_people` (`lead_days`, `interests`, `relationship`) against bounded local `memories` (`LIMIT 200`) and `daily_journal_entries` (`LIMIT 90`) with recency decay, returning grounded evidence snippets and optional LLM-synthesized gift ideas. | Surfaces forgotten personal clues from months of local notes right before birthdays/anniversaries without uploading relationship graphs or memories to cloud servers. |

---

## 6. Verified Endpoint, Schema & Module Inventory

### 6.1 SQLite Migration `007_adaptive_personal_os.sql`

Registered in `backend/migrations/__init__.py` (`MIGRATION_MODULES["007_adaptive_personal_os"]`):

| Table | Primary Key / Unique Constraint | Purpose |
|---|---|---|
| `user_adaptive_profiles` | `owner_id` | Archetype, `local_only`, `roles_json`, `goals_json`, `preferences_json`, `signal_weights_json`, `ui_overrides_json` |
| `profile_signal_history` | `id` (indexed `owner_id, date`) | Audit log of EMA `signal_weights` deltas and reasons |
| `calendar_events` | `id` (unique `(owner_id, uid)` where `uid != ''`) | Local/ICS/Google events, recurrence, `dress_code`, `energy_cost`, `reminder_minutes` |
| `occasions_people` | `id` (indexed `owner_id, month_day`) | Birthdays/anniversaries, `lead_days`, `interests_json`, `budget_hint`, `gift_ideas_json` |
| `wardrobe_items` | `id` (indexed `owner_id, category, clean_status`) | Clothing inventory, `warmth` (1–5), `waterproof`, `wear_count`, `image_data_url` |
| `wardrobe_outfits` | `id` (indexed `owner_id, date`) | Accepted daily outfits, score, weather summary, reason |
| `indirect_signal_snapshots` | `id` (unique `(owner_id, date)`) | Non-GPS daily metrics (`sleep_min`, `steps`, `hrv_ms`, `craft_minutes`) + `readiness_index`, `rhythm_index`, `load_index` |
| `daily_journal_entries` | `id` (unique `(owner_id, date)`) | Editable/deletable daily journal (`summary_md`, `user_notes`, `mood_score`, `energy_score`, `user_edited`) |
| `morning_briefings` | `id` (unique `(owner_id, date)`) | Daily briefing (`text_md`, `spoken_script`, `payload_json`, `tts_voice`, `acknowledged_at`) |
| `weather_cache` | `cache_key` (`"{city_norm}:{lang}"`) | TTL-bounded Open-Meteo cache supporting offline/`local_only` mode |

### 6.2 Core REST API Routes (`backend/main.py`, `OPENAPI_TAGS`)

- **Hybrid Engine (`/api/hybrid`, tag `hybrid` — `backend/hybrid_engine/router.py`):**
  - `GET /api/hybrid/insights`
  - `POST /api/hybrid/explain`
- **Adaptive Profile (`/api/profile`, tag `profile` — `backend/features/profile/router.py`):**
  - `GET /api/profile/adaptive`
  - `PUT /api/profile/adaptive`
  - `POST /api/profile/adaptive/preset/{preset_id}`
  - `POST /api/profile/adaptive/evolve`
  - `GET /api/profile/adaptive/ui-manifest`
- **Calendar & Occasions (`/api/calendar`, tag `calendar` — `backend/features/calendar/router.py`):**
  - `GET /api/calendar/overview`, `GET /api/calendar/events`, `POST /api/calendar/events`, `PATCH /api/calendar/events/{event_id}`, `DELETE /api/calendar/events/{event_id}`
  - `POST /api/calendar/ics/import`, `GET /api/calendar/ics/export`, `POST /api/calendar/google/sync`
  - `GET /api/calendar/occasions`, `POST /api/calendar/occasions`, `PATCH /api/calendar/occasions/{occasion_id}`, `DELETE /api/calendar/occasions/{occasion_id}`, `POST /api/calendar/occasions/{occasion_id}/suggest-gifts`
- **Smart Wardrobe (`/api/wardrobe`, tag `wardrobe` — `backend/features/wardrobe/router.py`):**
  - `GET /api/wardrobe/overview`, `GET /api/wardrobe/items`, `POST /api/wardrobe/items`, `PATCH /api/wardrobe/items/{item_id}`, `DELETE /api/wardrobe/items/{item_id}`, `POST /api/wardrobe/items/{item_id}/wear`
  - `POST /api/wardrobe/import/photo`, `POST /api/wardrobe/import/confirm`
  - `GET /api/wardrobe/suggest-outfit`, `POST /api/wardrobe/outfits/accept`
- **Daily Journal (`/api/journal`, tag `journal` — `backend/features/journal/router.py`):**
  - `GET /api/journal/overview`, `POST /api/journal/generate`, `PUT /api/journal/entries/{entry_id}`, `DELETE /api/journal/entries/{entry_id}`, `POST /api/journal/signals/ingest`
- **Morning Briefing (`/api/briefing`, tag `briefing` — `backend/features/briefing/router.py`):**
  - `GET /api/briefing/today`, `POST /api/briefing/generate`, `POST /api/briefing/wake-check`, `POST /api/briefing/{briefing_id}/ack`, `POST /api/briefing/{briefing_id}/speak`
- **System Telemetry (`backend/routers/system.py`):**
  - `GET /api/status` includes `"adaptive_profile": {archetype, local_only, wake_briefing_due}`
  - `POST /api/settings` supports `wake_briefing_enabled`, `wake_briefing_time`, `user_city`, `active_profile_preset`

### 6.3 Frontend Modules (`frontend/src/`)

- **Hooks:** `hooks/useAdaptiveProfile.ts`
- **Components:** `components/BriefingBanner.tsx`, `components/AdaptiveInsightCards.tsx`, `components/BottomNav.tsx`, `components/Sidebar.tsx`, `components/HeaderBar.tsx`
- **Views:** `views/ProfileStudioView.tsx`, `views/CalendarView.tsx`, `views/WardrobeView.tsx`, `views/JournalView.tsx`, `views/MediaStudioView.tsx`, `views/AppsView.tsx`, `views/DashboardView.tsx`
- **Libraries & Registries:** `lib/navigation.ts`, `lib/i18n.tsx`, `lib/notifications.ts`, `lib/mediaStudioState.ts`, `lib/searchPalette.ts`, `lib/settingsRegistry.ts`, `types.ts`
