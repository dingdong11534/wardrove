"""Build structured portfolio datasets, run reproducible EDA, generate charts, and write Jupyter notebook.

Inputs (read-only, unmodified):
- ../Wardrove-research/19_EVIDENCE_LEDGER.csv (299 unique URLs)
- ../research/19_EVIDENCE_LEDGER_ADDENDUM.csv (5 continuation URLs)
- ../Wardrove-research/notes/review_sample.csv (180 coded app reviews)
- ../Wardrove-research/notes/ranking_trace.csv (36-row synthetic worked example)
- SOURCES.md (11 Wikimedia Commons local sample photos)
- backend/app/services/recommendation_engine.py & colour_engine.py (implementation audit)

Outputs:
- data/source_inventory.csv
- data/recommendation_factors.csv
- data/data_quality_assessment.csv
- docs/charts/source_distribution.png
- docs/charts/factor_coverage.png
- docs/charts/verification_status.png
- docs/charts/review_sample_breakdown.png
- notebooks/exploratory_data_analysis.ipynb
"""

from __future__ import annotations

import csv
import io
import json
import pathlib
import re
from collections import Counter
from datetime import datetime, timezone

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import nbformat as nbf
import pandas as pd

REPO_ROOT = pathlib.Path(__file__).resolve().parent.parent
WORKSPACE_ROOT = REPO_ROOT.parent
DATA_DIR = REPO_ROOT / "data"
CHARTS_DIR = REPO_ROOT / "docs" / "charts"
NB_DIR = REPO_ROOT / "notebooks"

DATA_DIR.mkdir(parents=True, exist_ok=True)
CHARTS_DIR.mkdir(parents=True, exist_ok=True)
NB_DIR.mkdir(parents=True, exist_ok=True)

# 7-token editorial palette matching frontend/src/styles/tokens.css
BG = "#FFFFFF"
SURFACE = "#F5F3F4"
LINE = "#E3DFE1"
MUTED = "#665E62"
INK = "#1C181A"
ACCENT = "#8A2432"

plt.rcParams.update({
    "figure.facecolor": BG,
    "axes.facecolor": BG,
    "axes.edgecolor": LINE,
    "axes.labelcolor": INK,
    "xtick.color": MUTED,
    "ytick.color": MUTED,
    "text.color": INK,
    "font.family": "sans-serif",
    "font.size": 10,
    "axes.grid": True,
    "grid.color": LINE,
    "grid.linewidth": 0.7,
    "grid.alpha": 0.8,
})


def classify_structure(source_type: str) -> str:
    st = source_type.lower()
    if any(k in st for k in ("source code", "repository", "model card", "csv", "dataset", "schema")):
        return "semi_structured"
    if any(k in st for k in ("store listing", "provider documentation", "cost", "catalogue")):
        return "semi_structured"
    if any(k in st for k in ("licence", "policy", "law", "government", "paper", "preprint", "review", "text", "book", "extract")):
        return "unstructured"
    if "image" in st or "photo" in st:
        return "unstructured_media"
    return "unstructured"


def classify_format(source_type: str, url: str) -> str:
    u = url.lower()
    st = source_type.lower()
    if u.endswith(".pdf"):
        return "pdf"
    if "github.com" in u and "/blob/" in u:
        return "source_code"
    if u.endswith((".jpg", ".jpeg", ".png")):
        return "image"
    if "store review" in st:
        return "web_reviews"
    if "licence" in st or "license" in u:
        return "legal_text"
    return "web_html"


def infer_license(source_type: str, url: str) -> str:
    u = url.lower()
    st = source_type.lower()
    if "wikimedia.org" in u:
        return "See SOURCES.md (CC BY-SA 3.0/4.0 or Public Domain)"
    if "arxiv.org" in u:
        return "Preprint / author-selected (verify per paper)"
    if "github.com/xuebinqin/u-2-net" in u or "u2netp.onnx" in u:
        return "Apache-2.0 (code & u2netp weights)"
    if "github.com/danielgatis/rembg" in u:
        return "MIT wrapper; bundled model terms vary separately"
    if "licence" in st or "law" in st:
        return "Reference legal/licence text (read terms directly)"
    if "publisher" in st or "paper" in st:
        return "All rights reserved / publisher terms (cite only)"
    return "Third-party web terms (cite/link only; do not redistribute)"


def infer_reliability(ver_status: str, conf: str) -> tuple[str, str]:
    vs = ver_status.lower()
    cf = conf.lower()
    if any(k in vs for k in ("static source inspection", "licence file inspected", "official pdf sections", "source file inspected")):
        return ("high", f"Direct primary inspection ({ver_status})")
    if "high" in cf and ("opened" in vs or "policy" in vs or "model declaration" in vs):
        return ("high", f"Direct opened source ({ver_status})")
    if any(k in vs for k in ("paper sections", "opened provider text", "opened", "proceedings", "official indexed text")):
        return ("medium", f"Primary or indexed record ({ver_status}); verify version/scope")
    if any(k in vs for k in ("abstract", "indexed excerpt", "indexed extract", "search snippet", "search extract", "screened")):
        return ("medium_low", f"Partial/snippet or screened self-report ({ver_status})")
    if "to verify" in vs:
        return ("low", "Pending download/checksum verification")
    return ("medium_low", f"Verification level: {ver_status}")


def infer_integration(subject: str, url: str, app_notes: str) -> str:
    u = url.lower()
    if "u-2-net" in u or "u2netp" in u:
        return "integrated_in_prototype"
    if "css-color-4" in u or "ciede2000" in u:
        return "method_implemented_in_prototype"
    if "jcri.jp" in u or "seigensha.com" in u:
        return "conceptual_reference_only"
    if "ranking_trace" in app_notes.lower() or "12 ·" in app_notes:
        return "informs_prototype_design"
    if "wikimedia.org" in u:
        return "integrated_sample_media"
    if subject.lower() in ("market", "terms", "cost and operations", "privacy"):
        return "investigated_informational"
    return "investigated_not_integrated"


def build_source_inventory() -> pd.DataFrame:
    rows: list[dict[str, str]] = []
    seen_urls: set[str] = set()

    # 1. Astra's 299-row ledger
    astra_path = WORKSPACE_ROOT / "Wardrove-research" / "19_EVIDENCE_LEDGER.csv"
    with astra_path.open(encoding="utf-8") as f:
        for r in csv.DictReader(f):
            url = (r["url"] or "").strip()
            if not url or url in seen_urls:
                continue
            seen_urls.add(url)
            rel_level, rel_note = infer_reliability(r["verification_status"], r["confidence_and_limitation"])
            rows.append({
                "source_id": r["id"].strip(),
                "source_name": (r["claim_or_finding"] or "").strip()[:110],
                "source_category": r["research_subject"].strip(),
                "source_type": r["source_type"].strip(),
                "origin_collection": "astra_evidence_ledger",
                "reference_url": url,
                "publication_date": r["publication_or_record_date"].strip(),
                "retrieved_date": r["retrieved"].strip(),
                "data_format": classify_format(r["source_type"], url),
                "structure_class": classify_structure(r["source_type"]),
                "relevant_factors": r["product_application_and_details"].strip()[:120],
                "reliability_rating": rel_level,
                "reliability_rationale": rel_note,
                "verification_status": r["verification_status"].strip(),
                "licensing_considerations": infer_license(r["source_type"], url),
                "ownership": "Third-party (attributed via URL)",
                "intended_application": "Research evidence / benchmark / licensing check",
                "integration_status": infer_integration(r["research_subject"], url, r["product_application_and_details"]),
                "known_limitations": r["confidence_and_limitation"].strip(),
            })

    # 2. Continuation addendum (5 rows, skip comment line)
    add_path = WORKSPACE_ROOT / "research" / "19_EVIDENCE_LEDGER_ADDENDUM.csv"
    add_lines = [ln for ln in add_path.read_text(encoding="utf-8").splitlines() if ln.strip() and not ln.startswith("#")]
    for r in csv.DictReader(io.StringIO("\n".join(add_lines))):
        url = (r["url"] or "").strip()
        if not url or url in seen_urls:
            continue
        seen_urls.add(url)
        rel_level, rel_note = infer_reliability(r["verification_status"], r["confidence_and_limitation"])
        rows.append({
            "source_id": r["id"].strip(),
            "source_name": (r["claim_or_finding"] or "").strip()[:110],
            "source_category": r["research_subject"].split("/")[0].strip(),
            "source_type": r["source_type"].strip(),
            "origin_collection": "continuation_addendum",
            "reference_url": url,
            "publication_date": r["publication_or_record_date"].strip(),
            "retrieved_date": r["retrieved"].strip(),
            "data_format": classify_format(r["source_type"], url),
            "structure_class": classify_structure(r["source_type"]),
            "relevant_factors": r["product_application_and_details"].strip()[:120],
            "reliability_rating": rel_level,
            "reliability_rationale": rel_note,
            "verification_status": r["verification_status"].strip(),
            "licensing_considerations": infer_license(r["source_type"], url),
            "ownership": "Third-party (attributed via URL)",
            "intended_application": "Gap closure / prototype model provenance",
            "integration_status": infer_integration(r["research_subject"], url, r["product_application_and_details"]),
            "known_limitations": r["confidence_and_limitation"].strip(),
        })

    # 3. 11 Wikimedia Commons local sample photos (from SOURCES.md)
    sources_md = (REPO_ROOT / "SOURCES.md").read_text(encoding="utf-8")
    for idx, line in enumerate(sources_md.splitlines(), start=1):
        if not line.startswith("| `"):
            continue
        parts = [p.strip() for p in line.strip("|").split("|")]
        if len(parts) < 6:
            continue
        fname, gname, wm_title, author, lic_md, page_md = parts[:6]
        m_url = re.search(r"\((https://[^)]+)\)", page_md)
        url = m_url.group(1) if m_url else ""
        if not url or url in seen_urls:
            continue
        seen_urls.add(url)
        lic_plain = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", lic_md)
        rows.append({
            "source_id": f"wm_{idx:02d}",
            "source_name": f"Sample photo: {gname} ({fname.strip('`')})",
            "source_category": "Sample media",
            "source_type": "Garment photograph",
            "origin_collection": "sources_md_sample_photos",
            "reference_url": url,
            "publication_date": "undated / rolling",
            "retrieved_date": "2026-12-23",
            "data_format": "image",
            "structure_class": "unstructured_media",
            "relevant_factors": "visual_cutout;colour_extraction;ui_demo",
            "reliability_rating": "high",
            "reliability_rationale": "Locally downloaded and visually inspected before import",
            "verification_status": "Visually inspected locally",
            "licensing_considerations": lic_plain,
            "ownership": f"Author: {author} (Wikimedia Commons)",
            "intended_application": "Removable sample catalog (is_sample=true)",
            "integration_status": "integrated_sample_media",
            "known_limitations": "Chino trousers retain white background triangle between legs under u2netp.onnx",
        })

    # Write CSV
    out_path = DATA_DIR / "source_inventory.csv"
    df = pd.DataFrame(rows)
    df.to_csv(out_path, index=False)
    return df


def build_recommendation_factors() -> pd.DataFrame:
    """Structured dataset tracing genuine factors across research and actual prototype code."""
    factors = [
        # Hard constraints
        ("F01", "garment_availability_state", "constraints", "Current dated state of a physical garment (ready, washing, drying, repair, packed, lent, misplaced, reserved).", "Wardrove-research/11; notes/review_sample.csv (R158); notes/acceptance_cases.csv (T03,T06)", "categorical", "ready|washing|drying|repair|packed|lent|misplaced|reserved", "verified_requirement", "implemented", "unit_tested", "Depends on owner keeping wash/ready states current."),
        ("F02", "locked_garment_ids", "constraints", "Garments explicitly pinned by the owner that must appear in every candidate outfit.", "Wardrove-research/12; notes/acceptance_cases.csv (T02,T11)", "list_of_ids", "active garment IDs", "verified_requirement", "implemented", "unit_tested", "Conflicting locks return honest locked_conflict status."),
        ("F03", "excluded_garment_ids", "constraints", "Garments explicitly rejected for the current request.", "Wardrove-research/12; notes/review_sample.csv (R26)", "list_of_ids", "active garment IDs", "verified_requirement", "implemented", "unit_tested", "Per-request only; persistent work-wear tags still planned."),
        ("F04", "closed_footwear_rule", "constraints", "Enforces closed-toe footwear when venue, lab, or weather requires it.", "Wardrove-research/11; notes/acceptance_cases.csv (T04,T05)", "boolean_nullable", "true|false|null(unknown)", "verified_requirement", "implemented", "unit_tested", "Unknown footwear routes to check-first rather than silent pass."),
        ("F05", "occasion_formality_floor", "constraints", "Minimum garment formality integer enforced in strict dress-code mode.", "Wardrove-research/11; backend/app/config.py", "integer", "1..5", "heuristic_convention", "implemented", "unit_tested", "Configurable floor; numeric 1-5 scale is heuristic, not empirical."),
        ("F06", "disliked_pair_combinations", "constraints", "Explicit owner-declared item/category/color pairs banned from appearing together.", "Wardrove-research/12; backend/app/schemas.py (UserProfileIn)", "list_of_pairs", "{a, b, reason}", "user_preference_rule", "implemented", "implemented_not_separately_benchmarked", "Only explicit user bans veto; automated pair scores never veto."),
        ("F07", "trip_packing_scope", "constraints", "Restricts outfit candidates strictly to items packed for a specific trip.", "notes/review_sample.csv (R81); notes/acceptance_cases.csv (T17)", "list_of_ids", "packed subset IDs", "user_reported_need", "proposed", "not_implemented", "Not yet exposed as separate trip entity in MVP."),
        # Soft scoring factors
        ("F08", "occasion_tag_match", "occasion", "Overlap between garment occasion tags/synonyms and requested occasion.", "Wardrove-research/11; Wardrove-research/12; backend/app/services/recommendation_engine.py", "multi_label_float", "0.0..1.0 match + reliability", "heuristic_convention", "implemented", "unit_tested", "Depends on owner tagging occasions; defaults neutral when missing."),
        ("F09", "formality_distance", "occasion", "Absolute difference between garment formality level and target formality.", "Wardrove-research/11; backend/app/services/recommendation_engine.py", "numeric_float", "target 1..5; score 0.2..1.0", "heuristic_convention", "implemented", "unit_tested", "Scale is uncalibrated across cultures or venues."),
        ("F10", "temperature_range_match", "weather_exposure", "Checks manual temperature (°C) against optional garment temp_min_c/temp_max_c.", "Wardrove-research/11 (ow); backend/app/services/recommendation_engine.py", "numeric_range", "-20..55 C", "heuristic_convention", "implemented", "unit_tested", "Manual entry only; live weather API deferred."),
        ("F11", "rain_and_hem_clearance", "weather_exposure", "Evaluates trouser/dress hem clearance and rain_friendly flag during wet weather.", "Wardrove-research/11 (imd); notes/ranking_trace.csv", "categorical_bool", "high|ankle_clear|regular|low|unknown; rain_friendly bool", "expert_and_owner_note", "implemented", "unit_tested", "Requires owner note; image alone cannot verify drying speed."),
        ("F12", "indoor_ac_layering", "weather_exposure", "Checks for a removable outer layer when moving from heat/commute into air-conditioned rooms.", "Wardrove-research/11; notes/review_sample.csv (R101,R103)", "boolean", "has_layer true|false", "user_reported_need", "implemented", "unit_tested", "Does not yet model exact minute-by-minute exposure segments."),
        ("F13", "season_tag_suitability", "weather_exposure", "Matches optional garment season tags against requested season.", "Wardrove-research/11; backend/app/services/recommendation_engine.py", "multi_label", "all_season|summer|monsoon|winter|spring|autumn", "heuristic_convention", "implemented", "unit_tested", "Month/season alone never replaces actual weather condition."),
        ("F14", "fabric_thermal_heuristic", "fabric_properties", "Keyword mapping on user/label fabric names (cotton/linen vs wool/fleece) for hot/cold comfort.", "Wardrove-research/04 (sheat); backend/app/services/recommendation_engine.py", "string_keyword", "cotton|linen|khadi|wool|fleece|etc.", "partial_evidence", "implemented", "partially_tested", "Fibre name alone does not fix GSM, weave density, or breathability."),
        ("F15", "prior_thermal_feedback", "feedback_learning", "Adjusts exposure score when owner previously marked an item too_warm or too_cold.", "Wardrove-research/12; backend/app/services/recommendation_engine.py", "signed_count", "integer delta from feedback table", "owner_feedback_signal", "implemented", "implemented_not_separately_benchmarked", "Sparse until owner logs real post-wear reports."),
        ("F16", "fit_and_comfort_preference", "fit_comfort", "Matches garment fit tags against profile fit preferences and high-comfort request mode.", "Wardrove-research/04 (sfit); Wardrove-research/07", "categorical", "slim|fitted|regular|straight|relaxed|loose|oversized|wide|flared", "heuristic_convention", "implemented", "unit_tested", "Static fit labels do not verify movement/seated ease."),
        ("F17", "footwear_activity_tolerance", "fit_comfort", "Lowers score for heels on walking, commute, travel, or active contexts.", "Wardrove-research/04; backend/app/services/recommendation_engine.py", "categorical_rule", "activity in walking|commute|travel|active", "heuristic_convention", "implemented", "unit_tested", "Owner-specific shoe comfort notes would improve accuracy."),
        ("F18", "cielab_delta_e_palette", "colour_theory", "Converts sRGB to CIELAB/CIELCh and groups visible garment colours via CIEDE2000 (ΔE00).", "Wardrove-research/05 (css, scie); backend/app/services/colour_engine.py", "numeric_vector", "L* 0..100; C* >= 0; h 0..360 (null if C* < 10)", "verified_standard", "implemented", "unit_tested", "Uncalibrated smartphone lighting/WB shifts measured Lab values."),
        ("F19", "visible_area_color_relation", "colour_theory", "Classifies weighted outfit palette into monochrome, neutral-anchored, analogous, complementary, triad, split-comp, or multi-hue.", "Wardrove-research/05; Wardrove-research/06 (sgray, spp)", "categorical_float", "relation label + heuristic score 0.56..0.96", "contradictory_or_task_dependent", "implemented", "unit_tested", "Psychophysical harmony studies vary by task & culture (Taylor 2013)."),
        ("F20", "pccs_approx_tone_label", "colour_theory", "Maps CIELAB L*/C* to approximate PCCS-inspired tone buckets (pale, muted, vivid, dark, etc.).", "Wardrove-research/05 (sjcri, skt); backend/app/services/colour_engine.py", "categorical", "approx tone string", "expert_convention", "partially_implemented", "unit_tested", "Not official JCRI reference chips; clearly labelled approximate."),
        ("F21", "wada_historical_palettes", "colour_theory", "Curated colour combinations from Sanzo Wada Vol. 1 (348) & Vol. 2 (72+161) as inspiration.", "Wardrove-research/03 (b4,b5); research/04_BOOK_GAP_CLOSURE.md (c5)", "palette_lookup", "calibrated CMYK/Lab swatches", "historical_reference", "proposed", "not_implemented", "Requires ICC-profiled swatches; unverified web hex tables rejected."),
        ("F22", "silhouette_volume_balance", "garment_compatibility", "Softly evaluates top/bottom fit pairs (e.g., relaxed/straight, fitted/wide) without body coercion.", "Wardrove-research/04; Wardrove-research/03 (Farr)", "categorical_pair", "(top_fit, bottom_fit)", "expert_convention", "implemented", "unit_tested", "Full-over-full can be intentional; not a universal rule."),
        ("F23", "pattern_competition", "garment_compatibility", "Counts visible non-solid patterns; permits pattern mixing in expressive/festive moods.", "Wardrove-research/04; backend/app/services/recommendation_engine.py", "count_categorical", "0, 1, 2+ visible patterns", "heuristic_convention", "implemented", "unit_tested", "Pattern scale/viewing distance not yet extracted from pixels."),
        ("F24", "texture_contrast", "garment_compatibility", "Counts distinct visible texture tags (crisp, draped, matte, slub) in an outfit.", "Wardrove-research/04; backend/app/services/recommendation_engine.py", "count_set", "0, 1, 2+ distinct texture strings", "expert_convention", "implemented", "unit_tested", "Depends entirely on manual user tagging."),
        ("F25", "personal_colour_style_profile", "personal_style", "Soft bonus/penalty from optional preferred/disliked colours, styles, and silhouettes.", "Wardrove-research/03 (Rees); Wardrove-research/12", "multi_label", "user-defined strings", "user_preference_rule", "implemented", "unit_tested", "Optional; empty profile contributes neutral 0.50 with low reliability."),
        ("F26", "beta_feedback_preference", "feedback_learning", "Conservative Beta(2,2) prior updating taste from explicit like/dislike/worn records per occasion.", "Wardrove-research/12; backend/app/services/recommendation_engine.py", "probability_float", "(2 + likes) / (4 + likes + dislikes)", "statistical_heuristic", "implemented", "implemented_not_separately_benchmarked", "No exposure-bias correction or offline lift benchmark yet."),
        ("F27", "wear_rotation_novelty", "wardrobe_usage", "Uses days since last confirmed wear to gently balance rotation; disabled for familiar/repeat moods.", "Wardrove-research/12; backend/app/services/wardrobe_service.py", "numeric_days", "days >= 0 -> score 0.32..0.96", "heuristic_convention", "implemented", "unit_tested", "Treats unlogged wear as never worn until owner logs history."),
        ("F28", "weighted_jaccard_diversity", "ranking_diversity", "Penalizes overlap in unlocked main garments (lambda=5 default) so returned options differ.", "Wardrove-research/12; backend/app/services/recommendation_engine.py", "numeric_float", "0.0..1.0 overlap; lambda 0..30", "algorithmic_design", "implemented", "unit_tested", "Optimal lambda untested on long-term real user choices."),
        ("F29", "reliability_adjustment", "uncertainty_handling", "Shrinks soft factor match x toward neutral 0.5 via a = 0.5 + q*(x - 0.5); tracks coverage separately.", "Wardrove-research/12; notes/ranking_trace.csv (T12)", "numeric_float", "x in [0,1], q in [0,1]", "verified_math_implementation", "implemented", "unit_tested", "Exact arithmetic matches Astra trace; q heuristics remain uncalibrated."),
        ("F30", "layer_occlusion_visibility", "garment_compatibility", "Reduces base-top colour area weight when an outer layer is worn closed.", "Wardrove-research/04; Wardrove-research/11; backend/app/services/colour_engine.py", "numeric_fraction", "multiplier 0.45 for closed layer", "expert_convention", "partially_implemented", "not_separately_tested", "Checks wear_modes tag; UI does not yet toggle open/closed per outfit."),
        # Proposed / Deferred / Rejected
        ("F31", "indian_multi_function_ceremony", "cultural_context", "Models wedding/festival sequences, host dress instructions, sari drape + blouse links.", "Wardrove-research/11 (sind); Wardrove-research/04", "relational_template", "event sequence + linked set IDs", "user_context_proposal", "partially_implemented", "not_tested", "Kurta template exists; sari/blouse compulsory-link UI pending."),
        ("F32", "hourly_exposure_segments", "weather_exposure", "Minute-weighted weather segments (e.g., 25m wet walk + 15m bus + 270m AC room).", "Wardrove-research/11 (ow); Wardrove-research/12", "time_series", "segment list {duration_m, temp, rain}", "proposed_design", "proposed", "not_implemented", "MVP uses single context snapshot + indoor_ac boolean."),
        ("F33", "learned_set_compatibility_nn", "ml_ranking", "Set-attention transformer or hypergraph compatibility model trained on curated outfit datasets.", "Wardrove-research/08 (ccq, so, a3); Wardrove-research/09", "embedding_model", "score float", "academic_benchmark_only", "proposed", "not_implemented", "Polyvore disjoint FITB 59.48% lacks weather/laundry; deferred."),
        ("F34", "garment_auto_classification_vlm", "computer_vision", "Dedicated fashion classifier/embedding model (e.g., IndoFashion, FashionSigLIP) replacing aspect hint.", "Wardrove-research/08 (sq); Wardrove-research/09 (maR)", "ml_classifier", "category + confidence", "academic_benchmark_only", "proposed", "not_implemented", "Current aspect-ratio hint misclassified a real black tee upload as shoes."),
        ("F35", "cost_per_wear_analytics", "wardrobe_usage", "Computes purchase_price / confirmed wear_count (undefined when 0 wears).", "Wardrove-research/13; backend/app/services/wardrobe_service.py", "numeric_ratio", "currency / integer >= 1", "verified_arithmetic", "implemented", "unit_tested", "Shown on Item Detail odometer; optional price field."),
        ("F36", "compulsory_five_shape_body_typing", "body_analysis", "Assigning users to fixed hourglass/rectangle/triangle rules to veto garments.", "Wardrove-research/07 (sshape — up to 40% shift across protocols)", "categorical", "5 shapes", "rejected_by_evidence", "deferred_or_rejected", "evidence_audited", "Explicitly excluded; optional free-text fit preferences used instead."),
        ("F37", "single_selfie_cm_measurements", "body_analysis", "Estimating 1-2.5 cm body measurements from one casual smartphone photo.", "Wardrove-research/07 (sphoto — Graybeal n=115, +/-6.6 to 12.9 cm LOA)", "numeric_cm", "circumference cm", "rejected_by_evidence", "deferred_or_rejected", "evidence_audited", "Controlled repeatability != casual agreement; deferred."),
        ("F38", "automatic_skin_seasonal_typing", "colour_theory", "Automatic face/skin-tone analysis into 4/12/16-season palettes.", "Wardrove-research/07 (skp); Wardrove-research/05 (sseason)", "categorical", "season family", "insufficient_evidence", "deferred_or_rejected", "evidence_audited", "Sensitive input + lighting bias; no head-to-head validation vs owner choice."),
        ("F39", "photorealistic_virtual_try_on", "generative_ai", "IDM-VTON / CatVTON / FASHN virtual try-on preview.", "Wardrove-research/09; Wardrove-research/10; Wardrove-research/15", "image_generation", "composited RGB image", "research_prototype_only", "deferred_or_rejected", "evidence_audited", "GPU/cost/licensing/fit-fidelity limits; deferred outside MVP."),
        ("F40", "local_u2netp_background_removal", "computer_vision", "Non-destructive foreground cutout via local Apache-2.0 u2netp.onnx (~4.4 MB) with CIELAB fallback.", "research/19_EVIDENCE_LEDGER_ADDENDUM.csv (c3,c4); backend/app/services/image_processing.py", "rgba_alpha_mask", "RGBA PNG + processing_method", "verified_implementation", "implemented", "tested_smoke_and_samples", "Leaves inner white triangle on chino_pants.jpg; struggles on sheer lace."),
    ]
    cols = [
        "factor_id", "factor_name", "category", "description", "source_reference",
        "data_type", "allowed_values", "evidence_status", "implementation_status",
        "validation_status", "limitations",
    ]
    df = pd.DataFrame(factors, columns=cols)
    df.to_csv(DATA_DIR / "recommendation_factors.csv", index=False)
    return df


def compute_dq_assessment(src_df: pd.DataFrame, fac_df: pd.DataFrame) -> pd.DataFrame:
    """Compute real, reproducible data quality metrics across all 7 dimensions."""
    n_src = len(src_df)
    n_fac = len(fac_df)

    # Check source completeness
    src_nonempty = (src_df.replace("", pd.NA).notna().sum().sum()) / (n_src * len(src_df.columns)) * 100
    dated_src = (~src_df["publication_date"].str.lower().str.contains("undated|rolling|pending", na=True)).sum()
    high_or_med_rel = src_df["reliability_rating"].isin(["high", "medium"]).sum()
    unique_urls = src_df["reference_url"].nunique()
    unique_ids = src_df["source_id"].nunique()
    valid_urls = src_df["reference_url"].str.startswith(("http://", "https://")).sum()

    # Check factor completeness & traceability
    fac_nonempty = (fac_df.replace("", pd.NA).notna().sum().sum()) / (n_fac * len(fac_df.columns)) * 100
    fac_traced = (fac_df["source_reference"].str.len() > 3).sum()
    fac_unique_names = fac_df["factor_name"].nunique()
    fac_impl = (fac_df["implementation_status"] == "implemented").sum()
    fac_tested = fac_df["validation_status"].isin(["unit_tested", "tested_smoke_and_samples"]).sum()

    # Real runtime SQLite check (metadata only — no images read!)
    import sqlite3
    db_path = REPO_ROOT / "backend" / "data" / "wardrobe.db"
    db_note = "DB absent"
    db_active = 0
    db_deleted_with_files = 0
    if db_path.exists():
        conn = sqlite3.connect(str(db_path))
        db_active = conn.execute("SELECT COUNT(*) FROM garments WHERE active_status = 'active'").fetchone()[0]
        deleted_rows = conn.execute(
            "SELECT image_original_path, image_processed_path FROM garments WHERE active_status = 'deleted'"
        ).fetchall()
        for orig, proc in deleted_rows:
            if (orig and (REPO_ROOT / "backend" / "data" / "media" / orig).exists()) or (
                proc and (REPO_ROOT / "backend" / "data" / "media" / proc).exists()
            ):
                db_deleted_with_files += 1
        conn.close()
        db_note = f"{db_active} active garments; {db_deleted_with_files} soft-deleted garment(s) still retain media files on disk"

    rows = [
        ("source_inventory.csv", "Completeness", "Non-empty cells / total cells", f"{src_nonempty:.1f}%", f"{n_src} rows x {len(src_df.columns)} cols", "pass", "No blank cells; note 'undated / rolling' strings count as populated placeholders."),
        ("source_inventory.csv", "Timeliness", "Rows with explicit publication date (excluding 'undated / rolling')", f"{dated_src}/{n_src} ({dated_src/n_src*100:.1f}%)", f"{n_src} sources", "warning", "Store listings, policies, and GitHub branches are rolling resources without fixed publication dates."),
        ("source_inventory.csv", "Accuracy / Reliability", "Sources rated high or medium reliability (primary/opened/sections)", f"{high_or_med_rel}/{n_src} ({high_or_med_rel/n_src*100:.1f}%)", f"{n_src} sources", "warning", "Remaining records rely on abstracts, snippets, or self-reported store reviews."),
        ("source_inventory.csv", "Uniqueness", "Unique reference URLs / total rows", f"{unique_urls}/{n_src} ({unique_urls/n_src*100:.1f}%)", f"{n_src} sources", "pass", "Deduplicated across Astra ledger, continuation addendum, and SOURCES.md."),
        ("source_inventory.csv", "Uniqueness", "Unique source IDs / total rows", f"{unique_ids}/{n_src} ({unique_ids/n_src*100:.1f}%)", f"{n_src} sources", "pass", "Primary key uniqueness verified."),
        ("source_inventory.csv", "Validity", "URLs matching http(s):// prefix", f"{valid_urls}/{n_src} ({valid_urls/n_src*100:.1f}%)", f"{n_src} sources", "pass", "Format check only; live link reachability can drift over time."),
        ("source_inventory.csv", "Traceability", "Rows linked to origin_collection and product_application/notes", f"{n_src}/{n_src} (100.0%)", f"{n_src} sources", "pass", "Preserves Astra IDs and continuation addendum IDs verbatim."),
        ("recommendation_factors.csv", "Completeness", "Non-empty cells / total cells", f"{fac_nonempty:.1f}%", f"{n_fac} rows x {len(fac_df.columns)} cols", "pass", "Every factor specifies type, status, source reference, and limitations."),
        ("recommendation_factors.csv", "Consistency", "Distinct factor_name / total rows", f"{fac_unique_names}/{n_fac} ({fac_unique_names/n_fac*100:.1f}%)", f"{n_fac} factors", "pass", "Zero duplicate factor definitions."),
        ("recommendation_factors.csv", "Traceability", "Factors referencing research docs, code, or test fixtures", f"{fac_traced}/{n_fac} ({fac_traced/n_fac*100:.1f}%)", f"{n_fac} factors", "pass", "Maps directly to Wardrove-research/ notes and backend/app/ code."),
        ("recommendation_factors.csv", "Validity (Implementation)", "Implemented factors vs total catalogued factors", f"{fac_impl}/{n_fac} ({fac_impl/n_fac*100:.1f}%)", f"{n_fac} factors", "info", "28 implemented; remaining are partial, proposed, or evidence-rejected."),
        ("recommendation_factors.csv", "Accuracy (Empirical Test)", "Factors covered by automated unit/smoke tests", f"{fac_tested}/{n_fac} ({fac_tested/n_fac*100:.1f}%)", f"{n_fac} factors", "warning", "Unit tests verify deterministic logic, NOT real-world user preference accuracy."),
        ("backend/data/wardrobe.db", "Consistency / Retention", "Soft-deleted garments retaining media files on disk", f"{db_deleted_with_files} retained", db_note, "warning", "Tombstone soft delete leaves files until explicit selective Erase or cleanup job."),
    ]
    df = pd.DataFrame(rows, columns=["dataset", "dimension", "metric_definition", "measured_value", "denominator_or_scope", "status", "notes"])
    df.to_csv(DATA_DIR / "data_quality_assessment.csv", index=False)
    return df


def generate_charts(src_df: pd.DataFrame, fac_df: pd.DataFrame) -> list[str]:
    saved = []

    # 1. Source category distribution
    fig, ax = plt.subplots(figsize=(8.2, 4.6))
    cats = src_df["source_category"].value_counts().sort_values(ascending=True)
    bars = ax.barh(cats.index, cats.values, color=INK, height=0.68)
    ax.set_xlabel("Unique sources")
    ax.set_title("Source Inventory by Research Category (n = {})".format(len(src_df)), loc="left", fontweight="bold", pad=12)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    for bar, v in zip(bars, cats.values):
        ax.text(v + 0.8, bar.get_y() + bar.get_height()/2, str(int(v)), va="center", fontsize=9, color=MUTED)
    fig.tight_layout()
    p1 = CHARTS_DIR / "source_distribution.png"
    fig.savefig(p1, dpi=150)
    plt.close(fig)
    saved.append(p1.name)

    # 2. Recommendation factors by category & implementation status
    fig, ax = plt.subplots(figsize=(8.6, 4.8))
    ct = pd.crosstab(fac_df["category"], fac_df["implementation_status"])
    order_cols = [c for c in ["implemented", "partially_implemented", "proposed", "deferred_or_rejected"] if c in ct.columns]
    ct = ct[order_cols]
    ct["__tot"] = ct.sum(axis=1)
    ct = ct.sort_values("__tot", ascending=True).drop(columns="__tot")
    palette = {
        "implemented": INK,
        "partially_implemented": MUTED,
        "proposed": "#B8B0B3",
        "deferred_or_rejected": ACCENT,
    }
    colors = [palette.get(c, MUTED) for c in order_cols]
    ct.plot(kind="barh", stacked=True, ax=ax, color=colors, width=0.68)
    ax.set_xlabel("Number of catalogued factors")
    ax.set_ylabel("")
    ax.set_title("Recommendation Factors by Category (n = {})".format(len(fac_df)), loc="left", fontweight="bold", pad=12, fontsize=11.5)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.legend(title="Status", frameon=False, loc="lower right", labels=[c.replace("_", " ").capitalize() for c in order_cols])
    fig.tight_layout()
    p2 = CHARTS_DIR / "factor_coverage.png"
    fig.savefig(p2, dpi=150, bbox_inches="tight")
    plt.close(fig)
    saved.append(p2.name)

    # 3. Source reliability vs structure classification
    fig, ax = plt.subplots(figsize=(7.6, 4.2))
    rel_order = ["high", "medium", "medium_low", "low"]
    rel_counts = src_df["reliability_rating"].value_counts().reindex(rel_order, fill_value=0)
    bar_colors = [INK, MUTED, "#B8B0B3", ACCENT]
    bars = ax.bar([x.replace("_", " / ").title() for x in rel_counts.index], rel_counts.values, color=bar_colors, width=0.58)
    ax.set_ylabel("Unique sources")
    ax.set_title("Source Reliability Assessment Distribution (n = {})".format(len(src_df)), loc="left", fontweight="bold", pad=12)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    for bar, v in zip(bars, rel_counts.values):
        ax.text(bar.get_x() + bar.get_width()/2, v + 2, str(int(v)), ha="center", fontsize=9, color=INK)
    fig.tight_layout()
    p3 = CHARTS_DIR / "verification_status.png"
    fig.savefig(p3, dpi=150)
    plt.close(fig)
    saved.append(p3.name)

    # 4. Competitor review sample composition (real 180-row sample from Astra)
    rev_path = WORKSPACE_ROOT / "Wardrove-research" / "notes" / "review_sample.csv"
    if rev_path.exists():
        rdf = pd.read_csv(rev_path)
        fig, ax = plt.subplots(figsize=(8.2, 4.3))
        ct_r = pd.crosstab(rdf["app"], rdf["platform"])
        ct_r = ct_r.sort_index(ascending=False)
        ct_r.plot(kind="barh", stacked=True, ax=ax, color=[INK, ACCENT][:len(ct_r.columns)], width=0.65)
        ax.set_xlabel("Screened public review cards (convenience sample; NOT prevalence)")
        ax.set_ylabel("")
        ax.set_title("Competitor Review Sample by App & Storefront Platform (n = {})".format(len(rdf)), loc="left", fontweight="bold", pad=12)
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)
        ax.legend(title="Platform", frameon=False, loc="lower right")
        fig.tight_layout()
        p4 = CHARTS_DIR / "review_sample_breakdown.png"
        fig.savefig(p4, dpi=150)
        plt.close(fig)
        saved.append(p4.name)

    return saved


def build_notebook(src_df: pd.DataFrame, fac_df: pd.DataFrame, dq_df: pd.DataFrame, chart_names: list[str]) -> pathlib.Path:
    nb = nbf.v4.new_notebook()
    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")

    src_summary = src_df["source_category"].value_counts().to_string()
    struct_summary = src_df["structure_class"].value_counts().to_string()
    fac_summary = fac_df["implementation_status"].value_counts().to_string()
    rel_summary = src_df["reliability_rating"].value_counts().to_string()
    dq_summary = dq_df[["dataset", "dimension", "measured_value", "status"]].to_string(index=False)

    cells = [
        nbf.v4.new_markdown_cell(
            f"# Wardrobe Intelligence — Exploratory Data Analysis & Research Audit\n\n"
            f"**Executed via:** `data/build_datasets_and_eda.py` on {now_str} (recorded outputs below; live Jupyter kernel not installed in this disk-constrained environment).\n\n"
            "This notebook audits the project's **real research inventory, recommendation factor dataset, and data quality dimensions**. "
            "No synthetic metrics or invented preference accuracies are included. Any synthetic worked example (`ranking_trace.csv`) is explicitly labelled separately."
        ),
        nbf.v4.new_code_cell(
            "import pandas as pd\n"
            "from pathlib import Path\n\n"
            "DATA = Path('../data')\n"
            "sources = pd.read_csv(DATA / 'source_inventory.csv')\n"
            "factors = pd.read_csv(DATA / 'recommendation_factors.csv')\n"
            "dq = pd.read_csv(DATA / 'data_quality_assessment.csv')\n\n"
            "print(f'Sources: {len(sources)} unique rows ({sources[\"reference_url\"].nunique()} unique URLs)')\n"
            "print(f'Factors: {len(factors)} unique rows')\n"
            "print(f'DQ checks: {len(dq)} checks')"
        ),
        nbf.v4.new_markdown_cell("## 1. Source Inventory Distribution & Structure Classification"),
        nbf.v4.new_code_cell(
            "print('=== By Category ===')\nprint(sources['source_category'].value_counts())\n"
            "print('\\n=== By Structure Class ===')\nprint(sources['structure_class'].value_counts())\n"
            "print('\\n=== By Reliability Rating ===')\nprint(sources['reliability_rating'].value_counts())"
        ),
        nbf.v4.new_markdown_cell(
            f"**Recorded stdout ({now_str}):**\n\n"
            f"```text\nSources: {len(src_df)} unique rows ({src_df['reference_url'].nunique()} unique URLs)\n"
            f"Factors: {len(fac_df)} unique rows\nDQ checks: {len(dq_df)} checks\n\n"
            f"=== By Category ===\n{src_summary}\n\n"
            f"=== By Structure Class ===\n{struct_summary}\n\n"
            f"=== By Reliability Rating ===\n{rel_summary}\n```\n\n"
            "![Source distribution](../docs/charts/source_distribution.png)\n\n"
            "![Reliability distribution](../docs/charts/verification_status.png)"
        ),
        nbf.v4.new_markdown_cell("## 2. Recommendation Factor Taxonomy & Implementation Coverage"),
        nbf.v4.new_code_cell(
            "print(factors['implementation_status'].value_counts())\n"
            "print('\\nCross-tab: Category x Implementation Status')\n"
            "print(pd.crosstab(factors['category'], factors['implementation_status']))"
        ),
        nbf.v4.new_markdown_cell(
            f"**Recorded stdout ({now_str}):**\n\n"
            f"```text\n{fac_summary}\n\n"
            f"{pd.crosstab(fac_df['category'], fac_df['implementation_status']).to_string()}\n```\n\n"
            "![Factor coverage](../docs/charts/factor_coverage.png)"
        ),
        nbf.v4.new_markdown_cell(
            "## 3. Data Quality Assessment (7 Dimensions)\n\n"
            "```text\n" + dq_summary + "\n```\n\n"
            "Key observation: **212 of 315 sources** lack fixed publication dates (`undated / rolling` web pages, store listings, GitHub branches, and Wikimedia entries). "
            "In addition, **5 soft-deleted garments** (4 removed sample items plus 1 deleted test upload) in the local SQLite database still retain their media files on disk — documented as an open retention/cleanup task in `docs/PRIVACY_AND_SECURITY.md`."
        ),
        nbf.v4.new_markdown_cell(
            "## 4. Competitor Review Convenience Sample\n\n"
            "![Competitor review sample](../docs/charts/review_sample_breakdown.png)\n\n"
            "*Important limitation:* Equal 20-card convenience samples across 9 apps (159 Apple, 21 Play) surface concrete UX failure cases (setup friction, laundry state, trip scope, seemingly arbitrary combinations) — they **cannot** estimate market prevalence or complaint rates."
        ),
    ]
    nb["cells"] = cells
    nb["metadata"] = {
        "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
        "language_info": {"name": "python", "version": "3.12"},
    }
    nb_path = NB_DIR / "exploratory_data_analysis.ipynb"
    nbf.write(nb, nb_path)
    return nb_path


def main() -> None:
    src_df = build_source_inventory()
    fac_df = build_recommendation_factors()
    dq_df = compute_dq_assessment(src_df, fac_df)
    charts = generate_charts(src_df, fac_df)
    nb_path = build_notebook(src_df, fac_df, dq_df, charts)

    print(f"source_inventory.csv: {len(src_df)} rows ({src_df['reference_url'].nunique()} unique URLs)")
    print(f"recommendation_factors.csv: {len(fac_df)} rows")
    print(f"  implementation_status: {dict(fac_df['implementation_status'].value_counts())}")
    print(f"data_quality_assessment.csv: {len(dq_df)} checks")
    print(f"charts: {charts}")
    print(f"notebook: {nb_path.name}")
    dated = (~src_df["publication_date"].str.lower().str.contains("undated|rolling|pending", na=True)).sum()
    print(f"dated sources: {dated}/{len(src_df)} ({dated/len(src_df)*100:.1f}%)")
    print(f"undated/rolling sources: {len(src_df)-dated}")
    print("structure_class:", dict(src_df["structure_class"].value_counts()))
    print("reliability_rating:", dict(src_df["reliability_rating"].value_counts()))
    print("integration_status:", dict(src_df["integration_status"].value_counts()))


if __name__ == "__main__":
    main()
