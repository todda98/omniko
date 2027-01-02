"""REST API router for the Hybrid Decision Engine (`/api/hybrid`)."""
from __future__ import annotations

import json
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query, Request

import database
import pro_bridge
from features.profile import service as profile_service
from services.request_auth import resolve_active_owner_id
from . import deterministic as det
from .schemas import HybridExplainRequest

router = APIRouter(prefix="/api/hybrid", tags=["hybrid"])


def _table_exists(conn: Any, name: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",
        (name,),
    ).fetchone()
    return row is not None


def _json_list(raw: Any) -> List[Any]:
    if isinstance(raw, list):
        return raw
    if not raw:
        return []
    try:
        val = json.loads(raw)
        return val if isinstance(val, list) else []
    except Exception:
        return []


def _json_dict(raw: Any) -> Dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if not raw:
        return {}
    try:
        val = json.loads(raw)
        return val if isinstance(val, dict) else {}
    except Exception:
        return {}


def _load_scoped_memories(conn: Any, owner_id: str, limit: int = 200) -> List[Dict[str, Any]]:
    """Load up to `limit` memories strictly scoped to `owner_id` (v2 `memory_items` + legacy `memories`)."""
    clean_owner = (owner_id or "default").strip() or "default"
    results: List[Dict[str, Any]] = []
    seen_keys: set[str] = set()

    if _table_exists(conn, "memory_items"):
        rows_v2 = conn.execute(
            "SELECT public_id AS id, category, content, keywords, importance, created_at, updated_at "
            "FROM memory_items WHERE COALESCE(owner_id, 'default') = ? AND status = 'active' "
            "ORDER BY updated_at DESC LIMIT ?",
            (clean_owner, limit),
        ).fetchall()
        for r in rows_v2:
            d = dict(r)
            results.append(d)
            seen_keys.add(str(d.get("content") or "").strip())

    remaining = limit - len(results)
    if remaining > 0 and _table_exists(conn, "memories"):
        mem_cols = {r[1] for r in conn.execute("PRAGMA table_info(memories)").fetchall()}
        conv_exists = _table_exists(conn, "conversations")
        conv_cols = (
            {r[1] for r in conn.execute("PRAGMA table_info(conversations)").fetchall()}
            if conv_exists
            else set()
        )
        conv_user_col = (
            "owner_id" if "owner_id" in conv_cols else ("user_id" if "user_id" in conv_cols else "")
        )
        mem_conv_col = (
            "source_conv_id"
            if "source_conv_id" in mem_cols
            else ("conversation_id" if "conversation_id" in mem_cols else "")
        )

        rows_m: List[Any] = []
        if "owner_id" in mem_cols:
            rows_m = conn.execute(
                "SELECT id, category, content, keywords, importance, created_at, updated_at "
                "FROM memories WHERE COALESCE(owner_id, 'default') = ? "
                "ORDER BY updated_at DESC LIMIT ?",
                (clean_owner, remaining),
            ).fetchall()
        elif conv_user_col and mem_conv_col:
            if clean_owner == "default":
                rows_m = conn.execute(
                    f"SELECT m.id, m.category, m.content, m.keywords, m.importance, m.created_at, m.updated_at "
                    f"FROM memories m LEFT JOIN conversations c ON c.id = m.{mem_conv_col} "
                    f"WHERE (m.{mem_conv_col} IS NULL OR m.{mem_conv_col} = '' OR COALESCE(c.{conv_user_col}, 'default') = ?) "
                    f"ORDER BY m.updated_at DESC LIMIT ?",
                    ("default", remaining),
                ).fetchall()
            else:
                rows_m = conn.execute(
                    f"SELECT m.id, m.category, m.content, m.keywords, m.importance, m.created_at, m.updated_at "
                    f"FROM memories m LEFT JOIN conversations c ON c.id = m.{mem_conv_col} "
                    f"WHERE c.{conv_user_col} = ? "
                    f"ORDER BY m.updated_at DESC LIMIT ?",
                    (clean_owner, remaining),
                ).fetchall()
        elif clean_owner == "default":
            rows_m = conn.execute(
                "SELECT id, category, content, keywords, importance, created_at, updated_at "
                "FROM memories ORDER BY updated_at DESC LIMIT ?",
                (remaining,),
            ).fetchall()

        for r in rows_m:
            d = dict(r)
            content_key = str(d.get("content") or "").strip()
            if content_key and content_key in seen_keys:
                continue
            if content_key:
                seen_keys.add(content_key)
            results.append(d)

    return results[:limit]


def _resolve_city_with_settings_fallback(profile: Dict[str, Any]) -> str:
    city = str((profile.get("preferences") or {}).get("city") or "").strip()
    if city:
        return city
    try:
        return str((database.get_settings() or {}).get("user_city") or "").strip()
    except Exception:
        return ""


def _load_context_from_db(owner_id: str, city: str = "", lang: str = "en") -> Dict[str, Any]:
    now = datetime.now(timezone.utc)
    today = now.date()
    today_iso = today.isoformat()
    since_30d = (today - timedelta(days=29)).isoformat()
    horizon_end = (now + timedelta(hours=72)).isoformat()
    horizon_start = (now - timedelta(hours=2)).isoformat()

    events_today: List[Dict[str, Any]] = []
    events_horizon: List[Dict[str, Any]] = []
    events_30d: List[Dict[str, Any]] = []
    occasions: List[Dict[str, Any]] = []
    wardrobe_items: List[Dict[str, Any]] = []
    snapshots: List[Dict[str, Any]] = []
    journals: List[Dict[str, Any]] = []
    memories: List[Dict[str, Any]] = []
    weather_payload: Dict[str, Any] = {"available": False, "reason": "no_city"}

    conn = database.get_connection()
    try:
        if _table_exists(conn, "indirect_signal_snapshots"):
            rows = conn.execute(
                "SELECT * FROM indirect_signal_snapshots WHERE owner_id = ? AND date >= ? ORDER BY date ASC",
                (owner_id, since_30d),
            ).fetchall()
            for r in rows:
                d = dict(r)
                d["signals"] = _json_dict(d.get("signals_json"))
                snapshots.append(d)

        if _table_exists(conn, "calendar_events"):
            rows_30 = conn.execute(
                "SELECT * FROM calendar_events WHERE owner_id = ? AND substr(start_at, 1, 10) >= ? ORDER BY start_at ASC",
                (owner_id, since_30d),
            ).fetchall()
            for r in rows_30:
                d = dict(r)
                events_30d.append(d)
                start_s = str(d.get("start_at") or "")
                if start_s[:10] == today_iso:
                    events_today.append(d)
                if horizon_start <= start_s <= horizon_end:
                    events_horizon.append(d)

        if _table_exists(conn, "occasions_people"):
            rows_occ = conn.execute(
                "SELECT * FROM occasions_people WHERE owner_id = ?",
                (owner_id,),
            ).fetchall()
            for r in rows_occ:
                d = dict(r)
                d["interests"] = _json_list(d.get("interests_json"))
                d["gift_ideas"] = _json_list(d.get("gift_ideas_json"))
                occasions.append(d)

        if _table_exists(conn, "wardrobe_items"):
            rows_w = conn.execute(
                "SELECT * FROM wardrobe_items WHERE owner_id = ?",
                (owner_id,),
            ).fetchall()
            for r in rows_w:
                d = dict(r)
                d["colors"] = _json_list(d.get("colors_json"))
                d["seasons"] = _json_list(d.get("seasons_json"))
                d["styles"] = _json_list(d.get("styles_json"))
                d["tags"] = _json_list(d.get("tags_json"))
                wardrobe_items.append(d)

        if _table_exists(conn, "daily_journal_entries"):
            rows_j = conn.execute(
                "SELECT * FROM daily_journal_entries WHERE owner_id = ? AND date >= ? ORDER BY date DESC",
                (owner_id, since_30d),
            ).fetchall()
            for r in rows_j:
                d = dict(r)
                d["tags"] = _json_list(d.get("tags_json"))
                journals.append(d)

        memories = _load_scoped_memories(conn, owner_id, limit=200)

        clean_city = (city or "").strip().lower()
        if clean_city and _table_exists(conn, "weather_cache"):
            cache_key = f"{clean_city}:{lang}"
            w_row = conn.execute(
                "SELECT payload_json FROM weather_cache WHERE cache_key = ?",
                (cache_key,),
            ).fetchone()
            if w_row and w_row["payload_json"]:
                cached = _json_dict(w_row["payload_json"])
                if cached:
                    cached["cached"] = True
                    weather_payload = cached
    finally:
        conn.close()

    pantry_signals: Dict[str, Any] = {}
    pantry_svc = pro_bridge.optional_import("features.pantry.service")
    if pantry_svc is not None and hasattr(pantry_svc, "get_cascade_pantry_signals"):
        try:
            pantry_signals = pantry_svc.get_cascade_pantry_signals(owner_id=owner_id, days=3)
        except Exception:
            pantry_signals = {}

    today_snap = next((s for s in reversed(snapshots) if s.get("date") == today_iso), None)
    if today_snap is None and snapshots:
        today_snap = snapshots[-1]

    return {
        "today_signals": today_snap or {},
        "snapshots": snapshots,
        "events_today": events_today,
        "events_horizon": events_horizon,
        "events_30d": events_30d,
        "occasions": occasions,
        "wardrobe_items": wardrobe_items,
        "journals": journals,
        "memories": memories,
        "pantry_signals": pantry_signals,
        "weather": weather_payload,
    }


@router.get("/insights")
def api_hybrid_insights(
    request: Request,
    owner_id: Optional[str] = Query(default=None),
    lang: str = Query(default="en"),
) -> Dict[str, Any]:
    """Run all deterministic Hybrid Engine pipelines in < 50 ms with full explainability."""
    t0 = time.perf_counter()
    resolved_owner = resolve_active_owner_id(request, owner_id)
    prof_bundle = profile_service.get_adaptive_profile(resolved_owner)
    profile = prof_bundle["profile"]
    manifest = prof_bundle["ui_manifest"]
    city = _resolve_city_with_settings_fallback(profile)

    ctx = _load_context_from_db(resolved_owner, city=city, lang=lang)
    indices = det.compute_indirect_indices(ctx["today_signals"], profile.get("signal_weights"))
    energy = det.compute_energy_budget(ctx["today_signals"], ctx["events_today"], profile)
    cascades = det.compute_prep_cascades(
        ctx["events_horizon"],
        occasions=ctx["occasions"],
        wardrobe_items=ctx["wardrobe_items"],
        pantry_signals=ctx["pantry_signals"],
        weather=ctx["weather"],
    )
    cadence = det.compute_craft_cadence(
        profile.get("roles") or [],
        events=ctx["events_30d"],
        journal_entries=ctx["journals"],
        signal_snapshots=ctx["snapshots"],
    )
    gift_links = det.compute_gift_memory_links(
        ctx["occasions"],
        memories=ctx["memories"],
        journal_entries=ctx["journals"],
    )

    total_ms = (time.perf_counter() - t0) * 1000.0
    combined_factors = [
        {"name": "indirect_indices", "value": indices["readiness_index"], "weight": 1.0, "contribution": indices["readiness_index"], "detail": f"rhythm={indices['rhythm_index']}, load={indices['load_index']}"},
        {"name": "energy_envelope", "value": energy["energy_envelope"], "weight": 1.0, "contribution": energy["energy_envelope"], "detail": f"focus={energy['recommended_focus_window']}"},
        {"name": "prep_cascades", "value": cascades["count"], "weight": 1.0, "contribution": float(cascades["count"]), "detail": "72h lookahead"},
        {"name": "craft_cadence", "value": cadence["overall_momentum"], "weight": 1.0, "contribution": cadence["overall_momentum"], "detail": f"{len(cadence['roles'])} roles tracked"},
        {"name": "gift_links", "value": len(gift_links["links"]), "weight": 1.0, "contribution": float(len(gift_links["links"])), "detail": f"{gift_links['upcoming_occasions_count']} upcoming occasions"},
    ]

    return {
        "owner_id": resolved_owner,
        "archetype": profile["archetype"],
        "local_only": bool(profile.get("local_only")),
        "indirect_indices": indices,
        "energy_budget": energy,
        "prep_cascades": cascades,
        "craft_cadence": cadence,
        "gift_links": gift_links,
        "ui_manifest": manifest,
        "trace": det.build_decision_trace(
            engine_mode="deterministic",
            latency_ms=total_ms,
            factors=combined_factors,
            ai_augmented=False,
            confidence=0.95,
        ),
    }


@router.post("/explain")
def api_hybrid_explain(
    req: HybridExplainRequest,
    request: Request,
) -> Dict[str, Any]:
    """Explain step-by-step deterministic factor attribution for any decision type."""
    resolved_owner = resolve_active_owner_id(request, req.owner_id)
    dtype = (req.decision_type or "energy").strip().lower()
    valid_types = {"outfit", "energy", "briefing", "cascade", "gift", "profile_evolution"}
    if dtype not in valid_types:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported decision_type '{req.decision_type}'. Expected one of: {', '.join(sorted(valid_types))}.",
        )

    prof_bundle = profile_service.get_adaptive_profile(resolved_owner)
    profile = prof_bundle["profile"]
    manifest = prof_bundle["ui_manifest"]
    city = _resolve_city_with_settings_fallback(profile)
    ctx = _load_context_from_db(resolved_owner, city=city, lang=req.lang)
    override = req.context or {}

    if dtype == "outfit":
        result = det.match_outfits(
            override.get("items") or ctx["wardrobe_items"],
            weather=override.get("weather") or ctx["weather"],
            events=override.get("events") or ctx["events_today"],
            profile=profile,
            occasion=str(override.get("occasion") or ""),
        )
    elif dtype == "energy":
        result = det.compute_energy_budget(
            override.get("signals") or ctx["today_signals"],
            override.get("events") or ctx["events_today"],
            profile,
        )
    elif dtype == "cascade":
        result = det.compute_prep_cascades(
            override.get("events") or ctx["events_horizon"],
            occasions=override.get("occasions") or ctx["occasions"],
            wardrobe_items=override.get("wardrobe_items") or ctx["wardrobe_items"],
            pantry_signals=override.get("pantry_signals") or ctx["pantry_signals"],
            weather=override.get("weather") or ctx["weather"],
        )
    elif dtype == "gift":
        result = det.compute_gift_memory_links(
            override.get("occasions") or ctx["occasions"],
            memories=override.get("memories") or ctx["memories"],
            journal_entries=override.get("journal_entries") or ctx["journals"],
        )
    elif dtype == "profile_evolution":
        result = det.evolve_profile_weights(
            profile.get("signal_weights"),
            override.get("snapshots") or ctx["snapshots"],
        )
    else:  # briefing
        energy = det.compute_energy_budget(ctx["today_signals"], ctx["events_today"], profile)
        cascades = det.compute_prep_cascades(ctx["events_horizon"], occasions=ctx["occasions"], wardrobe_items=ctx["wardrobe_items"])
        result = {
            "archetype": profile["archetype"],
            "briefing_tone": manifest["briefing_tone"],
            "module_priority": manifest["module_priority"],
            "energy_envelope": energy["energy_envelope"],
            "cascades_count": cascades["count"],
            "trace": det.build_decision_trace(
                engine_mode="deterministic",
                latency_ms=energy["trace"]["latency_ms"] + cascades["trace"]["latency_ms"],
                factors=[
                    {"name": "briefing_tone", "value": manifest["briefing_tone"], "weight": 1.0, "contribution": 1.0, "detail": manifest["display_role_summary"]},
                    *energy["trace"]["deterministic_factors"],
                ],
                ai_augmented=False,
                confidence=0.95,
            ),
        }

    return {
        "owner_id": resolved_owner,
        "decision_type": dtype,
        "result": result,
        "trace": result.get("trace"),
    }
