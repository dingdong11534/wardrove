# Changelog — Wardrobe Intelligence

Notable changes to the repository and prototype. Dates reflect actual workspace dates (`YYYY-MM-DD`). No prior Git history existed before the portfolio preparation phase on `2026-12-23`.

## [0.1.0-alpha] — 2026-12-23

### Portfolio Audit, Data Strategy & Documentation
- Added comprehensive engineering and research documentation under `docs/`: `PROJECT_AUDIT.md`, `ARCHITECTURE.md`, `DATA_STRATEGY.md`, `DATA_GOVERNANCE.md`, `DATA_DICTIONARY.md`, `DATA_QUALITY_REPORT.md`, `AI_READINESS_ASSESSMENT.md`, `RECOMMENDATION_ENGINE.md`, `RECOMMENDATION_EVALUATION.md`, `PRIVACY_AND_SECURITY.md`, `DEPLOYMENT.md`, and `PROJECT_LIMITATIONS.md`.
- Added permissible, citation-linked research summaries under `research/`: `README.md`, `RESEARCH_INVENTORY.md`, `RESEARCH_METHODOLOGY.md`, `LITERATURE_REVIEW.md`, `COMPETITOR_ANALYSIS.md`, `RESEARCH_FINDINGS.md`, `REFERENCES.md`, and `OPEN_QUESTIONS.md`.
- Built reproducible EDA pipeline (`data/build_datasets_and_eda.py`) generating:
  - `data/source_inventory.csv` (315 unique sources, 315 unique URLs)
  - `data/recommendation_factors.csv` (40 catalogued factors tracing evidence to code and tests)
  - `data/data_quality_assessment.csv` (13 checks across 7 dimensions)
  - 4 publication-grade Matplotlib charts (`docs/charts/*.png`)
  - `notebooks/exploratory_data_analysis.ipynb` (executed script stdout recorded; no live Jupyter kernel required)
- Added 9 clean application screenshots using CC/PD sample media under `docs/screenshots/`.
- Added `requirements-analysis.txt` (separating EDA deps from runtime `backend/requirements.txt`), `ROADMAP.md`, `CHANGELOG.md`, and `.gitignore` protecting secrets, DBs, media, backups, ONNX weights, and local career notes (`docs/PORTFOLIO_EVIDENCE.md`).
- Updated `docs/api-map.md` statuses to reflect implemented and tested endpoints.
- Upgraded root `README.md` with architecture diagram, screenshots, EDA highlights, setup, testing, governance, limitations, and deployment status.
- Fixed chart title right-edge clipping in `docs/charts/factor_coverage.png` and synchronized soft-delete media count (`5` retained records) and tested factor share (`25/40 = 62.5%`) across `PROJECT_AUDIT.md`, `DATA_QUALITY_REPORT.md`, and the generated notebook.

### UI Redesign & Full Backend Integration
- Replaced initial prototype styling with strict 7-token light/dark palette (`Schibsted Grotesk`, `motion`, borderless 4:5 garment grid) across all 7 active screens: `Today`, `Wardrobe`, `Add item`, `Item detail`, `Outfit builder`, `Planner`, and `Settings`.
- Upgraded SQLite schema to **v1.1.0** (pre-migration backup captured before alteration):
  - Added `garments.is_sample` flag and `user_profile.theme` persistence.
  - Added `outfit_members.is_missing` and `missing_label` so deleting garments preserves saved outfits with missing-piece markers instead of cascading silently.
  - Added `planner_entries` table and `/api/planner` CRUD endpoints.
  - Added `GET /api/garments/{id}` `outfits_using` list.
  - Added `GET /api/export/zip` (JSON + media archive) and selective erase preview/execution (`POST /api/erase/preview`, `POST /api/erase`).
  - Added real byte-send progress (`XMLHttpRequest`) followed by separate `"Removing background"` status on `Add item`.
- Downloaded and visually inspected 11 Wikimedia Commons CC BY-SA 3.0/4.0 and Public Domain sample garment photos (`SOURCES.md`), imported via the normal upload flow with `is_sample=true`.
- Applied 6 UI polish fixes (deduplicated trade-off text, removed middot separators, balanced 3-piece hero grid, score-row column width, builder `Remove` nowrap, mobile Planner 3-column layout).

### Initial Local-First MVP
- Implemented FastAPI + SQLite (WAL, `PRAGMA foreign_keys = ON`) + Uvicorn backend with centralized DB/service modules.
- Integrated direct `onnxruntime` CPU inference with `u2netp.onnx` (4.4 MB, Apache-2.0) and classical CIELAB border-connected fallback, preserving non-destructive originals.
- Implemented deterministic `colour_engine.py` (sRGB → CIELAB/CIELCh + CIEDE2000) and `recommendation_engine.py` (hard constraints, soft reliability-weighted factors, `Beta(2,2)` feedback, weighted Jaccard diversity, gap diagnosis).
- Added unit and API test suites under `backend/tests/` (7/7 passing) plus `start.sh` and `.env.example`.
