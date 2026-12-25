"""v2 FastAPI routes: Auth, Guest 40-piece wardrobe, Wear Diary, Hand Rating,
AI Stylist (AES-256-GCM keys, 3 providers, live model list, 11 tools, confirm/undo),
Memory ('What the stylist knows about me'), and Attachment pipeline.
"""

from __future__ import annotations

import base64
import json
import sqlite3
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, AsyncIterator, Literal

from fastapi import APIRouter, File, Form, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from .config import (
    GUEST_TTL_HOURS,
    MEDIA_BACKEND,
    MEDIA_DIRS_BY_FOLDER,
    PROVIDER_KEY_LIMITS,
    STORAGE_BACKEND,
)
from .database import db_session, utc_now_iso
from .services.ai_stylist_service import (
    PROVIDER_DISCLOSURES,
    call_stylist_with_failover,
    confirm_tool_action,
    detect_intent_and_mood,
    execute_tool,
    is_owner_account,
    list_owner_env_key_statuses,
    test_user_key,
    undo_tool_action,
)
from .services.auth_service import (
    check_rate_limit,
    claim_legacy_data_into_user,
    clear_rate_limit,
    clear_session_cookies,
    create_session,
    delete_user_and_media,
    ensure_user_singletons,
    get_current_session,
    hash_password,
    legacy_unclaimed_info,
    purge_expired_guests,
    record_login_failure,
    require_auth,
    revoke_other_sessions,
    revoke_session,
    validate_email,
    validate_password,
    verify_password,
)
from .services.classifier import estimate_garment_attributes
from .services.crypto_service import (
    MasterKeyMissingError,
    encrypt_api_key,
    is_master_key_configured,
)
from .services.guest_seed_service import seed_guest_wardrobe
from .services.image_processing import (
    InvalidImageError,
    media_url,
    process_attachment_image,
    process_uploaded_garment_image,
)
from .services.recommendation_engine import rate_specific_outfit
from .services.wardrobe_service import create_garment, list_garments

router = APIRouter()


class SignupIn(BaseModel):
    email: str
    password: str
    display_name: str = ""
    claim_existing: bool = True


class LoginIn(BaseModel):
    email: str
    password: str


class UpgradeGuestIn(BaseModel):
    email: str
    password: str
    display_name: str = ""


class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: str


class UiPrefsIn(BaseModel):
    theme: Literal["light", "dark", "night", "system"] | None = None
    motion_level: int | None = Field(default=None, ge=0, le=100)
    canvas_composition: Literal["mixed", "stacked", "arches"] | None = None
    dial_side: Literal["left", "right"] | None = None
    dial_y_ratio: float | None = Field(default=None, ge=0.05, le=0.95)
    hand_tray_ids: list[str] | None = None
    color_follows: bool | None = None
    color_strength: float | None = Field(default=None, ge=0.0, le=1.0)


class RateOutfitIn(BaseModel):
    garment_ids: list[str] = Field(..., min_length=1, max_length=8)
    context: dict[str, Any] = Field(default_factory=dict)


class DiaryEntryIn(BaseModel):
    worn_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    outfit_id: str | None = None
    garment_ids: list[str] = Field(default_factory=list)
    custom_name: str = Field(default="", max_length=120)
    notes: str = Field(default="", max_length=1000)
    rating: int | None = Field(default=None, ge=1, le=5)
    mood_label: str = Field(default="", max_length=60)
    save_mood: bool = False


class ApiKeyIn(BaseModel):
    provider: Literal["gemini", "groq", "xai"]
    label: str = Field(default="", max_length=80)
    api_key: str = Field(..., min_length=8, max_length=300)


class ReorderKeysIn(BaseModel):
    ordered_ids: list[str]


class ChatMessageIn(BaseModel):
    content: str = Field(..., min_length=1, max_length=4000)
    preferred_model: str = ""
    context_weather: dict[str, Any] | None = None
    attachment_asset_ids: list[str] = Field(default_factory=list)
    allow_photo_send: bool = False


class MemoryPatchIn(BaseModel):
    value: str = Field(..., min_length=1, max_length=200)
    kind: Literal["style", "fit", "colour", "occasion", "weather", "mood", "avoid"] | None = None


def _client_ip(request: Request) -> str:
    xff = request.headers.get("X-Forwarded-For", "").split(",")[0].strip()
    return xff or (request.client.host if request.client else "unknown")


def _serialize_user(conn: sqlite3.Connection, sess: dict[str, Any]) -> dict[str, Any]:
    prof = conn.execute(
        """SELECT theme, motion_level, canvas_composition, dial_side, dial_y_ratio,
                  hand_tray_json, color_follows, color_strength, profile_photo_asset_id
           FROM user_profile WHERE user_id = ?""",
        (sess["user_id"],),
    ).fetchone()
    avatar_url = None
    if prof and prof["profile_photo_asset_id"]:
        a = conn.execute(
            "SELECT storage_key FROM media_assets WHERE id = ? AND user_id = ?",
            (prof["profile_photo_asset_id"], sess["user_id"]),
        ).fetchone()
        if a:
            avatar_url = media_url(a["storage_key"])
    return {
        "id": sess["user_id"],
        "email": sess["email"],
        "display_name": sess["display_name"],
        "is_guest": bool(sess["is_guest"]),
        "expires_at": sess.get("user_expires_at"),
        "csrf_token": sess["csrf_token"],
        "avatar_url": avatar_url,
        "ui_prefs": {
            "theme": prof["theme"] if prof else "light",
            "motion_level": int(prof["motion_level"]) if prof else 50,
            "canvas_composition": prof["canvas_composition"] if prof else "mixed",
            "dial_side": prof["dial_side"] if prof else "left",
            "dial_y_ratio": float(prof["dial_y_ratio"]) if prof else 0.5,
            "hand_tray_ids": json.loads(prof["hand_tray_json"] or "[]") if prof else [],
            "color_follows": bool(prof["color_follows"]) if prof else True,
            "color_strength": float(prof["color_strength"]) if prof else 0.85,
        },
    }


def _register_media_row(
    conn: sqlite3.Connection,
    user_id: str,
    kind: str,
    storage_key: str,
    mime_type: str,
    byte_size: int,
    sha256: str,
    width: int | None = None,
    height: int | None = None,
) -> str:
    aid = uuid.uuid4().hex[:24]
    conn.execute(
        """INSERT INTO media_assets
           (id, user_id, kind, storage_key, mime_type, byte_size, sha256, width, height, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (aid, user_id, kind, storage_key, mime_type, byte_size, sha256, width, height, utc_now_iso()),
    )
    return aid


# =========================================================================
# Auth & Account Routes
# =========================================================================
@router.get("/api/auth/me")
def auth_me(request: Request) -> dict[str, Any]:
    with db_session() as conn:
        purge_expired_guests(conn)
        legacy = legacy_unclaimed_info(conn)
        sess = get_current_session(conn, request)
        return {
            "authenticated": bool(sess),
            "user": _serialize_user(conn, sess) if sess else None,
            "legacy_available": legacy,
            "master_key_configured": is_master_key_configured(),
            "storage_backend": STORAGE_BACKEND,
            "media_backend": MEDIA_BACKEND,
            "guest_ttl_hours": GUEST_TTL_HOURS,
        }


@router.post("/api/auth/signup", status_code=201)
def auth_signup(payload: SignupIn, request: Request, response: Response) -> dict[str, Any]:
    email = validate_email(payload.email)
    password = validate_password(payload.password)
    with db_session() as conn:
        purge_expired_guests(conn)
        exists = conn.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone()
        if exists:
            raise HTTPException(status_code=409, detail="An account with this email already exists.")
        uid = f"u_{uuid.uuid4().hex[:14]}"
        now = utc_now_iso()
        conn.execute(
            """INSERT INTO users (id, email, password_hash, display_name, is_guest, is_claimed, expires_at, created_at, updated_at)
               VALUES (?, ?, ?, ?, 0, 1, NULL, ?, ?)""",
            (uid, email, hash_password(password), payload.display_name.strip()[:80], now, now),
        )
        ensure_user_singletons(conn, uid)
        claimed_rows = 0
        if payload.claim_existing:
            claimed_rows = claim_legacy_data_into_user(conn, uid)
        _, csrf = create_session(conn, uid, response, user_agent=request.headers.get("user-agent", ""))
        sess = {
            "user_id": uid,
            "email": email,
            "display_name": payload.display_name.strip()[:80],
            "is_guest": 0,
            "user_expires_at": None,
            "csrf_token": csrf,
        }
        return {"user": _serialize_user(conn, sess), "claimed_rows": claimed_rows}


@router.post("/api/auth/login")
def auth_login(payload: LoginIn, request: Request, response: Response) -> dict[str, Any]:
    email = validate_email(payload.email)
    ip = _client_ip(request)
    ip_key = f"ip:{ip}"
    email_key = f"email:{email}"
    failed = False
    result_user: dict[str, Any] | None = None
    with db_session() as conn:
        purge_expired_guests(conn)
        check_rate_limit(conn, ip_key)
        check_rate_limit(conn, email_key)
        row = conn.execute("SELECT * FROM users WHERE email = ? AND is_claimed = 1", (email,)).fetchone()
        if not row or not verify_password(payload.password, row["password_hash"]):
            record_login_failure(conn, ip_key)
            record_login_failure(conn, email_key)
            failed = True
        else:
            clear_rate_limit(conn, ip_key)
            clear_rate_limit(conn, email_key)
            ensure_user_singletons(conn, row["id"])
            _, csrf = create_session(
                conn, row["id"], response, user_agent=request.headers.get("user-agent", ""), is_guest=bool(row["is_guest"])
            )
            sess = {
                "user_id": row["id"],
                "email": row["email"],
                "display_name": row["display_name"],
                "is_guest": row["is_guest"],
                "user_expires_at": row["expires_at"],
                "csrf_token": csrf,
            }
            result_user = _serialize_user(conn, sess)
    if failed or result_user is None:
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    return {"user": result_user}


@router.post("/api/auth/logout")
def auth_logout(request: Request, response: Response) -> dict[str, bool]:
    with db_session() as conn:
        sess = get_current_session(conn, request)
        if sess and sess.get("is_guest"):
            # Reboot guest cleanly on every session end so stale copies never accumulate
            delete_user_and_media(conn, sess["user_id"])
        else:
            revoke_session(conn, request)
        purge_expired_guests(conn)
    clear_session_cookies(response)
    return {"logged_out": True}


@router.post("/api/auth/guest", status_code=201)
def auth_guest(request: Request, response: Response) -> dict[str, Any]:
    with db_session() as conn:
        purge_expired_guests(conn)
        uid = f"g_{uuid.uuid4().hex[:14]}"
        email = f"guest-{uid}@guest.local"
        now_dt = datetime.now(timezone.utc)
        expires = (now_dt + timedelta(hours=GUEST_TTL_HOURS)).isoformat()
        conn.execute(
            """INSERT INTO users (id, email, password_hash, display_name, is_guest, is_claimed, expires_at, created_at, updated_at)
               VALUES (?, ?, '!guest', 'Guest', 1, 1, ?, ?, ?)""",
            (uid, email, expires, now_dt.isoformat(), now_dt.isoformat()),
        )
        ensure_user_singletons(conn, uid)
        seeded = seed_guest_wardrobe(conn, uid)
        _, csrf = create_session(conn, uid, response, user_agent=request.headers.get("user-agent", ""), is_guest=True)
        sess = {
            "user_id": uid,
            "email": email,
            "display_name": "Guest",
            "is_guest": 1,
            "user_expires_at": expires,
            "csrf_token": csrf,
        }
        return {"user": _serialize_user(conn, sess), "seeded_items": seeded}


@router.post("/api/auth/upgrade-guest")
def auth_upgrade_guest(payload: UpgradeGuestIn, request: Request, response: Response) -> dict[str, Any]:
    email = validate_email(payload.email)
    password = validate_password(payload.password)
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        if not sess["is_guest"]:
            raise HTTPException(status_code=400, detail="Only guest accounts can be upgraded.")
        exists = conn.execute("SELECT 1 FROM users WHERE email = ?", (email,)).fetchone()
        if exists:
            raise HTTPException(status_code=409, detail="An account with this email already exists.")
        name = payload.display_name.strip()[:80] or "Wardrobe User"
        conn.execute(
            """UPDATE users SET email = ?, password_hash = ?, display_name = ?, is_guest = 0, expires_at = NULL, updated_at = ?
               WHERE id = ?""",
            (email, hash_password(password), name, utc_now_iso(), sess["user_id"]),
        )
        revoke_session(conn, request)
        _, csrf = create_session(conn, sess["user_id"], response, user_agent=request.headers.get("user-agent", ""), is_guest=False)
        return {
            "user": _serialize_user(
                conn,
                {
                    "user_id": sess["user_id"],
                    "email": email,
                    "display_name": name,
                    "is_guest": 0,
                    "user_expires_at": None,
                    "csrf_token": csrf,
                },
            )
        }


@router.post("/api/auth/change-password")
def auth_change_password(payload: ChangePasswordIn, request: Request) -> dict[str, bool]:
    new_pw = validate_password(payload.new_password)
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        if sess["is_guest"]:
            raise HTTPException(status_code=403, detail="Upgrade your guest account first.")
        row = conn.execute("SELECT password_hash FROM users WHERE id = ?", (sess["user_id"],)).fetchone()
        if not row or not verify_password(payload.current_password, row["password_hash"]):
            raise HTTPException(status_code=400, detail="Current password is incorrect.")
        conn.execute(
            "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
            (hash_password(new_pw), utc_now_iso(), sess["user_id"]),
        )
        revoke_other_sessions(conn, sess["user_id"], request.cookies.get("wardrove_session"))
    return {"changed": True}


@router.delete("/api/auth/account")
def auth_delete_account(request: Request, response: Response) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        removed = delete_user_and_media(conn, sess["user_id"])
    clear_session_cookies(response)
    return {"deleted": True, "removed_media_files": removed}


# =========================================================================
# Per-account UI prefs (Motion slider, Dial, Hand tray, Canvas) & Avatar
# =========================================================================
@router.put("/api/profile/ui-prefs")
def update_ui_prefs(payload: UiPrefsIn, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        ensure_user_singletons(conn, sess["user_id"])
        updates: list[str] = []
        params: list[Any] = []
        if payload.theme is not None:
            updates.append("theme = ?")
            params.append(payload.theme)
        if payload.motion_level is not None:
            updates.append("motion_level = ?")
            params.append(payload.motion_level)
        if payload.canvas_composition is not None:
            updates.append("canvas_composition = ?")
            params.append(payload.canvas_composition)
        if payload.dial_side is not None:
            updates.append("dial_side = ?")
            params.append(payload.dial_side)
        if payload.dial_y_ratio is not None:
            updates.append("dial_y_ratio = ?")
            params.append(payload.dial_y_ratio)
        if payload.hand_tray_ids is not None:
            updates.append("hand_tray_json = ?")
            params.append(json.dumps(payload.hand_tray_ids[:20]))
        if payload.color_follows is not None:
            updates.append("color_follows = ?")
            params.append(1 if payload.color_follows else 0)
        if payload.color_strength is not None:
            updates.append("color_strength = ?")
            params.append(payload.color_strength)
        if updates:
            updates.append("updated_at = ?")
            params.append(utc_now_iso())
            params.append(sess["user_id"])
            conn.execute(f"UPDATE user_profile SET {', '.join(updates)} WHERE user_id = ?", params)
        return _serialize_user(conn, sess)["ui_prefs"]


@router.post("/api/profile/photo")
async def upload_profile_photo(request: Request, file: UploadFile = File(...)) -> dict[str, Any]:
    raw = await file.read()
    try:
        meta = process_attachment_image(raw, file.filename or "avatar.jpg", "profile")
    except InvalidImageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        ensure_user_singletons(conn, sess["user_id"])
        aid = _register_media_row(
            conn,
            sess["user_id"],
            "profile",
            str(meta["storage_key"]),
            str(meta["mime_type"]),
            int(meta["byte_size"]),
            str(meta["sha256"]),
            int(meta["width"]),
            int(meta["height"]),
        )
        conn.execute(
            "UPDATE user_profile SET profile_photo_asset_id = ?, updated_at = ? WHERE user_id = ?",
            (aid, utc_now_iso(), sess["user_id"]),
        )
    return {"asset_id": aid, "avatar_url": meta["url"]}


# =========================================================================
# Phase 3: Hand Rating, Wardrobe Insights & Wear Diary
# =========================================================================
@router.post("/api/outfits/rate")
def rate_hand_outfit(payload: RateOutfitIn, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        return rate_specific_outfit(conn, sess["user_id"], payload.garment_ids, payload.context)


@router.get("/api/wardrobe/insights")
def wardrobe_insights(request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request)
        uid = sess["user_id"]
        garments = list_garments(conn, user_id=uid)
        recently_worn = sorted(
            [g for g in garments if g["last_worn_at"]],
            key=lambda g: g["last_worn_at"] or "",
            reverse=True,
        )[:6]
        not_worn_lately = sorted(
            garments,
            key=lambda g: (0 if not g["last_worn_at"] else 1, g["last_worn_at"] or "", g["wear_count"]),
        )[:6]
        saved_rows = conn.execute(
            """SELECT id, title, status, is_favourite, worn_at, score_total, updated_at
               FROM outfits WHERE user_id = ? AND is_saved = 1 ORDER BY updated_at DESC LIMIT 6""",
            (uid,),
        ).fetchall()
        return {
            "recently_worn": recently_worn,
            "not_worn_lately": not_worn_lately,
            "saved_looks": [dict(r) for r in saved_rows],
        }


@router.get("/api/diary")
def list_diary(
    request: Request,
    month: str = Query(default=""),
    limit: int = Query(default=60, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request)
        uid = sess["user_id"]
        if month:
            rows = conn.execute(
                """SELECT d.*, m.storage_key AS photo_key
                   FROM wear_diary_entries d
                   LEFT JOIN media_assets m ON m.id = d.photo_asset_id AND m.user_id = d.user_id
                   WHERE d.user_id = ? AND d.worn_date LIKE ?
                   ORDER BY d.worn_date DESC, d.created_at DESC
                   LIMIT ? OFFSET ?""",
                (uid, f"{month}%", limit, offset),
            ).fetchall()
        else:
            rows = conn.execute(
                """SELECT d.*, m.storage_key AS photo_key
                   FROM wear_diary_entries d
                   LEFT JOIN media_assets m ON m.id = d.photo_asset_id AND m.user_id = d.user_id
                   WHERE d.user_id = ?
                   ORDER BY d.worn_date DESC, d.created_at DESC
                   LIMIT ? OFFSET ?""",
                (uid, limit, offset),
            ).fetchall()
        items = []
        for r in rows:
            d = dict(r)
            d["garment_ids"] = json.loads(d.pop("garment_ids_json", "[]") or "[]")
            key = d.pop("photo_key", None)
            d["photo_url"] = media_url(key) if key else None
            items.append(d)
        return {"count": len(items), "items": items}


@router.post("/api/diary", status_code=201)
def create_diary_entry(payload: DiaryEntryIn, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        did = f"d_{uuid.uuid4().hex[:12]}"
        now = utc_now_iso()
        # Only store mood if user explicitly consented via save_mood=True
        mood = payload.mood_label.strip() if payload.save_mood else ""
        conn.execute(
            """INSERT INTO wear_diary_entries
               (id, user_id, worn_date, outfit_id, garment_ids_json, custom_name, notes, rating, mood_label, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                did,
                sess["user_id"],
                payload.worn_date,
                payload.outfit_id,
                json.dumps(payload.garment_ids),
                payload.custom_name.strip(),
                payload.notes.strip(),
                payload.rating,
                mood,
                now,
                now,
            ),
        )
        return {
            "id": did,
            "worn_date": payload.worn_date,
            "custom_name": payload.custom_name.strip(),
            "garment_ids": payload.garment_ids,
            "notes": payload.notes.strip(),
            "rating": payload.rating,
            "mood_label": mood,
            "photo_url": None,
        }


@router.patch("/api/diary/{entry_id}")
def patch_diary_entry(entry_id: str, payload: DiaryEntryIn, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        row = conn.execute(
            "SELECT id FROM wear_diary_entries WHERE id = ? AND user_id = ?",
            (entry_id, sess["user_id"]),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Diary entry not found.")
        mood = payload.mood_label.strip() if payload.save_mood else ""
        conn.execute(
            """UPDATE wear_diary_entries
               SET worn_date=?, custom_name=?, garment_ids_json=?, notes=?, rating=?, mood_label=?, updated_at=?
               WHERE id=? AND user_id=?""",
            (
                payload.worn_date,
                payload.custom_name.strip(),
                json.dumps(payload.garment_ids),
                payload.notes.strip(),
                payload.rating,
                mood,
                utc_now_iso(),
                entry_id,
                sess["user_id"],
            ),
        )
        return {"updated": True, "id": entry_id}


@router.delete("/api/diary/{entry_id}")
def delete_diary_entry(entry_id: str, request: Request) -> dict[str, bool]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        cur = conn.execute(
            "DELETE FROM wear_diary_entries WHERE id = ? AND user_id = ?",
            (entry_id, sess["user_id"]),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Diary entry not found.")
        return {"deleted": True}


@router.post("/api/diary/{entry_id}/photo")
async def upload_diary_photo(entry_id: str, request: Request, file: UploadFile = File(...)) -> dict[str, Any]:
    raw = await file.read()
    try:
        meta = process_attachment_image(raw, file.filename or "wear.jpg", "diary")
    except InvalidImageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        row = conn.execute(
            "SELECT id FROM wear_diary_entries WHERE id = ? AND user_id = ?",
            (entry_id, sess["user_id"]),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Diary entry not found.")
        aid = _register_media_row(
            conn,
            sess["user_id"],
            "diary",
            str(meta["storage_key"]),
            str(meta["mime_type"]),
            int(meta["byte_size"]),
            str(meta["sha256"]),
            int(meta["width"]),
            int(meta["height"]),
        )
        conn.execute(
            "UPDATE wear_diary_entries SET photo_asset_id = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            (aid, utc_now_iso(), entry_id, sess["user_id"]),
        )
    return {"asset_id": aid, "photo_url": meta["url"]}


# =========================================================================
# Phase 4: AI Provider Keys (AES-256-GCM write-only), Consents, Memory & Chat
# =========================================================================
@router.get("/api/ai/disclosures")
def ai_disclosures(request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request)
        accepted = {
            r["provider"]
            for r in conn.execute(
                "SELECT provider FROM ai_provider_consents WHERE user_id = ?", (sess["user_id"],)
            ).fetchall()
        }
        return {
            "providers": {
                k: {**v, "accepted": k in accepted} for k, v in PROVIDER_DISCLOSURES.items()
            },
            "master_key_configured": is_master_key_configured(),
        }


@router.post("/api/ai/consents/{provider}")
def accept_ai_consent(provider: Literal["gemini", "groq", "xai"], request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        conn.execute(
            "INSERT OR REPLACE INTO ai_provider_consents (user_id, provider, accepted_at) VALUES (?, ?, ?)",
            (sess["user_id"], provider, utc_now_iso()),
        )
    return {"provider": provider, "accepted": True}


@router.get("/api/ai/keys")
def list_ai_keys(request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request)
        rows = conn.execute(
            """SELECT id, provider, label, last4, priority_order, slot_index, status,
                      is_invalid, is_active, cooldown_until, last_http_status,
                      last_error, last_tested_at, created_at
               FROM ai_api_keys WHERE user_id = ? ORDER BY priority_order ASC, created_at ASC""",
            (sess["user_id"],),
        ).fetchall()
        user_keys = [
            {
                **dict(r),
                "source": "settings",
                "is_invalid": bool(r["is_invalid"]),
                "is_active": bool(r["is_active"]),
            }
            for r in rows
        ]
        env_keys = list_owner_env_key_statuses(conn, sess["user_id"])
        active_key = next(
            (k for k in [*user_keys, *env_keys] if k.get("is_active")),
            None,
        )
        return {
            "master_key_configured": is_master_key_configured(),
            "is_owner": is_owner_account(conn, sess["user_id"]),
            "limits": PROVIDER_KEY_LIMITS,
            "keys": user_keys,
            "env_keys": env_keys,
            "active_key": (
                {"id": active_key["id"], "provider": active_key["provider"], "last4": active_key["last4"], "source": active_key["source"]}
                if active_key
                else None
            ),
            "is_guest": bool(sess["is_guest"]),
        }


@router.post("/api/ai/keys", status_code=201)
def add_ai_key(payload: ApiKeyIn, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        if sess["is_guest"]:
            raise HTTPException(status_code=403, detail="Guest accounts cannot save API keys. Create a free account first.")
        limit = PROVIDER_KEY_LIMITS.get(payload.provider, 1)
        prov_cnt = conn.execute(
            "SELECT COUNT(*) AS cnt FROM ai_api_keys WHERE user_id = ? AND provider = ?",
            (sess["user_id"], payload.provider),
        ).fetchone()["cnt"]
        if prov_cnt >= limit:
            raise HTTPException(
                status_code=400,
                detail=f"Maximum of {limit} {payload.provider} key(s) per account reached.",
            )
        total_cnt = conn.execute(
            "SELECT COUNT(*) AS cnt FROM ai_api_keys WHERE user_id = ?", (sess["user_id"],)
        ).fetchone()["cnt"]
        try:
            ct, nonce, last4 = encrypt_api_key(
                payload.api_key, user_id=sess["user_id"], provider=payload.provider
            )
        except MasterKeyMissingError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        kid = f"k_{uuid.uuid4().hex[:12]}"
        now = utc_now_iso()
        conn.execute(
            """INSERT INTO ai_api_keys
               (id, user_id, provider, label, ciphertext_b64, nonce_b64, last4, priority_order, slot_index, status, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'untested', ?)""",
            (kid, sess["user_id"], payload.provider, payload.label.strip(), ct, nonce, last4, total_cnt + 1, prov_cnt + 1, now),
        )
        return {
            "id": kid,
            "provider": payload.provider,
            "label": payload.label.strip(),
            "last4": last4,
            "priority_order": total_cnt + 1,
            "slot_index": prov_cnt + 1,
            "source": "settings",
            "status": "untested",
            "is_invalid": False,
            "is_active": False,
        }


@router.patch("/api/ai/keys/reorder")
def reorder_ai_keys(payload: ReorderKeysIn, request: Request) -> dict[str, bool]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        for idx, kid in enumerate(payload.ordered_ids, start=1):
            conn.execute(
                "UPDATE ai_api_keys SET priority_order = ? WHERE id = ? AND user_id = ?",
                (idx, kid, sess["user_id"]),
            )
    return {"reordered": True}


@router.delete("/api/ai/keys/{key_id}")
def delete_ai_key(key_id: str, request: Request) -> dict[str, bool]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        cur = conn.execute(
            "DELETE FROM ai_api_keys WHERE id = ? AND user_id = ?", (key_id, sess["user_id"])
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="API key not found.")
    return {"deleted": True}


@router.post("/api/ai/keys/{key_id}/test")
async def test_ai_key(key_id: str, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        try:
            return await test_user_key(conn, sess["user_id"], key_id)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc


# Memory: "What the stylist knows about me"
@router.get("/api/memory")
def get_memory(request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request)
        rows = conn.execute(
            """SELECT id, kind, pref_key, value_json, source, confidence, user_agreed, created_at, updated_at
               FROM learned_preferences WHERE user_id = ? ORDER BY updated_at DESC""",
            (sess["user_id"],),
        ).fetchall()
        items = []
        for r in rows:
            d = dict(r)
            d["value"] = json.loads(d.pop("value_json", "{}") or "{}")
            items.append(d)
        return {"items": items}


@router.patch("/api/memory/{pref_id}")
def patch_memory(pref_id: str, payload: MemoryPatchIn, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        row = conn.execute(
            "SELECT id, kind FROM learned_preferences WHERE id = ? AND user_id = ?",
            (pref_id, sess["user_id"]),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Preference not found.")
        conn.execute(
            "UPDATE learned_preferences SET kind=?, value_json=?, updated_at=? WHERE id=? AND user_id=?",
            (payload.kind or row["kind"], json.dumps(payload.value), utc_now_iso(), pref_id, sess["user_id"]),
        )
        return {"updated": True, "id": pref_id}


@router.delete("/api/memory/{pref_id}")
def delete_memory(pref_id: str, request: Request) -> dict[str, bool]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        cur = conn.execute(
            "DELETE FROM learned_preferences WHERE id = ? AND user_id = ?",
            (pref_id, sess["user_id"]),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Preference not found.")
    return {"deleted": True}


# Chat threads, SSE streaming, attachments, save-as-garment, tool confirm/undo
@router.get("/api/chat/threads")
def list_threads(request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request)
        rows = conn.execute(
            "SELECT id, title, created_at, updated_at FROM chat_threads WHERE user_id = ? ORDER BY updated_at DESC LIMIT 30",
            (sess["user_id"],),
        ).fetchall()
        return {"items": [dict(r) for r in rows]}


@router.post("/api/chat/threads", status_code=201)
def create_thread(request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        tid = f"t_{uuid.uuid4().hex[:12]}"
        now = utc_now_iso()
        conn.execute(
            "INSERT INTO chat_threads (id, user_id, title, created_at, updated_at) VALUES (?, ?, 'Styling chat', ?, ?)",
            (tid, sess["user_id"], now, now),
        )
        return {"id": tid, "title": "Styling chat", "created_at": now, "updated_at": now}


@router.get("/api/chat/threads/{thread_id}")
def get_thread(thread_id: str, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request)
        trow = conn.execute(
            "SELECT * FROM chat_threads WHERE id = ? AND user_id = ?", (thread_id, sess["user_id"])
        ).fetchone()
        if not trow:
            raise HTTPException(status_code=404, detail="Chat thread not found.")
        msgs = conn.execute(
            "SELECT * FROM chat_messages WHERE thread_id = ? AND user_id = ? ORDER BY created_at ASC",
            (thread_id, sess["user_id"]),
        ).fetchall()
        out = []
        for m in msgs:
            d = dict(m)
            d["attachments"] = json.loads(d.pop("attachments_json", "[]") or "[]")
            d["outfit_cards"] = json.loads(d.pop("outfit_cards_json", "[]") or "[]")
            d["detected_intent"] = json.loads(d.pop("detected_intent_json", "{}") or "{}")
            actions = conn.execute(
                "SELECT id, tool_name, args_json, status FROM chat_tool_actions WHERE message_id = ? AND user_id = ?",
                (m["id"], sess["user_id"]),
            ).fetchall()
            d["tool_actions"] = [
                {**dict(a), "args": json.loads(a["args_json"] or "{}")} for a in actions
            ]
            out.append(d)
        return {"thread": dict(trow), "messages": out}


@router.post("/api/chat/attachments", status_code=201)
async def upload_chat_attachment(request: Request, file: UploadFile = File(...)) -> dict[str, Any]:
    raw = await file.read()
    try:
        meta = process_attachment_image(raw, file.filename or "attach.jpg", "chat")
    except InvalidImageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        aid = _register_media_row(
            conn,
            sess["user_id"],
            "chat",
            str(meta["storage_key"]),
            str(meta["mime_type"]),
            int(meta["byte_size"]),
            str(meta["sha256"]),
            int(meta["width"]),
            int(meta["height"]),
        )
    return {"asset_id": aid, "url": meta["url"], "mime_type": meta["mime_type"]}


@router.post("/api/chat/attachments/{asset_id}/save-garment", status_code=201)
def save_attachment_as_garment(
    asset_id: str,
    request: Request,
    name: str = Form(default=""),
    category: str = Form(default=""),
) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        asset = conn.execute(
            "SELECT * FROM media_assets WHERE id = ? AND user_id = ? AND kind = 'chat'",
            (asset_id, sess["user_id"]),
        ).fetchone()
        if not asset:
            raise HTTPException(status_code=404, detail="Attachment not found.")
        folder, fname = asset["storage_key"].split("/", 1)
        path = (MEDIA_DIRS_BY_FOLDER[folder] / fname).resolve()
        if not path.is_file():
            raise HTTPException(status_code=404, detail="Attachment file missing.")
        proc = process_uploaded_garment_image(path.read_bytes(), fname, prefer_onnx=True)
        est = estimate_garment_attributes(proc.rgba_for_analysis)
        auto_attrs = est.attributes
        cat = category.strip() or auto_attrs.get("category", ("shirt", 0.3))[0]
        gname = name.strip() or f"{cat.replace('_', ' ').title()} from chat"
        g = create_garment(
            conn,
            {
                "name": gname,
                "category": cat,
                "color_main": auto_attrs.get("color_main", ("", 0.0))[0],
                "color_main_hex": auto_attrs.get("color_main_hex", ("", 0.0))[0],
                "pattern": auto_attrs.get("pattern", ("unknown", 0.1))[0],
            },
            user_id=sess["user_id"],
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
            confirmed_fields={"category"} if category.strip() else set(),
        )
        for rel, kind in (
            (proc.original_rel, "garment_orig"),
            (proc.processed_rel, "garment_proc"),
            (proc.thumb_rel, "garment_thumb"),
        ):
            if rel:
                _register_media_row(conn, sess["user_id"], kind, rel, "image/png" if rel.endswith(".png") else "image/webp", 0, proc.sha256)
        return g


@router.post("/api/chat/threads/{thread_id}/messages")
async def post_chat_message(thread_id: str, payload: ChatMessageIn, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        uid = sess["user_id"]
        trow = conn.execute(
            "SELECT id FROM chat_threads WHERE id = ? AND user_id = ?", (thread_id, uid)
        ).fetchone()
        if not trow:
            raise HTTPException(status_code=404, detail="Chat thread not found.")

        req_id = uuid.uuid4().hex
        now = utc_now_iso()
        user_mid = f"m_{uuid.uuid4().hex[:12]}"
        asst_mid = f"m_{uuid.uuid4().hex[:12]}"
        intent = detect_intent_and_mood(payload.content)
        conn.execute(
            """INSERT INTO chat_messages (id, thread_id, user_id, role, content, attachments_json, detected_intent_json, status, request_id, created_at)
               VALUES (?, ?, ?, 'user', ?, ?, ?, 'complete', ?, ?)""",
            (user_mid, thread_id, uid, payload.content, json.dumps(payload.attachment_asset_ids), json.dumps(intent), req_id, now),
        )

        images_b64: list[tuple[str, str]] = []
        if payload.allow_photo_send and payload.attachment_asset_ids:
            for aid in payload.attachment_asset_ids[:3]:
                arow = conn.execute(
                    "SELECT storage_key, mime_type FROM media_assets WHERE id = ? AND user_id = ? AND kind = 'chat'",
                    (aid, uid),
                ).fetchone()
                if arow and "/" in arow["storage_key"]:
                    folder, fname = arow["storage_key"].split("/", 1)
                    base = MEDIA_DIRS_BY_FOLDER.get(folder)
                    if base:
                        fpath = (base / fname).resolve()
                        if fpath.parent == base.resolve() and fpath.is_file():
                            images_b64.append((arow["mime_type"] or "image/webp", base64.b64encode(fpath.read_bytes()).decode("ascii")))

        res = await call_stylist_with_failover(
            conn,
            uid,
            asst_mid,
            payload.content,
            preferred_model=payload.preferred_model,
            context_weather=payload.context_weather,
            images=images_b64 or None,
            request_id=req_id,
        )
        conn.execute(
            """INSERT INTO chat_messages (id, thread_id, user_id, role, content, outfit_cards_json, detected_intent_json, status, request_id, created_at)
               VALUES (?, ?, ?, 'assistant', ?, ?, ?, 'complete', ?, ?)""",
            (
                asst_mid,
                thread_id,
                uid,
                res["reply"],
                json.dumps(res["outfits"][:3]),
                json.dumps(res["intent"]),
                req_id,
                utc_now_iso(),
            ),
        )
        conn.execute("UPDATE chat_threads SET updated_at = ? WHERE id = ?", (utc_now_iso(), thread_id))
        return {"message_id": asst_mid, "request_id": req_id, **res}


@router.post("/api/chat/threads/{thread_id}/stream")
async def stream_chat_message(thread_id: str, payload: ChatMessageIn, request: Request) -> StreamingResponse:
    """Server-Sent Events streaming reply (tokens + outfit cards + confirm tool actions + notices)."""
    res = await post_chat_message(thread_id, payload, request)

    async def event_gen() -> AsyncIterator[str]:
        yield f"data: {json.dumps({'type': 'meta', 'intent': res['intent'], 'provider_used': res['provider_used'], 'model_used': res['model_used'], 'key_label': res.get('key_label', ''), 'notices': res['notices'], 'retry_after': res.get('retry_after')})}\n\n"
        words = (res["reply"] or "").split(" ")
        for i in range(0, len(words), 3):
            if await request.is_disconnected():
                return
            chunk = " ".join(words[i : i + 3]) + (" " if i + 3 < len(words) else "")
            yield f"data: {json.dumps({'type': 'delta', 'text': chunk})}\n\n"
        yield f"data: {json.dumps({'type': 'outfits', 'outfits': res['outfits'][:3], 'tool_actions': res.get('tool_actions', []), 'message_id': res['message_id']})}\n\n"
        yield f"data: {json.dumps({'type': 'done'})}\n\n"

    return StreamingResponse(event_gen(), media_type="text/event-stream")


@router.post("/api/chat/actions/{action_id}/confirm")
def confirm_action(action_id: str, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        try:
            return confirm_tool_action(conn, sess["user_id"], action_id)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/api/chat/actions/{action_id}/undo")
def undo_action(action_id: str, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        try:
            return undo_tool_action(conn, sess["user_id"], action_id)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
