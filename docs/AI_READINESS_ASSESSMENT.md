# AI Readiness Assessment

**Assessment Date:** 2026-12-23
**Verdict:** **Ready for transparent, rule-based decision support** with human-in-the-loop editing. **Not ready** for autonomous ML/LLM styling, zero-shot garment tagging without user review, body measurement inference, or virtual try-on.

## 1. Data & Capability Readiness Matrix

| Category | Specific Assets / Factors | Readiness | Rationale |
|---|---|---|---|
| **Ready for deterministic logic** | Physical availability states, locks, exclusions, closed-footwear rules, user disliked bans, cost per wear, exact CIELAB/ΔE00 math, reliability-adjusted scoring | **High** | Fully deterministic, auditable, unit-tested, and safe offline with zero AI hallucinations. |
| **Needs cleaning / transformation** | `source_inventory.csv` rolling dates, uncalibrated smartphone photos (`white balance`, shadows), aspect-ratio category hints, free-text fabric/style/occasion tags | **Medium** | Smartphone lighting shifted `Lake Blue Loafers` to `black` before manual correction; free-text tags need alias normalization (e.g., `"offwhite"` vs `"off white"`). |
| **Requires additional verification** | 149 `medium_low` snippet/abstract/review sources, full text of 8 styling books (0/8 read), Fashionpedia `val2020` image-license audit, Indian multi-region ceremony templates | **Low–Medium** | Cannot calibrate domain defaults or redistribute derived datasets until primary sources are confirmed. |
| **Missing data & research gaps** | Real daily wear logs (0 of 21 trial days complete), longitudinal swap/rejection reasons, non-catalogue Indian garment evaluation set, calibrated Wada ICC/CMYK swatches | **Missing** | Without wearer feedback logs, learned ranking (e.g., OutfitTransformer / pairwise logistic) has no ground-truth target to beat the deterministic baseline. |
| **Requires subjective interpretation** | Colour harmony aesthetics, pattern mixing, silhouette balance, vibe/mood (`minimal` vs `expressive`), cultural dress etiquette | **Human-led** | Empirical studies (Gray 2014, Schloss & Palmer 2011, Taylor 2013) show judgements vary by question and culture. Must stay editable and preference-weighted, never hard rules. |
| **Explicitly deferred / unsafe to automate** | 5-shape body typing vetoes, single-selfie cm measurements, automated skin/undertone seasonal typing, photorealistic virtual try-on fit claims | **Not Ready (Rejected/Deferred)** | Controlled repeatability ≠ casual selfie accuracy (Graybeal n=115); FFIT shape assignments shifted up to 40% across protocols (Parker n=1,679); NC/SegFormer licensing limits on VTONs. |

## 2. Observed Failure Modes in Current Automation

1. **Category misprediction:** `classifier.py` aspect-ratio heuristic misclassified a real cropped black tee upload as `shoes`.
2. **Interior shadow / white-gap segmentation errors:** `u2netp.onnx` kept enclosed white background between trouser legs (`chino_pants.jpg`) and dark shoe interiors skewed colour extraction.
3. **Unreliable external metadata:** Even curated Wikimedia Commons search terms returned unrelated images (e.g., a rock band for `"sweater"` and a group of men for `"kurta"`), proving automated media pipelines require human visual QA gates.

## 3. Requirements to Advance AI Readiness

1. **Instrument real feedback first:** Complete the 21-day personal trial comparing saved repeats vs deterministic suggestions before training any ML ranker.
2. **Standardize garment taxonomy & aliases:** Map mixed English/Hindi/regional garment names to canonical roles without erasing user labels.
3. **Build a local benchmark set:** 50+ real phone photos covering white-on-white, dark-on-dark, sheer dupattas, embroidery, and flat-lays vs hanger shots to measure cutout IoU/correction seconds and classifier macro-F1.
4. **Separate offline experimentation from production:** Keep LLMs/VLMs strictly opt-in (proposing editable draft tags or parsing natural-language queries against valid IDs) — never allowing generated text to invent garments, wash states, or fabrics.
