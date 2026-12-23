# Consolidated Research Findings & Corrections

This document connects the most consequential research findings and cross-agent corrections directly to design and implementation decisions inside `wardrobe-intelligence/`.

---

## 1. Key Findings Translated Into Product Decisions

| Finding | Evidence Class | Product Decision Implemented |
|---|---|---|
| Hard constraints vs soft preferences are conflated when apps return "random" looks | User reports (3 apps) + engineering design | Hard filter runs first (`ready`, `not_deleted`, locks, exclusions, closed footwear, formality floor, user bans). Aesthetic factors are soft, inspectable, and reliability-weighted. |
| Single-photo body measurements show wide individual error (±6.6–±12.9 cm waist LOA in controlled dual-view study) | Bounded finding (Grade A, Graybeal 2023) | **Removed** body measurement from photos. All measurements are optional manual inputs. |
| FFIT vs SizeUK definitions reassigned up to 40% of 1,679 scans | Bounded finding (Grade B, Parker 2021) | **Removed** compulsory body-shape classifications. |
| Colour harmony & preference vary by task (blend vs accent) and culture | Bounded finding (Grade A/B, Gray 2014, Schloss 2011, Taylor 2013) | CIELAB/CIELCh + ΔE2000 measure colour objectively; harmony bonuses remain soft heuristics with user feedback (`Beta(2,2)`). Automated skin/seasonal typing is deferred/rejected. |
| `rembg` default call loads `bria-rmbg` (CC BY-NC 4.0) when `session=` is omitted | Verified static code inspection | Bypassed `rembg`; run `onnxruntime` directly with **`u2netp.onnx` (4.4 MB, Apache-2.0)** + classical CIELAB border fallback. |
| `fashn-vton-1.5` unconditionally invokes `fashn-human-parser` (SegFormer §3.3 NC) even in segmentation-free mode | Verified static code inspection (`pipeline.py`) | Try-on deferred from MVP; clearly documented that Apache-2.0 core alone does not clear the full runtime graph. |
| Retail ethnic classification (IndoFashion, 88.43%) confuses kurtas and gowns and doesn't guarantee home-photo accuracy | Bounded finding (Grade A) | Owner always confirms category and role; `classifier.py` is explicitly labelled as heuristic palette/texture extraction. |
| Setup time and tedious tagging drive churn across wardrobe apps | User reports (180-card sample) | Built batch upload, zero required fields, background processing, real byte progress, editable detected tags, and reversible manual archive. |
| Existing apps already claim explanations, weather, and gap shopping | Verified store snapshots (2026-12-23) | Focus prototype value on local-first ownership, hard-constraint honesty, owned-swap alternatives, and explicit attribute provenance. |

---

## 2. Major Cross-Agent Disagreements & Corrections Resolved

| # | Topic | Earlier Claim | Verified Correction |
|---|---|---|---|
| 1 | Competitor prices/ratings | Third-party USD comparison blogs | Replaced with country-labelled India/US App Store & Play snapshots (`2026-12-23`). |
| 2 | `rembg` licence | "MIT end-to-end" | MIT wrapper only; omitted `session=` resolves to `bria-rmbg` (CC BY-NC 4.0). |
| 3 | FASHN VTON 1.5 | "Apache-2.0 clear" | Core Apache-2.0; `pipeline.py` calls restricted parser (`SegFormer §3.3`). |
| 4 | Fashionpedia `val2020` image licence | "803/1,158 (69.3%) CC BY-NC*" | Counting script & raw file absent — **excluded as unverified**, pending reproducible recount. |
| 5 | Smartphone body precision | "~1–2.5 cm from one selfie" | Repeatability (0.5–1.9 cm) ≠ individual agreement (±6.6–±12.9 cm) and required controlled dual views. |
| 6 | Fixed palette vetoes | Hard 60/30/10 penalties & ΔE=8 merges | Replaced with soft, configurable, reliability-weighted scoring. |
| 7 | Outfit count per request | Conflicting: 3 vs 5–10 | Default **3 meaningfully diverse outfits** (up to 5 configurable) via weighted Jaccard (`λ = 5`). |
| 8 | Hosted cost estimates | Unreconciled estimates & universal break-even | Recomputed 4-scale cost model; MVP operates at **$0 recurring API cost** locally. |
| 9 | LookMate year | Semantic Scholar snippet `"2018th ISCID"` | Metadata artifact; IEEE/DOI confirm **2025** (`10.1109/ISCID68789.2025.00017`). |
| 10 | Barthes TOC entry #3 | TCDC library record printed `"worlds"` | Cross-checked TOC copies confirm **`"Between Things and Words"`**. |
| 11 | Personal use vs licence terms | Blanket assumption personal use ignores all licences | Terms vary (CC BY-NC vs research/eval-only); MVP deliberately chose clean Apache-2.0/MIT components regardless. |

---

## 3. Empirical Findings From Prototype Testing (Metadata Only)

Running the prototype locally also surfaced concrete data-quality and ML-readiness evidence (recorded in [`../docs/DATA_QUALITY_REPORT.md`](../docs/DATA_QUALITY_REPORT.md)):
- **Coarse aspect-ratio misclassification:** One real cropped user test upload (`"Black tee"`, subsequently deleted) was automatically predicted as `shoes`, reinforcing why unvalidated heuristics must never be saved as confirmed facts.
- **Lightweight cutout edge artefact:** `u2netp.onnx` kept the enclosed white triangle between legs on `chino_pants.jpg`.
- **Soft-delete storage retention:** `DELETE /api/garments/{id}` keeps 5 soft-deleted garments' media files on disk until explicit selective erase runs.
