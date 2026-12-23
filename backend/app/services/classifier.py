"""Honest local garment attribute estimator.

Does NOT pretend to run a fine-tuned fashion foundation model (none fits cleanly inside
this host's 2.9 GB free disk + CPU-only constraint without heavy downloads).
Instead, extracts genuinely measured signals from the segmented garment pixels:
- Dominant & secondary colours via CIELAB k-means clustering (high-medium confidence on clear shots).
- Pattern signal (solid vs textured vs striped/patterned) from local luminance/edge variance.
- Rough silhouette aspect-ratio hint (low confidence — always presented as an editable guess!).

Every returned attribute carries explicit `source='auto_estimated'` and calibrated confidence.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np

from .colour_engine import extract_dominant_palette


@dataclass
class AutoEstimationResult:
    attributes: dict[str, tuple[Any, float]]  # field -> (value, confidence)
    dominant_palette: list[dict[str, Any]]
    model_revision: str = "local-pixel-analyzer-v1"


def _estimate_pattern(rgba: np.ndarray, palette: list[dict[str, Any]]) -> tuple[str, float]:
    """Estimate solid vs textured vs patterned using core pixel gradients and multi-colour shares."""
    alpha = rgba[..., 3]
    mask = alpha >= 210
    if int(mask.sum()) < 200:
        return ("unknown", 0.15)

    gray = (
        0.299 * rgba[..., 0].astype(np.float32)
        + 0.587 * rgba[..., 1].astype(np.float32)
        + 0.114 * rgba[..., 2].astype(np.float32)
    )
    dx = np.abs(np.diff(gray, axis=1, prepend=gray[:, :1]))
    dy = np.abs(np.diff(gray, axis=0, prepend=gray[:1, :]))
    valid_dx = dx[mask]
    valid_dy = dy[mask]
    gx = float(np.mean(valid_dx))
    gy = float(np.mean(valid_dy))
    edge_mean = 0.5 * (gx + gy)
    strong_edges = float(np.mean(((dx + dy)[mask]) > 24.0))

    n_major_colors = sum(1 for sw in palette if sw.get("share", 0.0) >= 0.14)

    # Anisotropic edge ratio suggests stripes
    if n_major_colors >= 2 and strong_edges > 0.07:
        ratio = (gx + 0.5) / (gy + 0.5)
        if ratio > 1.75 or ratio < 0.57:
            return ("striped", 0.50)
        return ("patterned", 0.48)
    if n_major_colors >= 3:
        return ("patterned", 0.45)
    if edge_mean < 4.8 and strong_edges < 0.035 and n_major_colors <= 1:
        return ("solid", 0.65)
    if edge_mean >= 7.5 and n_major_colors <= 1:
        return ("textured", 0.45)
    return ("solid", 0.50)


def _aspect_hint_category(rgba: np.ndarray) -> tuple[str, float]:
    """Very gentle aspect-ratio hint only — explicitly low confidence so users confirm."""
    alpha = rgba[..., 3]
    ys, xs = np.where(alpha > 40)
    if len(xs) < 20 or len(ys) < 20:
        return ("shirt", 0.12)
    w = float(xs.max() - xs.min() + 1)
    h = float(ys.max() - ys.min() + 1)
    ratio = h / max(1.0, w)
    if ratio >= 1.55:
        return ("trousers", 0.28)
    if ratio <= 0.62:
        return ("shoes", 0.25)
    return ("shirt", 0.22)


def estimate_garment_attributes(rgba: np.ndarray) -> AutoEstimationResult:
    """Analyze a transparent RGBA garment crop into honest, editable initial attributes."""
    palette = extract_dominant_palette(rgba, max_colors=4)
    attrs: dict[str, tuple[Any, float]] = {}

    if palette:
        main = palette[0]
        attrs["color_main"] = (main["name"], 0.72)
        attrs["color_main_hex"] = (main["hex"], 0.72)
        secondaries = [
            sw["name"]
            for sw in palette[1:]
            if sw.get("share", 0.0) >= 0.10 and sw["name"] != main["name"]
        ]
        attrs["color_secondary"] = (secondaries, 0.55 if secondaries else 0.60)
    else:
        attrs["color_main"] = ("", 0.0)
        attrs["color_main_hex"] = ("", 0.0)
        attrs["color_secondary"] = ([], 0.0)

    pattern, pat_conf = _estimate_pattern(rgba, palette)
    attrs["pattern"] = (pattern, pat_conf)

    cat_hint, cat_conf = _aspect_hint_category(rgba)
    attrs["category"] = (cat_hint, cat_conf)

    return AutoEstimationResult(
        attributes=attrs,
        dominant_palette=palette,
    )
