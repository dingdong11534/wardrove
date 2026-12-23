# Wardrobe Intelligence

A research-driven, local-first personal wardrobe catalog and contextual outfit recommendation prototype. It combines structured desk research, perceptual colour math (`CIELAB` / `CIELCh` / `CIEDE2000`), lightweight local CPU background removal (`u2netp.onnx`), and an explainable deterministic recommendation engine — with zero required paid APIs, zero ads, and zero shopping-first push.

> **Status:** Working local-first prototype (`v0.1.0-alpha`) with **ongoing research and development**. Not deployed to a public cloud host yet; designed for single-owner local use (`127.0.0.1`). Multi-agent AI tools assisted desk research, auditing, coding, and documentation — see [Provenance & Acknowledgements](#21-references-and-acknowledgements).

---

## 1. Problem Statement

Many digital wardrobe apps either:
- require high manual tagging effort and gate closets behind subscriptions or ads,
- return outfit suggestions that ignore real-world availability (items in the wash, missing closed footwear, formal dress codes, workwear exclusions), or
- rely on opaque scoring, mandatory body-shape labels, or shopping prompts instead of explaining trade-offs inside the clothes a person already owns.

Desk screening of **9 active wardrobe apps** and **180 coded public review cards** ([`research/COMPETITOR_ANALYSIS.md`](research/COMPETITOR_ANALYSIS.md)) confirms that weather awareness, explanations, and gap shopping already exist in the market. This prototype explores a narrower, testable alternative: **calm, verifiable, local-first reliability for an owned closet**, starting with Indian climate and garment flexibility.

## 2. Project Objectives

1. **Preserve and audit research rigorously** — separate verified facts, bounded scholarly findings, vendor claims, expert conventions, and untested hypotheses (`315` unique sources traced in [`data/source_inventory.csv`](data/source_inventory.csv)).
2. **Enforce hard physical constraints before aesthetic scoring** — laundry availability, locks, exclusions, dress-code floors, and missing footwear must never be overridden by colour heuristics.
3. **Explain every recommendation and failure honestly** — show plain-word reasons, compromises, alternatives, and missing-piece gaps while keeping numeric scores behind a collapsed `Details` panel.
4. **Separate estimated attributes from owner-confirmed facts** — low-confidence auto-extracted tags remain editable and survive image reprocessing.
5. **Run locally at zero recurring API cost** — protect private clothing photographs on loopback (`127.0.0.1`) with explicit export and selective-erase controls.

## 3. Live Demonstration

- **Full-Stack App (Vercel Production — Services Beta):** **https://wardrove.vercel.app** (React/Vite frontend + Python 3.12 FastAPI backend unified on one origin via [`vercel.json`](vercel.json), zero CORS issues, structured JSON stdout logs connected to Vercel Runtime Logs, auto-deploys from `main`).
- **Live Cloud Demo Caveats:** The hosted Vercel deployment uses ephemeral per-instance `/tmp` SQLite storage seeded on cold start with the 11 CC/PD Wikimedia Commons sample garments (`border-lab-fallback` cutout, since `*.onnx` weights are excluded from Git), and serverless request bodies cap at `4.5 MB`. **Changes made in the cloud demo do not persist permanently across cold starts or separate instances.** For permanent personal use, run locally (`./start.sh`) or deploy the included [`render.yaml`](render.yaml) + [`backend/Dockerfile`](backend/Dockerfile) with a persistent disk (`$0.25/GB/mo` on paid Render compute).
- **Deployment & Logging Details:** [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## 4. Application Screenshots

Captured from the running local prototype populated exclusively with 11 locally stored Creative Commons / Public Domain sample garment photographs from Wikimedia Commons ([`SOURCES.md`](SOURCES.md)).

| Today (Light, Desktop) | Today (Dark, Desktop) |
|---|---|
| ![Today screen in light mode](docs/screenshots/today-light-desktop.png) | ![Today screen in dark mode](docs/screenshots/today-dark-desktop.png) |

| Wardrobe (Light, Desktop) | Wardrobe (Dark, Desktop) | Wardrobe (Mobile, 360px) |
|---|---|---|
| ![Wardrobe grid in light mode](docs/screenshots/wardrobe-light-desktop.png) | ![Wardrobe grid in dark mode](docs/screenshots/wardrobe-dark-desktop.png) | ![Wardrobe grid on mobile](docs/screenshots/wardrobe-light-mobile.png) |

| Item Detail | Outfit Builder | Planner | Settings (`Erase data`) |
|---|---|---|---|
| ![Item detail screen](docs/screenshots/item-detail-light.png) | ![Outfit builder screen](docs/screenshots/outfit-builder-light.png) | ![Weekly planner screen](docs/screenshots/planner-light-desktop.png) | ![Settings selective erase panel in dark mode](docs/screenshots/settings-erase-dark.png) |

*Note: Six subsequent CSS/copy polish fixes (trade-off deduplication, middot removal, 3-piece hero span, score-row column width, builder `Remove` nowrap, mobile Planner 3-column layout) were verified via build, pytest, and live proxy checks; a fresh screenshot re-capture is pending ([`docs/RECOMMENDATION_EVALUATION.md`](docs/RECOMMENDATION_EVALUATION.md)).*

## 5. Implemented Functionality

- **Today:** Weather in plain words, `"Change details"` context sheet (occasion, weather, temperature, indoor AC, closed footwear, formality floor), balanced suggested outfit, alternatives carousel (swipe + arrow keys), `"Wear this"`, `"Save outfit"`, liquid-heart favourite, collapsible `"Details"` score/evidence panel, and missing/unavailable diagnosis.
- **Wardrobe:** Borderless 4:5 photo grid (2 cols phone, 4 tablet, 5 desktop), expandable auto-focusing search, gliding category filter strip, skeleton handoff, and origin-aware item menu.
- **Add item:** Batch photo upload and camera capture, real byte-send progress (`XMLHttpRequest`) followed by a separate `"Removing background"` status, magic-byte & size/pixel validation, `u2netp.onnx` cutout with classical CIELAB fallback, editable detected attributes, retry/skip cutout, and manual no-photo entry.
- **Item detail:** Cutout/original toggle, retry cutout, editable attributes (`user_confirmed` overrides `auto_estimated`), wear-count & cost-per-wear odometers (strictly from user data), availability states (`ready`, `wearing`, `in_wash`, `drying`, `in_repair`, `archived`), `outfits_using` list, and hold-to-confirm delete (with keyboard `alertdialog` alternative).
- **Outfit builder:** Tap or drag (velocity tilt capped at 6°) items onto a canvas, name, optional day assignment, and save to SQLite.
- **Planner & Saved Outfits:** 7-day weekly schedule (`planner_entries`) with swipe-to-clear, visible menu, and undo toast; saved outfits keep `Missing piece:` markers when constituent garments are deleted instead of vanishing silently.
- **Settings, Export & Selective Erase:** Light/dark theme persisted in SQLite, optional styling preferences (no mandatory body shape or skin typing), `GET /api/export` (JSON), `GET /api/export/zip` (JSON + media), and `Erase data` across 7 checkboxes with live DB erase/keep counts, affected-outfit warnings, and `"ERASE"` hold-to-confirm verification.

## 6. Research Methodology

Desk research followed a four-step audit workflow documented in [`research/RESEARCH_METHODOLOGY.md`](research/RESEARCH_METHODOLOGY.md):
1. **Discovery** — initial market, academic, dataset, and colour-theory leads (`89` prior URL leads).
2. **Primary-source verification & deduplication** — reconciled against publisher records, DOIs, official app storefronts, licence texts, and upstream source code into **`315` unique source records** (`103/315 = 32.7%` dated; `165/315 = 52.4%` rated `high` or `medium` reliability).
3. **Evidence grading** — scholarly works graded **A** (method/results read), **B** (primary abstract/record), or **C** (indexed metadata only); competitor reviews explicitly treated as a **180-card convenience sample** (test-case generation only, never prevalence estimates).
4. **Cross-agent discrepancy tracking** — conflicts resolved transparently (e.g., `rembg` default `bria-rmbg` coupling, `fashn-vton-1.5` parser licence coupling, Graybeal n=115 single-photo protocol limits, LookMate DOI year `2025`, Barthes `"Between Things and Words"`).

Key research counts: **42 scholarly works** (38 venue, 1 workshop, 3 preprints), **8 partially examined books** (**0/8 full texts read**), **28 open-source projects** (25 statically code-inspected), **29 licence/terms records**, and **11 Google/competitor products**.

## 7. Recommendation Engine Overview

The engine (`backend/app/services/recommendation_engine.py` + `colour_engine.py`) is **100% deterministic** with zero LLM runtime dependency:

1. **Hard eligibility filtering:** Active status, physical availability on `target_date` (`ready`), locked items, exclusions, closed-footwear rules, formality floor, and explicit user bans.
2. **Perceptual colour analysis:** sRGB → CIELAB / CIELCh + `CIEDE2000` (`ΔE00`), neutral suppression (`C* < 10`), circular hue wraparound, secondary accents, and approximate PCCS-inspired tone labels.
3. **Soft reliability-weighted scoring:** Configurable weights covering occasion, weather/AC/hem, colour harmony, silhouette volume, pattern competition, texture contrast, profile preferences, `Beta(2,2)` feedback updates, and rotation novelty — paired with evidence-coverage reporting.
4. **Diverse selection & gap diagnosis:** Weighted Jaccard diversity (`λ = 5`, default 3 distinct outfits), exact replay verified against all 36 rows of the upstream `ranking_trace.csv` benchmark, and explicit `temporary_unavailable` vs `missing_category` reporting without forced shopping prompts.

Full math, weights, and limitations: [`docs/RECOMMENDATION_ENGINE.md`](docs/RECOMMENDATION_ENGINE.md).

## 8. Data Strategy & Analytical Workflow

A reproducible Python pipeline ([`data/build_datasets_and_eda.py`](data/build_datasets_and_eda.py)) transforms curated metadata into versioned CSVs, Matplotlib figures, and an executed analysis notebook ([`notebooks/exploratory_data_analysis.ipynb`](notebooks/exploratory_data_analysis.ipynb)):

- [`data/source_inventory.csv`](data/source_inventory.csv) — **315** unique sources (`190` unstructured, `114` semi-structured, `11` unstructured media).
- [`data/recommendation_factors.csv`](data/recommendation_factors.csv) — **40** catalogued factors (`28` implemented, `3` partially implemented, `5` proposed, `4` deferred/rejected; `25/40 = 62.5%` unit/smoke tested).
- [`data/data_quality_assessment.csv`](data/data_quality_assessment.csv) — **13** automated checks across completeness, timeliness, reliability, uniqueness, validity, consistency, and traceability.

| Source Categories | Recommendation Factors |
|---|---|
| ![Source distribution chart](docs/charts/source_distribution.png) | ![Recommendation factors chart](docs/charts/factor_coverage.png) |

See [`docs/DATA_STRATEGY.md`](docs/DATA_STRATEGY.md), [`docs/DATA_DICTIONARY.md`](docs/DATA_DICTIONARY.md), and [`docs/DATA_QUALITY_REPORT.md`](docs/DATA_QUALITY_REPORT.md).

## 9. Architecture Diagram

```mermaid
flowchart LR
    U[User Browser<br/>360px / 1280px] --> FE[React 19 + TypeScript + Vite<br/>7-token CSS + Motion]
    FE -->|/api & /media proxy| API[FastAPI + Pydantic v2<br/>127.0.0.1:8000]

    subgraph Backend Services
        API --> IMG[image_processing.py<br/>Validation + EXIF + Cutout]
        IMG --> ONNX[onnxruntime CPU<br/>u2netp.onnx 4.4 MB]
        IMG -. fallback .-> LAB[CIELAB Border Cutout]
        API --> CLS[classifier.py<br/>Palette / Texture Heuristic]
        API --> COL[colour_engine.py<br/>CIELAB / CIELCh / ΔE00]
        API --> REC[recommendation_engine.py<br/>Hard Filter + Soft Ranker]
        API --> SVC[wardrobe / erase / backup services]
    end

    SVC --> DB[(SQLite WAL v1.1.0<br/>wardrobe.db)]
    IMG --> FS[(Local Media Store<br/>originals / processed / thumbnails)]
```

Detailed sequence diagrams and module boundaries: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## 10. Technology Stack

Verified directly against `backend/requirements.txt`, `requirements-analysis.txt`, and `frontend/package.json`:

| Layer | Technologies |
|---|---|
| **Frontend** | React `19.0`, TypeScript `5.7`, Vite `6.0`, `motion` `15.0`, `lucide-react` `0.469`, plain CSS variables (`Schibsted Grotesk`) |
| **Backend API** | Python `3.12`, FastAPI (`>=0.115`), Uvicorn (`>=0.32`), Pydantic v2 (`>=2.9`), `python-multipart` |
| **Image / CV** | Pillow (`>=11.0`), NumPy (`>=2.0`), ONNX Runtime (`>=1.20`) with `u2netp.onnx` (4.4 MB, Apache-2.0) |
| **Persistence** | SQLite 3 (WAL mode, `PRAGMA foreign_keys = ON`, schema v1.1.0) + local filesystem media |
| **Testing** | `pytest` (`>=8.3`), `httpx` (`>=0.27`) |
| **EDA (Optional)** | `pandas` (`>=2.2`), `matplotlib` (`>=3.9`), `nbformat` (`>=5.10`) in `requirements-analysis.txt` |

## 11. Repository Structure

```text
wardrobe-intelligence/
├── README.md
├── ROADMAP.md
├── CHANGELOG.md
├── SOURCES.md                   # CC/PD attribution for 11 local sample photos
├── .gitignore                   # Excludes .env, DBs, media, backups, *.onnx, private notes
├── .env.example
├── requirements-analysis.txt    # Optional EDA dependencies
├── start.sh                     # Starts backend + Vite dev server together
├── backend/
│   ├── requirements.txt
│   ├── app/
│   │   ├── main.py, config.py, database.py, schemas.py
│   │   ├── models/              # Place downloaded u2netp.onnx here (gitignored)
│   │   └── services/            # image_processing, classifier, colour_engine, recommendation_engine, erase, backup, wardrobe
│   ├── sample_photos/           # 11 CC/PD Wikimedia Commons garment images
│   └── tests/                   # Automated pytest unit + API tests (7 tests)
├── frontend/
│   ├── package.json, vite.config.ts
│   └── src/                     # 7 active screens, typed api.ts, strict 7-token CSS
├── docs/                        # Audit, architecture, data strategy/governance/quality, deployment, screenshots, charts
├── research/                    # Permissible literature, competitor, findings, references & open questions
├── data/                        # source_inventory.csv, recommendation_factors.csv, data_quality_assessment.csv, EDA script
└── notebooks/
    └── exploratory_data_analysis.ipynb
```

*Note: Superseded pre-redesign frontend components remain temporarily in `frontend/src/` (unimported by `App.tsx`); tracked for cleanup in [`ROADMAP.md`](ROADMAP.md).*

## 12. Local Installation & Setup

### Prerequisites
- Python `3.12` (or `uv`)
- Node.js `20+` and `npm`

### 1. Backend environment
```bash
cd wardrobe-intelligence/backend
uv venv .venv --python 3.12
uv pip install --python .venv/bin/python -r requirements.txt
```
*(Standard `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt` also works.)*

### 2. Optional `u2netp.onnx` model weight (4.4 MB, Apache-2.0)
Model weights are excluded from Git. Download and verify SHA-256 checksum:
```bash
mkdir -p backend/app/models
curl -fsSL "https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx" \
  -o backend/app/models/u2netp.onnx
echo "309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8  backend/app/models/u2netp.onnx" | sha256sum -c -
```
Without `u2netp.onnx`, the backend automatically falls back to the classical CIELAB border-connected cutout.

### 3. Frontend environment
```bash
cd wardrobe-intelligence/frontend
npm install
```

### 4. Run both servers
```bash
cd wardrobe-intelligence
./start.sh
```
Open **http://127.0.0.1:5173** (Vite proxies `/api` and `/media` to `http://127.0.0.1:8000`).

### 5. Optional EDA reproduction
```bash
uv pip install --python backend/.venv/bin/python -r requirements-analysis.txt
backend/.venv/bin/python data/build_datasets_and_eda.py
```

## 13. Environment Variables

Copy `.env.example` to `.env` if overriding defaults. **Zero API keys or secrets are required.**

| Variable | Default | Purpose |
|---|---|---|
| `WARDROBE_HOST` | `127.0.0.1` | Backend bind address (keep loopback for privacy) |
| `WARDROBE_PORT` | `8000` | Backend HTTP port |
| `WARDROBE_DATA_DIR` | `backend/data` | SQLite DB & media directory override |
| `WARDROBE_BG_MODEL_PATH` | `backend/app/models/u2netp.onnx` | Custom ONNX weight path |
| `WARDROBE_ENABLE_ONNX_BG` | `true` | Toggle ONNX cutout vs classical fallback |
| `WARDROBE_MAX_UPLOAD_BYTES` | `15728640` | 15 MB upload cap |
| `WARDROBE_MAX_IMAGE_PIXELS` | `32000000` | Decompression-bomb guard |
| `VITE_API_BASE` | *(empty)* | Optional API base URL for non-proxy builds |

## 14. Testing Instructions

```bash
# Backend unit & API tests (isolated temp DB & media)
cd wardrobe-intelligence/backend
./.venv/bin/pytest -v tests/

# Frontend TypeScript check & production build
cd ../frontend
npm run build
```

Latest verified results (2026-12-23): **`pytest`: 7 passed in 2.07s** (including exact replay of all 36 `ranking_trace.csv` rows), **`npm run build`: clean pass**. Full record: [`docs/RECOMMENDATION_EVALUATION.md`](docs/RECOMMENDATION_EVALUATION.md).

## 15. Data Governance & Privacy

- **Local-first by default:** Photographs, wear history, and SQLite state stay on disk inside `backend/data/` (gitignored).
- **No external upload or telemetry:** Zero cloud LLMs, analytics trackers, or ads.
- **No login/multi-tenancy yet:** Do **not** expose `127.0.0.1:8000` publicly without authentication, HTTPS, and owner-scoped queries.
- **Export & selective erase:** JSON and JSON+media ZIP exports run locally; `Erase data` previews exact DB counts and affected outfits before executing.
- **No compliance claims:** This personal prototype does **not** claim GDPR, SOC 2, or India DPDP certification. Details: [`docs/DATA_GOVERNANCE.md`](docs/DATA_GOVERNANCE.md) and [`docs/PRIVACY_AND_SECURITY.md`](docs/PRIVACY_AND_SECURITY.md).

## 16. Documentation Links

| Area | Documents |
|---|---|
| **Engineering & Audit** | [`PROJECT_AUDIT.md`](docs/PROJECT_AUDIT.md) · [`ARCHITECTURE.md`](docs/ARCHITECTURE.md) · [`api-map.md`](docs/api-map.md) · [`DEPLOYMENT.md`](docs/DEPLOYMENT.md) · [`PROJECT_LIMITATIONS.md`](docs/PROJECT_LIMITATIONS.md) |
| **Data Strategy & Quality** | [`DATA_STRATEGY.md`](docs/DATA_STRATEGY.md) · [`DATA_GOVERNANCE.md`](docs/DATA_GOVERNANCE.md) · [`DATA_DICTIONARY.md`](docs/DATA_DICTIONARY.md) · [`DATA_QUALITY_REPORT.md`](docs/DATA_QUALITY_REPORT.md) · [`AI_READINESS_ASSESSMENT.md`](docs/AI_READINESS_ASSESSMENT.md) |
| **Engine & Evaluation** | [`RECOMMENDATION_ENGINE.md`](docs/RECOMMENDATION_ENGINE.md) · [`RECOMMENDATION_EVALUATION.md`](docs/RECOMMENDATION_EVALUATION.md) · [`PRIVACY_AND_SECURITY.md`](docs/PRIVACY_AND_SECURITY.md) |
| **Research Suite** | [`research/README.md`](research/README.md) · [`RESEARCH_INVENTORY.md`](research/RESEARCH_INVENTORY.md) · [`RESEARCH_METHODOLOGY.md`](research/RESEARCH_METHODOLOGY.md) · [`LITERATURE_REVIEW.md`](research/LITERATURE_REVIEW.md) · [`COMPETITOR_ANALYSIS.md`](research/COMPETITOR_ANALYSIS.md) · [`RESEARCH_FINDINGS.md`](research/RESEARCH_FINDINGS.md) · [`REFERENCES.md`](research/REFERENCES.md) · [`OPEN_QUESTIONS.md`](research/OPEN_QUESTIONS.md) |
| **Data & Notebook** | [`data/README.md`](data/README.md) · [`source_inventory.csv`](data/source_inventory.csv) · [`recommendation_factors.csv`](data/recommendation_factors.csv) · [`data_quality_assessment.csv`](data/data_quality_assessment.csv) · [`exploratory_data_analysis.ipynb`](notebooks/exploratory_data_analysis.ipynb) |

## 17. Known Limitations

- **Single-user local prototype** — no auth, no multi-tenant isolation, no cloud deployment yet.
- **Coarse auto-classification** — `classifier.py` uses palette/edge heuristics + aspect ratio (a cropped black tee test upload was misclassified as `shoes`). Always confirm tags.
- **Lightweight cutout edge artefact** — `u2netp.onnx` (4.4 MB) keeps enclosed white gaps between trouser legs (`chino_pants.jpg`).
- **Soft-delete media retention** — `DELETE /api/garments/{id}` keeps image files on disk until explicit `Erase data` runs (`5` retained soft-deleted records observed in the local dev DB).
- **Uncalibrated weights & unfinished empirical studies** — scoring weights are transparent hypotheses; 0/8 full books read; 21-day owner trial not yet logged. Full list: [`docs/PROJECT_LIMITATIONS.md`](docs/PROJECT_LIMITATIONS.md).

## 18. Development Roadmap

See [`ROADMAP.md`](ROADMAP.md) for evidence-gated milestones and explicitly deferred/rejected features. History of changes: [`CHANGELOG.md`](CHANGELOG.md).

## 19. References and Acknowledgements

- Primary scholarly, book, OSS, dataset, and regulatory citations: [`research/REFERENCES.md`](research/REFERENCES.md).
- **Sample media:** 11 standalone garment photos from Wikimedia Commons (CC BY-SA 3.0 / 4.0 / Public Domain) — full attribution in [`SOURCES.md`](SOURCES.md).
- **AI-assisted workflow disclosure:** Research synthesis, code implementation, auditing, and documentation involved AI coding and research assistants (Perplexity, Claude, GPT-6.3 Astra, and Antigravity) guided and reviewed by the project owner. No automated output is presented as human clinical research or independent legal review.

## 20. License

**Project code license:** *Pending owner selection (no license file has been added yet).* Until a license is explicitly chosen, all rights remain with the repository owner for original code and documentation. Third-party dependencies, `u2netp.onnx` (Apache-2.0), and Wikimedia Commons sample photographs (`SOURCES.md`) remain under their respective upstream licenses.
