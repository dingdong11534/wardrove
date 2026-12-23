# Data Strategy — Research-to-Recommendation Pipeline

**Purpose:** Document how unstructured research, user-supplied photographs, structured wardrobe metadata, and explicit feedback move reliably into explainable outfit recommendations — and how data quality is checked at every stage.

## 1. End-to-End Information Lifecycle

```mermaid
flowchart LR
    R["1. Discovery & Collection\n315 sources (academic, repos,\nlicences, reviews, media)"] --> E["2. Extraction & Structuring\nsource_inventory.csv\nrecommendation_factors.csv"]
    E --> V["3. Verification & Audit\nPrimary source check, license\nscreening, conflict register"]
    V --> T["4. Feature & Schema Design\nSQLite schema, Lab/LCh transforms,\nprovenance precedence"]
    T --> REC["5. Recommendation Logic\nHard constraints + reliability-\nadjusted scoring + gaps"]
    REC --> EV["6. Evaluation & Feedback\npytest invariants, EDA notebook,\n21-day personal trial (pending)"]
    EV -->|"Owner corrections &\nnew evidence"| T
```

## 2. Source Classification Strategy

The project deliberately handles **three distinct data classes** (quantified in [`data/source_inventory.csv`](../data/source_inventory.csv)):

| Structure Class | Count | Examples | Storage & Validation Strategy |
|---|---:|---|---|
| **Unstructured text** | 190 | Academic papers, privacy policies, DPDP Gazette PDFs, book TOCs, screened app review text | Preserved as citations/IDs with verification tier (`Opened`, `Paper sections`, `Abstract`, `Indexed excerpt`). Never treated as executable ground truth without review. |
| **Semi-structured** | 114 | GitHub source files, model cards, app store listings, provider pricing tables, JSON/CSV schemas | Normalized into typed CSV/SQLite columns with explicit units, storefront labels, and retrieval dates. |
| **Unstructured media** | 11 | Sample garment photos (Wikimedia Commons CC/PD) + owner uploads (kept private, gitignored) | Non-destructive original preservation + EXIF-stripped RGBA PNG derivatives + measured CIELAB palette metadata. |

## 3. Core Data Strategy Principles

1. **Separate observed facts from inferred guesses:** Every auto-extracted garment attribute stores `source='auto_estimated'` and a heuristic confidence. Owner edits store `source='user_confirmed'` and override predictions permanently — even after image reprocessing.
2. **Distinguish researched, implemented, and proposed data:** `recommendation_factors.csv` explicitly tracks `evidence_status`, `implementation_status`, and `validation_status` separately. A cited paper does not count as an implemented feature, and an implemented rule does not count as scientifically validated.
3. **Never manufacture missing data:** Missing garment fields reduce evidence reliability (`q < 1`), pulling factor contribution smoothly toward neutral `0.5` rather than dropping dimensions from the denominator or inventing tags. Missing weather stays manual. Missing shoes produce a partial outfit, never a fabricated item.
4. **Minimize sensitive personal data by design:** Default operation collects zero face photos, zero body scans, zero precise GPS, and zero mandatory body-shape labels. This reduces both privacy risk and measurement error (informed by Graybeal et al. smartphone agreement limits).
5. **Prevent silent destructive cascades:** Soft-deleting garments uses tombstones and marks affected outfits with `is_missing = 1` + `missing_label` instead of wiping historical outfit records. Selective erasure previews exact erase/keep DB counts before execution.
6. **Separate runtime dependencies from research/analysis:** Production backend runs lean (`requirements.txt`: 9 packages, zero PyTorch). EDA dependencies (`pandas`, `matplotlib`, `nbformat`) live in `requirements-analysis.txt`.

## 4. Data Source Acquisition vs Integration Gaps

Out of **315 unique sources** in `data/source_inventory.csv`:
- **2** are directly integrated runtime dependencies (`U-2-Net` / `u2netp.onnx` Apache-2.0 asset).
- **2** are standards/formulas directly implemented in code (`CSS Color 4` conversions and `CIE CIEDE2000`).
- **11** are locally stored, visually verified Wikimedia Commons sample garment photographs (`is_sample=true`).
- **6** inform conceptual vocabularies (`JCRI` PCCS, `Seigensha` Wada editions) without claiming official calibrated chip data.
- **294** remain **investigated informational / benchmark / legal reference** records (not bundled into runtime).

## 5. Planned Data Strategy Enhancements

- Execute the 21-day personal trial (`notes/personal_trial.csv` in parent archive) to replace heuristic weight assumptions with real wear/time/swap observations.
- Collect a structured, consented garment-cutout evaluation set (white-on-white, dark-on-dark, sheer dupattas, embroidery) to benchmark `u2netp.onnx` vs heavier models (`silueta.onnx`, `BiRefNet`).
- Replace the coarse aspect-ratio category hint with a properly evaluated lightweight garment classifier (e.g., evaluating IndoFashion coverage on non-catalogue Indian clothing photos).
- Establish an automated regression test comparing `data/source_inventory.csv` uniqueness and checking for orphaned media files after soft deletes.
