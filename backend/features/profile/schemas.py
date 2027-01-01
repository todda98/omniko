"""Pydantic schemas for Adaptive User Profiles and Polymorphic UI Manifests."""
from __future__ import annotations

from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class RoleItem(BaseModel):
    id: str = Field(..., min_length=1, max_length=64)
    label: str = Field(..., min_length=1, max_length=120)
    category: str = Field(default="custom", max_length=40)
    priority_weight: float = Field(default=1.0, ge=0.1, le=3.0)
    cadence_target_per_week: int = Field(default=3, ge=0, le=21)
    keywords: List[str] = Field(default_factory=list)


class KeyMetricSpec(BaseModel):
    id: str
    label_en: str
    label_it: str
    unit: str = ""
    focus: str = ""


class AdaptiveUiManifest(BaseModel):
    owner_id: str
    archetype: str
    local_only: bool = False
    display_role_summary: str
    briefing_tone: str
    module_priority: List[str]
    hidden_modules: List[str] = Field(default_factory=list)
    dashboard_cards: List[str]
    key_metrics: List[KeyMetricSpec]
    terminology: Dict[str, str]
    signal_weights: Dict[str, float]
    accent_hint: str = "emerald"


class AdaptiveProfileUpdateIn(BaseModel):
    archetype: Optional[str] = Field(default=None, max_length=64)
    local_only: Optional[bool] = None
    roles: Optional[List[RoleItem]] = None
    goals: Optional[List[Any]] = None
    preferences: Optional[Dict[str, Any]] = None
    signal_weights: Optional[Dict[str, float]] = None
    ui_overrides: Optional[Dict[str, Any]] = None


class PresetApplyIn(BaseModel):
    merge: bool = False
    local_only: Optional[bool] = None


class EvolveRequestIn(BaseModel):
    dry_run: bool = False
    days: int = Field(default=7, ge=1, le=30)
    observed_signals: Optional[Dict[str, Any]] = None
