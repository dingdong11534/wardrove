"""Automated verification suite for Wardrove MVP.

Covers:
- Astra's exact 36-row wet/dry arithmetic trace (T12)
- Colour engine: sRGB->CIELAB/CIELCh, ΔE00, hue wraparound, neutral suppression, multi-colour palettes
- Image pipeline: validation, invalid-file rejection, path-traversal guard, u2netp cutout + classical fallback, original preservation
- Wardrobe persistence & reload, duplicate physical copies (T06), attribute precedence over reprocessing (T14), soft delete tombstone (T15)
- Recommendations: empty closet (T01), lock enforcement (T02), drying exclusion & hem warning (T03), missing closed shoes partial look (T04), alternate clean shoe restoration (T05), manual weather without GPS (T07), no body profile/image requirement (T08), feedback undo (T13), partial catalogue gap honesty (T16)
"""

from __future__ import annotations

import csv
import io
import os
import sys
import tempfile
from pathlib import Path

import pytest
from PIL import Image, ImageDraw

# Configure isolated temporary data dir BEFORE importing app modules
TMP_ROOT = Path(tempfile.mkdtemp(prefix="wardrove_test_"))
os.environ["WARDROBE_DATA_DIR"] = str(TMP_ROOT / "data")

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from fastapi.testclient import TestClient  # noqa: E402

from app.database import db_session, init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.services.colour_engine import (  # noqa: E402
    analyze_outfit_palette,
    delta_e_2000,
    describe_hex,
    hue_distance,
    lab_to_lch,
    rgb_to_lab,
)
from app.services.image_processing import resolve_safe_media_path  # noqa: E402
from app.services.recommendation_engine import compute_reliability_adjusted_score  # noqa: E402


def _make_garment_png(
    bg=(242, 240, 234),
    fg=(42, 58, 104),
    size=(260, 320),
    with_stripe=False,
) -> bytes:
    """Create a synthetic clothing image on a clean backdrop for real pipeline tests."""
    img = Image.new("RGB", size, bg)
    d = ImageDraw.Draw(img)
    # Kurta/shirt-like silhouette
    poly = [(80, 45), (180, 45), (225, 110), (195, 140), (178, 115), (182, 275), (78, 275), (82, 115), (65, 140), (35, 110)]
    d.polygon(poly, fill=fg)
    if with_stripe:
        for y in range(60, 265, 22):
            d.rectangle([82, y, 178, y + 7], fill=(235, 230, 215))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


@pytest.fixture()
def client():
    # Fresh DB per test using active app config path (safe regardless of pytest import order)
    from app import config as app_config
    db_file = app_config.DB_PATH
    if db_file.exists():
        db_file.unlink()
    init_db(db_file)
    with TestClient(app) as c:
        r = c.post(
            "/api/auth/signup",
            json={"email": "owner@example.com", "password": "TestPassword123!", "display_name": "Owner", "claim_existing": False},
        )
        assert r.status_code == 201, r.text
        csrf = r.json()["user"]["csrf_token"]
        c.headers.update({"X-CSRF-Token": csrf})
        yield c


# ---------------------------------------------------------------------------
# 1. Exact Astra Scoring Trace (T12)
# ---------------------------------------------------------------------------
def test_astra_exact_ranking_trace():
    trace_path = BACKEND_DIR.parent.parent / "Wardrove-research" / "notes" / "ranking_trace.csv"
    if not trace_path.exists():
        pytest.skip("Astra ranking_trace.csv not found in parent workspace.")

    grouped: dict[tuple[str, str], dict] = {}
    with trace_path.open() as f:
        for row in csv.DictReader(f):
            key = (row["scenario"], row["look"])
            entry = grouped.setdefault(key, {"weights": {}, "factors": {}, "expected": float(row["total_for_look"])})
            entry["weights"][row["factor"]] = float(row["weight"])
            entry["factors"][row["factor"]] = (float(row["raw"]), float(row["reliability"]))

    assert len(grouped) == 6
    expected_totals = {
        ("wet", "A"): 80.75,
        ("wet", "B"): 80.50,
        ("wet", "C"): 81.50,
        ("dry", "A"): 75.75,
        ("dry", "B"): 86.00,
        ("dry", "C"): 79.00,
    }
    for key, data in grouped.items():
        res = compute_reliability_adjusted_score(data["factors"], data["weights"])
        assert abs(res["total"] - data["expected"]) < 1e-3, f"Mismatch for {key}: {res['total']} vs {data['expected']}"
        assert abs(res["total"] - expected_totals[key]) < 1e-3


# ---------------------------------------------------------------------------
# 2. Colour Intelligence Tests
# ---------------------------------------------------------------------------
def test_colour_math_and_wraparound():
    assert hue_distance(358.0, 2.0) == pytest.approx(4.0)
    assert hue_distance(10.0, 350.0) == pytest.approx(20.0)
    assert hue_distance(0.0, 180.0) == pytest.approx(180.0)

    # Identical colour gives ΔE00 == 0
    lab_indigo = rgb_to_lab(42, 58, 104)
    assert delta_e_2000(lab_indigo, lab_indigo) == pytest.approx(0.0, abs=1e-4)

    # Neutrals suppress hue noise
    lab_grey = rgb_to_lab(130, 130, 132)
    lch_grey = lab_to_lch(*lab_grey)
    assert lch_grey["h"] is None

    # White stays light achromatic
    white_info = describe_hex("#F4F4F2")
    assert white_info is not None
    assert white_info["is_neutral"] is True
    assert "light" in white_info["approx_tone"]

    # Outfit palette respects multi-colour secondary accents
    res = analyze_outfit_palette(
        [
            {"name": "Indigo Kurta", "role": "top", "color_main": "indigo", "color_main_hex": "#2A3A68", "color_secondary": ["ivory"]},
            {"name": "Ivory Trousers", "role": "bottom", "color_main": "ivory", "color_main_hex": "#ECE6D3", "color_secondary": []},
            {"name": "Rust Scarf", "role": "dupatta", "color_main": "rust", "color_main_hex": "#9F4726", "color_secondary": ["indigo"]},
        ]
    )
    assert res.reliability == 1.0
    assert res.score > 0.65
    assert "shared colour" in res.explanation.lower() or "repeated" in res.explanation.lower() or len(res.palette_shares) >= 3


# ---------------------------------------------------------------------------
# 3. Upload Validation, Background Removal & Path Traversal Security
# ---------------------------------------------------------------------------
def test_upload_processing_and_security(client: TestClient):
    # Reject invalid extension
    r_bad_ext = client.post(
        "/api/garments/upload",
        files={"file": ("evil.txt", b"not an image", "text/plain")},
    )
    assert r_bad_ext.status_code == 400

    # Reject fake PNG containing text bytes
    r_fake = client.post(
        "/api/garments/upload",
        files={"file": ("fake.png", b"hello world not png", "image/png")},
    )
    assert r_fake.status_code == 400

    # Path traversal blocked
    assert resolve_safe_media_path("../../etc/passwd") is None
    r_trav = client.get("/media/processed/..%2F..%2Fetc%2Fpasswd")
    assert r_trav.status_code in (400, 404)

    # Valid clothing upload produces original + transparent cutout + thumbnail + honest method
    png_bytes = _make_garment_png(bg=(245, 245, 242), fg=(42, 58, 104))
    r_ok = client.post(
        "/api/garments/upload",
        files={"file": ("blue_kurta.png", png_bytes, "image/png")},
        data={"name": "My Indigo Kurta", "category": "kurta", "formality": "3", "occasions": "college,office"},
    )
    assert r_ok.status_code == 201, r_ok.text
    item = r_ok.json()
    assert item["processing_method"] in ("u2netp-onnx", "border-lab-fallback", "original-fallback")
    assert item["image_original_url"] is not None
    assert item["image_processed_url"] is not None
    assert item["image_thumb_url"] is not None
    assert item["color_main"] != ""
    # Category was explicitly supplied so it is user_confirmed
    assert item["provenance"]["category"]["source"] == "user_confirmed"
    # Colour was auto-detected so it stays auto_estimated (never disguised as confirmed!)
    assert item["provenance"]["color_main"]["source"] == "auto_estimated"

    # Fetch processed PNG and verify it actually has RGBA transparency
    proc_resp = client.get(item["image_processed_url"])
    assert proc_resp.status_code == 200
    proc_img = Image.open(io.BytesIO(proc_resp.content))
    assert proc_img.mode == "RGBA"

    # Confirm colour & verify user_confirmed survives reprocessing (T14)
    r_patch = client.patch(
        f"/api/garments/{item['id']}",
        json={"color_main": "royal blue", "color_main_hex": "#294FA3"},
    )
    assert r_patch.status_code == 200
    r_reproc = client.post(f"/api/garments/{item['id']}/reprocess")
    assert r_reproc.status_code == 200
    after = r_reproc.json()
    assert after["color_main"] == "royal blue"
    assert after["provenance"]["color_main"]["source"] == "user_confirmed"


# ---------------------------------------------------------------------------
# 4. Full User Journey & Astra Acceptance Cases (T01-T08, T13, T15, T16)
# ---------------------------------------------------------------------------
def test_end_to_end_recommendation_and_gaps(client: TestClient):
    # T01: empty closet -> honest incomplete gap, never invents items
    r_empty = client.post("/api/recommendations", json={"occasion": "office"})
    assert r_empty.status_code == 200
    data_empty = r_empty.json()
    assert data_empty["outfits"] == []
    assert data_empty["gap_analysis"]["status"] == "empty_wardrobe"

    # Populate minimal wardrobe with NO body profile and NO images (T08)
    kurta = client.post("/api/garments", json={
        "name": "Blue Kurta", "category": "kurta", "color_main": "indigo",
        "formality": 3, "occasions": ["college", "office"], "rain_friendly": True,
    }).json()
    shirt = client.post("/api/garments", json={
        "name": "White Shirt", "category": "shirt", "color_main": "white",
        "formality": 3, "occasions": ["college", "office"], "rain_friendly": True,
    }).json()
    stone = client.post("/api/garments", json={
        "name": "Stone Straight Trousers", "category": "trousers", "color_main": "stone",
        "fit": "straight", "formality": 3, "occasions": ["college", "office"],
        "hem_clearance": "ankle_clear", "rain_friendly": True,
    }).json()
    navy = client.post("/api/garments", json={
        "name": "Navy Wide Trousers", "category": "trousers", "color_main": "navy",
        "fit": "relaxed", "formality": 3, "occasions": ["college", "office"],
        "hem_clearance": "low", "rain_friendly": False,
    }).json()
    shoes1 = client.post("/api/garments", json={
        "name": "Black Closed Shoes", "category": "shoes", "color_main": "black",
        "formality": 4, "occasions": ["college", "office"], "is_closed_footwear": True, "rain_friendly": True,
    }).json()
    sandals = client.post("/api/garments", json={
        "name": "Tan Sandals", "category": "sandals", "color_main": "tan",
        "formality": 2, "occasions": ["casual"], "is_closed_footwear": False, "rain_friendly": True,
    }).json()

    # T02 & T07: lock blue kurta with manual rain weather (no GPS!)
    r_locked = client.post("/api/recommendations", json={
        "occasion": "college",
        "weather": "rain",
        "temperature_c": 27,
        "require_closed_footwear": True,
        "locked_garment_ids": [kurta["id"]],
        "weight_preset": "wet_commute",
        "max_results": 3,
    })
    assert r_locked.status_code == 200
    out_locked = r_locked.json()["outfits"]
    assert len(out_locked) == 2
    for o in out_locked:
        ids = {g["id"] for g in o["garments"]}
        assert kurta["id"] in ids
        assert shirt["id"] not in ids
        assert sandals["id"] not in ids

    # Stone straight trousers should outrank navy wide hem in rain
    assert stone["id"] in {g["id"] for g in out_locked[0]["garments"]}
    assert any("spray" in c.lower() or "hem" in c.lower() for c in out_locked[1]["compromises"])

    # T03: mark stone trousers drying -> only navy remains with warning
    client.post(f"/api/garments/{stone['id']}/state", json={"state": "drying", "note": "Monsoon laundry"})
    r_dry = client.post("/api/recommendations", json={
        "occasion": "college", "weather": "rain", "temperature_c": 27,
        "require_closed_footwear": True, "locked_garment_ids": [kurta["id"]],
    })
    out_dry = r_dry.json()["outfits"]
    assert len(out_dry) == 1
    assert navy["id"] in {g["id"] for g in out_dry[0]["garments"]}

    # T04: mark sole closed shoes washing -> NO complete outfit, temporary blocker diagnosed (T16 honesty!)
    client.post(f"/api/garments/{shoes1['id']}/state", json={"state": "washing"})
    r_no_shoe = client.post("/api/recommendations", json={
        "occasion": "college", "weather": "rain", "temperature_c": 27,
        "require_closed_footwear": True, "locked_garment_ids": [kurta["id"]],
    })
    no_shoe_data = r_no_shoe.json()
    assert no_shoe_data["outfits"] == []
    assert no_shoe_data["gap_analysis"]["status"] == "temporary_unavailable"
    assert "closed footwear" in no_shoe_data["gap_analysis"]["missing_roles"]
    assert no_shoe_data["gap_analysis"]["wishlist_suggestions"] == []  # Don't push shopping for laundry!

    # T05: add a second clean closed shoe pair -> valid outfits immediately restored!
    shoes2 = client.post("/api/garments", json={
        "name": "Brown Loafers", "category": "loafers", "color_main": "brown",
        "formality": 4, "occasions": ["college", "office"], "is_closed_footwear": True,
    }).json()
    r_restored = client.post("/api/recommendations", json={
        "occasion": "college", "weather": "rain", "temperature_c": 27,
        "require_closed_footwear": True, "locked_garment_ids": [kurta["id"]],
    })
    assert len(r_restored.json()["outfits"]) == 1
    assert shoes2["id"] in {g["id"] for g in r_restored.json()["outfits"][0]["garments"]}

    # T06: two visually/named identical physical copies stay independent in wash
    copy1 = client.post("/api/garments", json={"name": "Navy Tee", "category": "t_shirt", "color_main": "navy"}).json()
    copy2 = client.post("/api/garments", json={"name": "Navy Tee", "category": "t_shirt", "color_main": "navy"}).json()
    assert copy1["id"] != copy2["id"]
    client.post(f"/api/garments/{copy1['id']}/state", json={"state": "washing"})
    r_list = client.get("/api/garments", params={"state": "ready"}).json()["items"]
    ready_ids = {g["id"] for g in r_list}
    assert copy1["id"] not in ready_ids
    assert copy2["id"] in ready_ids

    # Save outfit, mark worn, check persistence, then undo feedback (T13)
    top_outfit = r_restored.json()["outfits"][0]
    r_save = client.post("/api/outfits", json={
        "title": "Monsoon Presentation Look",
        "template": top_outfit["template"],
        "garment_ids": [g["id"] for g in top_outfit["garments"]],
        "context": r_restored.json()["context"],
        "score_total": top_outfit["score_total"],
        "evidence_coverage": top_outfit["evidence_coverage"],
        "explanation": top_outfit["explanation"],
        "is_favourite": True,
        "status": "worn",
    })
    assert r_save.status_code == 201
    saved_id = r_save.json()["id"]
    assert client.get(f"/api/garments/{kurta['id']}").json()["wear_count"] == 1

    # Profile preference update affects taste
    r_prof = client.put("/api/profile", json={"preferred_colours": ["indigo"], "fit_preferences": ["straight"]})
    assert r_prof.status_code == 200
    assert client.get("/api/profile").json()["preferred_colours"] == ["indigo"]

    # Feedback & undo
    fb = client.post("/api/feedback", json={
        "outfit_id": saved_id, "garment_ids": [kurta["id"]],
        "occasion": "college", "feedback_type": "dislike", "reason": "Test undo",
    }).json()
    assert client.post(f"/api/feedback/{fb['id']}/undo").json()["undone"] is True
    assert all(x["id"] != fb["id"] for x in client.get("/api/feedback").json()["items"])

    # Soft delete tombstone (T15)
    assert client.delete(f"/api/garments/{shirt['id']}").status_code == 200
    assert client.get(f"/api/garments/{shirt['id']}").status_code == 404
    with db_session() as conn:
        row = conn.execute("SELECT active_status FROM garments WHERE id = ?", (shirt["id"],)).fetchone()
        assert row["active_status"] == "deleted"

    # Export JSON manifest works
    r_exp = client.get("/api/export")
    assert r_exp.status_code == 200
    assert r_exp.json()["schema_version"] == "2.0.0"

    # Delete saved outfit
    assert client.delete(f"/api/outfits/{saved_id}").status_code == 200
    assert client.get("/api/outfits").json()["count"] == 0


def test_sample_seed_and_search_filter(client: TestClient):
    r_seed = client.post("/api/seed-sample")
    assert r_seed.status_code == 200
    assert r_seed.json()["created_count"] >= 10
    # Idempotent
    r_seed2 = client.post("/api/seed-sample")
    assert r_seed2.json()["created_count"] == 0

    r_search = client.get("/api/garments", params={"search": "kurta"})
    assert r_search.json()["count"] >= 1
    r_cat = client.get("/api/garments", params={"category": "trousers"})
    assert r_cat.json()["count"] >= 2
