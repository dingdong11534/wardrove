"""Authentication, Argon2id password hashing, sessions, CSRF, and rate limiting."""

from __future__ import annotations

import hashlib
import re
import secrets
import sqlite3
from datetime import datetime, timedelta, timezone
from typing import Any

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError, InvalidHashError
from fastapi import HTTPException, Request, Response

from ..config import (
    COOKIE_SECURE,
    CSRF_COOKIE_NAME,
    DEFAULT_WEIGHTS,
    GUEST_TTL_HOURS,
    LOGIN_MAX_ATTEMPTS,
    LOGIN_WINDOW_MINUTES,
    MEDIA_DIRS_BY_FOLDER,
    SESSION_COOKIE_NAME,
    SESSION_TTL_DAYS,
)
from ..database import utc_now_iso

_HASHER = PasswordHasher()  # Argon2id by default in argon2-cffi
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def hash_password(password: str) -> str:
    return _HASHER.hash(password)


def verify_password(password: str, stored_hash: str) -> bool:
    if not stored_hash or stored_hash.startswith("!"):
        return False
    try:
        return _HASHER.verify(stored_hash, password)
    except (VerifyMismatchError, InvalidHashError, ValueError):
        return False


def validate_email(email: str) -> str:
    clean = (email or "").strip().lower()
    if not clean or len(clean) > 254 or not _EMAIL_RE.match(clean):
        raise HTTPException(status_code=400, detail="Enter a valid email address.")
    return clean


def validate_password(password: str) -> str:
    if not password or len(password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters.")
    if len(password) > 128:
        raise HTTPException(status_code=400, detail="Password is too long.")
    return password


def _parse_iso(ts: str | None) -> datetime | None:
    if not ts:
        return None
    try:
        dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        return None


def check_rate_limit(conn: sqlite3.Connection, key: str) -> None:
    row = conn.execute(
        "SELECT attempts, window_start, locked_until FROM auth_rate_limits WHERE key = ?",
        (key,),
    ).fetchone()
    if not row:
        return
    now = datetime.now(timezone.utc)
    locked = _parse_iso(row["locked_until"])
    if locked and locked > now:
        mins = max(1, int((locked - now).total_seconds() // 60) + 1)
        raise HTTPException(
            status_code=429,
            detail=f"Too many login attempts. Wait {mins} minute(s) and try again.",
        )


def record_login_failure(conn: sqlite3.Connection, key: str) -> None:
    now = datetime.now(timezone.utc)
    row = conn.execute(
        "SELECT attempts, window_start FROM auth_rate_limits WHERE key = ?", (key,)
    ).fetchone()
    window_start = _parse_iso(row["window_start"]) if row else None
    if not row or not window_start or (now - window_start) > timedelta(minutes=LOGIN_WINDOW_MINUTES):
        conn.execute(
            """INSERT INTO auth_rate_limits (key, attempts, window_start, locked_until)
               VALUES (?, 1, ?, NULL)
               ON CONFLICT(key) DO UPDATE SET attempts=1, window_start=excluded.window_start, locked_until=NULL""",
            (key, now.isoformat()),
        )
        return
    attempts = int(row["attempts"]) + 1
    locked_until = (
        (now + timedelta(minutes=LOGIN_WINDOW_MINUTES)).isoformat()
        if attempts >= LOGIN_MAX_ATTEMPTS
        else None
    )
    conn.execute(
        "UPDATE auth_rate_limits SET attempts = ?, locked_until = ? WHERE key = ?",
        (attempts, locked_until, key),
    )


def clear_rate_limit(conn: sqlite3.Connection, key: str) -> None:
    conn.execute("DELETE FROM auth_rate_limits WHERE key = ?", (key,))


def ensure_user_singletons(conn: sqlite3.Connection, user_id: str) -> None:
    import json

    now = utc_now_iso()
    conn.execute(
        "INSERT OR IGNORE INTO user_profile (user_id, updated_at) VALUES (?, ?)",
        (user_id, now),
    )
    conn.execute(
        """INSERT OR IGNORE INTO scoring_config (user_id, weights_json, diversity_lambda, updated_at)
           VALUES (?, ?, 5.0, ?)""",
        (user_id, json.dumps(DEFAULT_WEIGHTS), now),
    )


def create_session(
    conn: sqlite3.Connection,
    user_id: str,
    response: Response,
    *,
    user_agent: str = "",
    is_guest: bool = False,
) -> tuple[str, str]:
    raw_session = secrets.token_urlsafe(32)
    csrf_token = secrets.token_urlsafe(24)
    now = datetime.now(timezone.utc)
    ttl = timedelta(hours=GUEST_TTL_HOURS) if is_guest else timedelta(days=SESSION_TTL_DAYS)
    expires = now + ttl
    conn.execute(
        """INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at, last_seen_at, user_agent)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (
            _hash_token(raw_session),
            user_id,
            csrf_token,
            now.isoformat(),
            expires.isoformat(),
            now.isoformat(),
            (user_agent or "")[:240],
        ),
    )
    max_age = int(ttl.total_seconds())
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=raw_session,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="lax",
        max_age=max_age,
        path="/",
    )
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=csrf_token,
        httponly=False,
        secure=COOKIE_SECURE,
        samesite="lax",
        max_age=max_age,
        path="/",
    )
    return raw_session, csrf_token


def clear_session_cookies(response: Response) -> None:
    response.delete_cookie(SESSION_COOKIE_NAME, path="/")
    response.delete_cookie(CSRF_COOKIE_NAME, path="/")


def revoke_session(conn: sqlite3.Connection, request: Request) -> None:
    raw = request.cookies.get(SESSION_COOKIE_NAME)
    if raw:
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (_hash_token(raw),))


def revoke_other_sessions(conn: sqlite3.Connection, user_id: str, keep_raw_token: str | None) -> None:
    if keep_raw_token:
        conn.execute(
            "DELETE FROM sessions WHERE user_id = ? AND token_hash != ?",
            (user_id, _hash_token(keep_raw_token)),
        )
    else:
        conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))


def get_current_session(conn: sqlite3.Connection, request: Request) -> dict[str, Any] | None:
    raw = request.cookies.get(SESSION_COOKIE_NAME)
    if not raw:
        return None
    token_hash = _hash_token(raw)
    row = conn.execute(
        """SELECT s.token_hash, s.user_id, s.csrf_token, s.expires_at,
                  u.email, u.display_name, u.is_guest, u.expires_at AS user_expires_at, u.is_claimed
           FROM sessions s
           JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = ?""",
        (token_hash,),
    ).fetchone()
    if not row:
        return None
    now = datetime.now(timezone.utc)
    sess_exp = _parse_iso(row["expires_at"])
    user_exp = _parse_iso(row["user_expires_at"])
    if (sess_exp and sess_exp <= now) or (user_exp and user_exp <= now):
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))
        return None
    return dict(row)


def require_auth(conn: sqlite3.Connection, request: Request, *, verify_csrf: bool = False) -> dict[str, Any]:
    sess = get_current_session(conn, request)
    if not sess:
        raise HTTPException(status_code=401, detail="Sign in to access your wardrobe.")
    if verify_csrf and request.method in ("POST", "PUT", "PATCH", "DELETE"):
        header_csrf = request.headers.get("X-CSRF-Token", "").strip()
        if not header_csrf or not secrets.compare_digest(header_csrf, sess["csrf_token"]):
            raise HTTPException(status_code=403, detail="Invalid or missing CSRF token. Reload and try again.")
    return sess


def delete_user_and_media(conn: sqlite3.Connection, user_id: str) -> int:
    """Delete a user row (cascading all owned records) and remove their disk media files."""
    assets = conn.execute(
        "SELECT storage_key FROM media_assets WHERE user_id = ?", (user_id,)
    ).fetchall()
    removed = 0
    for a in assets:
        key = str(a["storage_key"] or "")
        if "/" not in key:
            continue
        folder, fname = key.split("/", 1)
        base = MEDIA_DIRS_BY_FOLDER.get(folder)
        if not base:
            continue
        target = (base / fname).resolve()
        if target.parent == base.resolve() and target.is_file():
            # Only unlink if no other user still shares the exact file path (e.g. guest sample copy shares)
            shared = conn.execute(
                "SELECT COUNT(*) AS cnt FROM media_assets WHERE storage_key = ? AND user_id != ?",
                (key, user_id),
            ).fetchone()["cnt"]
            if shared == 0:
                try:
                    target.unlink()
                    removed += 1
                except OSError:
                    pass
    # Explicitly delete from migrated tables (SQLite ALTER TABLE ADD COLUMN cannot add ON DELETE CASCADE retroactively)
    for tbl in (
        "planner_entries",
        "wear_diary_entries",
        "outfit_feedback",
        "outfits",
        "garments",
        "wishlist_items",
        "learned_preferences",
        "chat_threads",
        "ai_api_keys",
        "ai_provider_consents",
        "media_assets",
        "user_profile",
        "scoring_config",
        "sessions",
    ):
        conn.execute(f"DELETE FROM {tbl} WHERE user_id = ?", (user_id,))
    conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
    return removed


def purge_expired_guests(conn: sqlite3.Connection) -> int:
    now = utc_now_iso()
    rows = conn.execute(
        "SELECT id FROM users WHERE is_guest = 1 AND expires_at IS NOT NULL AND expires_at <= ?",
        (now,),
    ).fetchall()
    count = 0
    for r in rows:
        delete_user_and_media(conn, r["id"])
        count += 1
    return count


def legacy_unclaimed_info(conn: sqlite3.Connection) -> dict[str, Any]:
    row = conn.execute(
        """SELECT u.id,
                  (SELECT COUNT(*) FROM garments g WHERE g.user_id = u.id AND g.active_status != 'deleted') AS garments_count,
                  (SELECT COUNT(*) FROM outfits o WHERE o.user_id = u.id) AS outfits_count
           FROM users u
           WHERE u.is_claimed = 0 AND u.is_guest = 0
           LIMIT 1"""
    ).fetchone()
    if not row or (row["garments_count"] == 0 and row["outfits_count"] == 0):
        return {"has_legacy": False, "garments_count": 0, "outfits_count": 0}
    return {
        "has_legacy": True,
        "garments_count": int(row["garments_count"]),
        "outfits_count": int(row["outfits_count"]),
    }


def claim_legacy_data_into_user(conn: sqlite3.Connection, target_user_id: str) -> int:
    """Move all existing unclaimed single-user rows and media into the newly created first account."""
    legacy = conn.execute(
        "SELECT id FROM users WHERE is_claimed = 0 AND is_guest = 0 LIMIT 1"
    ).fetchone()
    if not legacy or legacy["id"] == target_user_id:
        return 0
    old_id = legacy["id"]
    moved = 0
    for tbl in (
        "garments",
        "outfits",
        "outfit_feedback",
        "wishlist_items",
        "media_assets",
        "wear_diary_entries",
        "learned_preferences",
        "planner_entries",
    ):
        cur = conn.execute(
            f"UPDATE {tbl} SET user_id = ? WHERE user_id = ?",
            (target_user_id, old_id),
        )
        moved += cur.rowcount or 0

    # Copy existing profile/scoring preferences over target defaults
    old_prof = conn.execute("SELECT * FROM user_profile WHERE user_id = ?", (old_id,)).fetchone()
    if old_prof:
        conn.execute("DELETE FROM user_profile WHERE user_id = ?", (target_user_id,))
        conn.execute("UPDATE user_profile SET user_id = ? WHERE user_id = ?", (target_user_id, old_id))
    old_sc = conn.execute("SELECT * FROM scoring_config WHERE user_id = ?", (old_id,)).fetchone()
    if old_sc:
        conn.execute("DELETE FROM scoring_config WHERE user_id = ?", (target_user_id,))
        conn.execute("UPDATE scoring_config SET user_id = ? WHERE user_id = ?", (target_user_id, old_id))

    conn.execute("DELETE FROM users WHERE id = ?", (old_id,))
    return moved
