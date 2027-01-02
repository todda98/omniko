"""Indirect Signal Aggregation & Ingestion (NO GPS/geofencing, neutral offline baseline)."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import database
import pro_bridge
from features.calendar import service as calendar_service
from features.profile import service as profile_service
from hybrid_engine import deterministic as det
from . import repository as repo

_FORBIDDEN_GPS_KEYS = frozenset({
    "lat", "lon", "lng", "latitude", "longitude", "gps", "coords",
    "coordinates", "geofence", "zone_id", "location_history",
})


def _parse_dt(raw: str) -> Optional[datetime]:
    s = (raw or "").strip()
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


def _collect_health_signals(owner_id: str, date_str: str) -> Dict[str, Any]:
    """Read optional Pro `health_connector` metrics for `date_str`; never fabricates data."""
    hc = pro_bridge.optional_import("health_connector")
    if hc is None or not hasattr(hc, "get_health_dashboard"):
        return {}
    try:
        dash = hc.get_health_dashboard(owner_id=owner_id, days=7)
    except Exception:
        return {}
    if not isinstance(dash, dict):
        return {}

    out: Dict[str, Any] = {}
    for act in dash.get("daily_activity") or []:
        if str(act.get("date") or "")[:10] == date_str:
            if act.get("steps") is not None and float(act["steps"]) > 0:
                out["steps"] = int(act["steps"])
            if act.get("active_kcal") is not None and float(act["active_kcal"]) > 0:
                out["active_kcal"] = float(act["active_kcal"])
            break

    sleep_mins: List[float] = []
    sleep_effs: List[float] = []
    for sl in dash.get("sleep_sessions") or []:
        end_d = str(sl.get("end_at") or sl.get("recorded_at") or "")[:10]
        if end_d == date_str:
            dur = float(sl.get("total_min") or 0)
            if dur > 0:
                sleep_mins.append(dur)
            if sl.get("efficiency_pct") is not None:
                sleep_effs.append(float(sl["efficiency_pct"]))
    if sleep_mins:
        out["sleep_min"] = round(sum(sleep_mins), 1)
    if sleep_effs:
        out["sleep_efficiency"] = round(sum(sleep_effs) / len(sleep_effs), 1)

    workout_total = 0.0
    for wo in dash.get("workouts") or []:
        if str(wo.get("recorded_at") or "")[:10] == date_str:
            workout_total += float(wo.get("duration_min") or 0)
    if workout_total > 0:
        out["workout_min"] = round(workout_total, 1)

    for hr in dash.get("heart_series") or []:
        if str(hr.get("date") or "")[:10] == date_str:
            if hr.get("resting_bpm") is not None:
                out["resting_hr"] = float(hr["resting_bpm"])
            if hr.get("hrv_ms") is not None:
                out["hrv_ms"] = float(hr["hrv_ms"])
            break

    return out


def _collect_calendar_signals(owner_id: str, date_str: str) -> Dict[str, Any]:
    try:
        events = calendar_service.list_events(owner_id, start=date_str, end=date_str)
    except Exception:
        events = []

    busy_min = 0
    craft_min = 0.0
    for ev in events:
        dt_s = _parse_dt(str(ev.get("start_at") or ""))
        dt_e = _parse_dt(str(ev.get("end_at") or ""))
        dur = int((dt_e - dt_s).total_seconds() // 60) if (dt_s and dt_e and dt_e > dt_s) else (
            240 if ev.get("all_day") else 45
        )
        busy_min += max(0, min(dur, 720))
        cat = str(ev.get("category") or "").lower()
        if cat in ("music", "fitness", "work", "creative"):
            craft_min += min(dur, 240)

    return {
        "calendar_events_count": len(events),
        "calendar_busy_min": busy_min,
        "calendar_craft_min": craft_min,
    }


def _collect_llm_usage_signals(owner_id: str, date_str: str) -> Dict[str, Any]:
    turns = 0
    duration_ms = 0
    try:
        with database.get_connection() as conn:
            has_usage = conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='llm_usage'"
            ).fetchone()
            if has_usage:
                row = conn.execute(
                    """SELECT COUNT(*) AS cnt, COALESCE(SUM(duration_ms), 0) AS dur
                    FROM llm_usage
                    WHERE owner_id = ? AND substr(created_at, 1, 10) = ?""",
                    (owner_id, date_str),
                ).fetchone()
                if row:
                    turns += int(row["cnt"] or 0)
                    duration_ms += int(row["dur"] or 0)

            # Also count user messages on date_str if conversations exist
            has_msgs = conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='messages'"
            ).fetchone()
            if has_msgs and turns == 0:
                row_m = conn.execute(
                    """SELECT COUNT(*) AS cnt
                    FROM messages m
                    JOIN conversations c ON c.id = m.conversation_id
                    WHERE COALESCE(c.owner_id, 'default') = ?
                      AND m.role = 'user'
                      AND substr(m.created_at, 1, 10) = ?""",
                    (owner_id, date_str),
                ).fetchone()
                if row_m:
                    turns += int(row_m["cnt"] or 0)
    except Exception:
        pass
    return {
        "app_turns_count": turns,
        "app_craft_min": round(min(180.0, turns * 3.0 + (duration_ms / 60000.0)), 1) if turns > 0 else 0.0,
    }


def _collect_wardrobe_signals(owner_id: str, date_str: str) -> Dict[str, Any]:
    accepted_count = 0
    try:
        with database.get_connection() as conn:
            exists = conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='wardrobe_outfits'"
            ).fetchone()
            if exists:
                row = conn.execute(
                    """SELECT COUNT(*) AS cnt FROM wardrobe_outfits
                    WHERE owner_id = ? AND date = ? AND accepted = 1""",
                    (owner_id, date_str),
                ).fetchone()
                if row:
                    accepted_count = int(row["cnt"] or 0)
    except Exception:
        pass
    return {"wardrobe_outfits_accepted": accepted_count}


def aggregate_indirect_signals(owner_id: str, date_str: Optional[str] = None) -> Dict[str, Any]:
    """Aggregate all local indirect signals for `(owner_id, date_str)` with zero GPS/geofencing."""
    d_str = (date_str or datetime.now(timezone.utc).date().isoformat())[:10]
    stored = repo.get_snapshot(owner_id, d_str) or {}
    health_sig = _collect_health_signals(owner_id, d_str)
    cal_sig = _collect_calendar_signals(owner_id, d_str)
    usage_sig = _collect_llm_usage_signals(owner_id, d_str)
    wardrobe_sig = _collect_wardrobe_signals(owner_id, d_str)

    def _pick(key: str) -> Optional[float]:
        if health_sig.get(key) is not None:
            return health_sig[key]
        return stored.get(key)

    stored_craft = float(stored.get("craft_minutes") or 0.0)
    derived_craft = max(
        stored_craft,
        float(cal_sig.get("calendar_craft_min") or 0.0) + float(usage_sig.get("app_craft_min") or 0.0),
    )

    cal_count = max(int(stored.get("calendar_events_count") or 0), int(cal_sig["calendar_events_count"]))
    cal_busy = max(int(stored.get("calendar_busy_min") or 0), int(cal_sig["calendar_busy_min"]))
    app_turns = max(int(stored.get("app_turns_count") or 0), int(usage_sig["app_turns_count"]))

    sources: List[str] = []
    if health_sig:
        sources.append("health_connector")
    if cal_sig["calendar_events_count"] > 0:
        sources.append("calendar_events")
    if usage_sig["app_turns_count"] > 0:
        sources.append("llm_usage")
    if wardrobe_sig["wardrobe_outfits_accepted"] > 0:
        sources.append("wardrobe_outfits")
    if stored.get("signals"):
        sources.append("ingested_snapshot")

    merged_meta = dict(stored.get("signals") or {})
    merged_meta.update({
        "sources": sources,
        "wardrobe_outfits_accepted": wardrobe_sig["wardrobe_outfits_accepted"],
        "privacy_mode": "indirect_signals_no_gps",
    })

    return {
        "owner_id": owner_id,
        "date": d_str,
        "sleep_min": _pick("sleep_min"),
        "sleep_efficiency": _pick("sleep_efficiency"),
        "steps": _pick("steps"),
        "active_kcal": _pick("active_kcal"),
        "workout_min": _pick("workout_min"),
        "resting_hr": _pick("resting_hr"),
        "hrv_ms": _pick("hrv_ms"),
        "calendar_events_count": cal_count,
        "calendar_busy_min": cal_busy,
        "app_turns_count": app_turns,
        "craft_minutes": round(derived_craft, 1),
        "signals": merged_meta,
    }


def _strip_gps_fields(raw: Dict[str, Any]) -> Dict[str, Any]:
    return {k: v for k, v in (raw or {}).items() if str(k).lower() not in _FORBIDDEN_GPS_KEYS}


def ingest_indirect_signals(
    owner_id: str,
    payload: Dict[str, Any],
    *,
    date_str: Optional[str] = None,
) -> Dict[str, Any]:
    """Normalize & persist indirect non-GPS daily signals atomically."""
    clean_payload = _strip_gps_fields(payload)
    d_str = (date_str or clean_payload.get("date") or datetime.now(timezone.utc).date().isoformat())[:10]
    base = aggregate_indirect_signals(owner_id, d_str)

    for key in (
        "sleep_min", "sleep_efficiency", "steps", "active_kcal",
        "workout_min", "resting_hr", "hrv_ms",
    ):
        if clean_payload.get(key) is not None:
            base[key] = clean_payload[key]

    if clean_payload.get("calendar_events_count") is not None:
        base["calendar_events_count"] = max(0, int(clean_payload["calendar_events_count"]))
    if clean_payload.get("calendar_busy_min") is not None:
        base["calendar_busy_min"] = max(0, int(clean_payload["calendar_busy_min"]))
    if clean_payload.get("app_turns_count") is not None:
        base["app_turns_count"] = max(0, int(clean_payload["app_turns_count"]))
    if clean_payload.get("craft_minutes") is not None:
        base["craft_minutes"] = max(0.0, float(clean_payload["craft_minutes"]))

    extra = _strip_gps_fields(clean_payload.get("extra") if isinstance(clean_payload.get("extra"), dict) else {})
    sig_meta = dict(base.get("signals") or {})
    sig_meta["last_ingest_source"] = str(clean_payload.get("source") or "manual")[:64]
    if extra:
        habit_role_id = str(extra.get("habit_role_id") or "").strip()[:64]
        if habit_role_id:
            try:
                inc = max(1, min(int(extra.get("habit_increment") or 1), 5))
            except (TypeError, ValueError):
                inc = 1
            habit_sessions = dict(sig_meta.get("habit_sessions") or {})
            try:
                prev_cnt = max(0, int(habit_sessions.get(habit_role_id) or 0))
            except (TypeError, ValueError):
                prev_cnt = 0
            habit_sessions[habit_role_id] = min(20, prev_cnt + inc)
            sig_meta["habit_sessions"] = habit_sessions
        sig_meta["extra"] = extra
    sources = list(sig_meta.get("sources") or [])
    if sig_meta["last_ingest_source"] not in sources:
        sources.append(sig_meta["last_ingest_source"])
    sig_meta["sources"] = sources
    base["signals"] = sig_meta

    prof = profile_service.get_adaptive_profile(owner_id)["profile"]
    indices = det.compute_indirect_indices(base, prof.get("signal_weights"))
    base["readiness_index"] = indices["readiness_index"]
    base["rhythm_index"] = indices["rhythm_index"]
    base["load_index"] = indices["load_index"]

    snapshot = repo.upsert_snapshot(owner_id, d_str, base)
    return {
        "ok": True,
        "snapshot": snapshot,
        "indices": indices,
    }
