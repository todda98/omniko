"""Pydantic schemas for Smart Wardrobe items, photo drafts, and outfit suggestions."""
from __future__ import annotations

from typing import List, Optional

from pydantic import BaseModel, Field

VALID_CATEGORIES = (
    "top", "bottom", "outerwear", "footwear", "dress", "activewear", "accessory", "stage_gear",
)
VALID_CLEAN_STATUSES = ("clean", "worn", "laundry")


class WardrobeItemIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    category: str = Field(default="top", max_length=32)
    colors: List[str] = Field(default_factory=list)
    seasons: List[str] = Field(default_factory=lambda: ["all"])
    styles: List[str] = Field(default_factory=lambda: ["casual"])
    warmth: int = Field(default=2, ge=1, le=5)
    waterproof: bool = False
    clean_status: str = Field(default="clean", max_length=24)
    image_data_url: str = ""
    tags: List[str] = Field(default_factory=list)
    notes: str = Field(default="", max_length=1000)


class WardrobeItemPatch(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    category: Optional[str] = Field(default=None, max_length=32)
    colors: Optional[List[str]] = None
    seasons: Optional[List[str]] = None
    styles: Optional[List[str]] = None
    warmth: Optional[int] = Field(default=None, ge=1, le=5)
    waterproof: Optional[bool] = None
    clean_status: Optional[str] = Field(default=None, max_length=24)
    image_data_url: Optional[str] = None
    tags: Optional[List[str]] = None
    notes: Optional[str] = Field(default=None, max_length=1000)


class WearLogIn(BaseModel):
    clean_status: str = Field(default="worn", max_length=24)
    worn_at: Optional[str] = None


class PhotoImportIn(BaseModel):
    image_data_url: str = ""
    hint: str = Field(default="", max_length=240)
    filename: str = Field(default="", max_length=160)
    lang: str = Field(default="en", max_length=10)


class WardrobeConfirmItemIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    category: str = Field(default="top", max_length=32)
    colors: List[str] = Field(default_factory=list)
    seasons: List[str] = Field(default_factory=lambda: ["all"])
    styles: List[str] = Field(default_factory=lambda: ["casual"])
    warmth: int = Field(default=2, ge=1, le=5)
    waterproof: bool = False
    clean_status: str = Field(default="clean", max_length=24)
    image_data_url: str = ""
    tags: List[str] = Field(default_factory=list)
    notes: str = Field(default="", max_length=1000)


class WardrobeImportConfirmIn(BaseModel):
    confirmed: bool = False
    item: Optional[WardrobeConfirmItemIn] = None
    draft: Optional[WardrobeConfirmItemIn] = None
    items: Optional[List[WardrobeConfirmItemIn]] = None
    name: Optional[str] = None
    category: Optional[str] = None
    colors: Optional[List[str]] = None
    seasons: Optional[List[str]] = None
    styles: Optional[List[str]] = None
    warmth: Optional[int] = Field(default=None, ge=1, le=5)
    waterproof: Optional[bool] = None
    image_data_url: Optional[str] = None
    tags: Optional[List[str]] = None
    notes: Optional[str] = None


class AcceptOutfitIn(BaseModel):
    date: Optional[str] = None
    occasion_label: str = Field(default="", max_length=64)
    item_ids: List[str] = Field(default_factory=list)
    weather_summary: str = Field(default="", max_length=240)
    score: float = Field(default=0.0, ge=0.0, le=100.0)
    reason: str = Field(default="", max_length=500)
