# API Map — Wardrove Frontend ↔ Backend

**Generated from actual backend source:** `wardrobe-intelligence/backend/app/main.py`, `schemas.py`, `database.py`, `services/*.py`. Zero guessed field names.
**Base URL in dev:** Relative paths (`/api/...`, `/media/...`) proxied by Vite (`frontend/vite.config.ts`) to `http://127.0.0.1:8000`.
**Auth / multi-user note:** Single local owner right now (no login endpoints). Database access lives inside `app/database.py` + service modules so an `owner_id` column and auth middleware can be added later.

---

## 1. Existing Endpoints (Verified in Code)

| Screen Action | Method & Path | Request Body / Query | Response | Errors |
|---|---|---|---|---|
| Health / offline check | `GET /api/health` | — | `{ status, version, onnx_model_present, onnx_model_name, categories }` | Network failure → show backend-offline state |
| Category & colour metadata | `GET /api/meta` | — | `{ categories, category_roles, weight_presets, default_weights, colour_reference, colour_hex_map }` | — |
| Load Wardrobe grid | `GET /api/garments` | `?search=&category=&state=&color=&occasion=&include_archived=false&target_date=` | `{ count, items: Garment[] }` | — |
| Item detail | `GET /api/garments/{garment_id}` | Path `garment_id` | `Garment & { state_events: StateEvent[], outfits_using: OutfitSummary[] }` *(outfits_using added below)* | `404 Garment not found.` |
| Add garment manually | `POST /api/garments` | JSON `GarmentCreate` (`name`, `category`, optional colour/fit/fabric/pattern/formality/occasions/seasons/etc.) | `201 Garment` | `422` validation |
| Upload garment photo + cutout | `POST /api/garments/upload` | `multipart/form-data`: `file` (required), `name`, `category`, `remove_bg` (default `true`), `formality`, `occasions`, `notes`, optional `is_sample`, `color_main`, `pattern`, `fit`, `fabric`, `seasons` | `201 Garment & { duplicate_warning? }` | `400 InvalidImageError` (empty, >15 MB, invalid extension/format, corrupt, pixel bomb) |
| Retry / skip background removal | `POST /api/garments/{garment_id}/reprocess` | `?prefer_onnx=true` (`false` runs classical CIELAB cutout) | `Garment` (preserves `user_confirmed` attributes!) | `404`, `400` no original saved |
| Edit garment attributes | `PATCH /api/garments/{garment_id}` | JSON `GarmentUpdate` (partial; every supplied field becomes `user_confirmed`) | `Garment` | `404` |
| Delete garment | `DELETE /api/garments/{garment_id}` | Path `garment_id` | `{ deleted: true, id }` (marks garment deleted + **marks missing piece on saved outfits — upgraded below**) | `404` |
| Mark washing / ready / drying / repair | `POST /api/garments/{garment_id}/state` | JSON `{ state, effective_from?, effective_until?, note? }` | `201 { event, garment }` | `404`, `422` invalid state |
| Today recommendations | `POST /api/recommendations` | JSON `OutfitContext` (`occasion`, `time_of_day`, `season`, `weather`, `temperature_c`, `indoor_ac`, `activity`, `formality_target`, `require_closed_footwear`, `strict_formality`, `vibe`, `preferred_style`, `comfort_priority`, `template_preference`, `locked_garment_ids`, `excluded_garment_ids`, `max_results`, `weight_preset`, `target_date`, `include_optional_layer`) | `{ context, weights_used, diversity_lambda, total_candidates_checked, total_feasible, rejected_summary, locked_issues, outfits: RecommendedOutfit[], gap_analysis, disclaimer }` | `422` validation |
| List saved / worn outfits | `GET /api/outfits` | `?favourite_only=false&status=` | `{ count, items: SavedOutfit[] }` | — |
| Save / wear outfit | `POST /api/outfits` | JSON `SavedOutfitCreate` (`title`, `template`, `garment_ids`, `context`, `score_total?`, `evidence_coverage?`, `explanation?`, `is_favourite`, `status`) | `201 SavedOutfit` | `400` missing garment ID |
| Update outfit (favourite / worn / rename) | `PATCH /api/outfits/{outfit_id}` | JSON `SavedOutfitUpdate` (`title?`, `description?`, `is_favourite?`, `status?`) | `SavedOutfit` | `404` |
| Delete saved outfit | `DELETE /api/outfits/{outfit_id}` | Path `outfit_id` | `{ deleted: true, id }` | `404` |
| Record feedback | `POST /api/feedback` | JSON `FeedbackCreate` | `201 Feedback` | `422` |
| Undo feedback | `POST /api/feedback/{feedback_id}/undo` | Path `feedback_id` | `{ undone: true, id }` | `404` |
| List active feedback | `GET /api/feedback` | — | `{ items: Feedback[] }` | — |
| Load / save profile & prefs | `GET /api/profile` · `PUT /api/profile` | `UserProfileIn` (all optional; includes `theme` added below) | `UserProfileOut` | `422` |
| Load / save scoring weights | `GET /api/scoring-config` · `PUT /api/scoring-config` | `ScoringWeightsIn` | `{ weights, diversity_lambda, updated_at, presets? }` | `400` zero sum |
| Wishlist CRUD | `GET/POST /api/wishlist`, `PATCH/DELETE /api/wishlist/{id}` | `WishlistItemCreate` / `WishlistItemUpdate` | Wishlist items | `404` |
| JSON backup export | `GET /api/export` | — | `application/json` attachment `wardrove_backup.json` | — |
| Serve stored media | `GET /media/{folder}/{filename}` | `folder` in `originals`, `processed`, `thumbnails` | Image bytes | `400` traversal, `404` missing |
| Starter sample loader (legacy sprites) | `POST /api/seed-sample` | — | `{ created_count, items }` | — |

---

## 2. Gaps Identified & Implemented in Redesign Integration

| Gap | Screen Need | New / Updated Endpoint or Column | Status |
|---|---|---|---|
| No `is_sample` flag on `garments` | Remove sample items in one action without touching owner items | Add `garments.is_sample INTEGER NOT NULL DEFAULT 0` (auto-migration) + accept `is_sample` on `/api/garments/upload` & expose in `GarmentOut` | Implemented & tested |
| No `theme` persistence in DB | Settings theme switch + Preferences erase | Add `user_profile.theme TEXT NOT NULL DEFAULT 'light'` (auto-migration) | Implemented & tested |
| Deleting a garment cascaded away `outfit_members` silently | *"Keep those outfits and mark the missing piece"* | Add `outfit_members.is_missing` & `missing_label`; deleting/erasing garments marks affected members missing instead of deleting outfits | Implemented & tested |
| No `outfits_using` on Item detail | *"outfits that use it"* | Return `outfits_using: [{ id, title, status, is_favourite, worn_at }]` in `GET /api/garments/{id}` | Implemented & tested |
| No Planner table or API | *"Planner: the week, one row per day"* | Add `planner_entries` table + `GET /api/planner`, `PUT /api/planner/{plan_date}`, `DELETE /api/planner/{plan_date}` | Implemented & tested |
| Export JSON only (no images) | *"Offer a data export (JSON and images) first"* | Add `GET /api/export/zip` streaming `wardrove_backup.json` + all media files | Implemented & tested |
| No selective erase preview or execution | Settings **"Erase data"** with checkboxes, DB counts, affected outfits, keep/erase summary | Add `POST /api/erase/preview` & `POST /api/erase` (tested on isolated DB copy only!) | Implemented & tested |
| `POST /api/garments/upload` didn't accept edited optional attrs | Add Item editable detected details in one save | Accept optional `color_main`, `color_main_hex`, `pattern`, `fit`, `fabric`, `seasons`, `is_sample` on upload; also support `skip` background removal (`remove_bg=false`) and blank name fallback | Implemented & tested |
| `Add item` button-to-progress needs real upload bytes | *"show actual bytes sent, then a separate Removing background state"* | Implemented in `frontend/src/api.ts` using `XMLHttpRequest` `upload.onprogress` → phase flips to `"Removing background"` until server responds | Implemented & tested |
