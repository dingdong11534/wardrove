"""SQLite persistence layer with WAL, foreign keys, and Astra's schema invariants.

Invariants enforced (see Wardrove-research/14_TECHNICAL_SYSTEM_ARCHITECTURE.md):
1. Outfit membership lives in relational `outfit_members` (never JSON-only arrays).
2. Availability uses dated `garment_state_events` (evaluated at planned wear time).
3. Per-field provenance lives in `garment_attributes`; `user_confirmed` survives reprocessing.
4. Soft deletes (`active_status='deleted'`) act as tombstones preventing accidental revival.
5. Original image path is nullable so deleting originals or manual-only entries work cleanly.
"""

from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

from .config import DB_PATH, DEFAULT_WEIGHTS, ensure_dirs


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS garments (
    id TEXT PRIMARY KEY,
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
    updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_garments_active ON garments(active_status);
CREATE INDEX IF NOT EXISTS idx_garments_category ON garments(category);
CREATE INDEX IF NOT EXISTS idx_garments_role ON garments(role);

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
    id INTEGER PRIMARY KEY CHECK (id = 1),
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
    theme TEXT NOT NULL DEFAULT 'light' CHECK (theme IN ('light', 'dark', 'system')),
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS outfits (
    id TEXT PRIMARY KEY,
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
    updated_at TEXT NOT NULL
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

CREATE TABLE IF NOT EXISTS planner_entries (
    plan_date TEXT PRIMARY KEY,
    outfit_id TEXT,
    note TEXT DEFAULT '',
    updated_at TEXT NOT NULL,
    FOREIGN KEY (outfit_id) REFERENCES outfits(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_outfit_members_outfit ON outfit_members(outfit_id);
CREATE INDEX IF NOT EXISTS idx_outfit_members_garment ON outfit_members(garment_id);

CREATE TABLE IF NOT EXISTS outfit_feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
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
    FOREIGN KEY (outfit_id) REFERENCES outfits(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_feedback_active ON outfit_feedback(is_undone, occasion);

CREATE TABLE IF NOT EXISTS wishlist_items (
    id TEXT PRIMARY KEY,
    role_category TEXT NOT NULL,
    description TEXT NOT NULL,
    suggested_colours_json TEXT NOT NULL DEFAULT '[]',
    occasion TEXT DEFAULT '',
    reason TEXT DEFAULT '',
    priority TEXT NOT NULL DEFAULT 'optional' CHECK (priority IN ('low', 'optional', 'high')),
    is_acquired INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS scoring_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    weights_json TEXT NOT NULL,
    diversity_lambda REAL NOT NULL DEFAULT 5.0,
    updated_at TEXT NOT NULL
);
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


def _run_migrations(conn: sqlite3.Connection) -> None:
    """Idempotent column/table migrations for existing SQLite databases."""
    g_cols = {r["name"] for r in conn.execute("PRAGMA table_info(garments)").fetchall()}
    if "is_sample" not in g_cols:
        conn.execute("ALTER TABLE garments ADD COLUMN is_sample INTEGER NOT NULL DEFAULT 0")
        conn.execute(
            "UPDATE garments SET is_sample = 1 WHERE processing_method = 'sample-illustration'"
        )

    p_cols = {r["name"] for r in conn.execute("PRAGMA table_info(user_profile)").fetchall()}
    if "theme" not in p_cols:
        conn.execute(
            "ALTER TABLE user_profile ADD COLUMN theme TEXT NOT NULL DEFAULT 'light'"
        )

    om_info = conn.execute("PRAGMA table_info(outfit_members)").fetchall()
    om_cols = {r["name"] for r in om_info}
    needs_om_rebuild = any(r["name"] == "garment_id" and r["notnull"] == 1 for r in om_info)
    if needs_om_rebuild:
        conn.execute("PRAGMA foreign_keys = OFF;")
        conn.execute(
            """CREATE TABLE outfit_members_new (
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
            )"""
        )
        conn.execute(
            """INSERT INTO outfit_members_new
               (id, outfit_id, garment_id, role, layer_order, wear_mode, visibility_fraction, is_missing, missing_label)
               SELECT id, outfit_id, garment_id, role, layer_order, wear_mode, visibility_fraction, 0, ''
               FROM outfit_members"""
        )
        conn.execute("DROP TABLE outfit_members")
        conn.execute("ALTER TABLE outfit_members_new RENAME TO outfit_members")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_outfit_members_outfit ON outfit_members(outfit_id)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_outfit_members_garment ON outfit_members(garment_id)")
        conn.execute("PRAGMA foreign_keys = ON;")
    else:
        if "is_missing" not in om_cols:
            conn.execute("ALTER TABLE outfit_members ADD COLUMN is_missing INTEGER NOT NULL DEFAULT 0")
        if "missing_label" not in om_cols:
            conn.execute("ALTER TABLE outfit_members ADD COLUMN missing_label TEXT DEFAULT ''")


def init_db(db_path: Path | None = None) -> None:
    """Create schema, apply idempotent migrations, and ensure singleton rows exist."""
    now = utc_now_iso()
    with db_session(db_path) as conn:
        conn.executescript(SCHEMA_SQL)
        _run_migrations(conn)
        conn.execute(
            "INSERT OR IGNORE INTO user_profile (id, updated_at) VALUES (1, ?)",
            (now,),
        )
        conn.execute(
            """INSERT OR IGNORE INTO scoring_config (id, weights_json, diversity_lambda, updated_at)
               VALUES (1, ?, 5.0, ?)""",
            (json.dumps(DEFAULT_WEIGHTS), now),
        )
