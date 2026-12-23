# Data Governance & Ownership

**Scope:** Governs both the **research/reference datasets** published in this repository and **runtime personal wardrobe data** stored locally in SQLite.

## 1. Data Ownership & Boundaries

| Data Asset | Owner / Steward | Location | Public Git Status |
|---|---|---|---|
| Application source code & tests | Project owner (license selection pending) | `backend/`, `frontend/` | Included (public-safe) |
| Structured research inventories & EDA | Project owner (synthesized with AI assistance — disclosed) | `data/*.csv`, `research/`, `notebooks/` | Included (public-safe, no raw copyrighted text) |
| Sample garment photos (11 files) | Wikimedia Commons authors (CC BY-SA 3.0/4.0 or Public Domain) | `backend/sample_photos/` | Included with full attribution in `SOURCES.md` |
| Owner wardrobe DB (`wardrobe.db`) | Individual owner | `backend/data/wardrobe.db` | **Excluded via `.gitignore`** |
| Owner uploaded photos & cutouts | Individual owner | `backend/data/media/` | **Excluded via `.gitignore`** |
| Pre-migration backups | Individual owner | `backend/backups/` | **Excluded via `.gitignore`** |
| Model weights (`u2netp.onnx`) | Xuebin Qin / U-2-Net (Apache-2.0) | `backend/app/models/u2netp.onnx` | **Excluded via `.gitignore`** (SHA-256 documented for reproducible download) |
| Raw third-party books, Perplexity UI captures, private zip archive | Third-party / owner private workspace | Parent directory outside repo | **Excluded (never copied into repo)** |
| Local resume/career notes (`docs/PORTFOLIO_EVIDENCE.md`) | Project owner | `docs/PORTFOLIO_EVIDENCE.md` | **Excluded via `.gitignore`** |

## 2. Provenance & Traceability Standards

- **Research sources:** Every record in `data/source_inventory.csv` retains its original unique ID (`i0`, `sgray`, `c1`, `wm_01`, etc.), retrieval date (`2026-12-23`), origin collection (`astra_evidence_ledger`, `continuation_addendum`, `sources_md_sample_photos`), verification status, and limitation note.
- **Recommendation factors:** Every row in `data/recommendation_factors.csv` links back to both its upstream research/design source and the exact codebase module implementing (or rejecting) it.
- **Garment attributes:** SQLite `garment_attributes` keeps append-only provenance (`source`, `confidence`, `model_revision`, `is_active`, `created_at`). Reprocessing writes new `auto_estimated` rows without overwriting `user_confirmed` values.
- **AI-assisted work disclosure:** Documentation, code scaffolding, and multi-agent research synthesis were produced collaboratively using Perplexity, Claude, GPT-6.3 Astra, and Antigravity under owner direction. This repo explicitly preserves disagreements and uncertainty rather than disguising AI synthesis as human fieldwork.

## 3. Data Validation Controls

- **Upload safety:** MIME/extension allowlist (`.jpg`, `.jpeg`, `.png`, `.webp`, `.bmp`, `.tif`, `.tiff`), 15 MB size limit, 32 MP pixel bomb cap, full Pillow `verify()` + `load()`, EXIF transpose, and safe UUID filenames inside `MEDIA_DIR`.
- **Schema constraints:** SQLite `PRAGMA foreign_keys = ON`, `CHECK` constraints on `formality` (`1..5`), `active_status` (`active|archived|deleted`), `garment_state_events.state`, `garment_attributes.source`, `garment_attributes.confidence` (`0.0..1.0`), `outfit_feedback.feedback_type`, and `user_profile.theme`.
- **Destructive-action guardrails:** `POST /api/erase` requires explicit literal confirmation (`confirm: "ERASE"`) verified by Pydantic; UI requires `hold to confirm` or keyboard confirmation dialog after displaying live DB erase/keep counts and affected outfits.
- **Path-traversal protection:** `resolve_safe_media_path()` resolves symlinks/`..` and verifies `candidate.relative_to(MEDIA_DIR)`.

## 4. Data Retention & Lifecycle

- **Active vs archived vs deleted:** Garments use `active_status` tombstones (`deleted`) so late jobs cannot revive deleted items and saved outfits retain `missing_pieces` labels.
- **Known gap:** Soft deletion via `DELETE /api/garments/{id}` currently keeps underlying media files on disk until explicit selective erase (`POST /api/erase`) removes unreferenced files. Tracked in `docs/PROJECT_LIMITATIONS.md` and `ROADMAP.md`.
- **Backups:** Manual pre-migration backup snapshot saved in `backend/backups/pre_redesign_20261223_162713`. End users can export `wardrove_backup.json` or `wardrove_backup.zip` (JSON + all media) anytime from Settings.

## 5. Licensing & Third-Party Asset Rules

- **Do not assume open-source code clears model weights or training data.** Runtime uses only Apache-2.0 (`u2netp.onnx`) and MIT/BSD-class Python/JS packages — avoiding `rembg`'s default `bria-rmbg` (CC BY-NC 4.0) and `fashn-vton-1.5`'s `fashn-human-parser` (SegFormer §3.3).
- **Attribution for sample media:** All 11 Wikimedia Commons images remain credited with exact author and CC BY-SA / Public Domain links in `SOURCES.md`.
- **Project license:** No open-source license file has been added yet pending the owner's decision (especially important to check CC BY-SA obligations for `backend/sample_photos/` if redistributing the sample folder publicly).

## 6. Versioning & Change Governance

- **Schema migrations:** Idempotent additive migrations inside `database.py:_run_migrations()`. Back up `wardrobe.db` and `media/` before any schema change.
- **Backup manifest versioning:** Export JSON carries `schema_version: "1.1.0"`.
- **Research versioning:** Original `Wardrove-research/` reports stay immutable; new findings append via addendum CSVs and `CHANGELOG.md`.
