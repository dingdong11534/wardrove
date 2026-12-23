# Research Inventory

**Snapshot Date:** 2026-12-23
**Machine-readable companion:** [`../data/source_inventory.csv`](../data/source_inventory.csv) (315 unique rows, 315 unique URLs)

This inventory accounts for the desk-research corpus assembled prior to and during prototype development. Counts measure **material recovered and screened** — not product accuracy or recommendation quality.

---

## 1. Corpus Summary by Origin Collection

| Origin Collection | Records | Description | In Public Repo? |
|---|---:|---|---|
| `astra_evidence_ledger` | 299 | Deduplicated URL-level evidence ledger produced during GPT-6.3 Astra's 7-stage desk-research audit (market, academic, books, repos, licences, cost, privacy) | Summarized in `data/source_inventory.csv`; raw upstream archive kept private |
| `continuation_addendum` | 5 | Verification entries added during Antigravity continuation (LookMate DOI check, Farr TOC, Wada Vol. 2 cross-check, `u2netp.onnx` model source, `onnxruntime` CPU package) | Summarized in `data/source_inventory.csv` |
| `sources_md_sample_photos` | 11 | Wikimedia Commons CC BY-SA 3.0/4.0 and Public Domain garment photos imported as sample items (`is_sample=true`) | Yes — credited in [`../SOURCES.md`](../SOURCES.md) |
| **Total** | **315** | **315 unique URLs, zero duplicate IDs or URLs** | Metadata published; private/copyrighted materials excluded |

### Reconciliation of Prior URL Leads

Before final deduplication, earlier drafts (Perplexity partial dossier + 4 screenshots, Claude blueprint, prior Antigravity reports) contributed **89 URL leads**:
- **38** matched exact addresses retained in the 299-row ledger.
- **20** were recovered via alternative authoritative records (publisher, DOI, official store, or repo file).
- **16** comparison-blog URLs were superseded by direct storefront or policy checks.
- **15** topic leads were rechecked independently without validating the original link.

---

## 2. Corpus Breakdown by Category, Structure, Reliability, and Integration

All counts below are computed programmatically from [`../data/source_inventory.csv`](../data/source_inventory.csv) via [`../data/build_datasets_and_eda.py`](../data/build_datasets_and_eda.py).

| Category | Count | Share |
|---|---:|---:|
| Market (storefronts, policies, reviews, product pages) | 76 | 24.1% |
| Technology (repositories, source files, model cards, docs) | 64 | 20.3% |
| Academic (papers, abstracts, proceedings records) | 43 | 13.7% |
| Terms (licences, dataset agreements, API terms) | 30 | 9.5% |
| Books (publisher, catalogue, and TOC records — 0 full texts) | 23 | 7.3% |
| Bibliography (cross-checks and secondary indices) | 17 | 5.4% |
| Cost and operations | 13 | 4.1% |
| Sample media (Wikimedia Commons CC/PD photos) | 11 | 3.5% |
| Styling and colour | 9 | 2.9% |
| Weights (model cards / checkpoints) | 9 | 2.9% |
| Provenance | 4 | 1.3% |
| Privacy (statutes, Gazette notices, processor docs) | 4 | 1.3% |
| Context and architecture | 4 | 1.3% |
| India (ethnic fashion / local context) | 3 | 1.0% |
| Colour (standards / JCRI) | 3 | 1.0% |
| Open-source (continuation model/runtime checks) | 2 | 0.6% |

| Dimension | Distribution |
|---|---|
| **Structure class** | `unstructured`: 190 (60.3%) · `semi_structured`: 114 (36.2%) · `unstructured_media`: 11 (3.5%) |
| **Timeliness** | Dated records: **103/315 (32.7%)** · Undated / rolling pages: **212/315 (67.3%)** |
| **Reliability rating** | `high`: 144 (45.7%) · `medium`: 21 (6.7%) · `medium_low`: 149 (47.3%) · `low`: 1 (0.3%) |
| **Integration status** | `investigated_not_integrated`: 171 · `investigated_informational`: 123 · `integrated_sample_media`: 11 · `conceptual_reference_only`: 6 · `method_implemented_in_prototype`: 2 · `integrated_in_prototype`: 2 |

---

## 3. Domain Sub-Inventories (Denominators)

| Research Domain | Count | Scope & Boundary |
|---|---:|---|
| Scholarly works | 42 | 38 journal/main-conference venue records, 1 workshop paper, 3 preprints (versions counted once) |
| Recommended books | 8 | 4 usable TOC sequences + 1 qualified library outline + 2 collection records + 1 partial TOC (Ch. 1–6). **0 of 8 full books read.** |
| Competitor products | 11 | 9 active apps + 1 closed experiment (Google Doppl) + 1 separately announced feature (Google Photos Wardrobe). Zero app installs or hands-on timing tests. |
| Coded user reviews | 180 | Convenience sample: 20 per active app (159 Apple, 21 Google Play); 16 explicitly 2026, 73 older, 91 undated year |
| Open-source projects audited | 28 | 26 core + SAM 3 + BiRefNet-V2; 25 of 28 had static source-path inspection. Zero upstream model benchmarks run locally prior to MVP. |
| Model families compared | 20 | 18 core shortlist + 2 follow-ups |
| Datasets reviewed | 9 | Fashionpedia, DeepFashion2, ModaNet, IndoFashion, Polyvore Outfits, VITON-HD, Dress Code, POG, FIT. Zero large datasets downloaded locally. |
| Licence / terms texts | 29 | Distinct terms records (code, model cards, datasets). No formal legal opinion implied. |
| Recommendation factors catalogued | 40 | Structured in [`../data/recommendation_factors.csv`](../data/recommendation_factors.csv): 28 implemented, 3 partially implemented, 5 proposed, 4 deferred/rejected |
| Acceptance / test cases designed | 20 | T01–T20 defined upstream; automated subset executed in `backend/tests/` (see [`../docs/RECOMMENDATION_EVALUATION.md`](../docs/RECOMMENDATION_EVALUATION.md)) |

---

## 4. What Is Intentionally Excluded from Publication

To respect copyright, privacy, and repository hygiene, the following stay strictly outside this public Git repository:
- Full text or scans of copyrighted books (none were obtained or included).
- Raw upstream multi-agent working archives, conversation transcripts, and screenshots of third-party research tools.
- Private user photographs, local SQLite database files (`backend/data/wardrobe.db`), backups (`backend/backups/`), and personal career notes (`docs/PORTFOLIO_EVIDENCE.md`).
- Large downloaded model weights (`u2netp.onnx` — download instructions and SHA-256 verification live in [`../docs/DEPLOYMENT.md`](../docs/DEPLOYMENT.md)).
