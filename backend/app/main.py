"""FastAPI application entrypoint for Wardrove MVP (local loopback, zero paid APIs)."""

from __future__ import annotations

import json
import logging
import shutil
import sys
import threading
import time
import uuid
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response

from .config import (
    CATEGORY_ROLES,
    CORS_ORIGINS,
    DATA_DIR,
    DB_PATH,
    DEFAULT_WEIGHTS,
    DEMO_AUTOSEED,
    DEMO_SEED_DIR,
    IS_VERCEL,
    MODEL_PATH,
    OCCASION_WEIGHT_PRESETS,
    ensure_dirs,
)
from .database import db_session, init_db, utc_now_iso
from .schemas import (
    EraseExecuteRequest,
    EraseSelection,
    FeedbackCreate,
    GarmentCreate,
    GarmentStateEventCreate,
    GarmentUpdate,
    OutfitContext,
    PlannerEntryUpsert,
    SavedOutfitCreate,
    SavedOutfitUpdate,
    ScoringWeightsIn,
    UserProfileIn,
    WishlistItemCreate,
    WishlistItemUpdate,
)
from .services.auth_service import require_auth
from .services.backup_service import export_wardrobe_manifest, export_wardrobe_zip_bytes
from .services.classifier import estimate_garment_attributes
from .services.colour_engine import FASHION_COLOR_HEX, describe_hex, resolve_garment_color_hex
from .services.erase_service import execute_erase, preview_erase
from .routers_v2 import _register_media_row, router as v2_router
from .services.image_processing import (
    InvalidImageError,
    process_uploaded_garment_image,
    reprocess_existing_original,
    resolve_safe_media_path,
)
from .services.recommendation_engine import generate_recommendations
from .services.wardrobe_service import (
    add_state_event,
    apply_reprocessed_estimation,
    create_garment,
    list_garments,
    serialize_garment,
    soft_delete_garment,
    update_garment,
)
from .seed_data import load_sample_wardrobe


logger = logging.getLogger("wardrove")
if not logger.handlers:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(logging.Formatter("%(message)s"))
    logger.addHandler(handler)
logger.setLevel(logging.INFO)
logger.propagate = False


def _log_event(level: str, event: str, **fields: Any) -> None:
    payload = {
        "ts": utc_now_iso(),
        "level": level,
        "service": "wardrove-api",
        "event": event,
        **fields,
    }
    line = json.dumps(payload, default=str)
    if level == "error":
        logger.error(line)
    elif level == "warning":
        logger.warning(line)
    else:
        logger.info(line)


_SEED_LOCK = threading.Lock()
_SEED_READY = False


def _seed_demo_if_empty() -> None:
    """Populate CC/PD Wikimedia sample catalogue on a fresh ephemeral disk.

    Uses pre-baked `/opt/demo_seed` (Docker/Render) in ~50 ms when present; otherwise
    (Vercel serverless `/tmp`) runs the fast classical CIELAB cutout seed directly from
    `backend/sample_photos/` once per cold start. Never revives items erased inside an
    existing database file.
    """
    global _SEED_READY
    if _SEED_READY and DB_PATH.exists():
        return
    with _SEED_LOCK:
        if _SEED_READY and DB_PATH.exists():
            return
        ensure_dirs()
        if not DEMO_AUTOSEED or DB_PATH.exists():
            init_db()
            _SEED_READY = True
            return
        seed_db = DEMO_SEED_DIR / "wardrobe.db"
        seed_media = DEMO_SEED_DIR / "media"
        if seed_db.is_file():
            shutil.copy2(seed_db, DB_PATH)
            if seed_media.is_dir():
                target_media = DATA_DIR / "media"
                shutil.copytree(seed_media, target_media, dirs_exist_ok=True)
            init_db()
            _SEED_READY = True
            _log_event("info", "demo_seed_restored", source="prebaked", db_path=str(DB_PATH.name))
            return
        try:
            from .seed_demo_bundle import build_bundle

            count = build_bundle(prefer_onnx=MODEL_PATH.exists())
            _SEED_READY = True
            _log_event("info", "demo_seed_built", source="runtime", count=count, onnx=MODEL_PATH.exists())
        except Exception as exc:
            _log_event("error", "demo_seed_failed", error_type=type(exc).__name__, detail=str(exc))
            init_db()
            _SEED_READY = True


@asynccontextmanager
async def lifespan(_: FastAPI):
    ensure_dirs()
    _seed_demo_if_empty()
    init_db()
    _log_event(
        "info",
        "startup",
        runtime="vercel" if IS_VERCEL else "server",
        onnx_model_present=MODEL_PATH.exists(),
        demo_autoseed=DEMO_AUTOSEED,
        cors_origins_count=len(CORS_ORIGINS),
    )
    yield


app = FastAPI(
    title="Wardrove — Personal Wardrobe Intelligence API",
    version="0.1.0",
    lifespan=lifespan,
)


@app.middleware("http")
async def structured_request_logging(request: Request, call_next):
    """Privacy-safe structured JSON request logs for Render/Vercel stdout (no query values or bodies)."""
    request_id = request.headers.get("x-request-id") or uuid.uuid4().hex[:12]
    start = time.perf_counter()
    # Guard against serverless runtimes that skip ASGI lifespan events
    if (not _SEED_READY or not DB_PATH.exists()) and (request.url.path.startswith("/api/") or request.url.path.startswith("/media/")):
        _seed_demo_if_empty()
    try:
        response = await call_next(request)
    except Exception as exc:
        latency_ms = round((time.perf_counter() - start) * 1000, 1)
        _log_event(
            "error",
            "unhandled_exception",
            request_id=request_id,
            method=request.method,
            path=request.url.path,
            latency_ms=latency_ms,
            error_type=type(exc).__name__,
        )
        raise
    latency_ms = round((time.perf_counter() - start) * 1000, 1)
    response.headers["X-Request-ID"] = request_id
    # Skip noisy health-check spam unless failing
    if request.url.path != "/api/health" or response.status_code >= 400:
        level = "error" if response.status_code >= 500 else ("warning" if response.status_code >= 400 else "info")
        _log_event(
            level,
            "http_request",
            request_id=request_id,
            method=request.method,
            path=request.url.path,
            status=response.status_code,
            latency_ms=latency_ms,
        )
    return response

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=["X-Request-ID"],
)

app.include_router(v2_router)


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "version": "0.1.0",
        "runtime": "vercel" if IS_VERCEL else "server",
        "storage_ephemeral": bool(IS_VERCEL or DEMO_AUTOSEED),
        "onnx_model_present": MODEL_PATH.exists(),
        "onnx_model_name": MODEL_PATH.name,
        "demo_autoseed": DEMO_AUTOSEED,
        "categories": sorted(CATEGORY_ROLES.keys()),
    }


@app.get("/api/meta")
def meta() -> dict[str, Any]:
    return {
        "categories": sorted(CATEGORY_ROLES.keys()),
        "category_roles": CATEGORY_ROLES,
        "weight_presets": OCCASION_WEIGHT_PRESETS,
        "default_weights": DEFAULT_WEIGHTS,
        "colour_reference": sorted(FASHION_COLOR_HEX.keys()),
        "colour_hex_map": FASHION_COLOR_HEX,
    }


# ---------------------------------------------------------------------------
# Safe Owner-Checked Media Serving (strictly confined inside data/media/)
# ---------------------------------------------------------------------------
@app.get("/media/{folder}/{filename}")
def serve_media(folder: str, filename: str, request: Request):
    if folder not in ("originals", "processed", "thumbnails", "diary", "profile", "chat"):
        raise HTTPException(status_code=404, detail="Invalid media folder.")
    if ".." in filename or "/" in filename or "\\" in filename:
        raise HTTPException(status_code=400, detail="Invalid filename.")
    storage_key = f"{folder}/{filename}"
    with db_session() as conn:
        sess = require_auth(conn, request)
        asset = conn.execute(
            "SELECT user_id FROM media_assets WHERE storage_key = ? AND user_id = ? LIMIT 1",
            (storage_key, sess["user_id"]),
        ).fetchone()
        if not asset:
            raise HTTPException(status_code=404, detail="Media file not found.")
    path = resolve_safe_media_path(storage_key)
    if path is None or not path.is_file():
        raise HTTPException(status_code=404, detail="Media file not found.")
    return FileResponse(path, headers={"Cache-Control": "private, max-age=3600"})


# ---------------------------------------------------------------------------
# Wardrobe CRUD + Image Upload / Reprocessing + State Events (user-scoped)
# ---------------------------------------------------------------------------
@app.get("/api/garments")
def api_list_garments(
    request: Request,
    search: str = Query(default=""),
    category: str = Query(default=""),
    state: str = Query(default=""),
    color: str = Query(default=""),
    occasion: str = Query(default=""),
    include_archived: bool = Query(default=False),
    target_date: str | None = Query(default=None),
    limit: int | None = Query(default=None, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request)
        all_items = list_garments(
            conn,
            search=search,
            category=category,
            state=state,
            color=color,
            occasion=occasion,
            include_archived=include_archived,
            target_iso=target_date,
            user_id=sess["user_id"],
        )
        total = len(all_items)
        page = all_items[offset : offset + limit] if limit is not None else all_items[offset:]
    return {"count": len(page), "total": total, "items": page}


@app.get("/api/garments/{garment_id}")
def api_get_garment(garment_id: str, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request)
        row = conn.execute(
            "SELECT * FROM garments WHERE id = ? AND user_id = ? AND active_status != 'deleted'",
            (garment_id, sess["user_id"]),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Garment not found.")
        g = serialize_garment(conn, row)
        events = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM garment_state_events WHERE garment_id = ? ORDER BY effective_from DESC, id DESC LIMIT 20",
                (garment_id,),
            ).fetchall()
        ]
        g["state_events"] = events
        outfits_using = [
            dict(r)
            for r in conn.execute(
                """SELECT DISTINCT o.id, o.title, o.status, o.is_favourite, o.worn_at
                   FROM outfit_members om
                   JOIN outfits o ON o.id = om.outfit_id
                   WHERE om.garment_id = ? AND o.user_id = ? AND om.is_missing = 0
                   ORDER BY o.updated_at DESC""",
                (garment_id, sess["user_id"]),
            ).fetchall()
        ]
        for o in outfits_using:
            o["is_favourite"] = bool(o["is_favourite"])
        g["outfits_using"] = outfits_using
    return g


@app.post("/api/garments", status_code=201)
def api_create_garment(payload: GarmentCreate, request: Request) -> dict[str, Any]:
    data = payload.model_dump()
    confirmed = {k for k, v in data.items() if v not in ("", None, [], "unknown")}
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        return create_garment(conn, data, confirmed_fields=confirmed, user_id=sess["user_id"])


@app.post("/api/garments/upload", status_code=201)
async def api_upload_garment(
    request: Request,
    file: UploadFile = File(...),
    name: str = Form(default=""),
    category: str = Form(default=""),
    color_main: str = Form(default=""),
    color_main_hex: str = Form(default=""),
    pattern: str = Form(default=""),
    fit: str = Form(default=""),
    fabric: str = Form(default=""),
    seasons: str = Form(default=""),
    remove_bg: bool = Form(default=True),
    is_sample: bool = Form(default=False),
    formality: int = Form(default=2),
    occasions: str = Form(default=""),
    notes: str = Form(default=""),
) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        uid = sess["user_id"]
    raw = await file.read()
    try:
        proc = process_uploaded_garment_image(
            raw, file.filename or "garment.jpg", prefer_onnx=remove_bg
        )
    except InvalidImageError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    est = estimate_garment_attributes(proc.rgba_for_analysis)
    auto_attrs = est.attributes

    auto_cat = auto_attrs.get("category", ("shirt", 0.2))[0]
    auto_col = auto_attrs.get("color_main", ("", 0.0))[0]
    auto_hex = auto_attrs.get("color_main_hex", ("", 0.0))[0]
    auto_sec = auto_attrs.get("color_secondary", ([], 0.0))[0]
    auto_pat = auto_attrs.get("pattern", ("unknown", 0.15))[0]

    confirmed_fields: set[str] = set()
    chosen_cat = (category or "").strip().lower().replace(" ", "_").replace("-", "_")
    if chosen_cat:
        confirmed_fields.add("category")
    else:
        chosen_cat = auto_cat

    chosen_col = color_main.strip() or auto_col
    chosen_hex = color_main_hex.strip() or (
        resolve_garment_color_hex(chosen_col) if color_main.strip() else auto_hex
    )
    if color_main.strip():
        confirmed_fields.add("color_main")
    if color_main_hex.strip():
        confirmed_fields.add("color_main_hex")

    chosen_pat = pattern.strip().lower() or auto_pat
    if pattern.strip():
        confirmed_fields.add("pattern")

    chosen_fit = fit.strip().lower() or "unknown"
    if fit.strip():
        confirmed_fields.add("fit")

    chosen_fab = fabric.strip()
    if chosen_fab:
        confirmed_fields.add("fabric")

    season_list = [s.strip().lower() for s in seasons.split(",") if s.strip()]
    if season_list:
        confirmed_fields.add("seasons")

    clean_name = name.strip() or (
        f"{chosen_col.title()} {chosen_cat.replace('_', ' ').title()}".strip()
        if chosen_col
        else f"Uploaded {chosen_cat.replace('_', ' ').title()}"
    )
    occ_list = [o.strip().lower() for o in occasions.split(",") if o.strip()]
    if occ_list:
        confirmed_fields.add("occasions")

    data: dict[str, Any] = {
        "name": clean_name[:120],
        "category": chosen_cat,
        "color_main": chosen_col,
        "color_main_hex": chosen_hex,
        "color_secondary": auto_sec,
        "pattern": chosen_pat,
        "fit": chosen_fit,
        "fabric": chosen_fab,
        "seasons": season_list,
        "formality": max(1, min(5, int(formality))),
        "occasions": occ_list,
        "notes": notes.strip(),
        "is_sample": bool(is_sample),
    }

    with db_session() as conn:
        dup = conn.execute(
            "SELECT id, name FROM garments WHERE user_id = ? AND image_sha256 = ? AND active_status = 'active' LIMIT 1",
            (uid, proc.sha256),
        ).fetchone()
        g = create_garment(
            conn,
            data,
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
            confirmed_fields=confirmed_fields,
            user_id=uid,
        )
        for rel, kind in (
            (proc.original_rel, "garment_orig"),
            (proc.processed_rel, "garment_proc"),
            (proc.thumb_rel, "garment_thumb"),
        ):
            if rel:
                _register_media_row(
                    conn,
                    uid,
                    kind,
                    rel,
                    "image/webp" if rel.endswith(".webp") else "image/png" if rel.endswith(".png") else "image/jpeg",
                    0,
                    proc.sha256,
                )
        if dup:
            g["duplicate_warning"] = (
                f"Identical image bytes already exist on '{dup['name']}' (kept separate in case you own two copies)."
            )
    return g


@app.post("/api/garments/{garment_id}/reprocess")
def api_reprocess_garment(
    garment_id: str,
    request: Request,
    prefer_onnx: bool = Query(default=True),
) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        row = conn.execute(
            "SELECT image_original_path FROM garments WHERE id = ? AND user_id = ? AND active_status != 'deleted'",
            (garment_id, sess["user_id"]),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Garment not found.")
        if not row["image_original_path"]:
            raise HTTPException(status_code=400, detail="No original photo saved for this item.")
        try:
            proc_rel, thumb_rel, method, status, note, rgba = reprocess_existing_original(
                row["image_original_path"], prefer_onnx=prefer_onnx
            )
        except InvalidImageError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        est = estimate_garment_attributes(rgba)
        updated = apply_reprocessed_estimation(
            conn,
            garment_id,
            proc_rel,
            thumb_rel,
            method,
            status,
            note,
            est.dominant_palette,
            est.attributes,
            est.model_revision,
        )
        for rel, kind in ((proc_rel, "garment_proc"), (thumb_rel, "garment_thumb")):
            if rel:
                mime = "image/webp" if rel.endswith(".webp") else "image/png"
                _register_media_row(conn, sess["user_id"], kind, rel, mime, 0, "")
        assert updated is not None
        return updated


@app.patch("/api/garments/{garment_id}")
def api_update_garment(garment_id: str, payload: GarmentUpdate, request: Request) -> dict[str, Any]:
    updates = payload.model_dump(exclude_unset=True)
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        updated = update_garment(conn, garment_id, updates, user_id=sess["user_id"])
        if not updated:
            raise HTTPException(status_code=404, detail="Garment not found.")
        return updated


@app.delete("/api/garments/{garment_id}")
def api_delete_garment(garment_id: str, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        result = soft_delete_garment(conn, garment_id, user_id=sess["user_id"])
        if not result:
            raise HTTPException(status_code=404, detail="Garment not found.")
    return result


@app.post("/api/garments/{garment_id}/state", status_code=201)
def api_add_state_event(garment_id: str, payload: GarmentStateEventCreate, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        ev = add_state_event(
            conn,
            garment_id,
            payload.state,
            effective_from=payload.effective_from,
            effective_until=payload.effective_until,
            note=payload.note,
            user_id=sess["user_id"],
        )
        if not ev:
            raise HTTPException(status_code=404, detail="Garment not found.")
        row = conn.execute("SELECT * FROM garments WHERE id = ?", (garment_id,)).fetchone()
        return {"event": ev, "garment": serialize_garment(conn, row)}


# ---------------------------------------------------------------------------
# Optional Personal Profile & Configurable Scoring Weights
# ---------------------------------------------------------------------------
@app.get("/api/profile")
def api_get_profile(request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request)
        r = conn.execute("SELECT * FROM user_profile WHERE user_id = ?", (sess["user_id"],)).fetchone()
        return {
            "display_name": r["display_name"] or "",
            "height_cm": r["height_cm"],
            "optional_measurements": json.loads(r["optional_measurements_json"] or "{}"),
            "fit_preferences": json.loads(r["fit_preferences_json"] or "[]"),
            "preferred_colours": json.loads(r["preferred_colours_json"] or "[]"),
            "disliked_colours": json.loads(r["disliked_colours_json"] or "[]"),
            "preferred_silhouettes": json.loads(r["preferred_silhouettes_json"] or "[]"),
            "preferred_styles": json.loads(r["preferred_styles_json"] or "[]"),
            "preferred_formality": r["preferred_formality"],
            "comfort_requirements": json.loads(r["comfort_requirements_json"] or "[]"),
            "disliked_combinations": json.loads(r["disliked_combinations_json"] or "[]"),
            "lifestyle_notes": r["lifestyle_notes"] or "",
            "theme": r["theme"] if "theme" in r.keys() and r["theme"] else "light",
            "updated_at": r["updated_at"],
        }


@app.put("/api/profile")
def api_update_profile(payload: UserProfileIn, request: Request) -> dict[str, Any]:
    now = utc_now_iso()
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        conn.execute(
            """UPDATE user_profile SET
                display_name = ?,
                height_cm = ?,
                optional_measurements_json = ?,
                fit_preferences_json = ?,
                preferred_colours_json = ?,
                disliked_colours_json = ?,
                preferred_silhouettes_json = ?,
                preferred_styles_json = ?,
                preferred_formality = ?,
                comfort_requirements_json = ?,
                disliked_combinations_json = ?,
                lifestyle_notes = ?,
                theme = ?,
                updated_at = ?
               WHERE user_id = ?""",
            (
                payload.display_name,
                payload.height_cm,
                json.dumps(payload.optional_measurements),
                json.dumps(payload.fit_preferences),
                json.dumps(payload.preferred_colours),
                json.dumps(payload.disliked_colours),
                json.dumps(payload.preferred_silhouettes),
                json.dumps(payload.preferred_styles),
                payload.preferred_formality,
                json.dumps(payload.comfort_requirements),
                json.dumps([c.model_dump() for c in payload.disliked_combinations]),
                payload.lifestyle_notes,
                payload.theme,
                now,
                sess["user_id"],
            ),
        )
    return api_get_profile(request)


@app.get("/api/scoring-config")
def api_get_scoring_config(request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request)
        r = conn.execute("SELECT * FROM scoring_config WHERE user_id = ?", (sess["user_id"],)).fetchone()
        return {
            "weights": json.loads(r["weights_json"]),
            "diversity_lambda": float(r["diversity_lambda"]),
            "updated_at": r["updated_at"],
            "presets": OCCASION_WEIGHT_PRESETS,
        }


@app.put("/api/scoring-config")
def api_update_scoring_config(payload: ScoringWeightsIn, request: Request) -> dict[str, Any]:
    weights = payload.as_dict()
    total = sum(weights.values())
    if total <= 0:
        raise HTTPException(status_code=400, detail="Weights must sum to a positive number.")
    norm = {k: round((v / total) * 100.0, 2) for k, v in weights.items()}
    now = utc_now_iso()
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        conn.execute(
            "UPDATE scoring_config SET weights_json = ?, diversity_lambda = ?, updated_at = ? WHERE user_id = ?",
            (json.dumps(norm), payload.diversity_lambda, now, sess["user_id"]),
        )
    return {"weights": norm, "diversity_lambda": payload.diversity_lambda, "updated_at": now}


@app.post("/api/recommendations")
def api_recommendations(ctx: OutfitContext, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        return generate_recommendations(conn, ctx.model_dump(), user_id=sess["user_id"])


@app.get("/api/colour/inspect")
def api_colour_inspect(color: str = Query(..., min_length=1)) -> dict[str, Any]:
    hx = resolve_garment_color_hex(color, color if color.startswith("#") else "")
    info = describe_hex(hx) if hx else None
    if not info:
        raise HTTPException(status_code=400, detail="Could not resolve colour name or hex.")
    return info


def _serialize_outfit_row(conn, row) -> dict[str, Any]:
    oid = row["id"]
    m_rows = conn.execute(
        """SELECT om.role, om.layer_order, om.wear_mode, om.visibility_fraction,
                  om.is_missing, om.missing_label, om.garment_id AS member_garment_id,
                  g.id AS g_id
           FROM outfit_members om
           LEFT JOIN garments g ON g.id = om.garment_id AND g.active_status != 'deleted'
           WHERE om.outfit_id = ?
           ORDER BY om.layer_order ASC, om.id ASC""",
        (oid,),
    ).fetchall()
    garments = []
    missing_pieces = []
    for mr in m_rows:
        if mr["g_id"] is not None and not mr["is_missing"]:
            g_full = conn.execute("SELECT * FROM garments WHERE id = ?", (mr["g_id"],)).fetchone()
            if g_full:
                g_dict = serialize_garment(conn, g_full)
                g_dict["member_role"] = mr["role"]
                g_dict["wear_mode"] = mr["wear_mode"]
                garments.append(g_dict)
                continue
        missing_pieces.append(
            {
                "role": mr["role"],
                "label": mr["missing_label"] or mr["role"],
            }
        )
    return {
        "id": oid,
        "title": row["title"],
        "description": row["description"] or "",
        "template": row["template"],
        "context": json.loads(row["context_json"] or "{}"),
        "score_total": row["score_total"],
        "evidence_coverage": row["evidence_coverage"],
        "explanation": json.loads(row["explanation_json"] or "{}"),
        "is_saved": bool(row["is_saved"]),
        "is_favourite": bool(row["is_favourite"]),
        "status": row["status"],
        "worn_at": row["worn_at"],
        "garments": garments,
        "missing_pieces": missing_pieces,
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


@app.get("/api/outfits")
def api_list_outfits(
    request: Request,
    favourite_only: bool = Query(default=False),
    status: str = Query(default=""),
) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request)
        clauses = ["user_id = ?"]
        params: list[Any] = [sess["user_id"]]
        if favourite_only:
            clauses.append("is_favourite = 1")
        if status:
            clauses.append("status = ?")
            params.append(status)
        rows = conn.execute(
            f"SELECT * FROM outfits WHERE {' AND '.join(clauses)} ORDER BY updated_at DESC",
            params,
        ).fetchall()
        items = [_serialize_outfit_row(conn, r) for r in rows]
    return {"count": len(items), "items": items}


@app.post("/api/outfits", status_code=201)
def api_save_outfit(payload: SavedOutfitCreate, request: Request) -> dict[str, Any]:
    oid = f"o_{uuid.uuid4().hex[:12]}"
    now = utc_now_iso()
    worn_at = now if payload.status == "worn" else None

    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        uid = sess["user_id"]
        g_rows = {}
        for gid in payload.garment_ids:
            r = conn.execute(
                "SELECT id, role FROM garments WHERE id = ? AND user_id = ? AND active_status != 'deleted'",
                (gid, uid),
            ).fetchone()
            if not r:
                raise HTTPException(status_code=400, detail=f"Garment '{gid}' does not exist.")
            g_rows[gid] = r["role"]

        conn.execute(
            """INSERT INTO outfits (
                id, user_id, title, description, template, context_json, score_total, evidence_coverage,
                explanation_json, is_saved, is_favourite, status, worn_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)""",
            (
                oid,
                uid,
                payload.title.strip(),
                payload.description.strip(),
                payload.template,
                json.dumps(payload.context),
                payload.score_total,
                payload.evidence_coverage,
                json.dumps(payload.explanation),
                1 if payload.is_favourite else 0,
                payload.status,
                worn_at,
                now,
                now,
            ),
        )
        for idx, gid in enumerate(payload.garment_ids):
            conn.execute(
                """INSERT INTO outfit_members
                   (outfit_id, garment_id, role, layer_order, wear_mode, visibility_fraction)
                   VALUES (?, ?, ?, ?, 'standard', 1.0)""",
                (oid, gid, g_rows[gid], idx + 1),
            )
        if payload.status == "worn":
            conn.execute(
                """INSERT INTO outfit_feedback
                   (user_id, outfit_id, garment_ids_json, occasion, feedback_type, reason, context_snapshot_json, is_undone, created_at)
                   VALUES (?, ?, ?, ?, 'worn', 'Logged worn', ?, 0, ?)""",
                (uid, oid, json.dumps(payload.garment_ids), payload.context.get("occasion", ""), json.dumps(payload.context), now),
            )
        saved = conn.execute("SELECT * FROM outfits WHERE id = ?", (oid,)).fetchone()
        return _serialize_outfit_row(conn, saved)


@app.patch("/api/outfits/{outfit_id}")
def api_update_outfit(outfit_id: str, payload: SavedOutfitUpdate, request: Request) -> dict[str, Any]:
    now = utc_now_iso()
    updates = payload.model_dump(exclude_unset=True)
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        row = conn.execute("SELECT * FROM outfits WHERE id = ? AND user_id = ?", (outfit_id, sess["user_id"])).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Saved outfit not found.")
        sets = ["updated_at = ?"]
        params: list[Any] = [now]
        if "title" in updates and updates["title"] is not None:
            sets.append("title = ?")
            params.append(updates["title"].strip())
        if "description" in updates and updates["description"] is not None:
            sets.append("description = ?")
            params.append(updates["description"].strip())
        if "is_favourite" in updates and updates["is_favourite"] is not None:
            sets.append("is_favourite = ?")
            params.append(1 if updates["is_favourite"] else 0)
        if "status" in updates and updates["status"] is not None:
            sets.append("status = ?")
            params.append(updates["status"])
            if updates["status"] == "worn":
                sets.append("worn_at = ?")
                params.append(now)
            elif updates["status"] != "worn" and row["status"] == "worn":
                sets.append("worn_at = NULL")
        params.extend([outfit_id, sess["user_id"]])
        conn.execute(f"UPDATE outfits SET {', '.join(sets)} WHERE id = ? AND user_id = ?", params)
        updated = conn.execute("SELECT * FROM outfits WHERE id = ?", (outfit_id,)).fetchone()
        return _serialize_outfit_row(conn, updated)


@app.delete("/api/outfits/{outfit_id}")
def api_delete_outfit(outfit_id: str, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        cur = conn.execute("DELETE FROM outfits WHERE id = ? AND user_id = ?", (outfit_id, sess["user_id"]))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Saved outfit not found.")
    return {"deleted": True, "id": outfit_id}


@app.post("/api/feedback", status_code=201)
def api_create_feedback(payload: FeedbackCreate, request: Request) -> dict[str, Any]:
    now = utc_now_iso()
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        cur = conn.execute(
            """INSERT INTO outfit_feedback
               (user_id, outfit_id, garment_ids_json, occasion, feedback_type, reason, context_snapshot_json, is_undone, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)""",
            (
                sess["user_id"],
                payload.outfit_id,
                json.dumps(payload.garment_ids),
                payload.occasion,
                payload.feedback_type,
                payload.reason,
                json.dumps(payload.context_snapshot),
                now,
            ),
        )
        row = conn.execute("SELECT * FROM outfit_feedback WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(row)


@app.post("/api/feedback/{feedback_id}/undo")
def api_undo_feedback(feedback_id: int, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        cur = conn.execute(
            "UPDATE outfit_feedback SET is_undone = 1 WHERE id = ? AND user_id = ?",
            (feedback_id, sess["user_id"]),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Feedback record not found.")
    return {"undone": True, "id": feedback_id}


@app.get("/api/feedback")
def api_list_feedback(request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request)
        rows = conn.execute(
            "SELECT * FROM outfit_feedback WHERE user_id = ? AND is_undone = 0 ORDER BY id DESC LIMIT 50",
            (sess["user_id"],),
        ).fetchall()
    return {"items": [dict(r) for r in rows]}


@app.get("/api/wishlist")
def api_list_wishlist(request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request)
        rows = conn.execute("SELECT * FROM wishlist_items WHERE user_id = ? ORDER BY is_acquired ASC, created_at DESC", (sess["user_id"],)).fetchall()
        items = [
            {
                **dict(r),
                "suggested_colours": json.loads(r["suggested_colours_json"] or "[]"),
                "is_acquired": bool(r["is_acquired"]),
            }
            for r in rows
        ]
    return {"items": items}


@app.post("/api/wishlist", status_code=201)
def api_add_wishlist(payload: WishlistItemCreate, request: Request) -> dict[str, Any]:
    wid = f"w_{uuid.uuid4().hex[:10]}"
    now = utc_now_iso()
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        conn.execute(
            """INSERT INTO wishlist_items
               (id, user_id, role_category, description, suggested_colours_json, occasion, reason, priority, is_acquired, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)""",
            (
                wid,
                sess["user_id"],
                payload.role_category,
                payload.description,
                json.dumps(payload.suggested_colours),
                payload.occasion,
                payload.reason,
                payload.priority,
                now,
            ),
        )
        row = conn.execute("SELECT * FROM wishlist_items WHERE id = ?", (wid,)).fetchone()
    return {
        **dict(row),
        "suggested_colours": json.loads(row["suggested_colours_json"] or "[]"),
        "is_acquired": bool(row["is_acquired"]),
    }


@app.patch("/api/wishlist/{item_id}")
def api_update_wishlist(item_id: str, payload: WishlistItemUpdate, request: Request) -> dict[str, Any]:
    updates = payload.model_dump(exclude_unset=True)
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        row = conn.execute("SELECT * FROM wishlist_items WHERE id = ? AND user_id = ?", (item_id, sess["user_id"])).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Wishlist item not found.")
        sets = []
        params: list[Any] = []
        if "is_acquired" in updates and updates["is_acquired"] is not None:
            sets.append("is_acquired = ?")
            params.append(1 if updates["is_acquired"] else 0)
        if "priority" in updates and updates["priority"] is not None:
            sets.append("priority = ?")
            params.append(updates["priority"])
        if "description" in updates and updates["description"] is not None:
            sets.append("description = ?")
            params.append(updates["description"])
        if sets:
            params.extend([item_id, sess["user_id"]])
            conn.execute(f"UPDATE wishlist_items SET {', '.join(sets)} WHERE id = ? AND user_id = ?", params)
        r = conn.execute("SELECT * FROM wishlist_items WHERE id = ?", (item_id,)).fetchone()
    return {
        **dict(r),
        "suggested_colours": json.loads(r["suggested_colours_json"] or "[]"),
        "is_acquired": bool(r["is_acquired"]),
    }


@app.delete("/api/wishlist/{item_id}")
def api_delete_wishlist(item_id: str, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        cur = conn.execute("DELETE FROM wishlist_items WHERE id = ? AND user_id = ?", (item_id, sess["user_id"]))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Wishlist item not found.")
    return {"deleted": True, "id": item_id}


@app.get("/api/planner")
def api_list_planner(
    request: Request,
    start: str = Query(default=""),
    end: str = Query(default=""),
) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request)
        clauses = ["user_id = ?"]
        params: list[Any] = [sess["user_id"]]
        if start:
            clauses.append("plan_date >= ?")
            params.append(start)
        if end:
            clauses.append("plan_date <= ?")
            params.append(end)
        rows = conn.execute(
            f"SELECT * FROM planner_entries WHERE {' AND '.join(clauses)} ORDER BY plan_date ASC",
            params,
        ).fetchall()
        items = []
        for r in rows:
            outfit_obj = None
            if r["outfit_id"]:
                o_row = conn.execute("SELECT * FROM outfits WHERE id = ? AND user_id = ?", (r["outfit_id"], sess["user_id"])).fetchone()
                if o_row:
                    outfit_obj = _serialize_outfit_row(conn, o_row)
            items.append(
                {
                    "plan_date": r["plan_date"],
                    "outfit_id": r["outfit_id"],
                    "note": r["note"] or "",
                    "updated_at": r["updated_at"],
                    "outfit": outfit_obj,
                }
            )
    return {"items": items}


@app.put("/api/planner/{plan_date}")
def api_upsert_planner(plan_date: str, payload: PlannerEntryUpsert, request: Request) -> dict[str, Any]:
    now = utc_now_iso()
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        uid = sess["user_id"]
        if payload.outfit_id:
            ok = conn.execute("SELECT 1 FROM outfits WHERE id = ? AND user_id = ?", (payload.outfit_id, uid)).fetchone()
            if not ok:
                raise HTTPException(status_code=400, detail="Outfit not found.")
        conn.execute(
            """INSERT INTO planner_entries (user_id, plan_date, outfit_id, note, updated_at)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(user_id, plan_date) DO UPDATE SET
                   outfit_id = excluded.outfit_id,
                   note = excluded.note,
                   updated_at = excluded.updated_at""",
            (uid, plan_date, payload.outfit_id, payload.note.strip(), now),
        )
        r = conn.execute("SELECT * FROM planner_entries WHERE user_id = ? AND plan_date = ?", (uid, plan_date)).fetchone()
        outfit_obj = None
        if r["outfit_id"]:
            o_row = conn.execute("SELECT * FROM outfits WHERE id = ? AND user_id = ?", (r["outfit_id"], uid)).fetchone()
            if o_row:
                outfit_obj = _serialize_outfit_row(conn, o_row)
        return {
            "plan_date": r["plan_date"],
            "outfit_id": r["outfit_id"],
            "note": r["note"] or "",
            "updated_at": r["updated_at"],
            "outfit": outfit_obj,
        }


@app.delete("/api/planner/{plan_date}")
def api_delete_planner(plan_date: str, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        cur = conn.execute("DELETE FROM planner_entries WHERE user_id = ? AND plan_date = ?", (sess["user_id"], plan_date))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Planner entry not found.")
    return {"deleted": True, "plan_date": plan_date}


@app.post("/api/seed-sample")
def api_seed_sample(request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        return load_sample_wardrobe(conn, user_id=sess["user_id"])


@app.get("/api/export")
def api_export_backup(request: Request) -> JSONResponse:
    with db_session() as conn:
        sess = require_auth(conn, request)
        manifest = export_wardrobe_manifest(conn, user_id=sess["user_id"])
    return JSONResponse(
        content=manifest,
        headers={"Content-Disposition": 'attachment; filename="wardrove_backup.json"'},
    )


@app.get("/api/export/zip")
def api_export_zip(request: Request) -> Response:
    with db_session() as conn:
        sess = require_auth(conn, request)
        zip_bytes = export_wardrobe_zip_bytes(conn, user_id=sess["user_id"])
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="wardrove_backup.zip"'},
    )


@app.post("/api/erase/preview")
def api_erase_preview(payload: EraseSelection, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        return preview_erase(conn, payload.model_dump(), user_id=sess["user_id"])


@app.post("/api/erase")
def api_erase_execute(payload: EraseExecuteRequest, request: Request) -> dict[str, Any]:
    with db_session() as conn:
        sess = require_auth(conn, request, verify_csrf=True)
        return execute_erase(conn, payload.model_dump(), user_id=sess["user_id"])
