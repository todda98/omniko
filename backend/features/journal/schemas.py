"""Pydantic schemas for Daily Journal & Indirect Signals."""
from __future__ import annotations

from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class JournalGenerateIn(BaseModel):
    date: Optional[str] = None
    lang: str = Field(default="en", max_length=10)
    use_ai: bool = True
    overwrite: bool = False


class JournalEntryUpdateIn(BaseModel):
    title: Optional[str] = Field(default=None, max_length=160)
    summary_md: Optional[str] = Field(default=None, max_length=12000)
    user_notes: Optional[str] = Field(default=None, max_length=12000)
    mood_score: Optional[int] = Field(default=None, ge=1, le=5)
    energy_score: Optional[int] = Field(default=None, ge=1, le=5)
    tags: Optional[List[str]] = None


class IndirectSignalsIngestIn(BaseModel):
    date: Optional[str] = None
    sleep_min: Optional[float] = Field(default=None, ge=0.0, le=1440.0)
    sleep_efficiency: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    steps: Optional[int] = Field(default=None, ge=0, le=200000)
    active_kcal: Optional[float] = Field(default=None, ge=0.0, le=20000.0)
    workout_min: Optional[float] = Field(default=None, ge=0.0, le=1440.0)
    resting_hr: Optional[float] = Field(default=None, ge=25.0, le=220.0)
    hrv_ms: Optional[float] = Field(default=None, ge=1.0, le=400.0)
    calendar_events_count: Optional[int] = Field(default=None, ge=0, le=200)
    calendar_busy_min: Optional[int] = Field(default=None, ge=0, le=1440)
    app_turns_count: Optional[int] = Field(default=None, ge=0, le=5000)
    craft_minutes: Optional[float] = Field(default=None, ge=0.0, le=1440.0)
    source: str = Field(default="manual", max_length=64)
    extra: Dict[str, Any] = Field(default_factory=dict)


class JournalNoteCreateIn(BaseModel):
    kind: str = Field(default="idea", max_length=24)
    title: str = Field(default="", max_length=160)
    content: str = Field(..., min_length=1, max_length=12000)
    tags: List[str] = Field(default_factory=list)
    pinned: bool = False


class JournalNoteUpdateIn(BaseModel):
    kind: Optional[str] = Field(default=None, max_length=24)
    title: Optional[str] = Field(default=None, max_length=160)
    content: Optional[str] = Field(default=None, max_length=12000)
    tags: Optional[List[str]] = None
    pinned: Optional[bool] = None
