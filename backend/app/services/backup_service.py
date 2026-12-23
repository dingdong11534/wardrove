"""Portable JSON + media ZIP export (single-owner local archive)."""

from __future__ import annotations

import io
import json
import sqlite3
import zipfile
from typing import Any

from ..config import MEDIA_DIR
from ..database import utc_now_iso


def export_wardrobe_manifest(conn: sqlite3.Connection) -> dict[str, Any]:
    tables = [
        "garments",
        "garment_attributes",
        "garment_state_events",
        "user_profile",
        "outfits",
        "outfit_members",
        "planner_entries",
        "outfit_feedback",
        "wishlist_items",
        "scoring_config",
    ]
    dump: dict[str, list[dict[str, Any]]] = {}
    for t in tables:
        rows = conn.execute(f"SELECT * FROM {t}").fetchall()
        dump[t] = [dict(r) for r in rows]

    return {
        "schema_version": "1.1.0",
        "exported_at": utc_now_iso(),
        "note": "Includes garments (with sample flag), attributes, state events, outfits (with missing-piece flags), planner, feedback, wishlist, profile, theme, and scoring config.",
        "data": dump,
    }


def export_wardrobe_zip_bytes(conn: sqlite3.Connection) -> bytes:
    """Build an in-memory ZIP containing wardrove_backup.json and every stored media image."""
    manifest = export_wardrobe_manifest(conn)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("wardrove_backup.json", json.dumps(manifest, indent=2))
        if MEDIA_DIR.exists():
            for folder in ("originals", "processed", "thumbnails"):
                sub = MEDIA_DIR / folder
                if not sub.exists():
                    continue
                for path in sorted(sub.iterdir()):
                    if path.is_file():
                        zf.write(path, arcname=f"media/{folder}/{path.name}")
    return buf.getvalue()
