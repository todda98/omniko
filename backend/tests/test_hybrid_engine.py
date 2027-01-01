"""Black-box acceptance tests for the Hybrid Decision Engine (SPEC §5.1)."""
from __future__ import annotations

import asyncio
import time
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import database
from hybrid_engine import deterministic as det
from hybrid_engine import orchestrator as orch
from hybrid_engine.router import router as hybrid_router
from services.request_auth import resolve_active_owner_id


@pytest.fixture()
def isolated_db(tmp_path, monkeypatch):
    db_file = tmp_path / "hybrid_engine_test.db"
    monkeypatch.setattr(database, "DB_PATH", db_file)
    database.init_db()
    return db_file


def _strip_latency(payload):
    """Deep-copy helper stripping non-deterministic `latency_ms` fields for equality checks."""
    if isinstance(payload, dict):
        return {
            k: _strip_latency(v)
            for k, v in payload.items()
            if k != "latency_ms"
        }
    if isinstance(payload, list):
        return [_strip_latency(v) for v in payload]
    return payload


def _assert_valid_deterministic_trace(trace: dict, *, max_ms: float = 50.0) -> None:
    assert isinstance(trace, dict)
    assert trace["engine_mode"] == "deterministic"
    assert trace["ai_augmented"] is False
    assert isinstance(trace["deterministic_factors"], list)
    assert len(trace["deterministic_factors"]) >= 1
    assert 0.0 <= float(trace["confidence"]) <= 1.0
    assert 0.0 <= float(trace["latency_ms"]) < max_ms


# ---------------------------------------------------------------------------
# 1. Deterministic Pipelines: Latency < 50 ms, Determinism, DecisionTrace
# ---------------------------------------------------------------------------

def test_all_deterministic_pipelines_are_fast_identical_and_explainable():
    now = datetime(2027, 1, 15, 7, 30, tzinfo=timezone.utc)
    today = now.date()

    signals = {
        "sleep_min": 420,
        "sleep_efficiency": 89,
        "hrv_ms": 62,
        "resting_hr": 54,
        "steps": 9200,
        "workout_min": 45,
        "active_kcal": 480,
        "calendar_events_count": 3,
        "calendar_busy_min": 150,
        "app_turns_count": 12,
        "craft_minutes": 60,
    }
    weights = {"sleep": 1.3, "recovery": 1.4, "activity": 1.2, "calendar_load": 1.1}
    profile = {
        "owner_id": "u1",
        "archetype": "athlete",
        "roles": [
            {
                "id": "run",
                "label": "Trail Running",
                "category": "fitness",
                "priority_weight": 1.5,
                "cadence_target_per_week": 4,
                "keywords": ["trail", "run"],
            }
        ],
        "preferences": {"style_preferences": ["sport", "casual"]},
        "signal_weights": weights,
    }
    events = [
        {
            "id": "ev1",
            "title": "Morning Trail Run",
            "category": "fitness",
            "dress_code": "sport",
            "start_at": (now + timedelta(hours=2)).isoformat(),
            "end_at": (now + timedelta(hours=3)).isoformat(),
            "energy_cost": 4,
        },
        {
            "id": "ev2",
            "title": "Architecture Review",
            "category": "work",
            "dress_code": "smart_casual",
            "start_at": (now + timedelta(hours=5)).isoformat(),
            "end_at": (now + timedelta(hours=6, minutes=30)).isoformat(),
            "energy_cost": 3,
        },
    ]
    wardrobe = [
        {
            "id": "w1",
            "name": "Merino Trail Tee",
            "category": "activewear",
            "styles": ["sport"],
            "warmth": 2,
            "waterproof": False,
            "clean_status": "clean",
            "wear_count": 1,
            "tags": ["trail", "running"],
        },
        {
            "id": "w2",
            "name": "Gore-Tex Shell",
            "category": "outerwear",
            "styles": ["sport", "casual"],
            "warmth": 3,
            "waterproof": True,
            "clean_status": "clean",
            "wear_count": 2,
            "tags": ["rain"],
        },
        {
            "id": "w3",
            "name": "Trail Sneakers",
            "category": "footwear",
            "styles": ["sport"],
            "warmth": 2,
            "waterproof": True,
            "clean_status": "clean",
            "wear_count": 3,
            "tags": ["trail"],
        },
        {
            "id": "w4",
            "name": "Oxford Shirt",
            "category": "top",
            "styles": ["smart_casual"],
            "warmth": 2,
            "waterproof": False,
            "clean_status": "laundry",
            "wear_count": 4,
            "tags": ["work"],
        },
        {
            "id": "w5",
            "name": "Chino Trousers",
            "category": "bottom",
            "styles": ["smart_casual", "casual"],
            "warmth": 3,
            "waterproof": False,
            "clean_status": "clean",
            "wear_count": 1,
            "tags": ["work"],
        },
    ]
    weather = {"available": True, "temp_c": 11.0, "apparent_c": 9.5, "is_rain_likely": True, "precip_mm": 2.4}
    occasions = [
        {
            "id": "occ1",
            "person_name": "Elena",
            "relationship": "friend",
            "occasion_type": "birthday",
            "month_day": (today + timedelta(days=5)).strftime("%m-%d"),
            "lead_days": 14,
            "interests": ["espresso", "vinyl"],
            "budget_hint": "40 EUR",
        }
    ]
    # 550 synthetic memories to verify bounded scan < 50 ms
    memories = [
        {
            "id": f"m{i}",
            "content": (
                "Elena mentioned wanting a compact espresso grinder"
                if i == 12
                else f"Unrelated archival note number {i} about hardware maintenance"
            ),
            "keywords": "elena espresso" if i == 12 else "notes",
            "updated_at": today.isoformat(),
        }
        for i in range(550)
    ]
    journals = [
        {
            "id": "j1",
            "date": today.isoformat(),
            "title": "Solid trail session",
            "user_notes": "Felt strong on the climb.",
            "tags": ["trail", "run"],
        }
    ]
    snapshots = [dict(signals, date=(today - timedelta(days=d)).isoformat(), load_index=55.0) for d in range(7)]

    pipelines = [
        ("indirect_indices", lambda: det.compute_indirect_indices(signals, weights)),
        ("energy_budget", lambda: det.compute_energy_budget(signals, events, profile)),
        (
            "prep_cascades",
            lambda: det.compute_prep_cascades(
                events,
                occasions=occasions,
                wardrobe_items=wardrobe,
                weather=weather,
                reference_now=now,
            ),
        ),
        (
            "craft_cadence",
            lambda: det.compute_craft_cadence(
                profile["roles"],
                events=events,
                journal_entries=journals,
                signal_snapshots=snapshots,
                reference_date=today,
            ),
        ),
        (
            "gift_memory_links",
            lambda: det.compute_gift_memory_links(
                occasions,
                memories=memories,
                journal_entries=journals,
                reference_date=today,
            ),
        ),
        (
            "match_outfits",
            lambda: det.match_outfits(
                wardrobe,
                weather=weather,
                events=events,
                profile=profile,
            ),
        ),
        ("evolve_profile_weights", lambda: det.evolve_profile_weights(weights, snapshots)),
    ]

    for name, fn in pipelines:
        t0 = time.perf_counter()
        out1 = fn()
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        out2 = fn()

        assert elapsed_ms < 50.0, f"{name} exceeded 50 ms budget ({elapsed_ms:.2f} ms)"
        assert _strip_latency(out1) == _strip_latency(out2), f"{name} is not deterministic"
        _assert_valid_deterministic_trace(out1["trace"], max_ms=50.0)


def test_circular_month_day_delta_handles_year_rollover_and_feb29():
    dec28 = date(2026, 12, 28)
    assert det.circular_month_day_delta("01-03", dec28) == 6
    assert det.circular_month_day_delta("12-28", dec28) == 0

    non_leap_feb = date(2027, 2, 26)
    assert det.circular_month_day_delta("02-29", non_leap_feb) == 2


# ---------------------------------------------------------------------------
# 2. Orchestrator Graceful Fallback & `local_only` Guardrails
# ---------------------------------------------------------------------------

def test_orchestrator_falls_back_gracefully_when_llm_offline_or_timeout(monkeypatch):
    monkeypatch.setattr("database.get_settings", lambda: {"llm_provider": "local"})
    monkeypatch.setattr(
        "llm_providers.resolve_active_llm_target",
        lambda cfg, lm: {
            "provider": "local",
            "v1_url": "http://127.0.0.1:8080/v1",
            "model_id": "test-local",
            "is_local_llama": True,
            "configured": True,
            "headers": {},
        },
    )
    monkeypatch.setattr(
        "llm_providers.enforce_local_only_target",
        lambda target, cfg, lm, require_local_only=False: {"target": target, "blocked": False},
    )
    # Case A: Local llama offline -> clean deterministic fallback
    monkeypatch.setattr(orch.llama_manager, "check_health", lambda: False)

    base_journal = {"title": "Daily Log", "summary_md": "Slept 7h, 9k steps, steady focus."}
    res_j = asyncio.run(orch.polish_journal_reflection(base_journal, {"sleep_min": 420}))
    assert res_j["summary_md"] == base_journal["summary_md"]
    assert res_j["generation_mode"] == "deterministic"
    assert res_j["trace"]["ai_augmented"] is False
    assert res_j["trace"]["ai_fallback_reason"] == "local_llama_offline"

    base_briefing = {"text_md": "# Morning\nWeather 14C", "spoken_script": "Good morning, 14 degrees.", "tone": "coach_energetic"}
    res_b = asyncio.run(orch.polish_briefing_prose(base_briefing))
    assert res_b["text_md"] == base_briefing["text_md"]
    assert res_b["spoken_script"] == base_briefing["spoken_script"]
    assert res_b["ai_augmented"] is False
    assert res_b["trace"]["ai_fallback_reason"] == "local_llama_offline"

    # Case B: LLM online check passes, but HTTP call raises TimeoutException
    monkeypatch.setattr(orch.llama_manager, "check_health", lambda: True)

    class _TimeoutClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, *args, **kwargs):
            raise httpx.ReadTimeout("simulated timeout")

    monkeypatch.setattr(orch.httpx, "AsyncClient", _TimeoutClient)

    res_g = asyncio.run(
        orch.synthesize_gift_ideas(
            {"person_name": "Marco", "occasion_type": "birthday", "interests": ["chess"]},
            [{"snippet": "Marco wants a wooden chess clock"}],
        )
    )
    assert res_g["ai_augmented"] is False
    assert res_g["trace"]["ai_fallback_reason"] == "llm_timeout"
    assert len(res_g["ideas"]) == 3

    res_w = asyncio.run(
        orch.tag_wardrobe_photo(
            image_data_url="data:image/png;base64,iVBORw0KGgo=",
            hint="Waterproof black running jacket",
            filename="jacket.png",
        )
    )
    assert res_w["needs_confirmation"] is True
    assert res_w["draft"]["category"] == "outerwear"
    assert res_w["draft"]["waterproof"] is True
    assert res_w["trace"]["ai_augmented"] is False
    assert res_w["trace"]["ai_fallback_reason"] == "llm_timeout"


def test_orchestrator_local_only_blocks_external_llm_with_zero_network_calls(monkeypatch):
    network_calls = []

    class _ForbiddenClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, *args, **kwargs):
            network_calls.append(url)
            raise AssertionError("External HTTP call must never happen when local_only=True")

    monkeypatch.setattr(orch.httpx, "AsyncClient", _ForbiddenClient)
    monkeypatch.setattr("database.get_settings", lambda: {"llm_provider": "openai", "openai_api_key": "sk-test"})
    monkeypatch.setattr("llm_providers.detect_strata_instances", lambda: [])
    monkeypatch.setattr(orch.llama_manager, "check_health", lambda: False)
    monkeypatch.setattr(
        "llm_providers.resolve_active_llm_target",
        lambda cfg, lm, requested_model=None: {
            "provider": "openai",
            "label": "OpenAI",
            "v1_url": "https://api.openai.com/v1",
            "model_id": "gpt-4o",
            "is_local_llama": False,
            "configured": True,
            "headers": {"Authorization": "Bearer sk-test"},
        },
    )

    out = asyncio.run(
        orch.polish_briefing_prose(
            {"text_md": "Deterministic briefing", "spoken_script": "Deterministic spoken", "tone": "neutral_warm"},
            local_only=True,
        )
    )
    assert network_calls == []
    assert out["ai_augmented"] is False
    assert out["trace"]["ai_fallback_reason"] == "local_only_blocked_external_llm"
    assert out["text_md"] == "Deterministic briefing"


def test_wardrobe_photo_tagger_enforces_image_size_cap():
    oversized = "data:image/png;base64," + ("A" * (orch.MAX_WARDROBE_IMAGE_CHARS + 10))
    with pytest.raises(ValueError, match="max allowed size"):
        asyncio.run(orch.tag_wardrobe_photo(image_data_url=oversized))


# ---------------------------------------------------------------------------
# 3. Hybrid Router & Server-Side `owner_id` Isolation
# ---------------------------------------------------------------------------

def test_hybrid_router_insights_and_explain_endpoints(isolated_db, monkeypatch):
    monkeypatch.setattr("pro_bridge.optional_import", lambda name: None)
    app = FastAPI()
    app.include_router(hybrid_router)
    client = TestClient(app)

    # Check each deterministic sub-pipeline trace is < 50 ms; overall HTTP route (incl. SQLite I/O) stays bounded
    r_ins = client.get("/api/hybrid/insights?lang=en")
    assert r_ins.status_code == 200, r_ins.text
    body = r_ins.json()
    assert body["owner_id"] == "default"
    assert "energy_budget" in body
    assert "prep_cascades" in body
    assert "craft_cadence" in body
    assert "gift_links" in body
    assert "ui_manifest" in body
    for subkey in ("indirect_indices", "energy_budget", "prep_cascades", "craft_cadence", "gift_links"):
        _assert_valid_deterministic_trace(body[subkey]["trace"], max_ms=50.0)
    _assert_valid_deterministic_trace(body["trace"], max_ms=500.0)

    for dtype in ("outfit", "energy", "briefing", "cascade", "gift", "profile_evolution"):
        r_exp = client.post("/api/hybrid/explain", json={"decision_type": dtype, "lang": "en"})
        assert r_exp.status_code == 200, f"{dtype}: {r_exp.text}"
        exp_body = r_exp.json()
        assert exp_body["decision_type"] == dtype
        _assert_valid_deterministic_trace(exp_body["trace"], max_ms=50.0)

    r_bad = client.post("/api/hybrid/explain", json={"decision_type": "invalid_kind"})
    assert r_bad.status_code == 400


def test_request_auth_prevents_owner_id_spoofing(monkeypatch):
    fake_teams = SimpleNamespace(
        resolve_request_user=lambda tok: ("alice", None) if tok == "tok-alice" else ("", "missing_or_invalid"),
    )
    monkeypatch.setattr("pro_bridge.optional_import", lambda name: fake_teams if name == "teams_manager" else None)

    app = FastAPI()
    app.include_router(hybrid_router)
    client = TestClient(app)

    # Missing session token -> 401
    r_unauth = client.get("/api/hybrid/insights")
    assert r_unauth.status_code == 401

    # Spoofed owner_id -> 403
    r_spoof = client.get("/api/hybrid/insights?owner_id=bob", headers={"X-Omniko-Session": "tok-alice"})
    assert r_spoof.status_code == 403

    # Omitted or matching owner_id -> 200 bound to alice
    r_ok = client.get("/api/hybrid/insights", headers={"X-Omniko-Session": "tok-alice"})
    assert r_ok.status_code == 200
    assert r_ok.json()["owner_id"] == "alice"

    # Helper direct check when Pro disabled
    monkeypatch.setattr("pro_bridge.optional_import", lambda name: None)
    assert resolve_active_owner_id(None, "custom-user") == "custom-user"
    assert resolve_active_owner_id(None, "") == "default"


def test_realistic_load_deterministic_pipelines_under_50ms():
    now = datetime(2027, 2, 1, 8, 0, tzinfo=timezone.utc)
    today = now.date()
    signals = {
        "sleep_min": 410,
        "sleep_efficiency": 87,
        "hrv_ms": 58,
        "resting_hr": 56,
        "steps": 8800,
        "workout_min": 40,
        "active_kcal": 420,
        "calendar_events_count": 6,
        "calendar_busy_min": 240,
        "app_turns_count": 20,
        "craft_minutes": 50,
    }
    profile = {
        "owner_id": "load_user",
        "archetype": "custom",
        "roles": [
            {"id": f"r{i}", "label": f"Craft Role {i}", "category": "work", "priority_weight": 1.1, "cadence_target_per_week": 4, "keywords": ["focus", f"kw{i}"]}
            for i in range(4)
        ],
        "preferences": {"style_preferences": ["smart_casual", "sport"]},
        "signal_weights": det.DEFAULT_SIGNAL_WEIGHTS,
    }
    events = [
        {
            "id": f"ev{i}",
            "title": f"Session {i} focus kw{i % 4}",
            "category": ("fitness" if i % 5 == 0 else "work"),
            "dress_code": ("sport" if i % 5 == 0 else "smart_casual"),
            "start_at": (now + timedelta(hours=i * 3)).isoformat(),
            "end_at": (now + timedelta(hours=i * 3 + 1)).isoformat(),
            "energy_cost": (i % 5) + 1,
        }
        for i in range(300)
    ]
    wardrobe = [
        {
            "id": f"w{i}",
            "name": f"Garment {i}",
            "category": ("top" if i % 4 == 0 else "bottom" if i % 4 == 1 else "outerwear" if i % 4 == 2 else "footwear"),
            "styles": ["smart_casual", "sport", "casual"],
            "warmth": (i % 5) + 1,
            "waterproof": (i % 3 == 0),
            "clean_status": ("laundry" if i % 7 == 0 else "clean"),
            "wear_count": i % 6,
            "tags": ["work", "focus"],
        }
        for i in range(100)
    ]
    memories = [
        {
            "id": f"m{i}",
            "content": f"Person{i % 20} mentioned liking coffee and jazz item {i}",
            "keywords": f"person{i % 20} coffee jazz",
            "updated_at": today.isoformat(),
        }
        for i in range(300)
    ]
    occasions = [
        {
            "id": f"occ{i}",
            "person_name": f"Person{i}",
            "relationship": "friend",
            "occasion_type": "birthday",
            "month_day": (today + timedelta(days=i % 14)).strftime("%m-%d"),
            "lead_days": 14,
            "interests": ["coffee", "jazz"],
        }
        for i in range(20)
    ]
    snapshots = [dict(signals, date=(today - timedelta(days=d)).isoformat(), load_index=60.0) for d in range(14)]
    weather = {"available": True, "temp_c": 10.0, "apparent_c": 8.0, "is_rain_likely": True, "precip_mm": 1.5}

    for name, fn in (
        ("indirect_indices", lambda: det.compute_indirect_indices(signals, profile["signal_weights"])),
        ("energy_budget", lambda: det.compute_energy_budget(signals, events[:20], profile)),
        ("prep_cascades", lambda: det.compute_prep_cascades(events, occasions=occasions, wardrobe_items=wardrobe, weather=weather, reference_now=now)),
        ("craft_cadence", lambda: det.compute_craft_cadence(profile["roles"], events=events, signal_snapshots=snapshots, reference_date=today)),
        ("gift_memory_links", lambda: det.compute_gift_memory_links(occasions, memories=memories, reference_date=today)),
        ("match_outfits", lambda: det.match_outfits(wardrobe, weather=weather, events=events[:10], profile=profile)),
    ):
        t0 = time.perf_counter()
        out = fn()
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        assert elapsed_ms < 50.0, f"{name} under realistic load took {elapsed_ms:.2f} ms (>= 50 ms)"
        _assert_valid_deterministic_trace(out["trace"], max_ms=50.0)
