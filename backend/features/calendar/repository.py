"""SQLite persistence for Calendar Events, Occasions, and bounded Memory lookup."""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import database
import pro_bridge


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _ensure_tables(conn: Any) -> None:
    conn.execute(
        """CREATE TABLE IF NOT EXISTS calendar_events (
            id TEXT PRIMARY KEY,
            owner_id TEXT NOT NULL DEFAULT 'default',
            uid TEXT NOT NULL DEFAULT '',
            title TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            location TEXT NOT NULL DEFAULT '',
            start_at TEXT NOT NULL,
            end_at TEXT NOT NULL DEFAULT '',
            all_day INTEGER NOT NULL DEFAULT 0,
            category TEXT NOT NULL DEFAULT 'general',
            recurrence TEXT NOT NULL DEFAULT '',
            reminder_minutes INTEGER NOT NULL DEFAULT 30,
            source TEXT NOT NULL DEFAULT 'local',
            dress_code TEXT NOT NULL DEFAULT '',
            energy_cost INTEGER NOT NULL DEFAULT 2,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )"""
    )
    conn.execute(
        """CREATE UNIQUE INDEX IF NOT EXISTS idx_cal_owner_uid
        ON calendar_events(owner_id, uid) WHERE uid != ''"""
    )
    conn.execute(
        """CREATE INDEX IF NOT EXISTS idx_cal_owner_start
        ON calendar_events(owner_id, start_at)"""
    )
    conn.execute(
        """CREATE TABLE IF NOT EXISTS occasions_people (
            id TEXT PRIMARY KEY,
            owner_id TEXT NOT NULL DEFAULT 'default',
            person_name TEXT NOT NULL,
            relationship TEXT NOT NULL DEFAULT '',
            occasion_type TEXT NOT NULL DEFAULT 'birthday',
            month_day TEXT NOT NULL,
            year INTEGER,
            lead_days INTEGER NOT NULL DEFAULT 14,
            interests_json TEXT NOT NULL DEFAULT '[]',
            notes TEXT NOT NULL DEFAULT '',
            budget_hint TEXT NOT NULL DEFAULT '',
            gift_ideas_json TEXT NOT NULL DEFAULT '[]',
            last_prompted_year INTEGER,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )"""
    )
    conn.execute(
        """CREATE INDEX IF NOT EXISTS idx_occ_owner_md
        ON occasions_people(owner_id, month_day)"""
    )


def _json_list(raw: Any) -> List[Any]:
    if isinstance(raw, list):
        return raw
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, list) else []
    except Exception:
        return []


def _hydrate_event(row: Any) -> Dict[str, Any]:
    d = dict(row)
    d["all_day"] = bool(d.get("all_day"))
    d["reminder_minutes"] = int(d.get("reminder_minutes") or 0)
    d["energy_cost"] = int(d.get("energy_cost") or 2)
    return d


def _hydrate_occasion(row: Any) -> Dict[str, Any]:
    d = dict(row)
    d["interests"] = _json_list(d.pop("interests_json", "[]"))
    d["gift_ideas"] = _json_list(d.pop("gift_ideas_json", "[]"))
    d["lead_days"] = int(d.get("lead_days") or 14)
    return d


# ---------------------------------------------------------------------------
# Calendar Events CRUD
# ---------------------------------------------------------------------------

def list_events(owner_id: str, limit: int = 1000) -> List[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    with database.get_connection() as conn:
        _ensure_tables(conn)
        rows = conn.execute(
            "SELECT * FROM calendar_events WHERE owner_id = ? ORDER BY start_at ASC LIMIT ?",
            (clean_owner, max(1, min(int(limit or 1000), 5000))),
        ).fetchall()
        return [_hydrate_event(r) for r in rows]


def get_event(owner_id: str, event_id: str) -> Optional[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    with database.get_connection() as conn:
        _ensure_tables(conn)
        row = conn.execute(
            "SELECT * FROM calendar_events WHERE id = ? AND owner_id = ?",
            (event_id, clean_owner),
        ).fetchone()
        return _hydrate_event(row) if row else None


def insert_event(owner_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    clean_owner = (owner_id or "default").strip() or "default"
    eid = f"evt_{uuid.uuid4().hex[:12]}"
    now = _now_iso()
    uid = str(data.get("uid") or "").strip()[:255]
    with database.get_connection() as conn:
        _ensure_tables(conn)
        if uid:
            conn.execute(
                """INSERT INTO calendar_events (
                    id, owner_id, uid, title, description, location, start_at, end_at,
                    all_day, category, recurrence, reminder_minutes, source, dress_code,
                    energy_cost, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(owner_id, uid) WHERE uid != '' DO UPDATE SET
                    title = excluded.title,
                    description = excluded.description,
                    location = excluded.location,
                    start_at = excluded.start_at,
                    end_at = excluded.end_at,
                    all_day = excluded.all_day,
                    category = excluded.category,
                    recurrence = excluded.recurrence,
                    reminder_minutes = excluded.reminder_minutes,
                    source = excluded.source,
                    dress_code = COALESCE(NULLIF(excluded.dress_code, ''), calendar_events.dress_code),
                    energy_cost = excluded.energy_cost,
                    updated_at = excluded.updated_at""",
                (
                    eid,
                    clean_owner,
                    uid,
                    str(data.get("title") or "").strip()[:200],
                    str(data.get("description") or "").strip()[:4000],
                    str(data.get("location") or "").strip()[:300],
                    str(data.get("start_at") or "").strip(),
                    str(data.get("end_at") or "").strip(),
                    1 if data.get("all_day") else 0,
                    str(data.get("category") or "general").strip().lower() or "general",
                    str(data.get("recurrence") or "").strip().lower(),
                    int(data.get("reminder_minutes") if data.get("reminder_minutes") is not None else 30),
                    str(data.get("source") or "local").strip().lower() or "local",
                    str(data.get("dress_code") or "").strip().lower(),
                    max(1, min(5, int(data.get("energy_cost") or 2))),
                    now,
                    now,
                ),
            )
            conn.commit()
            row = conn.execute(
                "SELECT * FROM calendar_events WHERE owner_id = ? AND uid = ?",
                (clean_owner, uid),
            ).fetchone()
            return _hydrate_event(row)

        conn.execute(
            """INSERT INTO calendar_events (
                id, owner_id, uid, title, description, location, start_at, end_at,
                all_day, category, recurrence, reminder_minutes, source, dress_code,
                energy_cost, created_at, updated_at
            ) VALUES (?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                eid,
                clean_owner,
                str(data.get("title") or "").strip()[:200],
                str(data.get("description") or "").strip()[:4000],
                str(data.get("location") or "").strip()[:300],
                str(data.get("start_at") or "").strip(),
                str(data.get("end_at") or "").strip(),
                1 if data.get("all_day") else 0,
                str(data.get("category") or "general").strip().lower() or "general",
                str(data.get("recurrence") or "").strip().lower(),
                int(data.get("reminder_minutes") if data.get("reminder_minutes") is not None else 30),
                str(data.get("source") or "local").strip().lower() or "local",
                str(data.get("dress_code") or "").strip().lower(),
                max(1, min(5, int(data.get("energy_cost") or 2))),
                now,
                now,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM calendar_events WHERE id = ?", (eid,)).fetchone()
        return _hydrate_event(row)


def bulk_upsert_by_uid(owner_id: str, events: List[Dict[str, Any]]) -> Dict[str, Any]:
    clean_owner = (owner_id or "default").strip() or "default"
    now = _now_iso()
    created = 0
    updated = 0
    items: List[Dict[str, Any]] = []

    with database.get_connection() as conn:
        _ensure_tables(conn)
        for ev in events:
            uid = str(ev.get("uid") or "").strip()[:255]
            if not uid:
                continue
            existing = conn.execute(
                "SELECT id FROM calendar_events WHERE owner_id = ? AND uid = ?",
                (clean_owner, uid),
            ).fetchone()
            if existing:
                updated += 1
            else:
                created += 1
            eid = existing["id"] if existing else f"evt_{uuid.uuid4().hex[:12]}"
            conn.execute(
                """INSERT INTO calendar_events (
                    id, owner_id, uid, title, description, location, start_at, end_at,
                    all_day, category, recurrence, reminder_minutes, source, dress_code,
                    energy_cost, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(owner_id, uid) WHERE uid != '' DO UPDATE SET
                    title = excluded.title,
                    description = excluded.description,
                    location = excluded.location,
                    start_at = excluded.start_at,
                    end_at = excluded.end_at,
                    all_day = excluded.all_day,
                    category = excluded.category,
                    recurrence = excluded.recurrence,
                    reminder_minutes = excluded.reminder_minutes,
                    source = excluded.source,
                    energy_cost = excluded.energy_cost,
                    updated_at = excluded.updated_at""",
                (
                    eid,
                    clean_owner,
                    uid,
                    str(ev.get("title") or "").strip()[:200],
                    str(ev.get("description") or "").strip()[:4000],
                    str(ev.get("location") or "").strip()[:300],
                    str(ev.get("start_at") or "").strip(),
                    str(ev.get("end_at") or "").strip(),
                    1 if ev.get("all_day") else 0,
                    str(ev.get("category") or "general").strip().lower() or "general",
                    str(ev.get("recurrence") or "").strip().lower(),
                    int(ev.get("reminder_minutes") if ev.get("reminder_minutes") is not None else 30),
                    str(ev.get("source") or "ics").strip().lower() or "ics",
                    str(ev.get("dress_code") or "").strip().lower(),
                    max(1, min(5, int(ev.get("energy_cost") or 2))),
                    now,
                    now,
                ),
            )
            row = conn.execute(
                "SELECT * FROM calendar_events WHERE owner_id = ? AND uid = ?",
                (clean_owner, uid),
            ).fetchone()
            if row:
                items.append(_hydrate_event(row))
        conn.commit()
    return {"created": created, "updated": updated, "total": len(items), "events": items}


def update_event(owner_id: str, event_id: str, patch: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    existing = get_event(clean_owner, event_id)
    if not existing:
        return None
    allowed = (
        "title", "description", "location", "start_at", "end_at",
        "all_day", "category", "recurrence", "reminder_minutes",
        "dress_code", "energy_cost",
    )
    sets: List[str] = []
    params: List[Any] = []
    for k in allowed:
        if k in patch and patch[k] is not None:
            val = patch[k]
            if k == "all_day":
                val = 1 if val else 0
            elif k in ("category", "recurrence", "dress_code"):
                val = str(val).strip().lower()
            elif k == "energy_cost":
                val = max(1, min(5, int(val)))
            elif k == "reminder_minutes":
                val = max(0, min(10080, int(val)))
            else:
                val = str(val).strip()
            sets.append(f"{k} = ?")
            params.append(val)
    if not sets:
        return existing
    sets.append("updated_at = ?")
    params.append(_now_iso())
    params.extend([event_id, clean_owner])
    with database.get_connection() as conn:
        _ensure_tables(conn)
        conn.execute(
            f"UPDATE calendar_events SET {', '.join(sets)} WHERE id = ? AND owner_id = ?",
            params,
        )
        conn.commit()
    return get_event(clean_owner, event_id)


def delete_event(owner_id: str, event_id: str) -> bool:
    clean_owner = (owner_id or "default").strip() or "default"
    with database.get_connection() as conn:
        _ensure_tables(conn)
        cur = conn.execute(
            "DELETE FROM calendar_events WHERE id = ? AND owner_id = ?",
            (event_id, clean_owner),
        )
        conn.commit()
        return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Occasions CRUD
# ---------------------------------------------------------------------------

def list_occasions(owner_id: str) -> List[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    with database.get_connection() as conn:
        _ensure_tables(conn)
        rows = conn.execute(
            "SELECT * FROM occasions_people WHERE owner_id = ? ORDER BY month_day ASC, person_name ASC",
            (clean_owner,),
        ).fetchall()
        return [_hydrate_occasion(r) for r in rows]


def get_occasion(owner_id: str, occasion_id: str) -> Optional[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    with database.get_connection() as conn:
        _ensure_tables(conn)
        row = conn.execute(
            "SELECT * FROM occasions_people WHERE id = ? AND owner_id = ?",
            (occasion_id, clean_owner),
        ).fetchone()
        return _hydrate_occasion(row) if row else None


def insert_occasion(owner_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    clean_owner = (owner_id or "default").strip() or "default"
    oid = f"occ_{uuid.uuid4().hex[:12]}"
    now = _now_iso()
    interests = [str(x).strip() for x in (data.get("interests") or []) if str(x).strip()]
    gift_ideas = [str(x).strip() for x in (data.get("gift_ideas") or []) if str(x).strip()]
    with database.get_connection() as conn:
        _ensure_tables(conn)
        conn.execute(
            """INSERT INTO occasions_people (
                id, owner_id, person_name, relationship, occasion_type, month_day,
                year, lead_days, interests_json, notes, budget_hint, gift_ideas_json,
                last_prompted_year, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                oid,
                clean_owner,
                str(data.get("person_name") or "").strip()[:120],
                str(data.get("relationship") or "").strip()[:40],
                str(data.get("occasion_type") or "birthday").strip().lower() or "birthday",
                str(data.get("month_day") or "").strip(),
                data.get("year"),
                max(1, min(90, int(data.get("lead_days") or 14))),
                json.dumps(interests, ensure_ascii=False),
                str(data.get("notes") or "").strip()[:2000],
                str(data.get("budget_hint") or "").strip()[:80],
                json.dumps(gift_ideas, ensure_ascii=False),
                data.get("last_prompted_year"),
                now,
                now,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM occasions_people WHERE id = ?", (oid,)).fetchone()
        return _hydrate_occasion(row)


def update_occasion(owner_id: str, occasion_id: str, patch: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    existing = get_occasion(clean_owner, occasion_id)
    if not existing:
        return None
    sets: List[str] = []
    params: List[Any] = []
    for k in ("person_name", "relationship", "occasion_type", "month_day", "year", "lead_days", "notes", "budget_hint", "last_prompted_year"):
        if k in patch and patch[k] is not None:
            val = patch[k]
            if k == "lead_days":
                val = max(1, min(90, int(val)))
            elif k in ("person_name", "relationship", "occasion_type", "month_day", "notes", "budget_hint"):
                val = str(val).strip()
            sets.append(f"{k} = ?")
            params.append(val)
    if "interests" in patch and patch["interests"] is not None:
        sets.append("interests_json = ?")
        params.append(json.dumps([str(x).strip() for x in patch["interests"] if str(x).strip()], ensure_ascii=False))
    if "gift_ideas" in patch and patch["gift_ideas"] is not None:
        sets.append("gift_ideas_json = ?")
        params.append(json.dumps([str(x).strip() for x in patch["gift_ideas"] if str(x).strip()], ensure_ascii=False))
    if not sets:
        return existing
    sets.append("updated_at = ?")
    params.append(_now_iso())
    params.extend([occasion_id, clean_owner])
    with database.get_connection() as conn:
        _ensure_tables(conn)
        conn.execute(
            f"UPDATE occasions_people SET {', '.join(sets)} WHERE id = ? AND owner_id = ?",
            params,
        )
        conn.commit()
    return get_occasion(clean_owner, occasion_id)


def delete_occasion(owner_id: str, occasion_id: str) -> bool:
    clean_owner = (owner_id or "default").strip() or "default"
    with database.get_connection() as conn:
        _ensure_tables(conn)
        cur = conn.execute(
            "DELETE FROM occasions_people WHERE id = ? AND owner_id = ?",
            (occasion_id, clean_owner),
        )
        conn.commit()
        return cur.rowcount > 0


# ---------------------------------------------------------------------------
# Bounded Memory & Journal Evidence Queries (for Gift-Memory Linker)
# ---------------------------------------------------------------------------

def query_bounded_memories(
    owner_id: str,
    terms: Optional[List[str]] = None,
    limit: int = 200,
) -> List[Dict[str, Any]]:
    """SQL-bounded memory lookup across `memories` and (if present) `memory_items`."""
    clean_owner = (owner_id or "default").strip() or "default"
    cap = max(1, min(int(limit or 200), 200))
    clean_terms = [t.strip() for t in (terms or []) if t and len(t.strip()) >= 2][:8]
    out: List[Dict[str, Any]] = []
    seen_ids: set[str] = set()

    with database.get_connection() as conn:
        tables = {
            r[0]
            for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        }
        # 1. Optional memory_v2 FTS5 / table lookup (absent when OMNILOCAL_DISABLE_PRO=1)
        if "memory_items" in tables:
            try:
                if clean_terms and "memory_items_fts" in tables:
                    fts_q = " OR ".join(f'"{t.replace(chr(34), "")}"' for t in clean_terms)
                    rows_v2 = conn.execute(
                        """SELECT mi.public_id AS id, mi.category, mi.content, mi.keywords,
                                  mi.importance, mi.created_at, mi.updated_at
                           FROM memory_items_fts fts
                           JOIN memory_items mi ON mi.id = fts.rowid
                           WHERE memory_items_fts MATCH ?
                             AND mi.status = 'active'
                             AND COALESCE(mi.owner_id, 'default') = ?
                           LIMIT ?""",
                        (fts_q, clean_owner, cap),
                    ).fetchall()
                else:
                    rows_v2 = conn.execute(
                        """SELECT public_id AS id, category, content, keywords,
                                  importance, created_at, updated_at
                           FROM memory_items
                           WHERE status = 'active' AND COALESCE(owner_id, 'default') = ?
                           ORDER BY updated_at DESC LIMIT ?""",
                        (clean_owner, cap),
                    ).fetchall()
                for r in rows_v2:
                    d = dict(r)
                    mid = str(d.get("id") or "")
                    if mid and mid not in seen_ids:
                        seen_ids.add(mid)
                        out.append(d)
            except Exception:
                pass

        # 2. Core `memories` table (bounded LIMIT 200, owner-isolated via conversations)
        if "memories" in tables and len(out) < cap:
            rem = cap - len(out)
            try:
                mem_cols = {
                    str(r["name"])
                    for r in conn.execute("PRAGMA table_info(memories)").fetchall()
                }
                mem_owner_col = (
                    "owner_id" if "owner_id" in mem_cols else (
                        "user_id" if "user_id" in mem_cols else None
                    )
                )
                conv_link_col = (
                    "conversation_id" if "conversation_id" in mem_cols else (
                        "source_conv_id" if "source_conv_id" in mem_cols else None
                    )
                )
                conv_owner_col: Optional[str] = None
                if "conversations" in tables:
                    conv_cols = {
                        str(r["name"])
                        for r in conn.execute("PRAGMA table_info(conversations)").fetchall()
                    }
                    conv_owner_col = (
                        "owner_id" if "owner_id" in conv_cols else (
                            "user_id" if "user_id" in conv_cols else None
                        )
                    )

                join_sql = ""
                owner_clauses: List[str] = []
                owner_params: List[Any] = []

                if mem_owner_col:
                    owner_clauses.append(f"COALESCE(m.{mem_owner_col}, 'default') = ?")
                    owner_params.append(clean_owner)
                elif conv_link_col and conv_owner_col:
                    join_sql = f"LEFT JOIN conversations c ON c.id = m.{conv_link_col}"
                    if clean_owner == "default":
                        owner_clauses.append(
                            f"(c.{conv_owner_col} = 'default' OR m.{conv_link_col} IS NULL OR m.{conv_link_col} = '')"
                        )
                    else:
                        has_multiuser_context = False
                        if pro_bridge.optional_import("teams_manager") is not None:
                            has_multiuser_context = True
                        else:
                            conv_cnt = conn.execute("SELECT COUNT(*) FROM conversations").fetchone()[0]
                            if conv_cnt > 0:
                                has_multiuser_context = True
                        if has_multiuser_context:
                            owner_clauses.append(f"c.{conv_owner_col} = ?")
                            owner_params.append(clean_owner)
                        else:
                            owner_clauses.append(
                                f"(c.{conv_owner_col} = ? OR m.{conv_link_col} IS NULL OR m.{conv_link_col} = '')"
                            )
                            owner_params.append(clean_owner)

                base_where = " AND ".join(owner_clauses) if owner_clauses else "1=1"
                rows_v1 = []
                if clean_terms:
                    like_clauses = " OR ".join("(m.content LIKE ? OR m.keywords LIKE ?)" for _ in clean_terms)
                    params_like: List[Any] = list(owner_params)
                    for t in clean_terms:
                        pat = f"%{t}%"
                        params_like.extend([pat, pat])
                    params_like.append(rem)
                    rows_v1 = conn.execute(
                        f"""SELECT COALESCE(m.id, 'rowid:' || m.rowid) AS id,
                                   m.category, m.content, m.keywords,
                                   m.importance, m.created_at, m.updated_at
                            FROM memories m
                            {join_sql}
                            WHERE {base_where} AND ({like_clauses})
                            ORDER BY m.updated_at DESC LIMIT ?""",
                        params_like,
                    ).fetchall()
                if not rows_v1:
                    params_all: List[Any] = list(owner_params) + [rem]
                    rows_v1 = conn.execute(
                        f"""SELECT COALESCE(m.id, 'rowid:' || m.rowid) AS id,
                                   m.category, m.content, m.keywords,
                                   m.importance, m.created_at, m.updated_at
                            FROM memories m
                            {join_sql}
                            WHERE {base_where}
                            ORDER BY m.updated_at DESC LIMIT ?""",
                        params_all,
                    ).fetchall()
                for r in rows_v1:
                    d = dict(r)
                    mid = str(d.get("id") or "")
                    if mid and mid not in seen_ids:
                        seen_ids.add(mid)
                        out.append(d)
            except Exception:
                pass

    return out[:cap]


def query_recent_journals(owner_id: str, limit: int = 90) -> List[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    cap = max(1, min(int(limit or 90), 180))
    with database.get_connection() as conn:
        exists = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='daily_journal_entries'"
        ).fetchone()
        if not exists:
            return []
        rows = conn.execute(
            "SELECT * FROM daily_journal_entries WHERE owner_id = ? ORDER BY date DESC LIMIT ?",
            (clean_owner, cap),
        ).fetchall()
        out: List[Dict[str, Any]] = []
        for r in rows:
            d = dict(r)
            d["tags"] = _json_list(d.get("tags_json"))
            out.append(d)
        return out
