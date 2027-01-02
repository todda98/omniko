"""Unified local notification feed (Core + optional Pro domains).

Exposes `GET /api/notifications/feed` returning deduplicatable alerts for:
- Scheduled/completed agent runs (Pro)
- Upcoming Calendar event reminders (Core)
- Pantry expired / expiring / low-stock daily digest (Pro)
- Health Check-in (@salute) alerts (Core/Pro)
- Recent Team Hub messages from other users (Pro)
"""
from __future__ import annotations

import hashlib
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Query, Request

import database
import pro_bridge
from features.calendar import service as calendar_service
from features.profile.router import resolve_active_owner_id

router = APIRouter()

HEALTH_CHECKIN_TITLE = "Health · Check-in"


def _parse_iso_utc(raw: str) -> Optional[datetime]:
    s = (raw or "").strip()
    if not s:
        return None
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except Exception:
        return None


def _collect_agent_items(limit: int = 12) -> tuple[List[Dict[str, Any]], int, Dict[str, int]]:
    items: List[Dict[str, Any]] = []
    unread_by_agent: Dict[str, int] = {}
    try:
        agents = database.list_custom_agents()
        name_by_id = {str(a["id"]): str(a.get("name") or "Agent") for a in agents}
        unread_by_agent = {
            str(a["id"]): int(a.get("unread_count") or 0)
            for a in agents
            if int(a.get("unread_count") or 0) > 0
        }
        runs = database.list_agent_runs(limit=limit)
        for r in runs:
            if r.get("status") not in ("ok", "error") or not r.get("finished_at"):
                continue
            agent_name = name_by_id.get(str(r["agent_id"]), "Agent")
            raw_out = str(r.get("output") or "").replace("#", "").replace("*", "").strip()
            preview = " ".join(raw_out.split())[:180]
            ok = r.get("status") == "ok"
            items.append({
                "id": f"agent:{r['id']}",
                "category": "agent",
                "title": f"{agent_name} · {'Report ready' if ok else 'Execution error'}",
                "body": preview or "Open the agent chat to read the full report.",
                "created_at": str(r.get("finished_at") or ""),
                "target_tab": "agents",
            })
    except Exception:
        pass
    return items, sum(unread_by_agent.values()), unread_by_agent


def _collect_calendar_items(owner_id: str, lang: str = "en") -> List[Dict[str, Any]]:
    items: List[Dict[str, Any]] = []
    try:
        now = datetime.now(timezone.utc)
        ov = calendar_service.get_overview(owner_id, reference_now=now)
        seen_event_keys = set()
        for rem in ov.get("reminders") or []:
            remind_dt = _parse_iso_utc(str(rem.get("remind_at") or ""))
            start_dt = _parse_iso_utc(str(rem.get("start_at") or ""))
            if not remind_dt or not start_dt:
                continue
            # Fire if remind_at is within [-45m, +5m] and event hasn't ended long ago
            if remind_dt <= now + timedelta(minutes=5) and start_dt >= now - timedelta(minutes=15):
                ev_id = str(rem.get("event_id") or "")
                key = f"{ev_id}:{start_dt.isoformat()}"
                if key in seen_event_keys:
                    continue
                seen_event_keys.add(key)
                title = str(rem.get("title") or "Event").strip()
                mins_left = max(0, int((start_dt - now).total_seconds() // 60))
                if lang == "it":
                    n_title = f"Calendario · {title}"
                    n_body = f"Inizia tra {mins_left} min" if mins_left > 0 else "Inizia ora"
                else:
                    n_title = f"Calendar · {title}"
                    n_body = f"Starts in {mins_left} min" if mins_left > 0 else "Starting now"
                items.append({
                    "id": f"cal:{ev_id}:{start_dt.strftime('%Y%m%d%H%M')}",
                    "category": "calendar",
                    "title": n_title,
                    "body": n_body,
                    "created_at": start_dt.isoformat(),
                    "target_tab": "calendar",
                })
        # Also alert on today's events without explicit reminder_minutes starting in next 20 min
        for ev in ov.get("events") or []:
            if int(ev.get("reminder_minutes") or 0) > 0:
                continue
            start_dt = _parse_iso_utc(str(ev.get("start_at") or ""))
            if not start_dt:
                continue
            # Skip pure all-day midnight placeholders
            if ev.get("all_day"):
                continue
            delta_min = (start_dt - now).total_seconds() / 60.0
            if -5 <= delta_min <= 20:
                ev_id = str(ev.get("id") or "")
                key = f"{ev_id}:{start_dt.isoformat()}"
                if key in seen_event_keys:
                    continue
                seen_event_keys.add(key)
                title = str(ev.get("title") or "Event").strip()
                mins_left = max(0, int(delta_min))
                items.append({
                    "id": f"cal:{ev_id}:{start_dt.strftime('%Y%m%d%H%M')}",
                    "category": "calendar",
                    "title": f"{'Calendario' if lang == 'it' else 'Calendar'} · {title}",
                    "body": (
                        (f"Inizia tra {mins_left} min" if mins_left > 0 else "Inizia ora")
                        if lang == "it"
                        else (f"Starts in {mins_left} min" if mins_left > 0 else "Starting now")
                    ),
                    "created_at": start_dt.isoformat(),
                    "target_tab": "calendar",
                })
    except Exception:
        pass
    return items


def _collect_pantry_items(owner_id: str, lang: str = "en") -> List[Dict[str, Any]]:
    pantry_svc = pro_bridge.optional_import("features.pantry.service")
    if pantry_svc is None or not hasattr(pantry_svc, "build_alerts"):
        return []
    try:
        alerts = pantry_svc.build_alerts(owner_id=owner_id, days=2) or []
        if not alerts:
            return []
        high = [a for a in alerts if a.get("severity") == "high" or a.get("type") in ("expired", "out_of_stock")]
        chosen = high if high else alerts
        names = [str(a.get("name") or "").strip() for a in chosen if a.get("name")]
        top = ", ".join(names[:3])
        extra = f" (+{len(names) - 3})" if len(names) > 3 else ""
        today_str = datetime.now(timezone.utc).date().isoformat()
        sig = hashlib.sha1("|".join(sorted(names[:10])).encode("utf-8")).hexdigest()[:8]
        if lang == "it":
            title = f"Dispensa · {len(chosen)} avvis{'o' if len(chosen) == 1 else 'i'}"
            body = f"Controlla: {top}{extra}" if top else f"{len(chosen)} articoli richiedono attenzione."
        else:
            title = f"Pantry · {len(chosen)} alert{'s' if len(chosen) != 1 else ''}"
            body = f"Check: {top}{extra}" if top else f"{len(chosen)} items need attention."
        return [{
            "id": f"pantry:{today_str}:{sig}",
            "category": "pantry",
            "title": title,
            "body": body,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "target_tab": "pantry",
        }]
    except Exception:
        return []


def _collect_health_items(owner_id: str, lang: str = "en") -> List[Dict[str, Any]]:
    items: List[Dict[str, Any]] = []
    try:
        now = datetime.now(timezone.utc)
        convs = database.list_conversations(owner_id=owner_id)
        for c in convs:
            if (c.get("title") or "") != HEALTH_CHECKIN_TITLE:
                continue
            msgs = database.get_messages(str(c["id"]))
            for m in reversed(msgs or []):
                if m.get("role") != "assistant":
                    continue
                ts = _parse_iso_utc(str(m.get("created_at") or ""))
                if ts and (now - ts) <= timedelta(hours=24):
                    raw = str(m.get("content") or "").replace("#", "").replace("*", "").strip()
                    preview = " ".join(raw.split())[:180]
                    items.append({
                        "id": f"health:{m['id']}",
                        "category": "health",
                        "title": "Check-in Salute (@salute)" if lang == "it" else "Health Check-in (@salute)",
                        "body": preview or "Open Health · Check-in to review your signals.",
                        "created_at": str(m.get("created_at") or ""),
                        "target_tab": "health",
                    })
                break
            break
    except Exception:
        pass
    return items


def _collect_team_items(owner_id: str, lang: str = "en") -> List[Dict[str, Any]]:
    teams_mgr = pro_bridge.optional_import("teams_manager")
    if teams_mgr is None:
        return []
    items: List[Dict[str, Any]] = []
    try:
        teams = teams_mgr.list_teams(user_id=owner_id) if hasattr(teams_mgr, "list_teams") else []
        for t in (teams or [])[:8]:
            tid = str(t.get("id") or "")
            tname = str(t.get("name") or "Team")
            if not tid:
                continue
            msgs = teams_mgr.list_team_messages(tid, limit=5) or []
            for m in reversed(msgs):
                sender = str(m.get("sender_user_id") or "")
                if sender == owner_id:
                    continue
                mid = str(m.get("id") or "")
                content = str(m.get("content") or "").strip()[:160]
                if not mid or not content:
                    continue
                sender_name = str(m.get("sender_name") or sender or "Member")
                items.append({
                    "id": f"team:{tid}:{mid}",
                    "category": "team",
                    "title": f"{tname} · {sender_name}",
                    "body": content,
                    "created_at": str(m.get("created_at") or ""),
                    "target_tab": "team",
                })
                break
    except Exception:
        pass
    return items


@router.get("/api/notifications/feed")
def get_notifications_feed(
    request: Request,
    lang: str = Query(default="en"),
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    """Unified deduplicatable notification feed across all Omniko domains."""
    resolved_owner = resolve_active_owner_id(request, owner_id)
    clean_lang = "it" if (lang or "").lower().startswith("it") else "en"

    agent_items, total_unread, unread_by_agent = _collect_agent_items()
    calendar_items = _collect_calendar_items(resolved_owner, lang=clean_lang)
    pantry_items = _collect_pantry_items(resolved_owner, lang=clean_lang)
    health_items = _collect_health_items(resolved_owner, lang=clean_lang)
    team_items = _collect_team_items(resolved_owner, lang=clean_lang)

    all_items = agent_items + calendar_items + pantry_items + health_items + team_items
    return {
        "owner_id": resolved_owner,
        "total_unread": total_unread,
        "unread_by_agent": unread_by_agent,
        "items": all_items,
    }
