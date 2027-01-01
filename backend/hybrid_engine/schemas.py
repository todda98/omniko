"""Pydantic schemas for the Hybrid Decision Engine."""
from __future__ import annotations

from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class DecisionFactor(BaseModel):
    name: str
    value: Any = None
    weight: float = 1.0
    contribution: float = 0.0
    detail: str = ""


class DecisionTrace(BaseModel):
    engine_mode: str = "deterministic"  # "deterministic" | "hybrid"
    latency_ms: float = 0.0
    deterministic_factors: List[DecisionFactor] = Field(default_factory=list)
    ai_augmented: bool = False
    ai_fallback_reason: str = ""
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)


class HybridExplainRequest(BaseModel):
    decision_type: str = Field(
        default="energy",
        description="One of: outfit, energy, briefing, cascade, gift, profile_evolution",
    )
    owner_id: Optional[str] = None
    context: Dict[str, Any] = Field(default_factory=dict)
    lang: str = "en"


class HybridInsightsResponse(BaseModel):
    owner_id: str
    archetype: str
    local_only: bool = False
    indirect_indices: Dict[str, Any] = Field(default_factory=dict)
    energy_budget: Dict[str, Any] = Field(default_factory=dict)
    prep_cascades: Dict[str, Any] = Field(default_factory=dict)
    craft_cadence: Dict[str, Any] = Field(default_factory=dict)
    gift_links: Dict[str, Any] = Field(default_factory=dict)
    ui_manifest: Dict[str, Any] = Field(default_factory=dict)
    trace: DecisionTrace
