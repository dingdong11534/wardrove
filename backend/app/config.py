"""Application configuration for Wardrove MVP (local-first, zero required API keys)."""

from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent  # .../backend
APP_DIR = Path(__file__).resolve().parent

IS_VERCEL = bool(os.environ.get("VERCEL"))
_DEFAULT_DATA_DIR = Path("/tmp/wardrobe_data") if IS_VERCEL else (BASE_DIR / "data")
DATA_DIR = Path(os.environ.get("WARDROBE_DATA_DIR", _DEFAULT_DATA_DIR)).resolve()
DB_PATH = DATA_DIR / "wardrobe.db"

MEDIA_DIR = DATA_DIR / "media"
ORIGINALS_DIR = MEDIA_DIR / "originals"
PROCESSED_DIR = MEDIA_DIR / "processed"
THUMBNAILS_DIR = MEDIA_DIR / "thumbnails"

MODEL_PATH = Path(
    os.environ.get("WARDROBE_BG_MODEL_PATH", APP_DIR / "models" / "u2netp.onnx")
).resolve()

ENABLE_ONNX_BG = os.environ.get("WARDROBE_ENABLE_ONNX_BG", "true").lower() not in (
    "0",
    "false",
    "no",
)

MAX_UPLOAD_BYTES = int(os.environ.get("WARDROBE_MAX_UPLOAD_BYTES", 15 * 1024 * 1024))
MAX_IMAGE_PIXELS = int(os.environ.get("WARDROBE_MAX_IMAGE_PIXELS", 32_000_000))

ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"}
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP", "BMP", "TIFF"}

_DEFAULT_CORS_ORIGINS = [
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "http://127.0.0.1:4173",
    "http://localhost:4173",
]
_EXTRA_CORS = [
    o.strip().rstrip("/")
    for o in os.environ.get("WARDROBE_CORS_ORIGINS", "").split(",")
    if o.strip()
]
CORS_ORIGINS = list(dict.fromkeys(_DEFAULT_CORS_ORIGINS + _EXTRA_CORS))

DEMO_AUTOSEED = os.environ.get(
    "WARDROBE_DEMO_AUTOSEED", "true" if IS_VERCEL else "false"
).lower() in (
    "1",
    "true",
    "yes",
)
DEMO_SEED_DIR = Path(
    os.environ.get("WARDROBE_DEMO_SEED_DIR", "/opt/demo_seed")
).resolve()

# Extensible category metadata: maps each category to a structural role.
CATEGORY_ROLES: dict[str, str] = {
    "shirt": "top",
    "t_shirt": "top",
    "kurta": "top",
    "top": "top",
    "blouse": "top",
    "polo": "top",
    "trousers": "bottom",
    "jeans": "bottom",
    "shorts": "bottom",
    "chinos": "bottom",
    "palazzo": "bottom",
    "skirt": "bottom",
    "joggers": "bottom",
    "leggings": "bottom",
    "dress": "one_piece",
    "jumpsuit": "one_piece",
    "sari": "one_piece",
    "jacket": "layer",
    "blazer": "layer",
    "overshirt": "layer",
    "sweater": "layer",
    "hoodie": "layer",
    "cardigan": "layer",
    "nehru_jacket": "layer",
    "dupatta": "dupatta",
    "scarf": "accessory",
    "shoes": "footwear",
    "sneakers": "footwear",
    "loafers": "footwear",
    "boots": "footwear",
    "sandals": "footwear",
    "flats": "footwear",
    "heels": "footwear",
    "mojari": "footwear",
    "accessories": "accessory",
    "belt": "accessory",
    "bag": "accessory",
    "watch": "accessory",
    "jewellery": "accessory",
}

CLOSED_FOOTWEAR_CATEGORIES = {"shoes", "sneakers", "loafers", "boots", "mojari"}
OPEN_FOOTWEAR_CATEGORIES = {"sandals", "flats", "heels"}

# Default soft weights (sum to 100). Hypotheses for transparent personal testing,
# NOT scientifically validated laws (see Astra 12_RECOMMENDATION_ENGINE_DESIGN.md).
DEFAULT_WEIGHTS: dict[str, float] = {
    "occasion": 25.0,
    "exposure": 25.0,
    "comfort": 15.0,
    "composition": 20.0,
    "taste": 10.0,
    "rotation": 5.0,
}

OCCASION_WEIGHT_PRESETS: dict[str, dict[str, float]] = {
    "wet_commute": {
        "occasion": 25.0,
        "exposure": 30.0,
        "comfort": 15.0,
        "composition": 15.0,
        "taste": 10.0,
        "rotation": 5.0,
    },
    "dry_social": {
        "occasion": 25.0,
        "exposure": 10.0,
        "comfort": 15.0,
        "composition": 25.0,
        "taste": 15.0,
        "rotation": 10.0,
    },
    "interview": {
        "occasion": 35.0,
        "exposure": 15.0,
        "comfort": 15.0,
        "composition": 20.0,
        "taste": 10.0,
        "rotation": 5.0,
    },
    "gym": {
        "occasion": 20.0,
        "exposure": 25.0,
        "comfort": 35.0,
        "composition": 5.0,
        "taste": 10.0,
        "rotation": 5.0,
    },
    "travel": {
        "occasion": 15.0,
        "exposure": 25.0,
        "comfort": 30.0,
        "composition": 15.0,
        "taste": 10.0,
        "rotation": 5.0,
    },
}


def ensure_dirs() -> None:
    """Create persistent storage directories if missing."""
    for directory in (DATA_DIR, MEDIA_DIR, ORIGINALS_DIR, PROCESSED_DIR, THUMBNAILS_DIR):
        directory.mkdir(parents=True, exist_ok=True)
