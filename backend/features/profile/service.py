"""Adaptive Profile service: presets, arbitrary multi-role synthesis, UI manifest & EMA evolution."""
from __future__ import annotations

import copy
import json
import re
from typing import Any, Dict, List, Optional, Tuple

from hybrid_engine import deterministic as det
from . import repository as repo

CANONICAL_MODULES = [
    "briefing",
    "calendar",
    "wardrobe",
    "journal",
    "health",
    "pantry",
    "chat",
    "profile",
]

CANONICAL_CARDS = [
    "briefing_hero",
    "energy_budgeter",
    "craft_cadence",
    "outfit_weather",
    "prep_cascades",
    "indirect_journal",
    "gift_linker",
]

# Never allow hiding profile so the user can always reconfigure their identity/privacy
PROTECTED_VISIBLE_MODULES = {"profile", "chat"}

STARTER_PRESETS: Dict[str, Dict[str, Any]] = {
    "athlete": {
        "id": "athlete",
        "label_en": "Athlete / Fitness",
        "label_it": "Atleta / Sportivo",
        "description_en": "Prioritizes physiological readiness, training load budget, activewear wardrobe, and recovery.",
        "description_it": "Prioritizza prontezza fisica, budget carico allenamenti, guardaroba tecnico e recupero.",
        "accent_hint": "emerald",
        "briefing_tone": "coach_energetic",
        "roles": [
            {
                "id": "endurance_training",
                "label": "Endurance & Conditioning",
                "category": "fitness",
                "priority_weight": 1.5,
                "cadence_target_per_week": 5,
                "keywords": ["run", "training", "workout", "cardio", "corsa", "allenamento"],
            },
            {
                "id": "strength_recovery",
                "label": "Strength & Recovery",
                "category": "health",
                "priority_weight": 1.2,
                "cadence_target_per_week": 3,
                "keywords": ["gym", "strength", "mobility", "palestra", "recupero"],
            },
        ],
        "goals": ["Protect sleep & HRV recovery", "Hit 5 weekly training sessions without overreaching"],
        "preferences": {
            "briefing_tone": "coach_energetic",
            "briefing_time": "06:45",
            "wake_briefing_enabled": True,
            "style_preferences": ["sport", "casual"],
        },
        "signal_weights": {
            "sleep": 1.4,
            "recovery": 1.5,
            "activity": 1.4,
            "calendar_load": 0.9,
            "craft_cadence": 1.3,
            "wardrobe_weather": 1.0,
            "gift_lookahead": 0.8,
        },
        "module_priority": ["health", "briefing", "wardrobe", "calendar", "journal", "pantry", "chat", "profile"],
        "dashboard_cards": [
            "briefing_hero",
            "energy_budgeter",
            "craft_cadence",
            "outfit_weather",
            "prep_cascades",
            "indirect_journal",
            "gift_linker",
        ],
        "key_metrics": [
            {"id": "readiness", "label_en": "Readiness", "label_it": "Prontezza", "unit": "/100", "focus": "recovery"},
            {"id": "strain_budget", "label_en": "Training Budget", "label_it": "Budget Carico", "unit": "/100", "focus": "physical"},
            {"id": "craft_streak", "label_en": "Training Cadence", "label_it": "Costanza Allenamenti", "unit": "%", "focus": "cadence"},
        ],
        "terminology": {
            "craft_noun_en": "Training",
            "craft_noun_it": "Allenamento",
            "focus_block_en": "Session",
            "focus_block_it": "Sessione",
        },
    },
    "musician": {
        "id": "musician",
        "label_en": "Musician / Performer",
        "label_it": "Musicista / Performer",
        "description_en": "Prioritizes rehearsal & gig calendar, practice cadence, creative energy journal, and stage attire.",
        "description_it": "Prioritizza calendario prove/live, costanza pratica, diario energia creativa e outfit da palco.",
        "accent_hint": "violet",
        "briefing_tone": "creative_warm",
        "roles": [
            {
                "id": "instrument_practice",
                "label": "Instrument Practice",
                "category": "music",
                "priority_weight": 1.5,
                "cadence_target_per_week": 6,
                "keywords": ["practice", "rehearsal", "guitar", "piano", "studio", "prove", "musica"],
            },
            {
                "id": "live_stage",
                "label": "Live & Creative Flow",
                "category": "creative",
                "priority_weight": 1.2,
                "cadence_target_per_week": 2,
                "keywords": ["gig", "concert", "setlist", "concerto", "palco"],
            },
        ],
        "goals": ["Keep daily practice streak alive", "Arrive rested and styled for rehearsals & gigs"],
        "preferences": {
            "briefing_tone": "creative_warm",
            "briefing_time": "08:30",
            "wake_briefing_enabled": True,
            "style_preferences": ["stage", "smart_casual"],
        },
        "signal_weights": {
            "sleep": 1.2,
            "recovery": 1.1,
            "activity": 0.9,
            "calendar_load": 1.2,
            "craft_cadence": 1.5,
            "wardrobe_weather": 1.1,
            "gift_lookahead": 1.0,
        },
        "module_priority": ["calendar", "journal", "briefing", "wardrobe", "health", "pantry", "chat", "profile"],
        "dashboard_cards": [
            "briefing_hero",
            "craft_cadence",
            "indirect_journal",
            "prep_cascades",
            "outfit_weather",
            "energy_budgeter",
            "gift_linker",
        ],
        "key_metrics": [
            {"id": "practice_streak", "label_en": "Practice Streak", "label_it": "Costanza Pratica", "unit": "d", "focus": "cadence"},
            {"id": "creative_energy", "label_en": "Creative Energy", "label_it": "Energia Creativa", "unit": "/100", "focus": "creative"},
            {"id": "upcoming_gigs", "label_en": "Rehearsal Prep", "label_it": "Prep Prove & Live", "unit": "tasks", "focus": "cascades"},
        ],
        "terminology": {
            "craft_noun_en": "Practice",
            "craft_noun_it": "Pratica",
            "focus_block_en": "Rehearsal",
            "focus_block_it": "Prova",
        },
    },
    "entrepreneur": {
        "id": "entrepreneur",
        "label_en": "Entrepreneur / Executive",
        "label_it": "Imprenditore / Manager",
        "description_en": "Optimizes cognitive bandwidth, meeting load protection, prep cascades, smart attire, and key relationships.",
        "description_it": "Ottimizza banda cognitiva, protezione da sovraccarico riunioni, preparazione anticipata e relazioni.",
        "accent_hint": "sky",
        "briefing_tone": "executive_crisp",
        "roles": [
            {
                "id": "deep_strategy",
                "label": "Strategy & Deep Work",
                "category": "work",
                "priority_weight": 1.5,
                "cadence_target_per_week": 5,
                "keywords": ["strategy", "meeting", "roadmap", "client", "pitch", "lavoro"],
            },
            {
                "id": "network_relationships",
                "label": "Client & Team Relations",
                "category": "work",
                "priority_weight": 1.1,
                "cadence_target_per_week": 3,
                "keywords": ["partner", "team", "founder", "investor"],
            },
        ],
        "goals": ["Guard 90m morning deep-work window", "Zero missed client/team occasions"],
        "preferences": {
            "briefing_tone": "executive_crisp",
            "briefing_time": "07:15",
            "wake_briefing_enabled": True,
            "style_preferences": ["smart_casual", "formal"],
        },
        "signal_weights": {
            "sleep": 1.2,
            "recovery": 1.0,
            "activity": 0.85,
            "calendar_load": 1.5,
            "craft_cadence": 1.1,
            "wardrobe_weather": 1.2,
            "gift_lookahead": 1.35,
        },
        "module_priority": ["calendar", "briefing", "wardrobe", "journal", "health", "pantry", "chat", "profile"],
        "dashboard_cards": [
            "briefing_hero",
            "energy_budgeter",
            "prep_cascades",
            "gift_linker",
            "outfit_weather",
            "craft_cadence",
            "indirect_journal",
        ],
        "key_metrics": [
            {"id": "cognitive_budget", "label_en": "Cognitive Budget", "label_it": "Budget Cognitivo", "unit": "/100", "focus": "cognitive"},
            {"id": "deep_work_window", "label_en": "Focus Window", "label_it": "Finestra Focus", "unit": "", "focus": "focus"},
            {"id": "prep_cascades", "label_en": "Prep Cascades", "label_it": "Azioni Anticipate", "unit": "items", "focus": "cascades"},
        ],
        "terminology": {
            "craft_noun_en": "Deep Work",
            "craft_noun_it": "Focus Strategico",
            "focus_block_en": "Sprint",
            "focus_block_it": "Blocco",
        },
    },
    "student": {
        "id": "student",
        "label_en": "Student / Researcher",
        "label_it": "Studente / Ricercatore",
        "description_en": "Balances study cadence, exam deadlines, sleep rhythm, and low-friction daily reflection.",
        "description_it": "Bilancia ritmo di studio, scadenze esami, regolarita' del sonno e diario giornaliero.",
        "accent_hint": "indigo",
        "briefing_tone": "mentor_clear",
        "roles": [
            {
                "id": "study_research",
                "label": "Study & Research",
                "category": "study",
                "priority_weight": 1.4,
                "cadence_target_per_week": 5,
                "keywords": ["study", "exam", "lecture", "research", "studio", "esame"],
            }
        ],
        "goals": ["Consistent daily study cadence", "Protect sleep before exam weeks"],
        "preferences": {
            "briefing_tone": "mentor_clear",
            "briefing_time": "08:00",
            "wake_briefing_enabled": True,
            "style_preferences": ["casual"],
        },
        "signal_weights": {
            "sleep": 1.3,
            "recovery": 1.1,
            "activity": 0.9,
            "calendar_load": 1.3,
            "craft_cadence": 1.4,
            "wardrobe_weather": 0.85,
            "gift_lookahead": 0.9,
        },
        "module_priority": ["calendar", "journal", "briefing", "health", "wardrobe", "pantry", "chat", "profile"],
        "dashboard_cards": [
            "briefing_hero",
            "energy_budgeter",
            "craft_cadence",
            "prep_cascades",
            "indirect_journal",
            "outfit_weather",
            "gift_linker",
        ],
        "key_metrics": [
            {"id": "cognitive_budget", "label_en": "Study Bandwidth", "label_it": "Banda Studio", "unit": "/100", "focus": "cognitive"},
            {"id": "study_streak", "label_en": "Study Cadence", "label_it": "Costanza Studio", "unit": "%", "focus": "cadence"},
            {"id": "readiness", "label_en": "Sleep Rhythm", "label_it": "Ritmo Sonno", "unit": "/100", "focus": "rhythm"},
        ],
        "terminology": {
            "craft_noun_en": "Study",
            "craft_noun_it": "Studio",
            "focus_block_en": "Study Block",
            "focus_block_it": "Sessione Studio",
        },
    },
    "creative": {
        "id": "creative",
        "label_en": "Creative / Maker",
        "label_it": "Creativo / Maker",
        "description_en": "Centers reflection, creative energy windows, studio cadence, and expressive wardrobe choices.",
        "description_it": "Mette al centro riflessione, finestre di energia creativa, ritmo in studio e stile personale.",
        "accent_hint": "rose",
        "briefing_tone": "creative_warm",
        "roles": [
            {
                "id": "creative_craft",
                "label": "Creative Studio",
                "category": "creative",
                "priority_weight": 1.4,
                "cadence_target_per_week": 5,
                "keywords": ["design", "write", "art", "studio", "craft", "creativita"],
            }
        ],
        "goals": ["Capture daily indirect reflections", "Protect uninterrupted maker blocks"],
        "preferences": {
            "briefing_tone": "creative_warm",
            "briefing_time": "08:30",
            "wake_briefing_enabled": True,
            "style_preferences": ["casual", "smart_casual"],
        },
        "signal_weights": {
            "sleep": 1.2,
            "recovery": 1.1,
            "activity": 0.9,
            "calendar_load": 0.95,
            "craft_cadence": 1.45,
            "wardrobe_weather": 1.2,
            "gift_lookahead": 1.1,
        },
        "module_priority": ["journal", "briefing", "wardrobe", "calendar", "health", "pantry", "chat", "profile"],
        "dashboard_cards": [
            "briefing_hero",
            "indirect_journal",
            "craft_cadence",
            "energy_budgeter",
            "outfit_weather",
            "prep_cascades",
            "gift_linker",
        ],
        "key_metrics": [
            {"id": "creative_energy", "label_en": "Creative Energy", "label_it": "Energia Creativa", "unit": "/100", "focus": "creative"},
            {"id": "craft_streak", "label_en": "Studio Momentum", "label_it": "Slancio Creativo", "unit": "%", "focus": "cadence"},
            {"id": "rhythm_index", "label_en": "Daily Rhythm", "label_it": "Ritmo Quotidiano", "unit": "/100", "focus": "rhythm"},
        ],
        "terminology": {
            "craft_noun_en": "Creation",
            "craft_noun_it": "Creazione",
            "focus_block_en": "Studio",
            "focus_block_it": "Sessione Creativa",
        },
    },
    "balanced": {
        "id": "balanced",
        "label_en": "Balanced Personal OS",
        "label_it": "Personal OS Bilanciato",
        "description_en": "Well-rounded daily assistant balancing agenda, wardrobe, indirect journal, and wellbeing.",
        "description_it": "Assistente equilibrato tra agenda, guardaroba, diario segnali indiretti e benessere.",
        "accent_hint": "emerald",
        "briefing_tone": "neutral_warm",
        "roles": [
            {
                "id": "daily_balance",
                "label": "Daily Focus & Wellbeing",
                "category": "wellness",
                "priority_weight": 1.0,
                "cadence_target_per_week": 4,
                "keywords": ["focus", "wellbeing", "routine"],
            }
        ],
        "goals": ["Keep steady daily rhythm", "Stay ahead of schedule and occasions"],
        "preferences": {
            "briefing_tone": "neutral_warm",
            "briefing_time": "07:30",
            "wake_briefing_enabled": True,
            "style_preferences": ["casual", "smart_casual"],
        },
        "signal_weights": dict(det.DEFAULT_SIGNAL_WEIGHTS),
        "module_priority": ["briefing", "calendar", "wardrobe", "journal", "health", "pantry", "chat", "profile"],
        "dashboard_cards": [
            "briefing_hero",
            "energy_budgeter",
            "outfit_weather",
            "prep_cascades",
            "indirect_journal",
            "craft_cadence",
            "gift_linker",
        ],
        "key_metrics": [
            {"id": "readiness", "label_en": "Readiness", "label_it": "Prontezza", "unit": "/100", "focus": "recovery"},
            {"id": "cognitive_budget", "label_en": "Focus Budget", "label_it": "Budget Focus", "unit": "/100", "focus": "cognitive"},
            {"id": "craft_streak", "label_en": "Habit Cadence", "label_it": "Costanza", "unit": "%", "focus": "cadence"},
        ],
        "terminology": {
            "craft_noun_en": "Focus",
            "craft_noun_it": "Attivita'",
            "focus_block_en": "Block",
            "focus_block_it": "Sessione",
        },
    },
}

_CATEGORY_AFFINITIES: Dict[str, Dict[str, Any]] = {
    "fitness": {
        "modules": {"health": 3.0, "wardrobe": 2.2, "briefing": 1.8, "pantry": 1.4},
        "cards": {"energy_budgeter": 2.8, "craft_cadence": 2.6, "outfit_weather": 2.0},
        "weights": {"sleep": 1.35, "recovery": 1.45, "activity": 1.45, "craft_cadence": 1.25},
        "tone": "coach_energetic",
    },
    "health": {
        "modules": {"health": 3.0, "journal": 2.0, "pantry": 1.8, "briefing": 1.6},
        "cards": {"energy_budgeter": 2.5, "indirect_journal": 2.2},
        "weights": {"sleep": 1.4, "recovery": 1.45},
        "tone": "coach_energetic",
    },
    "music": {
        "modules": {"calendar": 2.6, "journal": 2.5, "wardrobe": 2.0, "briefing": 1.8},
        "cards": {"craft_cadence": 3.0, "indirect_journal": 2.6, "prep_cascades": 2.0},
        "weights": {"craft_cadence": 1.5, "calendar_load": 1.2, "wardrobe_weather": 1.15},
        "tone": "creative_warm",
    },
    "creative": {
        "modules": {"journal": 2.8, "wardrobe": 2.0, "briefing": 1.8, "calendar": 1.6},
        "cards": {"indirect_journal": 2.8, "craft_cadence": 2.7, "outfit_weather": 1.8},
        "weights": {"craft_cadence": 1.45, "wardrobe_weather": 1.2, "sleep": 1.2},
        "tone": "creative_warm",
    },
    "work": {
        "modules": {"calendar": 3.0, "briefing": 2.4, "wardrobe": 2.1, "journal": 1.4},
        "cards": {"energy_budgeter": 2.8, "prep_cascades": 2.7, "gift_linker": 2.3},
        "weights": {"calendar_load": 1.45, "gift_lookahead": 1.3, "wardrobe_weather": 1.2},
        "tone": "executive_crisp",
    },
    "dev": {
        "modules": {"calendar": 2.5, "journal": 2.2, "briefing": 2.0},
        "cards": {"energy_budgeter": 2.7, "craft_cadence": 2.5, "prep_cascades": 1.9},
        "weights": {"calendar_load": 1.35, "craft_cadence": 1.35, "sleep": 1.25},
        "tone": "executive_crisp",
    },
    "study": {
        "modules": {"calendar": 2.7, "journal": 2.4, "briefing": 2.0, "health": 1.5},
        "cards": {"energy_budgeter": 2.6, "craft_cadence": 2.7, "prep_cascades": 2.1},
        "weights": {"sleep": 1.3, "calendar_load": 1.3, "craft_cadence": 1.4},
        "tone": "mentor_clear",
    },
    "home": {
        "modules": {"pantry": 2.8, "calendar": 2.2, "wardrobe": 2.1, "briefing": 1.8},
        "cards": {"prep_cascades": 2.9, "outfit_weather": 2.2, "gift_linker": 2.2},
        "weights": {"wardrobe_weather": 1.25, "gift_lookahead": 1.25},
        "tone": "neutral_warm",
    },
}


def _infer_role_category(role: Dict[str, Any]) -> str:
    cat = str(role.get("category") or "custom").strip().lower()
    if cat in _CATEGORY_AFFINITIES:
        return cat
    text = f"{role.get('label', '')} {' '.join(role.get('keywords') or [])}".lower()
    if re.search(r"\b(run|trail|athlete|sport|gym|fitness|swim|bike|marath|allenament)\b", text):
        return "fitness"
    if re.search(r"\b(music|guitar|piano|jazz|band|sing|dj|concert|prove|chitarra)\b", text):
        return "music"
    if re.search(r"\b(founder|ceo|exec|startup|business|client|manager|imprenditor)\b", text):
        return "work"
    if re.search(r"\b(code|dev|rust|python|engineer|software|programmat)\b", text):
        return "dev"
    if re.search(r"\b(study|student|exam|research|phd|uni|biolog|studio)\b", text):
        return "study"
    if re.search(r"\b(chef|cook|home|garden|family|cucina|casa)\b", text):
        return "home"
    if re.search(r"\b(art|design|write|photo|paint|creative|creativ)\b", text):
        return "creative"
    return "work"


def _json_load(raw: Any, fallback: Any) -> Any:
    if isinstance(raw, type(fallback)):
        return raw
    if not raw:
        return copy.deepcopy(fallback)
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, type(fallback)) else copy.deepcopy(fallback)
    except Exception:
        return copy.deepcopy(fallback)


def _normalize_profile_dict(owner_id: str, row: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    if not row:
        preset = STARTER_PRESETS["balanced"]
        return {
            "owner_id": owner_id,
            "archetype": "balanced",
            "local_only": False,
            "roles": copy.deepcopy(preset["roles"]),
            "goals": copy.deepcopy(preset["goals"]),
            "preferences": copy.deepcopy(preset["preferences"]),
            "signal_weights": det.normalize_weights(preset["signal_weights"]),
            "ui_overrides": {},
            "created_at": "",
            "updated_at": "",
        }

    arch = str(row.get("archetype") or "balanced").strip().lower() or "balanced"
    preset = STARTER_PRESETS.get(arch) or STARTER_PRESETS["balanced"]
    roles = _json_load(row.get("roles_json"), [])
    goals = _json_load(row.get("goals_json"), [])
    prefs = _json_load(row.get("preferences_json"), {})
    weights = det.normalize_weights(_json_load(row.get("signal_weights_json"), preset["signal_weights"]))
    ui_overrides = _json_load(row.get("ui_overrides_json"), {})

    return {
        "owner_id": owner_id,
        "archetype": arch,
        "local_only": bool(row.get("local_only")),
        "roles": roles if roles else copy.deepcopy(preset["roles"]),
        "goals": goals,
        "preferences": prefs,
        "signal_weights": weights,
        "ui_overrides": ui_overrides,
        "created_at": str(row.get("created_at") or ""),
        "updated_at": str(row.get("updated_at") or ""),
    }


def compute_ui_manifest(profile: Dict[str, Any]) -> Dict[str, Any]:
    """Deterministically synthesize `AdaptiveUiManifest` for any preset or arbitrary multi-role profile."""
    owner_id = str(profile.get("owner_id") or "default")
    archetype = str(profile.get("archetype") or "balanced").strip().lower() or "balanced"
    local_only = bool(profile.get("local_only"))
    roles = [r for r in (profile.get("roles") or []) if isinstance(r, dict)]
    prefs = profile.get("preferences") if isinstance(profile.get("preferences"), dict) else {}
    ui_overrides = profile.get("ui_overrides") if isinstance(profile.get("ui_overrides"), dict) else {}
    preset = STARTER_PRESETS.get(archetype)

    sorted_roles = sorted(
        roles,
        key=lambda r: (-float(r.get("priority_weight") or 1.0), str(r.get("label") or "")),
    )
    role_labels = [str(r.get("label") or "").strip() for r in sorted_roles if str(r.get("label") or "").strip()]
    display_role_summary = " · ".join(role_labels[:3]) if role_labels else (
        preset["label_en"] if preset else "Balanced Personal OS"
    )

    hidden_raw = [str(m).strip().lower() for m in (prefs.get("hidden_modules") or []) if str(m).strip()]
    hidden_modules = [m for m in hidden_raw if m not in PROTECTED_VISIBLE_MODULES]

    # Check if profile is purely using a starter preset without custom role composition
    use_preset_exact = bool(preset) and archetype != "custom" and (
        not roles or [r.get("id") for r in roles] == [r.get("id") for r in preset["roles"]]
    )

    if use_preset_exact and preset is not None:
        module_priority = list(preset["module_priority"])
        dashboard_cards = list(preset["dashboard_cards"])
        key_metrics = copy.deepcopy(preset["key_metrics"])
        terminology = dict(preset["terminology"])
        briefing_tone = str(prefs.get("briefing_tone") or preset["briefing_tone"])
        accent_hint = str(ui_overrides.get("accent_hint") or preset["accent_hint"])
        signal_weights = det.normalize_weights(profile.get("signal_weights") or preset["signal_weights"])
    else:
        # Dynamic multi-role synthesis for arbitrary combinations
        mod_scores: Dict[str, float] = {m: 0.5 for m in CANONICAL_MODULES}
        mod_scores["briefing"] = 1.5
        mod_scores["profile"] = 0.2
        card_scores: Dict[str, float] = {c: 0.5 for c in CANONICAL_CARDS}
        card_scores["briefing_hero"] = 10.0

        blended_weights = dict(det.DEFAULT_SIGNAL_WEIGHTS)
        tone_votes: Dict[str, float] = {}
        weight_norm = 0.0

        for r in sorted_roles:
            w = det.clamp(float(r.get("priority_weight") or 1.0), 0.1, 3.0)
            weight_norm += w
            inferred_cat = _infer_role_category(r)
            aff = _CATEGORY_AFFINITIES.get(inferred_cat, _CATEGORY_AFFINITIES["work"])
            for mod_name, bonus in aff.get("modules", {}).items():
                mod_scores[mod_name] = mod_scores.get(mod_name, 0.5) + bonus * w
            for card_name, bonus in aff.get("cards", {}).items():
                card_scores[card_name] = card_scores.get(card_name, 0.5) + bonus * w
            for wk, wv in aff.get("weights", {}).items():
                blended_weights[wk] = blended_weights.get(wk, 1.0) + (wv - 1.0) * w
            tone = str(aff.get("tone") or "neutral_warm")
            tone_votes[tone] = tone_votes.get(tone, 0.0) + w

        if weight_norm > 0:
            for wk in det.WEIGHT_KEYS:
                # Normalize blended delta gently around user's persisted weights
                persisted = float((profile.get("signal_weights") or {}).get(wk, 1.0))
                role_target = det.clamp(1.0 + (blended_weights[wk] - 1.0) / max(1.0, weight_norm), 0.1, 2.0)
                blended_weights[wk] = round(det.clamp((persisted * 0.55) + (role_target * 0.45), 0.1, 2.0), 4)

        signal_weights = det.normalize_weights(blended_weights)
        module_priority = sorted(
            CANONICAL_MODULES,
            key=lambda m: (-mod_scores.get(m, 0.0), CANONICAL_MODULES.index(m)),
        )
        dashboard_cards = sorted(
            CANONICAL_CARDS,
            key=lambda c: (-card_scores.get(c, 0.0), CANONICAL_CARDS.index(c)),
        )
        dominant_tone = max(tone_votes.items(), key=lambda kv: kv[1])[0] if tone_votes else "balanced_adaptive"
        briefing_tone = str(prefs.get("briefing_tone") or dominant_tone)
        accent_hint = str(ui_overrides.get("accent_hint") or "emerald")

        primary_label = role_labels[0] if role_labels else "Craft"
        secondary_label = role_labels[1] if len(role_labels) > 1 else "Focus"
        key_metrics = [
            {
                "id": "craft_streak",
                "label_en": f"{primary_label} Cadence",
                "label_it": f"Costanza {primary_label}",
                "unit": "%",
                "focus": "cadence",
            },
            {
                "id": "energy_envelope",
                "label_en": f"{secondary_label} Budget",
                "label_it": f"Budget {secondary_label}",
                "unit": "/100",
                "focus": "energy",
            },
            {
                "id": "readiness",
                "label_en": "Readiness & Rhythm",
                "label_it": "Prontezza & Ritmo",
                "unit": "/100",
                "focus": "recovery",
            },
        ]
        terminology = {
            "craft_noun_en": primary_label,
            "craft_noun_it": primary_label,
            "focus_block_en": f"{primary_label} Session",
            "focus_block_it": f"Sessione {primary_label}",
        }

    # Apply explicit user UI overrides (pinned modules/cards & terminology overrides)
    active_mods = [str(m).strip().lower() for m in (prefs.get("active_modules") or []) if str(m).strip()]
    if active_mods:
        ordered = [m for m in active_mods if m in CANONICAL_MODULES and m not in hidden_modules]
        for m in module_priority:
            if m not in ordered and m not in hidden_modules:
                ordered.append(m)
        module_priority = ordered
    else:
        module_priority = [m for m in module_priority if m not in hidden_modules]

    # Always keep protected modules accessible
    for prot in ("profile", "chat"):
        if prot not in module_priority:
            module_priority.append(prot)

    custom_card_order = [str(c).strip() for c in (ui_overrides.get("dashboard_order") or []) if str(c).strip()]
    if custom_card_order:
        ordered_cards = [c for c in custom_card_order if c in CANONICAL_CARDS]
        for c in dashboard_cards:
            if c not in ordered_cards:
                ordered_cards.append(c)
        dashboard_cards = ordered_cards

    term_overrides = prefs.get("terminology_overrides")
    if isinstance(term_overrides, dict):
        for k, v in term_overrides.items():
            if v:
                terminology[str(k)] = str(v)

    return {
        "owner_id": owner_id,
        "archetype": archetype,
        "local_only": local_only,
        "display_role_summary": display_role_summary,
        "briefing_tone": briefing_tone,
        "module_priority": module_priority,
        "hidden_modules": hidden_modules,
        "dashboard_cards": dashboard_cards,
        "key_metrics": key_metrics,
        "terminology": terminology,
        "signal_weights": signal_weights,
        "accent_hint": accent_hint,
    }


def list_presets() -> List[Dict[str, Any]]:
    return [
        {
            "id": p["id"],
            "label_en": p["label_en"],
            "label_it": p["label_it"],
            "description_en": p["description_en"],
            "description_it": p["description_it"],
            "accent_hint": p["accent_hint"],
            "briefing_tone": p["briefing_tone"],
            "roles": copy.deepcopy(p["roles"]),
        }
        for p in STARTER_PRESETS.values()
    ]


def get_adaptive_profile(owner_id: str = "default") -> Dict[str, Any]:
    clean_owner = (owner_id or "default").strip() or "default"
    row = repo.get_profile_row(clean_owner)
    profile = _normalize_profile_dict(clean_owner, row)
    manifest = compute_ui_manifest(profile)
    history = repo.list_signal_history(clean_owner, limit=25)
    return {
        "profile": profile,
        "ui_manifest": manifest,
        "signal_history": history,
        "presets": list_presets(),
    }


def get_ui_manifest(owner_id: str = "default") -> Dict[str, Any]:
    clean_owner = (owner_id or "default").strip() or "default"
    row = repo.get_profile_row(clean_owner)
    profile = _normalize_profile_dict(clean_owner, row)
    return compute_ui_manifest(profile)


def update_adaptive_profile(owner_id: str, patch: Dict[str, Any]) -> Dict[str, Any]:
    clean_owner = (owner_id or "default").strip() or "default"
    current = _normalize_profile_dict(clean_owner, repo.get_profile_row(clean_owner))

    if patch.get("archetype") is not None:
        current["archetype"] = str(patch["archetype"]).strip().lower() or "balanced"
    if patch.get("local_only") is not None:
        current["local_only"] = bool(patch["local_only"])
    if patch.get("roles") is not None:
        clean_roles: List[Dict[str, Any]] = []
        for idx, r in enumerate(patch["roles"] or []):
            if not isinstance(r, dict):
                continue
            label = str(r.get("label") or "").strip()
            if not label:
                continue
            rid = (str(r.get("id") or "").strip() or f"role_{idx}")[:64]
            clean_roles.append({
                "id": rid,
                "label": label[:120],
                "category": str(r.get("category") or "custom").strip().lower()[:40] or "custom",
                "priority_weight": round(det.clamp(float(r.get("priority_weight") or 1.0), 0.1, 3.0), 2),
                "cadence_target_per_week": max(0, min(21, int(r.get("cadence_target_per_week") or 3))),
                "keywords": [str(k).strip().lower() for k in (r.get("keywords") or []) if str(k).strip()][:20],
            })
        current["roles"] = clean_roles
        if patch.get("archetype") is None and clean_roles:
            preset_ids = set(STARTER_PRESETS.keys())
            if current["archetype"] in preset_ids:
                preset_role_ids = [r["id"] for r in STARTER_PRESETS[current["archetype"]]["roles"]]
                if [r["id"] for r in clean_roles] != preset_role_ids:
                    current["archetype"] = "custom"

    if patch.get("goals") is not None:
        current["goals"] = list(patch["goals"])[:30]
    if isinstance(patch.get("preferences"), dict):
        merged_prefs = dict(current.get("preferences") or {})
        merged_prefs.update(patch["preferences"])
        current["preferences"] = merged_prefs
    if isinstance(patch.get("signal_weights"), dict):
        merged_w = dict(current.get("signal_weights") or {})
        merged_w.update(patch["signal_weights"])
        current["signal_weights"] = det.normalize_weights(merged_w)
    if isinstance(patch.get("ui_overrides"), dict):
        merged_ui = dict(current.get("ui_overrides") or {})
        merged_ui.update(patch["ui_overrides"])
        current["ui_overrides"] = merged_ui

    saved = repo.upsert_profile_row(clean_owner, current)
    norm = _normalize_profile_dict(clean_owner, saved)
    return {
        "profile": norm,
        "ui_manifest": compute_ui_manifest(norm),
        "signal_history": repo.list_signal_history(clean_owner, limit=25),
    }


def apply_preset(
    owner_id: str,
    preset_id: str,
    *,
    merge: bool = False,
    local_only: Optional[bool] = None,
) -> Dict[str, Any]:
    pid = (preset_id or "").strip().lower()
    if pid not in STARTER_PRESETS:
        raise ValueError(f"Unknown adaptive profile preset '{preset_id}'.")
    preset = STARTER_PRESETS[pid]
    clean_owner = (owner_id or "default").strip() or "default"
    current = _normalize_profile_dict(clean_owner, repo.get_profile_row(clean_owner))

    new_roles = copy.deepcopy(preset["roles"])
    if merge:
        existing_ids = {r.get("id") for r in new_roles}
        for r in current.get("roles") or []:
            if isinstance(r, dict) and r.get("id") not in existing_ids:
                new_roles.append(r)
                existing_ids.add(r.get("id"))

    merged_prefs = dict(current.get("preferences") or {}) if merge else {}
    merged_prefs.update(copy.deepcopy(preset["preferences"]))

    eff_local_only = current["local_only"] if local_only is None else bool(local_only)
    updated_data = {
        "archetype": "custom" if (merge and len(new_roles) > len(preset["roles"])) else pid,
        "local_only": eff_local_only,
        "roles": new_roles,
        "goals": copy.deepcopy(preset["goals"]),
        "preferences": merged_prefs,
        "signal_weights": det.normalize_weights(preset["signal_weights"]),
        "ui_overrides": current.get("ui_overrides") or {} if merge else {},
    }
    saved = repo.upsert_profile_row(clean_owner, updated_data)
    norm = _normalize_profile_dict(clean_owner, saved)
    return {
        "profile": norm,
        "ui_manifest": compute_ui_manifest(norm),
        "signal_history": repo.list_signal_history(clean_owner, limit=25),
    }


def evolve_profile(
    owner_id: str,
    *,
    days: int = 7,
    dry_run: bool = False,
    observed_signals: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    clean_owner = (owner_id or "default").strip() or "default"
    current = _normalize_profile_dict(clean_owner, repo.get_profile_row(clean_owner))
    snapshots = repo.list_recent_indirect_snapshots(clean_owner, days=days)
    if observed_signals:
        snapshots = list(snapshots) + [dict(observed_signals)]

    evo = det.evolve_profile_weights(current["signal_weights"], snapshots)
    history_entries: List[Dict[str, Any]] = []
    if not dry_run and evo["snapshots_used"] > 0:
        current["signal_weights"] = evo["new_weights"]
        saved = repo.upsert_profile_row(clean_owner, current)
        current = _normalize_profile_dict(clean_owner, saved)
        changed_or_tracked = [d for d in evo["deltas"] if abs(float(d.get("delta") or 0.0)) > 0.0]
        if not changed_or_tracked:
            changed_or_tracked = evo["deltas"][:3]
        history_entries = repo.append_signal_history(clean_owner, changed_or_tracked)

    return {
        "dry_run": bool(dry_run),
        "snapshots_used": evo["snapshots_used"],
        "previous_weights": det.normalize_weights(
            {d["signal_type"]: d["previous_weight"] for d in evo["deltas"]}
        ) if evo["deltas"] else current["signal_weights"],
        "signal_weights": evo["new_weights"],
        "deltas": evo["deltas"],
        "history_logged": history_entries,
        "ui_manifest": compute_ui_manifest(current),
        "trace": evo["trace"],
    }
