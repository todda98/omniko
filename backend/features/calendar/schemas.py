"""Pydantic schemas for Calendar Events, .ics Import, and Occasions."""
from __future__ import annotations

from typing import List, Optional

from pydantic import BaseModel, Field


VALID_CATEGORIES = (
    "work", "fitness", "music", "social", "formal", "travel", "errand", "general",
)
VALID_RECURRENCES = ("", "daily", "weekly", "monthly", "yearly")
VALID_DRESS_CODES = ("", "casual", "smart_casual", "formal", "sport", "stage")
VALID_OCCASION_TYPES = ("birthday", "anniversary", "milestone", "custom")


class CalendarEventIn(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    description: str = Field(default="", max_length=4000)
    location: str = Field(default="", max_length=300)
    start_at: str = Field(..., min_length=4, max_length=64)
    end_at: str = Field(default="", max_length=64)
    all_day: bool = False
    category: str = Field(default="general", max_length=32)
    recurrence: str = Field(default="", max_length=16)
    reminder_minutes: int = Field(default=30, ge=0, le=10080)
    dress_code: str = Field(default="", max_length=32)
    energy_cost: int = Field(default=2, ge=1, le=5)
    uid: str = Field(default="", max_length=255)


class CalendarEventPatch(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    description: Optional[str] = Field(default=None, max_length=4000)
    location: Optional[str] = Field(default=None, max_length=300)
    start_at: Optional[str] = Field(default=None, min_length=4, max_length=64)
    end_at: Optional[str] = Field(default=None, max_length=64)
    all_day: Optional[bool] = None
    category: Optional[str] = Field(default=None, max_length=32)
    recurrence: Optional[str] = Field(default=None, max_length=16)
    reminder_minutes: Optional[int] = Field(default=None, ge=0, le=10080)
    dress_code: Optional[str] = Field(default=None, max_length=32)
    energy_cost: Optional[int] = Field(default=None, ge=1, le=5)


class IcsImportIn(BaseModel):
    ics_text: str = Field(..., min_length=1)


class GoogleSyncIn(BaseModel):
    days_ahead: int = Field(default=14, ge=1, le=180)
    max_results: int = Field(default=40, ge=1, le=100)
    account_id: str = ""


class OccasionIn(BaseModel):
    person_name: str = Field(..., min_length=1, max_length=120)
    relationship: str = Field(default="", max_length=40)
    occasion_type: str = Field(default="birthday", max_length=32)
    month_day: str = Field(..., pattern=r"^\d{2}-\d{2}$")
    year: Optional[int] = Field(default=None, ge=1900, le=2100)
    lead_days: int = Field(default=14, ge=1, le=90)
    interests: List[str] = Field(default_factory=list)
    notes: str = Field(default="", max_length=2000)
    budget_hint: str = Field(default="", max_length=80)
    gift_ideas: List[str] = Field(default_factory=list)


class OccasionPatch(BaseModel):
    person_name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    relationship: Optional[str] = Field(default=None, max_length=40)
    occasion_type: Optional[str] = Field(default=None, max_length=32)
    month_day: Optional[str] = Field(default=None, pattern=r"^\d{2}-\d{2}$")
    year: Optional[int] = Field(default=None, ge=1900, le=2100)
    lead_days: Optional[int] = Field(default=None, ge=1, le=90)
    interests: Optional[List[str]] = None
    notes: Optional[str] = Field(default=None, max_length=2000)
    budget_hint: Optional[str] = Field(default=None, max_length=80)
    gift_ideas: Optional[List[str]] = None


class SuggestGiftsIn(BaseModel):
    lang: str = Field(default="en", max_length=10)
    use_ai: bool = True
    save: bool = True
