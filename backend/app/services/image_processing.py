"""Non-destructive garment image processing & background removal.

Design choices:
- Strictly validates actual decoded image bytes (never trusts filename extension alone).
- Preserves the uploaded original file untouched in `data/media/originals/`.
- Applies EXIF orientation transpose and strips EXIF/GPS metadata on processed PNG & thumbnail.
- Primary neural cutout: direct `onnxruntime` CPU inference with `u2netp.onnx` (~4.4 MB, Apache 2.0)
  avoiding `rembg`'s silent `bria-rmbg` non-commercial default and heavy numba/skimage bloat.
- Transparent classical fallback: border-sampled CIELAB flood-fill segmentation if ONNX is
  unavailable or the neural mask clearly fails (e.g. near-empty or full-frame mask on white-on-white).
- Never fabricates AI processing: stores the exact `processing_method` and diagnostic note.
"""

from __future__ import annotations

import hashlib
import io
import math
import threading
import uuid
from collections import deque
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter, ImageOps

try:
    import pillow_heif

    pillow_heif.register_heif_opener()
except ImportError:
    pass

from ..config import (
    ALLOWED_EXTENSIONS,
    ALLOWED_FORMATS,
    ENABLE_ONNX_BG,
    MAX_IMAGE_PIXELS,
    MAX_UPLOAD_BYTES,
    MEDIA_DIRS_BY_FOLDER,
    MODEL_PATH,
    ORIGINALS_DIR,
    PROCESSED_DIR,
    THUMBNAILS_DIR,
    ensure_dirs,
)
from .colour_engine import rgb_array_to_lab

Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS

_SESSION_LOCK = threading.Lock()
_ONNX_SESSION = None
_ONNX_ERROR: str | None = None


class InvalidImageError(ValueError):
    """Raised when an uploaded file fails safety or image-decoding checks."""


@dataclass
class ProcessedImageResult:
    original_rel: str
    processed_rel: str
    thumb_rel: str
    sha256: str
    method: str
    status: str
    note: str
    width: int
    height: int
    rgba_for_analysis: np.ndarray


def _get_onnx_session():
    global _ONNX_SESSION, _ONNX_ERROR
    if not ENABLE_ONNX_BG:
        return None, "ONNX background removal disabled by configuration."
    if _ONNX_SESSION is not None:
        return _ONNX_SESSION, None
    if _ONNX_ERROR is not None:
        return None, _ONNX_ERROR
    with _SESSION_LOCK:
        if _ONNX_SESSION is not None:
            return _ONNX_SESSION, None
        if not MODEL_PATH.exists():
            _ONNX_ERROR = f"Model file not found at {MODEL_PATH.name}."
            return None, _ONNX_ERROR
        try:
            import onnxruntime as ort

            opts = ort.SessionOptions()
            opts.intra_op_num_threads = 2
            opts.inter_op_num_threads = 1
            _ONNX_SESSION = ort.InferenceSession(
                str(MODEL_PATH),
                sess_options=opts,
                providers=["CPUExecutionProvider"],
            )
            return _ONNX_SESSION, None
        except Exception as exc:
            _ONNX_ERROR = f"Could not initialize onnxruntime: {exc}"
            return None, _ONNX_ERROR


def validate_and_decode(raw_bytes: bytes, filename: str) -> tuple[Image.Image, str]:
    """Validate upload size, extension, real image decode, and EXIF orientation."""
    if not raw_bytes:
        raise InvalidImageError("Uploaded file is empty.")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise InvalidImageError(
            f"File exceeds maximum size of {MAX_UPLOAD_BYTES // (1024 * 1024)} MB."
        )

    safe_name = Path(filename or "upload.jpg").name
    ext = Path(safe_name).suffix.lower()
    head = raw_bytes[:512].lstrip().lower()
    if ext == ".svg" or b"<svg" in head or (head.startswith(b"<?xml") and b"svg" in head):
        raise InvalidImageError("SVG files are not allowed. Upload a raster image (JPEG, PNG, WebP, GIF, BMP, TIFF, HEIC, HEIF, or AVIF).")
    if ext not in ALLOWED_EXTENSIONS:
        raise InvalidImageError(
            f"Unsupported file extension '{ext or '(none)'}'. Accepted formats: JPEG, PNG, WebP, GIF, BMP, TIFF, HEIC, HEIF, AVIF."
        )

    try:
        img = Image.open(io.BytesIO(raw_bytes))
        img.verify()
        # Reopen after verify() per Pillow requirement
        img = Image.open(io.BytesIO(raw_bytes))
        fmt = (img.format or "").upper()
        if fmt not in ALLOWED_FORMATS:
            raise InvalidImageError(f"Unsupported image format '{fmt}'. Accepted formats: JPEG, PNG, WebP, GIF, BMP, TIFF, HEIC, HEIF, AVIF.")
        # Handle animated GIFs safely by taking the first frame only
        if fmt == "GIF" and getattr(img, "is_animated", False):
            img.seek(0)
        img.load()
    except InvalidImageError:
        raise
    except Image.DecompressionBombError as exc:
        raise InvalidImageError("Image dimensions exceed safe pixel limit.") from exc
    except Exception as exc:
        raise InvalidImageError(f"File is not a valid readable image: {exc}") from exc

    if img.width * img.height > MAX_IMAGE_PIXELS:
        raise InvalidImageError("Image resolution exceeds safe pixel limit.")

    img = ImageOps.exif_transpose(img)
    return img, ext


def _run_u2netp_mask(rgb_image: Image.Image) -> tuple[np.ndarray, str | None]:
    """Run u2netp.onnx on a resized 320x320 RGB image, returning float32 alpha [0, 1] at original size."""
    session, err = _get_onnx_session()
    if session is None:
        return np.array([]), err

    orig_w, orig_h = rgb_image.size
    resized = rgb_image.resize((320, 320), Image.Resampling.BILINEAR)
    arr = np.asarray(resized, dtype=np.float32) / 255.0
    max_val = float(arr.max())
    if max_val > 1e-5:
        arr = arr / max_val
    # ImageNet normalization expected by U-2-Net / u2netp
    mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
    std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
    arr = (arr - mean) / std
    inp = np.transpose(arr, (2, 0, 1))[None, :, :, :].astype(np.float32)

    input_name = session.get_inputs()[0].name
    outputs = session.run(None, {input_name: inp})
    pred = np.squeeze(outputs[0]).astype(np.float32)
    p_min, p_max = float(pred.min()), float(pred.max())
    if p_max - p_min < 1e-5:
        return np.array([]), "Model returned flat mask."
    pred = (pred - p_min) / (p_max - p_min)

    mask_img = Image.fromarray((np.clip(pred, 0.0, 1.0) * 255.0).astype(np.uint8), mode="L")
    mask_img = mask_img.resize((orig_w, orig_h), Image.Resampling.BICUBIC)
    # Soft S-curve sharpening preserves fine edges without harsh aliasing
    mask_arr = np.asarray(mask_img, dtype=np.float32) / 255.0
    mask_arr = np.clip((mask_arr - 0.18) / 0.64, 0.0, 1.0)
    # Smooth step to keep soft natural anti-aliased garment boundaries
    mask_arr = mask_arr * mask_arr * (3.0 - 2.0 * mask_arr)
    return mask_arr, None


def _border_lab_fallback_mask(rgb_image: Image.Image) -> np.ndarray:
    """Classical border-connected CIELAB flood-fill segmentation fallback (zero ML deps).

    Works best on garments shot against a reasonably uniform backdrop (light, dark, or wall).
    Flood-filling from borders protects interior white areas on white/patterned garments!
    """
    orig_w, orig_h = rgb_image.size
    scale = min(1.0, 320.0 / max(orig_w, orig_h))
    sw = max(16, int(round(orig_w * scale)))
    sh = max(16, int(round(orig_h * scale)))
    small = rgb_image.resize((sw, sh), Image.Resampling.BILINEAR)
    arr = np.asarray(small, dtype=np.uint8)
    lab = rgb_array_to_lab(arr)

    band = max(2, min(sw, sh) // 24)
    border_pixels = np.concatenate(
        [
            lab[:band, :, :].reshape(-1, 3),
            lab[-band:, :, :].reshape(-1, 3),
            lab[:, :band, :].reshape(-1, 3),
            lab[:, -band:, :].reshape(-1, 3),
        ],
        axis=0,
    )
    bg_med = np.median(border_pixels, axis=0)
    bg_dists = np.linalg.norm(border_pixels - bg_med, axis=1)
    bg_mad = float(np.median(np.abs(bg_dists - np.median(bg_dists))))
    threshold = max(11.0, min(28.0, float(np.percentile(bg_dists, 82)) + 2.2 * bg_mad + 5.0))

    dist_map = np.linalg.norm(lab - bg_med[None, None, :], axis=2)
    is_bg_candidate = dist_map <= threshold

    # BFS flood-fill starting strictly from image edges
    visited = np.zeros((sh, sw), dtype=bool)
    q: deque[tuple[int, int]] = deque()
    for x in range(sw):
        for y in (0, sh - 1):
            if is_bg_candidate[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))
    for y in range(sh):
        for x in (0, sw - 1):
            if is_bg_candidate[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))

    while q:
        cy, cx = q.popleft()
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            ny, nx = cy + dy, cx + dx
            if 0 <= ny < sh and 0 <= nx < sw and not visited[ny, nx] and is_bg_candidate[ny, nx]:
                visited[ny, nx] = True
                q.append((ny, nx))

    fg = (~visited).astype(np.uint8) * 255
    mask_img = Image.fromarray(fg, mode="L").filter(ImageFilter.GaussianBlur(radius=0.8))
    mask_img = mask_img.resize((orig_w, orig_h), Image.Resampling.BICUBIC)
    return np.asarray(mask_img, dtype=np.float32) / 255.0


def _crop_with_margin(rgba_img: Image.Image, margin_ratio: float = 0.06) -> Image.Image:
    """Conservatively crop transparent edges keeping a margin so collars/sleeves are never clipped."""
    alpha = np.asarray(rgba_img.getchannel("A"), dtype=np.uint8)
    ys, xs = np.where(alpha > 20)
    if len(xs) == 0 or len(ys) == 0:
        return rgba_img
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    box_w, box_h = x1 - x0, y1 - y0
    pad_x = max(8, int(round(box_w * margin_ratio)))
    pad_y = max(8, int(round(box_h * margin_ratio)))
    cx0 = max(0, x0 - pad_x)
    cy0 = max(0, y0 - pad_y)
    cx1 = min(rgba_img.width, x1 + pad_x)
    cy1 = min(rgba_img.height, y1 + pad_y)
    return rgba_img.crop((cx0, cy0, cx1, cy1))


def _make_clean_rgba(
    img: Image.Image,
    prefer_onnx: bool = True,
) -> tuple[Image.Image, str, str, str]:
    """Produce a transparent PNG using u2netp ONNX, border-Lab fallback, or original fallback."""
    # If the upload already carries real transparency, preserve it honestly!
    if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
        rgba_in = img.convert("RGBA")
        alpha_arr = np.asarray(rgba_in.getchannel("A"), dtype=np.uint8)
        transparent_frac = float((alpha_arr < 240).mean())
        if transparent_frac > 0.03:
            cropped = _crop_with_margin(rgba_in)
            return (
                cropped,
                "existing-alpha",
                "processed",
                "Source image already had transparency; preserved existing alpha channel.",
            )

    rgb = img.convert("RGB")
    # Limit working resolution to keep RAM low (~7 GB host) & CPU fast
    max_side = 1280
    if max(rgb.size) > max_side:
        ratio = max_side / max(rgb.size)
        rgb = rgb.resize(
            (max(1, int(round(rgb.width * ratio))), max(1, int(round(rgb.height * ratio)))),
            Image.Resampling.LANCZOS,
        )

    notes: list[str] = []
    if prefer_onnx:
        mask, err = _run_u2netp_mask(rgb)
        if mask.size > 0:
            fg_ratio = float((mask >= 0.5).mean())
            if 0.04 <= fg_ratio <= 0.985:
                alpha_u8 = (np.clip(mask, 0.0, 1.0) * 255.0).astype(np.uint8)
                rgba = rgb.convert("RGBA")
                rgba.putalpha(Image.fromarray(alpha_u8, mode="L"))
                cropped = _crop_with_margin(rgba)
                return (
                    cropped,
                    "u2netp-onnx",
                    "processed",
                    f"Removed background using local u2netp ONNX model (Apache 2.0). Foreground {fg_ratio*100:.0f}%.",
                )
            notes.append(
                f"u2netp mask coverage ({fg_ratio*100:.1f}%) looked unreliable (e.g. white-on-white or busy frame)."
            )
        elif err:
            notes.append(err)

    # Secondary honest fallback: classical border-connected CIELAB flood-fill
    try:
        fb_mask = _border_lab_fallback_mask(rgb)
        fb_ratio = float((fb_mask >= 0.5).mean())
        if 0.04 <= fb_ratio <= 0.96:
            alpha_u8 = (np.clip(fb_mask, 0.0, 1.0) * 255.0).astype(np.uint8)
            rgba = rgb.convert("RGBA")
            rgba.putalpha(Image.fromarray(alpha_u8, mode="L"))
            cropped = _crop_with_margin(rgba)
            reason = " ".join(notes) + " " if notes else ""
            return (
                cropped,
                "border-lab-fallback",
                "processed",
                f"{reason}Used classical CIELAB border-connected cutout (foreground {fb_ratio*100:.0f}%).",
            )
        notes.append(f"Classical fallback mask coverage ({fb_ratio*100:.1f}%) was inconclusive.")
    except Exception as exc:
        notes.append(f"Classical fallback error: {exc}")

    # Last resort: keep full original image cleanly stripped of EXIF
    return (
        rgb.convert("RGBA"),
        "original-fallback",
        "fallback",
        " ".join(notes) + " Preserved original image cleanly; you can retry or edit manually.",
    )


def process_uploaded_garment_image(
    raw_bytes: bytes,
    filename: str,
    prefer_onnx: bool = True,
) -> ProcessedImageResult:
    """Validate, preserve original, remove background, crop conservatively, and create thumbnail."""
    ensure_dirs()
    img, ext = validate_and_decode(raw_bytes, filename)
    digest = hashlib.sha256(raw_bytes).hexdigest()
    uid = uuid.uuid4().hex

    orig_name = f"{uid}{ext}"
    proc_name = f"{uid}.png"
    thumb_name = f"{uid}_thumb.png"

    orig_path = ORIGINALS_DIR / orig_name
    proc_path = PROCESSED_DIR / proc_name
    thumb_path = THUMBNAILS_DIR / thumb_name

    # Save exact original upload untouched (never overwritten by reprocessing)
    orig_path.write_bytes(raw_bytes)

    rgba_out, method, status, note = _make_clean_rgba(img, prefer_onnx=prefer_onnx)
    # Strip ALL EXIF/GPS/XMP metadata by copying raw pixel buffer only
    clean_rgba = Image.frombytes("RGBA", rgba_out.size, rgba_out.tobytes())
    clean_rgba.save(proc_path, format="PNG", optimize=True)

    thumb = clean_rgba.copy()
    thumb.thumbnail((420, 420), Image.Resampling.LANCZOS)
    thumb_name = f"{Path(thumb_name).stem}.webp"
    thumb_path = THUMBNAILS_DIR / thumb_name
    thumb.save(thumb_path, format="WEBP", quality=82, method=4)

    return ProcessedImageResult(
        original_rel=f"originals/{orig_name}",
        processed_rel=f"processed/{proc_name}",
        thumb_rel=f"thumbnails/{thumb_name}",
        sha256=digest,
        method=method,
        status=status,
        note=note,
        width=clean_rgba.width,
        height=clean_rgba.height,
        rgba_for_analysis=np.asarray(clean_rgba, dtype=np.uint8),
    )


def reprocess_existing_original(
    original_rel: str,
    prefer_onnx: bool = True,
) -> tuple[str, str, str, str, str, np.ndarray]:
    """Re-run background removal from a preserved original file without altering it."""
    orig_path = resolve_safe_media_path(original_rel)
    if orig_path is None or not orig_path.exists():
        raise InvalidImageError("Original uploaded image is not available for reprocessing.")
    raw = orig_path.read_bytes()
    img, _ = validate_and_decode(raw, orig_path.name)
    rgba_out, method, status, note = _make_clean_rgba(img, prefer_onnx=prefer_onnx)

    uid = uuid.uuid4().hex
    proc_name = f"{uid}.png"
    thumb_name = f"{uid}_thumb.png"
    proc_path = PROCESSED_DIR / proc_name
    thumb_path = THUMBNAILS_DIR / thumb_name
    rgba_out.save(proc_path, format="PNG", optimize=True)

    thumb = rgba_out.copy()
    thumb.thumbnail((420, 420), Image.Resampling.LANCZOS)
    thumb.save(thumb_path, format="PNG", optimize=True)

    return (
        f"processed/{proc_name}",
        f"thumbnails/{thumb_name}",
        method,
        status,
        note,
        np.asarray(rgba_out, dtype=np.uint8),
    )


def resolve_safe_media_path(rel_path: str | None) -> Path | None:
    """Resolve a stored relative media path strictly inside MEDIA_DIR (prevents path traversal)."""
    if not rel_path:
        return None
    base = (ORIGINALS_DIR.parent).resolve()
    candidate = (base / rel_path).resolve()
    try:
        candidate.relative_to(base)
    except ValueError:
        return None
    return candidate


def media_url(rel_path: str | None) -> str | None:
    if not rel_path:
        return None
    return f"/media/{rel_path}"


def process_attachment_image(raw_bytes: bytes, filename: str, folder: str) -> dict[str, object]:
    """Validate, EXIF-transpose, strip ALL metadata (GPS/EXIF/XMP), and convert to clean WebP.

    Used for wear-diary photos, profile avatars, and stylist chat attachments.
    """
    ensure_dirs()
    target_dir = MEDIA_DIRS_BY_FOLDER.get(folder)
    if target_dir is None or folder not in ("diary", "profile", "chat"):
        raise InvalidImageError(f"Invalid attachment folder '{folder}'.")
    img, _ = validate_and_decode(raw_bytes, filename)
    img = ImageOps.exif_transpose(img).convert("RGB")
    img.thumbnail((1400, 1400), Image.Resampling.LANCZOS)
    # Fresh pixel buffer guarantees ZERO residual EXIF, GPS, or XMP metadata
    clean = Image.frombytes("RGB", img.size, img.tobytes())
    out_name = f"{uuid.uuid4().hex}.webp"
    out_path = target_dir / out_name
    clean.save(out_path, format="WEBP", quality=84, method=4)
    data = out_path.read_bytes()
    return {
        "storage_key": f"{folder}/{out_name}",
        "url": media_url(f"{folder}/{out_name}"),
        "mime_type": "image/webp",
        "byte_size": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
        "width": clean.width,
        "height": clean.height,
    }
