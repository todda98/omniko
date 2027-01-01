"""Optional Local AI Orchestration for the Hybrid Decision Engine.

All functions in this module:
- Start from a complete deterministic baseline (or produce one cleanly).
- Respect `local_only` via `llm_providers.enforce_local_only_target`.
- Use bounded timeouts (<= 12s) and catch offline/timeout/parse failures gracefully,
  returning deterministic output with an explicit `ai_fallback_reason` in `DecisionTrace`.
"""
from __future__ import annotations

import json
import logging
import re
import time
from typing import Any, Dict, List, Optional, Tuple

import httpx

import database
import llm_providers
from llama_manager import llama_manager
from . import deterministic as det

logger = logging.getLogger("omnilocal.hybrid.orchestrator")

MAX_WARDROBE_IMAGE_CHARS = 750_000
MAX_LLM_TIMEOUT_S = 12.0

WARDROBE_CATEGORIES = (
    "top", "bottom", "outerwear", "footwear", "dress", "activewear", "accessory", "stage_gear"
)
WARDROBE_STYLES = ("casual", "smart_casual", "formal", "sport", "stage")
WARDROBE_SEASONS = ("spring", "summer", "autumn", "winter", "all")


def _strip_think_and_fences(text: str) -> str:
    t = re.sub(r"<think>.*?</think>", "", text or "", flags=re.DOTALL | re.IGNORECASE).strip()
    t = re.sub(r"^```(?:json|markdown|md)?\s*", "", t, flags=re.IGNORECASE)
    t = re.sub(r"\s*```$", "", t)
    return t.strip()


def _extract_json_dict(text: str) -> Optional[Dict[str, Any]]:
    cleaned = _strip_think_and_fences(text)
    if not cleaned:
        return None
    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except Exception:
        pass
    m = re.search(r"\{.*\}", cleaned, re.DOTALL)
    if m:
        try:
            parsed = json.loads(m.group(0))
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            pass
    return None


async def _call_local_llm(
    messages: List[Dict[str, Any]],
    *,
    local_only: bool = False,
    timeout_s: float = 8.0,
    temperature: float = 0.4,
    max_tokens: int = 512,
    settings_override: Optional[Dict[str, Any]] = None,
) -> Tuple[Optional[str], str, str]:
    """Attempt a bounded chat-completions call to the active (privacy-safe) LLM.

    Returns `(content_or_none, fallback_reason, model_label)`.
    """
    timeout_s = max(0.5, min(float(timeout_s or 8.0), MAX_LLM_TIMEOUT_S))
    try:
        cfg = dict(settings_override) if settings_override is not None else database.get_settings()
    except Exception:
        cfg = {}

    raw_target = llm_providers.resolve_active_llm_target(cfg, llama_manager)
    privacy = llm_providers.enforce_local_only_target(
        raw_target,
        cfg,
        llama_manager,
        require_local_only=bool(local_only),
    )
    target = privacy["target"]
    model_label = str(target.get("label") or target.get("model_id") or "")

    if privacy.get("blocked"):
        return None, "local_only_blocked_external_llm", model_label
    if not target.get("configured") or not str(target.get("v1_url") or "").strip():
        return None, "llm_not_configured", model_label
    if target.get("is_local_llama") and not llama_manager.check_health():
        return None, "local_llama_offline", model_label

    payload: Dict[str, Any] = {
        "model": target.get("model_id") or "local-model",
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "stream": False,
    }
    url = f"{str(target['v1_url']).rstrip('/')}/chat/completions"
    headers = dict(target.get("headers") or {"Content-Type": "application/json"})

    try:
        async with httpx.AsyncClient(timeout=timeout_s) as client:
            resp = await client.post(url, headers=headers, json=payload)
        if resp.status_code != 200:
            return None, f"llm_http_{resp.status_code}", model_label
        data = resp.json()
        choices = data.get("choices") or []
        if not choices:
            return None, "llm_empty_choices", model_label
        content = str((choices[0].get("message") or {}).get("content") or "").strip()
        cleaned = _strip_think_and_fences(content)
        if not cleaned:
            return None, "llm_empty_content", model_label
        return cleaned, "", model_label
    except httpx.TimeoutException:
        return None, "llm_timeout", model_label
    except Exception as exc:
        return None, f"llm_unavailable:{type(exc).__name__}", model_label


# ---------------------------------------------------------------------------
# 1. Daily Journal Semantic Reflection
# ---------------------------------------------------------------------------

async def polish_journal_reflection(
    base_draft: Dict[str, Any],
    signals: Optional[Dict[str, Any]] = None,
    *,
    profile: Optional[Dict[str, Any]] = None,
    lang: str = "en",
    local_only: bool = False,
    timeout_s: float = 8.0,
) -> Dict[str, Any]:
    """Enrich a deterministic daily journal draft with optional local LLM reflection."""
    t0 = time.perf_counter()
    base_summary = str(base_draft.get("summary_md") or "").strip()
    base_title = str(base_draft.get("title") or "").strip()
    archetype = str((profile or {}).get("archetype") or "balanced")
    is_it = (lang or "en").strip().lower().startswith("it")

    sys_prompt = (
        "Sei il diario personale riflessivo di Omniko. Ricevi una bozza deterministica basata su segnali indiretti "
        "e la rendi piu' naturale, empatica e concisa in italiano (max 120 parole), mantenendo intatti tutti i dati reali senza inventare cifre."
        if is_it else
        "You are Omniko's reflective personal journal writer. Refine the deterministic indirect-signal draft into natural, warm, concise prose (max 120 words), keeping all numbers accurate without inventing any metrics."
    )
    user_prompt = (
        f"Profile archetype: {archetype}\n"
        f"Base title: {base_title}\n"
        f"Signals: {json.dumps(signals or {}, ensure_ascii=False)[:600]}\n"
        f"Deterministic draft:\n{base_summary}\n"
        "Return ONLY JSON: {\"title\": \"...\", \"summary_md\": \"...\"}"
    )

    content, fallback_reason, model_label = await _call_local_llm(
        [{"role": "system", "content": sys_prompt}, {"role": "user", "content": user_prompt}],
        local_only=local_only,
        timeout_s=timeout_s,
        temperature=0.45,
        max_tokens=360,
    )

    if content:
        parsed = _extract_json_dict(content)
        polished_summary = str((parsed or {}).get("summary_md") or "").strip() or content
        polished_title = str((parsed or {}).get("title") or "").strip() or base_title
        latency_ms = (time.perf_counter() - t0) * 1000.0
        return {
            "title": polished_title[:160],
            "summary_md": polished_summary,
            "generation_mode": "hybrid_llm",
            "model_used": model_label,
            "trace": det.build_decision_trace(
                engine_mode="hybrid",
                latency_ms=latency_ms,
                factors=[{"name": "deterministic_base", "value": len(base_summary), "weight": 1.0, "contribution": 1.0, "detail": "refined_by_local_llm"}],
                ai_augmented=True,
                ai_fallback_reason="",
                confidence=0.92,
            ),
        }

    latency_ms = (time.perf_counter() - t0) * 1000.0
    return {
        "title": base_title,
        "summary_md": base_summary,
        "generation_mode": "deterministic",
        "model_used": "",
        "trace": det.build_decision_trace(
            engine_mode="deterministic",
            latency_ms=latency_ms,
            factors=[{"name": "deterministic_base", "value": len(base_summary), "weight": 1.0, "contribution": 1.0, "detail": "deterministic_fallback"}],
            ai_augmented=False,
            ai_fallback_reason=fallback_reason,
            confidence=0.88,
        ),
    }


# ---------------------------------------------------------------------------
# 2. Morning Briefing Natural Prose Polish
# ---------------------------------------------------------------------------

async def polish_briefing_prose(
    base_briefing: Dict[str, Any],
    *,
    profile: Optional[Dict[str, Any]] = None,
    lang: str = "en",
    local_only: bool = False,
    timeout_s: float = 8.0,
) -> Dict[str, Any]:
    """Optionally polish deterministic morning briefing text & spoken TTS script."""
    t0 = time.perf_counter()
    base_md = str(base_briefing.get("text_md") or "").strip()
    base_spoken = str(base_briefing.get("spoken_script") or "").strip()
    archetype = str((profile or {}).get("archetype") or base_briefing.get("profile_archetype") or "balanced")
    tone = str(base_briefing.get("tone") or "neutral_warm")
    is_it = (lang or "en").strip().lower().startswith("it")

    sys_prompt = (
        f"Sei Omniko. Adatta il briefing mattutino al profilo '{archetype}' con tono '{tone}' in italiano. "
        "Mantieni tutti i fatti reali (meteo, outfit, impegni, energia) senza inventare nulla. "
        "Restituisci SOLO JSON: {\"text_md\": \"...\", \"spoken_script\": \"...\"}"
        if is_it else
        f"You are Omniko. Adapt the morning briefing for profile '{archetype}' with tone '{tone}' in English. "
        "Keep all real facts (weather, outfit, agenda, energy) intact without inventing details. "
        "Return ONLY JSON: {\"text_md\": \"...\", \"spoken_script\": \"...\"}"
    )
    user_prompt = (
        f"Deterministic markdown:\n{base_md[:1600]}\n\n"
        f"Deterministic spoken script:\n{base_spoken[:900]}"
    )

    content, fallback_reason, model_label = await _call_local_llm(
        [{"role": "system", "content": sys_prompt}, {"role": "user", "content": user_prompt}],
        local_only=local_only,
        timeout_s=timeout_s,
        temperature=0.45,
        max_tokens=560,
    )

    if content:
        parsed = _extract_json_dict(content)
        if parsed and (parsed.get("text_md") or parsed.get("spoken_script")):
            new_md = str(parsed.get("text_md") or base_md).strip()
            new_spoken = str(parsed.get("spoken_script") or base_spoken).strip()
            latency_ms = (time.perf_counter() - t0) * 1000.0
            return {
                "text_md": new_md,
                "spoken_script": new_spoken,
                "ai_augmented": True,
                "model_used": model_label,
                "trace": det.build_decision_trace(
                    engine_mode="hybrid",
                    latency_ms=latency_ms,
                    factors=[{"name": "briefing_tone", "value": tone, "weight": 1.0, "contribution": 1.0, "detail": f"archetype={archetype}"}],
                    ai_augmented=True,
                    ai_fallback_reason="",
                    confidence=0.92,
                ),
            }
        fallback_reason = "llm_invalid_json"

    latency_ms = (time.perf_counter() - t0) * 1000.0
    return {
        "text_md": base_md,
        "spoken_script": base_spoken,
        "ai_augmented": False,
        "model_used": "",
        "trace": det.build_decision_trace(
            engine_mode="deterministic",
            latency_ms=latency_ms,
            factors=[{"name": "briefing_tone", "value": tone, "weight": 1.0, "contribution": 1.0, "detail": "deterministic_template"}],
            ai_augmented=False,
            ai_fallback_reason=fallback_reason,
            confidence=0.9,
        ),
    }


# ---------------------------------------------------------------------------
# 3. Gift Idea Synthesis
# ---------------------------------------------------------------------------

async def synthesize_gift_ideas(
    occasion: Dict[str, Any],
    memory_evidence: Optional[List[Dict[str, Any]]] = None,
    *,
    lang: str = "en",
    local_only: bool = False,
    timeout_s: float = 8.0,
) -> Dict[str, Any]:
    """Synthesize 3 concrete gift ideas from local memory evidence + interests."""
    t0 = time.perf_counter()
    person = str(occasion.get("person_name") or "Friend").strip()
    occ_type = str(occasion.get("occasion_type") or "birthday").strip()
    interests = [str(x).strip() for x in (occasion.get("interests") or []) if str(x).strip()]
    budget = str(occasion.get("budget_hint") or "").strip()
    ev_list = list(memory_evidence or [])[:5]
    is_it = (lang or "en").strip().lower().startswith("it")

    # Deterministic baseline gift ideas
    det_ideas: List[Dict[str, str]] = []
    for ev_item in ev_list[:2]:
        snip = str(ev_item.get("snippet") or "").strip()
        if snip:
            det_ideas.append({
                "title": (f"Idea ispirata a nota per {person}" if is_it else f"Memory-inspired gift for {person}"),
                "rationale": snip[:140],
                "source": "memory",
            })
    for intr in interests:
        if len(det_ideas) >= 3:
            break
        det_ideas.append({
            "title": (f"Regalo curato a tema {intr}" if is_it else f"Curated {intr} gift"),
            "rationale": (
                f"Basato sugli interessi salvati per {person}" + (f" (budget: {budget})" if budget else "")
                if is_it else
                f"Based on saved interests for {person}" + (f" (budget: {budget})" if budget else "")
            ),
            "source": "interest",
        })
    while len(det_ideas) < 3:
        idx = len(det_ideas) + 1
        det_ideas.append({
            "title": (
                f"Esperienza condivisa o biglietto personalizzato #{idx}"
                if is_it else
                f"Shared experience or handwritten keepsake #{idx}"
            ),
            "rationale": (
                f"Per {occ_type} di {person}" if is_it else f"Thoughtful option for {person}'s {occ_type}"
            ),
            "source": "baseline",
        })

    sys_prompt = (
        "Proponi esattamente 3 idee regalo concrete e personalizzate basandoti SOLO sui ricordi e interessi forniti. "
        "Restituisci SOLO JSON: {\"ideas\": [{\"title\": \"...\", \"rationale\": \"...\"}]}"
        if is_it else
        "Propose exactly 3 concrete, personalized gift ideas grounded ONLY in the provided local memories and interests. "
        "Return ONLY JSON: {\"ideas\": [{\"title\": \"...\", \"rationale\": \"...\"}]}"
    )
    user_prompt = (
        f"Person: {person} ({occasion.get('relationship', '')}), Occasion: {occ_type}, Budget: {budget or 'unspecified'}\n"
        f"Interests: {interests}\n"
        f"Local memory evidence: {json.dumps(ev_list, ensure_ascii=False)[:900]}"
    )

    content, fallback_reason, model_label = await _call_local_llm(
        [{"role": "system", "content": sys_prompt}, {"role": "user", "content": user_prompt}],
        local_only=local_only,
        timeout_s=timeout_s,
        temperature=0.55,
        max_tokens=400,
    )
    if content:
        parsed = _extract_json_dict(content)
        raw_ideas = (parsed or {}).get("ideas")
        if isinstance(raw_ideas, list) and raw_ideas:
            llm_ideas: List[Dict[str, str]] = []
            for item in raw_ideas[:3]:
                if isinstance(item, dict) and item.get("title"):
                    llm_ideas.append({
                        "title": str(item["title"])[:120],
                        "rationale": str(item.get("rationale") or "")[:240],
                        "source": "hybrid_llm",
                    })
            if llm_ideas:
                latency_ms = (time.perf_counter() - t0) * 1000.0
                return {
                    "ideas": llm_ideas,
                    "ai_augmented": True,
                    "model_used": model_label,
                    "trace": det.build_decision_trace(
                        engine_mode="hybrid",
                        latency_ms=latency_ms,
                        factors=[{"name": "memory_evidence", "value": len(ev_list), "weight": 1.0, "contribution": float(len(llm_ideas)), "detail": "synthesized_by_local_llm"}],
                        ai_augmented=True,
                        ai_fallback_reason="",
                        confidence=0.9,
                    ),
                }
        fallback_reason = "llm_invalid_json"

    latency_ms = (time.perf_counter() - t0) * 1000.0
    return {
        "ideas": det_ideas[:3],
        "ai_augmented": False,
        "model_used": "",
        "trace": det.build_decision_trace(
            engine_mode="deterministic",
            latency_ms=latency_ms,
            factors=[{"name": "memory_evidence", "value": len(ev_list), "weight": 1.0, "contribution": float(len(det_ideas)), "detail": "deterministic_interest_memory_match"}],
            ai_augmented=False,
            ai_fallback_reason=fallback_reason,
            confidence=0.82 if ev_list or interests else 0.6,
        ),
    }


# ---------------------------------------------------------------------------
# 4. Wardrobe Photo / Hint Tagging (Draft only, never writes DB)
# ---------------------------------------------------------------------------

def _heuristic_wardrobe_draft(hint: str, filename: str, *, lang: str = "en") -> Dict[str, Any]:
    text = f"{hint} {filename}".strip().lower()
    tokens = set(re.findall(r"[a-zA-Z0-9àèéìòù_-]+", text))

    # Category inference
    category = "top"
    if tokens.intersection({"jeans", "pants", "trousers", "pantaloni", "chino", "shorts", "skirt", "gonna"}):
        category = "bottom"
    elif tokens.intersection({"jacket", "coat", "parka", "giacca", "cappotto", "impermeabile", "raincoat", "blazer", "hoodie"}):
        category = "outerwear"
    elif tokens.intersection({"shoes", "sneakers", "boots", "scarpe", "stivali", "loafers", "running_shoes"}):
        category = "footwear"
    elif tokens.intersection({"dress", "abito", "vestito", "suit"}):
        category = "dress"
    elif tokens.intersection({"leggings", "jersey", "sport", "activewear", "gym", "running", "tuta", "tracksuit"}):
        category = "activewear"
    elif tokens.intersection({"guitar_strap", "stage", "performance", "tuxedo"}):
        category = "stage_gear"
    elif tokens.intersection({"belt", "scarf", "hat", "watch", "bag", "cintura", "sciarpa", "cappello", "borsa"}):
        category = "accessory"

    # Colors
    color_vocab = {
        "black": "black", "nero": "black", "nera": "black",
        "white": "white", "bianco": "white", "bianca": "white",
        "blue": "blue", "navy": "navy", "blu": "blue",
        "gray": "gray", "grey": "gray", "grigio": "gray",
        "green": "green", "verde": "green",
        "red": "red", "rosso": "red",
        "brown": "brown", "marrone": "brown", "beige": "beige",
    }
    colors = sorted({norm for tok, norm in color_vocab.items() if tok in tokens}) or ["neutral"]

    # Styles
    styles: List[str] = []
    if tokens.intersection({"sport", "running", "gym", "sneakers", "active", "trail"}):
        styles.append("sport")
    if tokens.intersection({"formal", "suit", "blazer", "elegante", "giacca", "camicia", "shirt"}):
        styles.append("formal")
    if tokens.intersection({"smart", "chino", "loafers", "polo"}):
        styles.append("smart_casual")
    if tokens.intersection({"stage", "concert", "palco"}):
        styles.append("stage")
    if not styles:
        styles.append("casual")

    # Warmth & waterproof
    waterproof = bool(tokens.intersection({"waterproof", "rain", "goretex", "impermeabile", "pioggia", "shell", "parka"}))
    warmth = 2
    seasons = ["all"]
    if tokens.intersection({"coat", "wool", "parka", "puffer", "cappotto", "lana", "winter", "invernale"}):
        warmth = 5
        seasons = ["autumn", "winter"]
    elif tokens.intersection({"jacket", "sweater", "hoodie", "giacca", "maglione", "felpa"}):
        warmth = 3
        seasons = ["spring", "autumn", "winter"]
    elif tokens.intersection({"tshirt", "t-shirt", "shorts", "linen", "lino", "summer", "estivo"}):
        warmth = 1
        seasons = ["spring", "summer"]

    clean_hint = (hint or "").strip()
    if clean_hint:
        name = clean_hint[:64]
    elif filename:
        stem = re.sub(r"\.[a-z0-9]{2,5}$", "", filename, flags=re.IGNORECASE)
        name = re.sub(r"[_-]+", " ", stem).strip()[:64] or ("Capo guardaroba" if lang == "it" else "Wardrobe item")
    else:
        name = "Capo guardaroba" if lang == "it" else "Wardrobe item"

    tags = sorted((tokens - {"jpg", "jpeg", "png", "webp", "heic"}) & (set(color_vocab) | set(styles) | {category}))
    return {
        "name": name,
        "category": category,
        "colors": colors,
        "seasons": seasons,
        "styles": styles,
        "warmth": warmth,
        "waterproof": waterproof,
        "tags": tags[:10],
    }


async def tag_wardrobe_photo(
    image_data_url: str = "",
    hint: str = "",
    filename: str = "",
    *,
    lang: str = "en",
    local_only: bool = False,
    timeout_s: float = 10.0,
) -> Dict[str, Any]:
    """Extract draft wardrobe attributes from photo + optional hint (never writes DB)."""
    t0 = time.perf_counter()
    img = (image_data_url or "").strip()
    if len(img) > MAX_WARDROBE_IMAGE_CHARS:
        raise ValueError(f"image_data_url exceeds max allowed size ({MAX_WARDROBE_IMAGE_CHARS} chars).")

    draft = _heuristic_wardrobe_draft(hint, filename, lang=lang)
    fallback_reason = "no_image_data_provided"

    if img:
        sys_prompt = (
            "Extract clothing attributes from the provided image and optional user hint. "
            "Return ONLY valid JSON: "
            '{"name":"...","category":"top|bottom|outerwear|footwear|dress|activewear|accessory|stage_gear",'
            '"colors":["..."],"seasons":["spring|summer|autumn|winter|all"],'
            '"styles":["casual|smart_casual|formal|sport|stage"],"warmth":1,"waterproof":false,"tags":["..."]}'
        )
        user_content: List[Dict[str, Any]] = [
            {"type": "text", "text": f"Hint: {hint or '(none)'} | Filename: {filename or '(none)'}"},
            {"type": "image_url", "image_url": {"url": img}},
        ]
        content, fallback_reason, model_label = await _call_local_llm(
            [{"role": "system", "content": sys_prompt}, {"role": "user", "content": user_content}],
            local_only=local_only,
            timeout_s=timeout_s,
            temperature=0.2,
            max_tokens=320,
        )
        if content:
            parsed = _extract_json_dict(content)
            if parsed and parsed.get("name"):
                cat = str(parsed.get("category") or draft["category"]).lower()
                if cat not in WARDROBE_CATEGORIES:
                    cat = draft["category"]
                styles = [str(s).lower() for s in (parsed.get("styles") or []) if str(s).lower() in WARDROBE_STYLES]
                seasons = [str(s).lower() for s in (parsed.get("seasons") or []) if str(s).lower() in WARDROBE_SEASONS]
                try:
                    warmth = max(1, min(5, int(parsed.get("warmth") or draft["warmth"])))
                except (TypeError, ValueError):
                    warmth = draft["warmth"]
                merged_draft = {
                    "name": str(parsed["name"]).strip()[:80],
                    "category": cat,
                    "colors": [str(c).lower() for c in (parsed.get("colors") or draft["colors"])[:5]],
                    "seasons": seasons or draft["seasons"],
                    "styles": styles or draft["styles"],
                    "warmth": warmth,
                    "waterproof": bool(parsed.get("waterproof", draft["waterproof"])),
                    "tags": [str(t).lower() for t in (parsed.get("tags") or draft["tags"])[:10]],
                }
                latency_ms = (time.perf_counter() - t0) * 1000.0
                return {
                    "draft": merged_draft,
                    "needs_confirmation": True,
                    "model_used": model_label,
                    "trace": det.build_decision_trace(
                        engine_mode="hybrid",
                        latency_ms=latency_ms,
                        factors=[{"name": "vision_llm_tagger", "value": cat, "weight": 1.0, "contribution": 1.0, "detail": "extracted_from_photo"}],
                        ai_augmented=True,
                        ai_fallback_reason="",
                        confidence=0.9,
                    ),
                }
            if not fallback_reason:
                fallback_reason = "llm_invalid_json"

    latency_ms = (time.perf_counter() - t0) * 1000.0
    return {
        "draft": draft,
        "needs_confirmation": True,
        "model_used": "",
        "trace": det.build_decision_trace(
            engine_mode="deterministic",
            latency_ms=latency_ms,
            factors=[{"name": "heuristic_tagger", "value": draft["category"], "weight": 1.0, "contribution": 1.0, "detail": f"hint='{hint[:40]}', file='{filename[:40]}'"}],
            ai_augmented=False,
            ai_fallback_reason=fallback_reason,
            confidence=0.72,
        ),
    }
