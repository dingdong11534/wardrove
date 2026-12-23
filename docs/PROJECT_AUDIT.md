# Project Audit Report — Wardrobe Intelligence

**Audit Date:** 2026-12-23
**Auditor Role:** Engineering continuation, data strategy, and research preservation audit
**Scope:** Full inspection of `wardrobe-intelligence/` and upstream research library in the parent workspace (`Wardrove-research/`, `research/`, contributor reports).
**Status Summary:** **Working local-first prototype** with ongoing research, zero fabricated accuracy metrics, and documented cloud-deployment blockers.

---

## 1. Current Project Architecture

Wardrove Intelligence is a two-tier local-first web application with zero required paid APIs:

- **Frontend (`frontend/`):** React 19 + TypeScript 5.7 + Vite 6 + plain CSS variables (strict 7-token light/dark system with `Schibsted Grotesk`) + `motion` for assigned interaction transitions. Proxies `/api` and `/media` to `http://127.0.0.1:8000` in development.
- **Backend (`backend/`):** Python 3.12 + FastAPI 0.168 + Uvicorn 0.58 + Pydantic v2 + SQLite 3 (WAL mode, `PRAGMA foreign_keys = ON`) + local filesystem media storage (`data/media/{originals,processed,thumbnails}`).
- **Computer Vision / Image Processing:** Direct `onnxruntime` CPU inference using **`u2netp.onnx` (4.4 MB, Apache-2.0)** for foreground cutout, with an automatic classical CIELAB border-connected flood-fill fallback and non-destructive original preservation.
- **Colour & Recommendation Engines:** Pure deterministic Python modules (`colour_engine.py`, `recommendation_engine.py`) with zero LLM runtime dependency.
- **Analytics Workflow (`data/`, `notebooks/`):** Reproducible Python/Pandas/Matplotlib script (`data/build_datasets_and_eda.py`) generating structured CSV datasets, charts, and `notebooks/exploratory_data_analysis.ipynb`.
- **Single-Owner Design:** No login or multi-tenant auth yet. Database access is centralized in `backend/app/database.py` and service modules so an `owner_id` column and auth middleware can be added later.

**Codebase Footprint (verified via `wc -l`):**
- Backend Python (`app/` + `tests/`): **6,331 lines** (core `recommendation_engine.py`: 1,165 lines; `main.py`: 915 lines; `colour_engine.py`: 744 lines; `wardrobe_service.py`: 550 lines; `image_processing.py`: 424 lines).
- Frontend TypeScript/TSX/CSS: **7,937 lines** (includes 7 active screens plus superseded legacy MVP views retained untouched — listed in Section 3).
- Runtime disk footprint (measured earlier): ~180 MB Python venv + 4.4 MB ONNX model + ~106 MB `node_modules` + ~23 MB sample/local media.

---

## 2. Implemented Functionality

- **Digital Wardrobe:** Borderless 4:5 photo grid (2 cols phone, 4 tablet, 5 desktop), expandable auto-focusing search, gliding category filters, skeleton loading handoff, origin-aware item menu (`View item`, `Mark in wash`/`Mark clean`, `Delete item`).
- **Non-Destructive Photo Upload (`Add item`):** Batch upload & camera input, XHR actual byte-send progress followed by separate `"Removing background"` status, magic-byte & size/pixel-limit validation, EXIF orientation transpose + metadata stripping on derivatives, `u2netp.onnx` + CIELAB fallback, editable detected attributes (`text decode` under 600ms), retry/skip cutout, and manual no-photo entry.
- **Attribute Provenance Precedence:** `garment_attributes` tracks `auto_estimated` vs `user_confirmed` values with confidence and model revision; confirmed edits survive reprocessing (T14 invariant).
- **Item Detail:** 4:5 cutout/original toggle, retry cutout, wear count and cost-per-wear odometers (strictly from user data), availability selector, editable fields, `outfits_using` list, and hold-to-confirm delete with keyboard `alertdialog` alternative.
- **Outfit Builder:** Tap or drag-with-velocity-tilt (max 6°) items onto canvas, optional naming, optional day assignment, and save to SQLite.
- **Today (Contextual Suggestions):** Weather sentence in plain words, `"Change details"` sheet, balanced 4:5 hero composition (1+2 span for 3-piece outfits), alternatives carousel (swipe + arrow keys), single primary `"Wear this"` button, `"Save outfit"`, liquid-heart favourite, collapsible `"Details"` panel (score & evidence % closed by default), and plain-word missing/unavailable diagnosis.
- **Weekly Planner & Saved Outfits:** 7-day planner backed by `planner_entries` table (swipe-to-clear + visible menu + undo), saved outfits library with missing-piece preservation when constituent garments are deleted.
- **Settings, Export & Selective Erase:** Light/dark/system theme persisted in DB (with toggle squash & radial View Transition wipe), optional styling preferences (no mandatory body shape or skin typing), `GET /api/export` (JSON), `GET /api/export/zip` (JSON + media), and `Erase data` with 7 checkboxes, live DB preview counts, affected-outfit warning, and hold-to-confirm + keyboard confirmation dialog.
- **Sample Media Flagging:** 11 visually verified Wikimedia Commons CC/Public Domain standalone garment photos imported via the normal upload endpoint with `is_sample=true` (credited in `SOURCES.md`).

---

## 3. Partially Implemented Functionality

- **Legacy Frontend Views Retained (Not Active):** `WardrobeView.tsx`, `OutfitStudioView.tsx`, `SavedView.tsx`, `ProfileView.tsx`, `GarmentCard.tsx`, `GarmentModal.tsx`, `OutfitCard.tsx`, `UploadDrawer.tsx`, `GapPanel.tsx`, and `index.css` remain in `frontend/src/` but are not imported by `App.tsx`. Kept during transition to avoid destructive deletion; scheduled for cleanup after full QA sign-off.
- **Garment Auto-Classification:** `classifier.py` uses measured CIELAB k-means palette extraction, spatial edge variance (solid/textured/striped/patterned), and a **very coarse aspect-ratio hint** for category. It is NOT a trained fashion classifier — empirical test upload `g_27de93b5d4e3` (`"Black tee"`, deleted) was misclassified as `shoes`.
- **Layer Occlusion Visibility (F30):** `colour_engine.py` reduces base-top visible area when an outer layer includes `"closed"` in `wear_modes`, but there is no per-outfit open/closed toggle in the UI yet.
- **Indian Ceremony Templates (F31):** Kurta ensemble template works; multi-function wedding sequences and compulsory sari/blouse linking UI remain pending.
- **Background Removal Quality:** `u2netp.onnx` (4.4 MB) handles high-contrast standalone items well, but leaves an enclosed white triangle between the legs on `chino_pants.jpg` (documented in `SOURCES.md`).
- **Soft-Delete Media Cleanup:** `DELETE /api/garments/{id}` marks `active_status = 'deleted'` and flags affected outfits with `is_missing = 1`, **but leaves the original/processed/thumbnail files on disk** (observed on 5 soft-deleted records in `backend/data/wardrobe.db`: 4 replaced sample items + 1 deleted test upload). Explicit selective erase (`POST /api/erase`) removes unreferenced media files.
- **Visual QA After Final 6 Polish Fixes:** The browser subagent hit HTTP 429 quota after capturing initial screenshots of all 7 screens. The 6 subsequent CSS/copy fixes (duplicate trade-off removal, middot removal, 3-piece hero span, score-row column width, builder `Remove` nowrap, mobile Planner 3-col grid) were verified by build, pytest, rules audit, and live proxy check — pending one final browser re-capture.

---

## 4. Research Completed So Far (Preserved in Parent Workspace, Summarized Here)

- **Multi-agent synthesis & deduplication:** 4 original contributor reports (Claude, 3 Antigravity reports), Perplexity inline partial dossier + 4 screenshots (89 prior URL leads reconciled into 315 unique inventory rows in `data/source_inventory.csv`: 299 Astra + 5 continuation + 11 Wikimedia Commons).
- **Competitor landscape:** 9 active apps inspected via Apple India/US & Google Play headers + 9 privacy policies + Google Doppl (closed April 2026) + Google Photos Wardrobe (announced 2026). **180 coded public reviews** (20 per active app; 159 Apple, 21 Play) in convenience sample.
- **Academic bibliography:** 42 annotated works (38 venue publications, 1 workshop, 3 preprints) across compatibility, retrieval, vision, perception, anthropometry, and virtual try-on.
- **Open-source & licensing screen:** 28 public repos (25 with static code-path checks), 20 model families, 9 datasets, 29 licence text records, catching `rembg`'s `bria-rmbg` default and `fashn-vton-1.5`'s unconditional `fashn-human-parser` (SegFormer §3.3) call.
- **Privacy & cost modeling:** Indian DPDP Act 2023 + Rules 2025 Gazette commencement notifications checked (May 2027 18-month milestone planning date); 4-scale hosted unit-cost model reconciled vs local `$0` API baseline.

---

## 5. Research Currently In Progress

- **8 recommended books:** **0 of 8 full books read.** Partial TOCs and publisher records verified for Rees (*Curated Closet*), Albers (*Interaction of Color*), Gurney (*Color and Light*), Farr (*Pocket Stylist* Ch. 1–6), Barthes (*Fashion System* Part I/II; `"Between Things and Words"` resolved), Arnold (*Fashion: VSI*), and Wada Vol. 1 & 2 (348 and 72+161 component counts). Calibrated Wada ICC/CMYK swatches remain unacquired.
- **Personal 21-day habit trial:** Blank template ready (`personal_trial.csv` in parent archive); zero days logged yet.
- **Empirical wardrobe evaluations:** No stylist panel, no multi-region Indian ceremony validation, no benchmark of `u2netp` vs `BiRefNet`/`SAM 2.1` on difficult home photos (sheer lace, dark-on-dark, embroidery).
- **Cross-agent open items:** Fashionpedia `val2020` image-license audit (803/1,158 prior figure) lacks a reproducible counting script and remains unverified.

---

## 6. Existing Recommendation Factors & Supporting Evidence

Catalogued structurally in [`data/recommendation_factors.csv`](../data/recommendation_factors.csv) (**40 factors total**):
- **28 implemented:** hard availability/locks/exclusions/closed-footwear/formality/bans, occasion & formality match, temp/rain/hem/AC/season/fabric heuristics, fit & footwear activity, CIELAB/ΔE00 palette & visual-area relations, silhouette volume, pattern competition, texture contrast, profile preferences, `Beta(2,2)` feedback, rotation novelty, Jaccard diversity, reliability adjustment, cost per wear, and `u2netp.onnx` cutout.
- **3 partially implemented:** PCCS approximate tone labels (no JCRI chips), closed-layer occlusion visibility, Indian ceremony templates.
- **5 proposed:** trip packing scope, hourly exposure segments, learned set compatibility NN, dedicated fashion classifier/VLM, Wada calibrated palettes.
- **4 deferred or rejected by evidence:** compulsory 5-shape body typing, single-selfie cm measurement claims, automatic skin/seasonal colour typing, photorealistic virtual try-on.

---

## 7. Missing Documentation (Before This Audit)

Prior to this audit phase, `wardrobe-intelligence/` contained only `README.md`, `SOURCES.md`, and `docs/api-map.md`. Missing items now created: `PROJECT_AUDIT.md`, `ARCHITECTURE.md`, `DATA_STRATEGY.md`, `DATA_GOVERNANCE.md`, `DATA_DICTIONARY.md`, `DATA_QUALITY_REPORT.md`, `AI_READINESS_ASSESSMENT.md`, `RECOMMENDATION_ENGINE.md`, `RECOMMENDATION_EVALUATION.md`, `PRIVACY_AND_SECURITY.md`, `DEPLOYMENT.md`, `PROJECT_LIMITATIONS.md`, `ROADMAP.md`, `CHANGELOG.md`, `research/*`, `data/*.csv`, and `notebooks/exploratory_data_analysis.ipynb`.

---

## 8. Technical Limitations & Risks

1. **No persistent cloud backend deployed yet:** Local SQLite + local disk media storage + 4.4 MB ONNX runtime cannot run persistently on Vercel serverless functions without an external database and object store (details in `docs/DEPLOYMENT.md`).
2. **No authentication / multi-user isolation:** Safe strictly on `127.0.0.1` loopback for single-owner use; **must not** be exposed publicly without OIDC auth, owner-scoped queries, rate limiting, and HTTPS.
3. **Soft-delete media orphan:** Deleting a garment leaves its image files on disk until explicit `Erase data` runs.
4. **Auto-category aspect-ratio error:** Misclassified a real cropped black tee upload as `shoes`; users must confirm categories.
5. **Host disk constraint during development:** Local machine had ~2.8 GB free disk, which informed keeping runtime dependencies lean (no PyTorch/CUDA).
6. **Uncalibrated weights & heuristics:** All scoring weights, colour harmony bonuses, and PCCS tone labels are transparent hypotheses, not scientifically validated predictors.
7. **Git not initialized at intake:** No prior commit history existed before this portfolio preparation phase.

---

## 9. Deployment Readiness

- **Frontend (`frontend/`):** **Build-ready** (`tsc -b && vite build` passes in 2.32s, `dist/` ~480 KB uncompressed / ~139 KB gzipped). Compatible with Vercel static hosting.
- **Full Stack (Frontend + FastAPI + SQLite + Media + ONNX):** **Not directly compatible with Vercel serverless** for persistent storage. Recommended path and exact trade-offs are documented in [`docs/DEPLOYMENT.md`](DEPLOYMENT.md). Vercel MCP plugin sign-in is currently pending user authentication.

---

## 10. Recommended Next Steps

1. Authenticate Vercel (if deploying the frontend preview/demo or Vercel Services beta) and decide on persistent storage (e.g., Render/Fly.io/Railway with persistent disk for SQLite+media, or Supabase/Neon Postgres + S3/R2 for multi-user scale).
2. Fix the soft-delete media cleanup gap (or add an explicit purge-deleted-media maintenance button in Settings).
3. Clean up the 9 unused legacy MVP frontend files once the redesigned screens pass one final browser re-capture.
4. Run the 21-day personal trial on real daily outfits to collect empirical acceptance, swap, comfort, and setup-time measurements.
5. Provide the GitHub repository URL to publish the prepared local repository (with `docs/PORTFOLIO_EVIDENCE.md`, `backend/data/`, `backend/backups/`, and `*.onnx` safely excluded).
