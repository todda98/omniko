"""REST API router for Morning Voice & Text Briefing (`/api/briefing`)."""
from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, HTTPException, Query, Request

from services.request_auth import resolve_active_owner_id
from . import service
from .schemas import BriefingAckIn, BriefingGenerateIn, BriefingSpeakIn, BriefingWakeCheckIn

router = APIRouter(prefix="/api/briefing", tags=["briefing"])


@router.get("/today")
async def api_briefing_today(
    request: Request,
    owner_id: Optional[str] = Query(default=None),
    lang: str = Query(default="en"),
    city: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    return await service.get_today_briefing(resolved_owner, lang=lang, city=city)


@router.post("/generate")
async def api_briefing_generate(
    request: Request,
    req: Optional[BriefingGenerateIn] = None,
    force: Optional[bool] = Query(default=None),
    include_audio: Optional[bool] = Query(default=None),
    lang: Optional[str] = Query(default=None),
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    body = req or BriefingGenerateIn()
    eff_force = body.force if force is None else force
    eff_audio = body.include_audio if include_audio is None else include_audio
    eff_lang = lang or body.lang
    return await service.generate_briefing(
        resolved_owner,
        date_str=body.date,
        force=eff_force,
        include_audio=eff_audio,
        lang=eff_lang,
        use_ai=body.use_ai,
        city=body.city,
        voice=body.voice,
    )


@router.post("/wake-check")
async def api_briefing_wake_check(
    request: Request,
    req: Optional[BriefingWakeCheckIn] = None,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    body = req or BriefingWakeCheckIn()
    return await service.wake_check(
        resolved_owner,
        lang=body.lang,
        include_audio=body.include_audio,
        force_window=body.force_window,
        city=body.city,
        voice=body.voice,
        local_hhmm=body.local_hhmm,
    )


@router.post("/{briefing_id}/ack")
def api_briefing_ack(
    briefing_id: str,
    request: Request,
    req: Optional[BriefingAckIn] = None,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    body = req or BriefingAckIn()
    updated = service.ack_briefing(resolved_owner, briefing_id, channel=body.channel)
    if not updated:
        raise HTTPException(status_code=404, detail="Briefing not found.")
    return {"ok": True, "briefing": updated}


@router.post("/{briefing_id}/speak")
def api_briefing_speak(
    briefing_id: str,
    request: Request,
    req: Optional[BriefingSpeakIn] = None,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    body = req or BriefingSpeakIn()
    res = service.speak_briefing(
        resolved_owner,
        briefing_id,
        voice=body.voice,
        language=body.language,
    )
    if res is None:
        raise HTTPException(status_code=404, detail="Briefing not found.")
    return res
