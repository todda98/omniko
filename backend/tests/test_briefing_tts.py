"""Unit and integration tests for R2 — Daily Briefing TTS Speech Normalization."""
from __future__ import annotations

from datetime import datetime, timezone

import pytest

import database
import voice_engine
from features.briefing import repository as briefing_repo
from features.briefing.speech_formatter import format_briefing_for_speech
from hybrid_engine import orchestrator as orch

FORBIDDEN_SPEECH_CHARS = ("_", "*", "#", "`", "---", "[", "]", "|", "·", "~")


@pytest.fixture()
def isolated_db(tmp_path, monkeypatch):
    db_file = tmp_path / "briefing_tts_test.db"
    monkeypatch.setattr(database, "DB_PATH", db_file)
    database.init_db()
    return db_file


def _assert_clean_speech(text: str) -> None:
    assert text.strip()
    for ch in FORBIDDEN_SPEECH_CHARS:
        assert ch not in text, f"Found forbidden formatting token {ch!r} in: {text!r}"
    assert "morning_deep_work" not in text
    assert "active_block_then_light_admin" not in text
    assert "low_friction_maintenance" not in text
    assert "https://" not in text
    assert "http://" not in text


def test_format_briefing_for_speech_en_strips_symbols_and_adds_natural_pauses():
    raw = (
        "## Morning Briefing · 07:30 — Executive\n\n"
        "Good morning — check [your agenda](https://omniko.local/agenda?id=1_2) "
        "and `my_custom_flag` at 18.5°C.\n\n"
        "### Energy & Readiness\n"
        "- **Envelope:** 60/100 · **Readiness:** 65/100 | **Temp:** -5°C\n"
        "- *Strategy:* low-friction approach for `morning_deep_work`\n\n"
        "### Preparation Steps\n"
        "- [high] Bring waterproof jacket\n"
        "- [medium] Pack charger\n"
        "- [low] Review notes\n\n"
        "### Top Priorities\n"
        "1. Finish **quarterly_report** draft\n"
        "2) Call _Elena_ about espresso\n\n"
        "```python\nprint('debug_only')\n```\n\n"
        "---\n"
        "Closing window: active_block_then_light_admin & low_friction_maintenance · https://example.com/brief 🌤️🔥"
    )
    out = format_briefing_for_speech(raw, "en")
    _assert_clean_speech(out)

    # Preserved natural metrics, times, temperatures, and hyphenated compound words
    assert "07:30" in out
    assert "18.5°C" in out
    assert "60/100" in out
    assert "65/100" in out
    assert "-5°C" in out
    assert "low-friction" in out

    # Known enums & priority tags normalized in EN
    assert "morning deep work" in out
    assert "active focus block followed by light admin" in out
    assert "low-friction maintenance" in out
    assert "High priority:" in out
    assert "Medium priority:" in out
    assert "Low priority:" in out
    assert "Code block omitted." in out
    assert "my custom flag" in out
    assert "quarterly report" in out
    assert "your agenda" in out
    assert "link" in out

    # Headings and lists get natural pause punctuation
    assert "Morning Briefing, 07:30, Executive." in out
    assert "Energy and Readiness." in out
    assert "Preparation Steps." in out
    assert "1, Finish quarterly report draft." in out
    assert "2, Call Elena about espresso." in out

    # Idempotency
    assert format_briefing_for_speech(out, "en") == out


def test_format_briefing_for_speech_it_normalizes_enums_lists_and_punctuation():
    raw = (
        "## Briefing Mattutino · 07:30 — Strategia\n\n"
        "### Energia & Prontezza\n"
        "- **Envelope:** 72/100 · **Prontezza:** 80/100 · 18.5°C\n"
        "- [high] Verifica `piano_giornaliero`\n"
        "- [medium] Controlla [Agenda](https://omniko.local/cal)\n"
        "- [low] Leggi note su _smart_casual_\n\n"
        "1. Sessione **morning_deep_work**\n"
        "2) Poi active_block_then_light_admin\n\n"
        "```bash\necho test_code\n```\n"
        "---\n"
        "Stato: on_track | Ripresa: warming_up | Attenzione: drifting | Pausa: resting"
    )
    out = format_briefing_for_speech(raw, "it")
    _assert_clean_speech(out)

    assert "07:30" in out
    assert "72/100" in out
    assert "18.5°C" in out
    assert "Energia e Prontezza." in out
    assert "Priorità alta:" in out
    assert "Priorità media:" in out
    assert "Priorità bassa:" in out
    assert "Blocco di codice omesso." in out
    assert "lavoro concentrato al mattino" in out
    assert "blocco attivo seguito da attività leggere" in out
    assert "piano giornaliero" in out
    assert "smart casual" in out
    assert "in linea" in out
    assert "in ripresa" in out
    assert "da riprendere" in out
    assert "a riposo" in out
    assert "1, Sessione lavoro concentrato al mattino." in out
    assert "2, Poi blocco attivo seguito da attività leggere." in out

    # Idempotency
    assert format_briefing_for_speech(out, "it") == out


def test_format_briefing_for_speech_empty_and_whitespace():
    assert format_briefing_for_speech("", "en") == ""
    assert format_briefing_for_speech("   \n\t  ", "it") == ""


@pytest.mark.parametrize("lang", ["en", "it"])
def test_format_briefing_for_speech_punctuation_only_parens_and_inline_separators(lang: str):
    for sample in (
        "Check (---) and ( · ) at 07:30",
        "A | --- | B --- | --- C",
        "| Col1 | Col2 |\n| --- | --- |\n| val_1 | val_2 |",
    ):
        pass1 = format_briefing_for_speech(sample, lang)
        pass2 = format_briefing_for_speech(pass1, lang)
        assert ".." not in pass1
        assert "(," not in pass1
        assert not pass1.endswith(",")
        assert pass1 == pass2
    assert format_briefing_for_speech("Check (---) and ( · ) at 07:30", lang) == "Check and at 07:30"


@pytest.mark.parametrize("lang", ["en", "it"])
def test_api_briefing_generate_and_speak_normalizes_tts_text(client, auth, isolated_db, monkeypatch, lang):
    monkeypatch.setattr("pro_bridge.optional_import", lambda name: None)
    monkeypatch.setattr(orch.llama_manager, "check_health", lambda: False)

    captured = []

    def _fake_synth(text: str, **kwargs):
        captured.append({"text": text, "language": kwargs.get("language"), "voice": kwargs.get("voice")})
        return b"RIFFfakewavbytes"

    monkeypatch.setattr(voice_engine, "synthesize_speech", _fake_synth)

    owner = f"tts_api_{lang}"
    r_gen = client.post(
        f"/api/briefing/generate?owner_id={owner}&force=true&lang={lang}",
        headers=auth,
        json={"use_ai": False},
    )
    assert r_gen.status_code == 200, r_gen.text
    briefing = r_gen.json()["briefing"]
    _assert_clean_speech(briefing["spoken_script"])

    r_speak = client.post(
        f"/api/briefing/{briefing['id']}/speak?owner_id={owner}",
        headers=auth,
        json={"language": lang},
    )
    assert r_speak.status_code == 200, r_speak.text
    assert r_speak.json()["ok"] is True
    assert len(captured) == 1
    _assert_clean_speech(captured[0]["text"])


def test_api_briefing_cached_dirty_row_and_ai_polish_are_normalized(client, auth, isolated_db, monkeypatch):
    monkeypatch.setattr("pro_bridge.optional_import", lambda name: None)

    async def _dirty_polish(base_briefing, **kwargs):
        return {
            "text_md": "## Morning\n- **Focus:** `morning_deep_work`\n---\nDone",
            "spoken_script": "### Morning\n- [high] **Focus** on `morning_deep_work` — 07:30 · 18.5°C\n---",
            "ai_augmented": True,
            "model_used": "mock-llm",
            "trace": {"engine_mode": "hybrid", "ai_augmented": True, "deterministic_factors": [], "confidence": 0.9, "latency_ms": 1.0},
        }

    monkeypatch.setattr(orch, "polish_briefing_prose", _dirty_polish)

    captured = []
    monkeypatch.setattr(
        voice_engine,
        "synthesize_speech",
        lambda text, **kw: captured.append(text) or b"RIFFfakewav",
    )

    owner = "tts_dirty_cache"
    r_gen = client.post(
        f"/api/briefing/generate?owner_id={owner}&force=true&lang=en",
        headers=auth,
        json={"use_ai": True},
    )
    assert r_gen.status_code == 200, r_gen.text
    b_gen = r_gen.json()["briefing"]
    _assert_clean_speech(b_gen["spoken_script"])
    assert "High priority: Focus on morning deep work, 07:30, 18.5°C." in b_gen["spoken_script"]

    # Simulate legacy cached SQLite row containing raw markdown & snake_case
    today_str = datetime.now(timezone.utc).date().isoformat()
    legacy_bid = b_gen["id"]
    with database.get_connection() as conn:
        conn.execute(
            "UPDATE morning_briefings SET date = ?, spoken_script = ? WHERE id = ?",
            (
                today_str,
                "### Legacy Cached\n- *Run* `morning_deep_work` · 60/100\n---",
                legacy_bid,
            ),
        )
        conn.commit()

    # Cached read normalizes spoken_script
    r_today = client.get(f"/api/briefing/today?owner_id={owner}&lang=en", headers=auth)
    assert r_today.status_code == 200
    _assert_clean_speech(r_today.json()["briefing"]["spoken_script"])

    # Speak endpoint normalizes before calling synthesize_speech
    r_speak = client.post(
        f"/api/briefing/{legacy_bid}/speak?owner_id={owner}",
        headers=auth,
        json={"language": "en"},
    )
    assert r_speak.status_code == 200
    assert r_speak.json()["ok"] is True
    assert len(captured) == 1
    _assert_clean_speech(captured[0])
    assert "morning deep work" in captured[0]

    # Direct voice_engine.synthesize_briefing_audio call also normalizes
    captured.clear()
    direct_res = voice_engine.synthesize_briefing_audio(
        "## Direct Call\n- [high] Check `active_block_then_light_admin` --- 18.5°C",
        language="en",
    )
    assert direct_res["ok"] is True
    assert len(captured) == 1
    _assert_clean_speech(captured[0])
    assert "active focus block followed by light admin" in captured[0]
