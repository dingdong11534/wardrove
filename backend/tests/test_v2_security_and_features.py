"""v2 security, multi-account isolation, upload formats, guest expiry, and AI tool safety tests."""

from __future__ import annotations

import base64
import io
import os
import sys
import tempfile
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pillow_heif
import pytest
from PIL import Image, ImageDraw

TMP_ROOT = Path(tempfile.mkdtemp(prefix="wardrove_v2_sec_"))
os.environ["WARDROBE_DATA_DIR"] = str(TMP_ROOT / "data")
os.environ["API_KEY_MASTER_SECRET"] = base64.b64encode(b"k" * 32).decode("ascii")

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

pillow_heif.register_heif_opener()

from fastapi.testclient import TestClient  # noqa: E402

from app import config as app_config  # noqa: E402
from app.database import db_session, init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.services.ai_stylist_service import confirm_tool_action, execute_tool, undo_tool_action  # noqa: E402


def _fresh_db() -> None:
    if app_config.DB_PATH.exists():
        app_config.DB_PATH.unlink()
    init_db(app_config.DB_PATH)


def _signup(client: TestClient, email: str, password: str = "StrongPass!9876") -> dict:
    r = client.post(
        "/api/auth/signup",
        json={"email": email, "password": password, "display_name": email.split("@")[0], "claim_existing": False},
    )
    assert r.status_code == 201, r.text
    user = r.json()["user"]
    client.headers.update({"X-CSRF-Token": user["csrf_token"]})
    return user


def _make_format_bytes(fmt: str) -> bytes:
    img = Image.new("RGB", (96, 120), (242, 240, 238))
    d = ImageDraw.Draw(img)
    d.rectangle([20, 16, 76, 104], fill=(42, 58, 104))
    buf = io.BytesIO()
    if fmt == "HEIC":
        heif_file = pillow_heif.from_pillow(img)
        heif_file.save(buf, quality=80)
    elif fmt == "HEIF":
        heif_file = pillow_heif.from_pillow(img)
        heif_file.save(buf, quality=80)
    elif fmt == "JPEG":
        exif = img.getexif()
        exif[0x010E] = "SECRET GPS DESCRIPTION"
        img.save(buf, format="JPEG", exif=exif)
    else:
        img.save(buf, format=fmt)
    return buf.getvalue()


def test_two_account_isolation_including_media_diary_keys_and_erase():
    _fresh_db()
    with TestClient(app) as alice, TestClient(app) as bob:
        u_alice = _signup(alice, "alice@example.com")
        u_bob = _signup(bob, "bob@example.com")

        # Alice uploads a garment, diary entry, chat thread, and secret API key
        png = _make_format_bytes("PNG")
        g = alice.post(
            "/api/garments/upload",
            files={"file": ("alice_shirt.png", png, "image/png")},
            data={"name": "Alice Silk Shirt", "category": "shirt", "color_main": "navy"},
        )
        assert g.status_code == 201, g.text
        g_alice = g.json()

        secret_value = "AIzaSyFAKE_SUPER_SECRET_KEY_VALUE_1234"
        k = alice.post("/api/ai/keys", json={"provider": "gemini", "label": "Mine", "api_key": secret_value})
        assert k.status_code == 201, k.text
        assert secret_value not in k.text
        assert k.json()["last4"] == "1234"

        d = alice.post("/api/diary", json={"worn_date": "2026-12-20", "custom_name": "Alice Private Day", "garment_ids": [g_alice["id"]], "rating": 5})
        assert d.status_code == 201
        t = alice.post("/api/chat/threads").json()

        # Bob cannot list/get/delete Alice's garment, media, diary, chat, or keys
        assert bob.get("/api/garments").json()["count"] == 0
        assert bob.get(f"/api/garments/{g_alice['id']}").status_code == 404
        assert bob.get(g_alice["image_processed_url"]).status_code == 404
        assert bob.get(g_alice["image_original_url"]).status_code == 404
        assert bob.get("/api/diary").json()["count"] == 0
        assert bob.delete(f"/api/diary/{d.json()['id']}").status_code == 404
        assert bob.get(f"/api/chat/threads/{t['id']}").status_code == 404
        assert bob.get("/api/ai/keys").json()["keys"] == []
        assert bob.delete(f"/api/ai/keys/{k.json()['id']}").status_code == 404

        # Bob erasing EVERYTHING must leave Alice's garment, diary, and key untouched!
        bob.post("/api/erase", json={"everything": True, "confirm": "ERASE"})
        assert alice.get("/api/garments").json()["count"] == 1
        assert alice.get("/api/diary").json()["count"] == 1
        assert len(alice.get("/api/ai/keys").json()["keys"]) == 1

        # Secret NEVER appears in Alice's key listing, JSON export, or ZIP export!
        assert secret_value not in alice.get("/api/ai/keys").text
        exp_json = alice.get("/api/export").text
        assert secret_value not in exp_json
        assert "ai_api_keys" not in exp_json
        exp_zip = alice.get("/api/export/zip")
        assert exp_zip.status_code == 200
        with zipfile.ZipFile(io.BytesIO(exp_zip.content)) as zf:
            for nm in zf.namelist():
                if nm.endswith(".json"):
                    assert secret_value not in zf.read(nm).decode("utf-8")

        # Unauthenticated requests fail cleanly
        with TestClient(app) as anon:
            assert anon.get("/api/garments").status_code == 401
            assert anon.get(g_alice["image_processed_url"]).status_code == 401

        assert u_alice["id"] != u_bob["id"]


def test_guest_40_items_key_block_and_expiry():
    _fresh_db()
    with TestClient(app) as c:
        r = c.post("/api/auth/guest")
        assert r.status_code == 201, r.text
        user = r.json()["user"]
        assert user["is_guest"] is True
        assert r.json()["seeded_items"] == 40
        c.headers.update({"X-CSRF-Token": user["csrf_token"]})

        assert c.get("/api/garments").json()["total"] == 40
        # Guests CANNOT save API keys
        rk = c.post("/api/ai/keys", json={"provider": "groq", "label": "Blocked", "api_key": "dummy-blocked-guest-value-0001"})
        assert rk.status_code == 403

        # Deterministic outfit rating works with NO API key!
        gids = [g["id"] for g in c.get("/api/garments", params={"limit": 3}).json()["items"]]
        rated = c.post("/api/outfits/rate", json={"garment_ids": gids, "context": {"occasion": "college", "weather": "clear"}})
        assert rated.status_code == 200
        assert "score_total" in rated.json()

        # Expire the guest user manually in DB -> next auth/me purges guest & rows
        past = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
        with db_session() as conn:
            conn.execute("UPDATE users SET expires_at = ? WHERE id = ?", (past, user["id"]))
        me = c.get("/api/auth/me").json()
        assert me["authenticated"] is False
        with db_session() as conn:
            assert conn.execute("SELECT COUNT(*) FROM users WHERE id = ?", (user["id"],)).fetchone()[0] == 0
            assert conn.execute("SELECT COUNT(*) FROM garments WHERE user_id = ?", (user["id"],)).fetchone()[0] == 0


@pytest.mark.parametrize(
    "ext,fmt",
    [
        ("jpg", "JPEG"),
        ("png", "PNG"),
        ("webp", "WEBP"),
        ("gif", "GIF"),
        ("bmp", "BMP"),
        ("tiff", "TIFF"),
        ("heic", "HEIC"),
        ("heif", "HEIF"),
        ("avif", "AVIF"),
    ],
)
def test_all_9_image_formats_accepted_and_exif_stripped(ext: str, fmt: str):
    _fresh_db()
    with TestClient(app) as c:
        _signup(c, f"fmt_{ext}@example.com")
        raw = _make_format_bytes(fmt)
        r = c.post("/api/chat/attachments", files={"file": (f"test.{ext}", raw, "application/octet-stream")})
        assert r.status_code == 201, f"{ext}: {r.text}"
        img_resp = c.get(r.json()["url"])
        assert img_resp.status_code == 200
        assert b"SECRET GPS DESCRIPTION" not in img_resp.content


def test_svg_rejected_everywhere():
    _fresh_db()
    with TestClient(app) as c:
        _signup(c, "svgcheck@example.com")
        svg = b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
        assert c.post("/api/chat/attachments", files={"file": ("x.svg", svg, "image/svg+xml")}).status_code == 400
        assert c.post("/api/chat/attachments", files={"file": ("fake.png", svg, "image/png")}).status_code == 400
        assert c.post("/api/garments/upload", files={"file": ("evil.svg", svg, "image/svg+xml")}).status_code == 400
        assert c.post("/api/profile/photo", files={"file": ("evil.png", b"<?xml version='1.0'?><svg/>", "image/png")}).status_code == 400


def test_csrf_rate_limit_and_password_change():
    _fresh_db()
    with TestClient(app) as c:
        _signup(c, "sec@example.com", "OldPassword!123")
        # Wrong CSRF fails on mutating endpoint
        good_csrf = c.headers["X-CSRF-Token"]
        c.headers["X-CSRF-Token"] = "bad-token"
        assert c.post("/api/garments", json={"name": "Blocked", "category": "shirt"}).status_code == 403

        # Restore CSRF and test Argon2id password change
        c.headers["X-CSRF-Token"] = good_csrf
        assert c.post("/api/auth/change-password", json={"current_password": "OldPassword!123", "new_password": "NewPassword!456"}).status_code == 200
        assert c.post("/api/auth/logout").status_code == 200
        assert c.post("/api/auth/login", json={"email": "sec@example.com", "password": "OldPassword!123"}).status_code == 401
        r_ok = c.post("/api/auth/login", json={"email": "sec@example.com", "password": "NewPassword!456"})
        assert r_ok.status_code == 200

        # Login with wrong password repeatedly hits rate limit (429 after LOGIN_MAX_ATTEMPTS=10)
        statuses = []
        for _ in range(12):
            statuses.append(
                c.post("/api/auth/login", json={"email": "sec@example.com", "password": "WrongPassword!"}).status_code
            )
        assert 429 in statuses


def test_tool_calling_validation_spoof_guard_confirm_undo_and_mood_consent():
    _fresh_db()
    with TestClient(app) as alice:
        u = _signup(alice, "tools@example.com")
        g = alice.post("/api/garments", json={"name": "Navy Kurta", "category": "kurta", "color_main": "navy"}).json()
        tid = alice.post("/api/chat/threads").json()["id"]
        with db_session() as conn:
            mid = "m_test_tool"
            conn.execute(
                "INSERT INTO chat_messages (id, thread_id, user_id, role, content, created_at) VALUES (?, ?, ?, 'assistant', 'ok', '2026-12-25T00:00:00Z')",
                (mid, tid, u["id"]),
            )
            # Malformed args rejected
            assert execute_tool(conn, u["id"], mid, "rate_outfit", {"garment_ids": []})["ok"] is False
            assert execute_tool(conn, u["id"], mid, "nonexistent_tool", {})["ok"] is False
            # user_id spoofing ignored — scoped strictly to session user
            r_spoof = execute_tool(conn, u["id"], mid, "search_wardrobe", {"user_id": "someone-else", "query": "kurta"})
            assert r_spoof["ok"] is True
            assert r_spoof["count"] == 1
            # Mood preference blocked without explicit mood_consent=True
            assert execute_tool(conn, u["id"], mid, "update_preference", {"kind": "mood", "pref_key": "today", "value": "low"})["ok"] is False
            # Mutating tool creates pending_confirm card, confirms cleanly, and undoes cleanly!
            pend = execute_tool(conn, u["id"], mid, "save_outfit", {"title": "Stylist Look", "garment_ids": [g["id"]]})
            assert pend["ok"] is True and pend["pending_confirm"] is True
            assert conn.execute("SELECT COUNT(*) FROM outfits WHERE user_id = ?", (u["id"],)).fetchone()[0] == 0
            confirm_tool_action(conn, u["id"], pend["action_id"])
            assert conn.execute("SELECT COUNT(*) FROM outfits WHERE user_id = ?", (u["id"],)).fetchone()[0] == 1
            undo_tool_action(conn, u["id"], pend["action_id"])
            assert conn.execute("SELECT COUNT(*) FROM outfits WHERE user_id = ?", (u["id"],)).fetchone()[0] == 0
