"""Calendar & Occasions domain service: bounded recurrence expansion, ICS, Google Sync & Gifts."""
from __future__ import annotations

import calendar as py_calendar
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

import pro_bridge
from features.profile import service as profile_service
from hybrid_engine import deterministic as det
from hybrid_engine import orchestrator as orch
from . import ics_codec
from . import repository as repo

MAX_RECURRENCE_OCCURRENCES = 366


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


def _advance_occurrence(dt: datetime, freq: str, step: int, anchor_day: int) -> Optional[datetime]:
    try:
        if freq == "daily":
            return dt + timedelta(days=step)
        if freq == "weekly":
            return dt + timedelta(weeks=step)
        if freq == "monthly":
            total_months = (dt.year * 12 + (dt.month - 1)) + step
            ny, nm0 = divmod(total_months, 12)
            if ny < 1 or ny > 9999:
                return None
            nm = nm0 + 1
            max_d = py_calendar.monthrange(ny, nm)[1]
            return dt.replace(year=ny, month=nm, day=min(anchor_day, max_d))
        if freq == "yearly":
            ny = dt.year + step
            if ny < 1 or ny > 9999:
                return None
            max_d = py_calendar.monthrange(ny, dt.month)[1]
            return dt.replace(year=ny, day=min(anchor_day, max_d))
        return dt
    except (ValueError, OverflowError):
        return None


def _safe_add_duration(dt: datetime, duration: timedelta) -> datetime:
    try:
        return dt + duration
    except (ValueError, OverflowError):
        return datetime.max.replace(tzinfo=timezone.utc)


def expand_events_in_range(
    events: List[Dict[str, Any]],
    range_start: datetime,
    range_end: datetime,
) -> List[Dict[str, Any]]:
    """Expand recurring events deterministically over `[range_start, range_end]`, capped at 366/event."""
    if range_end < range_start:
        range_end = range_start
    expanded: List[Dict[str, Any]] = []

    for ev in events:
        dt_start = _parse_dt(str(ev.get("start_at") or ""))
        if dt_start is None:
            continue
        dt_end = _parse_dt(str(ev.get("end_at") or ""))
        duration = (dt_end - dt_start) if (dt_end and dt_end >= dt_start) else timedelta(0)
        freq = str(ev.get("recurrence") or "").strip().lower()

        if freq not in ("daily", "weekly", "monthly", "yearly"):
            ev_end = _safe_add_duration(dt_start, duration)
            if dt_start <= range_end and ev_end >= range_start:
                item = dict(ev)
                item["occurrence_date"] = dt_start.date().isoformat()
                item["is_occurrence"] = False
                expanded.append(item)
            continue

        # Bounded recurrence expansion (<= 366 occurrences emitted or stepped safely)
        anchor_day = dt_start.day
        step = 0
        # Fast-forward step near range_start so historical events still appear cleanly
        if dt_start < range_start:
            gap_days = (range_start - dt_start).days
            if freq == "daily":
                step = max(0, gap_days - 1)
            elif freq == "weekly":
                step = max(0, (gap_days // 7) - 1)
            elif freq == "monthly":
                step = max(0, (gap_days // 31) - 1)
            elif freq == "yearly":
                step = max(0, (gap_days // 366) - 1)

        emitted = 0
        guard = 0
        while emitted < MAX_RECURRENCE_OCCURRENCES and guard < 2000:
            guard += 1
            occ_start = _advance_occurrence(dt_start, freq, step, anchor_day)
            if occ_start is None or occ_start > range_end:
                break
            occ_end = _safe_add_duration(occ_start, duration)
            if occ_end >= range_start:
                item = dict(ev)
                item["start_at"] = occ_start.date().isoformat() if ev.get("all_day") else occ_start.isoformat()
                if dt_end:
                    item["end_at"] = occ_end.date().isoformat() if ev.get("all_day") else occ_end.isoformat()
                item["occurrence_date"] = occ_start.date().isoformat()
                item["is_occurrence"] = step > 0
                expanded.append(item)
                emitted += 1
            step += 1

    expanded.sort(key=lambda e: (str(e.get("start_at") or ""), str(e.get("title") or "")))
    return expanded


def _validate_month_day(month_day: str) -> str:
    s = (month_day or "").strip()
    parts = s.split("-")
    if len(parts) != 2:
        raise ValueError("month_day must be in MM-DD format.")
    m, d = int(parts[0]), int(parts[1])
    if not (1 <= m <= 12 and 1 <= d <= 31):
        raise ValueError("Invalid month/day in month_day.")
    if m == 2 and d > 29:
        raise ValueError("February only allows days 01-29.")
    if m in (4, 6, 9, 11) and d > 30:
        raise ValueError("Month only allows days 01-30.")
    return f"{m:02d}-{d:02d}"


def get_overview(
    owner_id: str,
    *,
    start: Optional[str] = None,
    end: Optional[str] = None,
    occasion_days: int = 30,
    reference_now: Optional[datetime] = None,
) -> Dict[str, Any]:
    now = reference_now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    today = now.date()

    range_start = _parse_dt(start or "") or datetime.combine(today, datetime.min.time(), tzinfo=timezone.utc)
    range_end = _parse_dt(end or "") or _safe_add_duration(range_start, timedelta(days=14, hours=23, minutes=59, seconds=59))
    if len(str(end or "").strip()) == 10:
        range_end = _safe_add_duration(range_end, timedelta(hours=23, minutes=59, seconds=59))

    raw_events = repo.list_events(owner_id)
    events_in_range = expand_events_in_range(raw_events, range_start, range_end)

    # Upcoming reminders in next 48h
    rem_horizon = now + timedelta(hours=48)
    rem_events = expand_events_in_range(raw_events, now, rem_horizon)
    reminders: List[Dict[str, Any]] = []
    for ev in rem_events:
        rem_min = int(ev.get("reminder_minutes") or 0)
        if rem_min <= 0:
            continue
        dt_s = _parse_dt(str(ev.get("start_at") or ""))
        if dt_s is None:
            continue
        remind_at = dt_s - timedelta(minutes=rem_min)
        reminders.append({
            "event_id": ev["id"],
            "title": ev["title"],
            "start_at": ev["start_at"],
            "reminder_minutes": rem_min,
            "remind_at": remind_at.isoformat(),
        })

    # Circular MM-DD occasion lookahead
    all_occasions = repo.list_occasions(owner_id)
    lookahead_cap = max(1, min(int(occasion_days or 30), 366))
    upcoming_occasions: List[Dict[str, Any]] = []
    for occ in all_occasions:
        delta = det.circular_month_day_delta(str(occ.get("month_day") or ""), today)
        if delta is not None and delta <= lookahead_cap:
            item = dict(occ)
            item["days_until"] = delta
            upcoming_occasions.append(item)
    upcoming_occasions.sort(key=lambda o: (o["days_until"], o["person_name"]))

    # Gift-memory links for upcoming occasions within lead_days
    search_terms: List[str] = []
    for occ in upcoming_occasions[:5]:
        search_terms.append(str(occ.get("person_name") or ""))
        search_terms.extend([str(x) for x in (occ.get("interests") or [])[:3]])
    memories = repo.query_bounded_memories(owner_id, terms=search_terms, limit=200)
    journals = repo.query_recent_journals(owner_id, limit=90)
    gift_links = det.compute_gift_memory_links(
        all_occasions,
        memories=memories,
        journal_entries=journals,
        reference_date=today,
    )

    return {
        "owner_id": owner_id,
        "range_start": range_start.isoformat(),
        "range_end": range_end.isoformat(),
        "events": events_in_range,
        "total_stored_events": len(raw_events),
        "reminders": reminders,
        "occasions": all_occasions,
        "upcoming_occasions": upcoming_occasions,
        "gift_suggestions": gift_links["links"],
        "trace": gift_links["trace"],
    }


def list_events(owner_id: str, start: Optional[str] = None, end: Optional[str] = None) -> List[Dict[str, Any]]:
    raw = repo.list_events(owner_id)
    if not start and not end:
        return raw
    now = datetime.now(timezone.utc)
    r_start = _parse_dt(start or "") or datetime.combine(now.date(), datetime.min.time(), tzinfo=timezone.utc)
    r_end = _parse_dt(end or "") or _safe_add_duration(r_start, timedelta(days=30, hours=23, minutes=59, seconds=59))
    if len(str(end or "").strip()) == 10:
        r_end = _safe_add_duration(r_end, timedelta(hours=23, minutes=59, seconds=59))
    return expand_events_in_range(raw, r_start, r_end)


def create_event(owner_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    title = str(data.get("title") or "").strip()
    start_at = str(data.get("start_at") or "").strip()
    if not title or not start_at:
        raise ValueError("title and start_at are required.")
    if _parse_dt(start_at) is None:
        raise ValueError("Invalid start_at timestamp/date.")
    return repo.insert_event(owner_id, data)


def patch_event(owner_id: str, event_id: str, patch: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if patch.get("start_at") is not None and _parse_dt(str(patch["start_at"])) is None:
        raise ValueError("Invalid start_at timestamp/date.")
    return repo.update_event(owner_id, event_id, patch)


def delete_event(owner_id: str, event_id: str) -> bool:
    return repo.delete_event(owner_id, event_id)


def import_ics(owner_id: str, ics_text: str) -> Dict[str, Any]:
    parsed = ics_codec.parse_ics(ics_text)
    res = repo.bulk_upsert_by_uid(owner_id, parsed)
    return {"ok": True, **res}


def export_ics(owner_id: str) -> str:
    events = repo.list_events(owner_id)
    return ics_codec.export_ics(events)


def sync_google_calendar(
    owner_id: str,
    *,
    days_ahead: int = 14,
    max_results: int = 40,
    account_id: str = "",
) -> Tuple[int, Dict[str, Any]]:
    """Sync Google Calendar events into local SQLite, strictly respecting `local_only` & Pro availability."""
    prof = profile_service.get_adaptive_profile(owner_id)["profile"]
    if prof.get("local_only"):
        return 400, {"detail": "Google Calendar sync is blocked while local_only privacy mode is active."}

    gconn = pro_bridge.optional_import("google_connector")
    if gconn is None:
        return 503, {"detail": "Google Calendar connector (Pro) is not available."}

    res = gconn.list_calendar_events(
        owner_id=owner_id,
        days_ahead=days_ahead,
        max_results=max_results,
        account_id=account_id,
    )
    if not res.get("ok"):
        return 400, {"detail": res.get("error") or "Google Calendar sync failed."}

    to_upsert: List[Dict[str, Any]] = []
    for ev in res.get("events") or []:
        ev_id = str(ev.get("id") or "").strip()
        start_s = str(ev.get("start") or "").strip()
        if not start_s:
            continue
        is_all_day = len(start_s) == 10
        uid = f"gcal:{ev_id}" if ev_id else ics_codec._synthesize_uid(
            str(ev.get("summary") or ""), start_s, str(ev.get("location") or "")
        )
        to_upsert.append({
            "uid": uid,
            "title": str(ev.get("summary") or "(Google event)")[:200],
            "description": str(ev.get("description") or "")[:4000],
            "location": str(ev.get("location") or "")[:300],
            "start_at": start_s,
            "end_at": str(ev.get("end") or "").strip(),
            "all_day": is_all_day,
            "category": "general",
            "recurrence": "",
            "reminder_minutes": 30,
            "source": "google",
            "energy_cost": 2,
        })

    stats = repo.bulk_upsert_by_uid(owner_id, to_upsert)
    return 200, {
        "ok": True,
        "imported": stats["total"],
        "created": stats["created"],
        "updated": stats["updated"],
        "errors": res.get("errors") or [],
    }


def list_occasions(owner_id: str, reference_date: Optional[date] = None) -> List[Dict[str, Any]]:
    today = reference_date or datetime.now(timezone.utc).date()
    out: List[Dict[str, Any]] = []
    for occ in repo.list_occasions(owner_id):
        item = dict(occ)
        item["days_until"] = det.circular_month_day_delta(str(occ.get("month_day") or ""), today)
        out.append(item)
    return out


def create_occasion(owner_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    clean = dict(data)
    clean["month_day"] = _validate_month_day(str(data.get("month_day") or ""))
    return repo.insert_occasion(owner_id, clean)


def patch_occasion(owner_id: str, occasion_id: str, patch: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    clean = dict(patch)
    if clean.get("month_day") is not None:
        clean["month_day"] = _validate_month_day(str(clean["month_day"]))
    return repo.update_occasion(owner_id, occasion_id, clean)


def delete_occasion(owner_id: str, occasion_id: str) -> bool:
    return repo.delete_occasion(owner_id, occasion_id)


async def suggest_gifts_for_occasion(
    owner_id: str,
    occasion_id: str,
    *,
    lang: str = "en",
    use_ai: bool = True,
    save: bool = True,
    reference_date: Optional[date] = None,
) -> Optional[Dict[str, Any]]:
    occ = repo.get_occasion(owner_id, occasion_id)
    if not occ:
        return None
    today = reference_date or datetime.now(timezone.utc).date()
    prof = profile_service.get_adaptive_profile(owner_id)["profile"]
    effective_local_only = bool(prof.get("local_only"))

    terms = [str(occ.get("person_name") or "")] + [str(i) for i in (occ.get("interests") or [])[:5]]
    memories = repo.query_bounded_memories(owner_id, terms=terms, limit=200)
    journals = repo.query_recent_journals(owner_id, limit=90)

    # Expand lead_days temporarily so explicit on-demand suggest works even outside lead window
    occ_eval = dict(occ)
    occ_eval["lead_days"] = 366
    det_res = det.compute_gift_memory_links(
        [occ_eval],
        memories=memories,
        journal_entries=journals,
        reference_date=today,
        default_lead_days=366,
    )
    link_entry = det_res["links"][0] if det_res["links"] else {"evidence": [], "candidate_gifts": []}
    evidence = list(link_entry.get("evidence") or [])

    if use_ai:
        synth = await orch.synthesize_gift_ideas(
            occ,
            memory_evidence=evidence,
            lang=lang,
            local_only=effective_local_only,
            timeout_s=8.0,
        )
        ideas = synth["ideas"]
        trace = synth["trace"]
        ai_augmented = synth["ai_augmented"]
    else:
        ideas = [
            {"title": txt, "rationale": "Deterministic memory/interest match", "source": "deterministic"}
            for txt in (link_entry.get("candidate_gifts") or [])
        ]
        trace = det_res["trace"]
        ai_augmented = False

    idea_titles = [str(it.get("title") or "").strip() for it in ideas if str(it.get("title") or "").strip()]
    if save and idea_titles:
        repo.update_occasion(
            owner_id,
            occasion_id,
            {"gift_ideas": idea_titles[:5], "last_prompted_year": today.year},
        )

    return {
        "occasion_id": occasion_id,
        "person_name": occ["person_name"],
        "days_until": det.circular_month_day_delta(str(occ.get("month_day") or ""), today),
        "evidence": evidence,
        "ideas": ideas,
        "ai_augmented": ai_augmented,
        "trace": trace,
    }
