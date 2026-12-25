"""SQLite persistence layer (v2 multi-user schema + idempotent legacy migration).

Preserves every Astra invariant:
1. Outfit membership lives in relational `outfit_members`.
2. Availability uses dated `garment_state_events`.
3. Per-field provenance lives in `garment_attributes`.
4. Soft deletes (`active_status='deleted'`) act as tombstones.
5. Every table row and media file belongs to a `user_id` (`ON DELETE CASCADE`).
"""

from __future__ import annotations

import hashlib
import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

from .config import DB_PATH, DEFAULT_WEIGHTS, MEDIA_DIRS_BY_FOLDER, ensure_dirs

LEGACY_OWNER_ID = "legacy-owner"


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


SCHEMA_V2_SQL = """
CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL DEFAULT '',
    is_guest INTEGER NOT NULL DEFAULT 0,
    is_claimed INTEGER NOT NULL DEFAULT 1,
    expires_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    csrf_token TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    user_agent TEXT DEFAULT '',
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS auth_rate_limits (
    key TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL DEFAULT 0,
    window_start TEXT NOT NULL,
    locked_until TEXT
);

CREATE TABLE IF NOT EXISTS media_assets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('garment_orig', 'garment_proc', 'garment_thumb', 'diary', 'profile', 'chat')),
    storage_key TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    byte_size INTEGER NOT NULL DEFAULT 0,
    sha256 TEXT DEFAULT '',
    width INTEGER,
    height INTEGER,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_media_user ON media_assets(user_id);
CREATE INDEX IF NOT EXISTS idx_media_storage_key ON media_assets(storage_key, user_id);

CREATE TABLE IF NOT EXISTS garments (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL DEFAULT 'legacy-owner',
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    subcategory TEXT DEFAULT '',
    role TEXT NOT NULL,
    color_main TEXT DEFAULT '',
    color_main_hex TEXT DEFAULT '',
    color_secondary_json TEXT NOT NULL DEFAULT '[]',
    pattern TEXT DEFAULT 'unknown',
    fabric TEXT DEFAULT '',
    texture TEXT DEFAULT '',
    fit TEXT DEFAULT 'unknown',
    silhouette TEXT DEFAULT '',
    length TEXT DEFAULT '',
    style TEXT DEFAULT '',
    formality INTEGER DEFAULT 2 CHECK (formality BETWEEN 1 AND 5),
    seasons_json TEXT NOT NULL DEFAULT '[]',
    temp_min_c REAL,
    temp_max_c REAL,
    occasions_json TEXT NOT NULL DEFAULT '[]',
    is_closed_footwear INTEGER,
    rain_friendly INTEGER,
    hem_clearance TEXT DEFAULT 'unknown',
    sleeve_type TEXT DEFAULT '',
    wear_modes_json TEXT NOT NULL DEFAULT '[]',
    image_original_path TEXT,
    image_processed_path TEXT,
    image_thumb_path TEXT,
    processing_method TEXT DEFAULT 'none',
    processing_status TEXT DEFAULT 'manual',
    processing_note TEXT DEFAULT '',
    image_sha256 TEXT DEFAULT '',
    dominant_palette_json TEXT NOT NULL DEFAULT '[]',
    notes TEXT DEFAULT '',
    purchase_price REAL,
    is_sample INTEGER NOT NULL DEFAULT 0,
    active_status TEXT NOT NULL DEFAULT 'active'
        CHECK (active_status IN ('active', 'archived', 'deleted')),
    revision INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS garment_attributes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    garment_id TEXT NOT NULL,
    field_name TEXT NOT NULL,
    value_json TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('auto_estimated', 'user_confirmed', 'system')),
    confidence REAL NOT NULL DEFAULT 0.5 CHECK (confidence BETWEEN 0.0 AND 1.0),
    model_revision TEXT DEFAULT '',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    FOREIGN KEY (garment_id) REFERENCES garments(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_attr_garment_field
    ON garment_attributes(garment_id, field_name, is_active);

CREATE TABLE IF NOT EXISTS garment_state_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    garment_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (
        state IN ('ready', 'washing', 'drying', 'repair', 'packed', 'lent', 'misplaced', 'reserved')
    ),
    effective_from TEXT NOT NULL,
    effective_until TEXT,
    note TEXT DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (garment_id) REFERENCES garments(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_state_garment
    ON garment_state_events(garment_id, effective_from);

CREATE TABLE IF NOT EXISTS user_profile (
    user_id TEXT PRIMARY KEY,
    display_name TEXT DEFAULT '',
    height_cm REAL,
    optional_measurements_json TEXT NOT NULL DEFAULT '{}',
    fit_preferences_json TEXT NOT NULL DEFAULT '[]',
    preferred_colours_json TEXT NOT NULL DEFAULT '[]',
    disliked_colours_json TEXT NOT NULL DEFAULT '[]',
    preferred_silhouettes_json TEXT NOT NULL DEFAULT '[]',
    preferred_styles_json TEXT NOT NULL DEFAULT '[]',
    preferred_formality INTEGER CHECK (preferred_formality IS NULL OR preferred_formality BETWEEN 1 AND 5),
    comfort_requirements_json TEXT NOT NULL DEFAULT '[]',
    disliked_combinations_json TEXT NOT NULL DEFAULT '[]',
    lifestyle_notes TEXT DEFAULT '',
    theme TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark', 'night', 'system')),
    motion_level INTEGER NOT NULL DEFAULT 50 CHECK (motion_level BETWEEN 0 AND 100),
    canvas_composition TEXT NOT NULL DEFAULT 'mixed' CHECK (canvas_composition IN ('mixed', 'stacked', 'arches')),
    dial_side TEXT NOT NULL DEFAULT 'left' CHECK (dial_side IN ('left', 'right')),
    dial_y_ratio REAL NOT NULL DEFAULT 0.5,
    hand_tray_json TEXT NOT NULL DEFAULT '[]',
    color_follows INTEGER NOT NULL DEFAULT 1,
    color_strength REAL NOT NULL DEFAULT 0.85,
    profile_photo_asset_id TEXT,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS outfits (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL DEFAULT 'legacy-owner',
    title TEXT NOT NULL,
    description TEXT DEFAULT '',
    template TEXT DEFAULT 'separates',
    context_json TEXT NOT NULL DEFAULT '{}',
    score_total REAL,
    evidence_coverage REAL,
    explanation_json TEXT NOT NULL DEFAULT '{}',
    is_saved INTEGER NOT NULL DEFAULT 0,
    is_favourite INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'suggested'
        CHECK (status IN ('suggested', 'saved', 'planned', 'worn', 'skipped')),
    worn_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS outfit_members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    outfit_id TEXT NOT NULL,
    garment_id TEXT,
    role TEXT NOT NULL,
    layer_order INTEGER NOT NULL DEFAULT 1,
    wear_mode TEXT DEFAULT 'standard',
    visibility_fraction REAL NOT NULL DEFAULT 1.0,
    is_missing INTEGER NOT NULL DEFAULT 0,
    missing_label TEXT DEFAULT '',
    FOREIGN KEY (outfit_id) REFERENCES outfits(id) ON DELETE CASCADE,
    FOREIGN KEY (garment_id) REFERENCES garments(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_outfit_members_outfit ON outfit_members(outfit_id);
CREATE INDEX IF NOT EXISTS idx_outfit_members_garment ON outfit_members(garment_id);

CREATE TABLE IF NOT EXISTS planner_entries (
    user_id TEXT NOT NULL,
    plan_date TEXT NOT NULL,
    outfit_id TEXT,
    note TEXT DEFAULT '',
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, plan_date),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (outfit_id) REFERENCES outfits(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS outfit_feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL DEFAULT 'legacy-owner',
    outfit_id TEXT,
    garment_ids_json TEXT NOT NULL DEFAULT '[]',
    occasion TEXT DEFAULT '',
    feedback_type TEXT NOT NULL CHECK (
        feedback_type IN ('like', 'dislike', 'worn', 'too_warm', 'too_cold', 'uncomfortable', 'skip')
    ),
    reason TEXT DEFAULT '',
    context_snapshot_json TEXT NOT NULL DEFAULT '{}',
    is_undone INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (outfit_id) REFERENCES outfits(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS wishlist_items (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL DEFAULT 'legacy-owner',
    role_category TEXT NOT NULL,
    description TEXT NOT NULL,
    suggested_colours_json TEXT NOT NULL DEFAULT '[]',
    occasion TEXT DEFAULT '',
    reason TEXT DEFAULT '',
    priority TEXT NOT NULL DEFAULT 'optional' CHECK (priority IN ('low', 'optional', 'high')),
    is_acquired INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS scoring_config (
    user_id TEXT PRIMARY KEY,
    weights_json TEXT NOT NULL,
    diversity_lambda REAL NOT NULL DEFAULT 5.0,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS wear_diary_entries (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    worn_date TEXT NOT NULL,
    outfit_id TEXT,
    garment_ids_json TEXT NOT NULL DEFAULT '[]',
    custom_name TEXT NOT NULL DEFAULT '',
    notes TEXT DEFAULT '',
    rating INTEGER CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
    mood_label TEXT DEFAULT '',
    photo_asset_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (outfit_id) REFERENCES outfits(id) ON DELETE SET NULL,
    FOREIGN KEY (photo_asset_id) REFERENCES media_assets(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_diary_user_date ON wear_diary_entries(user_id, worn_date DESC);

CREATE TABLE IF NOT EXISTS ai_api_keys (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    provider TEXT NOT NULL CHECK (provider IN ('gemini', 'groq', 'xai')),
    label TEXT NOT NULL DEFAULT '',
    ciphertext_b64 TEXT NOT NULL,
    nonce_b64 TEXT NOT NULL,
    last4 TEXT NOT NULL,
    priority_order INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'untested',
    last_error TEXT DEFAULT '',
    last_tested_at TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_ai_keys_user_order ON ai_api_keys(user_id, priority_order);

CREATE TABLE IF NOT EXISTS ai_provider_consents (
    user_id TEXT NOT NULL,
    provider TEXT NOT NULL CHECK (provider IN ('gemini', 'groq', 'xai')),
    accepted_at TEXT NOT NULL,
    PRIMARY KEY (user_id, provider),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS chat_threads (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT 'New styling chat',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_chat_threads_user ON chat_threads(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'tool')),
    content TEXT NOT NULL DEFAULT '',
    attachments_json TEXT NOT NULL DEFAULT '[]',
    outfit_cards_json TEXT NOT NULL DEFAULT '[]',
    detected_intent_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'complete',
    request_id TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (thread_id) REFERENCES chat_threads(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_chat_messages_thread ON chat_messages(thread_id, created_at);

CREATE TABLE IF NOT EXISTS chat_tool_actions (
    id TEXT PRIMARY KEY,
    message_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    tool_name TEXT NOT NULL,
    args_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL CHECK (status IN ('pending_confirm', 'confirmed', 'rejected', 'undone')),
    undo_payload_json TEXT NOT NULL DEFAULT '{}',
    idempotency_key TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_chat_actions_user ON chat_tool_actions(user_id, status);

CREATE TABLE IF NOT EXISTS owner_env_key_state (
    slot_name TEXT PRIMARY KEY,
    provider TEXT NOT NULL CHECK (provider IN ('gemini', 'groq', 'xai')),
    status TEXT NOT NULL DEFAULT 'untested',
    cooldown_until TEXT,
    is_invalid INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 0,
    last_http_status INTEGER,
    last_error TEXT DEFAULT '',
    last_tested_at TEXT
);

CREATE TABLE IF NOT EXISTS learned_preferences (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('style', 'fit', 'colour', 'occasion', 'weather', 'mood', 'avoid')),
    pref_key TEXT NOT NULL,
    value_json TEXT NOT NULL DEFAULT '{}',
    source TEXT NOT NULL DEFAULT 'stylist',
    confidence REAL NOT NULL DEFAULT 0.7,
    user_agreed INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_learned_prefs_user ON learned_preferences(user_id, kind);
"""


def get_connection(db_path: Path | None = None) -> sqlite3.Connection:
    ensure_dirs()
    path = db_path or DB_PATH
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=15.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


@contextmanager
def db_session(db_path: Path | None = None) -> Iterator[sqlite3.Connection]:
    conn = get_connection(db_path)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _table_cols(conn: sqlite3.Connection, table: str) -> set[str]:
    rows = conn.execute(f"PRAGMA table_info({table})").fetchall()
    return {r["name"] for r in rows}


def _table_exists(conn: sqlite3.Connection, table: str) -> bool:
    row = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)
    ).fetchone()
    return row is not None


def _ensure_legacy_owner(conn: sqlite3.Connection, now: str) -> None:
    conn.execute(
        """CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            email TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            display_name TEXT NOT NULL DEFAULT '',
            is_guest INTEGER NOT NULL DEFAULT 0,
            is_claimed INTEGER NOT NULL DEFAULT 1,
            expires_at TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )"""
    )
    conn.execute(
        """INSERT OR IGNORE INTO users
           (id, email, password_hash, display_name, is_guest, is_claimed, expires_at, created_at, updated_at)
           VALUES (?, 'legacy@local.invalid', '!unclaimed', 'Existing Wardrobe', 0, 0, NULL, ?, ?)""",
        (LEGACY_OWNER_ID, now, now),
    )


def _register_existing_media(conn: sqlite3.Connection, user_id: str, now: str) -> None:
    """Backfill media_assets rows for legacy garments so /media ownership checks succeed."""
    rows = conn.execute(
        "SELECT id, image_original_path, image_processed_path, image_thumb_path, image_sha256 FROM garments WHERE user_id = ?",
        (user_id,),
    ).fetchall()
    for r in rows:
        for col, kind in (
            ("image_original_path", "garment_orig"),
            ("image_processed_path", "garment_proc"),
            ("image_thumb_path", "garment_thumb"),
        ):
            rel = (r[col] or "").strip().lstrip("/")
            if not rel or "/" not in rel:
                continue
            exists = conn.execute(
                "SELECT 1 FROM media_assets WHERE storage_key = ? AND user_id = ?",
                (rel, user_id),
            ).fetchone()
            if exists:
                continue
            folder, fname = rel.split("/", 1)
            base = MEDIA_DIRS_BY_FOLDER.get(folder)
            fpath = (base / fname) if base else None
            byte_size = fpath.stat().st_size if fpath and fpath.is_file() else 0
            mime = "image/png" if fname.lower().endswith(".png") else "image/webp" if fname.lower().endswith(".webp") else "image/jpeg"
            asset_id = hashlib.sha256(f"{user_id}:{rel}".encode("utf-8")).hexdigest()[:24]
            conn.execute(
                """INSERT OR IGNORE INTO media_assets
                   (id, user_id, kind, storage_key, mime_type, byte_size, sha256, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (asset_id, user_id, kind, rel, mime, byte_size, r["image_sha256"] or "", now),
            )


def _migrate_v1_to_v2(conn: sqlite3.Connection, now: str) -> None:
    """Idempotently migrate existing single-user v1 tables into v2 user-owned tables."""
    has_legacy_data = False
    if _table_exists(conn, "garments"):
        cnt = conn.execute("SELECT COUNT(*) AS cnt FROM garments").fetchone()["cnt"]
        if cnt > 0:
            has_legacy_data = True
    if _table_exists(conn, "outfits"):
        cnt = conn.execute("SELECT COUNT(*) AS cnt FROM outfits").fetchone()["cnt"]
        if cnt > 0:
            has_legacy_data = True

    if has_legacy_data:
        _ensure_legacy_owner(conn, now)

    conn.execute("PRAGMA foreign_keys = OFF;")

    # garments: add user_id, is_sample
    if _table_exists(conn, "garments"):
        g_cols = _table_cols(conn, "garments")
        if "is_sample" not in g_cols:
            conn.execute("ALTER TABLE garments ADD COLUMN is_sample INTEGER NOT NULL DEFAULT 0")
            conn.execute(
                "UPDATE garments SET is_sample = 1 WHERE processing_method = 'sample-illustration'"
            )
        if "user_id" not in g_cols:
            conn.execute(
                f"ALTER TABLE garments ADD COLUMN user_id TEXT NOT NULL DEFAULT '{LEGACY_OWNER_ID}'"
            )

    # outfits, outfit_feedback, wishlist_items
    for tbl in ("outfits", "outfit_feedback", "wishlist_items"):
        if _table_exists(conn, tbl):
            cols = _table_cols(conn, tbl)
            if "user_id" not in cols:
                conn.execute(
                    f"ALTER TABLE {tbl} ADD COLUMN user_id TEXT NOT NULL DEFAULT '{LEGACY_OWNER_ID}'"
                )

    # Rebuild user_profile from singleton (id=1) -> user_id PK + widened theme CHECK + UI prefs
    if _table_exists(conn, "user_profile"):
        p_cols = _table_cols(conn, "user_profile")
        if "user_id" not in p_cols:
            conn.execute(
                """CREATE TABLE user_profile_v2 (
                    user_id TEXT PRIMARY KEY,
                    display_name TEXT DEFAULT '',
                    height_cm REAL,
                    optional_measurements_json TEXT NOT NULL DEFAULT '{}',
                    fit_preferences_json TEXT NOT NULL DEFAULT '[]',
                    preferred_colours_json TEXT NOT NULL DEFAULT '[]',
                    disliked_colours_json TEXT NOT NULL DEFAULT '[]',
                    preferred_silhouettes_json TEXT NOT NULL DEFAULT '[]',
                    preferred_styles_json TEXT NOT NULL DEFAULT '[]',
                    preferred_formality INTEGER CHECK (preferred_formality IS NULL OR preferred_formality BETWEEN 1 AND 5),
                    comfort_requirements_json TEXT NOT NULL DEFAULT '[]',
                    disliked_combinations_json TEXT NOT NULL DEFAULT '[]',
                    lifestyle_notes TEXT DEFAULT '',
                    theme TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark', 'night', 'system')),
                    motion_level INTEGER NOT NULL DEFAULT 50 CHECK (motion_level BETWEEN 0 AND 100),
                    canvas_composition TEXT NOT NULL DEFAULT 'mixed' CHECK (canvas_composition IN ('mixed', 'stacked', 'arches')),
                    dial_side TEXT NOT NULL DEFAULT 'left' CHECK (dial_side IN ('left', 'right')),
                    dial_y_ratio REAL NOT NULL DEFAULT 0.5,
                    hand_tray_json TEXT NOT NULL DEFAULT '[]',
                    color_follows INTEGER NOT NULL DEFAULT 1,
                    color_strength REAL NOT NULL DEFAULT 0.85,
                    profile_photo_asset_id TEXT,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            if has_legacy_data:
                theme_expr = "theme" if "theme" in p_cols else "'light'"
                conn.execute(
                    f"""INSERT OR IGNORE INTO user_profile_v2
                        (user_id, display_name, height_cm, optional_measurements_json,
                         fit_preferences_json, preferred_colours_json, disliked_colours_json,
                         preferred_silhouettes_json, preferred_styles_json, preferred_formality,
                         comfort_requirements_json, disliked_combinations_json, lifestyle_notes,
                         theme, updated_at)
                        SELECT '{LEGACY_OWNER_ID}', display_name, height_cm, optional_measurements_json,
                               fit_preferences_json, preferred_colours_json, disliked_colours_json,
                               preferred_silhouettes_json, preferred_styles_json, preferred_formality,
                               comfort_requirements_json, disliked_combinations_json, lifestyle_notes,
                               CASE WHEN {theme_expr} IN ('light','dark','night','system') THEN {theme_expr} ELSE 'light' END,
                               updated_at
                        FROM user_profile WHERE id = 1"""
                )
            conn.execute("DROP TABLE user_profile")
            conn.execute("ALTER TABLE user_profile_v2 RENAME TO user_profile")

    # Rebuild scoring_config from singleton (id=1) -> user_id PK
    if _table_exists(conn, "scoring_config"):
        s_cols = _table_cols(conn, "scoring_config")
        if "user_id" not in s_cols:
            conn.execute(
                """CREATE TABLE scoring_config_v2 (
                    user_id TEXT PRIMARY KEY,
                    weights_json TEXT NOT NULL,
                    diversity_lambda REAL NOT NULL DEFAULT 5.0,
                    updated_at TEXT NOT NULL,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )"""
            )
            if has_legacy_data:
                conn.execute(
                    f"""INSERT OR IGNORE INTO scoring_config_v2 (user_id, weights_json, diversity_lambda, updated_at)
                        SELECT '{LEGACY_OWNER_ID}', weights_json, diversity_lambda, updated_at
                        FROM scoring_config WHERE id = 1"""
                )
            conn.execute("DROP TABLE scoring_config")
            conn.execute("ALTER TABLE scoring_config_v2 RENAME TO scoring_config")

    # Rebuild planner_entries PK -> (user_id, plan_date)
    if _table_exists(conn, "planner_entries"):
        pl_cols = _table_cols(conn, "planner_entries")
        if "user_id" not in pl_cols:
            conn.execute(
                """CREATE TABLE planner_entries_v2 (
                    user_id TEXT NOT NULL,
                    plan_date TEXT NOT NULL,
                    outfit_id TEXT,
                    note TEXT DEFAULT '',
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (user_id, plan_date),
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
                    FOREIGN KEY (outfit_id) REFERENCES outfits(id) ON DELETE SET NULL
                )"""
            )
            if has_legacy_data:
                conn.execute(
                    f"""INSERT OR IGNORE INTO planner_entries_v2 (user_id, plan_date, outfit_id, note, updated_at)
                        SELECT '{LEGACY_OWNER_ID}', plan_date, outfit_id, note, updated_at
                        FROM planner_entries"""
                )
            conn.execute("DROP TABLE planner_entries")
            conn.execute("ALTER TABLE planner_entries_v2 RENAME TO planner_entries")

    conn.execute("PRAGMA foreign_keys = ON;")


def _ensure_indexes(conn: sqlite3.Connection) -> None:
    """Create all per-user indexes safely after migrations have added user_id columns."""
    conn.executescript(
        """
        CREATE INDEX IF NOT EXISTS idx_garments_user_active ON garments(user_id, active_status);
        CREATE INDEX IF NOT EXISTS idx_garments_user_cat ON garments(user_id, category);
        CREATE INDEX IF NOT EXISTS idx_garments_user_role ON garments(user_id, role);
        CREATE INDEX IF NOT EXISTS idx_garments_user_created ON garments(user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_outfits_user_status ON outfits(user_id, status, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_feedback_user_active ON outfit_feedback(user_id, is_undone, occasion);
        CREATE INDEX IF NOT EXISTS idx_wishlist_user ON wishlist_items(user_id, is_acquired);
        """
    )


def _migrate_v2_to_v3(conn: sqlite3.Connection, now: str) -> None:
    """Idempotent v3 migration: key rotation health, cooldowns, active marker & tool idempotency."""
    if _table_exists(conn, "ai_api_keys"):
        cols = _table_cols(conn, "ai_api_keys")
        for col_name, col_def in (
            ("slot_index", "INTEGER"),
            ("cooldown_until", "TEXT"),
            ("is_invalid", "INTEGER NOT NULL DEFAULT 0"),
            ("is_active", "INTEGER NOT NULL DEFAULT 0"),
            ("last_http_status", "INTEGER"),
        ):
            if col_name not in cols:
                conn.execute(f"ALTER TABLE ai_api_keys ADD COLUMN {col_name} {col_def}")
    if _table_exists(conn, "chat_messages"):
        cols = _table_cols(conn, "chat_messages")
        if "request_id" not in cols:
            conn.execute("ALTER TABLE chat_messages ADD COLUMN request_id TEXT")
    if _table_exists(conn, "chat_tool_actions"):
        cols = _table_cols(conn, "chat_tool_actions")
        if "idempotency_key" not in cols:
            conn.execute("ALTER TABLE chat_tool_actions ADD COLUMN idempotency_key TEXT")
        conn.execute(
            """CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_actions_idem
               ON chat_tool_actions(user_id, idempotency_key)
               WHERE idempotency_key IS NOT NULL"""
        )
    conn.execute(
        "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES ('v3_key_rotation_idempotency', ?)",
        (now,),
    )


def init_db(db_path: Path | None = None) -> None:
    """Create schema, run idempotent v1->v2->v3 migrations, create indexes, and backfill legacy media_assets."""
    now = utc_now_iso()
    with db_session(db_path) as conn:
        _migrate_v1_to_v2(conn, now)
        conn.executescript(SCHEMA_V2_SQL)
        _migrate_v2_to_v3(conn, now)
        _ensure_indexes(conn)
        # Backfill legacy media ownership if legacy-owner exists
        legacy_row = conn.execute(
            "SELECT id FROM users WHERE id = ?", (LEGACY_OWNER_ID,)
        ).fetchone()
        if legacy_row:
            conn.execute(
                "INSERT OR IGNORE INTO user_profile (user_id, updated_at) VALUES (?, ?)",
                (LEGACY_OWNER_ID, now),
            )
            conn.execute(
                "INSERT OR IGNORE INTO scoring_config (user_id, weights_json, diversity_lambda, updated_at) VALUES (?, ?, 5.0, ?)",
                (LEGACY_OWNER_ID, json.dumps(DEFAULT_WEIGHTS), now),
            )
            _register_existing_media(conn, LEGACY_OWNER_ID, now)
        conn.execute(
            "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES ('v2_multiuser_ai_diary', ?)",
            (now,),
        )
