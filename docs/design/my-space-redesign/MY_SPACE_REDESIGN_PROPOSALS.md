# Omniko — My Space ("Spazio Personale") Redesign Design Package

**Status:** Design & Visual Proposal Phase (Production My Space code untouched)  
**Scope:** 100% native inside Omniko (zero external apps)  
**Default Language:** English (`en`), with complete **EN / IT** parity  
**Supported Themes:** Omniko Light Forest (`[data-accent="forest"]`) & Dark Forest (`.dark[data-accent="forest"]`)  

---

## 1. Executive Summary & Native-Omniko Design Principles

Today's **My Space** (`ProfileStudioView.tsx`, `AdaptiveInsightCards.tsx`, `BriefingBanner.tsx`) connects powerful local capabilities—morning voice briefing, energy/load estimation, 72-hour calendar/wardrobe/pantry lookahead, weekly habit tracking, journal reflection, and birthday gift matching from local memories. However, its current user experience exposes internal engineering jargon (`Preparation Cascades`, `Serendipity Gift-Memory Linker`, `Energy & Cognitive Budgeter`, `Craft Cadence`, `Hybrid Engine`, `Decision Trace`, `Archetype`) and hides useful daily actions behind developer-style telemetry (`signal_weights` 0.10–2.00, `latency_ms`, raw JSON traces).

This design package defines **three distinct, directly previewable redesign proposals**—ranging from a clean reorganization over existing APIs (**Proposal A**) to a unified today-first cockpit (**Proposal B**) to a customizable modular studio with 7-day trend visualization and 1-click cross-app actions (**Proposal C**).

### Core Design Principles
1. **100% Native Inside Omniko:** Every section, quick action, and metric stays inside Omniko's local FastAPI + SQLite + React workspace (`Sidebar`, `HeaderBar`, `Journal`, `Calendar`, `Wardrobe`, `Health`, `Pantry`). No external cloud apps or third-party trackers.
2. **English Default with Complete EN / IT Parity:** Every heading, microcopy hint, status pill, button, and explanation is authored natively in clear, conversational English and Italian—never machine-translated literalisms.
3. **Human Language Over ML Telemetry:** Normal users should never need to decode EMA weights or control-theory terms. Every adaptive insight offers a plain-language **"Why this tip?" / "Perché questo consiglio?"** popover explaining real-world causes (e.g., *"You slept 6h 20m and have 3 meetings before noon"*).
4. **Full Light & Dark Forest Theme Fidelity:** All mockups and component specs use Omniko's authentic Forest tokens (`#fbfbf8` / `#111d1c` canvas, `#ffffff` / `#1d302d` cards, `#145e50` / `#197865` primary CTAs, `#dcece3` / `#28463d` mint badges, `#146553` / `#87dfc4` accents).
5. **Explicit Local-Only Privacy Clarity:** Users can toggle strict zero-egress local processing (`local_only`) and inspect what data stays on-device in plain terms without wading through debug logs.
6. **Zero Production Code Changes in Phase R3:** `ProfileStudioView.tsx`, `AdaptiveInsightCards.tsx`, `useAdaptiveProfile.ts`, `PantryView.tsx`, `i18n.tsx`, `backend/features/profile/*`, and `backend/hybrid_engine/*` remain untouched pending user review and selection.

---

## 2. Current My Space Audit

### 2.1 Current Structure (`ProfileStudioView.tsx`)
- **Tab 1 — `Today & Insights` (`Oggi & Sintesi`):**
  - `BriefingBanner`: Morning synthesis with Weather, Today's Outfit, Agenda, Energy Envelope chip, Listen / Regenerate / Acknowledge / Read brief.
  - `AdaptiveInsightCards` 2×2 grid: `energy_budgeter`, `prep_cascades`, `craft_cadence`, `gift_linker`, each with an `(i)` button opening a technical `"Hybrid Engine Explainability"` modal (`/api/hybrid/explain`).
- **Tab 2 — `Identity & Roles` (`Chi Sono & Ruoli`):**
  - 6 preset cards (`athlete`, `musician`, `entrepreneur`, `student`, `creative`, `balanced`), custom role creator, city/briefing preferences, `Local-Only Strict` toggle.
- **Tab 3 — `Hybrid Engine` (`Motore Ibrido`):**
  - `"Evolve weights from recent signals"` button, raw `module_priority` array, raw `signal_weights` key-value map (`sleep`, `recovery`, `activity`, `calendar_load`, `craft_cadence`, `wardrobe_weather`, `gift_lookahead`), and raw `DecisionTrace` / `signalHistory` feed.
- **Shortcuts Bar:** `Journal & Ideas`, `Calendar`, `Wardrobe`, `Health`.

### 2.2 Native Omniko APIs & Data Available (Ready to Reuse or Extend)
| Domain | Existing Native Endpoints | Key Data Available |
|---|---|---|
| **Profile & Manifest** | `GET/PUT /api/profile/adaptive`, `POST /api/profile/adaptive/preset/{id}`, `POST /api/profile/adaptive/evolve`, `GET /api/profile/adaptive/ui-manifest` | Active mode, roles, weekly targets, city, briefing time/tone, `local_only`, `module_priority`, `signal_weights` |
| **Morning Briefing** | `GET /api/briefing/today`, `POST /api/briefing/generate`, `POST /api/briefing/wake-check`, `POST /api/briefing/{id}/speak`, `POST /api/briefing/{id}/ack` | Localized `text_md`, `spoken_script`, weather, recommended outfit, agenda events, `energy_budget`, `acknowledged_at` |
| **Insights & Explain** | `GET /api/hybrid/insights`, `POST /api/hybrid/explain` | `indirect_indices` (`readiness_index`, `rhythm_index`, `load_index`), `energy_budget`, 72h lookahead items, habit streaks, birthday gift matches, factor attributions |
| **Calendar & Occasions** | `GET /api/calendar/overview`, `GET/POST/PATCH/DELETE /api/calendar/events`, `GET/POST /api/calendar/occasions`, `POST /api/calendar/occasions/{id}/suggest-gifts` | Today's events, 72h upcoming events, birthdays/anniversaries, `interests`, `gift_ideas` |
| **Wardrobe & Weather** | `GET /api/wardrobe/overview`, `GET /api/wardrobe/suggest-outfit`, `POST /api/wardrobe/outfits/accept` | Weather summary + temp, suggested outfit items, 1-click outfit acceptance |
| **Journal & Signals** | `GET /api/journal/overview`, `POST /api/journal/notes`, `POST /api/journal/generate`, `POST /api/journal/signals/ingest` | Quick notes/sparks, daily journal entries, indirect sleep/recovery/activity snapshots (7–30 days) |
| **Account & Pro Apps** | `GET /api/auth/me`, `GET /api/stats/activity`, optional Pro `HealthView` / `PantryView` | Local account name/avatar, activity stats, optional HRV/sleep & low-stock pantry alerts |

---

## 3. Complete Terminology Audit & EN/IT Replacement Table

All confusing engineering metaphors, buzzwords, and awkward literal translations are **permanently retired** from visible UI copy across all three proposals:

| Legacy Term (EN) | Legacy Term (IT) | Why It Fails Users | **Approved Replacement (EN)** | **Approved Replacement (IT)** | Plain-Language Microcopy (EN / IT) |
|---|---|---|---|---|---|
| `Preparation Cascades` / `Prep Cascades` | `Cascate di Preparazione` / `Cascate 72h` | Internal engineering metaphor; users do not know what a "cascade" means for their day. | **Next 72 Hours: Action Checklist** *(short: **Upcoming Prep**)* | **Prossime 72 Ore: Cosa Preparare** *(short: **Preparazione Impegni**)* | *"Everything to check ahead of your upcoming events, outfit, and home supplies."* / *"Tutto quello che conviene preparare per i prossimi impegni, outfit e casa."* |
| `Serendipity Gift-Memory Linker` / `Memory Gifts` | `Serendipity Regali & Memoria` / `Regali memoria` | Buzzword `"Serendipity"` + robotic `"Gift-Memory Linker"` / `"regali memoria"`. | **Birthdays & Gift Ideas** | **Ricorrenze & Idee Regalo** | *"Thoughtful gift ideas matched from your local notes and past conversations."* / *"Idee regalo trovate nei tuoi appunti e conversazioni salvate sul dispositivo."* |
| `Energy & Cognitive Budgeter` / `Energy Envelope` | `Budget Energia & Cognitivo` / `Energia (Envelope)` | Financial/control-theory jargon (`Budgeter`, `Envelope`). | **Today's Energy & Focus** *(chip: **Daily Energy**)* | **Energia & Focus Oggi** *(chip: **Energia Oggi**)* | *"Physical, Mental Focus, and Creative capacity based on rest and today's schedule."* / *"Capacità Fisica, Focus Mentale e Creativa stimate da riposo e impegni di oggi."* |
| `Craft & Passion Cadence` / `Craft Drift` | `Cadenza Attività & Passioni` / `Deriva` | Vague `"Craft"`, `"Cadence"`, and `"Drift"` terminology. | **Weekly Habits & Goals** *(status: **Needs Attention**)* | **Obiettivi & Ritmo Settimanale** *(status: **Da Riprendere**)* | *"Weekly session progress for the routines and passions that matter to you."* / *"Avanzamento settimanale delle tue routine e passioni principali."* |
| `Hybrid Engine` / `Decision Trace` / `Inspect Trace` | `Motore Ibrido` / `Traccia Decisionale` / `Ispeziona Trace` | Exposes ML pipeline internals (`EMA`, `latency_ms`, `0.1–2.0` weights) as a main user tab. | **Personalization & Privacy** *(popover: **Why this tip?**)* | **Personalizzazione & Privacy** *(popover: **Perché questo consiglio?**)* | *"Adjust what Omniko prioritizes and keep everything 100% on your device."* / *"Scegli cosa mette in primo piano Omniko e mantieni tutto al 100% sul tuo dispositivo."* |
| `Archetype` | `Stile / Archetipo` | Abstract RPG/psychology term rather than practical personal setup. | **Focus Profile** *(or **Personal Mode**)* | **Profilo di Vita** *(or **Modalità Personale**)* | *"Pick a starting profile so Omniko highlights the tools you use most."* / *"Scegli un profilo di partenza per mettere in evidenza gli strumenti che usi di più."* |
| `Indirect Signals` | `Segnali Indiretti` | Abstract telemetry phrasing. | **Daily Check-In & Rhythm** | **Ritmo & Stato Giornaliero** | *"Sleep, recovery, and workload cues used locally to pace your day."* / *"Indicazioni su sonno, recupero e carico usate localmente per bilanciare la giornata."* |

---

## 4. The Three Redesign Proposals

### Proposal A — "Clean Daily Hub" (Clear Reorganization Over Existing APIs)
**Design Intent:** Minimal engineering disruption, maximum clarity upgrade. Keeps Omniko's familiar 3-tab structure and existing backend endpoints (`briefing`, `hybrid/insights`, `profile/adaptive`) while eliminating every confusing label, replacing raw ML telemetry with human-friendly controls, and upgrading visual scannability with crisp meters and plain-language explanations.

#### Layout & Navigation Flow
1. **Compact Header & Segmented Tabs:**
   - Title (`My Space` / `Spazio Personale`), active Focus Profile pill (`Entrepreneur · Strategy` / `Imprenditore · Strategia`), quick **Account** & **Refresh** controls.
   - Clean 3-tab bar:
     1. **Today & Summary** / **Oggi & Sintesi**
     2. **Focus Profile & Roles** / **Profilo & Ruoli**
     3. **Personalization & Privacy** / **Personalizzazione & Privacy** *(replaces `Hybrid Engine`)*
   - Quick app pills (`Journal & Ideas`, `Calendar`, `Wardrobe`, `Health`).
2. **Tab 1 — Today & Summary:**
   - **Morning Briefing Card:** Clean status badge (`Morning Briefing · Today`), `Listen` / `Stop` voice button, `Regenerate`, `Mark read`, `Read brief` expander, and 4 quick-context chips (`Weather`, `Today's Outfit`, `Today's Agenda`, `Daily Energy`).
   - **2×2 Clear Insight Cards:**
     - **Today's Energy & Focus:** Replaces `Budgeter` with 3 visual SVG bar/arc gauges (`Physical`, `Mental Focus`, `Creative`) + best focus window pill (`Best focus: Morning deep work`) + plain-language overload notice when schedule is heavy.
     - **Next 72 Hours: Action Checklist:** Replaces `Preparation Cascades` with interactive checkable rows linked directly to `Wardrobe`, `Calendar`, `Pantry`, or `Journal`.
     - **Weekly Habits & Goals:** Replaces `Craft Cadence` with clear `sessions / weekly target` progress bars and friendly status pills (`On track`, `Warming up`, `Needs attention`).
     - **Birthdays & Gift Ideas:** Replaces `Serendipity Gift-Memory Linker` with clean upcoming-occasion cards showing person, days left, suggested gift idea, and a human note (`Matched from your journal note`).
   - **Plain-Language `"Why this tip?"` Popover:** Replaces `"Hybrid Engine Explainability"` modal with bulleted real-life reasons (e.g., *"3 meetings scheduled before 13:00"*, *"6h 25m sleep logged"*), plus an optional collapsed `"Technical details"` disclosure for power users.
3. **Tab 2 — Focus Profile & Roles:**
   - **Focus Profile Selector** (6 clear cards replacing `Archetype`), **My Routines & Passions** editor (role label, category, weekly target, keywords), and **Daily Briefing & Location** settings (`City`, `Briefing Time`, `Tone`, `Wake-up briefing`).
4. **Tab 3 — Personalization & Privacy:**
   - Replaces raw `signal_weights` (`0.1–2.0`) and `DecisionTrace` with **4 plain-language priority sliders** (`Sleep & Recovery`, `Schedule Load`, `Weekly Habits`, `Birthdays & Prep`), a prominent **Local-Only Strict Privacy Card** (`Zero cloud calls · Data stays in local SQLite`), and a human-readable **"Recent Adaptations"** timeline instead of raw delta math.

#### Proposal A — Feature & Data Mapping
| UI Section / Interaction | What It Does | Native Omniko Endpoint / Data Used | User Value | Replaces / Removes |
|---|---|---|---|---|
| **Morning Briefing Card** | Displays today's weather, outfit, agenda count, daily energy score, audio playback, and read/ack controls | `GET /api/briefing/today`, `POST /api/briefing/generate`, `POST /api/briefing/{id}/speak`, `POST /api/briefing/{id}/ack` | Instant morning orientation in one scannable card | Removes `Energy Envelope` chip label -> `Daily Energy` / `Energia Oggi` |
| **Today's Energy & Focus Card** | Visualizes Physical, Mental Focus, and Creative % via SVG gauges + best focus window pill | `GET /api/hybrid/insights` (`energy_budget.physical_budget`, `cognitive_budget`, `creative_budget`, `recommended_focus_window`) | Helps user pace demanding work vs light tasks | Replaces `Energy & Cognitive Budgeter` and raw `morning_deep_work` token |
| **Next 72 Hours: Action Checklist** | Lists concrete 72-hour prep tasks (outfit check, pantry low-stock, gift prep, meeting prep) with 1-click navigation | `GET /api/hybrid/insights` (`prep_cascades.cascades[]`) | Prevents last-minute surprises across Wardrobe, Calendar & Pantry | Replaces `Preparation Cascades` / `Cascate di Preparazione` |
| **Weekly Habits & Goals Card** | Tracks weekly target completion for each user routine/role with progress bars and status badges | `GET /api/hybrid/insights` (`craft_cadence.roles[]`) + `PUT /api/profile/adaptive` | Keeps personal hobbies/goals visible alongside work | Replaces `Craft & Passion Cadence` / `Drift` jargon |
| **Birthdays & Gift Ideas Card** | Shows upcoming birthdays/occasions with matched gift ideas and source note hint | `GET /api/hybrid/insights` (`gift_links.links[]`) + `/api/calendar/occasions` | Surfaces thoughtful gift ideas before it's too late | Replaces `Serendipity Gift-Memory Linker` / `regali memoria` |
| **"Why this tip?" Popover** | Shows human-readable bullet points behind any card's recommendation | `POST /api/hybrid/explain` (mapped to friendly labels) | Builds trust without overwhelming users with JSON traces | Replaces `Hybrid Engine Explainability` modal |
| **Personalization & Privacy Tab** | Priority sliders, Local-Only privacy switch, and plain-language adaptation feed | `GET/PUT /api/profile/adaptive`, `POST /api/profile/adaptive/evolve`, `/api/profile/adaptive/ui-manifest` | Gives users clear control over priorities & privacy | Removes `Hybrid Engine` tab, raw `module_priority`, `signal_weights` map, and `DecisionTrace` panel |

---

### Proposal B — "Personal Command Cockpit" (Today-First 2-Column Action Workspace)
**Design Intent:** Designed around how people actually start their day. Eliminates the 3-tab barrier on entry—opening My Space lands immediately in a unified **Today Cockpit** where your schedule, suggested outfit, 72h checklist, energy rings, habits, birthdays, and quick Journal note capture live together in a balanced 2-column layout. Profile setup & privacy tuning move into a clean slide-over **Preferences & Profile Drawer**.

#### Layout & Navigation Flow
1. **Top Hero Command Strip:**
   - Warm personalized greeting (`Good morning, Matteo` / `Buongiorno, Matteo`) + date + city weather pill (`Milan · 19°C Partly Cloudy`).
   - Integrated **Morning Briefing Audio & Summary Bar** (`Listen`, `Read brief`, `Mark read`) + **Focus Mode** pill + **`Customize Space`** button (opens Profile & Privacy drawer).
2. **2-Column Action Cockpit (Desktop 7/5 split, single-column responsive on mobile):**
   - **Left Column (What Needs Action Today):**
     - **Today's Plan & Outfit Strip:** Compact side-by-side preview of today's suggested outfit (with 1-click **`Wear Today`** action calling `/api/wardrobe/outfits/accept`) and next calendar blocks (`09:30 Product Review`, `13:00 Lunch with Luca`, `18:00 Guitar Practice`).
     - **Next 72 Hours: Action Checklist:** Interactive checkboxes for upcoming prep items (`Confirm dinner reservation`, `Steam navy blazer`, `Pick up Luca's gift`), each linked to its native Omniko view.
     - **Quick Capture to Journal:** Inline input (`"Jot down a thought, spark, or energy check-in..."` + mood/tag chips + **`Save to Journal`**) calling `POST /api/journal/notes` without leaving My Space!
   - **Right Column (Capacity, Habits & Relationships):**
     - **Today's Energy & Focus Rings:** 3 SVG circular rings (`Physical 78%`, `Mental Focus 84%`, `Creative 72%`) + recommended window banner + `"Why?"` popover.
     - **Weekly Habits & Goals:** Clean habit rows with quick **`+1 Session`** logging trigger and target bars.
     - **Birthdays & Gift Ideas:** Upcoming occasions with 1-click **`Suggest More Ideas`** (`/api/calendar/occasions/{id}/suggest-gifts`) or **`Open Calendar`**.
3. **Slide-Over "Profile, Roles & Privacy" Drawer (Secondary Surface):**
   - Keeps daily view clutter-free while retaining full editing for Focus Profile presets, Custom Roles, Briefing Voice/Time, and Local-Only Strict toggle.

#### Proposal B — Feature & Data Mapping
| UI Section / Interaction | What It Does | Native Omniko Endpoint / Data Used | User Value | Replaces / Removes |
|---|---|---|---|---|
| **Hero Command Strip + Audio Bar** | Combines greeting, live weather, audio briefing controls, and `Customize Space` drawer trigger | `GET /api/auth/me`, `GET /api/briefing/today`, `POST /api/briefing/{id}/speak` | Sub-2-second morning check-in with zero tab switching | Replaces separate Header + Briefing banner stacking |
| **Today's Plan & Outfit Strip** | Shows chronological agenda alongside weather-matched outfit with 1-click `Wear Today` confirmation | `GET /api/calendar/overview`, `GET /api/wardrobe/suggest-outfit`, `POST /api/wardrobe/outfits/accept` | Turns passive recommendation into an immediate daily decision | Replaces passive `"Open Wardrobe"` link-only chip |
| **Next 72 Hours: Action Checklist** | Interactive prep tasks across Calendar, Wardrobe & Pantry with completion state | `GET /api/hybrid/insights` (`prep_cascades`) + Pantry signals | Keeps near-term prep actionable in one list | Replaces `Preparation Cascades` / `Cascate di Preparazione` |
| **Inline Quick Capture to Journal** | Saves a quick note, spark, or daily reflection tag directly from My Space | `POST /api/journal/notes`, `GET /api/journal/overview` | Captures fleeting ideas in 3 seconds without navigation friction | Replaces having to leave My Space to jot a note |
| **Energy & Focus SVG Rings** | Radial progress rings for Physical, Mental Focus, and Creative bandwidth + `"Why?"` popover | `GET /api/hybrid/insights` (`energy_budget`) + `POST /api/hybrid/explain` | Instant visual balance check at a glance | Replaces `Energy & Cognitive Budgeter` numeric boxes |
| **Weekly Habits & Goals (+1 Log)** | Shows weekly habit completion and lets users log a session or jump to Calendar | `GET /api/hybrid/insights` (`craft_cadence`) + `POST /api/journal/signals/ingest` | Encourages consistency without extra screens | Replaces `Craft & Passion Cadence` read-only bars |
| **Birthdays & Gift Ideas** | Displays upcoming occasions, gift suggestions from local notes, and `More Ideas` button | `GET /api/hybrid/insights` (`gift_links`), `POST /api/calendar/occasions/{id}/suggest-gifts` | Makes relationship care effortless | Replaces `Serendipity Gift-Memory Linker` |
| **Customize Space Drawer** | Houses Focus Profile presets, Custom Roles, Briefing prefs, and Local-Only Strict switch | `GET/PUT /api/profile/adaptive`, `POST /api/profile/adaptive/preset/{id}` | Keeps settings accessible yet out of the daily workspace | Replaces the persistent `Identity & Roles` + `Hybrid Engine` tabs |

---

### Proposal C — "Modular Personal OS Studio" (Complete Redesign with Modular Pillars, 7-Day Trend & Cross-App Actions)
**Design Intent:** A full next-generation redesign of My Space as Omniko's true **Personal OS Studio**. Organizes life into customizable, toggleable **Modular Pillar Widgets**, introduces a **7-Day Rhythm & Load SVG Trend Chart**, embeds **1-click native cross-app actions** across every pillar, and provides a dedicated **"How Omniko Adapts & Privacy"** studio view where users control visibility, module priority, and local-only guarantees transparently.

#### Layout & Navigation Flow
1. **Studio Header & 3 View Modes:**
   - **Overview Studio** / **Panoramica Studio** *(Customizable modular grid)*
   - **7-Day Rhythm & Load** / **Ritmo 7 Giorni & Carico** *(Trend analytics from local snapshots)*
   - **How Omniko Adapts & Privacy** / **Come si Adatta & Privacy** *(Focus Profile, Roles, Pillar Visibility, Local-Only Trust Center)*
   - Top-right **`Customize Widgets`** toggle allowing users to show/hide or reorder pillar cards directly (persisted via `ui_manifest.module_priority` / `dashboard_cards`).
2. **Overview Studio — 6 Modular Pillar Widgets (with 1-Click Actions):**
   - **Pillar 1 — Morning Synthesis & Audio (Full-Width Hero Card):** Greeting, live weather badge, audio briefing player with progress indicator, key takeaway bullets, and `Mark Read` / `Regenerate`.
   - **Pillar 2 — Today's Energy & Focus + 7-Day Sparkline:** Physical, Mental Focus, and Creative meters paired with a compact 7-day readiness sparkline and `"Why this tip?"` plain-language drawer.
   - **Pillar 3 — Next 72 Hours: Action Checklist:** Grouped upcoming commitments (`Today`, `Tomorrow`, `In 2 days`) across Calendar, Wardrobe, and optional Pantry alerts, with check-off and direct deep links.
   - **Pillar 4 — Wardrobe & Weather Fit:** Shows weather-matched outfit pieces (`Navy Merino Knit`, `Chino Trousers`, `White Sneakers`) with 1-click **`Accept Today's Outfit`** and **`Swap Outfit`** buttons.
   - **Pillar 5 — Journal & Sparks:** Displays today's reflection prompt or latest note + 1-click **`Save Spark`** quick composer and **`Open Full Journal`**.
   - **Pillar 6 — Weekly Habits & Birthdays Split:** Upper section tracks weekly habit targets with **`Log Session`**; lower section tracks upcoming birthdays with **`Add Gift Note`** / **`More Gift Ideas`**.
3. **7-Day Rhythm & Load View (New Section):**
   - Interactive inline `<svg>` multi-series chart plotting the last 7 days of **Readiness**, **Daily Load**, and **Habit Consistency** (`indirect_signal_snapshots` + `calendar_events` + `daily_journal_entries`), with interactive day selection showing that day's summary, sleep/recovery cues, and completed sessions.
4. **How Omniko Adapts & Privacy View (New Transparency & Control Studio):**
   - **Focus Profile & Custom Roles** builder.
   - **Pillar Priority & Visibility Matrix:** Users can reorder and toggle pillars on/off (`Calendar`, `Wardrobe`, `Journal`, `Health`, `Pantry`).
   - **Plain-Language Adaptation Controls:** Human toggles (`Balance workload around sleep`, `Surface gift reminders 14 days ahead`, `Highlight rainy-day outfits`) instead of raw `0.1–2.0` float weights.
   - **On-Device Trust Ledger:** Clear visual card confirming `Local-Only Strict` status, local SQLite storage footprint, and a plain-language `"What changed recently"` audit list.

#### Proposal C — Feature & Data Mapping
| UI Section / Interaction | What It Does | Native Omniko Endpoint / Data Used | User Value | Replaces / Removes |
|---|---|---|---|---|
| **Customize Widgets Bar** | Lets user toggle/reorder visible pillar cards inside My Space | `GET /api/profile/adaptive/ui-manifest`, `PUT /api/profile/adaptive` | Adapts the workspace to different lifestyles (Student vs Entrepreneur vs Musician) | Replaces static rigid 2×2 card order |
| **Morning Synthesis & Audio Hero** | Combines greeting, audio player, weather, and top 3 takeaways in one calm hero | `GET /api/briefing/today`, `POST /api/briefing/{id}/speak`, `POST /api/briefing/{id}/ack` | Clear daily starting point without visual clutter | Replaces stacked Header + verbose Markdown banner |
| **7-Day Rhythm & Load SVG Chart** | Interactive 7-day chart of Readiness, Schedule Load, and Habit Momentum | `GET /api/journal/overview?days=7` (`snapshots`), `GET /api/hybrid/insights` (`indirect_indices`) | Reveals weekly burnout/recovery patterns impossible to see in single-day cards | **New capability** (replaces opaque `rhythm_index` number) |
| **Wardrobe & Weather Fit Widget** | Shows today's weather + recommended pieces + `Accept Outfit` / `Swap` buttons | `GET /api/wardrobe/overview`, `GET /api/wardrobe/suggest-outfit`, `POST /api/wardrobe/outfits/accept` | 1-click daily outfit confirmation right inside My Space | Replaces text-only outfit chip |
| **Journal & Sparks Widget** | Surfaces today's prompt/recent note + instant `Save Spark` input | `GET /api/journal/overview`, `POST /api/journal/notes`, `POST /api/journal/generate` | Turns My Space into a creative & reflective loop | Replaces external shortcut-only button |
| **Next 72 Hours: Action Checklist** | Time-grouped 72h action list (Events, Outfit, Pantry low-stock) with check-off | `GET /api/hybrid/insights` (`prep_cascades`) + Calendar/Pantry | Zero missed deadlines or forgotten items | Replaces `Preparation Cascades` / `Cascate di Preparazione` |
| **Weekly Habits + Birthdays & Gift Ideas** | 1-click `Log Session` on habits + `Add Gift Note` / `More Ideas` on upcoming occasions | `GET /api/hybrid/insights` (`craft_cadence`, `gift_links`), `POST /api/calendar/occasions/{id}/suggest-gifts` | Combines personal growth and relationships cleanly | Replaces `Craft Cadence` & `Serendipity Gift-Memory Linker` |
| **How Omniko Adapts & Privacy** | Plain-language adaptation toggles, pillar ordering, Focus Profile, and On-Device Trust Ledger | `GET/PUT /api/profile/adaptive`, `POST /api/profile/adaptive/evolve`, `GET /api/auth/me` | Total user agency & privacy clarity with zero ML jargon | Replaces `Hybrid Engine` tab, `Archetype`, and raw `DecisionTrace` |

---

## 5. Side-by-Side Comparison Matrix

| Criterion | Proposal A: Clean Daily Hub | Proposal B: Personal Command Cockpit | Proposal C: Modular Personal OS Studio |
|---|---|---|---|
| **Primary UX Paradigm** | Reorganized 3-tab hub | Today-first 2-column action cockpit + drawer | Modular customizable studio + 7-day analytics |
| **Default Landing Screen** | Briefing + 2×2 clean insight cards | Hero + Today Timeline + Energy Rings + Quick Note | Hero + Customizable Pillar Grid + 1-click actions |
| **Learning Curve** | Lowest (familiar layout, clear words) | Low-Medium (immediate daily utility) | Medium (richer studio, customizable layout) |
| **Backend Changes Required** | **Zero** (100% existing endpoints + i18n/UI) | **Minimal** (uses existing endpoints; optional outfit/note shortcuts) | **Light** (7-day snapshot series & widget prefs already largely in DB/manifest) |
| **Cross-App 1-Click Actions** | Navigation links to views | `Wear Today`, `Save to Journal`, `+1 Session`, `More Gift Ideas` | Full 1-click actions across Briefing, Wardrobe, Journal, Habits, Calendar |
| **Trend Visualization** | Single-day bars | Single-day SVG rings + timeline | Interactive 7-day Rhythm & Load SVG chart + rings |
| **Pro Module Enrichment** | Optional Health shortcut + Pantry checklist items | Optional Health recovery cue + Pantry prep items | Dedicated optional Health & Pantry pillar cards (cleanly hidden when Core) |
| **Mobile / Tablet Fit** | Clean stacked cards | Timeline first, metrics below | Responsive modular grid + bottom-friendly pills |

### Recommended Adoption Strategy
- **Immediate Quick Win (Option 1 — Proposal A):** If the priority is shipping clarity and eliminating confusing jargon immediately with minimal frontend risk, Proposal A can be implemented almost purely in `ProfileStudioView.tsx`, `AdaptiveInsightCards.tsx`, `BriefingBanner.tsx`, and `i18n.tsx` on top of existing endpoints.
- **Recommended Long-Term Target (Option 2 — Proposal B → Proposal C):** **Proposal B** delivers the sharpest everyday utility (today's agenda, outfit, checklist, and quick journal capture on one screen without tabs), while **Proposal C** adds the 7-day Rhythm & Load chart and modular widget customization. Adopting **Proposal B's 2-column Cockpit** as the default landing view enriched with **Proposal C's 7-day Rhythm chart & plain-language Adaptation Studio** provides the strongest native Personal OS experience inside Omniko.

---

## 6. Interactive HTML/SVG Mockup Gallery

All mockups are self-contained (zero CDN/network dependencies), default to **English (`en`)**, and include interactive **EN / IT** and **Light / Dark** switchers plus query parameter support (`?lang=en|it&theme=light|dark`):

- `docs/design/my-space-redesign/index.html` — Side-by-side gallery & interactive launcher
- `docs/design/my-space-redesign/proposal-a-clean-hub.html` — Proposal A interactive mockup
- `docs/design/my-space-redesign/proposal-b-command-cockpit.html` — Proposal B interactive mockup
- `docs/design/my-space-redesign/proposal-c-modular-os.html` — Proposal C interactive mockup
