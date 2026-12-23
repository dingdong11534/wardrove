# Project Limitations

An honest register of what Wardrobe Intelligence **cannot** currently do, what failed during testing, and what remains unverified.

## 1. Research & Knowledge Limits
- **0 of 8 recommended books read in full:** Only publisher records, verified tables of contents (Rees, Albers, Arnold, Gurney, Farr Ch. 1–6, Barthes Part I/II), and synopsis-level notes are available.
- **149 of 315 sources rated `medium_low`:** Abstracts, indexed excerpts, search snippets, or self-reported store reviews.
- **212 of 315 sources lack fixed publication dates** (`undated / rolling` listings, policies, GitHub branches, Wikimedia entries).
- **No empirical user trial yet:** The 21-day personal trial has 0 recorded days. No market-demand or willingness-to-pay estimate exists.
- **AI-assisted synthesis disclosure:** Research organization, documentation, and engineering continuation were conducted using multiple AI assistants (Perplexity, Claude, GPT-6.3 Astra, Antigravity) under project-owner supervision.

## 2. Recommendation & Colour Science Limits
- **Uncalibrated heuristic weights:** Default weights (`25/25/15/20/10/5`) and colour-relation bonuses are transparent hypotheses, not scientifically validated aesthetic formulas.
- **No live weather integration:** Weather, temperature, rain, and indoor AC are entered manually (avoids GPS/API dependency for now).
- **Uncalibrated smartphone colour:** Indoor lighting, shadows, and white balance shift CIELAB values (observed on `Lake Blue Loafers`). Approximate PCCS-inspired tones are **not** official JCRI chips.
- **No learned compatibility model:** Transformer/GNN outfit models are deferred until real personal feedback exists to beat the deterministic baseline.
- **Incomplete cultural coverage:** Kurta ensemble works; sari/blouse compulsory linking and multi-function ceremony sequences are still pending.

## 3. Computer Vision & Backend Limits
- **Aspect-ratio category hint is unreliable:** Misclassified a deleted test upload (`"Black tee"`) as `shoes`. Users must confirm or edit categories.
- **`u2netp.onnx` (4.4 MB) edge limits:** Chosen for CPU speed and tight disk space; leaves enclosed white gaps (`chino_pants.jpg`) and struggles on sheer lace/white-on-white clothing.
- **Single garment per photo:** Multi-garment automatic detection/separation is deferred.
- **No cloud persistence or login auth:** Local-only SQLite + filesystem media; not safe for public multi-user deployment without OIDC auth, managed DB, and object storage.
- **Soft-delete retains media files on disk** until selective `Erase data` executes.
- **Legacy frontend files present:** First-pass MVP view/component files remain unused in `frontend/src/`.

## 4. Deferred Capabilities
- Photorealistic virtual try-on (`IDM-VTON`, `CatVTON`, `FASHN VTON`, `OOTDiffusion`)
- Single-photo body measurements or forced 5-shape body typing
- Automatic face/skin-tone seasonal palette analysis
- Retail affiliate feeds, shopping automation, social sharing, multi-device sync

## 5. Verification Gaps
- 6 final CSS/copy fixes (after initial captures of all 7 screens) have not yet had a second Chrome screenshot pass due to browser subagent HTTP `429` quota.
- Live browser multi-file dialog drag/drop progress bar timing has not been manually recorded in Chrome (`pytest` and API uploads verified).
- Motion emits an informational console notice when `prefers-reduced-motion: reduce` is emulated.
- No Vercel production URL yet (awaiting plugin sign-in & persistent-backend choice).
- No GitHub remote pushed yet (awaiting repository URL).
