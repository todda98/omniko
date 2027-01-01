"""REST API router for Smart Wardrobe (`/api/wardrobe`)."""
from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, HTTPException, Query, Request

from services.request_auth import resolve_active_owner_id
from . import service
from .schemas import (
    AcceptOutfitIn,
    PhotoImportIn,
    WardrobeImportConfirmIn,
    WardrobeItemIn,
    WardrobeItemPatch,
    WearLogIn,
)

router = APIRouter(prefix="/api/wardrobe", tags=["wardrobe"])


@router.get("/overview")
def api_wardrobe_overview(
    request: Request,
    owner_id: Optional[str] = Query(default=None),
    city: Optional[str] = Query(default=None),
    lang: str = Query(default="en"),
    occasion: str = Query(default=""),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    return service.get_overview(resolved_owner, city=city, lang=lang, occasion=occasion)


@router.get("/items")
def api_wardrobe_items(
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    return {"items": service.list_items(resolved_owner)}


@router.post("/items")
def api_wardrobe_create_item(
    req: WardrobeItemIn,
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    try:
        return {"item": service.create_item(resolved_owner, req.model_dump())}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.patch("/items/{item_id}")
def api_wardrobe_patch_item(
    item_id: str,
    req: WardrobeItemPatch,
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    try:
        item = service.patch_item(resolved_owner, item_id, req.model_dump(exclude_none=True))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not item:
        raise HTTPException(status_code=404, detail="Wardrobe item not found.")
    return {"item": item}


@router.delete("/items/{item_id}")
def api_wardrobe_delete_item(
    item_id: str,
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    if not service.delete_item(resolved_owner, item_id):
        raise HTTPException(status_code=404, detail="Wardrobe item not found.")
    return {"deleted": True, "id": item_id}


@router.post("/items/{item_id}/wear")
def api_wardrobe_wear_item(
    item_id: str,
    request: Request,
    req: Optional[WearLogIn] = None,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    body = req or WearLogIn()
    try:
        item = service.log_wear(
            resolved_owner,
            item_id,
            clean_status=body.clean_status,
            worn_at=body.worn_at,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not item:
        raise HTTPException(status_code=404, detail="Wardrobe item not found.")
    return {"item": item}


@router.post("/import/photo")
async def api_wardrobe_import_photo(
    req: PhotoImportIn,
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    try:
        return await service.import_photo_draft(
            resolved_owner,
            image_data_url=req.image_data_url,
            hint=req.hint,
            filename=req.filename,
            lang=req.lang,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/import/confirm")
def api_wardrobe_import_confirm(
    req: WardrobeImportConfirmIn,
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    try:
        return service.confirm_photo_import(resolved_owner, req.model_dump(exclude_none=True))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/suggest-outfit")
def api_wardrobe_suggest_outfit(
    request: Request,
    owner_id: Optional[str] = Query(default=None),
    date: Optional[str] = Query(default=None),
    occasion: str = Query(default=""),
    city: Optional[str] = Query(default=None),
    lang: str = Query(default="en"),
    limit: int = Query(default=3, ge=1, le=10),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    return service.suggest_outfit(
        resolved_owner,
        date_str=date,
        occasion=occasion,
        city=city,
        lang=lang,
        limit=limit,
    )


@router.post("/outfits/accept")
def api_wardrobe_accept_outfit(
    req: AcceptOutfitIn,
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    try:
        return service.accept_outfit(resolved_owner, req.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
