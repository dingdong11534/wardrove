# Recommendation Engine Specification

**Implementation:** `backend/app/services/recommendation_engine.py` (1,165 lines) & `backend/app/services/colour_engine.py` (744 lines)
**Runtime LLM Dependency:** **None.** Every ranking, explanation, compromise, and gap message is produced deterministically from database state and explicit code rules.

## 1. Pipeline Diagram

```mermaid
flowchart TD
    CTX["Request Context\noccasion, weather, temp C, indoor AC,\nclosed footwear, locks, exclusions, vibe"] --> LOAD["Load Active Garments\n+ Dated State Events + Profile\n+ Scoring Weights + Feedback Priors"]
    LOAD --> GEN["Template Expansion\nseparates | kurta_set | one_piece | active"]
    GEN --> HARD{"Hard Constraints\n(pass / fail / unknown)"}
    HARD -->|"Fail (availability, lock, exclusion,\nclosed shoe, formality floor, ban)"| REJ["Counted in rejected_summary\n(never silently relaxed)"]
    HARD -->|"Pass (or unknown flagged check-first)"| SCORE["Soft Factor Evaluation\noccasion | exposure | comfort\ncomposition | taste | rotation"]
    SCORE --> REL["Reliability Adjustment\na = 0.5 + q * (x - 0.5)\nS = sum(w_j * a_j)\nCoverage = sum(w_j * q_j) / 100"]
    REL --> DIV["Greedy Diversity Selection\nS - lambda * max_weighted_Jaccard\n(unlocked IDs, default lambda=5)"]
    DIV --> OUT["Up to max_results Outfits\nGrounded summary, colour strip,\ncompromises, score breakdown"]
    REJ -.->|"If 0 passing outfits"| GAP["Wardrobe-Gap Intelligence\ntemp wash blocker vs missing role\n+ best partial + nearest alt"]
```

## 2. Inputs & Outputs

- **Input (`OutfitContext`):** `occasion`, `time_of_day`, `season`, `weather`, `temperature_c`, `indoor_ac`, `activity`, `formality_target`, `require_closed_footwear`, `strict_formality`, `vibe`, `preferred_style`, `comfort_priority`, `template_preference`, `locked_garment_ids`, `excluded_garment_ids`, `max_results` (1–5), `weight_preset`, `target_date`, `include_optional_layer`.
- **Output:** `outfits[]` (garments, `score_total`, `evidence_coverage`, `score_breakdown`, `checks[]`, `compromises[]`, `diversity_penalty`, `comparison_note`, `explanation`), `rejected_summary`, `total_candidates_checked`, `total_feasible`, `locked_issues`, `gap_analysis`, and `disclaimer`.

## 3. Hard Constraints vs Soft Factors

**Hard constraints** reject invalid combinations without silently relaxing rules:
1. Locked garments must appear; missing/unavailable locks return `locked_conflict`.
2. Excluded garments are removed.
3. Garment effective state at `target_date` must be `ready` (excludes `washing`, `drying`, `repair`, `packed`, `lent`, `misplaced`, `reserved`).
4. `require_closed_footwear` rejects open footwear (`is_closed_footwear=False`) and flags `None` as `unknown` (`check required item`).
5. `strict_formality` enforces `OCCASION_FORMALITY_DEFAULT` floor (e.g., `office: 3`, `interview: 4`).
6. Explicit `disliked_combinations` pairs from `user_profile` veto matches.

**Soft factors (default weights summing to 100, editable in Profile / configurable via presets):**

| Factor | Default | `wet_commute` | `dry_social` | `interview` | `gym` | `travel` |
|---|---:|---:|---:|---:|---:|---:|
| `occasion` | 25 | 25 | 25 | 35 | 20 | 15 |
| `exposure` | 25 | 30 | 10 | 15 | 25 | 25 |
| `comfort` | 15 | 15 | 15 | 15 | 35 | 30 |
| `composition` | 20 | 15 | 25 | 20 | 5 | 15 |
| `taste` | 10 | 10 | 15 | 10 | 10 | 10 |
| `rotation` | 5 | 5 | 10 | 5 | 5 | 5 |

*(All weights are transparent personal hypotheses, NOT scientifically validated constants.)*

## 4. Perceptual Colour Analysis (`colour_engine.py`)

- Converts sRGB → linear RGB → CIE XYZ (D65) → CIELAB → CIELCh.
- Groups similar visible swatches using exact **CIEDE2000 (ΔE00)**.
- Suppresses unstable hue angles below `NEUTRAL_CHROMA_THRESHOLD = 10.0`.
- Wraps circular hue distance properly: `min(|h1 - h2|, 360 - |h1 - h2|)`.
- Accounts for `color_secondary` and reduces base-top visible weight (`×0.45`) when a closed layer is present.
- Classifies palette geometry (`neutral_monochrome`, `neutral_anchored`, `analogous`, `complementary`, `two_hue_contrast`, `triadic`, `split_complementary`, `multi_hue_accent`, `high_complexity_multi_hue`).
- Labels PCCS-inspired tones as **approximate** (not official JCRI chip codes).

## 5. Diversity, Feedback & Gap Diagnosis

- **Diversity:** Weighted Jaccard overlap over *unlocked* physical garment IDs (top/bottom `0.9`, one-piece `1.0`, footwear `0.65`, layer `0.45`, dupatta `0.35`, accessory `0.2`), penalized by `diversity_lambda` (default `5.0`).
- **Feedback Learning:** Active (non-undone) `outfit_feedback` records feed a conservative `Beta(2,2)` prior `(2 + likes) / (4 + likes + dislikes)` per garment/occasion, plus signed thermal adjustments (`too_warm` / `too_cold`). `skip` updates nothing.
- **Wardrobe-Gap Intelligence:** When 0 complete outfits pass, distinguishes `empty_wardrobe`, `locked_conflict`, `temporary_unavailable` (laundry/repair — **suppresses shopping suggestions!**), `partial_or_blocked`, and `incomplete_wardrobe`, returning the best partial look and nearest alternative with trade-offs.

## 6. Fallback & Error Handling

- Missing optional attributes reduce reliability `q` instead of crashing or skewing denominators.
- Missing `u2netp.onnx` or poor neural mask triggers automatic classical CIELAB border-connected fallback, and finally `original-fallback`.
- Backend unreachable returns typed `ApiError(isOffline=true)` so every UI screen displays an explicit offline state with retry.

## 7. Known Limitations & Planned Improvements

- No hourly duration-weighted weather segments yet (single snapshot + `indoor_ac` boolean).
- No open/closed wear-mode toggle per outfit in UI yet.
- Candidate fan-out caps per role (`14` tops, `12` bottoms, `8` footwear) keep large wardrobes fast while always preserving locked items; exhaustive search is guaranteed on small closets.
- Scoring weights and colour-harmony scores have not yet been empirically tuned against owner logs.
