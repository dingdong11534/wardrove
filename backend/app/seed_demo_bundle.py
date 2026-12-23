"""Build a pre-processed CC/PD demo seed bundle (DB + media) at Docker build time.

Usage:
    WARDROBE_DATA_DIR=/opt/demo_seed python -m app.seed_demo_bundle

Uses only the 11 verified Wikimedia Commons photographs inside `backend/sample_photos/`
(credited in `SOURCES.md`), running the exact same image-processing and attribute
extraction pipeline as user uploads so ephemeral deployments start instantly with crisp
`u2netp-onnx` cutouts instead of spending cold-start CPU time.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

from .config import BASE_DIR, DB_PATH, ensure_dirs
from .database import db_session, init_db
from .services.classifier import estimate_garment_attributes
from .services.colour_engine import resolve_garment_color_hex
from .services.image_processing import process_uploaded_garment_image
from .services.wardrobe_service import create_garment

DEMO_SAMPLE_ITEMS: list[dict[str, Any]] = [
    {
        "file": "blue_khadi_kurta.jpg",
        "name": "Blue Khadi Kurta",
        "category": "kurta",
        "formality": 3,
        "occasions": ["college", "office", "family_event", "casual"],
    },
    {
        "file": "chino_pants.jpg",
        "name": "Chino Trousers",
        "category": "chinos",
        "formality": 3,
        "occasions": ["college", "office", "casual", "interview"],
    },
    {
        "file": "blue_business_shirt.jpg",
        "name": "Blue Business Shirt",
        "category": "shirt",
        "formality": 4,
        "occasions": ["office", "interview", "college"],
    },
    {
        "file": "jeans.jpg",
        "name": "Classic Blue Jeans",
        "category": "jeans",
        "formality": 2,
        "occasions": ["casual", "everyday", "college", "travel", "date"],
    },
    {
        "file": "t_shirt.jpg",
        "name": "White Flat-Lay T-Shirt",
        "category": "t_shirt",
        "formality": 1,
        "occasions": ["casual", "everyday", "college", "gym", "travel"],
    },
    {
        "file": "classic_dress.jpg",
        "name": "Structured Dress",
        "category": "dress",
        "formality": 3,
        "occasions": ["date", "party", "office", "family_event"],
    },
    {
        "file": "woven_dupatta.jpg",
        "name": "Woven Dupatta",
        "category": "dupatta",
        "formality": 4,
        "occasions": ["wedding", "family_event", "party"],
    },
    {
        "file": "white_shoes.jpg",
        "name": "White Casual Shoes",
        "category": "sneakers",
        "formality": 2,
        "occasions": ["casual", "everyday", "college", "travel"],
    },
    {
        "file": "canvas_sneakers.jpg",
        "name": "Canvas Low Sneakers",
        "category": "sneakers",
        "formality": 2,
        "occasions": ["casual", "everyday", "college", "travel"],
    },
    {
        "file": "lake_blue_loafers.jpg",
        "name": "Lake Blue Loafers",
        "category": "loafers",
        "formality": 4,
        "occasions": ["office", "date", "party", "college"],
        # Shadow inside shoe skews automatic clustering toward black; preserve QA correction.
        "color_main": "navy",
        "color_main_hex": "#1E3A5F",
    },
    {
        "file": "black_loafers.jpg",
        "name": "Black Leather Loafers",
        "category": "loafers",
        "formality": 4,
        "occasions": ["office", "interview", "college", "wedding"],
    },
]


def build_bundle(prefer_onnx: bool = True) -> int:
    ensure_dirs()
    init_db()
    sample_dir = BASE_DIR / "sample_photos"
    created = 0
    with db_session() as conn:
        existing = conn.execute(
            "SELECT COUNT(*) AS cnt FROM garments WHERE active_status != 'deleted'"
        ).fetchone()["cnt"]
        if existing > 0:
            print(f"Seed DB already has {existing} garments at {DB_PATH}; skipping.")
            return 0
        for item in DEMO_SAMPLE_ITEMS:
            path = sample_dir / item["file"]
            if not path.is_file():
                print(f"WARN missing sample file: {path}", file=sys.stderr)
                continue
            proc = process_uploaded_garment_image(
                path.read_bytes(), item["file"], prefer_onnx=prefer_onnx
            )
            est = estimate_garment_attributes(proc.rgba_for_analysis)
            auto_attrs = est.attributes

            confirmed = {"category", "formality", "occasions"}
            col = item.get("color_main") or auto_attrs.get("color_main", ("", 0.0))[0]
            hex_val = item.get("color_main_hex") or (
                resolve_garment_color_hex(col)
                if item.get("color_main")
                else auto_attrs.get("color_main_hex", ("", 0.0))[0]
            )
            if item.get("color_main"):
                confirmed.add("color_main")
            if item.get("color_main_hex"):
                confirmed.add("color_main_hex")

            data = {
                "name": item["name"],
                "category": item["category"],
                "color_main": col,
                "color_main_hex": hex_val,
                "color_secondary": auto_attrs.get("color_secondary", ([], 0.0))[0],
                "pattern": auto_attrs.get("pattern", ("unknown", 0.15))[0],
                "fit": "unknown",
                "fabric": "",
                "seasons": [],
                "formality": item["formality"],
                "occasions": item["occasions"],
                "notes": "Sample garment from Wikimedia Commons (see SOURCES.md).",
                "is_sample": True,
            }
            create_garment(
                conn,
                data,
                image_meta={
                    "original_rel": proc.original_rel,
                    "processed_rel": proc.processed_rel,
                    "thumb_rel": proc.thumb_rel,
                    "method": proc.method,
                    "status": proc.status,
                    "note": proc.note,
                    "sha256": proc.sha256,
                    "dominant_palette": est.dominant_palette,
                },
                auto_attrs=auto_attrs,
                model_revision=est.model_revision,
                confirmed_fields=confirmed,
            )
            created += 1
            print(f"Seeded {item['name']} ({proc.method})")
    return created


if __name__ == "__main__":
    total = build_bundle()
    print(f"Demo seed complete: {total} sample garments written to {DB_PATH}")
