"""Tests for Proposal B My Space +1 habit session persistence & role isolation."""
from __future__ import annotations

from datetime import date
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import database
from features.journal.router import router as journal_router
from features.profile.router import router as profile_router
from hybrid_engine import deterministic as det
from hybrid_engine.router import router as hybrid_router


@pytest.fixture()
def isolated_db(tmp_path, monkeypatch):
    db_file = tmp_path / "test_my_space_habits.db"
    monkeypatch.setattr(database, "DB_PATH", db_file)
    database.init_db()
    return db_file


def test_deterministic_craft_cadence_counts_explicit_habit_sessions_per_role():
    today = date(2027, 1, 2)
    roles = [
        {
            "id": "daily_balance",
            "label": "Daily Focus & Wellbeing",
            "category": "wellness",
            "priority_weight": 1.0,
            "cadence_target_per_week": 2,
            "keywords": ["focus", "wellbeing"],
        },
        {
            "id": "guitar_practice",
            "label": "Guitar Practice",
            "category": "music",
            "priority_weight": 1.2,
            "cadence_target_per_week": 4,
            "keywords": ["guitar", "practice"],
        },
    ]

    snapshots = [
        {
            "date": today.isoformat(),
            "craft_minutes": 0,
            "workout_min": None,
            "app_turns_count": 0,
            "signals": {"habit_sessions": {"daily_balance": 2}},
        }
    ]

    res = det.compute_craft_cadence(
        roles,
        events=[],
        journal_entries=[],
        signal_snapshots=snapshots,
        reference_date=today,
    )
    by_id = {r["role_id"]: r for r in res["roles"]}
    assert by_id["daily_balance"]["sessions_last_7d"] == 2
    assert by_id["daily_balance"]["streak_days"] == 1
    assert by_id["daily_balance"]["drift_days"] == 0
    assert by_id["daily_balance"]["status"] == "on_track"

    # Sibling role must remain untouched (zero cross-role leakage)
    assert by_id["guitar_practice"]["sessions_last_7d"] == 0
    assert by_id["guitar_practice"]["status"] == "drifting"


def test_api_habit_plus_one_persists_in_sqlite_and_isolates_owners(isolated_db, monkeypatch):
    def _resolve_user(tok: str):
        if tok == "tok-alice":
            return ("alice", None)
        if tok == "tok-bob":
            return ("bob", None)
        return ("", "missing_or_invalid")

    fake_teams = SimpleNamespace(resolve_request_user=_resolve_user)
    monkeypatch.setattr(
        "pro_bridge.optional_import",
        lambda name: fake_teams if name == "teams_manager" else None,
    )

    app = FastAPI()
    app.include_router(profile_router)
    app.include_router(journal_router)
    app.include_router(hybrid_router)
    client = TestClient(app)

    alice_h = {"X-Omniko-Session": "tok-alice"}
    bob_h = {"X-Omniko-Session": "tok-bob"}

    # Apply entrepreneur preset (2 roles: deep_strategy & network_relationships) for alice
    r_preset = client.post(
        "/api/profile/adaptive/preset/entrepreneur",
        headers=alice_h,
        json={"merge": False},
    )
    assert r_preset.status_code == 200, r_preset.text

    # Initial insights: 0 sessions for both roles
    ins0 = client.get("/api/hybrid/insights", headers=alice_h)
    assert ins0.status_code == 200, ins0.text
    roles0 = {r["role_id"]: r for r in ins0.json()["craft_cadence"]["roles"]}
    assert roles0["deep_strategy"]["sessions_last_7d"] == 0
    assert roles0["network_relationships"]["sessions_last_7d"] == 0

    # Tap +1 twice on deep_strategy
    for _ in range(2):
        r_log = client.post(
            "/api/journal/signals/ingest",
            headers=alice_h,
            json={
                "source": "my_space_habit",
                "extra": {"habit_role_id": "deep_strategy", "habit_increment": 1},
            },
        )
        assert r_log.status_code == 200, r_log.text

    ins1 = client.get("/api/hybrid/insights", headers=alice_h)
    assert ins1.status_code == 200, ins1.text
    roles1 = {r["role_id"]: r for r in ins1.json()["craft_cadence"]["roles"]}
    assert roles1["deep_strategy"]["sessions_last_7d"] == 2
    assert roles1["deep_strategy"]["streak_days"] >= 1
    assert roles1["deep_strategy"]["drift_days"] == 0
    assert roles1["network_relationships"]["sessions_last_7d"] == 0

    # Bob remains completely isolated
    r_preset_b = client.post(
        "/api/profile/adaptive/preset/entrepreneur",
        headers=bob_h,
        json={"merge": False},
    )
    assert r_preset_b.status_code == 200, r_preset_b.text
    ins_b = client.get("/api/hybrid/insights", headers=bob_h)
    assert ins_b.status_code == 200, ins_b.text
    roles_b = {r["role_id"]: r for r in ins_b.json()["craft_cadence"]["roles"]}
    assert roles_b["deep_strategy"]["sessions_last_7d"] == 0
