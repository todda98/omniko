"""SQLite persistence for Adaptive Profiles and Signal Weight History."""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import database


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _today_iso() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def _ensure_tables(conn: Any) -> None:
    conn.execute(
        """CREATE TABLE IF NOT EXISTS user_adaptive_profiles (
            owner_id TEXT PRIMARY KEY,
            archetype TEXT NOT NULL DEFAULT 'balanced',
            local_only INTEGER NOT NULL DEFAULT 0,
            roles_json TEXT NOT NULL DEFAULT '[]',
            goals_json TEXT NOT NULL DEFAULT '[]',
            preferences_json TEXT NOT NULL DEFAULT '{}',
            signal_weights_json TEXT NOT NULL DEFAULT '{}',
            ui_overrides_json TEXT NOT NULL DEFAULT '{}',
            updated_at TEXT NOT NULL,
            created_at TEXT NOT NULL
        )"""
    )
    conn.execute(
        """CREATE TABLE IF NOT EXISTS profile_signal_history (
            id TEXT PRIMARY KEY,
            owner_id TEXT NOT NULL,
            date TEXT NOT NULL,
            signal_type TEXT NOT NULL,
            delta REAL NOT NULL,
            new_weight REAL NOT NULL,
            reason TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        )"""
    )


def get_profile_row(owner_id: str) -> Optional[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    conn = database.get_connection()
    try:
        with conn:
            _ensure_tables(conn)
            row = conn.execute(
                "SELECT * FROM user_adaptive_profiles WHERE owner_id = ?",
                (clean_owner,),
            ).fetchone()
            return dict(row) if row else None
    finally:
        conn.close()


def upsert_profile_row(owner_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    clean_owner = (owner_id or "default").strip() or "default"
    now = _now_iso()
    archetype = str(data.get("archetype") or "balanced").strip().lower() or "balanced"
    local_only = 1 if data.get("local_only") else 0
    roles_json = json.dumps(data.get("roles") if isinstance(data.get("roles"), list) else [], ensure_ascii=False)
    goals_json = json.dumps(data.get("goals") if isinstance(data.get("goals"), list) else [], ensure_ascii=False)
    preferences_json = json.dumps(
        data.get("preferences") if isinstance(data.get("preferences"), dict) else {}, ensure_ascii=False
    )
    signal_weights_json = json.dumps(
        data.get("signal_weights") if isinstance(data.get("signal_weights"), dict) else {}, ensure_ascii=False
    )
    ui_overrides_json = json.dumps(
        data.get("ui_overrides") if isinstance(data.get("ui_overrides"), dict) else {}, ensure_ascii=False
    )

    conn = database.get_connection()
    try:
        with conn:
            _ensure_tables(conn)
            conn.execute(
                """INSERT INTO user_adaptive_profiles
                (owner_id, archetype, local_only, roles_json, goals_json, preferences_json,
                 signal_weights_json, ui_overrides_json, updated_at, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(owner_id) DO UPDATE SET
                    archetype = excluded.archetype,
                    local_only = excluded.local_only,
                    roles_json = excluded.roles_json,
                    goals_json = excluded.goals_json,
                    preferences_json = excluded.preferences_json,
                    signal_weights_json = excluded.signal_weights_json,
                    ui_overrides_json = excluded.ui_overrides_json,
                    updated_at = excluded.updated_at""",
                (
                    clean_owner,
                    archetype,
                    local_only,
                    roles_json,
                    goals_json,
                    preferences_json,
                    signal_weights_json,
                    ui_overrides_json,
                    now,
                    now,
                ),
            )
            row = conn.execute(
                "SELECT * FROM user_adaptive_profiles WHERE owner_id = ?",
                (clean_owner,),
            ).fetchone()
            return dict(row) if row else {}
    finally:
        conn.close()


def append_signal_history(owner_id: str, entries: List[Dict[str, Any]], *, date_str: Optional[str] = None) -> List[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    d_str = date_str or _today_iso()
    now = _now_iso()
    inserted: List[Dict[str, Any]] = []
    if not entries:
        return inserted
    conn = database.get_connection()
    try:
        with conn:
            _ensure_tables(conn)
            for item in entries:
                rec_id = uuid.uuid4().hex[:14]
                row_data = {
                    "id": rec_id,
                    "owner_id": clean_owner,
                    "date": d_str,
                    "signal_type": str(item.get("signal_type") or ""),
                    "delta": round(float(item.get("delta") or 0.0), 4),
                    "new_weight": round(float(item.get("new_weight") or 1.0), 4),
                    "reason": str(item.get("reason") or "")[:200],
                    "created_at": now,
                }
                conn.execute(
                    """INSERT INTO profile_signal_history
                    (id, owner_id, date, signal_type, delta, new_weight, reason, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        row_data["id"],
                        row_data["owner_id"],
                        row_data["date"],
                        row_data["signal_type"],
                        row_data["delta"],
                        row_data["new_weight"],
                        row_data["reason"],
                        row_data["created_at"],
                    ),
                )
                inserted.append(row_data)
        return inserted
    finally:
        conn.close()


def list_signal_history(owner_id: str, limit: int = 30) -> List[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    lim = max(1, min(int(limit or 30), 200))
    conn = database.get_connection()
    try:
        with conn:
            _ensure_tables(conn)
            rows = conn.execute(
                "SELECT * FROM profile_signal_history WHERE owner_id = ? ORDER BY created_at DESC LIMIT ?",
                (clean_owner, lim),
            ).fetchall()
            return [dict(r) for r in rows]
    finally:
        conn.close()


def list_recent_indirect_snapshots(owner_id: str, days: int = 14) -> List[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    days = max(1, min(int(days or 14), 60))
    since = (datetime.now(timezone.utc).date() - timedelta(days=days - 1)).isoformat()
    conn = database.get_connection()
    try:
        exists = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='indirect_signal_snapshots'"
        ).fetchone()
        if not exists:
            return []
        rows = conn.execute(
            """SELECT * FROM indirect_signal_snapshots
            WHERE owner_id = ? AND date >= ?
            ORDER BY date ASC""",
            (clean_owner, since),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()
