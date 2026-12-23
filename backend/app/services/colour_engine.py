"""Perceptual colour intelligence module (CIELAB, CIELCh, CIEDE2000, approx hue-tone).

Grounded in Wardrove-research/05_COLOUR_SCIENCE_AND_JAPANESE_THEORY.md:
- Converts sRGB -> linear RGB -> CIE XYZ (D65) -> CIELAB -> CIELCh.
- Computes true CIEDE2000 (ΔE00) rather than raw Euclidean RGB similarity.
- Suppresses unstable hue angles below a neutral chroma threshold (C* < 10.0).
- Wraps circular hue differences properly: min(|h1-h2|, 360 - |h1-h2|).
- Provides *approximate* PCCS-inspired tone labels (explicitly NOT official JCRI chip codes).
- Exposes a modular hook (`WADA_PALETTE_PROVIDER`) so calibrated Sanzo Wada collections or
  empirical preference models can be plugged in later without rewriting the ranker.

Limitations:
- Uncalibrated smartphone photos vary with white balance, shadow, and mixed lighting.
- Colour harmony descriptions are geometric/perceptual descriptors, not universal taste laws.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

import numpy as np

NEUTRAL_CHROMA_THRESHOLD = 10.0

# Curated fashion colour reference table (sRGB hex). Includes Indian wardrobe staples.
FASHION_COLOR_HEX: dict[str, str] = {
    "black": "#171719",
    "charcoal": "#3B3E44",
    "dark grey": "#595C61",
    "grey": "#878B91",
    "light grey": "#C2C5CA",
    "silver": "#D0D3D8",
    "white": "#F4F4F2",
    "off white": "#EFECE4",
    "ivory": "#ECE6D3",
    "cream": "#E8DFC5",
    "stone": "#C9C0B0",
    "beige": "#D4C2A6",
    "khaki": "#B6A17E",
    "camel": "#BA8E62",
    "tan": "#B07D52",
    "taupe": "#948477",
    "brown": "#6B4A34",
    "chocolate": "#462E22",
    "navy": "#1E2A44",
    "indigo": "#2A3A68",
    "royal blue": "#294FA3",
    "cobalt": "#2D5FBF",
    "blue": "#3B6EA5",
    "denim blue": "#4A678A",
    "sky blue": "#8EB4D9",
    "powder blue": "#B4CBE0",
    "teal": "#1D6B6D",
    "turquoise": "#2F9BA0",
    "mint": "#9FCBBA",
    "sage": "#8E9E88",
    "olive": "#5D6642",
    "moss": "#4E5D3E",
    "bottle green": "#1D4A38",
    "forest green": "#23462F",
    "emerald": "#1F7A52",
    "green": "#3B7A4B",
    "yellow": "#E0BE42",
    "mustard": "#C6952B",
    "saffron": "#E08B23",
    "gold": "#C59F3E",
    "amber": "#C97D28",
    "orange": "#D46B2E",
    "rust": "#9F4726",
    "terracotta": "#B65B3F",
    "coral": "#D96F5E",
    "peach": "#E5B096",
    "blush": "#E3B8B6",
    "dusty rose": "#B97D82",
    "pink": "#D987A0",
    "magenta": "#B0326D",
    "red": "#B42B2F",
    "crimson": "#92222C",
    "maroon": "#622029",
    "burgundy": "#5A1F31",
    "plum": "#592D4E",
    "lavender": "#AEA1C8",
    "lilac": "#C7B6D9",
    "purple": "#5F3D82",
}


def hex_to_rgb(hex_color: str) -> tuple[int, int, int] | None:
    if not hex_color:
        return None
    cleaned = hex_color.strip().lstrip("#")
    if len(cleaned) == 3:
        cleaned = "".join(ch * 2 for ch in cleaned)
    if len(cleaned) != 6:
        return None
    try:
        return (int(cleaned[0:2], 16), int(cleaned[2:4], 16), int(cleaned[4:6], 16))
    except ValueError:
        return None


def rgb_to_hex(r: int, g: int, b: int) -> str:
    return f"#{max(0, min(255, int(r))):02X}{max(0, min(255, int(g))):02X}{max(0, min(255, int(b))):02X}"


def _srgb_channel_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def rgb_to_lab(r: float, g: float, b: float) -> tuple[float, float, float]:
    """Convert 8-bit sRGB (0..255) to CIELAB (D65 reference white)."""
    rl = _srgb_channel_to_linear(max(0.0, min(255.0, r)) / 255.0)
    gl = _srgb_channel_to_linear(max(0.0, min(255.0, g)) / 255.0)
    bl = _srgb_channel_to_linear(max(0.0, min(255.0, b)) / 255.0)

    # sRGB D65 -> XYZ (scaled 0..100)
    x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) * 100.0
    y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750) * 100.0
    z = (rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041) * 100.0

    # D65 reference white
    xr, yr, zr = x / 95.047, y / 100.000, z / 108.883

    def f(t: float) -> float:
        delta = 6.0 / 29.0
        return t ** (1.0 / 3.0) if t > delta**3 else (t / (3.0 * delta**2) + 4.0 / 29.0)

    fx, fy, fz = f(xr), f(yr), f(zr)
    l_star = 116.0 * fy - 16.0
    a_star = 500.0 * (fx - fy)
    b_star = 200.0 * (fy - fz)
    return (round(l_star, 3), round(a_star, 3), round(b_star, 3))


def rgb_array_to_lab(rgb: np.ndarray) -> np.ndarray:
    """Vectorized sRGB (..., 3) uint8/float -> CIELAB (..., 3) float32."""
    c = np.clip(rgb.astype(np.float32) / 255.0, 0.0, 1.0)
    lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)

    m = np.array(
        [
            [0.4124564, 0.3575761, 0.1804375],
            [0.2126729, 0.7151522, 0.0721750],
            [0.0193339, 0.1191920, 0.9503041],
        ],
        dtype=np.float32,
    )
    xyz = (lin @ m.T) * 100.0
    xyz[..., 0] /= 95.047
    xyz[..., 1] /= 100.000
    xyz[..., 2] /= 108.883

    delta3 = (6.0 / 29.0) ** 3
    coef = 1.0 / (3.0 * (6.0 / 29.0) ** 2)
    f = np.where(xyz > delta3, np.cbrt(np.maximum(xyz, 0.0)), coef * xyz + 4.0 / 29.0)

    l_star = 116.0 * f[..., 1] - 16.0
    a_star = 500.0 * (f[..., 0] - f[..., 1])
    b_star = 200.0 * (f[..., 1] - f[..., 2])
    return np.stack([l_star, a_star, b_star], axis=-1)


def lab_to_lch(l_star: float, a_star: float, b_star: float) -> dict[str, float | None]:
    c_star = math.sqrt(a_star * a_star + b_star * b_star)
    if c_star < NEUTRAL_CHROMA_THRESHOLD:
        return {"L": round(l_star, 2), "C": round(c_star, 2), "h": None}
    h = math.degrees(math.atan2(b_star, a_star)) % 360.0
    return {"L": round(l_star, 2), "C": round(c_star, 2), "h": round(h, 2)}


def hue_distance(h1: float, h2: float) -> float:
    """Circular hue angle difference in [0, 180]."""
    diff = abs((h1 % 360.0) - (h2 % 360.0))
    return min(diff, 360.0 - diff)


def delta_e_2000(
    lab1: tuple[float, float, float],
    lab2: tuple[float, float, float],
    k_l: float = 1.0,
    k_c: float = 1.0,
    k_h: float = 1.0,
) -> float:
    """Standard CIE CIEDE2000 colour difference (ΔE00)."""
    l1, a1, b1 = lab1
    l2, a2, b2 = lab2

    c1 = math.sqrt(a1 * a1 + b1 * b1)
    c2 = math.sqrt(a2 * a2 + b2 * b2)
    c_bar = 0.5 * (c1 + c2)
    c_bar7 = c_bar**7
    g = 0.5 * (1.0 - math.sqrt(c_bar7 / (c_bar7 + 25.0**7)))

    a1p = (1.0 + g) * a1
    a2p = (1.0 + g) * a2
    c1p = math.sqrt(a1p * a1p + b1 * b1)
    c2p = math.sqrt(a2p * a2p + b2 * b2)

    def _hp(ap: float, b: float) -> float:
        if ap == 0.0 and b == 0.0:
            return 0.0
        return math.degrees(math.atan2(b, ap)) % 360.0

    h1p = _hp(a1p, b1)
    h2p = _hp(a2p, b2)

    d_lp = l2 - l1
    d_cp = c2p - c1p

    if c1p * c2p == 0.0:
        d_hp_deg = 0.0
    else:
        dh = h2p - h1p
        if abs(dh) <= 180.0:
            d_hp_deg = dh
        elif dh > 180.0:
            d_hp_deg = dh - 360.0
        else:
            d_hp_deg = dh + 360.0

    d_hp = 2.0 * math.sqrt(c1p * c2p) * math.sin(math.radians(0.5 * d_hp_deg))

    l_bar_p = 0.5 * (l1 + l2)
    c_bar_p = 0.5 * (c1p + c2p)

    if c1p * c2p == 0.0:
        h_bar_p = h1p + h2p
    else:
        if abs(h1p - h2p) <= 180.0:
            h_bar_p = 0.5 * (h1p + h2p)
        elif (h1p + h2p) < 360.0:
            h_bar_p = 0.5 * (h1p + h2p + 360.0)
        else:
            h_bar_p = 0.5 * (h1p + h2p - 360.0)

    t = (
        1.0
        - 0.17 * math.cos(math.radians(h_bar_p - 30.0))
        + 0.24 * math.cos(math.radians(2.0 * h_bar_p))
        + 0.32 * math.cos(math.radians(3.0 * h_bar_p + 6.0))
        - 0.20 * math.cos(math.radians(4.0 * h_bar_p - 63.0))
    )

    d_theta = 30.0 * math.exp(-(((h_bar_p - 275.0) / 25.0) ** 2))
    c_bar_p7 = c_bar_p**7
    r_c = 2.0 * math.sqrt(c_bar_p7 / (c_bar_p7 + 25.0**7))

    lm50_sq = (l_bar_p - 50.0) ** 2
    s_l = 1.0 + (0.015 * lm50_sq) / math.sqrt(20.0 + lm50_sq)
    s_c = 1.0 + 0.045 * c_bar_p
    s_h = 1.0 + 0.015 * c_bar_p * t
    r_t = -math.sin(math.radians(2.0 * d_theta)) * r_c

    term_l = d_lp / (k_l * s_l)
    term_c = d_cp / (k_c * s_c)
    term_h = d_hp / (k_h * s_h)
    val = term_l * term_l + term_c * term_c + term_h * term_h + r_t * term_c * term_h
    return round(math.sqrt(max(0.0, val)), 4)


def _approx_pccs_tone(l_star: float, c_star: float) -> str:
    """Approximate PCCS-inspired tone bucket (NOT an official JCRI chip code)."""
    if c_star < NEUTRAL_CHROMA_THRESHOLD:
        if l_star >= 82:
            return "achromatic light"
        if l_star >= 55:
            return "achromatic mid-light"
        if l_star >= 32:
            return "achromatic mid-dark"
        return "achromatic dark"
    if l_star >= 78:
        return "pale" if c_star < 28 else "light"
    if l_star >= 58:
        if c_star >= 55:
            return "bright"
        if c_star >= 30:
            return "soft"
        return "light greyish"
    if l_star >= 38:
        if c_star >= 60:
            return "vivid"
        if c_star >= 32:
            return "dull"
        return "greyish"
    if c_star >= 45:
        return "deep"
    if c_star >= 22:
        return "dark"
    return "dark greyish"


def _colour_temperature_label(lch: dict[str, float | None]) -> str:
    """Visual colour temperature family (warm / cool / neutral). Never implies fabric warmth!"""
    h = lch.get("h")
    c = lch.get("C") or 0.0
    if h is None or c < NEUTRAL_CHROMA_THRESHOLD:
        return "neutral"
    # Warm in CIELAB h*: ~345..105 deg (reds, oranges, yellows, warm olives)
    if h <= 105.0 or h >= 335.0:
        return "warm"
    if 160.0 <= h <= 300.0:
        return "cool"
    return "balanced"


# Precompute Lab reference dictionary once.
_NAMED_LAB: dict[str, tuple[float, float, float]] = {}
for _name, _hx in FASHION_COLOR_HEX.items():
    _rgb = hex_to_rgb(_hx)
    if _rgb:
        _NAMED_LAB[_name] = rgb_to_lab(*_rgb)


def closest_color_name(lab: tuple[float, float, float]) -> str:
    best_name = "grey"
    best_d = 1e9
    for name, ref_lab in _NAMED_LAB.items():
        d = delta_e_2000(lab, ref_lab)
        if d < best_d:
            best_d = d
            best_name = name
    return best_name


def describe_hex(hex_color: str) -> dict[str, Any] | None:
    rgb = hex_to_rgb(hex_color)
    if not rgb:
        return None
    lab = rgb_to_lab(*rgb)
    lch = lab_to_lch(*lab)
    c_star = float(lch["C"] or 0.0)
    return {
        "hex": rgb_to_hex(*rgb),
        "name": closest_color_name(lab),
        "lab": [round(lab[0], 2), round(lab[1], 2), round(lab[2], 2)],
        "lch": lch,
        "approx_tone": _approx_pccs_tone(lab[0], c_star),
        "temperature": _colour_temperature_label(lch),
        "is_neutral": c_star < NEUTRAL_CHROMA_THRESHOLD,
    }


def resolve_garment_color_hex(color_name: str, color_hex: str = "") -> str:
    """Resolve user-entered color name or hex to a clean hex string."""
    if color_hex and hex_to_rgb(color_hex):
        rgb = hex_to_rgb(color_hex)
        assert rgb is not None
        return rgb_to_hex(*rgb)
    key = (color_name or "").strip().lower().replace("-", " ").replace("_", " ")
    if key in FASHION_COLOR_HEX:
        return FASHION_COLOR_HEX[key]
    for name, hx in FASHION_COLOR_HEX.items():
        if name in key or key in name and len(key) >= 3:
            return hx
    # Fallback common aliases (including Indian naming conventions)
    aliases = {
        "offwhite": "#EFECE4",
        "ecru": "#E6DECA",
        "sand": "#C9B99B",
        "khaki": "#B6A17E",
        "olive green": "#5D6642",
        "dark blue": "#1E2A44",
        "navy blue": "#1E2A44",
        "wine": "#5A1F31",
        "rani pink": "#B0326D",
        "haldi": "#E0BE42",
        "mehndi": "#5D6642",
        "peacock": "#1D6B6D",
        "slate": "#5B6573",
        "grey": "#878B91",
        "gray": "#878B91",
        "dark gray": "#595C61",
        "light gray": "#C2C5CA",
        "camel": "#BA8E62",
        "rust red": "#9F4726",
        "cream white": "#E8DFC5",
        "rose": "#B97D82",
    }
    return aliases.get(key, "")


def extract_dominant_palette(
    rgba: np.ndarray,
    max_colors: int = 4,
    seed: int = 42,
) -> list[dict[str, Any]]:
    """Extract dominant garment colours using CIELAB k-means over reliable foreground pixels.

    Preserves white/ivory garments (does NOT strip bright pixels blindly!) while ignoring
    transparent/border pixels and extreme low-alpha feather halos.
    """
    h, w = rgba.shape[:2]
    # Downsample for speed & memory safety on low-RAM CPU hosts
    step = max(1, int(math.sqrt((h * w) / 16000)))
    sampled = rgba[::step, ::step]

    alpha = sampled[..., 3]
    mask = alpha >= 210
    if int(mask.sum()) < 40:
        mask = alpha >= 100
    if int(mask.sum()) < 10:
        return []

    pixels_rgb = sampled[..., :3][mask].astype(np.float32)
    pixels_lab = rgb_array_to_lab(pixels_rgb)

    n = len(pixels_lab)
    k = min(max_colors, max(1, n // 120))
    if n < 80:
        k = 1

    rng = np.random.default_rng(seed)
    init_idx = rng.choice(n, size=k, replace=False)
    centers = pixels_lab[init_idx].copy()

    labels = np.zeros(n, dtype=np.int32)
    for _ in range(10):
        dists = np.sum((pixels_lab[:, None, :] - centers[None, :, :]) ** 2, axis=2)
        new_labels = np.argmin(dists, axis=1)
        if np.array_equal(new_labels, labels):
            break
        labels = new_labels
        for j in range(k):
            pts = pixels_lab[labels == j]
            if len(pts) > 0:
                centers[j] = pts.mean(axis=0)

    # Merge clusters that are visually almost identical (likely fold shadows, ΔE00 < 9)
    raw_clusters: list[dict[str, Any]] = []
    for j in range(k):
        idx = np.where(labels == j)[0]
        if len(idx) == 0:
            continue
        share = float(len(idx)) / float(n)
        rgb_med = np.median(pixels_rgb[idx], axis=0)
        lab_c = rgb_to_lab(float(rgb_med[0]), float(rgb_med[1]), float(rgb_med[2]))
        raw_clusters.append(
            {
                "rgb": [float(rgb_med[0]), float(rgb_med[1]), float(rgb_med[2])],
                "lab": lab_c,
                "share": share,
            }
        )
    raw_clusters.sort(key=lambda x: x["share"], reverse=True)

    merged: list[dict[str, Any]] = []
    for cl in raw_clusters:
        placed = False
        for existing in merged:
            if delta_e_2000(cl["lab"], existing["lab"]) < 9.0:
                total = existing["share"] + cl["share"]
                existing["rgb"] = [
                    (existing["rgb"][i] * existing["share"] + cl["rgb"][i] * cl["share"]) / total
                    for i in range(3)
                ]
                existing["lab"] = rgb_to_lab(*existing["rgb"])
                existing["share"] = total
                placed = True
                break
        if not placed:
            merged.append(cl)

    merged.sort(key=lambda x: x["share"], reverse=True)
    # Drop tiny noise speckles (<5%) unless it's the only colour
    filtered = [m for m in merged if m["share"] >= 0.05] or merged[:1]
    total_share = sum(m["share"] for m in filtered)

    result: list[dict[str, Any]] = []
    for m in filtered[:max_colors]:
        r, g, b = m["rgb"]
        lab = rgb_to_lab(r, g, b)
        lch = lab_to_lch(*lab)
        c_star = float(lch["C"] or 0.0)
        result.append(
            {
                "hex": rgb_to_hex(round(r), round(g), round(b)),
                "name": closest_color_name(lab),
                "share": round(m["share"] / total_share, 3),
                "lab": [round(lab[0], 2), round(lab[1], 2), round(lab[2], 2)],
                "lch": lch,
                "approx_tone": _approx_pccs_tone(lab[0], c_star),
                "temperature": _colour_temperature_label(lch),
                "is_neutral": c_star < NEUTRAL_CHROMA_THRESHOLD,
            }
        )
    return result


@dataclass
class OutfitColourAnalysis:
    score: float
    reliability: float
    relation: str
    lightness_contrast: float
    tone_harmony: str
    palette_shares: list[dict[str, Any]]
    explanation: str
    limitations: str = (
        "Heuristic CIELAB/CIELCh descriptor (approximate PCCS-inspired tone labels, "
        "not official JCRI chips or calibrated camera measurements)."
    )


def analyze_outfit_palette(
    garments: list[dict[str, Any]],
    vibe: str = "balanced",
) -> OutfitColourAnalysis:
    """Evaluate complete outfit colour distribution using visible weighted area shares.

    Accounts for multi-colour / patterned garments via `color_secondary` and `dominant_palette`,
    and weights garments roughly by visual role area (outer layers partially cover base tops).
    """
    role_area = {
        "one_piece": 0.68,
        "top": 0.42,
        "bottom": 0.36,
        "layer": 0.34,
        "dupatta": 0.16,
        "footwear": 0.09,
        "accessory": 0.05,
    }
    has_closed_layer = any(
        g.get("role") == "layer" and "closed" in (g.get("wear_modes") or [])
        for g in garments
    )

    weighted_swatches: list[dict[str, Any]] = []
    known_count = 0
    for g in garments:
        role = g.get("role", "accessory")
        area = role_area.get(role, 0.10)
        if role == "top" and has_closed_layer:
            area *= 0.45

        hx = g.get("color_main_hex") or resolve_garment_color_hex(g.get("color_main", ""))
        secondary = g.get("color_secondary") or []
        dom = g.get("dominant_palette") or []

        if hx:
            known_count += 1
            info = describe_hex(hx)
            if info:
                main_share = 0.78 if secondary else 1.0
                weighted_swatches.append(
                    {
                        **info,
                        "name": g.get("color_main") or info["name"],
                        "weight": area * main_share,
                        "garment": g.get("name", role),
                    }
                )
            if secondary:
                per_sec = (area * 0.22) / len(secondary)
                for sec_name in secondary:
                    sec_hx = resolve_garment_color_hex(sec_name)
                    sec_info = describe_hex(sec_hx) if sec_hx else None
                    if sec_info:
                        weighted_swatches.append(
                            {
                                **sec_info,
                                "name": sec_name,
                                "weight": per_sec,
                                "garment": g.get("name", role),
                            }
                        )
        elif dom:
            known_count += 1
            for sw in dom[:3]:
                sw_info = describe_hex(sw.get("hex", ""))
                if sw_info:
                    weighted_swatches.append(
                        {
                            **sw_info,
                            "name": sw.get("name") or sw_info["name"],
                            "weight": area * float(sw.get("share", 0.33)),
                            "garment": g.get("name", role),
                        }
                    )

    if not weighted_swatches:
        return OutfitColourAnalysis(
            score=0.5,
            reliability=0.0,
            relation="unknown",
            lightness_contrast=0.0,
            tone_harmony="unknown",
            palette_shares=[],
            explanation="No confirmed or extracted colours available yet; treated neutrally.",
        )

    reliability = round(min(1.0, known_count / max(1, len(garments))), 2)
    total_w = sum(s["weight"] for s in weighted_swatches)

    # Aggregate similar swatches by ΔE00 < 8 while retaining labels
    agg: list[dict[str, Any]] = []
    for s in sorted(weighted_swatches, key=lambda x: x["weight"], reverse=True):
        placed = False
        lab_s = tuple(s["lab"])
        for a in agg:
            if delta_e_2000(lab_s, tuple(a["lab"])) < 8.0:
                a["weight"] += s["weight"]
                if s["garment"] not in a["garments"]:
                    a["garments"].append(s["garment"])
                placed = True
                break
        if not placed:
            agg.append(
                {
                    "name": s["name"],
                    "hex": s["hex"],
                    "lab": s["lab"],
                    "lch": s["lch"],
                    "approx_tone": s["approx_tone"],
                    "temperature": s["temperature"],
                    "is_neutral": s["is_neutral"],
                    "weight": s["weight"],
                    "garments": [s["garment"]],
                }
            )

    agg.sort(key=lambda x: x["weight"], reverse=True)
    shares_out = [
        {
            "name": a["name"],
            "hex": a["hex"],
            "share": round(a["weight"] / total_w, 3),
            "approx_tone": a["approx_tone"],
            "temperature": a["temperature"],
            "is_neutral": a["is_neutral"],
            "garments": a["garments"],
        }
        for a in agg
    ]

    lightness_vals = [float(a["lch"]["L"]) for a in agg]
    lightness_contrast = round(max(lightness_vals) - min(lightness_vals), 1)

    chromatic = [a for a in agg if not a["is_neutral"] and a["lch"].get("h") is not None]
    tones = {a["approx_tone"] for a in chromatic}
    unique_hues: list[float] = []
    for ch in chromatic:
        h = float(ch["lch"]["h"])
        if all(hue_distance(h, u) > 22.0 for u in unique_hues):
            unique_hues.append(h)

    # Shared accent across 2+ garments boosts visual coherence descriptor
    repeated_color = any(len(a["garments"]) >= 2 for a in agg)

    if len(unique_hues) == 0:
        relation = "neutral_monochrome"
        score = 0.86 if lightness_contrast >= 20 else 0.78
        tone_harmony = "achromatic contrast" if lightness_contrast >= 30 else "low-contrast neutral"
        explanation = (
            f"All-neutral palette ({', '.join(a['name'] for a in agg[:3])}) "
            f"with {lightness_contrast:.0f} L* lightness contrast."
        )
    elif len(unique_hues) == 1:
        relation = "monochromatic_or_neutral_anchored"
        has_neutral = any(a["is_neutral"] for a in agg)
        if has_neutral:
            relation = "neutral_anchored"
            score = 0.88 if lightness_contrast >= 18 else 0.80
            explanation = (
                f"Neutral-anchored pairing featuring {chromatic[0]['name']} "
                f"({chromatic[0]['approx_tone']}) against neutrals ({lightness_contrast:.0f} L* contrast)."
            )
        else:
            score = 0.86
            explanation = (
                f"Tonal / monochromatic {chromatic[0]['name']} family "
                f"with {lightness_contrast:.0f} L* lightness separation."
            )
        tone_harmony = "single chromatic focus"
    elif len(unique_hues) == 2:
        dh = hue_distance(unique_hues[0], unique_hues[1])
        same_tone = len(tones) == 1
        if dh <= 50:
            relation = "analogous"
            score = 0.86 if same_tone else 0.82
            explanation = (
                f"Analogous hues separated by ~{dh:.0f}° "
                f"({'matching' if same_tone else 'varied'} approximate tones)."
            )
        elif 145 <= dh <= 180:
            relation = "complementary"
            expressive_bonus = 0.04 if vibe in ("bold", "expressive", "party", "festive") else 0.0
            score = min(0.94, (0.84 if same_tone else 0.78) + expressive_bonus)
            explanation = (
                f"Complementary contrast (~{dh:.0f}° apart) between "
                f"{chromatic[0]['name']} and {chromatic[1]['name']}."
            )
        else:
            relation = "two_hue_contrast"
            score = 0.76 if same_tone else 0.70
            explanation = (
                f"Two-hue pairing (~{dh:.0f}° apart); "
                f"{'unified by similar approximate tone' if same_tone else 'distinct tonal weights'}."
            )
        tone_harmony = "same-tone pairing" if same_tone else "varied tones"
    elif len(unique_hues) == 3:
        ds = sorted(
            [
                hue_distance(unique_hues[0], unique_hues[1]),
                hue_distance(unique_hues[1], unique_hues[2]),
                hue_distance(unique_hues[0], unique_hues[2]),
            ]
        )
        if 95 <= ds[0] <= 145 and 95 <= ds[1] <= 145:
            relation = "triadic"
            score = 0.78 if vibe in ("bold", "expressive", "party", "festive") else 0.70
            explanation = "Triadic three-hue balance (roughly 120° apart on CIELCh hue wheel)."
        elif ds[0] <= 65 and ds[1] >= 120:
            relation = "split_complementary"
            score = 0.80
            explanation = "Split-complementary arrangement (one anchor with two flanking accents)."
        else:
            relation = "multi_hue_accent"
            score = 0.66 if vibe not in ("bold", "expressive") else 0.74
            explanation = "Three distinct chromatic hues; keep one as the smaller accent if seeking quiet balance."
        tone_harmony = "shared tone" if len(tones) <= 2 else "mixed tones"
    else:
        relation = "high_complexity_multi_hue"
        score = 0.56 if vibe not in ("bold", "expressive", "festive") else 0.68
        tone_harmony = "mixed tones"
        explanation = (
            f"{len(unique_hues)} distinct chromatic hues visible — expressive look; "
            "swapping one piece for a neutral can calm it if desired."
        )

    if repeated_color:
        score = min(0.96, score + 0.04)
        explanation += " A shared colour links multiple pieces."

    return OutfitColourAnalysis(
        score=round(score, 3),
        reliability=reliability,
        relation=relation,
        lightness_contrast=lightness_contrast,
        tone_harmony=tone_harmony,
        palette_shares=shares_out,
        explanation=explanation,
    )
