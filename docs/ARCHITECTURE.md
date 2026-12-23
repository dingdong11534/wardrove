# System Architecture

**Status:** Implemented local-first single-owner prototype (`wardrobe-intelligence/`). Cloud scaling paths below are design proposals, not deployed infrastructure.

## 1. High-Level Component Architecture

```mermaid
flowchart LR
    U["Owner Browser\n(360px phone / 1280px desktop)"] --> FE["React 19 + TypeScript + Vite\n7-token CSS + Motion"]
    FE -->|"/api/* & /media/*\n(Vite dev proxy)"| API["FastAPI Backend\n127.0.0.1:8000"]

    API --> IMG["image_processing.py\nu2netp.onnx + CIELAB fallback\nEXIF strip + safe paths"]
    API --> CLS["classifier.py\nCIELAB k-means palette\npattern & aspect hint"]
    API --> REC["recommendation_engine.py\nHard constraints + reliability score\nJaccard diversity + gap diagnosis"]
    REC --> COL["colour_engine.py\nsRGB->Lab/LCh + CIEDE2000\nvisible-area shares"]
    API --> SVC["wardrobe_service.py\nerase_service.py\nbackup_service.py"]

    SVC --> DB[("SQLite 3 (WAL)\nforeign keys ON\n9 relational tables")]
    IMG --> FS[("Local Media Store\noriginals / processed / thumbnails")]
    REC --> DB
    CLS --> IMG
```

## 2. Module Responsibilities

| Layer | Path | Responsibility |
|---|---|---|
| Entry & API | `backend/app/main.py` | HTTP routes, multipart upload handling, safe `/media/` serving, CORS (loopback), JSON/ZIP export, erase endpoints |
| Config | `backend/app/config.py` | Environment overrides, category-to-role map (39 categories), closed/open footwear sets, weight presets |
| Persistence | `backend/app/database.py` | SQLite WAL connection factory, schema creation, idempotent migrations (`is_sample`, `theme`, nullable `outfit_members.garment_id` + `is_missing`) |
| Validation Contracts | `backend/app/schemas.py` | Pydantic v2 request/response models (including `EraseExecuteRequest` requiring literal `confirm: "ERASE"`) |
| Image Pipeline | `backend/app/services/image_processing.py` | Byte/format/pixel-limit validation, EXIF orientation & stripping, `u2netp.onnx` session (2 CPU threads), border-connected CIELAB fallback, conservative 6% margin crop |
| Feature Extraction | `backend/app/services/classifier.py` | Dominant palette extraction (CIELAB k-means), spatial edge variance pattern estimator, low-confidence aspect-ratio category hint |
| Colour Intelligence | `backend/app/services/colour_engine.py` | D65 sRGB→XYZ→CIELAB→CIELCh, exact CIEDE2000 (ΔE00), hue wraparound, neutral suppression (`C* < 10`), approx PCCS tone labels, outfit palette relations |
| Recommendation Engine | `backend/app/services/recommendation_engine.py` | Template expansion, hard constraint checks (`pass/fail/unknown`), reliability-adjusted scoring, weighted Jaccard diversity, deterministic explanations, gap diagnosis |
| Wardrobe & State | `backend/app/services/wardrobe_service.py` | CRUD, dated `garment_state_events`, `user_confirmed > auto_estimated` precedence, wear stats & cost per wear, soft-delete tombstones marking affected outfits missing |
| Backup & Erase | `backend/app/services/backup_service.py`, `erase_service.py` | Portable JSON & ZIP exports; preview + atomic selective erasure with unreferenced media cleanup |
| Typed Client | `frontend/src/api.ts` | Single HTTP/XHR client (actual upload byte progress + `"Removing background"` phase, typed `ApiError` with offline flag) |
| Active UI Screens | `frontend/src/views/*Screen.tsx` | `TodayScreen`, `WardrobeScreen`, `AddItemScreen`, `ItemDetailScreen`, `OutfitBuilderScreen`, `PlannerScreen`, `SettingsScreen` |

## 3. Data Flow — Photo Upload to Outfit Suggestion

```mermaid
sequenceDiagram
    participant User
    participant Add as AddItemScreen
    participant API as FastAPI
    participant CV as image_processing + classifier
    participant DB as SQLite + Media FS

    User->>Add: Select photo batch
    Add->>API: POST /api/garments/upload (XHR progress %)
    API->>CV: Validate bytes, strip EXIF, run u2netp.onnx
    Note over Add: UI shows "Removing background"
    CV-->>API: RGBA cutout, thumbnail, Lab palette, hints
    API->>DB: Save original untouched + cutout + auto_estimated attrs
    API-->>Add: 201 Garment (method + provenance)
    User->>Add: Edit detected tags & Save changes
    Add->>API: PATCH /api/garments/{id}
    API->>DB: Record user_confirmed attrs (survive reprocessing)
```

## 4. Database Architecture (SQLite Normalized Schema)

Key tables (full column definitions in [`DATA_DICTIONARY.md`](DATA_DICTIONARY.md)):
- `garments` (physical items, `is_sample`, `active_status` tombstone, image paths, `processing_method`, `revision`)
- `garment_attributes` (append-only provenance history per field: `auto_estimated` vs `user_confirmed` vs `system`)
- `garment_state_events` (effective-dated availability intervals: `ready`, `washing`, `drying`, `repair`, `packed`, `lent`, `misplaced`, `reserved`)
- `user_profile` (singleton `id=1`, optional preferences + persisted `theme`)
- `outfits` + `outfit_members` (relational join table with `is_missing` & `missing_label` for graceful garment deletion)
- `planner_entries` (`plan_date` PK → `outfit_id` FK `ON DELETE SET NULL`)
- `outfit_feedback` (reversible `is_undone` explicit feedback driving `Beta(2,2)` priors)
- `wishlist_items` (optional persistent role gaps)
- `scoring_config` (configurable weights normalized to 100 + `diversity_lambda`)

## 5. Multi-User Evolution Path (Not Implemented Yet)

Keeping all DB queries inside `database.py` and `services/` prepares for future multi-user support:
1. Introduce `owners` table + OIDC authentication middleware.
2. Add `owner_id` column and composite foreign keys across `garments`, `outfits`, `planner_entries`, `wishlist_items`, `user_profile`, and `scoring_config`.
3. Migrate SQLite → managed PostgreSQL (e.g., Neon/Supabase) and local `data/media/` → private S3-compatible object storage with short-lived signed URLs.

## 6. Legacy Files Retained in Repository

Earlier first-pass MVP components remain in `frontend/src/` unused by `App.tsx`: `WardrobeView.tsx`, `OutfitStudioView.tsx`, `SavedView.tsx`, `ProfileView.tsx`, `GarmentCard.tsx`, `GarmentModal.tsx`, `OutfitCard.tsx`, `UploadDrawer.tsx`, `GapPanel.tsx`, `index.css`. Removing them is tracked in `ROADMAP.md`.
