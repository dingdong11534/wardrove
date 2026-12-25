"""Wardrobe CRUD, attribute provenance precedence, dated availability, and analytics."""

from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone
from typing import Any

from ..config import CATEGORY_ROLES, CLOSED_FOOTWEAR_CATEGORIES
from ..database import utc_now_iso
from .colour_engine import resolve_garment_color_hex
from .image_processing import media_url


def infer_role(category: str) -> str:
    norm = (category or "").strip().lower().replace(" ", "_").replace("-", "_")
    return CATEGORY_ROLES.get(norm, "accessory")


def default_closed_footwear(category: str, explicit: bool | None) -> int | None:
    if explicit is not None:
        return 1 if explicit else 0
    if category in CLOSED_FOOTWEAR_CATEGORIES:
        return 1
    if category in {"sandals", "flats", "heels"}:
        return 0
    return None


def _parse_dt(iso_str: str | None) -> datetime:
    if not iso_str:
        return datetime.now(timezone.utc)
    s = iso_str.strip()
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        return datetime.now(timezone.utc)


def get_garment_state_at(
    conn: sqlite3.Connection,
    garment_id: str,
    target_iso: str | None = None,
) -> str:
    """Resolve effective availability state from dated events (defaults to `ready`)."""
    target_dt = _parse_dt(target_iso)
    rows = conn.execute(
        """SELECT state, effective_from, effective_until
           FROM garment_state_events
           WHERE garment_id = ?
           ORDER BY effective_from DESC, id DESC""",
        (garment_id,),
    ).fetchall()
    for r in rows:
        start = _parse_dt(r["effective_from"])
        end = _parse_dt(r["effective_until"]) if r["effective_until"] else None
        if start <= target_dt and (end is None or target_dt <= end):
            return r["state"]
    return "ready"


def _load_provenance(conn: sqlite3.Connection, garment_id: str) -> dict[str, dict[str, Any]]:
    rows = conn.execute(
        """SELECT field_name, value_json, source, confidence, model_revision, created_at
           FROM garment_attributes
           WHERE garment_id = ? AND is_active = 1
           ORDER BY id DESC""",
        (garment_id,),
    ).fetchall()
    out: dict[str, dict[str, Any]] = {}
    for r in rows:
        fn = r["field_name"]
        if fn in out:
            continue
        out[fn] = {
            "field_name": fn,
            "value": json.loads(r["value_json"]),
            "source": r["source"],
            "confidence": r["confidence"],
            "model_revision": r["model_revision"] or "",
            "created_at": r["created_at"],
        }
    return out


def _wear_stats(conn: sqlite3.Connection, garment_id: str, price: float | None) -> tuple[int, str | None, float | None]:
    row = conn.execute(
        """SELECT COUNT(DISTINCT o.id) AS cnt, MAX(o.worn_at) AS last_worn
           FROM outfits o
           JOIN outfit_members om ON om.outfit_id = o.id
           WHERE om.garment_id = ? AND o.status = 'worn'""",
        (garment_id,),
    ).fetchone()
    cnt = int(row["cnt"] or 0) if row else 0
    last_worn = row["last_worn"] if row else None
    cpw = round(price / cnt, 2) if (price is not None and cnt > 0) else None
    return cnt, last_worn, cpw


def record_attribute(
    conn: sqlite3.Connection,
    garment_id: str,
    field_name: str,
    value: Any,
    source: str,
    confidence: float,
    model_revision: str = "",
) -> bool:
    """Persist an attribute record enforcing `user_confirmed > auto_estimated` precedence (Astra T14).

    Returns True if the canonical `garments` column should also be updated, False if an active
    user-confirmed value blocks an incoming automatic prediction.
    """
    if source == "auto_estimated":
        existing_user = conn.execute(
            """SELECT 1 FROM garment_attributes
               WHERE garment_id = ? AND field_name = ? AND source = 'user_confirmed' AND is_active = 1
               LIMIT 1""",
            (garment_id, field_name),
        ).fetchone()
        if existing_user:
            # Store provenance history as inactive so user confirmation always wins!
            conn.execute(
                """INSERT INTO garment_attributes
                   (garment_id, field_name, value_json, source, confidence, model_revision, is_active, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, 0, ?)""",
                (garment_id, field_name, json.dumps(value), source, confidence, model_revision, utc_now_iso()),
            )
            return False

    conn.execute(
        """UPDATE garment_attributes
           SET is_active = 0
           WHERE garment_id = ? AND field_name = ? AND is_active = 1""",
        (garment_id, field_name),
    )
    conn.execute(
        """INSERT INTO garment_attributes
           (garment_id, field_name, value_json, source, confidence, model_revision, is_active, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, ?)""",
        (garment_id, field_name, json.dumps(value), source, confidence, model_revision, utc_now_iso()),
    )
    return True


def serialize_garment(
    conn: sqlite3.Connection,
    row: sqlite3.Row,
    target_iso: str | None = None,
) -> dict[str, Any]:
    gid = row["id"]
    price = row["purchase_price"]
    wear_count, last_worn, cpw = _wear_stats(conn, gid, price)
    return {
        "id": gid,
        "name": row["name"],
        "category": row["category"],
        "subcategory": row["subcategory"] or "",
        "role": row["role"],
        "color_main": row["color_main"] or "",
        "color_main_hex": row["color_main_hex"] or "",
        "color_secondary": json.loads(row["color_secondary_json"] or "[]"),
        "pattern": row["pattern"] or "unknown",
        "fabric": row["fabric"] or "",
        "texture": row["texture"] or "",
        "fit": row["fit"] or "unknown",
        "silhouette": row["silhouette"] or "",
        "length": row["length"] or "",
        "style": row["style"] or "",
        "formality": int(row["formality"] or 2),
        "seasons": json.loads(row["seasons_json"] or "[]"),
        "temp_min_c": row["temp_min_c"],
        "temp_max_c": row["temp_max_c"],
        "occasions": json.loads(row["occasions_json"] or "[]"),
        "is_closed_footwear": (
            None if row["is_closed_footwear"] is None else bool(row["is_closed_footwear"])
        ),
        "rain_friendly": None if row["rain_friendly"] is None else bool(row["rain_friendly"]),
        "hem_clearance": row["hem_clearance"] or "unknown",
        "sleeve_type": row["sleeve_type"] or "",
        "wear_modes": json.loads(row["wear_modes_json"] or "[]"),
        "image_original_url": media_url(row["image_original_path"]),
        "image_processed_url": media_url(row["image_processed_path"]),
        "image_thumb_url": media_url(row["image_thumb_path"]),
        "processing_method": row["processing_method"] or "none",
        "processing_status": row["processing_status"] or "manual",
        "processing_note": row["processing_note"] or "",
        "dominant_palette": json.loads(row["dominant_palette_json"] or "[]"),
        "notes": row["notes"] or "",
        "purchase_price": price,
        "is_sample": bool(row["is_sample"]) if "is_sample" in row.keys() else False,
        "active_status": row["active_status"],
        "current_state": get_garment_state_at(conn, gid, target_iso),
        "wear_count": wear_count,
        "last_worn_at": last_worn,
        "cost_per_wear": cpw,
        "provenance": _load_provenance(conn, gid),
        "revision": int(row["revision"] or 1),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def list_garments(
    conn: sqlite3.Connection,
    search: str = "",
    category: str = "",
    state: str = "",
    color: str = "",
    occasion: str = "",
    include_archived: bool = False,
    target_iso: str | None = None,
    user_id: str | None = None,
    limit: int | None = None,
    offset: int = 0,
) -> list[dict[str, Any]]:
    statuses = ("active", "archived") if include_archived else ("active",)
    placeholders = ",".join("?" for _ in statuses)
    if user_id:
        rows = conn.execute(
            f"SELECT * FROM garments WHERE user_id = ? AND active_status IN ({placeholders}) ORDER BY created_at DESC",
            (user_id, *statuses),
        ).fetchall()
    else:
        rows = conn.execute(
            f"SELECT * FROM garments WHERE active_status IN ({placeholders}) ORDER BY created_at DESC",
            statuses,
        ).fetchall()

    items = [serialize_garment(conn, r, target_iso) for r in rows]
    s = search.strip().lower()
    cat = category.strip().lower()
    col = color.strip().lower()
    occ = occasion.strip().lower()
    st = state.strip().lower()

    out = []
    for g in items:
        if cat and g["category"] != cat and g["role"] != cat:
            continue
        if st and g["current_state"] != st:
            continue
        if occ and occ not in [o.lower() for o in g["occasions"]]:
            continue
        if col:
            hay_col = " ".join([g["color_main"], *g["color_secondary"]]).lower()
            if col not in hay_col:
                continue
        if s:
            hay = " ".join(
                [
                    g["name"],
                    g["category"],
                    g["subcategory"],
                    g["color_main"],
                    *g["color_secondary"],
                    g["fabric"],
                    g["texture"],
                    g["pattern"],
                    g["style"],
                    g["notes"],
                    *g["occasions"],
                ]
            ).lower()
            if s not in hay:
                continue
        out.append(g)
    if offset > 0:
        out = out[offset:]
    if limit is not None:
        out = out[: max(0, limit)]
    return out


def get_garment(
    conn: sqlite3.Connection,
    garment_id: str,
    user_id: str | None = None,
    target_iso: str | None = None,
) -> dict[str, Any] | None:
    if user_id:
        row = conn.execute(
            "SELECT * FROM garments WHERE id = ? AND user_id = ? AND active_status != 'deleted'",
            (garment_id, user_id),
        ).fetchone()
    else:
        row = conn.execute(
            "SELECT * FROM garments WHERE id = ? AND active_status != 'deleted'",
            (garment_id,),
        ).fetchone()
    if not row:
        return None
    return serialize_garment(conn, row, target_iso)


def save_outfit(
    conn: sqlite3.Connection,
    data: dict[str, Any],
    user_id: str = "legacy-owner",
) -> dict[str, Any]:
    oid = f"o_{uuid.uuid4().hex[:12]}"
    now = utc_now_iso()
    status = data.get("status", "saved")
    worn_at = now if status == "worn" else None
    conn.execute(
        """INSERT INTO outfits (
            id, user_id, title, description, template, context_json,
            score_total, evidence_coverage, explanation_json,
            is_saved, is_favourite, status, worn_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)""",
        (
            oid,
            user_id,
            data.get("title", "Saved outfit"),
            data.get("description", ""),
            data.get("template", "separates"),
            json.dumps(data.get("context", {})),
            data.get("score_total"),
            data.get("evidence_coverage"),
            json.dumps(data.get("explanation", {})),
            1 if data.get("is_favourite") else 0,
            status,
            worn_at,
            now,
            now,
        ),
    )
    for idx, gid in enumerate(data.get("garment_ids", [])):
        g_row = conn.execute(
            "SELECT id, role FROM garments WHERE id = ? AND user_id = ? AND active_status != 'deleted'",
            (gid, user_id),
        ).fetchone()
        if not g_row:
            continue
        conn.execute(
            """INSERT INTO outfit_members (outfit_id, garment_id, role, layer_order)
               VALUES (?, ?, ?, ?)""",
            (oid, gid, g_row["role"], idx + 1),
        )
    return {"id": oid, "title": data.get("title", "Saved outfit"), "status": status, "worn_at": worn_at}


def create_garment(
    conn: sqlite3.Connection,
    data: dict[str, Any],
    image_meta: dict[str, Any] | None = None,
    auto_attrs: dict[str, tuple[Any, float]] | None = None,
    model_revision: str = "",
    confirmed_fields: set[str] | None = None,
    user_id: str = "legacy-owner",
) -> dict[str, Any]:
    gid = data.get("id") or f"g_{uuid.uuid4().hex[:12]}"
    now = utc_now_iso()
    cat = (data.get("category") or "shirt").strip().lower().replace(" ", "_").replace("-", "_")
    role = infer_role(cat)

    color_main = data.get("color_main", "")
    color_hex = data.get("color_main_hex") or resolve_garment_color_hex(color_main)
    closed_fw = default_closed_footwear(cat, data.get("is_closed_footwear"))
    rain_ok = None if data.get("rain_friendly") is None else (1 if data.get("rain_friendly") else 0)

    img = image_meta or {}
    conn.execute(
        """INSERT INTO garments (
            id, user_id, name, category, subcategory, role,
            color_main, color_main_hex, color_secondary_json,
            pattern, fabric, texture, fit, silhouette, length, style,
            formality, seasons_json, temp_min_c, temp_max_c, occasions_json,
            is_closed_footwear, rain_friendly, hem_clearance, sleeve_type, wear_modes_json,
            image_original_path, image_processed_path, image_thumb_path,
            processing_method, processing_status, processing_note, image_sha256,
            dominant_palette_json, notes, purchase_price, is_sample, active_status, revision, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)""",
        (
            gid,
            user_id,
            data["name"].strip(),
            cat,
            data.get("subcategory", ""),
            role,
            color_main,
            color_hex,
            json.dumps(data.get("color_secondary", [])),
            data.get("pattern", "unknown"),
            data.get("fabric", ""),
            data.get("texture", ""),
            data.get("fit", "unknown"),
            data.get("silhouette", ""),
            data.get("length", ""),
            data.get("style", ""),
            int(data.get("formality", 2)),
            json.dumps(data.get("seasons", [])),
            data.get("temp_min_c"),
            data.get("temp_max_c"),
            json.dumps(data.get("occasions", [])),
            closed_fw,
            rain_ok,
            data.get("hem_clearance", "unknown"),
            data.get("sleeve_type", ""),
            json.dumps(data.get("wear_modes", ["standard"])),
            img.get("original_rel"),
            img.get("processed_rel"),
            img.get("thumb_rel"),
            img.get("method", "none"),
            img.get("status", "manual"),
            img.get("note", ""),
            img.get("sha256", ""),
            json.dumps(img.get("dominant_palette", [])),
            data.get("notes", ""),
            data.get("purchase_price"),
            1 if data.get("is_sample") else 0,
            "active",
            now,
            now,
        ),
    )

    confirmed = confirmed_fields or set()
    # Record provenance for auto-estimated fields first
    if auto_attrs:
        for fn, (val, conf) in auto_attrs.items():
            if fn not in confirmed:
                record_attribute(conn, gid, fn, val, "auto_estimated", conf, model_revision)

    # Record user-confirmed provenance for supplied fields
    trackable = (
        "category", "color_main", "color_main_hex", "color_secondary", "pattern",
        "fabric", "texture", "fit", "silhouette", "length", "style", "formality",
        "occasions", "seasons", "is_closed_footwear", "rain_friendly",
    )
    for fn in confirmed:
        if fn in trackable and fn in data:
            record_attribute(conn, gid, fn, data[fn], "user_confirmed", 1.0, "user")

    row = conn.execute("SELECT * FROM garments WHERE id = ?", (gid,)).fetchone()
    assert row is not None
    return serialize_garment(conn, row)


def update_garment(
    conn: sqlite3.Connection,
    garment_id: str,
    updates: dict[str, Any],
    user_id: str | None = None,
) -> dict[str, Any] | None:
    if user_id:
        row = conn.execute(
            "SELECT * FROM garments WHERE id = ? AND user_id = ? AND active_status != 'deleted'",
            (garment_id, user_id),
        ).fetchone()
    else:
        row = conn.execute(
            "SELECT * FROM garments WHERE id = ? AND active_status != 'deleted'",
            (garment_id,),
        ).fetchone()
    if row is None:
        return None

    col_map = {
        "name": ("name", lambda v: v.strip()),
        "subcategory": ("subcategory", lambda v: v),
        "color_main": ("color_main", lambda v: v),
        "color_main_hex": ("color_main_hex", lambda v: v),
        "color_secondary": ("color_secondary_json", json.dumps),
        "pattern": ("pattern", lambda v: v),
        "fabric": ("fabric", lambda v: v),
        "texture": ("texture", lambda v: v),
        "fit": ("fit", lambda v: v),
        "silhouette": ("silhouette", lambda v: v),
        "length": ("length", lambda v: v),
        "style": ("style", lambda v: v),
        "formality": ("formality", int),
        "seasons": ("seasons_json", json.dumps),
        "temp_min_c": ("temp_min_c", lambda v: v),
        "temp_max_c": ("temp_max_c", lambda v: v),
        "occasions": ("occasions_json", json.dumps),
        "is_closed_footwear": ("is_closed_footwear", lambda v: None if v is None else (1 if v else 0)),
        "rain_friendly": ("rain_friendly", lambda v: None if v is None else (1 if v else 0)),
        "hem_clearance": ("hem_clearance", lambda v: v),
        "sleeve_type": ("sleeve_type", lambda v: v),
        "wear_modes": ("wear_modes_json", json.dumps),
        "notes": ("notes", lambda v: v),
        "purchase_price": ("purchase_price", lambda v: v),
        "active_status": ("active_status", lambda v: v),
    }

    sets: list[str] = []
    params: list[Any] = []

    if "category" in updates and updates["category"] is not None:
        cat = updates["category"].strip().lower().replace(" ", "_").replace("-", "_")
        sets.extend(["category = ?", "role = ?"])
        params.extend([cat, infer_role(cat)])
        record_attribute(conn, garment_id, "category", cat, "user_confirmed", 1.0, "user")

    if "color_main" in updates and updates["color_main"] and not updates.get("color_main_hex"):
        resolved = resolve_garment_color_hex(updates["color_main"])
        if resolved:
            sets.append("color_main_hex = ?")
            params.append(resolved)

    for key, val in updates.items():
        if key == "category" or key not in col_map:
            continue
        col_name, transform = col_map[key]
        sets.append(f"{col_name} = ?")
        params.append(transform(val))
        if key not in ("name", "notes", "purchase_price", "active_status"):
            record_attribute(conn, garment_id, key, val, "user_confirmed", 1.0, "user")

    if sets:
        sets.extend(["revision = revision + 1", "updated_at = ?"])
        params.append(utc_now_iso())
        params.append(garment_id)
        conn.execute(f"UPDATE garments SET {', '.join(sets)} WHERE id = ?", params)

    updated = conn.execute("SELECT * FROM garments WHERE id = ?", (garment_id,)).fetchone()
    assert updated is not None
    return serialize_garment(conn, updated)


def apply_reprocessed_estimation(
    conn: sqlite3.Connection,
    garment_id: str,
    processed_rel: str,
    thumb_rel: str,
    method: str,
    status: str,
    note: str,
    dominant_palette: list[dict[str, Any]],
    auto_attrs: dict[str, tuple[Any, float]],
    model_revision: str,
) -> dict[str, Any] | None:
    """Update processed image + ONLY non-user-confirmed auto attributes (Astra T14)."""
    row = conn.execute(
        "SELECT * FROM garments WHERE id = ? AND active_status != 'deleted'",
        (garment_id,),
    ).fetchone()
    if row is None:
        return None

    col_updates: dict[str, Any] = {
        "image_processed_path": processed_rel,
        "image_thumb_path": thumb_rel,
        "processing_method": method,
        "processing_status": status,
        "processing_note": note,
        "dominant_palette_json": json.dumps(dominant_palette),
        "updated_at": utc_now_iso(),
    }

    for fn, (val, conf) in auto_attrs.items():
        should_update = record_attribute(
            conn, garment_id, fn, val, "auto_estimated", conf, model_revision
        )
        if not should_update:
            continue
        if fn == "category":
            col_updates["category"] = val
            col_updates["role"] = infer_role(val)
        elif fn == "color_secondary":
            col_updates["color_secondary_json"] = json.dumps(val)
        elif fn in ("color_main", "color_main_hex", "pattern"):
            col_updates[fn] = val

    set_sql = ", ".join(f"{k} = ?" for k in col_updates.keys())
    conn.execute(
        f"UPDATE garments SET {set_sql}, revision = revision + 1 WHERE id = ?",
        [*col_updates.values(), garment_id],
    )
    updated = conn.execute("SELECT * FROM garments WHERE id = ?", (garment_id,)).fetchone()
    assert updated is not None
    return serialize_garment(conn, updated)


def add_state_event(
    conn: sqlite3.Connection,
    garment_id: str,
    state: str,
    effective_from: str | None = None,
    effective_until: str | None = None,
    note: str = "",
    user_id: str | None = None,
) -> dict[str, Any] | None:
    if user_id:
        row = conn.execute(
            "SELECT id FROM garments WHERE id = ? AND user_id = ? AND active_status != 'deleted'",
            (garment_id, user_id),
        ).fetchone()
    else:
        row = conn.execute(
            "SELECT id FROM garments WHERE id = ? AND active_status != 'deleted'",
            (garment_id,),
        ).fetchone()
    if row is None:
        return None
    now = utc_now_iso()
    eff_from = effective_from or now
    cur = conn.execute(
        """INSERT INTO garment_state_events
           (garment_id, state, effective_from, effective_until, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?)""",
        (garment_id, state, eff_from, effective_until, note, now),
    )
    ev = conn.execute("SELECT * FROM garment_state_events WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(ev)


def soft_delete_garment(
    conn: sqlite3.Connection,
    garment_id: str,
    user_id: str | None = None,
) -> dict[str, Any] | None:
    """Tombstone delete and mark affected saved outfits as missing this piece (never delete outfits)."""
    if user_id:
        row = conn.execute(
            "SELECT id, name, category FROM garments WHERE id = ? AND user_id = ? AND active_status != 'deleted'",
            (garment_id, user_id),
        ).fetchone()
    else:
        row = conn.execute(
            "SELECT id, name, category FROM garments WHERE id = ? AND active_status != 'deleted'",
            (garment_id,),
        ).fetchone()
    if not row:
        return None
    label = row["name"] or row["category"]
    conn.execute(
        """UPDATE garments SET active_status = 'deleted', updated_at = ?, revision = revision + 1
           WHERE id = ?""",
        (utc_now_iso(), garment_id),
    )
    affected_rows = conn.execute(
        """SELECT DISTINCT o.id, o.title
           FROM outfit_members om
           JOIN outfits o ON o.id = om.outfit_id
           WHERE om.garment_id = ?""",
        (garment_id,),
    ).fetchall()
    conn.execute(
        """UPDATE outfit_members
           SET is_missing = 1, missing_label = ?
           WHERE garment_id = ?""",
        (label, garment_id),
    )
    return {
        "deleted": True,
        "id": garment_id,
        "affected_outfits": [{"id": r["id"], "title": r["title"]} for r in affected_rows],
    }
