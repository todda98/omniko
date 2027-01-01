"""Black-box acceptance tests for Calendar, Wardrobe, Journal, Briefing & Open-Core (SPEC §5.3)."""
from __future__ import annotations

import concurrent.futures
import os
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pytest

import database
import main
import voice_engine
import weather as weather_mod
from features.calendar import ics_codec
from features.calendar import service as cal_service
from hybrid_engine import orchestrator as orch


@pytest.fixture()
def isolated_db(tmp_path, monkeypatch):
    db_file = tmp_path / "personal_os_pillars.db"
    monkeypatch.setattr(database, "DB_PATH", db_file)
    database.init_db()
    return db_file


@pytest.fixture()
def core_env(isolated_db, monkeypatch):
    monkeypatch.setattr("pro_bridge.optional_import", lambda name: None)
    monkeypatch.setattr(orch.llama_manager, "check_health", lambda: False)
    return isolated_db


def _seed_weather_cache(city: str, lang: str, payload: dict) -> None:
    key = f"{city.strip().lower()}:{lang}"
    weather_mod._write_cached_weather(key, city.strip(), lang, payload)


# ---------------------------------------------------------------------------
# 1. Calendar CRUD, RFC-5545 .ics, Recurrence, Circular Occasions & Gift Linker
# ---------------------------------------------------------------------------

def test_calendar_crud_and_ics_roundtrip_edge_cases(client, auth, core_env):
    owner = "cal_user_1"
    # CRUD event
    r_add = client.post(
        f"/api/calendar/events?owner_id={owner}",
        headers=auth,
        json={
            "title": "Quartet Rehearsal",
            "location": "Studio B",
            "start_at": "2027-02-10T18:00:00+00:00",
            "end_at": "2027-02-10T20:00:00+00:00",
            "category": "music",
            "dress_code": "stage",
            "energy_cost": 3,
            "reminder_minutes": 45,
        },
    )
    assert r_add.status_code == 200, r_add.text
    ev_id = r_add.json()["event"]["id"]

    r_patch = client.patch(
        f"/api/calendar/events/{ev_id}?owner_id={owner}",
        headers=auth,
        json={"title": "Jazz Quartet Rehearsal"},
    )
    assert r_patch.status_code == 200
    assert r_patch.json()["event"]["title"] == "Jazz Quartet Rehearsal"

    # RFC-5545 import: folded lines, VALUE=DATE, TZID, missing UID synthesis & idempotent re-import
    ics_payload = (
        "BEGIN:VCALENDAR\r\n"
        "VERSION:2.0\r\n"
        "PRODID:-//Test//EN\r\n"
        "BEGIN:VEVENT\r\n"
        "UID:known-uid-1@test\r\n"
        "SUMMARY:Board Pitch Meeting\r\n"
        "DESCRIPTION:Line one\r\n"
        "  continued folded line\r\n"
        "DTSTART;TZID=Europe/Rome:20270212T093000\r\n"
        "DTEND;TZID=Europe/Rome:20270212T110000\r\n"
        "END:VEVENT\r\n"
        "BEGIN:VEVENT\r\n"
        "SUMMARY:All Day Retreat\r\n"
        "DTSTART;VALUE=DATE:20270214\r\n"
        "LOCATION:Dolomites\r\n"
        "END:VEVENT\r\n"
        "END:VCALENDAR\r\n"
    )
    r_imp1 = client.post(
        f"/api/calendar/ics/import?owner_id={owner}",
        headers=auth,
        json={"ics_text": ics_payload},
    )
    assert r_imp1.status_code == 200, r_imp1.text
    assert r_imp1.json()["created"] == 2

    # Idempotent re-import -> updates existing without duplicating missing-UID event
    r_imp2 = client.post(
        f"/api/calendar/ics/import?owner_id={owner}",
        headers=auth,
        json={"ics_text": ics_payload},
    )
    assert r_imp2.status_code == 200
    assert r_imp2.json()["created"] == 0
    assert r_imp2.json()["updated"] == 2

    events = client.get(f"/api/calendar/events?owner_id={owner}", headers=auth).json()["events"]
    assert len(events) == 3
    retreat = next(e for e in events if e["title"] == "All Day Retreat")
    assert retreat["all_day"] in (True, 1)
    assert retreat["uid"].endswith("@omniko.local")
    pitch = next(e for e in events if e["title"] == "Board Pitch Meeting")
    assert "continued folded line" in pitch["description"]

    # Export roundtrip
    r_exp = client.get(f"/api/calendar/ics/export?owner_id={owner}", headers=auth)
    assert r_exp.status_code == 200
    assert "text/calendar" in r_exp.headers["content-type"]
    assert "Jazz Quartet Rehearsal" in r_exp.text
    assert "Board Pitch Meeting" in r_exp.text

    # Delete event
    r_del = client.delete(f"/api/calendar/events/{ev_id}?owner_id={owner}", headers=auth)
    assert r_del.status_code == 200
    assert client.delete(f"/api/calendar/events/{ev_id}?owner_id={owner}", headers=auth).status_code == 404


def test_ics_caps_and_bounded_recurrence_and_circular_occasions(client, auth, core_env):
    owner = "cal_user_caps"

    # 1 MB cap -> 413
    oversized_ics = "BEGIN:VCALENDAR\r\n" + ("X" * (ics_codec.MAX_ICS_BYTES + 100)) + "\r\nEND:VCALENDAR"
    r_big = client.post(f"/api/calendar/ics/import?owner_id={owner}", headers=auth, json={"ics_text": oversized_ics})
    assert r_big.status_code == 413

    # > 2000 VEVENTs -> 400
    vevents = "".join(
        f"BEGIN:VEVENT\r\nUID:u{i}\r\nSUMMARY:E{i}\r\nDTSTART:20270101T100000Z\r\nEND:VEVENT\r\n"
        for i in range(ics_codec.MAX_ICS_VEVENTS + 5)
    )
    r_many = client.post(
        f"/api/calendar/ics/import?owner_id={owner}",
        headers=auth,
        json={"ics_text": f"BEGIN:VCALENDAR\r\n{vevents}END:VCALENDAR"},
    )
    assert r_many.status_code == 400

    # Bounded recurrence expansion capped at 366 occurrences/event
    client.post(
        f"/api/calendar/events?owner_id={owner}",
        headers=auth,
        json={
            "title": "Daily Stretch",
            "start_at": "2026-01-01T07:00:00+00:00",
            "recurrence": "daily",
            "category": "fitness",
        },
    )
    r_exp = client.get(
        f"/api/calendar/events?owner_id={owner}&start=2026-01-01&end=2027-12-31",
        headers=auth,
    )
    assert r_exp.status_code == 200
    assert len(r_exp.json()["events"]) == cal_service.MAX_RECURRENCE_OCCURRENCES

    # Circular MM-DD lookahead across Dec->Jan rollover & Feb 29 in non-leap year
    r_occ1 = client.post(
        f"/api/calendar/occasions?owner_id={owner}",
        headers=auth,
        json={
            "person_name": "Elena",
            "relationship": "partner",
            "occasion_type": "birthday",
            "month_day": "01-03",
            "lead_days": 14,
            "interests": ["espresso", "jazz"],
        },
    )
    assert r_occ1.status_code == 200
    occ_id = r_occ1.json()["occasion"]["id"]

    r_occ2 = client.post(
        f"/api/calendar/occasions?owner_id={owner}",
        headers=auth,
        json={
            "person_name": "Luca",
            "relationship": "friend",
            "occasion_type": "birthday",
            "month_day": "02-29",
            "lead_days": 14,
            "interests": ["trail running"],
        },
    )
    assert r_occ2.status_code == 200

    ov_dec = cal_service.get_overview(
        owner,
        occasion_days=14,
        reference_now=datetime(2026, 12, 28, 9, 0, tzinfo=timezone.utc),
    )
    assert any(o["person_name"] == "Elena" and o["days_until"] == 6 for o in ov_dec["upcoming_occasions"])

    ov_feb = cal_service.get_overview(
        owner,
        occasion_days=14,
        reference_now=datetime(2027, 2, 26, 9, 0, tzinfo=timezone.utc),
    )
    assert any(o["person_name"] == "Luca" and o["days_until"] == 2 for o in ov_feb["upcoming_occasions"])

    # Seed 550 memories directly in SQLite and assert Gift-Memory Linker < 50 ms
    now_iso = datetime.now(timezone.utc).isoformat()
    with database.get_connection() as conn:
        for i in range(550):
            content = (
                "Elena mentioned wanting a compact espresso grinder and rare jazz vinyl"
                if i == 25
                else f"Archival random memory note #{i}"
            )
            kw = "elena espresso jazz" if i == 25 else "archive"
            conn.execute(
                "INSERT INTO memories (category, content, keywords, importance, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                ("personal", content, kw, 3, now_iso, now_iso),
            )
        conn.commit()

    t0 = time.perf_counter()
    ov_gift = cal_service.get_overview(
        owner,
        occasion_days=14,
        reference_now=datetime(2026, 12, 28, 9, 0, tzinfo=timezone.utc),
    )
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    assert ov_gift["trace"]["latency_ms"] < 50.0
    assert elapsed_ms < 250.0
    elena_gift = next(g for g in ov_gift["gift_suggestions"] if g["person_name"] == "Elena")
    assert len(elena_gift["evidence"]) >= 1
    assert "espresso" in elena_gift["evidence"][0]["snippet"].lower()

    r_sg = client.post(
        f"/api/calendar/occasions/{occ_id}/suggest-gifts?owner_id={owner}",
        headers=auth,
        json={"lang": "en", "use_ai": True, "save": True},
    )
    assert r_sg.status_code == 200
    assert len(r_sg.json()["ideas"]) == 3


def test_year_9999_daily_recurrence_does_not_overflow(client, auth, core_env):
    owner = "cal_year9999"
    r_add = client.post(
        f"/api/calendar/events?owner_id={owner}",
        headers=auth,
        json={
            "title": "End of Millennium Check",
            "start_at": "9999-12-29T09:00:00+00:00",
            "recurrence": "daily",
            "category": "general",
        },
    )
    assert r_add.status_code == 200, r_add.text

    r_ov = client.get(
        f"/api/calendar/overview?owner_id={owner}&start=9999-12-29&end=9999-12-31",
        headers=auth,
    )
    assert r_ov.status_code == 200, r_ov.text
    events = r_ov.json()["events"]
    assert [e["occurrence_date"] for e in events] == ["9999-12-29", "9999-12-30", "9999-12-31"]


def test_cross_owner_memory_isolation_in_gift_linker(client, auth, core_env):
    # Bob has a private conversation and memory mentioning Elena's espresso interest
    now_iso = datetime.now(timezone.utc).isoformat()
    with database.get_connection() as conn:
        conn.execute(
            "INSERT INTO conversations (id, title, model, owner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
            ("conv-bob-1", "Bob Private Chat", "test-model", "bob", now_iso, now_iso),
        )
        conn.execute(
            "INSERT INTO memories (id, scope, category, content, keywords, importance, source_conv_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                "mem-bob-secret",
                "global",
                "personal",
                "SECRET_BOB_NOTE: Elena wants a La Marzocco espresso tamper",
                "elena espresso",
                5,
                "conv-bob-1",
                now_iso,
                now_iso,
            ),
        )
        conn.commit()

    # Alice has an upcoming occasion for Elena
    today = datetime.now(timezone.utc).date()
    r_occ = client.post(
        "/api/calendar/occasions?owner_id=alice",
        headers=auth,
        json={
            "person_name": "Elena",
            "relationship": "friend",
            "occasion_type": "birthday",
            "month_day": (today + timedelta(days=3)).strftime("%m-%d"),
            "lead_days": 14,
            "interests": ["espresso"],
        },
    )
    assert r_occ.status_code == 200
    occ_id = r_occ.json()["occasion"]["id"]

    r_ins = client.get("/api/hybrid/insights?owner_id=alice", headers=auth)
    assert r_ins.status_code == 200
    for link in r_ins.json()["gift_links"]["links"]:
        for ev in link.get("evidence", []):
            assert "SECRET_BOB_NOTE" not in ev.get("snippet", "")

    r_sg = client.post(
        f"/api/calendar/occasions/{occ_id}/suggest-gifts?owner_id=alice",
        headers=auth,
        json={"lang": "en", "use_ai": False, "save": False},
    )
    assert r_sg.status_code == 200
    for ev in r_sg.json().get("evidence", []):
        assert "SECRET_BOB_NOTE" not in ev.get("snippet", "")
    for idea in r_sg.json().get("ideas", []):
        assert "SECRET_BOB_NOTE" not in str(idea)


# ---------------------------------------------------------------------------
# 2. Smart Wardrobe CRUD, Photo Draft Confirmation, Outfit Scoring & Weather
# ---------------------------------------------------------------------------

def test_wardrobe_crud_photo_confirmation_outfit_scoring_and_weather_guards(client, auth, core_env, monkeypatch):
    owner = "wardrobe_user"

    # Photo import draft NEVER writes DB before confirm=True
    r_draft = client.post(
        f"/api/wardrobe/import/photo?owner_id={owner}",
        headers=auth,
        json={"hint": "Waterproof black running jacket", "filename": "shell.png", "lang": "en"},
    )
    assert r_draft.status_code == 200
    draft_body = r_draft.json()
    assert draft_body["needs_confirmation"] is True
    assert draft_body["draft"]["category"] == "outerwear"
    assert client.get(f"/api/wardrobe/items?owner_id={owner}", headers=auth).json()["items"] == []

    # Oversized image_data_url rejected with 400
    oversized_img = "data:image/png;base64," + ("X" * (orch.MAX_WARDROBE_IMAGE_CHARS + 5))
    r_big = client.post(
        f"/api/wardrobe/items?owner_id={owner}",
        headers=auth,
        json={"name": "Too Big", "image_data_url": oversized_img},
    )
    assert r_big.status_code == 400

    # confirm=False rejected with 400 and writes nothing
    r_unconf = client.post(
        f"/api/wardrobe/import/confirm?owner_id={owner}",
        headers=auth,
        json={"confirmed": False, "draft": draft_body["draft"]},
    )
    assert r_unconf.status_code == 400

    # confirm=True persists item
    r_conf = client.post(
        f"/api/wardrobe/import/confirm?owner_id={owner}",
        headers=auth,
        json={"confirmed": True, "draft": draft_body["draft"]},
    )
    assert r_conf.status_code == 200
    jacket_id = r_conf.json()["item"]["id"]

    # Add contrasting wardrobe pieces
    items_to_add = [
        {"name": "Tailored Wool Blazer", "category": "outerwear", "styles": ["formal", "smart_casual"], "warmth": 4, "waterproof": False},
        {"name": "Crisp White Dress Shirt", "category": "top", "styles": ["formal", "smart_casual"], "warmth": 2, "waterproof": False},
        {"name": "Dark Dress Trousers", "category": "bottom", "styles": ["formal", "smart_casual"], "warmth": 3, "waterproof": False},
        {"name": "Breathable Running Tee", "category": "activewear", "styles": ["sport"], "warmth": 1, "waterproof": False},
        {"name": "Trail Shoes", "category": "footwear", "styles": ["sport"], "warmth": 2, "waterproof": True},
        {"name": "Leather Derby Shoes", "category": "footwear", "styles": ["formal", "smart_casual"], "warmth": 2, "waterproof": False},
    ]
    created_ids = {}
    for item_payload in items_to_add:
        r_it = client.post(f"/api/wardrobe/items?owner_id={owner}", headers=auth, json=item_payload)
        assert r_it.status_code == 200
        created_ids[item_payload["name"]] = r_it.json()["item"]["id"]

    # Log wear -> increments wear_count & moves to laundry
    r_wear = client.post(
        f"/api/wardrobe/items/{jacket_id}/wear?owner_id={owner}",
        headers=auth,
        json={"clean_status": "laundry"},
    )
    assert r_wear.status_code == 200
    assert r_wear.json()["item"]["wear_count"] == 1
    assert r_wear.json()["item"]["clean_status"] == "laundry"

    # Weather guards: no_city, local_only without cache, local_only with cache
    http_calls = []
    monkeypatch.setattr(weather_mod, "_http_json", lambda url: http_calls.append(url) or {})
    assert weather_mod.get_weather_struct("")["reason"] == "no_city"
    assert weather_mod.get_weather_struct("Milan", local_only=True)["reason"] == "local_only"
    assert http_calls == []

    # Seed cold rainy weather cache for Milan and verify outfit scoring responds to weather + dress_code/profile
    _seed_weather_cache(
        "Milan",
        "en",
        {
            "available": True,
            "city": "Milan",
            "country": "Italy",
            "lang": "en",
            "temp_c": 6.0,
            "apparent_c": 4.0,
            "is_rain_likely": True,
            "is_cold": True,
            "is_hot": False,
            "precip_mm": 4.0,
            "summary_text": "Milan, Italy: moderate rain, 6.0°C",
            "fetched_at": datetime.now(timezone.utc).isoformat(),
        },
    )
    cached_w = weather_mod.get_weather_struct("Milan", local_only=True)
    assert cached_w["available"] is True and cached_w["cached"] is True

    # Formal calendar event today + entrepreneur profile -> formal/smart_casual items top ranked; laundry jacket excluded
    today_str = datetime.now(timezone.utc).date().isoformat()
    client.post(f"/api/profile/adaptive/preset/entrepreneur?owner_id={owner}", headers=auth)
    client.post(
        f"/api/calendar/events?owner_id={owner}",
        headers=auth,
        json={
            "title": "Investor Board Review",
            "start_at": f"{today_str}T14:00:00+00:00",
            "category": "formal",
            "dress_code": "formal",
        },
    )
    r_out_formal = client.get(
        f"/api/wardrobe/suggest-outfit?owner_id={owner}&date={today_str}&city=Milan",
        headers=auth,
    )
    assert r_out_formal.status_code == 200
    formal_top = r_out_formal.json()["outfits"][0]
    assert formal_top["occasion_label"] == "formal"
    assert jacket_id not in formal_top["item_ids"]
    assert created_ids["Tailored Wool Blazer"] in formal_top["item_ids"]

    # Sport occasion -> activewear outfit top ranked
    r_out_sport = client.get(
        f"/api/wardrobe/suggest-outfit?owner_id={owner}&date={today_str}&occasion=sport&city=Milan",
        headers=auth,
    )
    assert r_out_sport.status_code == 200
    sport_top = r_out_sport.json()["outfits"][0]
    assert sport_top["occasion_label"] == "sport"
    assert created_ids["Breathable Running Tee"] in sport_top["item_ids"]


# ---------------------------------------------------------------------------
# 3. Daily Journal, Indirect Signals, Concurrency & Auth Anti-Spoofing
# ---------------------------------------------------------------------------

def test_journal_indirect_signals_edit_preservation_delete_and_concurrency(client, auth, core_env):
    owner = "journal_user"
    today_str = datetime.now(timezone.utc).date().isoformat()

    # Ingest non-GPS indirect signals
    r_ing = client.post(
        f"/api/journal/signals/ingest?owner_id={owner}",
        headers=auth,
        json={
            "date": today_str,
            "sleep_min": 450,
            "sleep_efficiency": 92,
            "steps": 11200,
            "workout_min": 50,
            "resting_hr": 52,
            "hrv_ms": 68,
            "craft_minutes": 75,
        },
    )
    assert r_ing.status_code == 200
    assert r_ing.json()["indices"]["readiness_index"] > 70.0

    # Generate entry -> manual edit -> re-generate preserves edit unless overwrite=True
    r_gen = client.post(
        f"/api/journal/generate?owner_id={owner}&date={today_str}&lang=en",
        headers=auth,
        json={"use_ai": False},
    )
    assert r_gen.status_code == 200
    entry_id = r_gen.json()["entry"]["id"]

    r_edit = client.put(
        f"/api/journal/entries/{entry_id}?owner_id={owner}",
        headers=auth,
        json={"user_notes": "My private hand-written reflection", "mood_score": 5, "energy_score": 4},
    )
    assert r_edit.status_code == 200
    assert r_edit.json()["entry"]["user_edited"] is True

    r_regen_preserve = client.post(
        f"/api/journal/generate?owner_id={owner}&date={today_str}&lang=en",
        headers=auth,
        json={"use_ai": False, "overwrite": False},
    )
    assert r_regen_preserve.status_code == 200
    assert r_regen_preserve.json()["preserved_user_edited"] is True
    assert r_regen_preserve.json()["entry"]["user_notes"] == "My private hand-written reflection"

    r_regen_over = client.post(
        f"/api/journal/generate?owner_id={owner}&date={today_str}&lang=en",
        headers=auth,
        json={"use_ai": False, "overwrite": True},
    )
    assert r_regen_over.status_code == 200
    assert r_regen_over.json()["preserved_user_edited"] is False

    # Concurrent upsert idempotency on same (owner, date)
    def _concurrent_ingest(step_offset: int) -> int:
        resp = client.post(
            f"/api/journal/signals/ingest?owner_id={owner}",
            headers=auth,
            json={"date": today_str, "steps": 11200 + step_offset},
        )
        return resp.status_code

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        codes = list(pool.map(_concurrent_ingest, range(6)))
    assert all(c == 200 for c in codes)

    # Delete entry
    r_del = client.delete(f"/api/journal/entries/{entry_id}?owner_id={owner}", headers=auth)
    assert r_del.status_code == 200
    ov = client.get(f"/api/journal/overview?owner_id={owner}", headers=auth).json()
    assert all(e["id"] != entry_id for e in ov["entries"])


def test_session_auth_anti_spoofing_across_all_pillar_routers(client, auth, isolated_db, monkeypatch):
    fake_teams = SimpleNamespace(
        resolve_request_user=lambda tok: ("alice", None) if tok == "tok-alice" else ("", "missing_or_invalid"),
    )
    monkeypatch.setattr("pro_bridge.optional_import", lambda name: fake_teams if name == "teams_manager" else None)

    endpoints = [
        ("GET", "/api/calendar/overview"),
        ("GET", "/api/wardrobe/overview"),
        ("GET", "/api/journal/overview"),
        ("GET", "/api/briefing/today"),
        ("GET", "/api/profile/adaptive"),
        ("GET", "/api/hybrid/insights"),
    ]
    for method, path in endpoints:
        r_401 = client.request(method, path, headers=auth)
        assert r_401.status_code == 401, f"{path} expected 401, got {r_401.status_code}"

        r_403 = client.request(
            method,
            f"{path}?owner_id=bob",
            headers={**auth, "X-Omniko-Session": "tok-alice"},
        )
        assert r_403.status_code == 403, f"{path} expected 403, got {r_403.status_code}"

        r_200 = client.request(
            method,
            path,
            headers={**auth, "X-Omniko-Session": "tok-alice"},
        )
        assert r_200.status_code == 200, f"{path} expected 200, got {r_200.status_code}: {r_200.text}"


# ---------------------------------------------------------------------------
# 4. Morning Briefing Across Profiles, Wake-Check Idempotency & Local TTS Fallback
# ---------------------------------------------------------------------------

def test_morning_briefing_profiles_wake_check_and_local_tts_fallback(client, auth, core_env, monkeypatch):
    briefings = {}
    for preset in ("athlete", "musician", "entrepreneur"):
        owner = f"brief_{preset}"
        client.post(f"/api/profile/adaptive/preset/{preset}?owner_id={owner}", headers=auth)
        r_gen = client.post(
            f"/api/briefing/generate?owner_id={owner}&force=true&lang=en",
            headers=auth,
            json={"use_ai": False},
        )
        assert r_gen.status_code == 200, r_gen.text
        briefings[preset] = r_gen.json()["briefing"]

    # Custom multi-role profile
    custom_owner = "brief_custom"
    client.put(
        f"/api/profile/adaptive?owner_id={custom_owner}",
        headers=auth,
        json={
            "archetype": "custom",
            "local_only": True,
            "roles": [
                {"id": "trail", "label": "Trail Runner", "category": "fitness", "priority_weight": 1.5},
                {"id": "jazz", "label": "Jazz Guitarist", "category": "music", "priority_weight": 1.4},
            ],
        },
    )
    r_cus = client.post(
        f"/api/briefing/generate?owner_id={custom_owner}&force=true&lang=en",
        headers=auth,
        json={"use_ai": False},
    )
    assert r_cus.status_code == 200
    briefings["custom"] = r_cus.json()["briefing"]

    assert briefings["athlete"]["tone"] == "coach_energetic"
    assert briefings["musician"]["tone"] == "creative_warm"
    assert briefings["entrepreneur"]["tone"] == "executive_crisp"
    assert len({b["text_md"] for b in briefings.values()}) == 4
    assert len({b["spoken_script"] for b in briefings.values()}) == 4

    # Wake-check idempotency
    wake_owner = "brief_wake"
    client.put(
        f"/api/profile/adaptive?owner_id={wake_owner}",
        headers=auth,
        json={"preferences": {"briefing_time": "07:30", "wake_briefing_enabled": True}},
    )
    r_before = client.post(
        f"/api/briefing/wake-check?owner_id={wake_owner}",
        headers=auth,
        json={"local_hhmm": "06:15", "force_window": False},
    )
    assert r_before.status_code == 200
    assert r_before.json()["due"] is False
    assert r_before.json()["reason"] == "before_wake_window"

    # Concurrent wake-check during wake window -> creates once cleanly, returns due=True
    def _call_wake(_):
        return client.post(
            f"/api/briefing/wake-check?owner_id={wake_owner}",
            headers=auth,
            json={"local_hhmm": "08:00", "force_window": False},
        )

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        resps = list(pool.map(_call_wake, range(4)))
    assert all(r.status_code == 200 and r.json()["due"] is True for r in resps)
    bid = resps[0].json()["briefing"]["id"]
    assert all(r.json()["briefing"]["id"] == bid for r in resps)

    # Acknowledge -> subsequent wake-check returns due=False
    r_ack = client.post(f"/api/briefing/{bid}/ack?owner_id={wake_owner}", headers=auth, json={"channel": "app"})
    assert r_ack.status_code == 200
    r_after = client.post(
        f"/api/briefing/wake-check?owner_id={wake_owner}",
        headers=auth,
        json={"local_hhmm": "09:00", "force_window": True},
    )
    assert r_after.status_code == 200
    assert r_after.json()["due"] is False
    assert r_after.json()["reason"] == "already_acknowledged"

    # Local TTS auto-fallback when local_only=True & voice="edge:*"
    edge_calls = []
    monkeypatch.setattr(voice_engine, "_pick_local_briefing_candidates", lambda lang: [])
    monkeypatch.setattr(
        voice_engine,
        "synthesize_speech",
        lambda *a, **kw: edge_calls.append(kw.get("voice")) or b"RIFFfake",
    )
    custom_bid = briefings["custom"]["id"]
    r_speak_none = client.post(
        f"/api/briefing/{custom_bid}/speak?owner_id={custom_owner}",
        headers=auth,
        json={"voice": "edge:it-IT-IsabellaNeural", "language": "en"},
    )
    assert r_speak_none.status_code == 200
    assert r_speak_none.json()["ok"] is False
    assert r_speak_none.json()["reason"] == "audio_unavailable_local_only"
    assert edge_calls == []

    # When a local piper voice is available, edge:* auto-falls back to piper:*
    monkeypatch.setattr(voice_engine, "_pick_local_briefing_candidates", lambda lang: ["piper:en_US-lessac-medium"])
    r_speak_local = client.post(
        f"/api/briefing/{custom_bid}/speak?owner_id={custom_owner}",
        headers=auth,
        json={"voice": "edge:it-IT-IsabellaNeural", "language": "en"},
    )
    assert r_speak_local.status_code == 200
    speak_body = r_speak_local.json()
    assert speak_body["ok"] is True
    assert speak_body["voice_used"] == "piper:en_US-lessac-medium"
    assert speak_body["wav_b64"]
    assert edge_calls == ["piper:en_US-lessac-medium"]


# ---------------------------------------------------------------------------
# 5. Open-Core Isolation (`OMNILOCAL_DISABLE_PRO=1`)
# ---------------------------------------------------------------------------

def test_opencore_boots_and_serves_all_six_core_routers_when_pro_disabled(tmp_path):
    backend_dir = Path(__file__).resolve().parents[1]
    temp_db = tmp_path / "opencore_isolation.db"
    env = dict(os.environ)
    env["OMNILOCAL_DISABLE_PRO"] = "1"
    env.setdefault("OMNILOCAL_API_TOKEN", "test-token-123")
    token = env["OMNILOCAL_API_TOKEN"]

    script = f"""
from pathlib import Path
import database, pro_bridge, main
database.DB_PATH = Path({str(temp_db)!r})
database.init_db()
assert pro_bridge.is_pro_available() is False
from fastapi.testclient import TestClient
c = TestClient(main.app)
hdr = {{"Authorization": "Bearer " + {token!r}}}
st = c.get("/api/status")
assert st.status_code == 200 and st.json()["pro"]["pro_available"] is False
for ep in (
    "/api/profile/adaptive",
    "/api/hybrid/insights",
    "/api/calendar/overview",
    "/api/wardrobe/overview",
    "/api/journal/overview",
    "/api/briefing/today",
):
    r = c.get(ep, headers=hdr)
    assert r.status_code == 200, f"{{ep}} -> {{r.status_code}}: {{r.text}}"
print("OPENCORE_SIX_ROUTERS_OK")
"""
    proc = subprocess.run(
        [sys.executable, "-c", script],
        cwd=str(backend_dir),
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert proc.returncode == 0, f"stderr:\n{proc.stderr}\nstdout:\n{proc.stdout}"
    assert "OPENCORE_SIX_ROUTERS_OK" in proc.stdout
