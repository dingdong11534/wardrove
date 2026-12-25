"""Deterministic, explainable contextual outfit recommendation engine.

Follows Wardrove-research/12_RECOMMENDATION_ENGINE_DESIGN.md:
1. Freeze candidate garments, dated availability states, locks, exclusions, and context.
2. Evaluate hard constraints strictly as pass / fail / unknown (never silently relax!).
3. Build complete candidate outfits from role templates (separates, kurta_set, one_piece, active).
4. Score soft factors with reliability adjustment:
       a_j = 0.5 + q_j * (x_j - 0.5)
       S   = sum_j w_j * a_j      (weights sum to 100, user-configurable)
   Report evidence coverage = sum_j w_j * q_j / 100 separately.
5. Select meaningfully diverse outfits via weighted Jaccard overlap penalty (lambda=5 default).
6. Produce deterministic explanations strictly grounded in scored facts & compromises.
7. When no complete outfit passes (or wardrobe is insufficient), run honest Wardrobe-Gap
   Intelligence distinguishing temporary wash/drying states from genuinely missing roles,
   returning best partial look + nearest alternative + optional wishlist suggestion.

Disclaimer: All scoring weights are transparent, configurable heuristics for personal
decision support — NOT scientifically validated aesthetic laws.
"""

from __future__ import annotations

import itertools
import json
import math
import sqlite3
from datetime import datetime, timezone
from typing import Any

from ..config import DEFAULT_WEIGHTS, OCCASION_WEIGHT_PRESETS
from .colour_engine import analyze_outfit_palette, resolve_garment_color_hex
from .wardrobe_service import list_garments

FACTOR_NAMES = ("occasion", "exposure", "comfort", "composition", "taste", "rotation")

OCCASION_FORMALITY_DEFAULT: dict[str, tuple[int, int]] = {
    # (minimum sensible formality, ideal target formality)
    "gym": (1, 1),
    "everyday": (1, 2),
    "casual": (1, 2),
    "travel": (1, 2),
    "college": (2, 2),
    "date": (2, 3),
    "party": (3, 3),
    "family_event": (3, 3),
    "office": (3, 4),
    "wedding": (3, 4),
    "interview": (4, 5),
}

OCCASION_SYNONYMS: dict[str, set[str]] = {
    "everyday": {"everyday", "casual", "college"},
    "casual": {"casual", "everyday", "travel", "date"},
    "college": {"college", "casual", "everyday", "office"},
    "office": {"office", "interview", "college", "formal"},
    "interview": {"interview", "office", "formal"},
    "date": {"date", "casual", "party", "smart_casual"},
    "party": {"party", "date", "wedding", "festive"},
    "wedding": {"wedding", "festive", "family_event", "party", "formal"},
    "family_event": {"family_event", "festive", "wedding", "casual"},
    "travel": {"travel", "casual", "everyday"},
    "gym": {"gym", "active", "workout", "sports"},
}

WEATHER_RAINY = {"rain", "monsoon", "drizzle", "wet", "storm"}
WEATHER_HOT = {"hot", "humid", "heatwave"}
WEATHER_COLD = {"cold", "chilly", "windy"}

UNAVAILABLE_STATES = {"washing", "drying", "repair", "packed", "lent", "misplaced", "reserved"}

ROLE_DIVERSITY_WEIGHT = {
    "one_piece": 1.0,
    "top": 0.9,
    "bottom": 0.9,
    "layer": 0.45,
    "dupatta": 0.35,
    "footwear": 0.65,
    "accessory": 0.2,
}


def compute_reliability_adjusted_score(
    factors: dict[str, tuple[float, float]],
    weights: dict[str, float],
) -> dict[str, Any]:
    """Pure scoring function matching Astra's `notes/ranking_trace.csv` to exact precision.

    factors: {factor_name: (raw_x in [0,1], reliability_q in [0,1])}
    weights: {factor_name: w_j >= 0} (normalized to sum to 100 if needed)
    """
    w_sum = sum(max(0.0, float(weights.get(k, 0.0))) for k in FACTOR_NAMES)
    if w_sum <= 0:
        norm_w = {k: 100.0 / len(FACTOR_NAMES) for k in FACTOR_NAMES}
    else:
        norm_w = {k: (max(0.0, float(weights.get(k, 0.0))) / w_sum) * 100.0 for k in FACTOR_NAMES}

    total = 0.0
    coverage = 0.0
    breakdown: dict[str, dict[str, float]] = {}

    for k in FACTOR_NAMES:
        raw_x, q = factors.get(k, (0.5, 0.0))
        x = max(0.0, min(1.0, float(raw_x)))
        rel = max(0.0, min(1.0, float(q)))
        w = norm_w[k]
        adjusted = 0.5 + rel * (x - 0.5)
        points = w * adjusted
        total += points
        coverage += w * rel
        breakdown[k] = {
            "weight": round(w, 2),
            "raw": round(x, 3),
            "reliability": round(rel, 3),
            "adjusted": round(adjusted, 3),
            "points": round(points, 3),
        }

    return {
        "total": round(total, 3),
        "evidence_coverage": round(coverage / 100.0, 3),
        "breakdown": breakdown,
    }


def _weighted_jaccard(items_a: dict[str, dict[str, Any]], items_b: dict[str, dict[str, Any]], locked: set[str]) -> float:
    """Weighted Jaccard overlap over *unlocked* physical garment IDs."""
    w_a = {g["id"]: ROLE_DIVERSITY_WEIGHT.get(g["role"], 0.3) for g in items_a.values() if g["id"] not in locked}
    w_b = {g["id"]: ROLE_DIVERSITY_WEIGHT.get(g["role"], 0.3) for g in items_b.values() if g["id"] not in locked}
    all_ids = set(w_a) | set(w_b)
    if not all_ids:
        return 1.0 if {g["id"] for g in items_a.values()} == {g["id"] for g in items_b.values()} else 0.0
    inter = sum(min(w_a.get(i, 0.0), w_b.get(i, 0.0)) for i in all_ids)
    union = sum(max(w_a.get(i, 0.0), w_b.get(i, 0.0)) for i in all_ids)
    return inter / union if union > 0 else 0.0


def _days_since(iso_str: str | None) -> float | None:
    if not iso_str:
        return None
    s = iso_str.strip()
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(s)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        delta = datetime.now(timezone.utc) - dt
        return max(0.0, delta.total_seconds() / 86400.0)
    except ValueError:
        return None


def _load_profile_and_weights(
    conn: sqlite3.Connection,
    preset: str,
    user_id: str | None = None,
) -> tuple[dict[str, Any], dict[str, float], float]:
    if user_id:
        prow = conn.execute("SELECT * FROM user_profile WHERE user_id = ?", (user_id,)).fetchone()
    else:
        prow = conn.execute("SELECT * FROM user_profile LIMIT 1").fetchone()
    profile: dict[str, Any] = {
        "fit_preferences": json.loads(prow["fit_preferences_json"] or "[]") if prow else [],
        "preferred_colours": [c.lower() for c in json.loads(prow["preferred_colours_json"] or "[]")] if prow else [],
        "disliked_colours": [c.lower() for c in json.loads(prow["disliked_colours_json"] or "[]")] if prow else [],
        "preferred_silhouettes": [s.lower() for s in json.loads(prow["preferred_silhouettes_json"] or "[]")] if prow else [],
        "preferred_styles": [s.lower() for s in json.loads(prow["preferred_styles_json"] or "[]")] if prow else [],
        "preferred_formality": prow["preferred_formality"] if prow else None,
        "comfort_requirements": [c.lower() for c in json.loads(prow["comfort_requirements_json"] or "[]")] if prow else [],
        "disliked_combinations": json.loads(prow["disliked_combinations_json"] or "[]") if prow else [],
    }

    if user_id:
        crow = conn.execute("SELECT * FROM scoring_config WHERE user_id = ?", (user_id,)).fetchone()
    else:
        crow = conn.execute("SELECT * FROM scoring_config LIMIT 1").fetchone()
    if crow:
        saved_weights = json.loads(crow["weights_json"])
        lam = float(crow["diversity_lambda"])
    else:
        saved_weights = dict(DEFAULT_WEIGHTS)
        lam = 5.0

    if preset in OCCASION_WEIGHT_PRESETS:
        return profile, dict(OCCASION_WEIGHT_PRESETS[preset]), lam
    return profile, saved_weights, lam


def _load_feedback_priors(
    conn: sqlite3.Connection,
    occasion: str,
    user_id: str | None = None,
) -> tuple[dict[str, tuple[int, int]], dict[str, int]]:
    """Aggregate non-undone explicit feedback into per-garment (likes, dislikes) and warm/cold alerts."""
    if user_id:
        rows = conn.execute(
            """SELECT garment_ids_json, occasion, feedback_type
               FROM outfit_feedback
               WHERE user_id = ? AND is_undone = 0 AND feedback_type IN ('like', 'dislike', 'worn', 'too_warm', 'too_cold', 'uncomfortable')""",
            (user_id,),
        ).fetchall()
    else:
        rows = conn.execute(
            """SELECT garment_ids_json, occasion, feedback_type
               FROM outfit_feedback
               WHERE is_undone = 0 AND feedback_type IN ('like', 'dislike', 'worn', 'too_warm', 'too_cold', 'uncomfortable')"""
        ).fetchall()
    garment_ld: dict[str, list[int]] = {}
    thermal_flags: dict[str, int] = {}
    occ_l = occasion.lower()
    for r in rows:
        same_occ = (not r["occasion"]) or (r["occasion"].lower() == occ_l)
        gids = json.loads(r["garment_ids_json"] or "[]")
        ftype = r["feedback_type"]
        for gid in gids:
            ld = garment_ld.setdefault(gid, [0, 0])
            if ftype in ("like", "worn"):
                ld[0] += 1 if same_occ else 0
            elif ftype == "dislike" and same_occ:
                ld[1] += 1
            elif ftype == "uncomfortable":
                ld[1] += 1
            elif ftype == "too_warm":
                thermal_flags[gid] = thermal_flags.get(gid, 0) + 1
            elif ftype == "too_cold":
                thermal_flags[gid] = thermal_flags.get(gid, 0) - 1
    return {k: (v[0], v[1]) for k, v in garment_ld.items()}, thermal_flags


def _matches_disliked_token(g: dict[str, Any], token: str) -> bool:
    t = token.strip().lower()
    if not t:
        return False
    return (
        t == g["id"].lower()
        or t in g["name"].lower()
        or t == g["category"].lower()
        or t == (g["color_main"] or "").lower()
    )


def _check_hard_constraints(
    items: list[dict[str, Any]],
    ctx: dict[str, Any],
    profile: dict[str, Any],
    locked_set: set[str],
    excluded_set: set[str],
) -> tuple[bool, list[dict[str, str]], list[str]]:
    """Return (passed_all, checks_list, fail_reasons)."""
    checks: list[dict[str, str]] = []
    fails: list[str] = []

    present_ids = {g["id"] for g in items}
    # 1. Locked garments must all appear
    missing_locks = locked_set - present_ids
    if missing_locks:
        fails.append(f"Missing locked item(s): {', '.join(sorted(missing_locks))}.")
        checks.append({"name": "Locked items", "status": "fail", "detail": "One or more locked garments excluded."})
    elif locked_set:
        checks.append({"name": "Locked items", "status": "pass", "detail": f"Kept all {len(locked_set)} locked piece(s)."})

    # 2. Exclusions
    hit_excl = excluded_set & present_ids
    if hit_excl:
        fails.append("Contains explicitly excluded item.")
        checks.append({"name": "Exclusions", "status": "fail", "detail": "Matched excluded garment."})

    # 3. Availability (laundry/drying/repair/packed/lent)
    unavail = [g for g in items if g["current_state"] in UNAVAILABLE_STATES]
    if unavail:
        desc = ", ".join(f"{g['name']} ({g['current_state']})" for g in unavail)
        fails.append(f"Unavailable garment(s): {desc}.")
        checks.append({"name": "Availability", "status": "fail", "detail": desc})
    else:
        checks.append({"name": "Availability", "status": "pass", "detail": "All garments are clean and ready."})

    # 4. Closed footwear requirement (explicit checkbox or interview default)
    occ = ctx.get("occasion", "casual").lower()
    req_closed = bool(ctx.get("require_closed_footwear", False))
    fw_items = [g for g in items if g["role"] == "footwear"]
    if req_closed:
        if not fw_items:
            fails.append("Closed footwear is required, and no footwear is present.")
            checks.append({"name": "Footwear rule", "status": "fail", "detail": "Missing required closed footwear."})
        elif any(g.get("is_closed_footwear") is False for g in fw_items):
            fails.append(f"Closed footwear required, but '{fw_items[0]['name']}' is open footwear.")
            checks.append({"name": "Footwear rule", "status": "fail", "detail": "Open footwear violates requirement."})
        elif any(g.get("is_closed_footwear") is None for g in fw_items):
            checks.append({"name": "Footwear rule", "status": "unknown", "detail": f"Confirm whether '{fw_items[0]['name']}' is closed footwear."})
        else:
            checks.append({"name": "Footwear rule", "status": "pass", "detail": f"Closed footwear satisfied by {fw_items[0]['name']}."})
    elif fw_items:
        checks.append({"name": "Footwear rule", "status": "pass", "detail": f"Footwear assigned: {fw_items[0]['name']}."})

    # 5. Formality floor (strict mode)
    min_f, _ = OCCASION_FORMALITY_DEFAULT.get(occ, (1, 2))
    target_f = ctx.get("formality_target")
    if target_f is not None and ctx.get("strict_formality", True):
        floor_f = max(1, int(target_f) - 1)
    else:
        floor_f = min_f if ctx.get("strict_formality", True) else 1

    if occ == "gym":
        non_gym = [g for g in items if int(g.get("formality") or 2) > 3]
        if non_gym:
            fails.append(f"Too formal for gym: {non_gym[0]['name']} (formality {non_gym[0]['formality']}/5).")
            checks.append({"name": "Dress code", "status": "fail", "detail": "Item exceeds gym formality."})
        else:
            checks.append({"name": "Dress code", "status": "pass", "detail": "Matches active/gym dress expectations."})
    else:
        # Check non-accessory main garments against formality floor
        core = [g for g in items if g["role"] in ("top", "bottom", "one_piece", "footwear")]
        too_casual = [g for g in core if int(g.get("formality") or 2) < floor_f]
        if too_casual and floor_f >= 3:
            names = ", ".join(f"{g['name']} ({g['formality']}/5)" for g in too_casual)
            fails.append(f"Below formality floor ({floor_f}/5) for {occ}: {names}.")
            checks.append({"name": "Dress code", "status": "fail", "detail": f"Below {floor_f}/5: {names}."})
        else:
            checks.append({"name": "Dress code", "status": "pass", "detail": f"Meets {occ.replace('_', ' ')} dress-code floor ({floor_f}/5)."})

    # 6. Explicit user disliked pair combinations
    for combo in profile.get("disliked_combinations") or []:
        tok_a = combo.get("a", "")
        tok_b = combo.get("b", "")
        hit_a = any(_matches_disliked_token(g, tok_a) for g in items)
        hit_b = any(_matches_disliked_token(g, tok_b) for g in items)
        if hit_a and hit_b:
            reason = combo.get("reason") or f"User rule excludes pairing '{tok_a}' with '{tok_b}'."
            fails.append(reason)
            checks.append({"name": "Personal ban", "status": "fail", "detail": reason})

    return (len(fails) == 0, checks, fails)


def _score_occasion(items: list[dict[str, Any]], ctx: dict[str, Any]) -> tuple[float, float, str]:
    occ = ctx.get("occasion", "casual").lower()
    accepted = OCCASION_SYNONYMS.get(occ, {occ})
    _, ideal_f = OCCASION_FORMALITY_DEFAULT.get(occ, (1, 2))
    target_f = int(ctx.get("formality_target") or ideal_f)

    core = [g for g in items if g["role"] in ("top", "bottom", "one_piece", "footwear", "layer")]
    if not core:
        return (0.5, 0.0, "No core items to evaluate for occasion.")

    occ_hits = 0.0
    occ_known = 0
    form_diffs: list[float] = []
    for g in core:
        g_occs = {o.lower() for o in (g.get("occasions") or [])}
        if g_occs:
            occ_known += 1
            if occ in g_occs:
                occ_hits += 1.0
            elif g_occs & accepted:
                occ_hits += 0.72
            else:
                occ_hits += 0.30
        form_diffs.append(abs(int(g.get("formality") or 2) - target_f))

    avg_form_score = max(0.2, 1.0 - (sum(form_diffs) / len(form_diffs)) * 0.25)
    if occ_known > 0:
        occ_ratio = occ_hits / occ_known
        raw = 0.60 * occ_ratio + 0.40 * avg_form_score
        rel = min(1.0, 0.55 + 0.45 * (occ_known / len(core)))
    else:
        raw = avg_form_score
        rel = 0.60

    note = f"Aligns with {occ.replace('_', ' ')} (target formality {target_f}/5)."
    if occ_known == 0:
        note += " Tag occasion suitability on items to sharpen this signal."
    return (round(raw, 3), round(rel, 3), note)


def _score_exposure(
    items: list[dict[str, Any]],
    ctx: dict[str, Any],
    thermal_flags: dict[str, int],
) -> tuple[float, float, str, list[str]]:
    weather = ctx.get("weather", "clear").lower()
    season = ctx.get("season", "all_season").lower()
    temp = float(ctx.get("temperature_c", 26.0))
    indoor_ac = bool(ctx.get("indoor_ac", False))
    is_rainy = weather in WEATHER_RAINY
    is_hot = temp >= 30.0 or weather in WEATHER_HOT
    is_cold = temp <= 17.0 or weather in WEATHER_COLD

    scores: list[float] = []
    known = 0
    compromises: list[str] = []
    reasons: list[str] = []

    has_layer = any(g["role"] == "layer" for g in items)
    if indoor_ac and (is_hot or temp >= 22.0):
        if has_layer:
            scores.append(0.95)
            known += 1
            reasons.append("Includes removable layer for indoor AC transition.")
        else:
            scores.append(0.62)
            known += 1
            compromises.append("No removable layer for the air-conditioned room.")

    for g in items:
        item_scores: list[float] = []
        tmin = g.get("temp_min_c")
        tmax = g.get("temp_max_c")
        if tmin is not None or tmax is not None:
            known += 1
            lo = -20.0 if tmin is None else float(tmin)
            hi = 55.0 if tmax is None else float(tmax)
            if lo <= temp <= hi:
                item_scores.append(0.95)
            else:
                dist = min(abs(temp - lo), abs(temp - hi))
                item_scores.append(max(0.15, 0.90 - dist * 0.08))
                if temp > hi:
                    compromises.append(f"{g['name']} may feel warm at {temp:.0f}°C.")
                else:
                    compromises.append(f"{g['name']} may feel light for {temp:.0f}°C.")

        seasons = {s.lower() for s in (g.get("seasons") or [])}
        if season != "all_season" and seasons:
            known += 1
            if season in seasons or "all_season" in seasons:
                item_scores.append(0.92)
            else:
                item_scores.append(0.42)
                compromises.append(f"{g['name']} is tagged for {', '.join(seasons)}, not {season}.")

        if is_rainy:
            hem = (g.get("hem_clearance") or "unknown").lower()
            rf = g.get("rain_friendly")
            if g["role"] in ("bottom", "one_piece"):
                if rf is True or hem in ("high", "ankle_clear", "clear", "cropped"):
                    known += 1
                    item_scores.append(0.95)
                    reasons.append(f"{g['name']} handles wet commutes well.")
                elif rf is False or hem in ("low", "wide_drag", "floor"):
                    known += 1
                    item_scores.append(0.32)
                    compromises.append(f"Wet-weather warning: {g['name']} hem may catch spray/puddles.")
            elif g["role"] == "footwear":
                if rf is True:
                    known += 1
                    item_scores.append(0.92)
                elif rf is False:
                    known += 1
                    item_scores.append(0.35)
                    compromises.append(f"{g['name']} may not handle puddles well.")

        # Apply fabric heuristic only when explicit temps absent
        fab = (g.get("fabric") or "").lower()
        if fab:
            if is_hot and any(w in fab for w in ("wool", "fleece", "velvet", "heavy", "leather")):
                known += 1
                item_scores.append(0.25)
                compromises.append(f"{g['name']} ({fab}) tends to trap heat.")
            elif is_hot and any(w in fab for w in ("linen", "cotton", "khadi", "mul", "rayon", "viscose")):
                known += 1
                item_scores.append(0.90)
            elif is_cold and any(w in fab for w in ("wool", "fleece", "knit", "cashmere", "denim", "corduroy")):
                known += 1
                item_scores.append(0.92)

        # Prior thermal feedback
        tf = thermal_flags.get(g["id"], 0)
        if tf > 0 and is_hot:
            known += 1
            item_scores.append(0.30)
            compromises.append(f"You previously marked {g['name']} too warm.")
        elif tf < 0 and is_cold:
            known += 1
            item_scores.append(0.30)
            compromises.append(f"You previously marked {g['name']} too cold.")

        if item_scores:
            scores.append(sum(item_scores) / len(item_scores))

    if not scores:
        return (0.55, 0.25, f"Limited weather metadata for {temp:.0f}°C / {weather}.", compromises)

    raw = sum(scores) / len(scores)
    rel = min(1.0, 0.45 + 0.55 * min(1.0, known / max(2, len(items))))
    if not reasons:
        reasons.append(f"Evaluated for {temp:.0f}°C, {weather.replace('_', ' ')} ({season.replace('_', ' ')}).")
    return (round(raw, 3), round(rel, 3), " ".join(reasons), compromises)


def _score_comfort(
    items: list[dict[str, Any]],
    ctx: dict[str, Any],
    profile: dict[str, Any],
) -> tuple[float, float, str, list[str]]:
    comfort_prio = ctx.get("comfort_priority", "normal").lower()
    activity = ctx.get("activity", "moderate").lower()
    fit_prefs = {f.lower() for f in (profile.get("fit_preferences") or [])}
    reqs = set(profile.get("comfort_requirements") or [])

    scores: list[float] = []
    known = 0
    compromises: list[str] = []

    for g in items:
        fit = (g.get("fit") or "unknown").lower()
        if fit != "unknown":
            known += 1
            if fit_prefs and fit in fit_prefs:
                scores.append(0.95)
            elif comfort_prio in ("high", "relaxed") and fit in ("relaxed", "loose", "regular", "oversized"):
                scores.append(0.92)
            elif comfort_prio in ("high", "relaxed") and fit in ("skinny", "tight", "slim"):
                scores.append(0.45)
                compromises.append(f"{g['name']} ({fit} fit) may feel less relaxed for high-comfort days.")
            else:
                scores.append(0.75)

        if "breathable" in reqs or "natural_fabrics" in reqs:
            fab = (g.get("fabric") or "").lower()
            if fab:
                known += 1
                if any(w in fab for w in ("cotton", "linen", "khadi", "silk", "modal", "bamboo")):
                    scores.append(0.95)
                elif any(w in fab for w in ("polyester", "acrylic", "nylon", "pvc")):
                    scores.append(0.40)
                    compromises.append(f"{g['name']} ({fab}) conflicts with your breathable-fabric preference.")

        if activity in ("walking", "commute", "travel", "active") and g["role"] == "footwear":
            known += 1
            if g["category"] in ("heels",):
                scores.append(0.32)
                compromises.append(f"{g['name']} may be tiring for {activity}.")
            else:
                scores.append(0.88)

    if not scores:
        return (0.70, 0.35, "Fit and comfort notes are sparse; treated moderately.", compromises)

    raw = sum(scores) / len(scores)
    rel = min(1.0, 0.45 + 0.55 * min(1.0, known / max(1, len(items))))
    note = "Comfort and movement look practical for this activity."
    if compromises:
        note = "Some fit/comfort trade-offs noted below."
    return (round(raw, 3), round(rel, 3), note, compromises)


def _score_composition(items: list[dict[str, Any]], ctx: dict[str, Any]) -> tuple[float, float, dict[str, Any], str]:
    vibe = ctx.get("vibe", "balanced").lower()
    colour_res = analyze_outfit_palette(items, vibe=vibe)

    # Silhouette / proportion descriptor (no body-shape coercion!)
    tops = [g for g in items if g["role"] == "top"]
    bots = [g for g in items if g["role"] == "bottom"]
    sil_score, sil_rel, sil_note = 0.72, 0.30, "Proportion metadata incomplete."
    if tops and bots:
        tf = (tops[0].get("fit") or "unknown").lower()
        bf = (bots[0].get("fit") or "unknown").lower()
        if tf != "unknown" and bf != "unknown":
            sil_rel = 0.85
            if (tf in ("relaxed", "oversized", "loose", "boxy") and bf in ("straight", "tapered", "slim", "regular")) or (
                tf in ("fitted", "slim", "regular") and bf in ("wide", "relaxed", "flared", "straight")
            ):
                sil_score = 0.90
                sil_note = f"Balanced volume pairing ({tf} top with {bf} bottom)."
            elif tf in ("regular", "straight") and bf in ("regular", "straight"):
                sil_score = 0.84
                sil_note = f"Clean straight line ({tf} top with {bf} bottom)."
            elif tf in ("oversized", "loose") and bf in ("wide", "oversized", "loose"):
                sil_score = 0.78 if vibe in ("relaxed", "expressive", "bold") else 0.70
                sil_note = f"Intentional full-over-full silhouette ({tf} / {bf})."
            else:
                sil_score = 0.78
                sil_note = f"Close silhouette ({tf} / {bf})."

    # Pattern competition (not a hard two-print ban — respects expressive vibe!)
    visible_patterns = [
        (g.get("pattern") or "unknown").lower()
        for g in items
        if g["role"] in ("top", "bottom", "one_piece", "layer", "dupatta")
    ]
    non_solid = [p for p in visible_patterns if p not in ("solid", "textured", "unknown", "")]
    pat_rel = 0.80 if all(p != "unknown" for p in visible_patterns) else 0.45
    if len(non_solid) == 0:
        pat_score, pat_note = 0.84, "Calm solid/textured surfaces."
    elif len(non_solid) == 1:
        pat_score, pat_note = 0.90, f"Single focal pattern ({non_solid[0]}) anchored by solids."
    else:
        if vibe in ("bold", "expressive", "party", "festive"):
            pat_score, pat_note = 0.76, f"Expressive pattern mix ({', '.join(non_solid)})."
        else:
            pat_score, pat_note = 0.56, f"Multiple patterns ({', '.join(non_solid)}) may compete visually."

    # Texture variety descriptor
    textures = {t.lower() for t in (g.get("texture") or "" for g in items) if t}
    tex_rel = 0.75 if len(textures) >= 2 else (0.45 if len(textures) == 1 else 0.15)
    tex_score = 0.88 if len(textures) >= 2 else (0.76 if len(textures) == 1 else 0.55)
    tex_note = f"Textures: {', '.join(sorted(textures))}." if textures else "Texture metadata sparse."

    # Weighted blend of visible composition subfactors
    raw = 0.42 * colour_res.score + 0.24 * sil_score + 0.20 * pat_score + 0.14 * tex_score
    rel = 0.42 * colour_res.reliability + 0.24 * sil_rel + 0.20 * pat_rel + 0.14 * tex_rel

    comp_detail = {
        "colour": {
            "score": colour_res.score,
            "relation": colour_res.relation,
            "lightness_contrast": colour_res.lightness_contrast,
            "tone_harmony": colour_res.tone_harmony,
            "palette_shares": colour_res.palette_shares,
            "explanation": colour_res.explanation,
            "limitations": colour_res.limitations,
        },
        "silhouette_note": sil_note,
        "pattern_note": pat_note,
        "texture_note": tex_note,
    }
    summary = f"{colour_res.explanation} {sil_note}"
    return (round(raw, 3), round(min(1.0, rel), 3), comp_detail, summary)


def _score_taste(
    items: list[dict[str, Any]],
    ctx: dict[str, Any],
    profile: dict[str, Any],
    feedback_ld: dict[str, tuple[int, int]],
) -> tuple[float, float, str]:
    pref_cols = set(profile.get("preferred_colours") or [])
    dis_cols = set(profile.get("disliked_colours") or [])
    pref_styles = set(profile.get("preferred_styles") or [])
    req_style = (ctx.get("preferred_style") or "").strip().lower()
    if req_style:
        pref_styles.add(req_style)
    pref_sils = set(profile.get("preferred_silhouettes") or [])

    scores: list[float] = []
    known = 0
    notes: list[str] = []

    for g in items:
        cm = (g.get("color_main") or "").lower()
        if cm and pref_cols and any(pc in cm or cm in pc for pc in pref_cols):
            known += 1
            scores.append(0.92)
            notes.append(f"Uses preferred colour {g['color_main']}.")
        elif cm and dis_cols and any(dc in cm or cm in dc for dc in dis_cols):
            known += 1
            scores.append(0.18)
            notes.append(f"Includes disliked colour {g['color_main']}.")

        st = (g.get("style") or "").lower()
        if st and pref_styles:
            known += 1
            if any(ps in st or st in ps for ps in pref_styles):
                scores.append(0.92)
            else:
                scores.append(0.50)

        sil = (g.get("silhouette") or "").lower()
        if sil and pref_sils:
            known += 1
            if any(ps in sil or sil in ps for ps in pref_sils):
                scores.append(0.90)

        # Conservative Beta(2,2) prior from explicit feedback: (2 + likes) / (4 + likes + dislikes)
        likes, dislikes = feedback_ld.get(g["id"], (0, 0))
        if likes + dislikes > 0:
            known += 1
            beta_val = (2.0 + likes) / (4.0 + likes + dislikes)
            scores.append(beta_val)

    if not scores:
        return (0.50, 0.25, "No strong personal preference data yet; add favourites or profile hints.")

    raw = sum(scores) / len(scores)
    rel = min(1.0, 0.40 + 0.60 * min(1.0, known / max(1, len(items))))
    note = notes[0] if notes else "Reflects your saved preferences and prior feedback."
    return (round(raw, 3), round(rel, 3), note)


def _score_rotation(items: list[dict[str, Any]], ctx: dict[str, Any]) -> tuple[float, float, str]:
    vibe = ctx.get("vibe", "balanced").lower()
    if vibe in ("familiar", "repeat", "safe"):
        # Deliberate repeats are never punished!
        return (0.85, 0.80, "Repeat-friendly vibe: familiar pieces are welcome.")

    vals: list[float] = []
    known = 0
    for g in items:
        days = _days_since(g.get("last_worn_at"))
        if days is None:
            vals.append(0.82)  # never worn yet -> gentle novelty encouragement
        else:
            known += 1
            if days <= 1.5:
                vals.append(0.32)
            elif days <= 4:
                vals.append(0.60)
            elif days <= 10:
                vals.append(0.85)
            else:
                vals.append(0.96)
    raw = sum(vals) / len(vals) if vals else 0.5
    rel = 0.85 if known > 0 else 0.45
    note = "Balances fresh rotation from your wear history." if known > 0 else "No wear history logged yet; treated gently neutral."
    return (round(raw, 3), round(rel, 3), note)


def _build_candidate_sets(
    ready_items: list[dict[str, Any]],
    template_pref: str,
    include_optional_layer: bool,
    locked_set: set[str],
    ctx: dict[str, Any],
) -> list[tuple[str, list[dict[str, Any]]]]:
    by_role: dict[str, list[dict[str, Any]]] = {}
    for g in ready_items:
        by_role.setdefault(g["role"], []).append(g)

    tops = by_role.get("top", [])
    kurtas = [g for g in tops if g["category"] == "kurta"]
    non_kurta_tops = [g for g in tops if g["category"] != "kurta"]
    bottoms = by_role.get("bottom", [])
    one_pieces = by_role.get("one_piece", [])
    footwear = by_role.get("footwear", [])
    layers = by_role.get("layer", [])
    dupattas = by_role.get("dupatta", [])

    # Cap per-role candidate fan-out on huge wardrobes while ALWAYS retaining locked items
    def _cap(items_list: list[dict[str, Any]], limit: int) -> list[dict[str, Any]]:
        if len(items_list) <= limit:
            return items_list
        must = [g for g in items_list if g["id"] in locked_set]
        rest = [g for g in items_list if g["id"] not in locked_set]
        return must + rest[: max(0, limit - len(must))]

    tops_c = _cap(tops, 14)
    kurtas_c = _cap(kurtas, 10)
    non_kurta_tops_c = _cap(non_kurta_tops, 12)
    bots_c = _cap(bottoms, 12)
    one_c = _cap(one_pieces, 10)
    fw_c = _cap(footwear, 8)
    layer_opts: list[dict[str, Any] | None] = [None]
    if include_optional_layer:
        if ctx.get("indoor_ac") or float(ctx.get("temperature_c", 26)) <= 20:
            layer_opts.extend(_cap(layers, 4))
        else:
            layer_opts.extend(_cap(layers, 2))

    # Keep locked layer/dupatta mandatory in candidates
    locked_layers = [g for g in layers if g["id"] in locked_set]
    if locked_layers:
        layer_opts = locked_layers[:1]
    locked_dups = [g for g in dupattas if g["id"] in locked_set]
    dup_opts: list[dict[str, Any] | None] = locked_dups[:1] if locked_dups else ([None] + _cap(dupattas, 1))

    candidates: list[tuple[str, list[dict[str, Any]]]] = []
    seen_sigs: set[tuple[str, ...]] = set()

    def _add(tpl: str, combo: list[dict[str, Any]]) -> None:
        ids = {g["id"] for g in combo}
        if not locked_set.issubset(ids):
            return
        sig = (tpl, *sorted(ids))
        if sig in seen_sigs:
            return
        seen_sigs.add(sig)
        candidates.append((tpl, combo))

    occ = ctx.get("occasion", "casual").lower()
    want_templates = (
        [template_pref]
        if template_pref != "auto"
        else (["active"] if occ == "gym" else ["separates", "kurta_set", "one_piece"])
    )

    if "separates" in want_templates and non_kurta_tops_c and bots_c and fw_c:
        for t, b, f, ly in itertools.product(non_kurta_tops_c, bots_c, fw_c, layer_opts):
            combo = [t, b, f] + ([ly] if ly else [])
            _add("separates", combo)

    if "kurta_set" in want_templates and kurtas_c and bots_c and fw_c:
        for k, b, f, dp, ly in itertools.product(kurtas_c, bots_c, fw_c, dup_opts, layer_opts[:2]):
            combo = [k, b, f] + ([dp] if dp else []) + ([ly] if ly else [])
            _add("kurta_set", combo)

    if "one_piece" in want_templates and one_c and fw_c:
        for op, f, ly in itertools.product(one_c, fw_c, layer_opts[:3]):
            combo = [op, f] + ([ly] if ly else [])
            _add("one_piece", combo)

    if "active" in want_templates and tops_c and bots_c and fw_c:
        active_fw = [f for f in fw_c if f["category"] in ("sneakers", "shoes")] or fw_c
        for t, b, f in itertools.product(tops_c, bots_c, active_fw):
            _add("active", [t, b, f])

    return candidates


def _diagnose_gaps(
    all_garments: list[dict[str, Any]],
    ctx: dict[str, Any],
    profile: dict[str, Any],
    locked_set: set[str],
    excluded_set: set[str],
) -> dict[str, Any]:
    """Honest Wardrobe-Gap Intelligence distinguishing temporary unavailability vs missing role."""
    active = [g for g in all_garments if g["active_status"] == "active" and g["id"] not in excluded_set]
    ready = [g for g in active if g["current_state"] == "ready"]
    unavail = [g for g in active if g["current_state"] in UNAVAILABLE_STATES]

    occ = ctx.get("occasion", "casual").lower()
    req_closed = bool(ctx.get("require_closed_footwear", False))
    min_f, _ = OCCASION_FORMALITY_DEFAULT.get(occ, (1, 2))
    floor_f = min_f if ctx.get("strict_formality", True) else 1

    missing_roles: list[str] = []
    temp_blockers: list[str] = []
    wishlist_suggestions: list[dict[str, Any]] = []
    partial_items: list[dict[str, Any]] = []
    alternatives: list[dict[str, Any]] = []

    if not active:
        return {
            "status": "empty_wardrobe",
            "summary": "Your wardrobe is empty. Add a top, a bottom, and footwear (or load the optional starter set) to generate outfits.",
            "missing_roles": ["top", "bottom", "footwear"],
            "temporary_blockers": [],
            "partial_outfit": [],
            "nearest_alternative": None,
            "wishlist_suggestions": [
                {
                    "role_category": "top",
                    "description": "Versatile shirt, t-shirt, or kurta you wear often",
                    "occasion": occ,
                    "reason": "Needed to build your first outfit.",
                    "priority": "high",
                }
            ],
        }

    # Pick locked items first for best partial look
    for g in ready:
        if g["id"] in locked_set:
            partial_items.append(g)

    def _pick_best_partial(role: str, filter_fn=None) -> tuple[dict[str, Any] | None, str | None, bool]:
        """Returns (ready_item, blocker_msg, is_temporary_only)."""
        existing = [g for g in active if g["role"] == role and (filter_fn is None or filter_fn(g))]
        ready_ok = [g for g in existing if g["current_state"] == "ready"]
        if ready_ok:
            # Prefer highest formality meeting floor
            ok_form = [g for g in ready_ok if int(g.get("formality") or 2) >= floor_f or occ == "gym"]
            if ok_form:
                return (sorted(ok_form, key=lambda x: x["formality"], reverse=True)[0], None, False)
            # Has ready item, just too casual for strict dress code
            best_alt = sorted(ready_ok, key=lambda x: x["formality"], reverse=True)[0]
            alternatives.append(
                {
                    "garment": best_alt,
                    "tradeoff": f"Formality is {best_alt['formality']}/5, below the {floor_f}/5 floor for {occ.replace('_', ' ')}.",
                }
            )
            return (None, f"No {role} meets the formality floor ({floor_f}/5) for {occ}.", False)
        if existing:
            states = ", ".join(f"{g['name']} ({g['current_state']})" for g in existing[:3])
            return (None, f"Suitable {role} exists but is currently unavailable: {states}.", True)
        return (None, f"No {role} recorded in your wardrobe yet.", False)

    present_roles = {g["role"] for g in partial_items}
    has_one_piece = any(g["role"] == "one_piece" for g in ready)

    if "one_piece" not in present_roles:
        if "top" not in present_roles:
            t, msg, is_temp = _pick_best_partial("top")
            if t:
                partial_items.append(t)
            elif not has_one_piece:
                missing_roles.append("top")
                if is_temp and msg:
                    temp_blockers.append(msg)
                elif msg:
                    wishlist_suggestions.append(
                        {
                            "role_category": "top",
                            "description": f"Clean {occ.replace('_', ' ')}-ready top/shirt/kurta (formality {floor_f}/5+)",
                            "occasion": occ,
                            "reason": msg,
                            "priority": "optional",
                        }
                    )
        if "bottom" not in present_roles:
            b, msg, is_temp = _pick_best_partial("bottom")
            if b:
                partial_items.append(b)
            elif not has_one_piece:
                missing_roles.append("bottom")
                if is_temp and msg:
                    temp_blockers.append(msg)
                elif msg:
                    wishlist_suggestions.append(
                        {
                            "role_category": "bottom",
                            "description": f"Versatile {occ.replace('_', ' ')}-ready trousers/jeans (formality {floor_f}/5+)",
                            "occasion": occ,
                            "reason": msg,
                            "priority": "optional",
                        }
                    )

    if "footwear" not in present_roles:
        if req_closed:
            fw, msg, is_temp = _pick_best_partial("footwear", lambda g: g.get("is_closed_footwear") is True)
            if fw:
                partial_items.append(fw)
            else:
                missing_roles.append("closed footwear")
                if is_temp and msg:
                    temp_blockers.append(msg)
                else:
                    # Look for open footwear as nearest fallback with trade-off
                    open_fw = [g for g in ready if g["role"] == "footwear"]
                    if open_fw:
                        alternatives.append(
                            {
                                "garment": open_fw[0],
                                "tradeoff": f"'{open_fw[0]['name']}' is open/unconfirmed footwear and does not satisfy the closed-shoe requirement.",
                            }
                        )
                    wishlist_suggestions.append(
                        {
                            "role_category": "shoes",
                            "description": "Comfortable closed shoes suitable for wet walks and smart settings",
                            "occasion": occ,
                            "reason": msg or "No closed footwear available even when everything is clean.",
                            "priority": "optional",
                        }
                    )
        else:
            fw, msg, is_temp = _pick_best_partial("footwear")
            if fw:
                partial_items.append(fw)
            else:
                missing_roles.append("footwear")
                if is_temp and msg:
                    temp_blockers.append(msg)
                elif msg:
                    wishlist_suggestions.append(
                        {
                            "role_category": "shoes",
                            "description": f"{occ.replace('_', ' ').title()}-appropriate footwear",
                            "occasion": occ,
                            "reason": msg,
                            "priority": "optional",
                        }
                    )

    if temp_blockers and not wishlist_suggestions:
        status = "temporary_unavailable"
        summary = (
            "Your wardrobe can cover this occasion, but required item(s) are currently unavailable "
            "(washing/drying/repair/packed). Wait for them to return before considering any purchase."
        )
    elif unavail and missing_roles:
        status = "partial_or_blocked"
        summary = f"No complete outfit passed all constraints. Missing or blocked: {', '.join(missing_roles)}."
    else:
        status = "incomplete_wardrobe"
        summary = (
            f"No complete outfit satisfied all constraints for {occ.replace('_', ' ')}. "
            f"Check missing role(s): {', '.join(missing_roles) or 'dress-code / lock conflict'}."
        )

    return {
        "status": status,
        "summary": summary,
        "missing_roles": missing_roles,
        "temporary_blockers": temp_blockers,
        "partial_outfit": partial_items,
        "nearest_alternative": alternatives[0] if alternatives else None,
        "wishlist_suggestions": wishlist_suggestions,
    }


def generate_recommendations(
    conn: sqlite3.Connection,
    context: dict[str, Any],
    user_id: str | None = None,
) -> dict[str, Any]:
    """Main entry point: returns ranked diverse outfits, score traces, explanations, and gap diagnosis."""
    target_iso = context.get("target_date")
    all_garments = list_garments(conn, include_archived=False, target_iso=target_iso, user_id=user_id)
    profile, weights, div_lambda = _load_profile_and_weights(
        conn, context.get("weight_preset", "custom"), user_id=user_id
    )
    feedback_ld, thermal_flags = _load_feedback_priors(
        conn, context.get("occasion", "casual"), user_id=user_id
    )

    locked_set = set(context.get("locked_garment_ids") or [])
    excluded_set = set(context.get("excluded_garment_ids") or [])
    max_results = max(1, min(5, int(context.get("max_results", 3))))

    ready = [
        g
        for g in all_garments
        if g["current_state"] == "ready" and g["id"] not in excluded_set
    ]

    # Validate locked items exist & are available upfront
    locked_issues: list[str] = []
    by_id = {g["id"]: g for g in all_garments}
    for lid in locked_set:
        if lid not in by_id:
            locked_issues.append(f"Locked item '{lid}' does not exist in your active wardrobe.")
        elif by_id[lid]["current_state"] in UNAVAILABLE_STATES:
            locked_issues.append(
                f"Locked item '{by_id[lid]['name']}' is currently {by_id[lid]['current_state']}."
            )
        elif lid in excluded_set:
            locked_issues.append(f"Item '{by_id[lid]['name']}' is both locked and excluded.")

    raw_candidates = (
        []
        if locked_issues
        else _build_candidate_sets(
            ready,
            context.get("template_preference", "auto"),
            bool(context.get("include_optional_layer", True)),
            locked_set,
            context,
        )
    )

    passing: list[dict[str, Any]] = []
    rejected_reasons: dict[str, int] = {}

    for tpl, items in raw_candidates:
        passed, checks, fails = _check_hard_constraints(items, context, profile, locked_set, excluded_set)
        if not passed:
            for r in fails:
                key = r.split(":")[0]
                rejected_reasons[key] = rejected_reasons.get(key, 0) + 1
            continue

        occ_x, occ_q, occ_note = _score_occasion(items, context)
        exp_x, exp_q, exp_note, exp_comp = _score_exposure(items, context, thermal_flags)
        comf_x, comf_q, comf_note, comf_comp = _score_comfort(items, context, profile)
        comp_x, comp_q, comp_detail, comp_note = _score_composition(items, context)
        taste_x, taste_q, taste_note = _score_taste(items, context, profile, feedback_ld)
        rot_x, rot_q, rot_note = _score_rotation(items, context)

        scored = compute_reliability_adjusted_score(
            {
                "occasion": (occ_x, occ_q),
                "exposure": (exp_x, exp_q),
                "comfort": (comf_x, comf_q),
                "composition": (comp_x, comp_q),
                "taste": (taste_x, taste_q),
                "rotation": (rot_x, rot_q),
            },
            weights,
        )

        compromises = list(dict.fromkeys([*exp_comp, *comf_comp]))
        has_unknown_req = any(c["status"] == "unknown" for c in checks)

        # Build concise, grounded explanation from actual scoring trace
        main_names = " + ".join(g["name"] for g in items)
        summary_parts = [occ_note, exp_note, comp_detail["colour"]["explanation"]]
        if compromises:
            summary_parts.append(f"Trade-off: {compromises[0]}")

        member_map = {g["role"]: g for g in items}
        passing.append(
            {
                "template": tpl,
                "title": main_names,
                "garments": items,
                "member_map": member_map,
                "score_total": scored["total"],
                "evidence_coverage": scored["evidence_coverage"],
                "score_breakdown": scored["breakdown"],
                "checks": checks,
                "has_unknown_check": has_unknown_req,
                "compromises": compromises,
                "explanation": {
                    "summary": " ".join(summary_parts),
                    "occasion_note": occ_note,
                    "exposure_note": exp_note,
                    "comfort_note": comf_note,
                    "composition_note": comp_note,
                    "taste_note": taste_note,
                    "rotation_note": rot_note,
                    "colour": comp_detail["colour"],
                    "silhouette_note": comp_detail["silhouette_note"],
                    "pattern_note": comp_detail["pattern_note"],
                    "texture_note": comp_detail["texture_note"],
                },
            }
        )

    # Sort best first (break exact ties by higher evidence coverage)
    passing.sort(key=lambda c: (c["score_total"], c["evidence_coverage"]), reverse=True)

    # Diverse greedy selection using weighted Jaccard penalty (lambda = div_lambda)
    selected: list[dict[str, Any]] = []
    remaining = list(passing)
    while remaining and len(selected) < max_results:
        if not selected:
            pick = remaining.pop(0)
            pick["diversity_penalty"] = 0.0
            pick["adjusted_rank_score"] = pick["score_total"]
            selected.append(pick)
            continue

        best_idx = 0
        best_val = -1e9
        best_pen = 0.0
        for idx, cand in enumerate(remaining):
            max_ov = max(
                _weighted_jaccard(cand["member_map"], s["member_map"], locked_set)
                for s in selected
            )
            pen = div_lambda * max_ov
            val = cand["score_total"] - pen
            if val > best_val:
                best_val = val
                best_idx = idx
                best_pen = pen
        pick = remaining.pop(best_idx)
        pick["diversity_penalty"] = round(best_pen, 2)
        pick["adjusted_rank_score"] = round(best_val, 2)
        selected.append(pick)

    # Strip internal member_map & attach grounded "alternatives vs runner-up" note
    outfits_out: list[dict[str, Any]] = []
    for i, s in enumerate(selected):
        s_copy = {k: v for k, v in s.items() if k != "member_map"}
        s_copy["rank"] = i + 1
        if i == 0 and len(selected) > 1:
            diff = round(s["score_total"] - selected[1]["score_total"], 2)
            if abs(diff) <= 1.5:
                s_copy["comparison_note"] = (
                    f"Effectively tied with option #2 ({diff:+.2f} pts) — compare their trade-offs directly."
                )
            else:
                s_copy["comparison_note"] = f"Leads option #2 by {diff:+.2f} pts on current weights."
        elif i > 0:
            diff = round(s["score_total"] - selected[0]["score_total"], 2)
            swapped = [
                g["name"]
                for g in s["garments"]
                if g["id"] not in {x["id"] for x in selected[0]["garments"]}
            ]
            if swapped:
                s_copy["comparison_note"] = f"{diff:+.2f} pts vs #1, swaps in {', '.join(swapped[:3])}."
            else:
                s_copy["comparison_note"] = f"{diff:+.2f} pts vs #1."
        outfits_out.append(s_copy)

    gap = None
    if not outfits_out:
        gap = _diagnose_gaps(all_garments, context, profile, locked_set, excluded_set)
        if locked_issues:
            gap["summary"] = " ".join(locked_issues)
            gap["status"] = "locked_conflict"
    elif len(outfits_out) == 1:
        gap = {
            "status": "limited_variety",
            "summary": "Only 1 complete outfit passed all constraints. Adding one extra top or bottom unlocks more variety.",
            "missing_roles": [],
            "temporary_blockers": [],
            "partial_outfit": [],
            "nearest_alternative": None,
            "wishlist_suggestions": [],
        }

    return {
        "context": context,
        "weights_used": weights,
        "diversity_lambda": div_lambda,
        "total_candidates_checked": len(raw_candidates),
        "total_feasible": len(passing),
        "rejected_summary": rejected_reasons,
        "locked_issues": locked_issues,
        "outfits": outfits_out,
        "gap_analysis": gap,
        "disclaimer": (
            "Compatibility scores are transparent heuristic summaries of your configurable weights, "
            "not scientifically validated fashion ratings."
        ),
    }


recommend_outfits = generate_recommendations


def rate_specific_outfit(
    conn: sqlite3.Connection,
    user_id: str,
    garment_ids: list[str],
    context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Score any user-assembled set (e.g. from the Hand Tray) with the deterministic engine
    and suggest concrete single-piece swaps from the user's own clean wardrobe.
    """
    ctx = {
        "occasion": (context or {}).get("occasion", "casual"),
        "weather": (context or {}).get("weather", "clear"),
        "temperature_c": float((context or {}).get("temperature_c", 26.0)),
        "vibe": (context or {}).get("vibe", "balanced"),
    }
    all_owned = list_garments(conn, include_archived=False, user_id=user_id)
    by_id = {g["id"]: g for g in all_owned}
    items = [by_id[gid] for gid in garment_ids if gid in by_id]
    if not items:
        return {
            "score_total": 0.0,
            "summary": "Add clean items from your wardrobe to rate an outfit.",
            "reasons": [],
            "swaps": [],
            "colour": None,
        }

    profile, weights, _ = _load_profile_and_weights(conn, ctx.get("weight_preset", "custom"), user_id=user_id)
    feedback_ld, thermal_flags = _load_feedback_priors(conn, ctx["occasion"], user_id=user_id)

    occ_x, occ_q, occ_note = _score_occasion(items, ctx)
    exp_x, exp_q, exp_note, exp_comp = _score_exposure(items, ctx, thermal_flags)
    comf_x, comf_q, comf_note, comf_comp = _score_comfort(items, ctx, profile)
    comp_x, comp_q, comp_detail, comp_note = _score_composition(items, ctx)
    taste_x, taste_q, taste_note = _score_taste(items, ctx, profile, feedback_ld)
    rot_x, rot_q, rot_note = _score_rotation(items, ctx)

    scored = compute_reliability_adjusted_score(
        {
            "occasion": (occ_x, occ_q),
            "exposure": (exp_x, exp_q),
            "comfort": (comf_x, comf_q),
            "composition": (comp_x, comp_q),
            "taste": (taste_x, taste_q),
            "rotation": (rot_x, rot_q),
        },
        weights,
    )
    base_score = scored["total"]

    # Try swapping each piece with up to 5 clean alternatives in the same role
    swaps: list[dict[str, Any]] = []
    current_ids = {g["id"] for g in items}
    ready_pool = [g for g in all_owned if g["current_state"] == "ready" and g["id"] not in current_ids]
    for idx, piece in enumerate(items):
        alts = [g for g in ready_pool if g["role"] == piece["role"]][:5]
        best_alt = None
        best_gain = 1.5  # only suggest swaps that meaningfully improve score
        for alt in alts:
            trial = [*items[:idx], alt, *items[idx + 1 :]]
            t_occ = _score_occasion(trial, ctx)
            t_exp = _score_exposure(trial, ctx, thermal_flags)
            t_comf = _score_comfort(trial, ctx, profile)
            t_comp = _score_composition(trial, ctx)
            t_taste = _score_taste(trial, ctx, profile, feedback_ld)
            t_rot = _score_rotation(trial, ctx)
            t_sc = compute_reliability_adjusted_score(
                {
                    "occasion": (t_occ[0], t_occ[1]),
                    "exposure": (t_exp[0], t_exp[1]),
                    "comfort": (t_comf[0], t_comf[1]),
                    "composition": (t_comp[0], t_comp[1]),
                    "taste": (t_taste[0], t_taste[1]),
                    "rotation": (t_rot[0], t_rot[1]),
                },
                weights,
            )["total"]
            gain = round(t_sc - base_score, 1)
            if gain >= best_gain:
                best_gain = gain
                best_alt = (alt, gain, t_comp[2]["colour"]["explanation"])
        if best_alt:
            swaps.append(
                {
                    "replace_id": piece["id"],
                    "replace_name": piece["name"],
                    "with_id": best_alt[0]["id"],
                    "with_name": best_alt[0]["name"],
                    "with_thumb_url": best_alt[0].get("image_thumb_url") or best_alt[0].get("image_processed_url"),
                    "score_delta": best_alt[1],
                    "reason": f"Swapping {piece['name']} for {best_alt[0]['name']} adds +{best_alt[1]:.1f} points. {best_alt[2]}",
                }
            )

    reasons = [occ_note, exp_note, comp_detail["colour"]["explanation"], rot_note]
    compromises = list(dict.fromkeys([*exp_comp, *comf_comp]))
    return {
        "score_total": base_score,
        "evidence_coverage": scored["evidence_coverage"],
        "breakdown": scored["breakdown"],
        "reasons": reasons,
        "compromises": compromises,
        "swaps": swaps[:3],
        "colour": comp_detail["colour"],
        "summary": " ".join([occ_note, exp_note, comp_detail["colour"]["explanation"]]),
    }
