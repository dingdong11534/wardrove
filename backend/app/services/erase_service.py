"""Selective data erasure preview & execution service.

Enforces the exact rules specified by the owner:
- sample_items: erases sample garments & their images; keeps owner garments (marks missing piece on affected outfits).
- outfits: erases saved outfits & their planner slots; keeps garments.
- planner: erases planned days; keeps outfits & garments.
- wear_history: clears wear counts, worn_at dates, and worn feedback; keeps garments & outfits.
- preferences: resets styling preferences, scoring weights, and theme; keeps wardrobe data.
- all_garments: erases every garment, image & cutout, plus dependent outfits, planner, and wear history; keeps preferences.
- everything: all of the above (leaves the app itself ready to start fresh).

Media deletion is strictly confined inside MEDIA_DIR.
"""

from __future__ import annotations

import json
import sqlite3
from typing import Any

from ..config import DEFAULT_WEIGHTS
from ..database import utc_now_iso
from .image_processing import resolve_safe_media_path


def _effective_flags(sel: dict[str, bool]) -> dict[str, bool]:
    ev = bool(sel.get("everything"))
    all_g = ev or bool(sel.get("all_garments"))
    return {
        "sample_items": ev or all_g or bool(sel.get("sample_items")),
        "all_garments": all_g,
        "outfits": ev or all_g or bool(sel.get("outfits")),
        "planner": ev or all_g or bool(sel.get("outfits")) or bool(sel.get("planner")),
        "wear_history": ev or all_g or bool(sel.get("wear_history")),
        "preferences": ev or bool(sel.get("preferences")),
        "everything": ev,
    }


def _garment_media_rels(row: sqlite3.Row) -> list[str]:
    out = []
    for col in ("image_original_path", "image_processed_path", "image_thumb_path"):
        val = row[col]
        if val:
            out.append(val)
    return out


def _delete_unreferenced_media(conn: sqlite3.Connection, candidates: list[str], user_id: str | None = None) -> int:
    if not candidates:
        return 0
    still_used: set[str] = set()
    for r in conn.execute(
        "SELECT image_original_path, image_processed_path, image_thumb_path FROM garments"
    ).fetchall():
        for col in ("image_original_path", "image_processed_path", "image_thumb_path"):
            if r[col]:
                still_used.add(r[col])
    if user_id:
        for rel in set(candidates):
            if rel not in still_used:
                conn.execute("DELETE FROM media_assets WHERE user_id = ? AND storage_key = ?", (user_id, rel))
    for r in conn.execute("SELECT storage_key FROM media_assets").fetchall():
        if r["storage_key"]:
            still_used.add(r["storage_key"])
    removed = 0
    for rel in set(candidates):
        if rel in still_used:
            continue
        p = resolve_safe_media_path(rel)
        if p and p.is_file():
            try:
                p.unlink()
                removed += 1
            except OSError:
                pass
    return removed


def preview_erase(conn: sqlite3.Connection, selection: dict[str, bool], user_id: str) -> dict[str, Any]:
    flags = _effective_flags(selection)

    total_garments = int(
        conn.execute(
            "SELECT COUNT(*) FROM garments WHERE user_id = ? AND active_status != 'deleted'",
            (user_id,),
        ).fetchone()[0]
    )
    sample_garments = int(
        conn.execute(
            "SELECT COUNT(*) FROM garments WHERE user_id = ? AND active_status != 'deleted' AND is_sample = 1",
            (user_id,),
        ).fetchone()[0]
    )
    own_garments = total_garments - sample_garments
    total_outfits = int(conn.execute("SELECT COUNT(*) FROM outfits WHERE user_id = ?", (user_id,)).fetchone()[0])
    total_planner = int(conn.execute("SELECT COUNT(*) FROM planner_entries WHERE user_id = ?", (user_id,)).fetchone()[0])
    total_worn_outfits = int(
        conn.execute(
            "SELECT COUNT(*) FROM outfits WHERE user_id = ? AND (status = 'worn' OR worn_at IS NOT NULL)",
            (user_id,),
        ).fetchone()[0]
    )
    total_worn_fb = int(
        conn.execute(
            "SELECT COUNT(*) FROM outfit_feedback WHERE user_id = ? AND feedback_type = 'worn'",
            (user_id,),
        ).fetchone()[0]
    )
    total_diary = int(
        conn.execute("SELECT COUNT(*) FROM wear_diary_entries WHERE user_id = ?", (user_id,)).fetchone()[0]
    )
    total_wishlist = int(conn.execute("SELECT COUNT(*) FROM wishlist_items WHERE user_id = ?", (user_id,)).fetchone()[0])

    erase_garments = (
        total_garments
        if flags["all_garments"]
        else (sample_garments if flags["sample_items"] else 0)
    )
    keep_garments = total_garments - erase_garments

    # Count images to remove
    if flags["all_garments"]:
        g_rows = conn.execute(
            "SELECT image_original_path, image_processed_path, image_thumb_path FROM garments WHERE user_id = ?",
            (user_id,),
        ).fetchall()
    elif flags["sample_items"]:
        g_rows = conn.execute(
            "SELECT image_original_path, image_processed_path, image_thumb_path FROM garments WHERE user_id = ? AND is_sample = 1",
            (user_id,),
        ).fetchall()
    else:
        g_rows = []
    image_file_count = len({rel for r in g_rows for rel in _garment_media_rels(r)})

    # Affected outfits when erasing ONLY sample items (kept, missing pieces marked)
    affected_outfits: list[dict[str, Any]] = []
    if flags["sample_items"] and not flags["outfits"] and not flags["all_garments"]:
        rows = conn.execute(
            """SELECT DISTINCT o.id, o.title, g.name AS garment_name
               FROM outfit_members om
               JOIN outfits o ON o.id = om.outfit_id
               JOIN garments g ON g.id = om.garment_id
               WHERE o.user_id = ? AND g.user_id = ? AND g.is_sample = 1
               ORDER BY o.title""",
            (user_id, user_id),
        ).fetchall()
        grouped: dict[str, dict[str, Any]] = {}
        for r in rows:
            item = grouped.setdefault(r["id"], {"id": r["id"], "title": r["title"], "missing_pieces": []})
            item["missing_pieces"].append(r["garment_name"])
        affected_outfits = list(grouped.values())

    erase_outfits = total_outfits if flags["outfits"] else 0
    keep_outfits = total_outfits - erase_outfits
    erase_planner = total_planner if flags["planner"] else 0
    keep_planner = total_planner - erase_planner
    erase_wear = (total_worn_outfits + total_worn_fb + total_diary) if flags["wear_history"] else 0
    erase_prefs = flags["preferences"]

    return {
        "flags": flags,
        "will_erase": {
            "garments": erase_garments,
            "sample_garments": sample_garments if flags["sample_items"] else 0,
            "own_garments": own_garments if flags["all_garments"] else 0,
            "image_files": image_file_count,
            "outfits": erase_outfits,
            "planner_days": erase_planner,
            "wear_records": erase_wear,
            "preferences_and_theme": erase_prefs,
            "wishlist_items": total_wishlist if flags["everything"] else 0,
        },
        "will_keep": {
            "garments": keep_garments,
            "own_garments": 0 if flags["all_garments"] else own_garments,
            "outfits": keep_outfits,
            "planner_days": keep_planner,
            "preferences_and_theme": not erase_prefs,
        },
        "affected_outfits": affected_outfits,
        "warning": "Erasing cannot be undone. Export a backup (JSON and images) first if you want a copy.",
    }


def execute_erase(conn: sqlite3.Connection, selection: dict[str, bool], user_id: str) -> dict[str, Any]:
    preview = preview_erase(conn, selection, user_id=user_id)
    flags = preview["flags"]
    now = utc_now_iso()
    media_to_delete: list[str] = []

    if flags["planner"]:
        conn.execute("DELETE FROM planner_entries WHERE user_id = ?", (user_id,))

    if flags["outfits"]:
        conn.execute(
            "DELETE FROM outfit_members WHERE outfit_id IN (SELECT id FROM outfits WHERE user_id = ?)",
            (user_id,),
        )
        conn.execute("DELETE FROM outfits WHERE user_id = ?", (user_id,))
        conn.execute("DELETE FROM outfit_feedback WHERE user_id = ?", (user_id,))

    if flags["wear_history"]:
        conn.execute("DELETE FROM wear_diary_entries WHERE user_id = ?", (user_id,))
        if not flags["outfits"]:
            conn.execute(
                "UPDATE outfits SET status = 'saved', worn_at = NULL, updated_at = ? WHERE user_id = ? AND status = 'worn'",
                (now, user_id),
            )
            conn.execute(
                "DELETE FROM outfit_feedback WHERE user_id = ? AND feedback_type = 'worn'",
                (user_id,),
            )

    if flags["all_garments"]:
        rows = conn.execute(
            "SELECT image_original_path, image_processed_path, image_thumb_path FROM garments WHERE user_id = ?",
            (user_id,),
        ).fetchall()
        for r in rows:
            media_to_delete.extend(_garment_media_rels(r))
        conn.execute(
            "DELETE FROM garment_attributes WHERE garment_id IN (SELECT id FROM garments WHERE user_id = ?)",
            (user_id,),
        )
        conn.execute(
            "DELETE FROM garment_state_events WHERE garment_id IN (SELECT id FROM garments WHERE user_id = ?)",
            (user_id,),
        )
        conn.execute("DELETE FROM garments WHERE user_id = ?", (user_id,))
    elif flags["sample_items"]:
        sample_rows = conn.execute(
            "SELECT id, name, category, image_original_path, image_processed_path, image_thumb_path FROM garments WHERE user_id = ? AND is_sample = 1",
            (user_id,),
        ).fetchall()
        for r in sample_rows:
            media_to_delete.extend(_garment_media_rels(r))
            # Mark missing piece on any kept outfit before deleting the garment row
            conn.execute(
                """UPDATE outfit_members
                   SET is_missing = 1, missing_label = ?, garment_id = NULL
                   WHERE garment_id = ?""",
                (r["name"] or r["category"], r["id"]),
            )
            conn.execute("DELETE FROM garments WHERE id = ? AND user_id = ?", (r["id"], user_id))

    if flags["preferences"]:
        conn.execute(
            """UPDATE user_profile SET
                display_name = '',
                height_cm = NULL,
                optional_measurements_json = '{}',
                fit_preferences_json = '[]',
                preferred_colours_json = '[]',
                disliked_colours_json = '[]',
                preferred_silhouettes_json = '[]',
                preferred_styles_json = '[]',
                preferred_formality = NULL,
                comfort_requirements_json = '[]',
                disliked_combinations_json = '[]',
                lifestyle_notes = '',
                theme = 'light',
                updated_at = ?
               WHERE user_id = ?""",
            (now, user_id),
        )
        conn.execute(
            "UPDATE scoring_config SET weights_json = ?, diversity_lambda = 5.0, updated_at = ? WHERE user_id = ?",
            (json.dumps(DEFAULT_WEIGHTS), now, user_id),
        )
        conn.execute("DELETE FROM learned_preferences WHERE user_id = ?", (user_id,))

    if flags["everything"]:
        conn.execute("DELETE FROM wishlist_items WHERE user_id = ?", (user_id,))
        conn.execute("DELETE FROM chat_threads WHERE user_id = ?", (user_id,))

    removed_files = _delete_unreferenced_media(conn, media_to_delete, user_id=user_id)
    return {
        "erased": True,
        "removed_image_files": removed_files,
        "summary": preview,
    }
