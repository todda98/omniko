"""SQLite persistence for Indirect Signal Snapshots and Daily Journal Entries."""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import database


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _ensure_tables(conn: Any) -> None:
    conn.execute(
        """CREATE TABLE IF NOT EXISTS indirect_signal_snapshots (
            id TEXT PRIMARY KEY,
            owner_id TEXT NOT NULL DEFAULT 'default',
            date TEXT NOT NULL,
            sleep_min REAL,
            sleep_efficiency REAL,
            steps INTEGER,
            active_kcal REAL,
            workout_min REAL,
            resting_hr REAL,
            hrv_ms REAL,
            calendar_events_count INTEGER NOT NULL DEFAULT 0,
            calendar_busy_min INTEGER NOT NULL DEFAULT 0,
            app_turns_count INTEGER NOT NULL DEFAULT 0,
            craft_minutes REAL NOT NULL DEFAULT 0,
            rhythm_index REAL NOT NULL DEFAULT 0,
            readiness_index REAL NOT NULL DEFAULT 0,
            load_index REAL NOT NULL DEFAULT 0,
            signals_json TEXT NOT NULL DEFAULT '{}',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )"""
    )
    conn.execute(
        """CREATE UNIQUE INDEX IF NOT EXISTS idx_signals_owner_date
        ON indirect_signal_snapshots(owner_id, date)"""
    )
    conn.execute(
        """CREATE TABLE IF NOT EXISTS daily_journal_entries (
            id TEXT PRIMARY KEY,
            owner_id TEXT NOT NULL DEFAULT 'default',
            date TEXT NOT NULL,
            title TEXT NOT NULL DEFAULT '',
            summary_md TEXT NOT NULL DEFAULT '',
            user_notes TEXT NOT NULL DEFAULT '',
            mood_score INTEGER,
            energy_score INTEGER,
            tags_json TEXT NOT NULL DEFAULT '[]',
            signals_snapshot_id TEXT NOT NULL DEFAULT '',
            generation_mode TEXT NOT NULL DEFAULT 'deterministic',
            user_edited INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )"""
    )
    conn.execute(
        """CREATE UNIQUE INDEX IF NOT EXISTS idx_journal_owner_date
        ON daily_journal_entries(owner_id, date)"""
    )
    conn.execute(
        """CREATE TABLE IF NOT EXISTS journal_notes (
            id TEXT PRIMARY KEY,
            owner_id TEXT NOT NULL DEFAULT 'default',
            kind TEXT NOT NULL DEFAULT 'idea',
            title TEXT NOT NULL DEFAULT '',
            content TEXT NOT NULL DEFAULT '',
            tags_json TEXT NOT NULL DEFAULT '[]',
            pinned INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )"""
    )


def _json_load(raw: Any, default: Any) -> Any:
    if isinstance(raw, type(default)):
        return raw
    if not raw:
        return default
    try:
        val = json.loads(raw)
        return val if isinstance(val, type(default)) else default
    except Exception:
        return default


def _hydrate_snapshot(row: Any) -> Dict[str, Any]:
    d = dict(row)
    d["signals"] = _json_load(d.pop("signals_json", "{}"), {})
    return d


def _hydrate_entry(row: Any) -> Dict[str, Any]:
    d = dict(row)
    d["tags"] = _json_load(d.pop("tags_json", "[]"), [])
    d["user_edited"] = bool(d.get("user_edited"))
    return d


# ---------------------------------------------------------------------------
# Indirect Signal Snapshots
# ---------------------------------------------------------------------------

def get_snapshot(owner_id: str, date_str: str) -> Optional[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    with database.get_connection() as conn:
        _ensure_tables(conn)
        row = conn.execute(
            "SELECT * FROM indirect_signal_snapshots WHERE owner_id = ? AND date = ?",
            (clean_owner, date_str[:10]),
        ).fetchone()
        return _hydrate_snapshot(row) if row else None


def list_snapshots(owner_id: str, days: int = 14) -> List[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    cap = max(1, min(int(days or 14), 90))
    since = (datetime.now(timezone.utc).date() - timedelta(days=cap - 1)).isoformat()
    with database.get_connection() as conn:
        _ensure_tables(conn)
        rows = conn.execute(
            "SELECT * FROM indirect_signal_snapshots WHERE owner_id = ? AND date >= ? ORDER BY date DESC",
            (clean_owner, since),
        ).fetchall()
        return [_hydrate_snapshot(r) for r in rows]


def upsert_snapshot(owner_id: str, date_str: str, data: Dict[str, Any]) -> Dict[str, Any]:
    clean_owner = (owner_id or "default").strip() or "default"
    d_str = date_str[:10]
    sid = f"sig_{uuid.uuid4().hex[:12]}"
    now = _now_iso()
    signals_json = json.dumps(data.get("signals") or {}, ensure_ascii=False)
    with database.get_connection() as conn:
        _ensure_tables(conn)
        conn.execute(
            """INSERT INTO indirect_signal_snapshots (
                id, owner_id, date, sleep_min, sleep_efficiency, steps, active_kcal,
                workout_min, resting_hr, hrv_ms, calendar_events_count, calendar_busy_min,
                app_turns_count, craft_minutes, rhythm_index, readiness_index, load_index,
                signals_json, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(owner_id, date) DO UPDATE SET
                sleep_min = COALESCE(excluded.sleep_min, indirect_signal_snapshots.sleep_min),
                sleep_efficiency = COALESCE(excluded.sleep_efficiency, indirect_signal_snapshots.sleep_efficiency),
                steps = COALESCE(excluded.steps, indirect_signal_snapshots.steps),
                active_kcal = COALESCE(excluded.active_kcal, indirect_signal_snapshots.active_kcal),
                workout_min = COALESCE(excluded.workout_min, indirect_signal_snapshots.workout_min),
                resting_hr = COALESCE(excluded.resting_hr, indirect_signal_snapshots.resting_hr),
                hrv_ms = COALESCE(excluded.hrv_ms, indirect_signal_snapshots.hrv_ms),
                calendar_events_count = excluded.calendar_events_count,
                calendar_busy_min = excluded.calendar_busy_min,
                app_turns_count = excluded.app_turns_count,
                craft_minutes = excluded.craft_minutes,
                rhythm_index = excluded.rhythm_index,
                readiness_index = excluded.readiness_index,
                load_index = excluded.load_index,
                signals_json = excluded.signals_json,
                updated_at = excluded.updated_at""",
            (
                sid,
                clean_owner,
                d_str,
                data.get("sleep_min"),
                data.get("sleep_efficiency"),
                data.get("steps"),
                data.get("active_kcal"),
                data.get("workout_min"),
                data.get("resting_hr"),
                data.get("hrv_ms"),
                int(data.get("calendar_events_count") or 0),
                int(data.get("calendar_busy_min") or 0),
                int(data.get("app_turns_count") or 0),
                float(data.get("craft_minutes") or 0.0),
                float(data.get("rhythm_index") or 0.0),
                float(data.get("readiness_index") or 0.0),
                float(data.get("load_index") or 0.0),
                signals_json,
                now,
                now,
            ),
        )
        conn.commit()
        row = conn.execute(
            "SELECT * FROM indirect_signal_snapshots WHERE owner_id = ? AND date = ?",
            (clean_owner, d_str),
        ).fetchone()
        return _hydrate_snapshot(row)


# ---------------------------------------------------------------------------
# Daily Journal Entries
# ---------------------------------------------------------------------------

def list_entries(owner_id: str, days: int = 14) -> List[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    cap = max(1, min(int(days or 14), 365))
    since = (datetime.now(timezone.utc).date() - timedelta(days=cap - 1)).isoformat()
    with database.get_connection() as conn:
        _ensure_tables(conn)
        rows = conn.execute(
            "SELECT * FROM daily_journal_entries WHERE owner_id = ? AND date >= ? ORDER BY date DESC",
            (clean_owner, since),
        ).fetchall()
        return [_hydrate_entry(r) for r in rows]


def get_entry_by_id(owner_id: str, entry_id: str) -> Optional[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    with database.get_connection() as conn:
        _ensure_tables(conn)
        row = conn.execute(
            "SELECT * FROM daily_journal_entries WHERE id = ? AND owner_id = ?",
            (entry_id, clean_owner),
        ).fetchone()
        return _hydrate_entry(row) if row else None


def get_entry_by_date(owner_id: str, date_str: str) -> Optional[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    with database.get_connection() as conn:
        _ensure_tables(conn)
        row = conn.execute(
            "SELECT * FROM daily_journal_entries WHERE owner_id = ? AND date = ?",
            (clean_owner, date_str[:10]),
        ).fetchone()
        return _hydrate_entry(row) if row else None


def upsert_generated_entry(
    owner_id: str,
    date_str: str,
    data: Dict[str, Any],
    *,
    overwrite: bool = False,
) -> Dict[str, Any]:
    """Atomically upsert daily journal entry; respects `user_edited=1` unless `overwrite=True`."""
    clean_owner = (owner_id or "default").strip() or "default"
    d_str = date_str[:10]
    jid = f"jrn_{uuid.uuid4().hex[:12]}"
    now = _now_iso()
    tags_json = json.dumps([str(t).strip() for t in (data.get("tags") or []) if str(t).strip()], ensure_ascii=False)
    force_int = 1 if overwrite else 0

    with database.get_connection() as conn:
        _ensure_tables(conn)
        conn.execute(
            """INSERT INTO daily_journal_entries (
                id, owner_id, date, title, summary_md, user_notes,
                mood_score, energy_score, tags_json, signals_snapshot_id,
                generation_mode, user_edited, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
            ON CONFLICT(owner_id, date) DO UPDATE SET
                title = excluded.title,
                summary_md = excluded.summary_md,
                tags_json = excluded.tags_json,
                signals_snapshot_id = excluded.signals_snapshot_id,
                generation_mode = excluded.generation_mode,
                user_edited = CASE WHEN ? = 1 THEN 0 ELSE daily_journal_entries.user_edited END,
                updated_at = excluded.updated_at
            WHERE daily_journal_entries.user_edited = 0 OR ? = 1""",
            (
                jid,
                clean_owner,
                d_str,
                str(data.get("title") or "").strip()[:160],
                str(data.get("summary_md") or "").strip(),
                str(data.get("user_notes") or "").strip(),
                data.get("mood_score"),
                data.get("energy_score"),
                tags_json,
                str(data.get("signals_snapshot_id") or ""),
                str(data.get("generation_mode") or "deterministic"),
                now,
                now,
                force_int,
                force_int,
            ),
        )
        conn.commit()
        row = conn.execute(
            "SELECT * FROM daily_journal_entries WHERE owner_id = ? AND date = ?",
            (clean_owner, d_str),
        ).fetchone()
        return _hydrate_entry(row)


def update_entry_manual(owner_id: str, entry_id: str, patch: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    existing = get_entry_by_id(clean_owner, entry_id)
    if not existing:
        return None
    sets: List[str] = ["user_edited = 1"]
    params: List[Any] = []
    for k in ("title", "summary_md", "user_notes", "mood_score", "energy_score"):
        if k in patch and patch[k] is not None:
            val = patch[k]
            if k in ("title", "summary_md", "user_notes"):
                val = str(val).strip()
            sets.append(f"{k} = ?")
            params.append(val)
    if "tags" in patch and patch["tags"] is not None:
        cleaned_tags = [str(t).strip() for t in patch["tags"] if str(t).strip()]
        sets.append("tags_json = ?")
        params.append(json.dumps(cleaned_tags, ensure_ascii=False))
    sets.append("updated_at = ?")
    params.append(_now_iso())
    params.extend([entry_id, clean_owner])
    with database.get_connection() as conn:
        _ensure_tables(conn)
        conn.execute(
            f"UPDATE daily_journal_entries SET {', '.join(sets)} WHERE id = ? AND owner_id = ?",
            params,
        )
        conn.commit()
    return get_entry_by_id(clean_owner, entry_id)


def delete_entry(owner_id: str, entry_id: str) -> bool:
    clean_owner = (owner_id or "default").strip() or "default"
    with database.get_connection() as conn:
        _ensure_tables(conn)
        cur = conn.execute(
            "DELETE FROM daily_journal_entries WHERE id = ? AND owner_id = ?",
            (entry_id, clean_owner),
        )
        conn.commit()
        return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Personal Ideas & Freeform Notes
# ---------------------------------------------------------------------------

def _hydrate_note(row: Any) -> Dict[str, Any]:
    d = dict(row)
    d["tags"] = _json_load(d.pop("tags_json", "[]"), [])
    d["pinned"] = bool(d.get("pinned"))
    return d


def list_notes(owner_id: str, limit: int = 100) -> List[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    cap = max(1, min(int(limit or 100), 500))
    with database.get_connection() as conn:
        _ensure_tables(conn)
        rows = conn.execute(
            "SELECT * FROM journal_notes WHERE owner_id = ? ORDER BY pinned DESC, updated_at DESC LIMIT ?",
            (clean_owner, cap),
        ).fetchall()
        return [_hydrate_note(r) for r in rows]


def create_note(owner_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    clean_owner = (owner_id or "default").strip() or "default"
    nid = f"note_{uuid.uuid4().hex[:12]}"
    now = _now_iso()
    kind = str(data.get("kind") or "idea").strip().lower()
    if kind not in ("idea", "note", "reflection"):
        kind = "idea"
    tags = [str(t).strip() for t in (data.get("tags") or []) if str(t).strip()]
    with database.get_connection() as conn:
        _ensure_tables(conn)
        conn.execute(
            """INSERT INTO journal_notes (
                id, owner_id, kind, title, content, tags_json, pinned, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                nid,
                clean_owner,
                kind,
                str(data.get("title") or "").strip()[:160],
                str(data.get("content") or "").strip()[:12000],
                json.dumps(tags, ensure_ascii=False),
                1 if data.get("pinned") else 0,
                now,
                now,
            ),
        )
        conn.commit()
        row = conn.execute(
            "SELECT * FROM journal_notes WHERE id = ? AND owner_id = ?",
            (nid, clean_owner),
        ).fetchone()
        return _hydrate_note(row)


def update_note(owner_id: str, note_id: str, patch: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    sets: List[str] = []
    params: List[Any] = []
    if "kind" in patch and patch["kind"] is not None:
        k = str(patch["kind"]).strip().lower()
        if k in ("idea", "note", "reflection"):
            sets.append("kind = ?")
            params.append(k)
    for field in ("title", "content"):
        if field in patch and patch[field] is not None:
            limit = 160 if field == "title" else 12000
            sets.append(f"{field} = ?")
            params.append(str(patch[field]).strip()[:limit])
    if "tags" in patch and patch["tags"] is not None:
        tags = [str(t).strip() for t in patch["tags"] if str(t).strip()]
        sets.append("tags_json = ?")
        params.append(json.dumps(tags, ensure_ascii=False))
    if "pinned" in patch and patch["pinned"] is not None:
        sets.append("pinned = ?")
        params.append(1 if patch["pinned"] else 0)
    if not sets:
        return None
    sets.append("updated_at = ?")
    params.append(_now_iso())
    params.extend([note_id, clean_owner])
    with database.get_connection() as conn:
        _ensure_tables(conn)
        cur = conn.execute(
            f"UPDATE journal_notes SET {', '.join(sets)} WHERE id = ? AND owner_id = ?",
            params,
        )
        conn.commit()
        if cur.rowcount == 0:
            return None
        row = conn.execute(
            "SELECT * FROM journal_notes WHERE id = ? AND owner_id = ?",
            (note_id, clean_owner),
        ).fetchone()
        return _hydrate_note(row) if row else None


def delete_note(owner_id: str, note_id: str) -> bool:
    clean_owner = (owner_id or "default").strip() or "default"
    with database.get_connection() as conn:
        _ensure_tables(conn)
        cur = conn.execute(
            "DELETE FROM journal_notes WHERE id = ? AND owner_id = ?",
            (note_id, clean_owner),
        )
        conn.commit()
        return cur.rowcount > 0
