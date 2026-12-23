# Recommendation Evaluation & Test Results

**Important Disclosure:** No real-world human accuracy percentage, conversion lift, or scientific aesthetic validity is claimed here. Evaluation currently verifies **deterministic logic invariants, security boundaries, arithmetic exactness, and real runtime failure modes**.

## 1. Automated Backend Test Suite (`pytest -v`)

Executed against Python 3.12.16 (`backend/tests/test_wardrobe_intelligence.py` and `backend/tests/test_new_endpoints.py`) on isolated temporary SQLite databases and media directories.

**Latest Recorded Run (2026-12-23): `7 passed, 1 warning in 2.07s`**
*(Warning: Starlette deprecation notice regarding `httpx` vs `httpx2` in `TestClient`.)*

| Test Name | Scenarios Covered | Result |
|---|---|---|
| `test_astra_exact_ranking_trace` | Replays all **36 rows** (6 look-scenario pairs: A/B/C × wet/dry) of `ranking_trace.csv` (T12) — exact match `80.75 / 80.50 / 81.50` (wet) and `75.75 / 86.00 / 79.00` (dry) within `1e-3` | **PASS** |
| `test_colour_math_and_wraparound` | Circular hue wraparound (`358°↔2° = 4°`), `ΔE00(x,x)=0`, neutral hue suppression (`C*<10`), white lightness retention, multi-colour secondary accents | **PASS** |
| `test_upload_processing_and_security` | Rejects `.txt` and spoofed PNG bytes (`400`), blocks path traversal (`resolve_safe_media_path`), produces RGBA PNG cutout, preserves `user_confirmed` colour across reprocessing (T14) | **PASS** |
| `test_end_to_end_recommendation_and_gaps` | T01 empty closet, T02 kurta lock, T03 stone drying & navy hem warning, T04 sole closed shoes washing (`temporary_unavailable`, empty wishlist!), T05 new clean shoes restore sets, T06 identical physical copies independent in wash, T07 manual rain (no GPS), T08 no profile/images, T13 feedback undo, T15 soft delete tombstone, JSON backup v1.1.0 | **PASS** |
| `test_sample_seed_and_search_filter` | Idempotent sample starter seeding, keyword search (`kurta`), category filtering (`trousers`) | **PASS** |
| `test_planner_zip_export_and_outfits_using` | Upload `is_sample` flag, `outfits_using` on item detail, Planner upsert/list, ZIP export (`wardrove_backup.json` + `media/*`), sample erase keeping outfits with `missing_pieces`, theme persistence, wear-history/planner/preferences/everything selective erase | **PASS** |
| `test_erase_requires_explicit_confirm` | `POST /api/erase` rejects non-`"ERASE"` confirmation token with HTTP `422` | **PASS** |

## 2. Live Integration & Build Verification

- **Frontend TypeScript + Vite build (`npm run build`):** Passed cleanly in **2.32s** (`dist/assets/index-*.js`: `427.85 kB` / `134.50 kB` gzip; CSS: `19.96 kB` / `4.30 kB` gzip).
- **Live Vite Proxy Smoke Check (`127.0.0.1:5173` → `127.0.0.1:8000`):** Verified `/api/health`, `/api/garments` (`11` sample items), `/api/recommendations` (`3` outfits, zero middots), `/api/garments/{id}` (`outfits_using` present), `/api/planner` (`200 OK`), `/api/erase/preview` (`11` sample garments), `/api/export/zip` (`19,740,302` bytes valid ZIP).
- **Browser Visual Walkthroughs (Chrome DevTools):**
  - `Wardrobe` & `Add item`: verified at `1280×800` and `360×780`, light & dark (`144/144` requests succeeded, `0` errors, `scrollWidth === clientWidth`).
  - `Today`, `Item detail`, `Outfit builder`, `Planner`, `Settings`: initial captures completed across desktop/mobile/dark before browser subagent hit HTTP `429` quota. Six subsequent layout/copy fixes (duplicate trade-off removal, middot removal, 3-piece hero grid span, score-row column width, builder `Remove` nowrap, mobile Planner 3-col layout) have **not** yet had a second screenshot pass.

## 3. Observed Real Defects (Recorded Honestly)

1. **`classifier.py` aspect-ratio error:** Test upload `"Black tee"` (`g_27de93b5d4e3`) was misclassified as `shoes`.
2. **`u2netp.onnx` enclosed background:** `chino_pants.jpg` retains a white triangle between the trouser legs.
3. **Shadow colour skew:** `Lake Blue Loafers` initially clustered to `black` before manual user correction.
4. **Motion console info warning:** When `prefers-reduced-motion: reduce` is emulated in Chrome, Motion still emits an informational console notice despite `<MotionConfig reducedMotion="user">`.

## 4. Untested / Planned Evaluation Protocol

- **21-day personal trial** (comparing habitual repeat rotation vs contextual ranking on matched weekdays): **0 days logged yet.**
- **Blind colour/composition preference test** and **multi-garment cutout benchmark** (`u2netp` vs `silueta.onnx` vs `BiRefNet`): **pending.**
- **Live multi-file browser file-dialog drag/drop** test measuring UI byte-progress bar timing: **pending** (API multipart upload tested via `pytest` and script).
