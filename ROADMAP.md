# Roadmap — Wardrobe Intelligence

Development is sequenced by **evidence milestones** rather than arbitrary calendar commitments. Nothing marked *Planned* or *Deferred* is represented as built.

---

## Completed Foundation (v0.1 Local Prototype)

- [x] Preserve and audit multi-agent desk research corpus (`315` unique source records, `42` scholarly works, `28` OSS audits, `180` coded competitor reviews).
- [x] Build local-first FastAPI + SQLite (WAL, schema v1.1.0) + React 19/TypeScript/Vite application with zero paid API dependencies.
- [x] Integrate direct `onnxruntime` CPU inference with `u2netp.onnx` (4.4 MB, Apache-2.0) + CIELAB border-connected fallback and non-destructive original preservation.
- [x] Implement deterministic `colour_engine.py` (sRGB → CIELAB/CIELCh + CIEDE2000) and `recommendation_engine.py` (hard constraints, soft reliability-weighted factors, `Beta(2,2)` feedback, weighted Jaccard diversity, gap diagnosis).
- [x] Complete 7-screen UI obeying the strict 7-token light/dark palette (`Schibsted Grotesk`, `motion`, borderless 4:5 grid), wired end to end to the real backend.
- [x] Add `is_sample` tagging, 11 attributed Wikimedia Commons CC/PD sample photos, weekly `planner_entries`, missing-piece preservation on garment delete, JSON + media ZIP export, and selective `Erase data` with preview & hold-to-confirm.
- [x] Establish data strategy, governance, dictionary, quality report, AI readiness assessment, reproducible EDA script/charts/notebook, and portfolio documentation.

---

## Next Up — Stabilization & Empirical Validation

- [ ] **Browser QA re-capture:** Re-verify and capture screenshots for the 6 final CSS/copy polish fixes (`Today` trade-off dedup, middot removal, 3-piece hero span, score-row column width, builder `Remove` nowrap, mobile Planner 3-col grid).
- [ ] **Soft-delete media pruning:** Decide undo window vs immediate deletion of unreferenced image files left on disk by `DELETE /api/garments/{id}` (currently 5 retained records in local dev DB).
- [ ] **Remove unused legacy views:** Clean up superseded pre-redesign components in `frontend/src/` (`WardrobeView.tsx`, `OutfitStudioView.tsx`, `SavedView.tsx`, `ProfileView.tsx`, `GarmentCard.tsx`, `GarmentModal.tsx`, `OutfitCard.tsx`, `UploadDrawer.tsx`, `GapPanel.tsx`, `index.css`) once QA sign-off is complete.
- [ ] **21-day personal trial:** Run the owner comparison trial logging setup seconds, corrections, wear acceptance, and swaps to measure net weekly value (OQ-01).
- [ ] **Choose & execute hosting option:** After signing into Vercel, select Option A (Vercel frontend + persistent-disk backend host), Option B (Postgres + S3/R2 migration), or Option C (read-only showcase) from [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

---

## Near-Term Engineering & ML Improvements

- [ ] **Replace coarse aspect-ratio category guesser:** Evaluate zero-shot FashionCLIP/SigLIP or a lean fine-tuned IndoFashion classifier on real phone photos (fixes defects like cropped black tee → `shoes`).
- [ ] **Cutout benchmarking:** Test `u2netp.onnx` vs `silueta.onnx` / `BiRefNet` / `SAM 2.1` on difficult photos (white-on-white, black-on-dark, sheer dupatta, enclosed trouser gaps).
- [ ] **UI layer-occlusion toggle (F30):** Expose open/closed wear mode per outfit so colour/area scoring adjusts dynamically.
- [ ] **Trip-only packing pool (`F_TRIP_SCOPE`):** Constrain recommendations to packed garments during trips.
- [ ] **Owner-scoped auth (only if multi-user):** Add authentication middleware and `owner_id` filtering across centralized `database.py` + service modules before any public multi-user deployment.
- [ ] **Automated CI checks:** Add GitHub Actions running `pytest`, `tsc -b && vite build`, `gitleaks`, and markdown link verification once the remote repository is live.

---

## Long-Term Research Directions (Not Committed)

- [ ] **Indian regional & ceremony templates (F31):** Co-design editable templates for sari/blouse sets, regional monsoon wear, and multi-function weddings with real users/stylists.
- [ ] **Calibrated palette inspiration:** Incorporate ICC/CMYK-characterized Sanzo Wada Vol. 1 & 2 palettes (never scraped web hex tables) as optional inspiration, preserving cultural provenance.
- [ ] **Read selected full book chapters:** Complete reading of priority chapters across Rees, Albers, Gurney, Farr, Barthes, and Arnold to replace synopsis-level notes.
- [ ] **Reproducible Fashionpedia licence recount:** Run and publish a verification script resolving the prior unverified `803/1,158` figure.
- [ ] **Evaluation harness for learned rankers:** Only introduce pairwise/transformer ranking (e.g., OutfitTransformer) after gathering sufficient real owner preference labels to test lift over the deterministic baseline.

---

## Explicitly Deferred / Rejected

- **Compulsory body-shape typing** — rejected due to protocol sensitivity (Parker et al., 2021).
- **Single-selfie cm body measurement** — rejected due to wide individual agreement limits (Graybeal et al., 2023).
- **Automated skin/seasonal colour typing** — deferred/rejected; keep palette preference user-controlled.
- **Photorealistic virtual try-on in daily flow** — deferred (heavy GPU, NC/parser licensing constraints, unverified fit fidelity).
- **Ads, affiliate links, or shopping-first push** — out of scope by design.
