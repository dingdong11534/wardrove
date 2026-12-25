"""40-piece private guest wardrobe seeder (free-licence photos credited in SOURCES.md).

Uses the 11 verified Wikimedia Commons photographs in `backend/sample_photos/` (listed in
`SOURCES.md`) for core staples and generates distinct, clearly labeled color-shifted
cutout derivatives locally for the remaining guest slots (covering tops, bottoms, one-pieces,
footwear, layers, dupattas, and accessories including Indian wear).
Zero hotlinking, zero unverified URLs, zero extra MB of downloaded files on disk.
"""

from __future__ import annotations

import hashlib
import io
import sqlite3
import uuid
from typing import Any

import numpy as np
from PIL import Image

from ..config import BASE_DIR, ORIGINALS_DIR, PROCESSED_DIR, THUMBNAILS_DIR, ensure_dirs
from ..database import utc_now_iso
from .colour_engine import hex_to_rgb, resolve_garment_color_hex
from .wardrobe_service import create_garment

# 40 distinct guest wardrobe pieces across every role, including Indian & casual/office/festive wear.
GUEST_40_CATALOG: list[dict[str, Any]] = [
    # --- Tops (10) ---
    {"file": "blue_khadi_kurta.jpg", "name": "Blue Khadi Kurta", "category": "kurta", "color": "sky blue", "hex": "#6CA0C8", "formality": 3, "occasions": ["college", "office", "family_event", "casual"], "seasons": ["summer", "all_season"]},
    {"file": "blue_khadi_kurta.jpg", "name": "Ivory Cotton Kurta", "category": "kurta", "color": "ivory", "hex": "#ECE6D3", "formality": 3, "occasions": ["family_event", "wedding", "college", "casual"], "seasons": ["summer", "all_season"], "tint": True},
    {"file": "blue_khadi_kurta.jpg", "name": "Sage Festive Kurta", "category": "kurta", "color": "sage", "hex": "#8E9E88", "formality": 3, "occasions": ["family_event", "party", "college"], "seasons": ["summer", "monsoon", "all_season"], "tint": True},
    {"file": "blue_khadi_kurta.jpg", "name": "Maroon Silk Kurta", "category": "kurta", "color": "maroon", "hex": "#622029", "formality": 4, "occasions": ["wedding", "family_event", "party"], "seasons": ["winter", "all_season"], "tint": True},
    {"file": "blue_business_shirt.jpg", "name": "Blue Oxford Shirt", "category": "shirt", "color": "blue", "hex": "#3B6EA5", "formality": 4, "occasions": ["office", "interview", "college"], "seasons": ["all_season"]},
    {"file": "blue_business_shirt.jpg", "name": "White Crisp Shirt", "category": "shirt", "color": "white", "hex": "#F4F4F2", "formality": 4, "occasions": ["office", "interview", "date", "wedding"], "seasons": ["all_season"], "tint": True},
    {"file": "blue_business_shirt.jpg", "name": "Olive Linen Shirt", "category": "shirt", "color": "olive", "hex": "#5D6642", "formality": 3, "occasions": ["casual", "college", "date", "travel"], "seasons": ["summer", "all_season"], "tint": True},
    {"file": "t_shirt.jpg", "name": "White Everyday Tee", "category": "t_shirt", "color": "white", "hex": "#F4F4F2", "formality": 1, "occasions": ["casual", "everyday", "college", "gym", "travel"], "seasons": ["summer", "all_season"]},
    {"file": "t_shirt.jpg", "name": "Charcoal Crew Tee", "category": "t_shirt", "color": "charcoal", "hex": "#3B3E44", "formality": 1, "occasions": ["casual", "everyday", "gym", "travel"], "seasons": ["all_season"], "tint": True},
    {"file": "t_shirt.jpg", "name": "Navy Pique Polo", "category": "polo", "color": "navy", "hex": "#1E2A44", "formality": 2, "occasions": ["college", "casual", "office", "date"], "seasons": ["summer", "all_season"], "tint": True},
    # --- Bottoms (8) ---
    {"file": "chino_pants.jpg", "name": "Stone Chino Trousers", "category": "chinos", "color": "stone", "hex": "#C9C0B0", "formality": 3, "occasions": ["college", "office", "casual", "interview"], "seasons": ["all_season"]},
    {"file": "chino_pants.jpg", "name": "Navy Tailored Trousers", "category": "trousers", "color": "navy", "hex": "#1E2A44", "formality": 4, "occasions": ["office", "interview", "wedding", "date"], "seasons": ["all_season"], "tint": True},
    {"file": "chino_pants.jpg", "name": "Black Formal Trousers", "category": "trousers", "color": "black", "hex": "#171719", "formality": 5, "occasions": ["interview", "office", "wedding", "party"], "seasons": ["all_season"], "tint": True},
    {"file": "chino_pants.jpg", "name": "Ivory Cotton Palazzo", "category": "palazzo", "color": "ivory", "hex": "#ECE6D3", "formality": 3, "occasions": ["family_event", "wedding", "casual", "college"], "seasons": ["summer", "all_season"], "tint": True},
    {"file": "jeans.jpg", "name": "Classic Blue Jeans", "category": "jeans", "color": "denim blue", "hex": "#4A678A", "formality": 2, "occasions": ["casual", "everyday", "college", "travel", "date"], "seasons": ["all_season"]},
    {"file": "jeans.jpg", "name": "Black Slim Jeans", "category": "jeans", "color": "black", "hex": "#171719", "formality": 2, "occasions": ["casual", "college", "party", "date"], "seasons": ["all_season"], "tint": True},
    {"file": "chino_pants.jpg", "name": "Khaki Chino Shorts", "category": "shorts", "color": "khaki", "hex": "#B6A17E", "formality": 1, "occasions": ["casual", "everyday", "travel", "gym"], "seasons": ["summer"], "tint": True},
    {"file": "classic_dress.jpg", "name": "Rust Pleated Midi Skirt", "category": "skirt", "color": "rust", "hex": "#9F4726", "formality": 3, "occasions": ["date", "office", "family_event", "casual"], "seasons": ["summer", "all_season"], "tint": True},
    # --- One-pieces (4) ---
    {"file": "classic_dress.jpg", "name": "Slate Structured Dress", "category": "dress", "color": "blue", "hex": "#3B6EA5", "formality": 3, "occasions": ["date", "party", "office", "family_event"], "seasons": ["all_season"]},
    {"file": "classic_dress.jpg", "name": "Emerald Wrap Dress", "category": "dress", "color": "emerald", "hex": "#1F7A52", "formality": 4, "occasions": ["date", "party", "wedding", "family_event"], "seasons": ["all_season"], "tint": True},
    {"file": "classic_dress.jpg", "name": "Black Utility Jumpsuit", "category": "jumpsuit", "color": "black", "hex": "#171719", "formality": 3, "occasions": ["party", "travel", "date", "casual"], "seasons": ["all_season"], "tint": True},
    {"file": "woven_dupatta.jpg", "name": "Saffron Woven Sari", "category": "sari", "color": "saffron", "hex": "#E08B23", "formality": 5, "occasions": ["wedding", "family_event", "party"], "seasons": ["all_season"], "tint": True},
    # --- Layers (6) ---
    {"file": "blue_business_shirt.jpg", "name": "Charcoal Single Blazer", "category": "blazer", "color": "charcoal", "hex": "#3B3E44", "formality": 5, "occasions": ["interview", "office", "wedding", "date"], "seasons": ["winter", "all_season"], "tint": True},
    {"file": "blue_business_shirt.jpg", "name": "Sand Nehru Jacket", "category": "nehru_jacket", "color": "beige", "hex": "#D4C2A6", "formality": 4, "occasions": ["wedding", "family_event", "party"], "seasons": ["all_season"], "tint": True},
    {"file": "blue_business_shirt.jpg", "name": "Olive Denim Overshirt", "category": "overshirt", "color": "olive", "hex": "#5D6642", "formality": 2, "occasions": ["casual", "college", "travel"], "seasons": ["winter", "monsoon", "all_season"], "tint": True},
    {"file": "t_shirt.jpg", "name": "Navy Cotton Cardigan", "category": "cardigan", "color": "navy", "hex": "#1E2A44", "formality": 3, "occasions": ["office", "college", "travel"], "seasons": ["winter", "all_season"], "tint": True},
    {"file": "t_shirt.jpg", "name": "Grey Knit Sweater", "category": "sweater", "color": "grey", "hex": "#878B91", "formality": 2, "occasions": ["college", "casual", "office", "travel"], "seasons": ["winter"], "tint": True},
    {"file": "blue_business_shirt.jpg", "name": "Black Weather Shell", "category": "jacket", "color": "black", "hex": "#171719", "formality": 2, "occasions": ["casual", "travel", "college", "everyday"], "seasons": ["monsoon", "winter", "all_season"], "rain_friendly": True, "tint": True},
    # --- Dupattas (2) ---
    {"file": "woven_dupatta.jpg", "name": "Woven Festive Dupatta", "category": "dupatta", "color": "orange", "hex": "#D46B2E", "formality": 4, "occasions": ["wedding", "family_event", "party"], "seasons": ["all_season"]},
    {"file": "woven_dupatta.jpg", "name": "Gold-Border Cream Dupatta", "category": "dupatta", "color": "cream", "hex": "#E8DFC5", "formality": 4, "occasions": ["wedding", "family_event"], "seasons": ["all_season"], "tint": True},
    # --- Footwear (6) ---
    {"file": "white_shoes.jpg", "name": "White Casual Shoes", "category": "sneakers", "color": "white", "hex": "#F4F4F2", "formality": 2, "occasions": ["casual", "everyday", "college", "travel"], "seasons": ["all_season"]},
    {"file": "canvas_sneakers.jpg", "name": "Canvas Low Sneakers", "category": "sneakers", "color": "off white", "hex": "#EFECE4", "formality": 2, "occasions": ["casual", "everyday", "college", "travel"], "seasons": ["all_season"]},
    {"file": "lake_blue_loafers.jpg", "name": "Lake Blue Loafers", "category": "loafers", "color": "navy", "hex": "#1E3A5F", "formality": 4, "occasions": ["office", "date", "party", "college"], "seasons": ["all_season"]},
    {"file": "black_loafers.jpg", "name": "Black Leather Loafers", "category": "loafers", "color": "black", "hex": "#171719", "formality": 4, "occasions": ["office", "interview", "college", "wedding"], "seasons": ["all_season"]},
    {"file": "black_loafers.jpg", "name": "Brown Ankle Boots", "category": "boots", "color": "brown", "hex": "#6B4A34", "formality": 3, "occasions": ["casual", "travel", "date", "college"], "seasons": ["winter", "monsoon", "all_season"], "rain_friendly": True, "tint": True},
    {"file": "lake_blue_loafers.jpg", "name": "Gold Embroidered Mojari", "category": "mojari", "color": "gold", "hex": "#C59F3E", "formality": 5, "occasions": ["wedding", "family_event", "party"], "seasons": ["all_season"], "tint": True},
    # --- Accessories (4) ---
    {"file": "woven_dupatta.jpg", "name": "Indigo Block-Print Scarf", "category": "scarf", "color": "indigo", "hex": "#2A3A68", "formality": 3, "occasions": ["casual", "college", "travel", "office"], "seasons": ["winter", "all_season"], "tint": True},
    {"file": "black_loafers.jpg", "name": "Tan Leather Belt", "category": "belt", "color": "tan", "hex": "#B07D52", "formality": 3, "occasions": ["office", "interview", "college", "wedding"], "seasons": ["all_season"], "tint": True},
    {"file": "black_loafers.jpg", "name": "Black Everyday Tote", "category": "bag", "color": "black", "hex": "#171719", "formality": 3, "occasions": ["college", "office", "travel", "casual"], "seasons": ["all_season"], "tint": True},
    {"file": "canvas_sneakers.jpg", "name": "Silver Classic Watch", "category": "watch", "color": "silver", "hex": "#D0D3D8", "formality": 4, "occasions": ["office", "interview", "date", "wedding", "college"], "seasons": ["all_season"], "tint": True},
]


def _make_tinted_variant_png(src_path: str, target_hex: str) -> tuple[bytes, int, int]:
    """Create a clean WebP/PNG color-shifted variant from a local CC/PD sample photo."""
    rgb_target = hex_to_rgb(target_hex) or (120, 120, 120)
    with Image.open(src_path) as im:
        im = im.convert("RGB")
        im.thumbnail((420, 520), Image.Resampling.LANCZOS)
        arr = np.asarray(im, dtype=np.float32)
        # Preserve luminance contrast & texture folds while gently steering toward target garment color
        lum = (0.299 * arr[..., 0] + 0.587 * arr[..., 1] + 0.114 * arr[..., 2]) / 255.0
        # Keep near-white background untouched so cutout cards stay clean
        is_bg = (lum > 0.92) & (np.std(arr, axis=-1) < 10.0)
        tinted = np.empty_like(arr)
        for ch in range(3):
            tinted[..., ch] = np.clip(lum * 1.12 * rgb_target[ch], 0, 255)
        out_arr = np.where(is_bg[..., None], 250.0, 0.72 * tinted + 0.28 * arr).astype(np.uint8)
        out_img = Image.fromarray(out_arr, mode="RGB")
        buf = io.BytesIO()
        out_img.save(buf, format="WEBP", quality=82, method=4)
        return buf.getvalue(), out_img.width, out_img.height


def seed_guest_wardrobe(conn: sqlite3.Connection, user_id: str) -> int:
    """Seed 40 private sample garments for a guest user, referencing verified local files."""
    ensure_dirs()
    sample_dir = BASE_DIR / "sample_photos"
    now = utc_now_iso()

    # Reuse existing legacy processed PNGs when available so guest creation is near-instant!
    cached_by_file: dict[str, tuple[bytes, int, int]] = {}
    created = 0

    for item in GUEST_40_CATALOG:
        src_path = sample_dir / item["file"]
        if not src_path.is_file():
            continue

        gid = uuid.uuid4().hex
        if item.get("tint"):
            raw_bytes, w, h = _make_tinted_variant_png(str(src_path), item["hex"])
            rel = f"thumbnails/guest_{user_id[:6]}_{gid[:10]}.webp"
            out_path = THUMBNAILS_DIR / rel.split("/", 1)[1]
            out_path.write_bytes(raw_bytes)
            mime = "image/webp"
            method = "guest-swatch"
            note = "Color-derived sample preview from verified Wikimedia Commons base photo (SOURCES.md)."
        else:
            cache_key = item["file"]
            if cache_key not in cached_by_file:
                with Image.open(src_path) as im:
                    im = im.convert("RGB")
                    im.thumbnail((420, 520), Image.Resampling.LANCZOS)
                    buf = io.BytesIO()
                    im.save(buf, format="WEBP", quality=84, method=4)
                    cached_by_file[cache_key] = (buf.getvalue(), im.width, im.height)
            raw_bytes, w, h = cached_by_file[cache_key]
            rel = f"thumbnails/guest_{user_id[:6]}_{gid[:10]}.webp"
            out_path = THUMBNAILS_DIR / rel.split("/", 1)[1]
            out_path.write_bytes(raw_bytes)
            mime = "image/webp"
            method = "sample-photo"
            note = "Sample garment from Wikimedia Commons (see SOURCES.md)."

        sha = hashlib.sha256(raw_bytes).hexdigest()
        asset_id = uuid.uuid4().hex[:24]
        conn.execute(
            """INSERT INTO media_assets
               (id, user_id, kind, storage_key, mime_type, byte_size, sha256, width, height, created_at)
               VALUES (?, ?, 'garment_thumb', ?, ?, ?, ?, ?, ?, ?)""",
            (asset_id, user_id, rel, mime, len(raw_bytes), sha, w, h, now),
        )

        col = item["color"]
        hx = item["hex"] or resolve_garment_color_hex(col)
        create_garment(
            conn,
            {
                "name": item["name"],
                "category": item["category"],
                "color_main": col,
                "color_main_hex": hx,
                "pattern": "solid",
                "formality": item["formality"],
                "occasions": item["occasions"],
                "seasons": item.get("seasons", ["all_season"]),
                "rain_friendly": item.get("rain_friendly"),
                "notes": note,
                "is_sample": True,
            },
            user_id=user_id,
            image_meta={
                "original_rel": None,
                "processed_rel": rel,
                "thumb_rel": rel,
                "method": method,
                "status": "ready",
                "note": note,
                "sha256": sha,
                "dominant_palette": [{"hex": hx, "name": col, "share": 1.0, "lab": [50, 0, 0], "lch": {"L": 50, "C": 10, "h": 0}, "approx_tone": "PCCS-inspired sample", "temperature": "neutral", "is_neutral": False}],
            },
            auto_attrs={},
            model_revision="guest-seed-v1",
            confirmed_fields={"category", "formality", "occasions", "color_main", "color_main_hex"},
        )
        created += 1
    return created
