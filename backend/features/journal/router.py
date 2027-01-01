"""REST API router for Daily Journal & Indirect Signals (`/api/journal`)."""
from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, HTTPException, Query, Request

from services.request_auth import resolve_active_owner_id
from . import service
from .schemas import (
    IndirectSignalsIngestIn,
    JournalEntryUpdateIn,
    JournalGenerateIn,
    JournalNoteCreateIn,
    JournalNoteUpdateIn,
)

router = APIRouter(prefix="/api/journal", tags=["journal"])


@router.get("/overview")
def api_journal_overview(
    request: Request,
    owner_id: Optional[str] = Query(default=None),
    days: int = Query(default=14, ge=1, le=365),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    return service.get_overview(resolved_owner, days=days)


@router.post("/generate")
async def api_journal_generate(
    request: Request,
    req: Optional[JournalGenerateIn] = None,
    date: Optional[str] = Query(default=None),
    lang: Optional[str] = Query(default=None),
    overwrite: Optional[bool] = Query(default=None),
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    body = req or JournalGenerateIn()
    target_date = date or body.date
    target_lang = lang or body.lang
    target_overwrite = body.overwrite if overwrite is None else overwrite
    return await service.generate_journal_entry(
        resolved_owner,
        date_str=target_date,
        lang=target_lang,
        use_ai=body.use_ai,
        overwrite=target_overwrite,
    )


@router.put("/entries/{entry_id}")
def api_journal_update_entry(
    entry_id: str,
    req: JournalEntryUpdateIn,
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    updated = service.update_entry(resolved_owner, entry_id, req.model_dump(exclude_none=True))
    if not updated:
        raise HTTPException(status_code=404, detail="Journal entry not found.")
    return {"entry": updated}


@router.delete("/entries/{entry_id}")
def api_journal_delete_entry(
    entry_id: str,
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    if not service.delete_entry(resolved_owner, entry_id):
        raise HTTPException(status_code=404, detail="Journal entry not found.")
    return {"deleted": True, "id": entry_id}


@router.post("/signals/ingest")
def api_journal_ingest_signals(
    req: IndirectSignalsIngestIn,
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    return service.ingest_signals(resolved_owner, req.model_dump(exclude_none=True))


@router.get("/notes")
def api_journal_list_notes(
    request: Request,
    owner_id: Optional[str] = Query(default=None),
    limit: int = Query(default=200, ge=1, le=500),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    return {"notes": service.list_notes(resolved_owner, limit=limit)}


@router.post("/notes")
def api_journal_create_note(
    req: JournalNoteCreateIn,
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    return {"note": service.create_note(resolved_owner, req.model_dump())}


@router.put("/notes/{note_id}")
def api_journal_update_note(
    note_id: str,
    req: JournalNoteUpdateIn,
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    updated = service.update_note(resolved_owner, note_id, req.model_dump(exclude_none=True))
    if not updated:
        raise HTTPException(status_code=404, detail="Note not found.")
    return {"note": updated}


@router.delete("/notes/{note_id}")
def api_journal_delete_note(
    note_id: str,
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    if not service.delete_note(resolved_owner, note_id):
        raise HTTPException(status_code=404, detail="Note not found.")
    return {"deleted": True, "id": note_id}
