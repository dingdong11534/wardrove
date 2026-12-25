# Color Theme Notes — Grounding in Local Research

Source files read in full:
- `Wardrove-research/05_COLOUR_SCIENCE_AND_JAPANESE_THEORY.md` (55 lines, outside the committed `wardrobe-intelligence/` repo, referred to below as **Doc 05**)
- `backend/app/services/colour_engine.py` (744 lines, referred to below as **`colour_engine.py`**)
- Cross-check: `Wardrove-research/03_BOOK_KNOWLEDGE_LIBRARY.md` (relevant lines on Albers and Wada I/II) and `Wardrove-research/notes/01_COVERAGE_MATRIX.md`

---

## Critical constraint: what Doc 05 contains (and omits)

- **Doc 05 contains zero hex values, zero RGB triplets, and zero numeric OKLCH/CIELAB coordinates.** Every numeric swatch in the theme engine must therefore be **calculated dynamically from garment API values** (`dominant_palette`, `color_main_hex`) or anchored to the **existing 7 CSS tokens** in `frontend/src/styles/tokens.css`.
- **Calibrated Sanzo Wada swatches are absent.** `03_BOOK_KNOWLEDGE_LIBRARY.md` confirms zero complete books were read and no palette database is reproduced; Doc 05 cites Seigensha's 348-combination (Vol. 1) and 72 + 161 (Vol. 2) editions as historical inspiration only. The theme engine will **never** hardcode Wada hex tables from memory or the web and will **never** label a calculated palette a "Wada palette."
- **PCCS tone labels are approximations.** Following Doc 05 and `colour_engine.py`, any tone label shown or computed without official JCRI physical chips is explicitly called **"PCCS-inspired"** (not an official JCRI code).
- **Existing reference hexes in the repo:** `backend/app/services/colour_engine.py` already holds `FASHION_COLOR_HEX` (58 named sRGB hex entries, e.g., `navy: #1E2A44`, `indigo: #2A3A68`, `black: #171719`). That table is separate from Doc 05 and will be used to test contrast clamping across all 58 garment colors in Light, Dark, and Night.

---

## Ideas extracted from Doc 05 and where the app uses them

| Concept from Doc 05 | Exact Doc 05 section | Key principle in the file | Where the app uses it |
| --- | --- | --- | --- |
| Separate capture, difference, palette, and preference | Intro (*Core distinction*) | Do not conflate camera estimates, colour difference metrics, curated palettes, and wearer taste. | `theme/engine.ts` derives UI chrome from garment values as an optional visual setting (`"Color follows my clothes"` + strength slider), never mutating garment data or photos, and never implying taste validation. |
| OKLab / OKLCH for UI interpolation only | *Which representation belongs where* | *"Convenient display interpolation and exploratory hue geometry. Do not apply CIEDE2000 to OKLab coordinates. Do not interchange their numerical thresholds."* | `theme/engine.ts` performs all theme calculations, chroma clamping, lightness steps, and `@property` / multi-stop wash interpolation in OKLCH. Backend keeps CIELAB + ΔE00 strictly in `colour_engine.py`. |
| Unstable hue near the neutral axis | *Which representation belongs where* (CIELCh) | *"Record hue as missing near the neutral axis. Hue is unstable for low chroma. Chroma and saturation are different quantities."* | Black, white, and grey garments (low chroma / missing hue) shift **lightness only** and do not invent a stray background tint or accent hue. |
| Decode sRGB before linear/perceptual math | *Which representation belongs where* (RGB, sRGB, Display P3) | Transfer-curve-encoded RGB distorts averages and mixes. | `theme/engine.ts` converts sRGB hex → linear sRGB → OKLab → OKLCH before weighting shares or computing WCAG relative luminance for contrast clamping. |
| Warm/cool ≠ illumination or insulation | *Which representation belongs where* (Warmth, brightness and temperature) | Visual warmth is a palette adjective, not fabric insulation or light CCT. | Theme tinting never alters temperature badges or weather advice. |
| Weighted mass proportion & focal accents | *From regions to an outfit* | Normalise visible weights as `Aᵢpᵢⱼ / ΣAᵢ`; keep focal accents separate (*"a thin gold edge can draw attention despite little area"*). *"No percentage is an ideal."* | Outfit theme input weights each garment's `dominant_palette` (by `share`) and `color_main_hex` (weighted by visual role area when computing an outfit theme, mirroring `colour_engine.py`). The highest-chroma/focal swatch can inform `--accent` without flooding `--bg`. |
| Circular hue wraparound & no naive mean | *From regions to an outfit* | `min(\|h₁−h₂\|, 360−\|h₁−h₂\|)`. *"A circular mean can vanish for balanced opposites. Keep a histogram."* | When combining multi-color garments or outfits (e.g., indigo + rust), `theme/engine.ts` selects the dominant weighted mode/cluster and focal accent by circular histogram rather than averaging opposite hues into muddy grey. |
| Contrast & neutral-anchored calm | *From regions to an outfit* (Candidate relation table) + Albers in Doc 03 | Neutral/contrast pairings rely on lightness separation without forcing a hue. Doc 03 (`## Albers`) notes surrounding colors change how an identical patch reads. | `--bg` keeps chroma very low (so beige never produces a cream page), `--surface` carries slightly more chroma, and `--accent` carries the most — protecting how garment photos appear. Text is clamped to ≥ 4.5:1 and control edges to ≥ 3:1. |
| PCCS-inspired hue–tone grouping | *Japan, in three different historical layers* (**PCCS**) | 24-hue arrangement (red, yellow, green, blue references) and up to 12 chromatic tone groups; *"the lightness profile within a tone changes with hue. Uniform 15-degree partitions of OKLCH and a rectangular lightness/chroma grid are not an official conversion."* | Theme strength and accent tone labels (where shown in `#motion-lab`) are labeled **"PCCS-inspired"** approximations (`pale`, `soft`, `dull`, `deep`, `dark`, etc., echoing `_approx_pccs_tone` in `colour_engine.py`) with per-hue lightness curves clamped for contrast rather than a fixed grid. |
| Layered silk gradation (*kōbai no nioi*) | *Japan, in three different historical layers* (**Seasonal layers**) | Heian courtly layering uses thin translucent silk over deeper substrates; exposed edges form a sequence rather than averaging all swatches into one flat patch. | Hero and dial multi-stop OKLCH wash (`--wash-a` → `--wash-b`) layers a low-chroma translucent sheen over `--bg`/`--surface` using eased stops rather than flattening swatches into one solid tint or blurred blob. Note: this is a visual layering metaphor only — no Japanese seasonal associations are mapped onto Indian occasions or weather. |
| *Ai* (indigo), *aizome*, black, and purple | *Japan, in three different historical layers* (**Garment, motif and craft**) | V&A (`[skim]`) links blue to *ai* (indigo) and notes historically specific readings of black and purple; `[jpu]` links *aizome* with dye preparation. Dye process, colour name, and RGB value are separate fields. | Informs the **Night** theme's qualitative character (deep, dim *ai*/indigo-ink ground rather than pure black or neon navy), **without** claiming an official *ai* hex exists in Doc 05. Night's exact resting OKLCH hue will be derived clearly and documented as a computed choice anchored to `tokens.css` dark neutrality and the existing `navy`/`indigo` range in `colour_engine.py` (`#1E2A44` / `#2A3A68`), keeping all contrast thresholds verified. |
| Cultural/provenance guardrails | *Japan, in three different historical layers* (**Comparison**) | Do not combine wheels, PCCS, Wada, and Albers as independent numeric bonuses; keep cultural suggestions opt-in and removable. | Theme follows the user's own clothes only, with `"Color follows my clothes"` toggle and strength slider in Settings, and never assigns cultural labels or seasonal meanings to garments. |
| No uncalibrated hard vetoes | *Acceptance tests* | Hue wraparound (`358°` vs `2°` = `4°`), neutral pairs, white on white, black vs navy, tiny accents, reordered layers. *"Antigravity’s ΔE merge of 8, 60/30/10 rule, near-neutral thresholds and supposed obligatory ambiguity penalty have no verified wardrobe-calibration basis here."* | `theme/engine.ts` unit tests explicitly include hue wraparound, neutral achromatic inputs (black/white/grey/ivory/beige), black vs navy separation, tiny accent preservation, and all 58 `FASHION_COLOR_HEX` entries across Light, Dark, and Night. No 60/30/10 hard rule is enforced on UI gradients. |

---

## Color values explicitly recorded vs. calculated

- **From Doc 05:** None (qualitative concepts, formulas, and invented proportional example `41.5% / 40% / 13.5% / 5%` only).
- **From `frontend/src/styles/tokens.css` (existing defaults):**
  - Light: `--bg #FFFFFF`, `--surface #F5F3F4`, `--line #E3DFE1`, `--control #8A8285`, `--muted #665E62`, `--ink #1C181A`, `--accent #8A2432`
  - Dark: `--bg #151214`, `--surface #211D1F`, `--line #383235`, `--control #7A7276`, `--muted #ADA4A8`, `--ink #F3F0F1`, `--accent #EE929E`
- **From `backend/app/services/colour_engine.py` (`FASHION_COLOR_HEX`):** 58 reference hexes used for automated contrast verification (and qualitative reference for *ai*/indigo hue angle: `navy #1E2A44`, `indigo #2A3A68`).
- **Calculated at runtime by `frontend/src/theme/engine.ts`:** OKLCH-derived `--bg`, `--surface`, `--line`, `--control`, `--muted`, `--ink`, `--accent`, `--wash-a`, `--wash-b` from garment `dominant_palette` + `color_main_hex` (weighted by share/role), gamut-mapped to sRGB and contrast-clamped for WCAG 4.5:1 (text) and 3:1 (control borders).

## Open research gaps carried forward
- Calibrated physical chips for JCRI PCCS tones are unavailable; tone classifications remain **PCCS-inspired** approximations.
- Calibrated Seigensha/Wada swatch data is unavailable; historical palette matching remains unimplemented.
- Smartphone white balance and lighting remain uncalibrated (`colour_engine.py` docstring); a user's `color_main_hex` override always takes priority over auto-extracted clusters.
