"""Pydantic schemas for Morning Voice & Text Briefing (`/api/briefing`)."""
from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, Field


class BriefingGenerateIn(BaseModel):
    date: Optional[str] = None
    force: bool = False
    include_audio: bool = False
    lang: str = Field(default="en", max_length=10)
    use_ai: bool = True
    city: Optional[str] = Field(default=None, max_length=120)
    voice: str = Field(default="", max_length=120)


class BriefingWakeCheckIn(BaseModel):
    lang: str = Field(default="en", max_length=10)
    include_audio: bool = False
    force_window: bool = False
    city: Optional[str] = Field(default=None, max_length=120)
    voice: str = Field(default="", max_length=120)
    local_hhmm: Optional[str] = Field(default=None, max_length=8)


class BriefingSpeakIn(BaseModel):
    voice: str = Field(default="", max_length=120)
    language: Optional[str] = Field(default=None, max_length=10)


class BriefingAckIn(BaseModel):
    channel: str = Field(default="app", max_length=40)
