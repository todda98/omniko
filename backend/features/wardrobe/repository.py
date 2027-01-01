"""SQLite persistence for Smart Wardrobe items and accepted outfits."""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import database


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _ensure_tables(conn: Any) -> None:
    conn.execute(
        """CREATE TABLE IF NOT EXISTS wardrobe_items (
            id TEXT PRIMARY KEY,
            owner_id TEXT NOT NULL DEFAULT 'default',
            name TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'top',
            colors_json TEXT NOT NULL DEFAULT '[]',
            seasons_json TEXT NOT NULL DEFAULT '["all"]',
            styles_json TEXT NOT NULL DEFAULT '["casual"]',
            warmth INTEGER NOT NULL DEFAULT 2,
            waterproof INTEGER NOT NULL DEFAULT 0,
            clean_status TEXT NOT NULL DEFAULT 'clean',
            wear_count INTEGER NOT NULL DEFAULT 0,
            last_worn_at TEXT NOT NULL DEFAULT '',
            image_data_url TEXT NOT NULL DEFAULT '',
            tags_json TEXT NOT NULL DEFAULT '[]',
            notes TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )"""
    )
    conn.execute(
        """CREATE INDEX IF NOT EXISTS idx_wardrobe_owner_cat
        ON wardrobe_items(owner_id, category, clean_status)"""
    )
    conn.execute(
        """CREATE TABLE IF NOT EXISTS wardrobe_outfits (
            id TEXT PRIMARY KEY,
            owner_id TEXT NOT NULL DEFAULT 'default',
            date TEXT NOT NULL,
            occasion_label TEXT NOT NULL DEFAULT '',
            item_ids_json TEXT NOT NULL DEFAULT '[]',
            weather_summary TEXT NOT NULL DEFAULT '',
            score REAL NOT NULL DEFAULT 0.0,
            reason TEXT NOT NULL DEFAULT '',
            accepted INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        )"""
    )
    conn.execute(
        """CREATE INDEX IF NOT EXISTS idx_outfits_owner_date
        ON wardrobe_outfits(owner_id, date)"""
    )


def _json_list(raw: Any, default: Optional[List[str]] = None) -> List[str]:
    if isinstance(raw, list):
        return [str(x) for x in raw]
    if not raw:
        return list(default or [])
    try:
        val = json.loads(raw)
        return [str(x) for x in val] if isinstance(val, list) else list(default or [])
    except Exception:
        return list(default or [])


def _hydrate_item(row: Any) -> Dict[str, Any]:
    d = dict(row)
    d["colors"] = _json_list(d.pop("colors_json", "[]"))
    d["seasons"] = _json_list(d.pop("seasons_json", '["all"]'), ["all"])
    d["styles"] = _json_list(d.pop("styles_json", '["casual"]'), ["casual"])
    d["tags"] = _json_list(d.pop("tags_json", "[]"))
    d["warmth"] = int(d.get("warmth") or 2)
    d["waterproof"] = bool(d.get("waterproof"))
    d["wear_count"] = int(d.get("wear_count") or 0)
    return d


def _hydrate_outfit(row: Any) -> Dict[str, Any]:
    d = dict(row)
    d["item_ids"] = _json_list(d.pop("item_ids_json", "[]"))
    d["score"] = float(d.get("score") or 0.0)
    d["accepted"] = bool(d.get("accepted"))
    return d


def list_items(owner_id: str) -> List[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    with database.get_connection() as conn:
        _ensure_tables(conn)
        rows = conn.execute(
            "SELECT * FROM wardrobe_items WHERE owner_id = ? ORDER BY updated_at DESC, name ASC",
            (clean_owner,),
        ).fetchall()
        return [_hydrate_item(r) for r in rows]


def get_item(owner_id: str, item_id: str) -> Optional[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    with database.get_connection() as conn:
        _ensure_tables(conn)
        row = conn.execute(
            "SELECT * FROM wardrobe_items WHERE id = ? AND owner_id = ?",
            (item_id, clean_owner),
        ).fetchone()
        return _hydrate_item(row) if row else None


def insert_item(owner_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    clean_owner = (owner_id or "default").strip() or "default"
    wid = f"wrd_{uuid.uuid4().hex[:12]}"
    now = _now_iso()
    colors = [str(c).strip().lower() for c in (data.get("colors") or []) if str(c).strip()]
    seasons = [str(s).strip().lower() for s in (data.get("seasons") or ["all"]) if str(s).strip()] or ["all"]
    styles = [str(s).strip().lower() for s in (data.get("styles") or ["casual"]) if str(s).strip()] or ["casual"]
    tags = [str(t).strip().lower() for t in (data.get("tags") or []) if str(t).strip()]
    with database.get_connection() as conn:
        _ensure_tables(conn)
        conn.execute(
            """INSERT INTO wardrobe_items (
                id, owner_id, name, category, colors_json, seasons_json, styles_json,
                warmth, waterproof, clean_status, wear_count, last_worn_at,
                image_data_url, tags_json, notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?, ?, ?, ?)""",
            (
                wid,
                clean_owner,
                str(data.get("name") or "").strip()[:120],
                str(data.get("category") or "top").strip().lower() or "top",
                json.dumps(colors, ensure_ascii=False),
                json.dumps(seasons, ensure_ascii=False),
                json.dumps(styles, ensure_ascii=False),
                max(1, min(5, int(data.get("warmth") or 2))),
                1 if data.get("waterproof") else 0,
                str(data.get("clean_status") or "clean").strip().lower() or "clean",
                str(data.get("image_data_url") or ""),
                json.dumps(tags, ensure_ascii=False),
                str(data.get("notes") or "").strip()[:1000],
                now,
                now,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM wardrobe_items WHERE id = ?", (wid,)).fetchone()
        return _hydrate_item(row)


def update_item(owner_id: str, item_id: str, patch: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    existing = get_item(clean_owner, item_id)
    if not existing:
        return None
    sets: List[str] = []
    params: List[Any] = []
    for k in ("name", "category", "warmth", "waterproof", "clean_status", "image_data_url", "notes"):
        if k in patch and patch[k] is not None:
            val = patch[k]
            if k == "warmth":
                val = max(1, min(5, int(val)))
            elif k == "waterproof":
                val = 1 if val else 0
            elif k in ("category", "clean_status"):
                val = str(val).strip().lower()
            elif k == "image_data_url":
                val = str(val)
            else:
                val = str(val).strip()
            sets.append(f"{k} = ?")
            params.append(val)
    for list_key, col_name in (
        ("colors", "colors_json"),
        ("seasons", "seasons_json"),
        ("styles", "styles_json"),
        ("tags", "tags_json"),
    ):
        if list_key in patch and patch[list_key] is not None:
            cleaned = [str(x).strip().lower() for x in patch[list_key] if str(x).strip()]
            sets.append(f"{col_name} = ?")
            params.append(json.dumps(cleaned, ensure_ascii=False))
    if not sets:
        return existing
    sets.append("updated_at = ?")
    params.append(_now_iso())
    params.extend([item_id, clean_owner])
    with database.get_connection() as conn:
        _ensure_tables(conn)
        conn.execute(
            f"UPDATE wardrobe_items SET {', '.join(sets)} WHERE id = ? AND owner_id = ?",
            params,
        )
        conn.commit()
    return get_item(clean_owner, item_id)


def increment_wear(
    owner_id: str,
    item_id: str,
    *,
    clean_status: str = "worn",
    worn_at: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    existing = get_item(clean_owner, item_id)
    if not existing:
        return None
    now = _now_iso()
    ts = (worn_at or "").strip() or now
    status = clean_status if clean_status in ("worn", "laundry", "clean") else "worn"
    with database.get_connection() as conn:
        _ensure_tables(conn)
        conn.execute(
            """UPDATE wardrobe_items
            SET wear_count = wear_count + 1,
                last_worn_at = ?,
                clean_status = ?,
                updated_at = ?
            WHERE id = ? AND owner_id = ?""",
            (ts, status, now, item_id, clean_owner),
        )
        conn.commit()
    return get_item(clean_owner, item_id)


def delete_item(owner_id: str, item_id: str) -> bool:
    clean_owner = (owner_id or "default").strip() or "default"
    with database.get_connection() as conn:
        _ensure_tables(conn)
        cur = conn.execute(
            "DELETE FROM wardrobe_items WHERE id = ? AND owner_id = ?",
            (item_id, clean_owner),
        )
        conn.commit()
        return cur.rowcount > 0


def insert_accepted_outfit(owner_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
    clean_owner = (owner_id or "default").strip() or "default"
    oid = f"out_{uuid.uuid4().hex[:12]}"
    now = _now_iso()
    date_str = str(data.get("date") or datetime.now(timezone.utc).date().isoformat())[:10]
    item_ids = [str(x).strip() for x in (data.get("item_ids") or []) if str(x).strip()]
    with database.get_connection() as conn:
        _ensure_tables(conn)
        conn.execute(
            """INSERT INTO wardrobe_outfits (
                id, owner_id, date, occasion_label, item_ids_json, weather_summary,
                score, reason, accepted, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)""",
            (
                oid,
                clean_owner,
                date_str,
                str(data.get("occasion_label") or "").strip()[:64],
                json.dumps(item_ids, ensure_ascii=False),
                str(data.get("weather_summary") or "").strip()[:240],
                float(data.get("score") or 0.0),
                str(data.get("reason") or "").strip()[:500],
                now,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM wardrobe_outfits WHERE id = ?", (oid,)).fetchone()
        return _hydrate_outfit(row)


def list_outfits(owner_id: str, limit: int = 14) -> List[Dict[str, Any]]:
    clean_owner = (owner_id or "default").strip() or "default"
    with database.get_connection() as conn:
        _ensure_tables(conn)
        rows = conn.execute(
            "SELECT * FROM wardrobe_outfits WHERE owner_id = ? ORDER BY date DESC, created_at DESC LIMIT ?",
            (clean_owner, max(1, min(int(limit or 14), 100))),
        ).fetchall()
        return [_hydrate_outfit(r) for r in rows]
