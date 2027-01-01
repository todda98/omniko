"""Black-box acceptance tests for Polymorphic Adaptive Profiles (SPEC §5.2)."""
from __future__ import annotations

import copy
from datetime import date, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import database
import personas
from features.profile import service as profile_service
from features.profile.router import router as profile_router
from hybrid_engine import deterministic as det


@pytest.fixture()
def isolated_db(tmp_path, monkeypatch):
    db_file = tmp_path / "adaptive_profiles_test.db"
    monkeypatch.setattr(database, "DB_PATH", db_file)
    database.init_db()
    return db_file


@pytest.fixture()
def profile_client(isolated_db, monkeypatch):
    monkeypatch.setattr("pro_bridge.optional_import", lambda name: None)
    app = FastAPI()
    app.include_router(profile_router)
    return TestClient(app)


# ---------------------------------------------------------------------------
# 1. Archetype Presets & Arbitrary Multi-Role Synthesis
# ---------------------------------------------------------------------------

def test_archetypes_and_custom_multirole_produce_distinct_manifests_and_cadence(profile_client):
    manifests = {}
    for idx, preset_id in enumerate(("athlete", "musician", "entrepreneur")):
        owner = f"user_{preset_id}_{idx}"
        r = profile_client.post(
            f"/api/profile/adaptive/preset/{preset_id}?owner_id={owner}",
            json={"merge": False},
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["profile"]["archetype"] == preset_id
        manifests[preset_id] = data["ui_manifest"]

    # Custom multi-role combination: "Trail-running Jazz Guitarist & Founder"
    custom_owner = "user_multirole"
    r_custom = profile_client.put(
        f"/api/profile/adaptive?owner_id={custom_owner}",
        json={
            "archetype": "custom",
            "local_only": True,
            "roles": [
                {
                    "id": "trail_run",
                    "label": "Trail Running",
                    "category": "fitness",
                    "priority_weight": 1.6,
                    "cadence_target_per_week": 4,
                    "keywords": ["trail", "running", "mountain"],
                },
                {
                    "id": "jazz_guitar",
                    "label": "Jazz Guitarist",
                    "category": "music",
                    "priority_weight": 1.4,
                    "cadence_target_per_week": 5,
                    "keywords": ["jazz", "guitar", "rehearsal"],
                },
                {
                    "id": "startup_founder",
                    "label": "Startup Founder",
                    "category": "work",
                    "priority_weight": 1.3,
                    "cadence_target_per_week": 5,
                    "keywords": ["founder", "roadmap", "pitch"],
                },
            ],
            "goals": ["Finish 50k trail", "Record jazz EP", "Ship Q2 roadmap"],
        },
    )
    assert r_custom.status_code == 200, r_custom.text
    custom_data = r_custom.json()
    manifests["custom"] = custom_data["ui_manifest"]

    # Concrete differences in module_priority, dashboard_cards, briefing_tone, and key_metrics
    assert manifests["athlete"]["module_priority"][0] == "health"
    assert manifests["musician"]["module_priority"][0] == "calendar"
    assert manifests["entrepreneur"]["module_priority"][0] == "calendar"
    assert manifests["athlete"]["module_priority"] != manifests["musician"]["module_priority"]
    assert manifests["musician"]["module_priority"] != manifests["entrepreneur"]["module_priority"]

    assert manifests["athlete"]["dashboard_cards"] != manifests["musician"]["dashboard_cards"]
    assert manifests["musician"]["dashboard_cards"] != manifests["entrepreneur"]["dashboard_cards"]

    assert manifests["athlete"]["briefing_tone"] == "coach_energetic"
    assert manifests["musician"]["briefing_tone"] == "creative_warm"
    assert manifests["entrepreneur"]["briefing_tone"] == "executive_crisp"

    athlete_metrics = [m["label_en"] for m in manifests["athlete"]["key_metrics"]]
    musician_metrics = [m["label_en"] for m in manifests["musician"]["key_metrics"]]
    entrepreneur_metrics = [m["label_en"] for m in manifests["entrepreneur"]["key_metrics"]]
    custom_metrics = [m["label_en"] for m in manifests["custom"]["key_metrics"]]

    assert len({tuple(athlete_metrics), tuple(musician_metrics), tuple(entrepreneur_metrics), tuple(custom_metrics)}) == 4
    assert "Trail Running" in manifests["custom"]["display_role_summary"]
    assert "Jazz Guitarist" in manifests["custom"]["display_role_summary"]
    assert "Startup Founder" in manifests["custom"]["display_role_summary"]
    assert manifests["custom"]["local_only"] is True
    assert "Trail Running" in manifests["custom"]["terminology"]["craft_noun_en"]

    # Craft cadence tracks all 3 arbitrary roles independently
    today = date(2027, 1, 20)
    cadence = det.compute_craft_cadence(
        custom_data["profile"]["roles"],
        events=[
            {"start_at": today.isoformat() + "T07:00:00Z", "title": "Mountain trail run", "category": "fitness"},
            {"start_at": (today - timedelta(days=1)).isoformat() + "T19:00:00Z", "title": "Jazz quartet rehearsal", "category": "music"},
            {"start_at": (today - timedelta(days=2)).isoformat() + "T10:00:00Z", "title": "Investor pitch prep", "category": "work"},
        ],
        reference_date=today,
    )
    tracked_ids = {r["role_id"]: r for r in cadence["roles"]}
    assert set(tracked_ids.keys()) == {"trail_run", "jazz_guitar", "startup_founder"}
    assert tracked_ids["trail_run"]["sessions_last_7d"] >= 1
    assert tracked_ids["jazz_guitar"]["sessions_last_7d"] >= 1
    assert tracked_ids["startup_founder"]["sessions_last_7d"] >= 1

    # Persona prompt adaptation is pure and profile-specific
    snapshot_personas = copy.deepcopy(personas.PERSONAS)
    base_prompt = "You are Omniko."
    p_ath = personas.adapt_persona_prompt_for_profile(base_prompt, profile_client.get(f"/api/profile/adaptive?owner_id=user_athlete_0").json()["profile"], lang="en")
    p_mus = personas.adapt_persona_prompt_for_profile(base_prompt, profile_client.get(f"/api/profile/adaptive?owner_id=user_musician_1").json()["profile"], lang="en")
    p_cus_it = personas.adapt_persona_prompt_for_profile(base_prompt, custom_data["profile"], lang="it")
    p_cus_en = personas.adapt_persona_prompt_for_profile(base_prompt, custom_data["profile"], lang="en")
    assert p_ath != p_mus
    assert "Trail Running" in p_cus_it and "solo-locale" in p_cus_it
    assert "Trail Running" in p_cus_en and "local-only" in p_cus_en.lower()
    assert personas.PERSONAS == snapshot_personas


def test_protected_modules_cannot_be_hidden_and_unknown_preset_returns_404(profile_client):
    owner = "user_protected"
    r = profile_client.put(
        f"/api/profile/adaptive?owner_id={owner}",
        json={"preferences": {"hidden_modules": ["profile", "chat", "pantry"]}},
    )
    assert r.status_code == 200
    manifest = r.json()["ui_manifest"]
    assert "profile" in manifest["module_priority"]
    assert "chat" in manifest["module_priority"]
    assert "profile" not in manifest["hidden_modules"]
    assert "chat" not in manifest["hidden_modules"]
    assert "pantry" in manifest["hidden_modules"]

    r_404 = profile_client.post(f"/api/profile/adaptive/preset/nonexistent_preset?owner_id={owner}")
    assert r_404.status_code == 404


# ---------------------------------------------------------------------------
# 2. Indirect Signal EMA Evolution & Signal History Logging
# ---------------------------------------------------------------------------

def test_ema_evolution_bounded_and_logged_to_history(profile_client):
    owner = "user_ema"
    profile_client.post(f"/api/profile/adaptive/preset/balanced?owner_id={owner}")

    # Dry run does not persist history
    r_dry = profile_client.post(
        f"/api/profile/adaptive/evolve?owner_id={owner}",
        json={
            "dry_run": True,
            "observed_signals": {
                "sleep_min": 330,
                "hrv_ms": 28,
                "resting_hr": 79,
                "workout_min": 75,
                "steps": 14000,
                "calendar_busy_min": 280,
                "craft_minutes": 90,
                "load_index": 82,
            },
        },
    )
    assert r_dry.status_code == 200
    dry_body = r_dry.json()
    assert dry_body["dry_run"] is True
    assert dry_body["history_logged"] == []

    # Persisted evolution logs to profile_signal_history and updates weights
    for _ in range(15):
        r_evo = profile_client.post(
            f"/api/profile/adaptive/evolve?owner_id={owner}",
            json={
                "dry_run": False,
                "observed_signals": {
                    "sleep_min": 320,
                    "hrv_ms": 25,
                    "resting_hr": 82,
                    "workout_min": 90,
                    "steps": 16000,
                    "calendar_busy_min": 320,
                    "craft_minutes": 100,
                    "load_index": 88,
                },
            },
        )
        assert r_evo.status_code == 200
        weights = r_evo.json()["signal_weights"]
        for k, v in weights.items():
            assert 0.1 <= float(v) <= 2.0, f"Weight {k}={v} escaped [0.1, 2.0] bound"

    prof_after = profile_client.get(f"/api/profile/adaptive?owner_id={owner}").json()
    assert len(prof_after["signal_history"]) >= 1
    assert prof_after["profile"]["signal_weights"]["sleep"] > 1.0
    assert prof_after["profile"]["signal_weights"]["recovery"] > 1.0
    assert prof_after["profile"]["signal_weights"]["calendar_load"] > 1.0

    # UI manifest endpoint matches profile bundle manifest
    manifest_only = profile_client.get(f"/api/profile/adaptive/ui-manifest?owner_id={owner}").json()
    assert manifest_only == prof_after["ui_manifest"]


def test_merge_preset_preserves_custom_roles_and_isolates_owners(profile_client):
    profile_client.put(
        "/api/profile/adaptive?owner_id=owner_a",
        json={
            "roles": [
                {
                    "id": "ceramic_art",
                    "label": "Ceramics Maker",
                    "category": "creative",
                    "priority_weight": 1.3,
                    "cadence_target_per_week": 3,
                    "keywords": ["pottery", "kiln"],
                }
            ]
        },
    )
    merged = profile_client.post(
        "/api/profile/adaptive/preset/athlete?owner_id=owner_a",
        json={"merge": True},
    ).json()
    role_ids = {r["id"] for r in merged["profile"]["roles"]}
    assert "ceramic_art" in role_ids
    assert "endurance_training" in role_ids
    assert merged["profile"]["archetype"] == "custom"

    # owner_b stays unaffected at default balanced
    owner_b = profile_client.get("/api/profile/adaptive?owner_id=owner_b").json()
    assert owner_b["profile"]["archetype"] == "balanced"
    assert "ceramic_art" not in {r["id"] for r in owner_b["profile"]["roles"]}


def test_whitespace_role_id_normalizes_to_fallback_id(profile_client):
    owner = "user_ws_role"
    r = profile_client.put(
        f"/api/profile/adaptive?owner_id={owner}",
        json={
            "roles": [
                {
                    "id": "   ",
                    "label": "Jazz Guitarist",
                    "category": "music",
                    "priority_weight": 1.2,
                    "cadence_target_per_week": 4,
                    "keywords": ["jazz", "guitar"],
                }
            ]
        },
    )
    assert r.status_code == 200, r.text
    roles = r.json()["profile"]["roles"]
    assert len(roles) == 1
    assert roles[0]["id"] == "role_0"
