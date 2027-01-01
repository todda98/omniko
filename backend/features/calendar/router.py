"""REST API router for Calendar & Occasions (`/api/calendar`)."""
from __future__ import annotations

import json
from typing import Any, Dict, Optional

from fastapi import APIRouter, HTTPException, Query, Request, Response

from services.request_auth import resolve_active_owner_id
from . import ics_codec, service
from .schemas import (
    CalendarEventIn,
    CalendarEventPatch,
    GoogleSyncIn,
    OccasionIn,
    OccasionPatch,
    SuggestGiftsIn,
)

router = APIRouter(prefix="/api/calendar", tags=["calendar"])


@router.get("/overview")
def api_calendar_overview(
    request: Request,
    owner_id: Optional[str] = Query(default=None),
    start: Optional[str] = Query(default=None),
    end: Optional[str] = Query(default=None),
    days: int = Query(default=30, ge=1, le=366),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    return service.get_overview(resolved_owner, start=start, end=end, occasion_days=days)


@router.get("/events")
def api_calendar_events(
    request: Request,
    owner_id: Optional[str] = Query(default=None),
    start: Optional[str] = Query(default=None),
    end: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    return {"events": service.list_events(resolved_owner, start=start, end=end)}


@router.post("/events")
def api_calendar_create_event(
    req: CalendarEventIn,
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    try:
        ev = service.create_event(resolved_owner, req.model_dump())
        return {"event": ev}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.patch("/events/{event_id}")
def api_calendar_patch_event(
    event_id: str,
    req: CalendarEventPatch,
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    try:
        ev = service.patch_event(resolved_owner, event_id, req.model_dump(exclude_none=True))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not ev:
        raise HTTPException(status_code=404, detail="Calendar event not found.")
    return {"event": ev}


@router.delete("/events/{event_id}")
def api_calendar_delete_event(
    event_id: str,
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    if not service.delete_event(resolved_owner, event_id):
        raise HTTPException(status_code=404, detail="Calendar event not found.")
    return {"deleted": True, "id": event_id}


@router.post("/ics/import")
async def api_calendar_ics_import(
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    content_type = (request.headers.get("content-type") or "").lower()
    ics_text = ""

    raw_bytes = await request.body()
    if len(raw_bytes) > ics_codec.MAX_ICS_BYTES + 65_536:
        raise HTTPException(status_code=413, detail=".ics payload exceeds 1 MB limit.")

    if "multipart/form-data" in content_type:
        form = await request.form()
        up = form.get("file") or form.get("ics")
        if up is not None and hasattr(up, "read"):
            data = await up.read()
            if len(data) > ics_codec.MAX_ICS_BYTES:
                raise HTTPException(status_code=413, detail=".ics payload exceeds 1 MB limit.")
            ics_text = data.decode("utf-8-sig", errors="replace")
        else:
            ics_text = str(form.get("ics_text") or "")
    elif "application/json" in content_type or raw_bytes.lstrip().startswith(b"{"):
        try:
            body = json.loads(raw_bytes.decode("utf-8"))
            ics_text = str((body or {}).get("ics_text") or "")
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid JSON body for .ics import.")
    else:
        ics_text = raw_bytes.decode("utf-8-sig", errors="replace")

    try:
        return service.import_ics(resolved_owner, ics_text)
    except ics_codec.IcsPayloadError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/ics/export")
def api_calendar_ics_export(
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Response:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    ics_data = service.export_ics(resolved_owner)
    return Response(
        content=ics_data,
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="omniko-calendar.ics"'},
    )


@router.post("/google/sync")
def api_calendar_google_sync(
    request: Request,
    req: Optional[GoogleSyncIn] = None,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    body = req or GoogleSyncIn()
    status_code, payload = service.sync_google_calendar(
        resolved_owner,
        days_ahead=body.days_ahead,
        max_results=body.max_results,
        account_id=body.account_id,
    )
    if status_code >= 400:
        raise HTTPException(status_code=status_code, detail=payload.get("detail", "Google Calendar sync error."))
    return payload


@router.get("/occasions")
def api_calendar_occasions(
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    return {"occasions": service.list_occasions(resolved_owner)}


@router.post("/occasions")
def api_calendar_create_occasion(
    req: OccasionIn,
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    try:
        occ = service.create_occasion(resolved_owner, req.model_dump())
        return {"occasion": occ}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.patch("/occasions/{occasion_id}")
def api_calendar_patch_occasion(
    occasion_id: str,
    req: OccasionPatch,
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    try:
        occ = service.patch_occasion(resolved_owner, occasion_id, req.model_dump(exclude_none=True))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not occ:
        raise HTTPException(status_code=404, detail="Occasion not found.")
    return {"occasion": occ}


@router.delete("/occasions/{occasion_id}")
def api_calendar_delete_occasion(
    occasion_id: str,
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    if not service.delete_occasion(resolved_owner, occasion_id):
        raise HTTPException(status_code=404, detail="Occasion not found.")
    return {"deleted": True, "id": occasion_id}


@router.post("/occasions/{occasion_id}/suggest-gifts")
async def api_calendar_suggest_gifts(
    occasion_id: str,
    request: Request,
    req: Optional[SuggestGiftsIn] = None,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    body = req or SuggestGiftsIn()
    res = await service.suggest_gifts_for_occasion(
        resolved_owner,
        occasion_id,
        lang=body.lang,
        use_ai=body.use_ai,
        save=body.save,
    )
    if res is None:
        raise HTTPException(status_code=404, detail="Occasion not found.")
    return res
