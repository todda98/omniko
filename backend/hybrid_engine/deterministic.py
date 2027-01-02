"""Deterministic, statistical, and graph pipelines for the Hybrid Decision Engine.

All functions in this module are:
- 100% deterministic for identical inputs (no randomness, no network I/O, no LLM calls).
- Fast (< 50 ms latency budget, typically < 2 ms).
- Explainable via structured `DecisionTrace` payloads.
"""
from __future__ import annotations

import json
import math
import re
import time
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

WEIGHT_KEYS = (
    "sleep",
    "recovery",
    "activity",
    "calendar_load",
    "craft_cadence",
    "wardrobe_weather",
    "gift_lookahead",
)

DEFAULT_SIGNAL_WEIGHTS: Dict[str, float] = {k: 1.0 for k in WEIGHT_KEYS}

_TOKEN_RE = re.compile(r"[a-z0-9àèéìòù_-]{2,}")
_MMDD_RE = re.compile(r"^\s*(\d{1,2})-(\d{1,2})\s*$")


def clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, float(val)))


def normalize_weights(raw: Optional[Dict[str, Any]]) -> Dict[str, float]:
    out = dict(DEFAULT_SIGNAL_WEIGHTS)
    if isinstance(raw, dict):
        for k in WEIGHT_KEYS:
            if k in raw and raw[k] is not None:
                try:
                    out[k] = round(clamp(float(raw[k]), 0.1, 2.0), 4)
                except (TypeError, ValueError):
                    pass
    return out


def build_decision_trace(
    *,
    engine_mode: str = "deterministic",
    latency_ms: float = 0.0,
    factors: Optional[List[Dict[str, Any]]] = None,
    ai_augmented: bool = False,
    ai_fallback_reason: str = "",
    confidence: float = 1.0,
) -> Dict[str, Any]:
    clean_factors: List[Dict[str, Any]] = []
    for f in factors or []:
        if not isinstance(f, dict):
            continue
        clean_factors.append({
            "name": str(f.get("name") or "factor"),
            "value": f.get("value"),
            "weight": round(float(f.get("weight") or 1.0), 4),
            "contribution": round(float(f.get("contribution") or 0.0), 4),
            "detail": str(f.get("detail") or ""),
        })
    return {
        "engine_mode": "hybrid" if ai_augmented and engine_mode == "hybrid" else (
            engine_mode if engine_mode in ("deterministic", "hybrid") else "deterministic"
        ),
        "latency_ms": round(max(0.0, float(latency_ms)), 3),
        "deterministic_factors": clean_factors,
        "ai_augmented": bool(ai_augmented),
        "ai_fallback_reason": str(ai_fallback_reason or ""),
        "confidence": round(clamp(float(confidence), 0.0, 1.0), 3),
    }


def _safe_float(val: Any) -> Optional[float]:
    if val is None or val == "":
        return None
    try:
        f = float(val)
        return None if math.isnan(f) or math.isinf(f) else f
    except (TypeError, ValueError):
        return None


def _parse_dt_utc(raw: Any) -> Optional[datetime]:
    if isinstance(raw, datetime):
        return raw if raw.tzinfo is not None else raw.replace(tzinfo=timezone.utc)
    s = str(raw or "").strip()
    if not s:
        return None
    try:
        if len(s) == 10 and s[4] == "-" and s[7] == "-":
            return datetime.fromisoformat(s + "T00:00:00+00:00")
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


def _parse_date(raw: Any) -> Optional[date]:
    if isinstance(raw, date) and not isinstance(raw, datetime):
        return raw
    if isinstance(raw, datetime):
        return raw.date()
    s = str(raw or "").strip()
    if len(s) < 10:
        return None
    try:
        return date.fromisoformat(s[:10])
    except Exception:
        return None


def _parse_date_cached(raw: Any, cache: Dict[str, Optional[date]]) -> Optional[date]:
    if isinstance(raw, date) and not isinstance(raw, datetime):
        return raw
    if isinstance(raw, datetime):
        return raw.date()
    if not raw:
        return None
    s = str(raw).strip()
    if len(s) < 10:
        return None
    key = s[:10]
    if key in cache:
        return cache[key]
    try:
        parsed = date.fromisoformat(key)
    except Exception:
        parsed = None
    cache[key] = parsed
    return parsed


def _tokenize(text: str) -> List[str]:
    if not text:
        return []
    return _TOKEN_RE.findall(text.lower())


def circular_month_day_delta(month_day: str, today: date) -> Optional[int]:
    """Return days until next occurrence of `MM-DD` (handling Dec->Jan rollover and Feb 29)."""
    m = _MMDD_RE.match(str(month_day or ""))
    if not m:
        return None
    month, day = int(m.group(1)), int(m.group(2))
    if not (1 <= month <= 12 and 1 <= day <= 31):
        return None

    def _safe_date(yr: int) -> Optional[date]:
        try:
            return date(yr, month, day)
        except ValueError:
            if month == 2 and day == 29:
                return date(yr, 2, 28)
            return None

    d_this = _safe_date(today.year)
    d_next = _safe_date(today.year + 1)
    candidates: List[int] = []
    for dt in (d_this, d_next):
        if dt is not None:
            delta = (dt - today).days
            if delta >= 0:
                candidates.append(delta)
    return min(candidates) if candidates else None


# ---------------------------------------------------------------------------
# 1. Indirect Signal Indices
# ---------------------------------------------------------------------------

def compute_indirect_indices(
    signals: Optional[Dict[str, Any]],
    signal_weights: Optional[Dict[str, float]] = None,
) -> Dict[str, Any]:
    """Compute normalized 0-100 readiness, rhythm, and load indices deterministically."""
    t0 = time.perf_counter()
    sig = signals or {}
    w = normalize_weights(signal_weights)
    factors: List[Dict[str, Any]] = []
    observed_count = 0

    sleep_min = _safe_float(sig.get("sleep_min"))
    sleep_eff = _safe_float(sig.get("sleep_efficiency"))
    hrv_ms = _safe_float(sig.get("hrv_ms"))
    resting_hr = _safe_float(sig.get("resting_hr"))
    steps = _safe_float(sig.get("steps"))
    workout_min = _safe_float(sig.get("workout_min"))
    active_kcal = _safe_float(sig.get("active_kcal"))
    cal_count = _safe_float(sig.get("calendar_events_count")) or 0.0
    cal_busy = _safe_float(sig.get("calendar_busy_min")) or 0.0
    app_turns = _safe_float(sig.get("app_turns_count")) or 0.0
    craft_min = _safe_float(sig.get("craft_minutes")) or 0.0

    # Sleep component (0-100)
    if sleep_min is not None:
        observed_count += 1
        sleep_dur_score = clamp((sleep_min / 450.0) * 100.0, 15.0, 100.0)
        if sleep_min > 570.0:
            sleep_dur_score = clamp(100.0 - (sleep_min - 570.0) * 0.15, 65.0, 100.0)
        if sleep_eff is not None:
            observed_count += 1
            sleep_score = 0.7 * sleep_dur_score + 0.3 * clamp(sleep_eff, 20.0, 100.0)
        else:
            sleep_score = sleep_dur_score
        factors.append({
            "name": "sleep",
            "value": round(sleep_min, 1),
            "weight": w["sleep"],
            "contribution": round(sleep_score, 2),
            "detail": f"sleep_min={sleep_min:.0f}" + (f", eff={sleep_eff:.0f}%" if sleep_eff is not None else ""),
        })
    else:
        sleep_score = 65.0
        factors.append({
            "name": "sleep",
            "value": None,
            "weight": w["sleep"],
            "contribution": 65.0,
            "detail": "neutral_baseline_no_sleep_data",
        })

    # Recovery component (HRV / resting HR)
    rec_parts: List[float] = []
    if hrv_ms is not None:
        observed_count += 1
        rec_parts.append(clamp(((hrv_ms - 20.0) / 70.0) * 100.0, 20.0, 100.0))
    if resting_hr is not None:
        observed_count += 1
        # Lower resting HR around 45-60 -> high recovery; 85+ -> lower
        rec_parts.append(clamp(100.0 - ((resting_hr - 48.0) * 1.6), 20.0, 100.0))
    if rec_parts:
        recovery_score = sum(rec_parts) / len(rec_parts)
        factors.append({
            "name": "recovery",
            "value": {"hrv_ms": hrv_ms, "resting_hr": resting_hr},
            "weight": w["recovery"],
            "contribution": round(recovery_score, 2),
            "detail": "biometric_recovery_observed",
        })
    else:
        recovery_score = 65.0
        factors.append({
            "name": "recovery",
            "value": None,
            "weight": w["recovery"],
            "contribution": 65.0,
            "detail": "neutral_baseline_no_hr_hrv",
        })

    # Physical activity score
    act_parts: List[float] = []
    if steps is not None:
        observed_count += 1
        act_parts.append(clamp((steps / 9000.0) * 100.0, 10.0, 100.0))
    if workout_min is not None:
        observed_count += 1
        act_parts.append(clamp((workout_min / 60.0) * 100.0, 10.0, 100.0))
    if active_kcal is not None:
        observed_count += 1
        act_parts.append(clamp((active_kcal / 550.0) * 100.0, 10.0, 100.0))
    activity_score = (sum(act_parts) / len(act_parts)) if act_parts else 55.0
    factors.append({
        "name": "activity",
        "value": {"steps": steps, "workout_min": workout_min, "active_kcal": active_kcal},
        "weight": w["activity"],
        "contribution": round(activity_score, 2),
        "detail": "observed_activity" if act_parts else "neutral_baseline_no_activity",
    })

    # Calendar & cognitive load
    if cal_count > 0 or cal_busy > 0 or app_turns > 0 or craft_min > 0:
        observed_count += 1
    cal_strain = clamp((cal_busy / 360.0) * 70.0 + (cal_count / 8.0) * 30.0, 0.0, 100.0)
    phys_strain = clamp(
        ((workout_min or 0.0) / 90.0) * 55.0 + ((steps or 0.0) / 18000.0) * 30.0 + ((active_kcal or 0.0) / 1000.0) * 15.0,
        0.0,
        100.0,
    )
    app_strain = clamp((app_turns / 40.0) * 40.0 + (craft_min / 240.0) * 40.0, 0.0, 100.0)

    load_index = clamp(
        (cal_strain * w["calendar_load"] + phys_strain * w["activity"] + app_strain * 0.6)
        / max(0.5, w["calendar_load"] + w["activity"] + 0.6),
        0.0,
        100.0,
    )
    factors.append({
        "name": "calendar_load",
        "value": {"events": int(cal_count), "busy_min": int(cal_busy), "app_turns": int(app_turns)},
        "weight": w["calendar_load"],
        "contribution": round(load_index, 2),
        "detail": f"cal_strain={cal_strain:.1f}, phys_strain={phys_strain:.1f}",
    })

    # Readiness rewards sleep & recovery, gently tempered by excessive load
    readiness_num = sleep_score * w["sleep"] + recovery_score * w["recovery"] - (max(0.0, load_index - 65.0) * 0.35)
    readiness_den = max(0.2, w["sleep"] + w["recovery"])
    readiness_index = clamp(readiness_num / readiness_den, 5.0, 100.0)

    # Rhythm rewards balanced sleep + activity + craft engagement without overload
    craft_score = clamp((craft_min / 60.0) * 100.0, 35.0, 100.0) if craft_min > 0 else 55.0
    overload_penalty = max(0.0, load_index - 80.0) * 0.4
    rhythm_index = clamp(
        (
            sleep_score * w["sleep"]
            + activity_score * w["activity"]
            + craft_score * w["craft_cadence"]
        )
        / max(0.3, w["sleep"] + w["activity"] + w["craft_cadence"])
        - overload_penalty,
        5.0,
        100.0,
    )

    confidence = clamp(0.45 + min(0.55, observed_count * 0.08), 0.45, 1.0)
    latency_ms = (time.perf_counter() - t0) * 1000.0
    return {
        "readiness_index": round(readiness_index, 1),
        "rhythm_index": round(rhythm_index, 1),
        "load_index": round(load_index, 1),
        "observed_signals_count": observed_count,
        "trace": build_decision_trace(
            engine_mode="deterministic",
            latency_ms=latency_ms,
            factors=factors,
            ai_augmented=False,
            confidence=confidence,
        ),
    }


# ---------------------------------------------------------------------------
# 2. Smart Wardrobe Outfit Matcher
# ---------------------------------------------------------------------------

def _infer_target_context(
    *,
    events: Sequence[Dict[str, Any]],
    profile: Optional[Dict[str, Any]],
    occasion: str,
) -> Tuple[str, List[str]]:
    occ = (occasion or "").strip().lower()
    if occ in ("formal", "smart_casual", "casual", "sport", "stage"):
        return occ, [occ]

    dress_rank = {"formal": 5, "stage": 4, "smart_casual": 3, "sport": 2, "casual": 1}
    best_code = ""
    best_rank = 0
    keywords: List[str] = _tokenize(occ)

    for ev in events or []:
        dc = str(ev.get("dress_code") or "").strip().lower()
        cat = str(ev.get("category") or "").strip().lower()
        if not dc:
            if cat == "fitness":
                dc = "sport"
            elif cat == "formal":
                dc = "formal"
            elif cat == "music":
                dc = "stage"
            elif cat == "work":
                dc = "smart_casual"
            elif cat == "social":
                dc = "smart_casual"
        if dc and dress_rank.get(dc, 0) > best_rank:
            best_rank = dress_rank.get(dc, 0)
            best_code = dc
        keywords.extend(_tokenize(f"{ev.get('title', '')} {cat}"))

    if not best_code and profile:
        arch = str(profile.get("archetype") or "").lower()
        if arch == "athlete":
            best_code = "sport"
        elif arch == "entrepreneur":
            best_code = "smart_casual"
        elif arch == "musician":
            best_code = "stage"
        else:
            best_code = "casual"
    if not best_code:
        best_code = "casual"

    if profile:
        prefs = profile.get("preferences") if isinstance(profile.get("preferences"), dict) else {}
        for sp in prefs.get("style_preferences") or []:
            keywords.append(str(sp).lower())
        for role in profile.get("roles") or []:
            if isinstance(role, dict):
                keywords.extend([str(k).lower() for k in (role.get("keywords") or [])])
                keywords.append(str(role.get("category") or "").lower())

    return best_code, list(dict.fromkeys([k for k in keywords if k]))


def _target_warmth_from_weather(weather: Optional[Dict[str, Any]]) -> Tuple[float, bool, str]:
    if not weather or not weather.get("available"):
        return 2.5, False, "neutral_weather"
    temp = _safe_float(weather.get("apparent_c"))
    if temp is None:
        temp = _safe_float(weather.get("temp_c"))
    rain = bool(weather.get("is_rain_likely")) or (float(weather.get("precip_mm") or 0) >= 0.8)
    if temp is None:
        return 2.5, rain, "weather_no_temp"
    if temp <= 5.0:
        warmth = 4.8
    elif temp <= 12.0:
        warmth = 3.8
    elif temp <= 19.0:
        warmth = 2.8
    elif temp <= 25.0:
        warmth = 1.9
    else:
        warmth = 1.1
    return warmth, rain, f"{temp:.1f}C" + (", rain" if rain else "")


def _score_wardrobe_item(
    item: Dict[str, Any],
    *,
    target_warmth: float,
    rain_likely: bool,
    target_dress_code: str,
    context_keywords: Sequence[str],
    style_prefs: Sequence[str],
) -> Tuple[float, Dict[str, float]]:
    item_warmth = clamp(float(item.get("warmth") or 2), 1.0, 5.0)
    # Weather fit (0..35)
    warmth_diff = abs(item_warmth - target_warmth)
    weather_fit = clamp(30.0 * (1.0 - warmth_diff / 4.0), 4.0, 30.0)
    if rain_likely and item.get("waterproof"):
        weather_fit += 5.0
    elif not rain_likely:
        weather_fit += 3.0

    # Context fit (0..30)
    styles = [str(s).lower() for s in (item.get("styles") or [])]
    tags = [str(t).lower() for t in (item.get("tags") or [])]
    cat = str(item.get("category") or "top").lower()
    name_low = str(item.get("name") or "").lower()
    context_fit = 12.0
    if target_dress_code in styles or target_dress_code in tags:
        context_fit = 28.0
    elif target_dress_code == "sport" and (cat == "activewear" or "sport" in styles or "running" in tags):
        context_fit = 30.0
    elif target_dress_code == "stage" and (cat == "stage_gear" or "stage" in styles or "smart_casual" in styles):
        context_fit = 27.0
    elif target_dress_code == "formal" and ("smart_casual" in styles or "formal" in styles):
        context_fit = 24.0 if "smart_casual" in styles else 30.0
    elif target_dress_code == "smart_casual" and ("casual" in styles or "formal" in styles):
        context_fit = 21.0
    elif target_dress_code == "casual" and "casual" in styles:
        context_fit = 26.0
    # Keyword bonus up to +4 capped at 30
    kw_hits = sum(1 for kw in context_keywords if kw and (kw in name_low or kw in tags or kw in styles))
    context_fit = min(30.0, context_fit + min(4.0, kw_hits * 2.0))

    # Freshness (0..20)
    clean_status = str(item.get("clean_status") or "clean").lower()
    wear_count = max(0, int(item.get("wear_count") or 0))
    fresh_base = 20.0 if clean_status == "clean" else (10.0 if clean_status == "worn" else 0.0)
    freshness = max(2.0, fresh_base - min(6.0, wear_count * 0.5))

    # Style match (0..15)
    pref_set = {p.lower() for p in style_prefs if p}
    if pref_set:
        overlap = len(pref_set.intersection(set(styles) | set(tags)))
        style_match = 8.0 + min(7.0, overlap * 3.5)
    else:
        style_match = 11.0

    total = weather_fit + context_fit + freshness + style_match
    return round(total, 2), {
        "weather_fit": round(weather_fit, 2),
        "context_fit": round(context_fit, 2),
        "freshness": round(freshness, 2),
        "style_match": round(style_match, 2),
    }


def match_outfits(
    items: List[Dict[str, Any]],
    *,
    weather: Optional[Dict[str, Any]] = None,
    events: Optional[List[Dict[str, Any]]] = None,
    profile: Optional[Dict[str, Any]] = None,
    occasion: str = "",
    limit: int = 3,
) -> Dict[str, Any]:
    """Deterministically rank and assemble top outfit recommendations."""
    t0 = time.perf_counter()
    limit = max(1, min(int(limit or 3), 10))
    target_dress_code, ctx_keywords = _infer_target_context(
        events=events or [],
        profile=profile,
        occasion=occasion,
    )
    target_warmth, rain_likely, weather_tag = _target_warmth_from_weather(weather)
    prefs = (profile or {}).get("preferences") if isinstance((profile or {}).get("preferences"), dict) else {}
    style_prefs = [str(s) for s in (prefs.get("style_preferences") or [])]

    usable = [it for it in (items or []) if str(it.get("clean_status") or "clean").lower() != "laundry"]
    scored_by_cat: Dict[str, List[Tuple[float, Dict[str, Any], Dict[str, float]]]] = {}
    for it in usable:
        cat = str(it.get("category") or "top").lower()
        sc, brk = _score_wardrobe_item(
            it,
            target_warmth=target_warmth,
            rain_likely=rain_likely,
            target_dress_code=target_dress_code,
            context_keywords=ctx_keywords,
            style_prefs=style_prefs,
        )
        scored_by_cat.setdefault(cat, []).append((sc, it, brk))

    for cat_list in scored_by_cat.values():
        cat_list.sort(key=lambda tup: (-tup[0], str(tup[1].get("id") or "")))

    tops = scored_by_cat.get("top", [])[:4]
    bottoms = scored_by_cat.get("bottom", [])[:4]
    dresses = scored_by_cat.get("dress", [])[:3]
    actives = scored_by_cat.get("activewear", [])[:3]
    outerwears = scored_by_cat.get("outerwear", [])[:3]
    footwears = scored_by_cat.get("footwear", [])[:3]
    stage_gears = scored_by_cat.get("stage_gear", [])[:2]

    need_outerwear = target_warmth >= 2.7 or rain_likely
    candidates: List[Dict[str, Any]] = []
    seen_combos = set()

    def _add_combo(pieces: List[Tuple[float, Dict[str, Any], Dict[str, float]]], label: str) -> None:
        if not pieces:
            return
        ids = tuple(sorted(str(p[1].get("id") or p[1].get("name")) for p in pieces))
        if ids in seen_combos:
            return
        seen_combos.add(ids)
        avg_score = sum(p[0] for p in pieces) / len(pieces)
        brk_keys = ("weather_fit", "context_fit", "freshness", "style_match")
        avg_brk = {k: round(sum(p[2][k] for p in pieces) / len(pieces), 2) for k in brk_keys}
        # Bonus for complete outfit structure (top+bottom or dress + footwear)
        cats_present = {str(p[1].get("category") or "").lower() for p in pieces}
        completeness_bonus = 0.0
        if ("top" in cats_present and "bottom" in cats_present) or ("dress" in cats_present) or ("activewear" in cats_present):
            completeness_bonus += 2.0
        if "footwear" in cats_present:
            completeness_bonus += 1.5
        if need_outerwear and "outerwear" in cats_present:
            completeness_bonus += 2.0
        final_score = round(clamp(avg_score + completeness_bonus, 0.0, 100.0), 1)
        names = [str(p[1].get("name") or "") for p in pieces]
        candidates.append({
            "item_ids": [str(p[1].get("id") or "") for p in pieces],
            "items": [p[1] for p in pieces],
            "occasion_label": target_dress_code,
            "score": final_score,
            "breakdown": avg_brk,
            "reason": f"{label}: {', '.join(names)} (context={target_dress_code}, weather={weather_tag})",
            "weather_summary": weather_tag,
        })

    # Standard top + bottom combos
    for t_item in tops:
        for b_item in bottoms:
            base = [t_item, b_item]
            if footwears:
                base.append(footwears[0])
            if need_outerwear and outerwears:
                base.append(outerwears[0])
            if target_dress_code == "stage" and stage_gears:
                base.append(stage_gears[0])
            _add_combo(base, "Outfit")

    # Dress combos
    for d_item in dresses:
        base = [d_item]
        if footwears:
            base.append(footwears[0])
        if need_outerwear and outerwears:
            base.append(outerwears[0])
        _add_combo(base, "Dress outfit")

    # Activewear combos (prioritized when sport or activewear present)
    for a_item in actives:
        base = [a_item]
        if footwears:
            base.append(footwears[0])
        if (target_warmth >= 3.2 or rain_likely) and outerwears:
            base.append(outerwears[0])
        _add_combo(base, "Active outfit")

    # Fallback if user only has partial categories (e.g., only tops + outerwear)
    if not candidates and usable:
        top_single = sorted(
            [(sc, it, brk) for lst in scored_by_cat.values() for sc, it, brk in lst],
            key=lambda tup: (-tup[0], str(tup[1].get("id") or "")),
        )[:3]
        for tup in top_single:
            _add_combo([tup], "Single-item suggestion")

    candidates.sort(key=lambda c: (-c["score"], tuple(c["item_ids"])))
    top_outfits = candidates[:limit]

    factors = [
        {
            "name": "target_dress_code",
            "value": target_dress_code,
            "weight": 1.0,
            "contribution": 30.0,
            "detail": f"derived from occasion='{occasion}' and {len(events or [])} events",
        },
        {
            "name": "weather_target",
            "value": {"target_warmth": target_warmth, "rain_likely": rain_likely},
            "weight": 1.0,
            "contribution": 35.0,
            "detail": weather_tag,
        },
        {
            "name": "usable_wardrobe_items",
            "value": len(usable),
            "weight": 1.0,
            "contribution": float(len(top_outfits)),
            "detail": f"{len(items or []) - len(usable)} in laundry excluded",
        },
    ]
    latency_ms = (time.perf_counter() - t0) * 1000.0
    return {
        "outfits": top_outfits,
        "target_dress_code": target_dress_code,
        "target_warmth": target_warmth,
        "rain_likely": rain_likely,
        "weather_summary": weather_tag,
        "trace": build_decision_trace(
            engine_mode="deterministic",
            latency_ms=latency_ms,
            factors=factors,
            ai_augmented=False,
            confidence=0.95 if usable else 0.3,
        ),
    }


# ---------------------------------------------------------------------------
# 3. Cross-Domain Energy & Cognitive Budgeter (R2.2.1)
# ---------------------------------------------------------------------------

def compute_energy_budget(
    signals: Optional[Dict[str, Any]],
    events: Optional[List[Dict[str, Any]]] = None,
    profile: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Compute unified physical/cognitive/creative energy budgets & overload warnings."""
    t0 = time.perf_counter()
    sig = signals or {}
    weights = normalize_weights((profile or {}).get("signal_weights") if isinstance(profile, dict) else None)
    indices = compute_indirect_indices(sig, weights)
    readiness = float(indices["readiness_index"])

    ev_list = list(events or [])
    total_energy_cost = 0
    cognitive_events = 0
    physical_events = 0
    creative_events = 0
    cal_busy_min = int(_safe_float(sig.get("calendar_busy_min")) or 0)
    ev_busy_min = 0

    for ev in ev_list:
        cost = int(clamp(float(ev.get("energy_cost") or 2), 1, 5))
        total_energy_cost += cost
        cat = str(ev.get("category") or "general").lower()
        if cat in ("fitness", "travel"):
            physical_events += 1
        elif cat in ("music", "creative"):
            creative_events += 1
        else:
            cognitive_events += 1
        dt_start = _parse_dt_utc(ev.get("start_at"))
        dt_end = _parse_dt_utc(ev.get("end_at"))
        if dt_start and dt_end and dt_end > dt_start:
            ev_busy_min += int((dt_end - dt_start).total_seconds() // 60)

    effective_busy_min = max(cal_busy_min, ev_busy_min)
    workout_min = float(_safe_float(sig.get("workout_min")) or 0.0)
    steps = float(_safe_float(sig.get("steps")) or 0.0)
    app_turns = float(_safe_float(sig.get("app_turns_count")) or 0.0)

    physical_drain = (workout_min * 0.45) + max(0.0, (steps - 5000.0) / 350.0) + (physical_events * 10.0)
    cognitive_drain = (effective_busy_min * 0.14) + (total_energy_cost * 2.2) + (app_turns * 0.5)
    creative_drain = (len(ev_list) * 4.5) + (effective_busy_min * 0.07)

    physical_budget = clamp(readiness - physical_drain * weights["activity"] * 0.85, 5.0, 100.0)
    cognitive_budget = clamp(readiness - cognitive_drain * weights["calendar_load"] * 0.85, 5.0, 100.0)
    creative_budget = clamp((readiness * 0.65 + indices["rhythm_index"] * 0.35) - creative_drain, 5.0, 100.0)
    energy_envelope = clamp((physical_budget + cognitive_budget + creative_budget) / 3.0, 5.0, 100.0)

    warnings: List[Dict[str, Any]] = []
    if readiness < 55.0 and (physical_events > 0 or workout_min >= 45.0):
        warnings.append({
            "kind": "recovery_conflict",
            "severity": "high",
            "message_en": "Low physiological readiness paired with high physical load; prefer zone-2 or recovery.",
            "message_it": "Prontezza fisiologica bassa con carico fisico elevato; preferisci recupero attivo o zona 2.",
        })
    if cognitive_budget < 40.0 or effective_busy_min >= 300:
        warnings.append({
            "kind": "cognitive_overload",
            "severity": "medium" if cognitive_budget >= 25.0 else "high",
            "message_en": "Heavy meeting/task load reduces deep-work bandwidth; protect a buffer block.",
            "message_it": "Carico cognitivo/riunioni elevato; proteggi un blocco cuscinetto senza impegni.",
        })
    if len(ev_list) >= 5 and creative_budget < 50.0:
        warnings.append({
            "kind": "fragmented_day",
            "severity": "medium",
            "message_en": "Fragmented schedule across 5+ events; batch communications to preserve creative flow.",
            "message_it": "Giornata frammentata su 5+ eventi; raggruppa le comunicazioni per proteggere il focus creativo.",
        })

    if cognitive_budget >= 65.0 and len(ev_list) <= 3:
        focus_window = "morning_deep_work"
    elif physical_budget >= 65.0:
        focus_window = "active_block_then_light_admin"
    else:
        focus_window = "low_friction_maintenance"

    factors = list(indices["trace"]["deterministic_factors"]) + [
        {
            "name": "calendar_energy_cost",
            "value": {"events": len(ev_list), "energy_cost_sum": total_energy_cost, "busy_min": effective_busy_min},
            "weight": weights["calendar_load"],
            "contribution": round(-cognitive_drain, 2),
            "detail": f"physical_drain={physical_drain:.1f}, cognitive_drain={cognitive_drain:.1f}",
        }
    ]
    latency_ms = (time.perf_counter() - t0) * 1000.0
    return {
        "energy_envelope": round(energy_envelope, 1),
        "physical_budget": round(physical_budget, 1),
        "cognitive_budget": round(cognitive_budget, 1),
        "creative_budget": round(creative_budget, 1),
        "readiness_index": indices["readiness_index"],
        "rhythm_index": indices["rhythm_index"],
        "load_index": indices["load_index"],
        "calendar_load_cost": total_energy_cost,
        "overload_warnings": warnings,
        "recommended_focus_window": focus_window,
        "trace": build_decision_trace(
            engine_mode="deterministic",
            latency_ms=latency_ms,
            factors=factors,
            ai_augmented=False,
            confidence=indices["trace"]["confidence"],
        ),
    }


# ---------------------------------------------------------------------------
# 4. Frictionless Preparation Cascades (R2.2.2)
# ---------------------------------------------------------------------------

def compute_prep_cascades(
    events: List[Dict[str, Any]],
    *,
    occasions: Optional[List[Dict[str, Any]]] = None,
    wardrobe_items: Optional[List[Dict[str, Any]]] = None,
    pantry_signals: Optional[Dict[str, Any]] = None,
    weather: Optional[Dict[str, Any]] = None,
    reference_now: Optional[datetime] = None,
    horizon_hours: int = 72,
) -> Dict[str, Any]:
    """Generate 48-72h lookahead preparation steps across Calendar, Wardrobe, Pantry, and Occasions."""
    t0 = time.perf_counter()
    now = reference_now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    horizon_hours = max(12, min(int(horizon_hours or 72), 168))
    end_horizon = now + timedelta(hours=horizon_hours)
    today = now.date()

    cascades: List[Dict[str, Any]] = []
    w_items = list(wardrobe_items or [])

    # Pre-index wardrobe items once (O(W) instead of O(events * W))
    clean_by_style: Dict[str, List[str]] = {}
    laundry_by_style: Dict[str, List[str]] = {}
    clean_activewear: List[str] = []
    laundry_activewear: List[str] = []
    clean_stage: List[str] = []
    has_rain_gear = False

    for it in w_items:
        st = str(it.get("clean_status") or "clean").lower()
        cat = str(it.get("category") or "").lower()
        name = str(it.get("name") or "")
        styles = [str(s).lower() for s in (it.get("styles") or [])]
        if st == "clean":
            for s in styles:
                clean_by_style.setdefault(s, []).append(name)
            if cat == "activewear":
                clean_activewear.append(name)
            elif cat == "stage_gear":
                clean_stage.append(name)
        elif st in ("laundry", "worn"):
            for s in styles:
                laundry_by_style.setdefault(s, []).append(name)
            if cat == "activewear":
                laundry_activewear.append(name)
        if st != "laundry" and it.get("waterproof"):
            has_rain_gear = True

    rain_likely = bool(weather and weather.get("available") and weather.get("is_rain_likely"))
    win_start = now - timedelta(hours=1)

    # 1. Calendar -> Wardrobe & Weather Readiness
    upcoming_events: List[Tuple[datetime, Dict[str, Any]]] = []
    for ev in events or []:
        dt = _parse_dt_utc(ev.get("start_at"))
        if dt is None:
            continue
        if win_start <= dt <= end_horizon:
            upcoming_events.append((dt, ev))
    upcoming_events.sort(key=lambda pair: (pair[0], str(pair[1].get("id") or "")))

    for dt, ev in upcoming_events[:15]:
        ev_cat = str(ev.get("category") or "general").lower()
        dc = str(ev.get("dress_code") or "").strip().lower()
        if not dc:
            dc = (
                "sport" if ev_cat == "fitness" else
                "formal" if ev_cat == "formal" else
                "stage" if ev_cat == "music" else
                "smart_casual" if ev_cat in ("work", "social") else "casual"
            )
        clean_matches = list(clean_by_style.get(dc, ()))
        if dc == "sport" and clean_activewear:
            clean_matches.extend(clean_activewear)
        elif dc == "stage" and clean_stage:
            clean_matches.extend(clean_stage)

        laundry_matches = list(laundry_by_style.get(dc, ()))
        if dc == "sport" and laundry_activewear:
            laundry_matches.extend(laundry_activewear)

        if w_items and not clean_matches and laundry_matches:
            cascades.append({
                "id": f"cascade_laundry_{ev.get('id') or dt.isoformat()}",
                "kind": "laundry_needed",
                "priority": "high",
                "due_at": (dt - timedelta(hours=18)).isoformat(),
                "source_event": ev.get("title") or "",
                "title_en": f"Prep {dc} outfit for '{ev.get('title')}' (laundry needed)",
                "title_it": f"Prepara outfit {dc} per '{ev.get('title')}' (bucato richiesto)",
                "action_tab": "wardrobe",
                "items": laundry_matches[:3],
            })
        elif w_items and clean_matches:
            cascades.append({
                "id": f"cascade_outfit_ok_{ev.get('id') or dt.isoformat()}",
                "kind": "outfit_ready",
                "priority": "low",
                "due_at": dt.isoformat(),
                "source_event": ev.get("title") or "",
                "title_en": f"Outfit ready for '{ev.get('title')}' ({clean_matches[0]})",
                "title_it": f"Outfit pronto per '{ev.get('title')}' ({clean_matches[0]})",
                "action_tab": "wardrobe",
                "items": clean_matches[:2],
            })

        if rain_likely and w_items and not has_rain_gear:
            cascades.append({
                "id": f"cascade_rain_{ev.get('id') or dt.isoformat()}",
                "kind": "weather_gear_prep",
                "priority": "medium",
                "due_at": dt.isoformat(),
                "source_event": ev.get("title") or "",
                "title_en": f"Rain expected before '{ev.get('title')}': pack waterproof shell/umbrella",
                "title_it": f"Pioggia prevista per '{ev.get('title')}': prepara capo impermeabile o ombrello",
                "action_tab": "wardrobe",
                "items": [],
            })

    # 2. Occasions -> Gift Prep Lookahead
    for occ in occasions or []:
        delta = circular_month_day_delta(str(occ.get("month_day") or ""), today)
        lead = max(1, int(occ.get("lead_days") or 14))
        if delta is not None and delta <= lead:
            cascades.append({
                "id": f"cascade_gift_{occ.get('id') or occ.get('person_name')}",
                "kind": "gift_prep",
                "priority": "high" if delta <= 4 else "medium",
                "due_at": (today + timedelta(days=delta)).isoformat(),
                "source_event": f"{occ.get('person_name')} ({occ.get('occasion_type', 'occasion')})",
                "title_en": f"{occ.get('person_name')}'s {occ.get('occasion_type', 'occasion')} in {delta}d — prepare gift",
                "title_it": f"{occ.get('occasion_type', 'Ricorrenza')} di {occ.get('person_name')} tra {delta} gg — prepara regalo",
                "action_tab": "calendar",
                "items": list(occ.get("gift_ideas") or [])[:3],
            })

    # 3. Pantry -> Nutrition / Hosting Prep (if Pro pantry signals supplied)
    pantry = pantry_signals or {}
    expiring = list(pantry.get("expiring") or [])
    out_of_stock = list(pantry.get("out_of_stock") or [])
    low_stock = list(pantry.get("low_stock") or [])
    if expiring:
        names = [str(x.get("name") or x) for x in expiring[:3]]
        cascades.append({
            "id": "cascade_pantry_expiring",
            "kind": "nutrition_prep",
            "priority": "medium",
            "due_at": (now + timedelta(hours=24)).isoformat(),
            "source_event": "Pantry expiring soon",
            "title_en": f"Use expiring pantry items soon: {', '.join(names)}",
            "title_it": f"Consuma presto gli alimenti in scadenza: {', '.join(names)}",
            "action_tab": "pantry",
            "items": names,
        })
    if out_of_stock or low_stock:
        names = [str(x.get("name") or x) for x in (out_of_stock + low_stock)[:4]]
        cascades.append({
            "id": "cascade_pantry_restock",
            "kind": "nutrition_prep",
            "priority": "medium" if out_of_stock else "low",
            "due_at": (now + timedelta(hours=36)).isoformat(),
            "source_event": "Pantry restock",
            "title_en": f"Restock essentials ({len(out_of_stock) + len(low_stock)}): {', '.join(names)}",
            "title_it": f"Rifornisci scorte ({len(out_of_stock) + len(low_stock)}): {', '.join(names)}",
            "action_tab": "pantry",
            "items": names,
        })

    prio_rank = {"high": 0, "medium": 1, "low": 2}
    cascades.sort(key=lambda c: (prio_rank.get(c["priority"], 3), str(c.get("due_at") or ""), c["kind"], c["id"]))

    factors = [
        {
            "name": "events_in_horizon",
            "value": len(upcoming_events),
            "weight": 1.0,
            "contribution": float(len(upcoming_events)),
            "detail": f"{horizon_hours}h window",
        },
        {
            "name": "cascades_emitted",
            "value": len(cascades),
            "weight": 1.0,
            "contribution": float(len(cascades)),
            "detail": f"wardrobe={len(w_items)}, occasions={len(occasions or [])}",
        },
    ]
    latency_ms = (time.perf_counter() - t0) * 1000.0
    return {
        "cascades": cascades,
        "count": len(cascades),
        "horizon_hours": horizon_hours,
        "trace": build_decision_trace(
            engine_mode="deterministic",
            latency_ms=latency_ms,
            factors=factors,
            ai_augmented=False,
            confidence=0.95,
        ),
    }


# ---------------------------------------------------------------------------
# 5. Passive-Signal Craft & Passion Cadence Tracker (R2.2.3)
# ---------------------------------------------------------------------------

def compute_craft_cadence(
    roles: List[Dict[str, Any]],
    *,
    events: Optional[List[Dict[str, Any]]] = None,
    journal_entries: Optional[List[Dict[str, Any]]] = None,
    signal_snapshots: Optional[List[Dict[str, Any]]] = None,
    reference_date: Optional[date] = None,
) -> Dict[str, Any]:
    """Track cadence, streak, drift, and momentum across arbitrary user roles."""
    t0 = time.perf_counter()
    today = reference_date or datetime.now(timezone.utc).date()
    win7_start = today - timedelta(days=6)
    win30_start = today - timedelta(days=29)

    dt_cache: Dict[str, Optional[date]] = {}
    cat_dates: Dict[str, set[date]] = {}
    token_dates: Dict[str, set[date]] = {}

    # Pre-index events once outside the role loop
    for ev in events or []:
        dt = _parse_date_cached(ev.get("start_at"), dt_cache)
        if dt is None or not (win30_start <= dt <= today):
            continue
        ev_cat = str(ev.get("category") or "").lower()
        if ev_cat:
            cat_dates.setdefault(ev_cat, set()).add(dt)
        for tok in _tokenize(f"{ev.get('title', '')} {ev.get('description', '')} {ev_cat}"):
            token_dates.setdefault(tok, set()).add(dt)

    # Pre-index journal entries once outside the role loop
    for je in journal_entries or []:
        dt = _parse_date_cached(je.get("date"), dt_cache)
        if dt is None or not (win30_start <= dt <= today):
            continue
        for tag in je.get("tags") or []:
            t = str(tag).lower()
            if t:
                token_dates.setdefault(t, set()).add(dt)
        for tok in _tokenize(f"{je.get('title', '')} {je.get('user_notes', '')} {je.get('summary_md', '')}"):
            token_dates.setdefault(tok, set()).add(dt)

    # Pre-index signal snapshots once outside the role loop
    fitness_snap_dates: set[date] = set()
    work_snap_dates: set[date] = set()
    creative_snap_dates: set[date] = set()
    explicit_role_dates: Dict[str, set[date]] = {}
    explicit_role_7d: Dict[str, int] = {}
    explicit_role_30d: Dict[str, int] = {}
    for snap in signal_snapshots or []:
        dt = _parse_date_cached(snap.get("date"), dt_cache)
        if dt is None or not (win30_start <= dt <= today):
            continue
        workout_min = float(_safe_float(snap.get("workout_min")) or 0.0)
        craft_min = float(_safe_float(snap.get("craft_minutes")) or 0.0)
        app_turns = float(_safe_float(snap.get("app_turns_count")) or 0.0)
        if workout_min >= 15.0:
            fitness_snap_dates.add(dt)
        if craft_min >= 20.0 or app_turns >= 4:
            work_snap_dates.add(dt)
        if craft_min >= 20.0:
            creative_snap_dates.add(dt)
        snap_signals = snap.get("signals")
        if not isinstance(snap_signals, dict):
            raw_sig = snap.get("signals_json")
            if isinstance(raw_sig, str) and raw_sig.strip():
                try:
                    parsed_sig = json.loads(raw_sig)
                    snap_signals = parsed_sig if isinstance(parsed_sig, dict) else {}
                except Exception:
                    snap_signals = {}
            else:
                snap_signals = {}
        habit_sessions = snap_signals.get("habit_sessions")
        if isinstance(habit_sessions, dict):
            for raw_rid, raw_cnt in habit_sessions.items():
                rid = str(raw_rid or "").strip()
                if not rid:
                    continue
                try:
                    cnt = max(0, int(raw_cnt or 0))
                except (TypeError, ValueError):
                    cnt = 0
                if cnt <= 0:
                    continue
                explicit_role_dates.setdefault(rid, set()).add(dt)
                explicit_role_30d[rid] = explicit_role_30d.get(rid, 0) + cnt
                if win7_start <= dt <= today:
                    explicit_role_7d[rid] = explicit_role_7d.get(rid, 0) + cnt

    role_results: List[Dict[str, Any]] = []
    factors: List[Dict[str, Any]] = []

    for idx, role in enumerate(roles or []):
        if not isinstance(role, dict):
            continue
        role_id = str(role.get("id") or f"role_{idx}")
        label = str(role.get("label") or role_id)
        category = str(role.get("category") or "custom").lower()
        target = max(1, int(role.get("cadence_target_per_week") or 3))
        prio = clamp(float(role.get("priority_weight") or 1.0), 0.1, 3.0)
        kw_set = set(_tokenize(label)) | {str(k).strip().lower() for k in (role.get("keywords") or []) if str(k).strip()}
        if category and category != "custom":
            kw_set.add(category)

        passive_dates: set[date] = set()
        if category in cat_dates:
            passive_dates.update(cat_dates[category])
        for kw in kw_set:
            ds = token_dates.get(kw)
            if ds:
                passive_dates.update(ds)
        if category in ("fitness", "athlete", "sport", "health"):
            passive_dates.update(fitness_snap_dates)
        elif category in ("work", "dev", "entrepreneur", "study"):
            passive_dates.update(work_snap_dates)
        elif category in ("music", "creative"):
            passive_dates.update(creative_snap_dates)

        logged_dates = explicit_role_dates.get(role_id, set())
        active_dates = passive_dates | logged_dates

        sessions_7d = sum(1 for d in passive_dates if win7_start <= d <= today) + explicit_role_7d.get(role_id, 0)
        sessions_30d = len(passive_dates) + explicit_role_30d.get(role_id, 0)

        # Consecutive day streak ending today or yesterday
        streak_days = 0
        cursor = today if today in active_dates else (today - timedelta(days=1))
        while cursor in active_dates:
            streak_days += 1
            cursor = cursor - timedelta(days=1)

        if active_dates:
            latest_d = max(active_dates)
            drift_days = max(0, (today - latest_d).days)
        else:
            drift_days = 7

        ratio = clamp(sessions_7d / float(target), 0.0, 1.35)
        momentum = clamp((ratio * 72.0) + min(20.0, streak_days * 5.0) - max(0, drift_days - 2) * 4.0, 0.0, 100.0)

        if sessions_7d >= target:
            status = "on_track"
        elif drift_days >= 4 and sessions_7d == 0:
            status = "drifting"
        elif sessions_7d > 0:
            status = "warming_up"
        else:
            status = "resting"

        role_results.append({
            "role_id": role_id,
            "label": label,
            "category": category,
            "priority_weight": round(prio, 2),
            "target_per_week": target,
            "sessions_last_7d": sessions_7d,
            "sessions_last_30d": sessions_30d,
            "streak_days": streak_days,
            "drift_days": drift_days,
            "momentum_score": round(momentum, 1),
            "status": status,
        })
        factors.append({
            "name": f"role:{role_id}",
            "value": {"sessions_7d": sessions_7d, "target": target, "drift_days": drift_days},
            "weight": prio,
            "contribution": round(momentum, 1),
            "detail": f"{label}: {status} (momentum={momentum:.1f})",
        })

    if role_results:
        w_sum = sum(r["priority_weight"] for r in role_results) or 1.0
        overall = sum(r["momentum_score"] * r["priority_weight"] for r in role_results) / w_sum
    else:
        overall = 50.0

    latency_ms = (time.perf_counter() - t0) * 1000.0
    return {
        "roles": role_results,
        "overall_momentum": round(overall, 1),
        "trace": build_decision_trace(
            engine_mode="deterministic",
            latency_ms=latency_ms,
            factors=factors,
            ai_augmented=False,
            confidence=0.92 if role_results else 0.5,
        ),
    }


# ---------------------------------------------------------------------------
# 6. Serendipity & Gift-Memory Linker (R2.2.4)
# ---------------------------------------------------------------------------

def compute_gift_memory_links(
    occasions: List[Dict[str, Any]],
    *,
    memories: Optional[List[Dict[str, Any]]] = None,
    journal_entries: Optional[List[Dict[str, Any]]] = None,
    reference_date: Optional[date] = None,
    default_lead_days: int = 14,
) -> Dict[str, Any]:
    """Match upcoming occasions against bounded local memories and journal entries."""
    t0 = time.perf_counter()
    today = reference_date or datetime.now(timezone.utc).date()

    # Pre-filter occasions within lead window FIRST before tokenizing memories/journals
    upcoming_occasions: List[Tuple[int, Dict[str, Any]]] = []
    for occ in occasions or []:
        delta = circular_month_day_delta(str(occ.get("month_day") or ""), today)
        lead = max(1, int(occ.get("lead_days") or default_lead_days))
        if delta is not None and delta <= lead:
            upcoming_occasions.append((delta, occ))

    bounded_memories = list(memories or [])[:200]
    bounded_journals = list(journal_entries or [])[:90]

    if not upcoming_occasions:
        latency_ms = (time.perf_counter() - t0) * 1000.0
        return {
            "links": [],
            "upcoming_occasions_count": 0,
            "trace": build_decision_trace(
                engine_mode="deterministic",
                latency_ms=latency_ms,
                factors=[{
                    "name": "memory_scan_bound",
                    "value": {"memories_scanned": 0, "journals_scanned": 0},
                    "weight": 1.0,
                    "contribution": 0.0,
                    "detail": "0 occasions within lead window",
                }],
                ai_augmented=False,
                confidence=0.9,
            ),
        }

    # Pre-tokenize & invert-index memories and journals ONCE outside the occasion loop
    dt_cache: Dict[str, Optional[date]] = {}
    pre_memories: List[Tuple[str, str, float, set[str]]] = []
    mem_token_idx: Dict[str, List[int]] = {}
    for mem in bounded_memories:
        content = str(mem.get("content") or "").strip()
        if not content:
            continue
        mem_tokens = set(_tokenize(f"{content} {mem.get('keywords', '')}"))
        if not mem_tokens:
            continue
        mem_date = _parse_date_cached(mem.get("updated_at") or mem.get("created_at"), dt_cache)
        age_days = max(0, (today - mem_date).days) if mem_date else 30
        recency = 1.0 / (1.0 + age_days / 45.0)
        rec_idx = len(pre_memories)
        pre_memories.append((content[:200], mem_date.isoformat() if mem_date else "", recency, mem_tokens))
        for tok in mem_tokens:
            mem_token_idx.setdefault(tok, []).append(rec_idx)

    pre_journals: List[Tuple[str, str, float, set[str]]] = []
    je_token_idx: Dict[str, List[int]] = {}
    for je in bounded_journals:
        txt = f"{je.get('title', '')} {je.get('user_notes', '')} {je.get('summary_md', '')}".strip()
        if not txt:
            continue
        je_tokens = set(_tokenize(txt))
        if not je_tokens:
            continue
        je_date = _parse_date_cached(je.get("date"), dt_cache)
        age_days = max(0, (today - je_date).days) if je_date else 14
        recency = 1.0 / (1.0 + age_days / 30.0)
        snippet = str(je.get("user_notes") or je.get('summary_md') or je.get('title') or "")[:200]
        rec_idx = len(pre_journals)
        pre_journals.append((snippet, je_date.isoformat() if je_date else "", recency, je_tokens))
        for tok in je_tokens:
            je_token_idx.setdefault(tok, []).append(rec_idx)

    links: List[Dict[str, Any]] = []
    upcoming_count = len(upcoming_occasions)

    for delta, occ in upcoming_occasions:
        person_name = str(occ.get("person_name") or "").strip()
        person_tokens = set(_tokenize(person_name))
        interests = [str(i).strip() for i in (occ.get("interests") or []) if str(i).strip()]
        interest_tokens: set[str] = set()
        for intr in interests:
            interest_tokens.update(_tokenize(intr))
        rel_tokens = set(_tokenize(str(occ.get("relationship") or "")))
        primary_tokens = person_tokens | interest_tokens
        query_tokens = primary_tokens | rel_tokens

        evidence: List[Dict[str, Any]] = []

        # Candidate memory indices via inverted index (only records with >= 1 primary token hit)
        cand_mem_idxs: set[int] = set()
        for tok in primary_tokens:
            hits = mem_token_idx.get(tok)
            if hits:
                cand_mem_idxs.update(hits)

        for m_idx in cand_mem_idxs:
            snippet, date_str, recency, mem_tokens = pre_memories[m_idx]
            p_hits = len(person_tokens.intersection(mem_tokens))
            i_hits = len(interest_tokens.intersection(mem_tokens))
            if p_hits == 0 and i_hits == 0:
                continue
            r_hits = len(rel_tokens.intersection(mem_tokens)) if rel_tokens else 0
            score = (p_hits * 3.0 + i_hits * 1.8 + r_hits * 0.5) * (0.65 + 0.35 * recency)
            evidence.append({
                "source": "memory",
                "date": date_str,
                "snippet": snippet,
                "score": round(score, 3),
                "matched_tokens": sorted(query_tokens.intersection(mem_tokens))[:6],
            })

        cand_je_idxs: set[int] = set()
        for tok in primary_tokens:
            hits = je_token_idx.get(tok)
            if hits:
                cand_je_idxs.update(hits)

        for j_idx in cand_je_idxs:
            snippet, date_str, recency, je_tokens = pre_journals[j_idx]
            p_hits = len(person_tokens.intersection(je_tokens))
            i_hits = len(interest_tokens.intersection(je_tokens))
            if p_hits == 0 and i_hits == 0:
                continue
            score = (p_hits * 2.5 + i_hits * 1.4) * (0.65 + 0.35 * recency)
            evidence.append({
                "source": "journal",
                "date": date_str,
                "snippet": snippet,
                "score": round(score, 3),
                "matched_tokens": sorted(query_tokens.intersection(je_tokens))[:6],
            })

        evidence.sort(key=lambda e: (-e["score"], e["date"]))
        top_evidence = evidence[:5]

        # Deterministic baseline gift suggestions grounded in interests & evidence
        suggestions: List[str] = list(occ.get("gift_ideas") or [])[:3]
        if not suggestions:
            for ev_item in top_evidence[:2]:
                suggestions.append(f"Follow-up from note ({ev_item['date'] or 'memory'}): {ev_item['snippet'][:90]}")
            for intr in interests[:3]:
                if len(suggestions) >= 3:
                    break
                suggestions.append(f"Curated {intr} gift for {person_name}")
            if not suggestions:
                suggestions.append(f"Personal handwritten note + experience for {person_name}")

        links.append({
            "occasion_id": occ.get("id") or "",
            "person_name": person_name,
            "relationship": occ.get("relationship") or "",
            "occasion_type": occ.get("occasion_type") or "birthday",
            "month_day": occ.get("month_day") or "",
            "days_until": delta,
            "budget_hint": occ.get("budget_hint") or "",
            "evidence": top_evidence,
            "candidate_gifts": suggestions[:3],
        })

    links.sort(key=lambda l: (l["days_until"], l["person_name"]))
    factors = [
        {
            "name": "memory_scan_bound",
            "value": {"memories_scanned": len(bounded_memories), "journals_scanned": len(bounded_journals)},
            "weight": 1.0,
            "contribution": float(len(links)),
            "detail": f"{upcoming_count} occasions within lead window",
        }
    ]
    latency_ms = (time.perf_counter() - t0) * 1000.0
    return {
        "links": links,
        "upcoming_occasions_count": upcoming_count,
        "trace": build_decision_trace(
            engine_mode="deterministic",
            latency_ms=latency_ms,
            factors=factors,
            ai_augmented=False,
            confidence=0.9,
        ),
    }


# ---------------------------------------------------------------------------
# 7. Bounded EMA Profile Weight Evolution
# ---------------------------------------------------------------------------

def evolve_profile_weights(
    current_weights: Optional[Dict[str, Any]],
    snapshots: List[Dict[str, Any]],
    *,
    alpha: float = 0.15,
) -> Dict[str, Any]:
    """Deterministically evolve profile signal weights via bounded EMA in [0.1, 2.0]."""
    t0 = time.perf_counter()
    alpha = clamp(float(alpha or 0.15), 0.02, 0.5)
    cur = normalize_weights(current_weights)
    snaps = list(snapshots or [])[-14:]

    if not snaps:
        latency_ms = (time.perf_counter() - t0) * 1000.0
        return {
            "new_weights": cur,
            "deltas": [],
            "snapshots_used": 0,
            "trace": build_decision_trace(
                engine_mode="deterministic",
                latency_ms=latency_ms,
                factors=[{"name": "no_snapshots", "value": 0, "weight": 1.0, "contribution": 0.0, "detail": "weights unchanged"}],
                ai_augmented=False,
                confidence=0.5,
            ),
        }

    def _avg_field(field: str) -> Optional[float]:
        vals = [_safe_float(s.get(field)) for s in snaps]
        clean = [v for v in vals if v is not None]
        return (sum(clean) / len(clean)) if clean else None

    avg_sleep = _avg_field("sleep_min")
    avg_hrv = _avg_field("hrv_ms")
    avg_rhr = _avg_field("resting_hr")
    avg_workout = _avg_field("workout_min")
    avg_steps = _avg_field("steps")
    avg_cal_busy = _avg_field("calendar_busy_min")
    avg_craft = _avg_field("craft_minutes")
    avg_load = _avg_field("load_index")

    targets: Dict[str, Tuple[float, str]] = {}

    # Sleep target: short/irregular sleep increases sleep weight
    if avg_sleep is not None:
        t_sleep = 1.45 if avg_sleep < 400.0 else (1.15 if avg_sleep < 440.0 else 0.95)
        targets["sleep"] = (t_sleep, f"avg_sleep_min={avg_sleep:.0f}")
    else:
        targets["sleep"] = (cur["sleep"], "no_sleep_signal")

    # Recovery target
    if avg_hrv is not None or avg_rhr is not None:
        low_rec = (avg_hrv is not None and avg_hrv < 38.0) or (avg_rhr is not None and avg_rhr > 72.0)
        targets["recovery"] = (1.5 if low_rec else 1.1, "observed_hr_hrv")
    else:
        targets["recovery"] = (cur["recovery"], "no_hr_signal")

    # Activity target
    if avg_workout is not None or avg_steps is not None:
        high_act = (avg_workout or 0.0) >= 35.0 or (avg_steps or 0.0) >= 8500.0
        targets["activity"] = (1.4 if high_act else 0.95, f"avg_workout={avg_workout or 0:.0f}, avg_steps={avg_steps or 0:.0f}")
    else:
        targets["activity"] = (cur["activity"], "no_activity_signal")

    # Calendar load target
    if avg_cal_busy is not None:
        t_cal = 1.45 if avg_cal_busy >= 180.0 else (1.15 if avg_cal_busy >= 90.0 else 0.9)
        targets["calendar_load"] = (t_cal, f"avg_busy_min={avg_cal_busy:.0f}")
    else:
        targets["calendar_load"] = (cur["calendar_load"], "no_calendar_signal")

    # Craft cadence target
    if avg_craft is not None and avg_craft > 0:
        t_craft = 1.45 if avg_craft >= 45.0 else 1.15
        targets["craft_cadence"] = (t_craft, f"avg_craft_min={avg_craft:.0f}")
    else:
        targets["craft_cadence"] = (cur["craft_cadence"], "no_craft_signal")

    # Wardrobe & gift stay gently anchored unless load shifts
    if avg_load is not None and avg_load >= 65.0:
        targets["wardrobe_weather"] = (max(cur["wardrobe_weather"], 1.1), "high_schedule_load_prep")
        targets["gift_lookahead"] = (max(cur["gift_lookahead"], 1.05), "high_schedule_load_prep")
    else:
        targets["wardrobe_weather"] = (cur["wardrobe_weather"], "steady")
        targets["gift_lookahead"] = (cur["gift_lookahead"], "steady")

    new_weights: Dict[str, float] = {}
    deltas: List[Dict[str, Any]] = []
    factors: List[Dict[str, Any]] = []

    for key in WEIGHT_KEYS:
        prev = cur[key]
        target_val, reason = targets[key]
        blended = clamp(prev * (1.0 - alpha) + clamp(target_val, 0.1, 2.0) * alpha, 0.1, 2.0)
        rounded = round(blended, 4)
        delta = round(rounded - prev, 4)
        new_weights[key] = rounded
        deltas.append({
            "signal_type": key,
            "previous_weight": prev,
            "delta": delta,
            "new_weight": rounded,
            "reason": reason,
        })
        factors.append({
            "name": f"ema:{key}",
            "value": {"prev": prev, "target": round(target_val, 4), "new": rounded},
            "weight": alpha,
            "contribution": delta,
            "detail": reason,
        })

    latency_ms = (time.perf_counter() - t0) * 1000.0
    return {
        "new_weights": new_weights,
        "deltas": deltas,
        "snapshots_used": len(snaps),
        "trace": build_decision_trace(
            engine_mode="deterministic",
            latency_ms=latency_ms,
            factors=factors,
            ai_augmented=False,
            confidence=clamp(0.55 + len(snaps) * 0.03, 0.55, 0.98),
        ),
    }
