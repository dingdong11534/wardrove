"""Application configuration for Wardrove (local SQLite default; pluggable cloud env vars)."""

from __future__ import annotations

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent  # .../backend
APP_DIR = Path(__file__).resolve().parent


def _load_dotenv_file(path: Path) -> None:
    """Minimal stdlib loader for `backend/.env` (never overrides real env vars, never logs values)."""
    if not path.is_file():
        return
    try:
        for raw_line in path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip()
            if (val.startswith('"') and val.endswith('"')) or (val.startswith("'") and val.endswith("'")):
                val = val[1:-1]
            if key and key not in os.environ:
                os.environ[key] = val
    except OSError:
        pass


_load_dotenv_file(BASE_DIR / ".env")

IS_VERCEL = bool(os.environ.get("VERCEL"))
IS_PROD = IS_VERCEL or os.environ.get("WARDROBE_ENV", "").lower() == "production"
_DEFAULT_DATA_DIR = Path("/tmp/wardrobe_data") if IS_VERCEL else (BASE_DIR / "data")
DATA_DIR = Path(os.environ.get("WARDROBE_DATA_DIR", _DEFAULT_DATA_DIR)).resolve()
DB_PATH = DATA_DIR / "wardrobe.db"

MEDIA_DIR = DATA_DIR / "media"
ORIGINALS_DIR = MEDIA_DIR / "originals"
PROCESSED_DIR = MEDIA_DIR / "processed"
THUMBNAILS_DIR = MEDIA_DIR / "thumbnails"
DIARY_MEDIA_DIR = MEDIA_DIR / "diary"
PROFILE_MEDIA_DIR = MEDIA_DIR / "profile"
CHAT_MEDIA_DIR = MEDIA_DIR / "chat"

MEDIA_DIRS_BY_FOLDER: dict[str, Path] = {
    "originals": ORIGINALS_DIR,
    "processed": PROCESSED_DIR,
    "thumbnails": THUMBNAILS_DIR,
    "diary": DIARY_MEDIA_DIR,
    "profile": PROFILE_MEDIA_DIR,
    "chat": CHAT_MEDIA_DIR,
}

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

# All 9 accepted raster image formats; SVG is explicitly forbidden everywhere.
ALLOWED_EXTENSIONS = {
    ".jpg",
    ".jpeg",
    ".png",
    ".webp",
    ".gif",
    ".bmp",
    ".tif",
    ".tiff",
    ".heic",
    ".heif",
    ".avif",
}
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP", "GIF", "BMP", "TIFF", "HEIF", "AVIF"}

# Session & guest settings
SESSION_COOKIE_NAME = "wardrove_session"
CSRF_COOKIE_NAME = "wardrove_csrf"
SESSION_TTL_DAYS = int(os.environ.get("WARDROBE_SESSION_TTL_DAYS", "30"))
GUEST_TTL_HOURS = int(os.environ.get("WARDROBE_GUEST_TTL_HOURS", "48"))
COOKIE_SECURE = os.environ.get(
    "WARDROBE_COOKIE_SECURE", "true" if IS_PROD else "false"
).lower() in ("1", "true", "yes")

# Master secret for AES-256-GCM encryption of per-account AI API keys.
# Refuses to save keys if missing!
API_KEY_MASTER_SECRET = os.environ.get("API_KEY_MASTER_SECRET", "").strip()

# Owner account email (matched case-insensitively) that alone may use backend env key slots.
OWNER_USERNAME = os.environ.get("OWNER_USERNAME", "").strip().lower()

# Provider key caps per user Settings account
PROVIDER_KEY_LIMITS: dict[str, int] = {"gemini": 3, "xai": 3, "groq": 1}

# Ordered owner env slots (empty slots skipped automatically). NEVER logged or sent to browser.
OWNER_ENV_KEY_DEFS: list[tuple[str, str]] = [
    ("OWNER_GEMINI_API_KEY_1", "gemini"),
    ("OWNER_GEMINI_API_KEY_2", "gemini"),
    ("OWNER_GEMINI_API_KEY_3", "gemini"),
    ("OWNER_XAI_API_KEY_1", "xai"),
    ("OWNER_XAI_API_KEY_2", "xai"),
    ("OWNER_XAI_API_KEY_3", "xai"),
    ("OWNER_GROQ_API_KEY", "groq"),
]


def get_owner_env_keys() -> list[dict[str, str]]:
    """Return configured non-empty owner env key entries in exact rotation order."""
    out: list[dict[str, str]] = []
    for slot_name, provider in OWNER_ENV_KEY_DEFS:
        val = os.environ.get(slot_name, "").strip()
        if val:
            out.append({"slot_name": slot_name, "provider": provider, "value": val, "last4": val[-4:]})
    return out


DEFAULT_RATE_LIMIT_COOLDOWN_SECONDS = int(os.environ.get("WARDROBE_KEY_COOLDOWN_SECONDS", "60"))

# Auth mode: require authentication for user-facing endpoints (can be bypassed only inside legacy unit fixtures via helper).
LOGIN_MAX_ATTEMPTS = int(os.environ.get("WARDROBE_LOGIN_MAX_ATTEMPTS", "10"))
LOGIN_WINDOW_MINUTES = int(os.environ.get("WARDROBE_LOGIN_WINDOW_MINUTES", "15"))

# Maximum tool-calling rounds per stylist chat message
MAX_AI_TOOL_ROUNDS = int(os.environ.get("WARDROBE_MAX_AI_TOOL_ROUNDS", "4"))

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
).lower() in ("1", "true", "yes")
DEMO_SEED_DIR = Path(
    os.environ.get("WARDROBE_DEMO_SEED_DIR", "/opt/demo_seed")
).resolve()

# Persistent online DB/storage status (for honest /api/health & UI notice)
STORAGE_BACKEND = "sqlite-local" if not os.environ.get("TURSO_DATABASE_URL") else "turso-configured-adapter-pending"
MEDIA_BACKEND = "disk-local" if not os.environ.get("R2_BUCKET_NAME") else "r2-configured-adapter-pending"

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
    for directory in (
        DATA_DIR,
        MEDIA_DIR,
        ORIGINALS_DIR,
        PROCESSED_DIR,
        THUMBNAILS_DIR,
        DIARY_MEDIA_DIR,
        PROFILE_MEDIA_DIR,
        CHAT_MEDIA_DIR,
    ):
        directory.mkdir(parents=True, exist_ok=True)
