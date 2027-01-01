"""REST API router for Adaptive Profiles & Polymorphic UI Manifests (`/api/profile`)."""
from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, HTTPException, Query, Request

from services.request_auth import resolve_active_owner_id
from . import service
from .schemas import AdaptiveProfileUpdateIn, EvolveRequestIn, PresetApplyIn

router = APIRouter(prefix="/api/profile", tags=["profile"])


@router.get("/adaptive")
def api_get_adaptive_profile(
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    return service.get_adaptive_profile(resolved_owner)


@router.put("/adaptive")
def api_update_adaptive_profile(
    req: AdaptiveProfileUpdateIn,
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    return service.update_adaptive_profile(resolved_owner, req.model_dump(exclude_none=True))


@router.post("/adaptive/preset/{preset_id}")
def api_apply_adaptive_preset(
    preset_id: str,
    request: Request,
    req: Optional[PresetApplyIn] = None,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    body = req or PresetApplyIn()
    try:
        return service.apply_preset(
            resolved_owner,
            preset_id,
            merge=body.merge,
            local_only=body.local_only,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/adaptive/evolve")
def api_evolve_adaptive_profile(
    request: Request,
    req: Optional[EvolveRequestIn] = None,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    body = req or EvolveRequestIn()
    return service.evolve_profile(
        resolved_owner,
        days=body.days,
        dry_run=body.dry_run,
        observed_signals=body.observed_signals,
    )


@router.get("/adaptive/ui-manifest")
def api_get_ui_manifest(
    request: Request,
    owner_id: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    resolved_owner = resolve_active_owner_id(request, owner_id)
    return service.get_ui_manifest(resolved_owner)
