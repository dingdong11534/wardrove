# Data Quality Report

**Generated from:** `data/build_datasets_and_eda.py` → [`data/data_quality_assessment.csv`](../data/data_quality_assessment.csv)
**Analysis Date:** 2026-12-23
**Companion Notebook:** [`notebooks/exploratory_data_analysis.ipynb`](../notebooks/exploratory_data_analysis.ipynb)

## 1. Summary Findings Across 7 Quality Dimensions

| Dimension | Dataset | Measured Value | Status | Key Observation |
|---|---|---|---|---|
| **Completeness** | `source_inventory.csv` | **100.0%** non-empty cells (`315 × 19`) | Pass | Zero blank fields; note `"undated / rolling"` placeholders count as populated strings. |
| **Completeness** | `recommendation_factors.csv` | **100.0%** non-empty cells (`40 × 11`) | Pass | Every factor carries type, evidence/impl/validation status, source, and limitations. |
| **Timeliness** | `source_inventory.csv` | **103 / 315 (32.7%)** explicitly dated | Warning | 212 records are rolling sources (app listings, privacy policies, GitHub branches, Wikimedia pages) whose content can drift after `2026-12-23`. |
| **Accuracy / Reliability** | `source_inventory.csv` | **165 / 315 (52.4%)** rated `high` or `medium` | Warning | 149 records rely on abstracts, indexed excerpts, search snippets, or self-reported store reviews (`medium_low`), and 1 (`c4`) is pending checksum note update (`low`). |
| **Accuracy (Empirical Test)** | `recommendation_factors.csv` | **25 / 40 (62.5%)** unit/smoke tested | Warning | Unit tests validate deterministic code invariants, **not** human styling preference accuracy. |
| **Consistency** | `recommendation_factors.csv` | **40 / 40 (100.0%)** distinct `factor_name` | Pass | Zero duplicate factor rows. |
| **Consistency / Retention** | `backend/data/wardrobe.db` | **5** soft-deleted garments retain media files on disk | Warning | `DELETE /api/garments/{id}` writes a tombstone without purging `originals/`/`processed/`/`thumbnails/` (4 removed sample items + 1 deleted test upload). Explicit selective erase handles cleanup. |
| **Uniqueness** | `source_inventory.csv` | **315 / 315 (100.0%)** unique URLs & IDs | Pass | Deduplicated across Astra ledger, continuation addendum, and `SOURCES.md`. |
| **Validity** | `source_inventory.csv` | **315 / 315 (100.0%)** match `http(s)://` | Pass | Syntax verified; continuous link rot monitoring not configured. |
| **Traceability** | Both CSVs | **100.0%** linked to upstream collection / code | Pass | Preserves original Astra IDs and code references verbatim. |

*(Run `python data/build_datasets_and_eda.py` to refresh exact counts as research grows.)*

## 2. Visual Overview

![Source distribution](charts/source_distribution.png)

![Reliability distribution](charts/verification_status.png)

![Factor coverage](charts/factor_coverage.png)

![Competitor review sample](charts/review_sample_breakdown.png)

## 3. Real Runtime Data Quality Observations (From Local Prototype Testing)

1. **Category Misclassification (`g_27de93b5d4e3`):** A deleted test upload labelled `"Black tee"` was auto-classified as `shoes` by `classifier.py`'s aspect-ratio heuristic (`h/w <= 0.62`). This real defect confirms why auto-estimated attributes carry low confidence (`0.22–0.28`) and must be editable by the owner.
2. **Sample Photo Cutout Defect (Closed):** During visual QA of the initial 13 Wikimedia Commons sample photos, 4 were unrelated or broken (`Knit Sweater` returned a band, `Traditional Kurta` a line of 9 men, `Tailored Blazer` dropped the jacket, `Leather Jacket` showed a cropped chin). All 4 were removed and replaced with 2 verified standalone photos (`Classic Blue Jeans`, `White Flat-Lay T-Shirt`) for 11 clean items.
3. **Background Removal Residual (`chino_pants.jpg`):** `u2netp.onnx` (4.4 MB) keeps the enclosed white background triangle between the trouser legs as foreground — visibly obvious in dark mode.
4. **Dominant Colour Shadow Bias (`Lake Blue Loafers`):** Dark interior shoe shadow skewed initial CIELAB clustering to `black` instead of `navy`; corrected manually via `PATCH /api/garments/{id}` (now stored as `user_confirmed`).
5. **Legacy Sample Orphans:** Two earlier saved outfits reference the removed flat-sprite demo items (`Indigo Cotton Kurta + Navy Wide Trousers...`) and accurately display `Missing piece:` labels in Planner — demonstrating the missing-piece preservation feature in practice.

## 4. Methodology & Limitations

- Every metric in `data_quality_assessment.csv` is computed directly via Pandas/SQLite from files in this workspace (zero synthetic padding).
- Reliability ratings reflect **access depth**, not formal peer-review scoring or journal impact factor.
- The 180-review competitor dataset is a **convenience sample** (equal 20-card caps per app, 159 Apple / 21 Play) and cannot estimate complaint prevalence.
- Runtime DB checks inspect **metadata columns only**; no personal image pixels are read or exported into the repository.
