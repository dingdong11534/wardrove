"""Tests for new backend endpoints: planner, ZIP export, missing-piece preservation, and selective erase.

All erase operations run STRICTLY against an isolated temporary SQLite database & media directory.
"""

from __future__ import annotations

import io
import os
import sys
import tempfile
import zipfile
from pathlib import Path

import pytest
from PIL import Image, ImageDraw

TMP_ROOT = Path(tempfile.mkdtemp(prefix="wardrove_new_test_"))
os.environ["WARDROBE_DATA_DIR"] = str(TMP_ROOT / "data")

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from fastapi.testclient import TestClient  # noqa: E402

from app.database import init_db  # noqa: E402
from app.main import app  # noqa: E402


def _sample_png(color=(42, 58, 104)) -> bytes:
    img = Image.new("RGB", (200, 250), (245, 243, 244))
    d = ImageDraw.Draw(img)
    d.rectangle([50, 30, 150, 220], fill=color)
    b = io.BytesIO()
    img.save(b, format="PNG")
    return b.getvalue()


@pytest.fixture()
def client():
    from app import config as app_config
    db_file = app_config.DB_PATH
    if db_file.exists():
        db_file.unlink()
    init_db(db_file)
    with TestClient(app) as c:
        r = c.post(
            "/api/auth/signup",
            json={"email": "owner2@example.com", "password": "TestPassword123!", "display_name": "Owner2", "claim_existing": False},
        )
        assert r.status_code == 201, r.text
        c.headers.update({"X-CSRF-Token": r.json()["user"]["csrf_token"]})
        yield c


def test_planner_zip_export_and_outfits_using(client: TestClient):
    g1 = client.post(
        "/api/garments/upload",
        files={"file": ("shirt.png", _sample_png(), "image/png")},
        data={"name": "Indigo Shirt", "category": "shirt", "color_main": "indigo", "is_sample": "false"},
    ).json()
    assert g1["is_sample"] is False
    assert g1["color_main"] == "indigo"

    g2 = client.post(
        "/api/garments",
        json={"name": "Black Shoes", "category": "shoes", "color_main": "black", "is_sample": True},
    ).json()
    assert g2["is_sample"] is True

    outfit = client.post(
        "/api/outfits",
        json={"title": "Office Set", "template": "separates", "garment_ids": [g1["id"], g2["id"]], "status": "worn"},
    ).json()

    # Item detail includes outfits_using
    detail = client.get(f"/api/garments/{g1['id']}").json()
    assert any(o["id"] == outfit["id"] for o in detail["outfits_using"])

    # Planner upsert / list / delete
    p = client.put("/api/planner/2026-12-24", json={"outfit_id": outfit["id"], "note": "Presentation"}).json()
    assert p["plan_date"] == "2026-12-24"
    assert p["outfit"]["title"] == "Office Set"
    assert len(client.get("/api/planner").json()["items"]) == 1

    # Export ZIP includes JSON + images
    z_resp = client.get("/api/export/zip")
    assert z_resp.status_code == 200
    assert z_resp.headers["content-type"] == "application/zip"
    with zipfile.ZipFile(io.BytesIO(z_resp.content)) as zf:
        names = zf.namelist()
        assert "wardrove_backup.json" in names
        assert any(n.startswith("media/") for n in names)

    # Deleting sample items keeps the outfit and marks the missing piece!
    prev = client.post("/api/erase/preview", json={"sample_items": True}).json()
    assert prev["will_erase"]["garments"] == 1
    assert prev["will_keep"]["garments"] == 1
    assert len(prev["affected_outfits"]) == 1
    assert "Black Shoes" in prev["affected_outfits"][0]["missing_pieces"]

    erased = client.post("/api/erase", json={"sample_items": True, "confirm": "ERASE"}).json()
    assert erased["erased"] is True
    assert client.get("/api/garments").json()["count"] == 1  # own shirt kept!

    out_after = client.get("/api/outfits").json()["items"][0]
    assert out_after["id"] == outfit["id"]
    assert any(m["label"] == "Black Shoes" for m in out_after["missing_pieces"])

    # Theme preference saved & reset by preferences erase
    client.put("/api/profile", json={"display_name": "Kunal", "theme": "dark"})
    assert client.get("/api/profile").json()["theme"] == "dark"

    # Wear history erase clears worn_at and keeps garments & outfits
    client.post("/api/erase", json={"wear_history": True, "confirm": "ERASE"})
    assert client.get("/api/outfits").json()["items"][0]["status"] == "saved"
    assert client.get("/api/outfits").json()["items"][0]["worn_at"] is None
    assert client.get("/api/garments").json()["count"] == 1

    # Planner erase keeps outfits & garments
    client.post("/api/erase", json={"planner": True, "confirm": "ERASE"})
    assert client.get("/api/planner").json()["items"] == []
    assert client.get("/api/outfits").json()["count"] == 1

    # Preferences erase resets theme and keeps wardrobe
    client.post("/api/erase", json={"preferences": True, "confirm": "ERASE"})
    assert client.get("/api/profile").json()["theme"] == "light"
    assert client.get("/api/garments").json()["count"] == 1

    # Everything erase clears all
    client.post("/api/erase", json={"everything": True, "confirm": "ERASE"})
    assert client.get("/api/garments").json()["count"] == 0
    assert client.get("/api/outfits").json()["count"] == 0


def test_erase_requires_explicit_confirm(client: TestClient):
    r = client.post("/api/erase", json={"sample_items": True, "confirm": "NO"})
    assert r.status_code == 422
