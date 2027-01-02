"""Morning Voice & Text Briefing service: profile-adapted, hybrid deterministic + optional AI."""
from __future__ import annotations

import json
import re
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

import database
import pro_bridge
import voice_engine
import weather as weather_mod
from features.calendar import repository as cal_repo
from features.calendar import service as cal_service
from features.journal import repository as journal_repo
from features.journal import signals as journal_signals
from features.profile import service as profile_service
from features.wardrobe import repository as wardrobe_repo
from features.wardrobe import service as wardrobe_service
from hybrid_engine import deterministic as det
from hybrid_engine import orchestrator as orch
from . import repository as repo
from .speech_formatter import format_briefing_for_speech


def _norm_lang(lang: Optional[str]) -> str:
    return "it" if (lang or "en").strip().lower().startswith("it") else "en"


def _parse_hhmm(raw: Any, default: str = "07:30") -> str:
    s = str(raw or "").strip()
    m = re.match(r"^(\d{1,2}):(\d{2})$", s)
    if m:
        hh, mm = int(m.group(1)), int(m.group(2))
        if 0 <= hh <= 23 and 0 <= mm <= 59:
            return f"{hh:02d}:{mm:02d}"
    return default


def _resolve_wake_config(profile: Dict[str, Any], settings: Dict[str, str]) -> Tuple[bool, str]:
    prefs = profile.get("preferences") if isinstance(profile.get("preferences"), dict) else {}
    pref_wake = prefs.get("wake_briefing_enabled")
    cfg_wake = str(settings.get("wake_briefing_enabled") or "on").strip().lower()
    enabled = (bool(pref_wake) if pref_wake is not None else True) and (
        cfg_wake not in ("off", "0", "false", "no")
    )
    wake_time = _parse_hhmm(
        prefs.get("briefing_time") or settings.get("wake_briefing_time") or "07:30",
        default="07:30",
    )
    return enabled, wake_time


def is_wake_briefing_due(
    owner_id: str = "default",
    *,
    local_hhmm: Optional[str] = None,
    force_window: bool = False,
) -> bool:
    """Fast synchronous check for `/api/status` and `wake-check` pre-filtering."""
    clean_owner = (owner_id or "default").strip() or "default"
    prof = profile_service.get_adaptive_profile(clean_owner)["profile"]
    try:
        settings = database.get_settings() or {}
    except Exception:
        settings = {}
    enabled, wake_time = _resolve_wake_config(prof, settings)
    if not enabled:
        return False

    now_hhmm = _parse_hhmm(local_hhmm or datetime.now().strftime("%H:%M"), default="12:00")
    if not force_window and now_hhmm < wake_time:
        return False

    today_str = datetime.now().date().isoformat()
    existing = repo.get_briefing_by_date(clean_owner, today_str)
    if existing and str(existing.get("acknowledged_at") or "").strip():
        return False
    return True


def _load_pantry_signals(owner_id: str) -> Dict[str, Any]:
    pantry_svc = pro_bridge.optional_import("features.pantry.service")
    if pantry_svc is not None and hasattr(pantry_svc, "get_cascade_pantry_signals"):
        try:
            return pantry_svc.get_cascade_pantry_signals(owner_id=owner_id, days=3)
        except Exception:
            return {}
    return {}


def _format_event_time(ev: Dict[str, Any]) -> str:
    s = str(ev.get("start_at") or "").strip()
    if ev.get("all_day") or len(s) == 10:
        return "All-day"
    if "T" in s:
        return s.split("T", 1)[1][:5]
    return s[:16]


def _tone_greeting(tone: str, role_summary: str, is_it: bool) -> str:
    t = (tone or "neutral_warm").lower()
    if is_it:
        if t == "coach_energetic":
            return f"Buongiorno! Modalità {role_summary}: prontezza e carico di oggi sotto controllo."
        if t == "creative_warm":
            return f"Buongiorno! Spazio creativo per {role_summary}: proteggi il flusso e la tua pratica."
        if t == "executive_crisp":
            return f"Buongiorno — briefing operativo ({role_summary}): priorità, banda cognitiva e preparativi."
        if t == "mentor_clear":
            return f"Buongiorno — piano chiaro per {role_summary}: ritmo di studio, energia e scadenze."
        return f"Buongiorno! Ecco il tuo briefing adattivo ({role_summary})."
    if t == "coach_energetic":
        return f"Good morning! {role_summary} mode active — let's align training load with today's readiness."
    if t == "creative_warm":
        return f"Good morning! Warm creative window for {role_summary} — protect your flow and craft today."
    if t == "executive_crisp":
        return f"Good morning — executive briefing ({role_summary}): agenda, cognitive budget, and prep."
    if t == "mentor_clear":
        return f"Good morning — clear study & focus plan for {role_summary}."
    return f"Good morning! Here is your adaptive briefing ({role_summary})."


def _tone_closing(tone: str, focus_window: str, craft_noun: str, is_it: bool) -> str:
    t = (tone or "neutral_warm").lower()
    if is_it:
        if t == "coach_energetic":
            return f"Finestra consigliata ({craft_noun}): {focus_window}. Idratati e spingi con intelligenza!"
        if t == "creative_warm":
            return f"Proteggi la tua sessione di {craft_noun}: finestra ideale '{focus_window}'."
        if t == "executive_crisp":
            return f"Esecuzione consigliata: finestra '{focus_window}' per {craft_noun}. Zero dispersioni."
        return f"Buona giornata! Focus consigliato per {craft_noun}: {focus_window}."
    if t == "coach_energetic":
        return f"Recommended {craft_noun} window: {focus_window}. Fuel well and train smart!"
    if t == "creative_warm":
        return f"Protect an uninterrupted {craft_noun} block during '{focus_window}'."
    if t == "executive_crisp":
        return f"Target execution: lock '{focus_window}' for {craft_noun} and guard cognitive bandwidth."
    return f"Have a focused day! Best window for {craft_noun}: {focus_window}."


def _ordered_section_keys(manifest: Dict[str, Any]) -> List[str]:
    """Order briefing sections dynamically from `manifest.module_priority` & `dashboard_cards`."""
    mod_prio = [str(m).lower() for m in (manifest.get("module_priority") or [])]
    cards = [str(c).lower() for c in (manifest.get("dashboard_cards") or [])]
    archetype = str(manifest.get("archetype") or "balanced").lower()

    if archetype == "athlete":
        return ["energy", "cadence", "weather", "outfit", "agenda", "cascades", "gifts"]
    if archetype == "musician":
        return ["agenda", "cadence", "energy", "cascades", "weather", "outfit", "gifts"]
    if archetype == "entrepreneur":
        return ["agenda", "energy", "cascades", "gifts", "weather", "outfit", "cadence"]

    score: Dict[str, int] = {
        "energy": 50,
        "weather": 45,
        "outfit": 44,
        "agenda": 48,
        "cadence": 42,
        "cascades": 40,
        "gifts": 35,
    }
    mod_map = {
        "health": "energy",
        "calendar": "agenda",
        "wardrobe": "outfit",
        "journal": "cadence",
    }
    for idx, m in enumerate(mod_prio):
        sec = mod_map.get(m)
        if sec:
            score[sec] += max(0, 20 - idx * 3)
            if sec == "outfit":
                score["weather"] += max(0, 20 - idx * 3)
    card_map = {
        "energy_budgeter": "energy",
        "craft_cadence": "cadence",
        "outfit_weather": "outfit",
        "prep_cascades": "cascades",
        "gift_linker": "gifts",
    }
    for idx, c in enumerate(cards):
        sec = card_map.get(c)
        if sec:
            score[sec] += max(0, 15 - idx * 2)

    canonical = ["energy", "agenda", "weather", "outfit", "cadence", "cascades", "gifts"]
    ordered = sorted(canonical, key=lambda k: (-score[k], canonical.index(k)))
    # Always keep weather adjacent right before outfit
    if "weather" in ordered and "outfit" in ordered:
        ordered.remove("weather")
        idx_o = ordered.index("outfit")
        ordered.insert(idx_o, "weather")
    return ordered


def _compose_deterministic_briefing(
    *,
    date_str: str,
    lang: str,
    profile: Dict[str, Any],
    manifest: Dict[str, Any],
    weather_data: Dict[str, Any],
    outfit_data: Dict[str, Any],
    events_today: List[Dict[str, Any]],
    indices: Dict[str, Any],
    energy_budget: Dict[str, Any],
    prep_cascades: Dict[str, Any],
    craft_cadence: Dict[str, Any],
    gift_links: Dict[str, Any],
) -> Dict[str, Any]:
    is_it = _norm_lang(lang) == "it"
    archetype = str(profile.get("archetype") or "balanced")
    tone = str(manifest.get("briefing_tone") or "neutral_warm")
    role_summary = str(manifest.get("display_role_summary") or archetype)
    terms = manifest.get("terminology") if isinstance(manifest.get("terminology"), dict) else {}
    craft_noun = str(
        terms.get("craft_noun_it" if is_it else "craft_noun_en")
        or ("Attività" if is_it else "Focus")
    )

    greeting = _tone_greeting(tone, role_summary, is_it)
    raw_focus_window = str(energy_budget.get("recommended_focus_window") or "morning_deep_work")
    human_focus_window = format_briefing_for_speech(raw_focus_window, lang) or raw_focus_window
    closing = _tone_closing(tone, human_focus_window, craft_noun, is_it)

    # Build each section in markdown + concise spoken sentence
    md_sections: Dict[str, str] = {}
    spoken_sections: Dict[str, str] = {}

    # 1. Weather
    if weather_data.get("available"):
        w_sum = str(weather_data.get("summary_text") or "")
        md_sections["weather"] = (f"### Meteo\n- {w_sum}" if is_it else f"### Weather\n- {w_sum}")
        spoken_sections["weather"] = (f"Meteo: {w_sum}." if is_it else f"Weather: {w_sum}.")
    else:
        reason = str(weather_data.get("reason") or "unavailable")
        if reason == "local_only":
            md_sections["weather"] = (
                "### Meteo\n- Modalità Privacy Solo Locale attiva (nessuna chiamata meteo esterna senza cache)."
                if is_it else
                "### Weather\n- Local-only privacy mode active (no uncached external weather call)."
            )
            spoken_sections["weather"] = ""
        elif reason == "no_city":
            md_sections["weather"] = (
                "### Meteo\n- Imposta la tua città nel Profilo o nelle Impostazioni per il meteo automatico."
                if is_it else
                "### Weather\n- Set your city in Profile or Settings to enable weather-aware suggestions."
            )
            spoken_sections["weather"] = ""
        else:
            md_sections["weather"] = (
                "### Meteo\n- Previsioni temporaneamente non disponibili."
                if is_it else
                "### Weather\n- Weather forecast temporarily unavailable."
            )
            spoken_sections["weather"] = ""

    # 2. Outfit
    top_outfits = outfit_data.get("outfits") or []
    if top_outfits:
        best = top_outfits[0]
        piece_names = [str(it.get("name") or "") for it in (best.get("items") or []) if it.get("name")]
        combo_txt = ", ".join(piece_names)
        dc = str(best.get("occasion_label") or outfit_data.get("target_dress_code") or "casual")
        md_sections["outfit"] = (
            f"### Outfit Consigliato ({dc})\n- **{combo_txt}** (punteggio {best.get('score', 0)}/100)"
            if is_it else
            f"### Outfit Suggestion ({dc})\n- **{combo_txt}** (score {best.get('score', 0)}/100)"
        )
        spoken_sections["outfit"] = (
            f"Per oggi ti consiglio come outfit {dc}: {combo_txt}."
            if is_it else
            f"For today's {dc} context, your top outfit is {combo_txt}."
        )
    else:
        md_sections["outfit"] = (
            "### Outfit\n- Nessun capo nel Guardaroba: aggiungi i tuoi capi per suggerimenti su misura."
            if is_it else
            "### Outfit\n- No wardrobe items yet: add pieces in Smart Wardrobe for tailored outfits."
        )
        spoken_sections["outfit"] = ""

    # 3. Agenda
    if events_today:
        ev_lines = [
            f"- **{_format_event_time(ev)}** · {ev.get('title')}"
            + (f" ({ev.get('location')})" if ev.get("location") else "")
            for ev in events_today[:6]
        ]
        md_sections["agenda"] = (
            f"### Agenda ({len(events_today)} impegni)\n" + "\n".join(ev_lines)
            if is_it else
            f"### Agenda ({len(events_today)} events)\n" + "\n".join(ev_lines)
        )
        first_titles = ", ".join(str(e.get("title") or "") for e in events_today[:3])
        spoken_sections["agenda"] = (
            f"Hai {len(events_today)} impegni oggi, a partire da {first_titles}."
            if is_it else
            f"You have {len(events_today)} events today, including {first_titles}."
        )
    else:
        md_sections["agenda"] = (
            "### Agenda\n- Nessun impegno in calendario oggi: giornata libera per le tue priorità."
            if is_it else
            "### Agenda\n- Clear calendar today: open space for deep focus."
        )
        spoken_sections["agenda"] = (
            "Il calendario di oggi è libero." if is_it else "Your calendar is clear today."
        )

    # 4. Energy & Readiness
    env_score = energy_budget.get("energy_envelope", 60.0)
    phys_b = energy_budget.get("physical_budget", 60.0)
    cog_b = energy_budget.get("cognitive_budget", 60.0)
    readiness = indices.get("readiness_index", 65.0)
    warnings = energy_budget.get("overload_warnings") or []
    warn_txt = ""
    if warnings:
        first_w = warnings[0]
        warn_msg = first_w.get("message_it" if is_it else "message_en") or ""
        warn_txt = f"\n- **Alert:** {warn_msg}"
    md_sections["energy"] = (
        f"### Energia & Prontezza\n"
        f"- **Envelope:** {env_score}/100 · **Prontezza:** {readiness}/100 · **Fisico:** {phys_b}/100 · **Cognitivo:** {cog_b}/100"
        f"{warn_txt}"
        if is_it else
        f"### Energy & Readiness\n"
        f"- **Envelope:** {env_score}/100 · **Readiness:** {readiness}/100 · **Physical:** {phys_b}/100 · **Cognitive:** {cog_b}/100"
        f"{warn_txt}"
    )
    spoken_sections["energy"] = (
        f"Energia complessiva {int(round(env_score))} su 100, prontezza {int(round(readiness))}."
        if is_it else
        f"Energy envelope is {int(round(env_score))} out of 100, with readiness at {int(round(readiness))}."
    )

    # 5. Craft & Passion Cadence
    role_rows = craft_cadence.get("roles") or []
    if role_rows:
        c_lines = [
            f"- **{r['label']}:** {r['sessions_last_7d']}/{r['target_per_week']} "
            + ("sessioni (7g)" if is_it else "sessions (7d)")
            + f" · momentum {r['momentum_score']}/100 ({r['status']})"
            for r in role_rows[:4]
        ]
        md_sections["cadence"] = (
            f"### Ritmo {craft_noun}\n" + "\n".join(c_lines)
            if is_it else
            f"### {craft_noun} Cadence\n" + "\n".join(c_lines)
        )
        lead_r = role_rows[0]
        spoken_sections["cadence"] = (
            f"Sul fronte {lead_r['label']} sei a {lead_r['sessions_last_7d']} su {lead_r['target_per_week']} sessioni settimanali."
            if is_it else
            f"For {lead_r['label']}, you are at {lead_r['sessions_last_7d']} of {lead_r['target_per_week']} sessions this week."
        )
    else:
        md_sections["cadence"] = ""
        spoken_sections["cadence"] = ""

    # 6. Preparation Cascades
    cascades = prep_cascades.get("cascades") or []
    if cascades:
        cas_lines = [
            f"- [{c['priority']}] {c.get('title_it' if is_it else 'title_en')}"
            for c in cascades[:4]
        ]
        md_sections["cascades"] = (
            "### Preparazione Anticipata (72h)\n" + "\n".join(cas_lines)
            if is_it else
            "### Preparation Cascades (72h)\n" + "\n".join(cas_lines)
        )
        spoken_sections["cascades"] = (
            f"In preparazione hai {len(cascades)} azioni anticipate, prima fra tutte: {cascades[0].get('title_it' if is_it else 'title_en')}."
            if is_it else
            f"You have {len(cascades)} upcoming preparation steps, starting with: {cascades[0].get('title_en')}."
        )
    else:
        md_sections["cascades"] = ""
        spoken_sections["cascades"] = ""

    # 7. Gift & Occasion Nudges
    links = gift_links.get("links") or []
    if links:
        g_lines = [
            f"- **{lk['person_name']}** ({lk['occasion_type']}, tra {lk['days_until']}g): {(lk.get('candidate_gifts') or [''])[0]}"
            if is_it else
            f"- **{lk['person_name']}** ({lk['occasion_type']}, in {lk['days_until']}d): {(lk.get('candidate_gifts') or [''])[0]}"
            for lk in links[:3]
        ]
        md_sections["gifts"] = (
            "### Ricorrenze & Idee Regalo\n" + "\n".join(g_lines)
            if is_it else
            "### Occasions & Gift Nudges\n" + "\n".join(g_lines)
        )
        spoken_sections["gifts"] = (
            f"Promemoria ricorrenze: {links[0]['person_name']} tra {links[0]['days_until']} giorni."
            if is_it else
            f"Upcoming occasion: {links[0]['person_name']} in {links[0]['days_until']} days."
        )
    else:
        md_sections["gifts"] = ""
        spoken_sections["gifts"] = ""

    order = _ordered_section_keys(manifest)
    title_line = (
        f"## Morning Briefing · {date_str} ({role_summary})"
        if not is_it else
        f"## Briefing Mattutino · {date_str} ({role_summary})"
    )

    md_parts = [title_line, greeting]
    for sec_key in order:
        sec_txt = md_sections.get(sec_key)
        if sec_txt:
            md_parts.append(sec_txt)
    md_parts.append(f"---\n{closing}")

    spoken_parts = [greeting]
    for sec_key in order:
        sp_txt = spoken_sections.get(sec_key)
        if sp_txt:
            spoken_parts.append(sp_txt)
    spoken_parts.append(closing)

    spoken_raw = " ".join(p.strip() for p in spoken_parts if p.strip())
    return {
        "text_md": "\n\n".join(md_parts),
        "spoken_script": format_briefing_for_speech(spoken_raw, lang),
        "tone": tone,
        "section_order": order,
    }


def _collect_briefing_context(
    owner_id: str,
    *,
    date_str: str,
    lang: str,
    city: Optional[str] = None,
) -> Dict[str, Any]:
    prof_bundle = profile_service.get_adaptive_profile(owner_id)
    profile = prof_bundle["profile"]
    manifest = prof_bundle["ui_manifest"]
    effective_local_only = bool(profile.get("local_only"))

    try:
        settings = database.get_settings() or {}
    except Exception:
        settings = {}

    prefs = profile.get("preferences") if isinstance(profile.get("preferences"), dict) else {}
    resolved_city = (
        city
        if city is not None
        else (str(prefs.get("city") or "").strip() or str(settings.get("user_city") or "").strip())
    )

    weather_data = weather_mod.get_weather_struct(
        resolved_city,
        lang=lang,
        local_only=effective_local_only,
    )
    outfit_data = wardrobe_service.suggest_outfit(
        owner_id,
        date_str=date_str,
        city=resolved_city,
        lang=lang,
        limit=2,
    )

    ref_now = datetime.now(timezone.utc)
    end_72h = (ref_now + timedelta(hours=72)).isoformat()
    cal_ov = cal_service.get_overview(
        owner_id,
        start=date_str,
        end=end_72h,
        occasion_days=14,
        reference_now=ref_now,
    )
    events_horizon = cal_ov.get("events") or []
    events_today = [
        ev for ev in events_horizon
        if str(ev.get("occurrence_date") or ev.get("start_at") or "")[:10] == date_str
    ]
    occasions = cal_ov.get("occasions") or []

    today_sig = journal_signals.aggregate_indirect_signals(owner_id, date_str)
    indices = det.compute_indirect_indices(today_sig, profile.get("signal_weights"))
    energy_budget = det.compute_energy_budget(today_sig, events_today, profile)

    wardrobe_items = wardrobe_repo.list_items(owner_id)
    pantry_signals = _load_pantry_signals(owner_id)
    prep_cascades = det.compute_prep_cascades(
        events_horizon,
        occasions=occasions,
        wardrobe_items=wardrobe_items,
        pantry_signals=pantry_signals,
        weather=weather_data,
        reference_now=ref_now,
    )

    since_30d = (datetime.now(timezone.utc).date() - timedelta(days=29)).isoformat()
    events_recent = cal_service.list_events(owner_id, start=since_30d, end=date_str)
    journals = journal_repo.list_entries(owner_id, days=30)
    snapshots = journal_repo.list_snapshots(owner_id, days=30)
    craft_cadence = det.compute_craft_cadence(
        profile.get("roles") or [],
        events=events_recent,
        journal_entries=journals,
        signal_snapshots=snapshots,
    )

    search_terms = [str(o.get("person_name") or "") for o in (cal_ov.get("upcoming_occasions") or [])[:5]]
    memories = cal_repo.query_bounded_memories(owner_id, terms=search_terms, limit=200)
    gift_links = det.compute_gift_memory_links(
        occasions,
        memories=memories,
        journal_entries=journals,
    )

    return {
        "profile": profile,
        "manifest": manifest,
        "settings": settings,
        "local_only": effective_local_only,
        "city": resolved_city,
        "weather": weather_data,
        "outfit": outfit_data,
        "events_today": events_today,
        "occasions": occasions,
        "indirect_signals": today_sig,
        "indices": indices,
        "energy_budget": energy_budget,
        "prep_cascades": prep_cascades,
        "craft_cadence": craft_cadence,
        "gift_links": gift_links,
    }


def _synthesize_audio_payload(
    spoken_script: str,
    *,
    voice: str,
    lang: str,
    local_only: bool,
    settings: Dict[str, str],
) -> Dict[str, Any]:
    chosen_voice = (voice or "").strip() or str(settings.get("tts_voice") or "").strip()
    return voice_engine.synthesize_briefing_audio(
        spoken_script,
        voice=chosen_voice,
        language=lang,
        local_only=local_only,
    )


async def generate_briefing(
    owner_id: str,
    *,
    date_str: Optional[str] = None,
    force: bool = False,
    include_audio: bool = False,
    lang: str = "en",
    use_ai: bool = True,
    city: Optional[str] = None,
    voice: str = "",
    atomic_if_absent: bool = False,
) -> Dict[str, Any]:
    clean_owner = (owner_id or "default").strip() or "default"
    norm_lang = _norm_lang(lang)
    d_str = (date_str or datetime.now().date().isoformat())[:10]

    if not force:
        existing = repo.get_briefing_by_date(clean_owner, d_str)
        if existing:
            ex_lang = str((existing.get("payload") or {}).get("lang") or "")
            if not ex_lang or ex_lang == norm_lang:
                clean_spoken = format_briefing_for_speech(
                    existing.get("spoken_script") or existing.get("text_md") or "",
                    norm_lang,
                )
                if clean_spoken != existing.get("spoken_script"):
                    existing["spoken_script"] = clean_spoken
                prof = profile_service.get_adaptive_profile(clean_owner)["profile"]
                audio_res: Optional[Dict[str, Any]] = None
                if include_audio:
                    try:
                        settings = database.get_settings() or {}
                    except Exception:
                        settings = {}
                    audio_res = _synthesize_audio_payload(
                        clean_spoken,
                        voice=voice or existing.get("tts_voice") or "",
                        lang=norm_lang,
                        local_only=bool(prof.get("local_only")),
                        settings=settings,
                    )
                    if audio_res.get("ok"):
                        existing = repo.update_tts_meta(
                            clean_owner,
                            existing["id"],
                            tts_voice=audio_res["voice_used"],
                            audio_cached=True,
                        ) or existing
                out: Dict[str, Any] = {
                    "ok": True,
                    "briefing": existing,
                    "cached": True,
                    "trace": (existing.get("payload") or {}).get("trace"),
                }
                if audio_res is not None:
                    out["audio"] = audio_res
                return out

    t0 = time.perf_counter()
    ctx = _collect_briefing_context(clean_owner, date_str=d_str, lang=norm_lang, city=city)
    base = _compose_deterministic_briefing(
        date_str=d_str,
        lang=norm_lang,
        profile=ctx["profile"],
        manifest=ctx["manifest"],
        weather_data=ctx["weather"],
        outfit_data=ctx["outfit"],
        events_today=ctx["events_today"],
        indices=ctx["indices"],
        energy_budget=ctx["energy_budget"],
        prep_cascades=ctx["prep_cascades"],
        craft_cadence=ctx["craft_cadence"],
        gift_links=ctx["gift_links"],
    )

    text_md = base["text_md"]
    spoken_script = base["spoken_script"]
    trace = det.build_decision_trace(
        engine_mode="deterministic",
        latency_ms=(time.perf_counter() - t0) * 1000.0,
        factors=[
            {"name": "briefing_tone", "value": base["tone"], "weight": 1.0, "contribution": 1.0, "detail": ctx["manifest"]["display_role_summary"]},
            {"name": "section_order", "value": base["section_order"], "weight": 1.0, "contribution": float(len(base["section_order"])), "detail": f"archetype={ctx['profile']['archetype']}"},
        ],
        ai_augmented=False,
        confidence=0.92,
    )

    if use_ai:
        polished = await orch.polish_briefing_prose(
            {
                "text_md": text_md,
                "spoken_script": spoken_script,
                "profile_archetype": ctx["profile"]["archetype"],
                "tone": base["tone"],
            },
            profile=ctx["profile"],
            lang=norm_lang,
            local_only=ctx["local_only"],
            timeout_s=8.0,
        )
        text_md = polished["text_md"]
        spoken_script = format_briefing_for_speech(
            polished["spoken_script"] or text_md,
            norm_lang,
        )
        trace = polished["trace"]
    else:
        spoken_script = format_briefing_for_speech(spoken_script or text_md, norm_lang)

    payload_obj = {
        "lang": norm_lang,
        "city": ctx["city"],
        "local_only": ctx["local_only"],
        "section_order": base["section_order"],
        "weather": ctx["weather"],
        "outfit": {
            "target_dress_code": ctx["outfit"].get("target_dress_code"),
            "outfits": ctx["outfit"].get("outfits") or [],
        },
        "agenda": ctx["events_today"],
        "indirect_signals": ctx["indirect_signals"],
        "indices": ctx["indices"],
        "energy_budget": ctx["energy_budget"],
        "prep_cascades": ctx["prep_cascades"],
        "craft_cadence": ctx["craft_cadence"],
        "gift_nudges": ctx["gift_links"],
        "trace": trace,
    }

    audio_res = None
    tts_voice_used = ""
    audio_cached = False
    if include_audio:
        audio_res = _synthesize_audio_payload(
            spoken_script,
            voice=voice,
            lang=norm_lang,
            local_only=ctx["local_only"],
            settings=ctx["settings"],
        )
        if audio_res.get("ok"):
            tts_voice_used = str(audio_res.get("voice_used") or "")
            audio_cached = True

    record_data = {
        "profile_archetype": ctx["profile"]["archetype"],
        "tone": base["tone"],
        "text_md": text_md,
        "spoken_script": spoken_script,
        "payload": payload_obj,
        "tts_voice": tts_voice_used,
        "audio_b64_cached": audio_cached,
        "delivered_via": [],
    }
    if atomic_if_absent:
        briefing, _created = repo.insert_briefing_if_absent(clean_owner, d_str, record_data)
    else:
        briefing = repo.upsert_briefing(clean_owner, d_str, record_data)

    out = {
        "ok": True,
        "briefing": briefing,
        "cached": False,
        "trace": trace,
    }
    if audio_res is not None:
        out["audio"] = audio_res
    return out


async def get_today_briefing(
    owner_id: str,
    *,
    lang: str = "en",
    city: Optional[str] = None,
) -> Dict[str, Any]:
    return await generate_briefing(
        owner_id,
        force=False,
        include_audio=False,
        lang=lang,
        use_ai=False,
        city=city,
    )


async def wake_check(
    owner_id: str,
    *,
    lang: str = "en",
    include_audio: bool = False,
    force_window: bool = False,
    city: Optional[str] = None,
    voice: str = "",
    local_hhmm: Optional[str] = None,
) -> Dict[str, Any]:
    """Idempotent once-per-day wake/first-unlock briefing check."""
    clean_owner = (owner_id or "default").strip() or "default"
    prof = profile_service.get_adaptive_profile(clean_owner)["profile"]
    try:
        settings = database.get_settings() or {}
    except Exception:
        settings = {}
    enabled, wake_time = _resolve_wake_config(prof, settings)
    today_str = datetime.now().date().isoformat()
    existing = repo.get_briefing_by_date(clean_owner, today_str)

    if not enabled:
        return {
            "due": False,
            "briefing": existing,
            "reason": "wake_briefing_disabled",
            "wake_time": wake_time,
        }

    now_hhmm = _parse_hhmm(local_hhmm or datetime.now().strftime("%H:%M"), default="12:00")
    if not force_window and now_hhmm < wake_time:
        return {
            "due": False,
            "briefing": existing,
            "reason": "before_wake_window",
            "wake_time": wake_time,
        }

    if existing and str(existing.get("acknowledged_at") or "").strip():
        return {
            "due": False,
            "briefing": existing,
            "reason": "already_acknowledged",
            "wake_time": wake_time,
        }

    gen = await generate_briefing(
        clean_owner,
        date_str=today_str,
        force=False,
        include_audio=include_audio,
        lang=lang,
        use_ai=True,
        city=city,
        voice=voice,
        atomic_if_absent=True,
    )
    out: Dict[str, Any] = {
        "due": True,
        "briefing": gen["briefing"],
        "reason": "wake_window_due",
        "wake_time": wake_time,
        "trace": gen.get("trace"),
    }
    if "audio" in gen:
        out["audio"] = gen["audio"]
    return out


def ack_briefing(owner_id: str, briefing_id: str, *, channel: str = "app") -> Optional[Dict[str, Any]]:
    return repo.acknowledge_briefing(owner_id, briefing_id, channel=channel)


def speak_briefing(
    owner_id: str,
    briefing_id: str,
    *,
    voice: str = "",
    language: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    briefing = repo.get_briefing_by_id(clean_owner, briefing_id)
    if not briefing:
        return None
    prof = profile_service.get_adaptive_profile(clean_owner)["profile"]
    effective_local_only = bool(prof.get("local_only"))
    try:
        settings = database.get_settings() or {}
    except Exception:
        settings = {}

    payload_lang = str((briefing.get("payload") or {}).get("lang") or "en")
    eff_lang = _norm_lang(language or payload_lang)
    eff_voice = (voice or "").strip() or str(settings.get("tts_voice") or "").strip()
    spoken_text = format_briefing_for_speech(
        briefing.get("spoken_script") or briefing.get("text_md") or "",
        eff_lang,
    )
    audio_res = voice_engine.synthesize_briefing_audio(
        spoken_text,
        voice=eff_voice,
        language=eff_lang,
        local_only=effective_local_only,
    )
    if audio_res.get("ok"):
        repo.update_tts_meta(
            clean_owner,
            briefing_id,
            tts_voice=str(audio_res.get("voice_used") or eff_voice),
            audio_cached=True,
            channel="tts",
        )
    return {
        **audio_res,
        "briefing_id": briefing_id,
        "language": eff_lang,
        "local_only": effective_local_only,
    }
