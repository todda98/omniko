"""SQLite persistence for Morning Briefings (`morning_briefings`)."""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import database


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _ensure_table(conn: Any) -> None:
    conn.execute(
        """CREATE TABLE IF NOT EXISTS morning_briefings (
            id TEXT PRIMARY KEY,
            owner_id TEXT NOT NULL DEFAULT 'default',
            date TEXT NOT NULL,
            profile_archetype TEXT NOT NULL DEFAULT 'balanced',
            tone TEXT NOT NULL DEFAULT 'neutral',
            text_md TEXT NOT NULL,
            spoken_script TEXT NOT NULL,
            payload_json TEXT NOT NULL DEFAULT '{}',
            tts_voice TEXT NOT NULL DEFAULT '',
            audio_b64_cached INTEGER NOT NULL DEFAULT 0,
            delivered_via_json TEXT NOT NULL DEFAULT '[]',
            acknowledged_at TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        )"""
    )
    conn.execute(
        """CREATE UNIQUE INDEX IF NOT EXISTS idx_briefing_owner_date
        ON morning_briefings(owner_id, date)"""
    )


def _json_load(raw: Any, fallback: Any) -> Any:
    if isinstance(raw, type(fallback)):
        return raw
    if not raw:
        return fallback
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, type(fallback)) else fallback
    except Exception:
        return fallback


def _hydrate(row: Any) -> Dict[str, Any]:
    d = dict(row)
    d["payload"] = _json_load(d.pop("payload_json", "{}"), {})
    d["delivered_via"] = _json_load(d.pop("delivered_via_json", "[]"), [])
    d["audio_b64_cached"] = bool(d.get("audio_b64_cached"))
    return d


def get_briefing_by_date(owner_id: str, date_str: str) -> Optional[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    with database.get_connection() as conn:
        _ensure_table(conn)
        row = conn.execute(
            "SELECT * FROM morning_briefings WHERE owner_id = ? AND date = ?",
            (clean_owner, date_str[:10]),
        ).fetchone()
        return _hydrate(row) if row else None


def get_briefing_by_id(owner_id: str, briefing_id: str) -> Optional[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    with database.get_connection() as conn:
        _ensure_table(conn)
        row = conn.execute(
            "SELECT * FROM morning_briefings WHERE id = ? AND owner_id = ?",
            (briefing_id, clean_owner),
        ).fetchone()
        return _hydrate(row) if row else None


def list_briefings(owner_id: str, limit: int = 14) -> List[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    cap = max(1, min(int(limit or 14), 90))
    with database.get_connection() as conn:
        _ensure_table(conn)
        rows = conn.execute(
            "SELECT * FROM morning_briefings WHERE owner_id = ? ORDER BY date DESC LIMIT ?",
            (clean_owner, cap),
        ).fetchall()
        return [_hydrate(r) for r in rows]


def upsert_briefing(owner_id: str, date_str: str, data: Dict[str, Any]) -> Dict[str, Any]:
    """Atomically upsert today's morning briefing (`ON CONFLICT(owner_id, date) DO UPDATE`)."""
    clean_owner = (owner_id or "default").strip() or "default"
    d_str = date_str[:10]
    bid = f"brf_{uuid.uuid4().hex[:12]}"
    now = _now_iso()
    payload_json = json.dumps(data.get("payload") or {}, ensure_ascii=False)
    delivered_json = json.dumps(data.get("delivered_via") or [], ensure_ascii=False)

    with database.get_connection() as conn:
        _ensure_table(conn)
        conn.execute(
            """INSERT INTO morning_briefings (
                id, owner_id, date, profile_archetype, tone, text_md, spoken_script,
                payload_json, tts_voice, audio_b64_cached, delivered_via_json,
                acknowledged_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)
            ON CONFLICT(owner_id, date) DO UPDATE SET
                profile_archetype = excluded.profile_archetype,
                tone = excluded.tone,
                text_md = excluded.text_md,
                spoken_script = excluded.spoken_script,
                payload_json = excluded.payload_json,
                tts_voice = CASE
                    WHEN excluded.tts_voice != '' THEN excluded.tts_voice
                    ELSE morning_briefings.tts_voice
                END,
                audio_b64_cached = CASE
                    WHEN excluded.audio_b64_cached = 1 THEN 1
                    ELSE morning_briefings.audio_b64_cached
                END""",
            (
                bid,
                clean_owner,
                d_str,
                str(data.get("profile_archetype") or "balanced")[:64],
                str(data.get("tone") or "neutral")[:64],
                str(data.get("text_md") or ""),
                str(data.get("spoken_script") or ""),
                payload_json,
                str(data.get("tts_voice") or "")[:120],
                1 if data.get("audio_b64_cached") else 0,
                delivered_json,
                now,
            ),
        )
        conn.commit()
        row = conn.execute(
            "SELECT * FROM morning_briefings WHERE owner_id = ? AND date = ?",
            (clean_owner, d_str),
        ).fetchone()
        return _hydrate(row)


def insert_briefing_if_absent(owner_id: str, date_str: str, data: Dict[str, Any]) -> Tuple[Dict[str, Any], bool]:
    """Concurrency-safe atomic insert (`ON CONFLICT(owner_id, date) DO NOTHING`)."""
    clean_owner = (owner_id or "default").strip() or "default"
    d_str = date_str[:10]
    bid = f"brf_{uuid.uuid4().hex[:12]}"
    now = _now_iso()
    payload_json = json.dumps(data.get("payload") or {}, ensure_ascii=False)
    delivered_json = json.dumps(data.get("delivered_via") or [], ensure_ascii=False)

    with database.get_connection() as conn:
        _ensure_table(conn)
        cur = conn.execute(
            """INSERT INTO morning_briefings (
                id, owner_id, date, profile_archetype, tone, text_md, spoken_script,
                payload_json, tts_voice, audio_b64_cached, delivered_via_json,
                acknowledged_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)
            ON CONFLICT(owner_id, date) DO NOTHING""",
            (
                bid,
                clean_owner,
                d_str,
                str(data.get("profile_archetype") or "balanced")[:64],
                str(data.get("tone") or "neutral")[:64],
                str(data.get("text_md") or ""),
                str(data.get("spoken_script") or ""),
                payload_json,
                str(data.get("tts_voice") or "")[:120],
                1 if data.get("audio_b64_cached") else 0,
                delivered_json,
                now,
            ),
        )
        conn.commit()
        created = cur.rowcount > 0
        row = conn.execute(
            "SELECT * FROM morning_briefings WHERE owner_id = ? AND date = ?",
            (clean_owner, d_str),
        ).fetchone()
        return _hydrate(row), created


def acknowledge_briefing(
    owner_id: str,
    briefing_id: str,
    *,
    channel: str = "app",
) -> Optional[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    existing = get_briefing_by_id(clean_owner, briefing_id)
    if not existing:
        return None
    delivered = list(existing.get("delivered_via") or [])
    ch = (channel or "app").strip()[:40] or "app"
    if ch not in delivered:
        delivered.append(ch)
    ack_ts = existing.get("acknowledged_at") or _now_iso()
    with database.get_connection() as conn:
        _ensure_table(conn)
        conn.execute(
            """UPDATE morning_briefings
            SET acknowledged_at = ?, delivered_via_json = ?
            WHERE id = ? AND owner_id = ?""",
            (ack_ts, json.dumps(delivered, ensure_ascii=False), briefing_id, clean_owner),
        )
        conn.commit()
    return get_briefing_by_id(clean_owner, briefing_id)


def update_tts_meta(
    owner_id: str,
    briefing_id: str,
    *,
    tts_voice: str,
    audio_cached: bool = True,
    channel: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    existing = get_briefing_by_id(clean_owner, briefing_id)
    if not existing:
        return None
    delivered = list(existing.get("delivered_via") or [])
    if channel and channel not in delivered:
        delivered.append(channel)
    with database.get_connection() as conn:
        _ensure_table(conn)
        conn.execute(
            """UPDATE morning_briefings
            SET tts_voice = ?, audio_b64_cached = ?, delivered_via_json = ?
            WHERE id = ? AND owner_id = ?""",
            (
                (tts_voice or "")[:120],
                1 if audio_cached else 0,
                json.dumps(delivered, ensure_ascii=False),
                briefing_id,
                clean_owner,
            ),
        )
        conn.commit()
    return get_briefing_by_id(clean_owner, briefing_id)
