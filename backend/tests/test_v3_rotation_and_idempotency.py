"""v3 tests: guest reboot on logout, owner env key gating, rotation order,
cooldown / invalid / 400-no-rotate behavior, provider caps (3/3/1), and tool idempotency.
Note: HTTP error-path tests use mocked transports; live provider probes run separately once backend/.env is filled.
"""

from __future__ import annotations

import base64
import os
import sys
import tempfile
from pathlib import Path
from unittest.mock import AsyncMock, patch

import httpx
import pytest

TMP_ROOT = Path(tempfile.mkdtemp(prefix="wardrove_v3_rot_"))
os.environ["WARDROBE_DATA_DIR"] = str(TMP_ROOT / "data")
os.environ["API_KEY_MASTER_SECRET"] = base64.b64encode(b"z" * 32).decode("ascii")
os.environ["OWNER_USERNAME"] = "boss@example.com"
os.environ["OWNER_GEMINI_API_KEY_1"] = "fake-owner-gemini-slot-1111"
os.environ["OWNER_GEMINI_API_KEY_2"] = "fake-owner-gemini-slot-2222"
os.environ["OWNER_XAI_API_KEY_1"] = "fake-owner-grok-slot-3333"
os.environ["OWNER_GROQ_API_KEY"] = "fake-owner-groq-slot-4444"

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from fastapi.testclient import TestClient  # noqa: E402

from app import config as app_config  # noqa: E402
from app.database import db_session, init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.services.ai_stylist_service import (  # noqa: E402
    build_ordered_key_candidates,
    call_stylist_with_failover,
    execute_tool,
)


def _fresh_db() -> None:
    if app_config.DB_PATH.exists():
        app_config.DB_PATH.unlink()
    init_db(app_config.DB_PATH)


def _signup(client: TestClient, email: str, password: str = "StrongPass!123") -> dict:
    r = client.post(
        "/api/auth/signup",
        json={"email": email, "password": password, "display_name": "Test", "claim_existing": False},
    )
    assert r.status_code == 201, r.text
    u = r.json()["user"]
    client.headers.update({"X-CSRF-Token": u["csrf_token"]})
    return u


def test_guest_reboots_on_logout_and_never_sees_owner_env_keys():
    _fresh_db()
    with TestClient(app) as c:
        r = c.post("/api/auth/guest")
        assert r.status_code == 201
        gid = r.json()["user"]["id"]
        c.headers["X-CSRF-Token"] = r.json()["user"]["csrf_token"]

        kinfo = c.get("/api/ai/keys").json()
        assert kinfo["is_owner"] is False
        assert kinfo["env_keys"] == []
        assert "fake-owner-gemini-slot-1111" not in str(kinfo)

        # Logout wipes guest user + garments completely
        assert c.post("/api/auth/logout").status_code == 200
        with db_session() as conn:
            assert conn.execute("SELECT COUNT(*) FROM users WHERE id = ?", (gid,)).fetchone()[0] == 0
            assert conn.execute("SELECT COUNT(*) FROM garments WHERE user_id = ?", (gid,)).fetchone()[0] == 0


def test_owner_gating_rotation_order_and_provider_caps():
    _fresh_db()
    with TestClient(app) as owner, TestClient(app) as other:
        u_owner = _signup(owner, "boss@example.com")
        u_other = _signup(other, "other@example.com")

        # Other user NEVER gets owner env keys
        assert other.get("/api/ai/keys").json()["env_keys"] == []
        # Owner gets non-secret env metadata only
        ok_env = owner.get("/api/ai/keys").json()
        assert ok_env["is_owner"] is True
        assert [k["last4"] for k in ok_env["env_keys"]] == ["1111", "2222", "3333", "4444"]
        assert "fake-owner-" not in owner.get("/api/ai/keys").text

        # Enforce 3 Gemini / 3 Grok / 1 Groq cap in Settings
        for i in range(3):
            assert owner.post("/api/ai/keys", json={"provider": "gemini", "api_key": f"settings-gem-{i}-999{i}"}).status_code == 201
        assert owner.post("/api/ai/keys", json={"provider": "gemini", "api_key": "settings-gem-overflow"}).status_code == 400
        assert owner.post("/api/ai/keys", json={"provider": "groq", "api_key": "settings-groq-one"}).status_code == 201
        assert owner.post("/api/ai/keys", json={"provider": "groq", "api_key": "settings-groq-two"}).status_code == 400

        # Order: Settings keys first, then Gemini 1..2 -> Grok 1 -> Groq
        with db_session() as conn:
            cands = build_ordered_key_candidates(conn, u_owner["id"])
            assert [c["source"] for c in cands[:4]] == ["settings", "settings", "settings", "settings"]
            assert [c["slot_name"] for c in cands[4:]] == [
                "OWNER_GEMINI_API_KEY_1",
                "OWNER_GEMINI_API_KEY_2",
                "OWNER_XAI_API_KEY_1",
                "OWNER_GROQ_API_KEY",
            ]
            assert build_ordered_key_candidates(conn, u_other["id"]) == []


@pytest.mark.anyio
async def test_rotation_429_cooldown_401_invalid_and_400_no_rotate():
    _fresh_db()
    with TestClient(app) as owner:
        u = _signup(owner, "boss@example.com")
        for p in ("gemini", "xai", "groq"):
            assert owner.post(f"/api/ai/consents/{p}").status_code == 200

        # 1) First key 429 (Retry-After: 45), second 401 (invalid), third succeeds -> active pinned!
        calls: list[str] = []

        async def mock_models(provider: str, key: str) -> list[str]:
            return [f"{provider}-test-model"]

        async def mock_run(conn, uid, mid, req_id, provider, key, model, sys_p, usr_p, wctx, images=None):
            calls.append(key[-4:])
            if key.endswith("1111"):
                req = httpx.Request("POST", "https://example.invalid")
                res = httpx.Response(429, headers={"retry-after": "45"}, request=req)
                raise httpx.HTTPStatusError("rate limited", request=req, response=res)
            if key.endswith("2222"):
                req = httpx.Request("POST", "https://example.invalid")
                res = httpx.Response(401, request=req, text="unauthorized")
                raise httpx.HTTPStatusError("invalid", request=req, response=res)
            return ("Styled reply from Grok", [])

        with patch("app.services.ai_stylist_service.fetch_provider_models", new=AsyncMock(side_effect=mock_models)), \
             patch("app.services.ai_stylist_service._run_provider_with_tools", new=AsyncMock(side_effect=mock_run)):
            with db_session() as conn:
                res = await call_stylist_with_failover(conn, u["id"], "m1", "casual college outfit")
                assert res["provider_used"] == "xai"
                assert res["key_label"] == "env:3333"
                assert calls == ["1111", "2222", "3333"]

                # Next message should keep using pinned active key (3333) directly!
                calls.clear()
                res2 = await call_stylist_with_failover(conn, u["id"], "m2", "another look")
                assert res2["key_label"] == "env:3333"
                assert calls == ["3333"]

                # App-caused 400 MUST NOT rotate to any other key!
                async def mock_bad_400(*args, **kwargs):
                    calls.append("bad400")
                    req = httpx.Request("POST", "https://example.invalid")
                    res_400 = httpx.Response(400, request=req, text="malformed schema field")
                    raise httpx.HTTPStatusError("bad request", request=req, response=res_400)

                calls.clear()
                with patch("app.services.ai_stylist_service._run_provider_with_tools", new=AsyncMock(side_effect=mock_bad_400)):
                    res3 = await call_stylist_with_failover(conn, u["id"], "m3", "test 400")
                    assert res3["provider_used"] == "error"
                    assert calls == ["bad400"]

                # Check DB state persisted cooldown on 1111 and invalid on 2222
                st = {r["slot_name"]: dict(r) for r in conn.execute("SELECT * FROM owner_env_key_state").fetchall()}
                assert st["OWNER_GEMINI_API_KEY_1"]["cooldown_until"] is not None
                assert st["OWNER_GEMINI_API_KEY_2"]["is_invalid"] == 1
                assert st["OWNER_XAI_API_KEY_1"]["is_active"] == 1


def test_mutating_tool_idempotency_across_retries():
    _fresh_db()
    with TestClient(app) as c:
        u = _signup(c, "idem@example.com")
        g = c.post("/api/garments", json={"name": "Indigo Kurta", "category": "kurta"}).json()
        tid = c.post("/api/chat/threads").json()["id"]
        with db_session() as conn:
            mid = "m_idem_1"
            conn.execute(
                "INSERT INTO chat_messages (id, thread_id, user_id, role, content, request_id, created_at) VALUES (?, ?, ?, 'assistant', 'ok', 'req-xyz', '2026-12-26T00:00:00Z')",
                (mid, tid, u["id"]),
            )
            a1 = execute_tool(conn, u["id"], mid, "save_outfit", {"title": "Kurta Day", "garment_ids": [g["id"]]}, request_id="req-xyz")
            a2 = execute_tool(conn, u["id"], mid, "save_outfit", {"title": "Kurta Day", "garment_ids": [g["id"]]}, request_id="req-xyz")
            assert a1["ok"] is True
            assert a2["ok"] is True
            assert a2.get("deduplicated") is True
            assert a1["action_id"] == a2["action_id"]
            assert conn.execute("SELECT COUNT(*) FROM chat_tool_actions WHERE user_id = ?", (u["id"],)).fetchone()[0] == 1
