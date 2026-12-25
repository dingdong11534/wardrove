"""Optional India-first starter wardrobe loader (triggered explicitly by user button).

Generates clean minimal flat-lay illustration PNGs via Pillow so cards render crisply
immediately on a fresh install — explicitly labelled as starter sample items so the user
can test Astra's monsoon kurta / office / college / wedding / gap scenarios before uploading
their own clothing photographs.
"""

from __future__ import annotations

import sqlite3
import uuid
from typing import Any

from PIL import Image, ImageDraw

from .config import PROCESSED_DIR, THUMBNAILS_DIR, ensure_dirs
from .services.colour_engine import hex_to_rgb
from .services.wardrobe_service import add_state_event, create_garment


def _make_sample_sprite(category: str, hex_color: str, accent_hex: str | None = None) -> tuple[str, str]:
    """Render a clean transparent flat-lay silhouette PNG for optional sample items."""
    ensure_dirs()
    w, h = 420, 480
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    rgb = hex_to_rgb(hex_color) or (90, 100, 120)
    fill = (*rgb, 255)
    # Subtle darker outline so white garments remain crisp on light backgrounds
    outline = (max(0, rgb[0] - 42), max(0, rgb[1] - 42), max(0, rgb[2] - 42), 255)
    acc = (*((hex_to_rgb(accent_hex) if accent_hex else None) or outline[:3]), 255)

    if category in ("kurta",):
        # Long kurta silhouette
        poly = [(140, 75), (175, 55), (245, 55), (280, 75), (345, 130), (315, 175), (280, 145),
                (285, 420), (135, 420), (140, 145), (105, 175), (75, 130)]
        draw.polygon(poly, fill=fill, outline=outline)
        # Neck placket
        draw.rectangle([201, 56, 219, 155], fill=acc)
    elif category in ("shirt", "overshirt"):
        poly = [(142, 85), (176, 62), (244, 62), (278, 85), (350, 150), (318, 195), (278, 158),
                (278, 375), (142, 375), (142, 158), (102, 195), (70, 150)]
        draw.polygon(poly, fill=fill, outline=outline)
        draw.polygon([(176, 62), (210, 108), (195, 118), (160, 78)], fill=outline)
        draw.polygon([(244, 62), (210, 108), (225, 118), (260, 78)], fill=outline)
        for y in range(130, 355, 42):
            draw.ellipse([206, y, 214, y + 8], fill=acc)
    elif category in ("t_shirt",):
        poly = [(145, 95), (178, 80), (242, 80), (275, 95), (340, 148), (310, 192), (272, 165),
                (272, 365), (148, 365), (148, 165), (110, 192), (80, 148)]
        draw.polygon(poly, fill=fill, outline=outline)
        draw.arc([178, 60, 242, 108], 0, 180, fill=outline, width=4)
    elif category in ("jacket", "blazer"):
        poly = [(132, 80), (178, 58), (242, 58), (288, 80), (358, 175), (324, 215), (285, 160),
                (290, 385), (130, 385), (135, 160), (96, 215), (62, 175)]
        draw.polygon(poly, fill=fill, outline=outline)
        draw.line([(210, 105), (210, 385)], fill=outline, width=4)
    elif category in ("trousers", "chinos", "jeans", "palazzo"):
        is_wide = category == "palazzo"
        leg_out = 305 if is_wide else 285
        leg_in_r = 220 if is_wide else 225
        leg_in_l = 200 if is_wide else 195
        poly = [(138, 65), (282, 65), (leg_out, 420), (leg_in_r, 420), (210, 185),
                (leg_in_l, 420), (420 - leg_out, 420)]
        draw.polygon(poly, fill=fill, outline=outline)
        draw.rectangle([138, 65, 282, 92], fill=outline)
    elif category in ("dress",):
        poly = [(168, 70), (252, 70), (275, 165), (335, 420), (85, 420), (145, 165)]
        draw.polygon(poly, fill=fill, outline=outline)
        draw.rectangle([152, 175, 268, 193], fill=acc)
    elif category in ("dupatta",):
        draw.rounded_rectangle([135, 65, 285, 420], radius=24, fill=fill, outline=outline, width=3)
        draw.rectangle([135, 385, 285, 405], fill=acc)
        draw.rectangle([135, 80, 285, 96], fill=acc)
    elif category in ("shoes", "loafers", "sneakers"):
        # Pair of clean top-side shoes
        draw.rounded_rectangle([65, 220, 200, 315], radius=34, fill=fill, outline=outline, width=3)
        draw.rounded_rectangle([220, 220, 355, 315], radius=34, fill=fill, outline=outline, width=3)
        draw.rounded_rectangle([65, 295, 200, 318], radius=10, fill=acc)
        draw.rounded_rectangle([220, 295, 355, 318], radius=10, fill=acc)
    elif category in ("sandals",):
        draw.rounded_rectangle([65, 248, 200, 305], radius=20, fill=fill, outline=outline, width=3)
        draw.rounded_rectangle([220, 248, 355, 305], radius=20, fill=fill, outline=outline, width=3)
        draw.arc([85, 210, 175, 285], 190, 350, fill=acc, width=9)
        draw.arc([240, 210, 330, 285], 190, 350, fill=acc, width=9)
    else:
        draw.rounded_rectangle([115, 130, 305, 340], radius=32, fill=fill, outline=outline, width=4)

    uid = f"sample_{uuid.uuid4().hex[:10]}"
    proc_name = f"{uid}.png"
    thumb_name = f"{uid}_thumb.png"
    img.save(PROCESSED_DIR / proc_name, format="PNG")
    thumb = img.copy()
    thumb.thumbnail((340, 340), Image.Resampling.LANCZOS)
    thumb.save(THUMBNAILS_DIR / thumb_name, format="PNG")
    return f"processed/{proc_name}", f"thumbnails/{thumb_name}"


SAMPLE_ITEMS: list[dict[str, Any]] = [
    {
        "name": "Indigo Cotton Kurta",
        "category": "kurta",
        "color_main": "indigo",
        "color_main_hex": "#2A3A68",
        "color_secondary": ["ivory"],
        "pattern": "solid",
        "fabric": "cotton",
        "texture": "matte",
        "fit": "regular",
        "silhouette": "straight",
        "length": "knee",
        "style": "smart_casual",
        "formality": 3,
        "seasons": ["summer", "monsoon", "all_season"],
        "temp_min_c": 18,
        "temp_max_c": 38,
        "occasions": ["college", "office", "family_event", "casual", "festival"],
        "rain_friendly": True,
        "notes": "Starter sample item — breathable everyday kurta (replace or delete anytime).",
    },
    {
        "name": "Stone Straight Trousers",
        "category": "trousers",
        "color_main": "stone",
        "color_main_hex": "#C9C0B0",
        "pattern": "solid",
        "fabric": "cotton twill",
        "texture": "crisp",
        "fit": "straight",
        "silhouette": "straight",
        "length": "ankle",
        "style": "smart_casual",
        "formality": 3,
        "seasons": ["all_season", "monsoon", "summer"],
        "temp_min_c": 15,
        "temp_max_c": 38,
        "occasions": ["college", "office", "casual", "interview", "travel"],
        "rain_friendly": True,
        "hem_clearance": "ankle_clear",
        "notes": "Sample item — straight ankle-clear hem dries faster in monsoon spray.",
    },
    {
        "name": "Navy Wide Trousers",
        "category": "trousers",
        "color_main": "navy",
        "color_main_hex": "#1E2A44",
        "pattern": "solid",
        "fabric": "viscose blend",
        "texture": "draped",
        "fit": "relaxed",
        "silhouette": "wide",
        "length": "full",
        "style": "smart_casual",
        "formality": 3,
        "seasons": ["all_season", "winter", "summer"],
        "temp_min_c": 14,
        "temp_max_c": 34,
        "occasions": ["office", "date", "college", "family_event", "party"],
        "rain_friendly": False,
        "hem_clearance": "low",
        "notes": "Sample item — wide full hem; great dry outline, catches spray on wet walks.",
    },
    {
        "name": "Crisp White Oxford Shirt",
        "category": "shirt",
        "color_main": "white",
        "color_main_hex": "#F4F4F2",
        "pattern": "solid",
        "fabric": "cotton",
        "texture": "crisp",
        "fit": "regular",
        "silhouette": "structured",
        "length": "hip",
        "style": "classic",
        "formality": 4,
        "seasons": ["all_season", "summer", "monsoon"],
        "temp_min_c": 16,
        "temp_max_c": 36,
        "occasions": ["office", "interview", "college", "date", "party"],
        "rain_friendly": True,
        "notes": "Sample item — staple formal/smart-casual shirt.",
    },
    {
        "name": "Charcoal Structured Shirt",
        "category": "shirt",
        "color_main": "charcoal",
        "color_main_hex": "#3B3E44",
        "pattern": "solid",
        "fabric": "cotton",
        "texture": "matte",
        "fit": "regular",
        "silhouette": "structured",
        "formality": 4,
        "seasons": ["all_season", "winter", "monsoon"],
        "temp_min_c": 12,
        "temp_max_c": 32,
        "occasions": ["office", "interview", "date", "party"],
        "notes": "Sample item — sharp dark evening/office shirt.",
    },
    {
        "name": "Sage Relaxed T-Shirt",
        "category": "t_shirt",
        "color_main": "sage",
        "color_main_hex": "#8E9E88",
        "pattern": "solid",
        "fabric": "cotton",
        "texture": "soft knit",
        "fit": "relaxed",
        "silhouette": "boxy",
        "formality": 1,
        "seasons": ["summer", "all_season", "monsoon"],
        "temp_min_c": 20,
        "temp_max_c": 42,
        "occasions": ["casual", "everyday", "travel", "college", "gym"],
        "rain_friendly": True,
        "notes": "Sample item — everyday breathable tee.",
    },
    {
        "name": "Dark Indigo Jeans",
        "category": "jeans",
        "color_main": "denim blue",
        "color_main_hex": "#314666",
        "pattern": "solid",
        "fabric": "denim",
        "texture": "twill",
        "fit": "straight",
        "silhouette": "straight",
        "formality": 2,
        "seasons": ["all_season", "winter"],
        "temp_min_c": 10,
        "temp_max_c": 32,
        "occasions": ["casual", "everyday", "college", "date", "travel"],
        "rain_friendly": False,
        "hem_clearance": "ankle_clear",
        "notes": "Sample item — reliable everyday denim.",
    },
    {
        "name": "Olive Linen Overshirt",
        "category": "overshirt",
        "color_main": "olive",
        "color_main_hex": "#5D6642",
        "pattern": "solid",
        "fabric": "linen",
        "texture": "slub weave",
        "fit": "relaxed",
        "silhouette": "structured",
        "formality": 2,
        "seasons": ["all_season", "winter", "monsoon"],
        "temp_min_c": 14,
        "temp_max_c": 30,
        "occasions": ["college", "casual", "travel", "office", "date"],
        "wear_modes": ["open", "closed"],
        "notes": "Sample item — ideal removable layer for AC classrooms & evening commutes.",
    },
    {
        "name": "Rust Border Dupatta",
        "category": "dupatta",
        "color_main": "rust",
        "color_main_hex": "#9F4726",
        "color_secondary": ["gold"],
        "pattern": "patterned",
        "fabric": "cotton silk",
        "texture": "woven",
        "fit": "regular",
        "formality": 4,
        "seasons": ["all_season", "winter", "summer"],
        "occasions": ["wedding", "family_event", "party", "college"],
        "notes": "Sample item — warm focal accent paired with indigo or ivory.",
    },
    {
        "name": "Black Closed Leather Shoes",
        "category": "shoes",
        "color_main": "black",
        "color_main_hex": "#171719",
        "pattern": "solid",
        "fabric": "leather",
        "texture": "smooth",
        "fit": "regular",
        "formality": 4,
        "seasons": ["all_season", "monsoon", "winter"],
        "occasions": ["office", "interview", "college", "wedding", "family_event", "party"],
        "is_closed_footwear": True,
        "rain_friendly": True,
        "notes": "Sample item — satisfies closed-shoe lab & interview requirements.",
    },
    {
        "name": "Off-White Everyday Sneakers",
        "category": "sneakers",
        "color_main": "off white",
        "color_main_hex": "#EFECE4",
        "pattern": "solid",
        "fabric": "canvas",
        "texture": "matte",
        "fit": "regular",
        "formality": 2,
        "seasons": ["all_season", "summer"],
        "occasions": ["casual", "everyday", "college", "travel", "gym"],
        "is_closed_footwear": True,
        "rain_friendly": False,
        "notes": "Sample item — casual closed sneaker.",
    },
    {
        "name": "Tan Open Sandals",
        "category": "sandals",
        "color_main": "tan",
        "color_main_hex": "#B07D52",
        "pattern": "solid",
        "fabric": "leather",
        "texture": "matte",
        "fit": "regular",
        "formality": 2,
        "seasons": ["summer", "monsoon"],
        "occasions": ["casual", "everyday", "family_event"],
        "is_closed_footwear": False,
        "rain_friendly": True,
        "notes": "Sample item — breathable open sandal (fails closed-shoe rules).",
    },
]


def load_sample_wardrobe(conn: sqlite3.Connection, user_id: str | None = None) -> dict[str, Any]:
    """Insert sample starter items if not already loaded (idempotent by name check per user)."""
    if user_id:
        existing_names = {
            r["name"]
            for r in conn.execute(
                "SELECT name FROM garments WHERE user_id = ? AND active_status != 'deleted'",
                (user_id,),
            ).fetchall()
        }
    else:
        existing_names = {
            r["name"]
            for r in conn.execute("SELECT name FROM garments WHERE active_status != 'deleted'").fetchall()
        }
    created: list[dict[str, Any]] = []
    for spec in SAMPLE_ITEMS:
        if spec["name"] in existing_names:
            continue
        sec_hex = "#C59F3E" if "gold" in (spec.get("color_secondary") or []) else (
            "#ECE6D3" if "ivory" in (spec.get("color_secondary") or []) else None
        )
        proc_rel, thumb_rel = _make_sample_sprite(
            spec["category"], spec["color_main_hex"], sec_hex
        )
        g = create_garment(
            conn,
            {**spec, "is_sample": True},
            image_meta={
                "original_rel": None,
                "processed_rel": proc_rel,
                "thumb_rel": thumb_rel,
                "method": "sample-illustration",
                "status": "processed",
                "note": "Generated starter illustration (not an uploaded photo). Replace with your real garments anytime.",
                "dominant_palette": [],
            },
            confirmed_fields={
                "category", "color_main", "color_main_hex", "pattern",
                "fabric", "texture", "fit", "formality", "occasions",
                "seasons", "is_closed_footwear", "rain_friendly",
            },
            user_id=user_id,
        )
        if user_id:
            from .database import utc_now_iso
            now = utc_now_iso()
            for rel, kind in ((proc_rel, "garment_proc"), (thumb_rel, "garment_thumb")):
                aid = f"m_{uuid.uuid4().hex[:18]}"
                conn.execute(
                    """INSERT OR IGNORE INTO media_assets
                       (id, user_id, kind, storage_key, mime_type, byte_size, sha256, created_at)
                       VALUES (?, ?, ?, ?, 'image/png', 0, '', ?)""",
                    (aid, user_id, kind, rel, now),
                )
        created.append(g)

    # Set no artificial laundry locks by default so everything is immediately usable
    return {"created_count": len(created), "items": created}
