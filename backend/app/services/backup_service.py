"""Portable per-user JSON + media ZIP export (explicitly excludes encrypted API keys & sessions)."""

from __future__ import annotations

import io
import json
import sqlite3
import zipfile
from typing import Any

from ..config import MEDIA_DIRS_BY_FOLDER
from ..database import utc_now_iso


def export_wardrobe_manifest(conn: sqlite3.Connection, user_id: str | None = None) -> dict[str, Any]:
    """Export user's wardrobe data ONLY. NEVER includes ai_api_keys, sessions, or password hashes."""
    if user_id:
        garments = [dict(r) for r in conn.execute("SELECT * FROM garments WHERE user_id = ?", (user_id,)).fetchall()]
        gids = [g["id"] for g in garments]
        g_ph = ",".join("?" for _ in gids)
        attrs = [dict(r) for r in conn.execute(f"SELECT * FROM garment_attributes WHERE garment_id IN ({g_ph})", gids).fetchall()] if gids else []
        events = [dict(r) for r in conn.execute(f"SELECT * FROM garment_state_events WHERE garment_id IN ({g_ph})", gids).fetchall()] if gids else []
        outfits = [dict(r) for r in conn.execute("SELECT * FROM outfits WHERE user_id = ?", (user_id,)).fetchall()]
        oids = [o["id"] for o in outfits]
        o_ph = ",".join("?" for _ in oids)
        members = [dict(r) for r in conn.execute(f"SELECT * FROM outfit_members WHERE outfit_id IN ({o_ph})", oids).fetchall()] if oids else []
        dump = {
            "garments": garments,
            "garment_attributes": attrs,
            "garment_state_events": events,
            "user_profile": [dict(r) for r in conn.execute("SELECT * FROM user_profile WHERE user_id = ?", (user_id,)).fetchall()],
            "outfits": outfits,
            "outfit_members": members,
            "planner_entries": [dict(r) for r in conn.execute("SELECT * FROM planner_entries WHERE user_id = ?", (user_id,)).fetchall()],
            "outfit_feedback": [dict(r) for r in conn.execute("SELECT * FROM outfit_feedback WHERE user_id = ?", (user_id,)).fetchall()],
            "wishlist_items": [dict(r) for r in conn.execute("SELECT * FROM wishlist_items WHERE user_id = ?", (user_id,)).fetchall()],
            "scoring_config": [dict(r) for r in conn.execute("SELECT * FROM scoring_config WHERE user_id = ?", (user_id,)).fetchall()],
            "wear_diary_entries": [dict(r) for r in conn.execute("SELECT * FROM wear_diary_entries WHERE user_id = ?", (user_id,)).fetchall()],
        }
    else:
        dump = {}
        for t in (
            "garments", "garment_attributes", "garment_state_events", "user_profile",
            "outfits", "outfit_members", "planner_entries", "outfit_feedback",
            "wishlist_items", "scoring_config", "wear_diary_entries",
        ):
            dump[t] = [dict(r) for r in conn.execute(f"SELECT * FROM {t}").fetchall()]

    return {
        "schema_version": "2.0.0",
        "exported_at": utc_now_iso(),
        "note": "Excludes AI API keys, password hashes, and session tokens by design.",
        "data": dump,
    }


def export_wardrobe_zip_bytes(conn: sqlite3.Connection, user_id: str | None = None) -> bytes:
    """Build an in-memory ZIP containing wardrove_backup.json and ONLY this user's owned media."""
    manifest = export_wardrobe_manifest(conn, user_id=user_id)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("wardrove_backup.json", json.dumps(manifest, indent=2))
        if user_id:
            assets = conn.execute(
                "SELECT storage_key FROM media_assets WHERE user_id = ?", (user_id,)
            ).fetchall()
            for a in assets:
                key = str(a["storage_key"] or "")
                if "/" not in key:
                    continue
                folder, fname = key.split("/", 1)
                base = MEDIA_DIRS_BY_FOLDER.get(folder)
                if not base:
                    continue
                path = (base / fname).resolve()
                if path.parent == base.resolve() and path.is_file():
                    zf.write(path, arcname=f"media/{folder}/{fname}")
    return buf.getvalue()
