"""Smart Wardrobe service: photo draft confirmation, wear tracking, weather+calendar outfit matching."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import database
import weather
from features.calendar import service as calendar_service
from features.profile import service as profile_service
from hybrid_engine import deterministic as det
from hybrid_engine import orchestrator as orch
from . import repository as repo
from .schemas import VALID_CATEGORIES, VALID_CLEAN_STATUSES


def _validate_image_size(image_data_url: Optional[str]) -> None:
    if image_data_url is not None and len(image_data_url) > orch.MAX_WARDROBE_IMAGE_CHARS:
        raise ValueError(
            f"image_data_url exceeds max allowed size ({orch.MAX_WARDROBE_IMAGE_CHARS} chars)."
        )


def _normalize_category(cat: str) -> str:
    c = (cat or "top").strip().lower()
    return c if c in VALID_CATEGORIES else "top"


def _normalize_clean_status(status: str) -> str:
    s = (status or "clean").strip().lower()
    if s not in VALID_CLEAN_STATUSES:
        raise ValueError(f"clean_status must be one of {VALID_CLEAN_STATUSES}.")
    return s


def list_items(owner_id: str) -> List[Dict[str, Any]]:
    return repo.list_items(owner_id)


def create_item(owner_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    _validate_image_size(data.get("image_data_url"))
    name = str(data.get("name") or "").strip()
    if not name:
        raise ValueError("Item name is required.")
    clean = dict(data)
    clean["name"] = name
    clean["category"] = _normalize_category(str(data.get("category") or "top"))
    clean["clean_status"] = _normalize_clean_status(str(data.get("clean_status") or "clean"))
    return repo.insert_item(owner_id, clean)


def patch_item(owner_id: str, item_id: str, patch: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    _validate_image_size(patch.get("image_data_url"))
    clean = dict(patch)
    if "category" in clean and clean["category"] is not None:
        clean["category"] = _normalize_category(str(clean["category"]))
    if "clean_status" in clean and clean["clean_status"] is not None:
        clean["clean_status"] = _normalize_clean_status(str(clean["clean_status"]))
    if "name" in clean and clean["name"] is not None and not str(clean["name"]).strip():
        raise ValueError("Item name cannot be empty.")
    return repo.update_item(owner_id, item_id, clean)


def delete_item(owner_id: str, item_id: str) -> bool:
    return repo.delete_item(owner_id, item_id)


def log_wear(
    owner_id: str,
    item_id: str,
    *,
    clean_status: str = "worn",
    worn_at: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    status = _normalize_clean_status(clean_status)
    if status not in ("worn", "laundry"):
        raise ValueError("Wear logging clean_status must be 'worn' or 'laundry'.")
    return repo.increment_wear(owner_id, item_id, clean_status=status, worn_at=worn_at)


async def import_photo_draft(
    owner_id: str,
    *,
    image_data_url: str = "",
    hint: str = "",
    filename: str = "",
    lang: str = "en",
) -> Dict[str, Any]:
    """Analyze photo + hint into a confirmation draft; NEVER writes to the database."""
    _validate_image_size(image_data_url)
    prof = profile_service.get_adaptive_profile(owner_id)["profile"]
    effective_local_only = bool(prof.get("local_only"))
    return await orch.tag_wardrobe_photo(
        image_data_url=image_data_url,
        hint=hint,
        filename=filename,
        lang=lang,
        local_only=effective_local_only,
        timeout_s=10.0,
    )


def confirm_photo_import(owner_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    """Persist draft wardrobe item(s) ONLY when `confirmed=True`."""
    if not payload.get("confirmed"):
        raise ValueError("Explicit confirmation (confirmed=true) is required before saving wardrobe items.")

    candidates: List[Dict[str, Any]] = []
    if isinstance(payload.get("items"), list) and payload["items"]:
        candidates.extend(payload["items"])
    elif isinstance(payload.get("item"), dict):
        candidates.append(payload["item"])
    elif isinstance(payload.get("draft"), dict):
        candidates.append(payload["draft"])
    elif payload.get("name"):
        candidates.append({
            "name": payload.get("name"),
            "category": payload.get("category") or "top",
            "colors": payload.get("colors") or [],
            "seasons": payload.get("seasons") or ["all"],
            "styles": payload.get("styles") or ["casual"],
            "warmth": payload.get("warmth") or 2,
            "waterproof": bool(payload.get("waterproof")),
            "clean_status": "clean",
            "image_data_url": payload.get("image_data_url") or "",
            "tags": payload.get("tags") or [],
            "notes": payload.get("notes") or "",
        })

    if not candidates:
        raise ValueError("No wardrobe item draft provided to confirm.")

    created: List[Dict[str, Any]] = []
    for cand in candidates[:25]:
        created.append(create_item(owner_id, cand))
    return {"ok": True, "count": len(created), "items": created, "item": created[0]}


def _events_for_date(owner_id: str, target_date: str) -> List[Dict[str, Any]]:
    try:
        return calendar_service.list_events(owner_id, start=target_date, end=target_date)
    except Exception:
        return []


def suggest_outfit(
    owner_id: str,
    *,
    date_str: Optional[str] = None,
    occasion: str = "",
    city: Optional[str] = None,
    lang: str = "en",
    limit: int = 3,
) -> Dict[str, Any]:
    target_date = (date_str or datetime.now(timezone.utc).date().isoformat())[:10]
    prof = profile_service.get_adaptive_profile(owner_id)["profile"]
    effective_local_only = bool(prof.get("local_only"))
    prefs = prof.get("preferences") if isinstance(prof.get("preferences"), dict) else {}
    try:
        settings = database.get_settings() or {}
    except Exception:
        settings = {}
    resolved_city = (
        city
        if city is not None
        else (str(prefs.get("city") or "").strip() or str(settings.get("user_city") or "").strip())
    ).strip()

    weather_data = weather.get_weather_struct(
        resolved_city,
        lang=lang,
        local_only=effective_local_only,
    )
    events_today = _events_for_date(owner_id, target_date)
    items = repo.list_items(owner_id)
    matched = det.match_outfits(
        items,
        weather=weather_data,
        events=events_today,
        profile=prof,
        occasion=occasion,
        limit=limit,
    )
    return {
        "owner_id": owner_id,
        "date": target_date,
        "city": resolved_city,
        "local_only": effective_local_only,
        "weather": weather_data,
        "events_considered": [
            {
                "id": e.get("id"),
                "title": e.get("title"),
                "category": e.get("category"),
                "dress_code": e.get("dress_code"),
            }
            for e in events_today
        ],
        **matched,
    }


def get_overview(
    owner_id: str,
    *,
    city: Optional[str] = None,
    lang: str = "en",
    occasion: str = "",
) -> Dict[str, Any]:
    items = repo.list_items(owner_id)
    summary = {
        "total_items": len(items),
        "clean": sum(1 for i in items if i.get("clean_status") == "clean"),
        "worn": sum(1 for i in items if i.get("clean_status") == "worn"),
        "laundry": sum(1 for i in items if i.get("clean_status") == "laundry"),
        "by_category": {},
    }
    by_cat: Dict[str, int] = {}
    for it in items:
        cat = str(it.get("category") or "top")
        by_cat[cat] = by_cat.get(cat, 0) + 1
    summary["by_category"] = by_cat

    suggestion = suggest_outfit(
        owner_id,
        occasion=occasion,
        city=city,
        lang=lang,
        limit=3,
    )
    return {
        "owner_id": owner_id,
        "items": items,
        "summary": summary,
        "weather": suggestion["weather"],
        "outfits": suggestion["outfits"],
        "target_dress_code": suggestion["target_dress_code"],
        "recent_accepted_outfits": repo.list_outfits(owner_id, limit=7),
        "categories": list(VALID_CATEGORIES),
        "trace": suggestion["trace"],
    }


def accept_outfit(owner_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    item_ids = [str(x).strip() for x in (data.get("item_ids") or []) if str(x).strip()]
    if not item_ids:
        raise ValueError("item_ids cannot be empty when accepting an outfit.")
    outfit = repo.insert_accepted_outfit(owner_id, data)
    return {"ok": True, "outfit": outfit}
