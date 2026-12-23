# Open Research Questions & Unresolved Risks

**Status:** Active register of unknowns, contradictions, and unexecuted empirical validations. Nothing listed here is represented as solved.

---

## 1. High-Priority Empirical Product Questions

| ID | Question | Smallest Useful Test | Current Status |
|---|---|---|---|
| OQ-01 | Does daily outfit suggestion save more weekly time than logging and correcting garments costs? | Run a 21-day personal trial logging active setup seconds, corrections, acceptance, and swaps | Template ready; **0 days logged** |
| OQ-02 | How well do `u2netp.onnx` vs larger CPU/GPU models (`BiRefNet`, `SAM 2.1`, `silueta.onnx`) perform on white-on-white, black-on-dark, sheer dupatta, and embroidered garments? | Benchmark cutout IoU and manual correction seconds across 15–30 real phone photos | Open (`chino_pants.jpg` leg-triangle artefact observed) |
| OQ-03 | Does soft deterministic scoring outperform simple category/weather filtering on unseen wardrobes? | Blind A/B comparison on identical feasible outfit pools (rotation vs scored vs feedback-updated) | Open — weights are uncalibrated hypotheses |
| OQ-04 | What lightweight local classifier or multimodal model reliably separates Indian ethnic silhouettes (kurta, kurta set, sari, dupatta, Nehru jacket) on home photos? | Evaluate zero-shot FashionCLIP/SigLIP or fine-tuned IndoFashion subset on private test photos | Open (current `classifier.py` aspect-ratio heuristic misclassified `"Black tee"` as `shoes`) |
| OQ-05 | What correction cadence keeps partial wardrobes (5, 15, 30 items) useful without false "missing piece" fatigue? | Test gap suppression thresholds across incremental onboarding checkpoints | Open |

## 2. Theoretical & Cross-Cultural Gaps

- **OQ-06 · Colour harmony & seasonal typing (`Contradictory`):** Psychophysical studies show task-dependent effects (blend vs accent) and cross-cultural differences (`UK` vs `Himba`), leaving no validated universal seasonal-palette algorithm.
- **OQ-07 · Indian regional/occasion diversity:** Initial templates assume a narrow kurta/smart-casual baseline. Multi-region attire (sari/blouse pairing, regional monsoon fabrics, wedding function sequences, workplace norms) requires real owner/stylist validation rather than stereotypes.
- **OQ-08 · Unread books (0/8 full texts):** Farr chapters past Ch. 6 and Avery (208 pp) vs Gotham (197 pp) imprint discrepancy remain unresolved; calibrated ICC/CMYK swatches for Wada Vol. 1 & 2 and licensed digital plates for Albers/Gurney/Rees/Arnold/Barthes remain unacquired.

## 3. Data, Evaluation & Licensing Gaps

- **OQ-09 · Fashionpedia `val2020` licence recount:** Earlier report cited `803/1,158 (69.3%)` CC BY-NC* images without supplying the counting script or raw snapshot. Excluded until reproducibly recomputed.
- **OQ-10 · Stale/rolling sources:** **212 of 315 (67.3%)** inventory URLs lack a stable publication date (app listings, rolling docs, live pricing). Refresh dates prior to any commercial decision.
- **OQ-11 · Reliability split:** **150 of 315 (47.6%)** sources carry `medium_low` or `low` reliability (storefront cards, review headers, secondary extracts). Avoid basing hard architecture claims solely on these records.
- **OQ-12 · Commercial clearance (if ever distributed):** Transitive checkpoint/training-dataset rights, Open-Meteo commercial tier, processor DPAs, and legal counsel review under India DPDP / GDPR remain unperformed.
- **OQ-13 · Soft-delete storage cleanup policy:** Decide whether `DELETE /api/garments/{id}` should immediately delete orphaned image files or retain them for an undo window before scheduled pruning.
- **OQ-14 · Browser QA re-capture:** Capture fresh screenshots confirming the 6 post-QA polish fixes (single-instance trade-off note, middot removal, 3-piece hero span, score-row alignment, builder `Remove` nowrap, mobile Planner 3-col grid).
