# Research Methodology

This document records how evidence was collected, verified, reconciled across multiple research passes, graded for reliability, and translated into product requirements and code.

---

## 1. Workflow & Provenance Separation

Research proceeded in four distinct phases:

1. **Exploratory discovery (Perplexity + owner prompts):** Generated initial market, dataset, colour-theory, and academic leads (partial dossier + 89 prior URL leads).
2. **Product & technical drafting (Claude + prior Antigravity reports):** Framed initial styling taxonomy, contextual recommendation goals, repository shortlist, licensing warnings, and cost estimates.
3. **Structured audit and desk synthesis (GPT-6.3 Astra):** Audited all 89 prior URLs against primary sources, built a 299-row evidence ledger, inspected 25/28 OSS repositories at source-code level, screened 180 public app reviews, recalculated hosted costs, and documented explicit research gaps.
4. **Verification, gap closure, and MVP translation (Antigravity continuation):** Closed selected metadata gaps (LookMate DOI, Farr Ch. 1–6 TOC, Barthes `"Between Things and Words"` wording fix, Wada Vol. 2 cross-check), chose a disk-constrained Apache-2.0 CPU stack (`u2netp.onnx` + SQLite + FastAPI), implemented the deterministic engine, and created this auditable repository structure.

> **Disclosure:** AI tools accelerated desk retrieval, auditing, coding, and documentation formatting. Every factual limitation, access boundary, and unverified claim is explicitly labelled rather than smoothed over.

---

## 2. Evidence Classification Rules

Each claim is tagged according to what the underlying record actually establishes:

| Class | Meaning | Example |
|---|---|---|
| **Verified fact** | Narrow primary record: statute date, DOI, licence clause, exact source line, or reproducible arithmetic | `rembg` omitting `session=` invokes `bria-rmbg`; cost formula totals |
| **Bounded research finding** | Result valid only within the study's stimuli, sample, and protocol | Graybeal et al. (n=115) controlled waist precision vs wide agreement limits |
| **Official vendor claim** | Published by an app/model owner; high confidence as a description, unverified in field performance | Store listings, release notes, vendor FPS benchmarks |
| **User report** | Public storefront review testimony; unverified root cause, non-representative | 180-card convenience sample surfacing test cases (e.g., excluding scrubs) |
| **Expert convention / historical reference** | Practitioner rubric or archival design corpus — not an empirical law | Rees 21-chapter closet workflow; Wada 1930s colour plates |
| **Hypothesis / analyst judgement** | Proposed scoring weights, UX trade-offs, and time-saving targets awaiting owner trial | Jaccard λ=5, Beta(2,2) smoothing, 21-day habit experiment |

---

## 3. Scholarly Grading Rubric (A / B / C)

Applied across the 42 annotated scholarly works (see [`LITERATURE_REVIEW.md`](LITERATURE_REVIEW.md)):

- **Grade A:** Method, stimuli, sample, and results sections (or author PDF) directly inspected. High confidence in the stated result *within its protocol*.
- **Grade B:** Primary publisher abstract, PubMed record, or manuscript summary inspected. Moderate confidence.
- **Grade C:** Indexed metadata, secondary abstract, or partial snippet only. Used strictly for directional awareness, never hard rules.

**Selection bias note:** Retrieval was targeted by topic, DOI, and competing claims across open web indexes (arXiv, PubMed, CVF, ECVA, PLOS, IEEE, ACM, Springer, Cambridge, publisher sites). It is **not** a systematic PRISMA review and did not export subscription databases (Scopus, Web of Science, full IEEE Xplore/ACM DL).

---

## 4. Competitor Review Screening Protocol

- **Sample:** 9 active wardrobe apps × 20 public review cards = **180 records** (159 Apple App Store, 21 Google Play).
- **Inclusion:** Non-duplicate card bodies per app, excluding developer replies. Displayed Play cards selected first; Apple cards prioritized undated/recent explicit years, India storefront first on ties.
- **Fields captured:** App, platform, storefront (`IN`, `US`, `GB`, `AU`, `CA`, `NZ`, `unspecified`), displayed date string (preserving missing years), capture order, source ID, single short analyst signal label.
- **Privacy:** Reviewer names and full verbatim copyrighted bodies omitted from published CSV summaries.
- **Limitation:** This is a **convenience sample** designed to discover concrete regression tests (e.g., work-only exclusions, trip-only pools, upload retries). It **cannot** estimate population defect prevalence, satisfaction rates, or country comparisons.

---

## 5. Deduplication & Source Counting

- Unique URL strings define the primary denominator in [`../data/source_inventory.csv`](../data/source_inventory.csv) (315 rows, 315 unique URLs).
- Preprint + journal versions of the same scholarly work are counted **once** in the 42-work bibliography.
- Failed requests and duplicate blog mirrors do not inflate counts.
- Two separate metrics track source maturity: **timeliness** (103/315 dated = 32.7%) and **reliability** (`high` + `medium` = 165/315 = 52.4%). See [`../docs/DATA_QUALITY_REPORT.md`](../docs/DATA_QUALITY_REPORT.md).

---

## 6. Software & Licence Inspection Method

- Inspected code directly on upstream GitHub branches (`blob/main/...` or `master`) and Hugging Face model cards — separating **repository code licence**, **model weight licence**, **downstream dependency licence**, and **training dataset rights**.
- No upstream try-on or large vision checkpoints were downloaded or benchmarked locally prior to MVP selection.
- Static inspection confirms code paths at snapshot time; moving branches can change without notice.
