# Literature Review (Permissible Summary)

This review synthesizes **42 scholarly works** (38 journal/main-conference publications, 1 workshop paper, 3 preprints) and **8 partially investigated books** that inform Wardrobe Intelligence. All entries summarize publicly accessible metadata, abstracts, or directly inspected open-access sections. **No copyrighted book prose is reproduced**, and **0 of 8 full books have been read**.

---

## 1. Visual Perception, Colour Harmony & Fashion Psychology

| Theme | Key Works | Bounded Finding (Grade) | Implication for Engine |
|---|---|---|---|
| Moderate colour coordination | Gray, Schmitt, Strohminger & Kassam (*PLOS ONE*, 2014, DOI `10.1371/journal.pone.0102772`) | 239 online raters judged 30 stylised outfits each; quadratic model R² = 0.44 (women's sets) and 0.28 (men's sets) favoured intermediate coordination over pure clash or uniformity. (Grade **A**) | Do not hard-code exact peak thresholds; treat coordination as a soft, adjustable preference. |
| Pair preference vs harmony | Schloss & Palmer (*Attention, Perception, & Psychophysics*, 2011, DOI `10.3758/s13414-010-0027-0`) | 48 participants rated 992 directed pairings of 32 abstract chromatic patches; similar hues improved harmony/liking while contrast supported figure-ground emphasis. (Grade **A**) | Distinguish "blended" vs "accented/high-contrast" outfit intent instead of rewarding one rule. |
| Cross-cultural variation | Taylor, Clifford & Franklin (*J. Exp. Psychol. Gen.*, 2013, DOI `10.1037/a0030273`) | A single preference model failed to explain both British and Himba colour ratings. (Grade **B**) | Reject universal colour preference constants; allow owner/culture-specific preferences. |
| Perceptual grouping | Wagemans et al. (*Psychological Bulletin*, 2012, DOI `10.1037/a0029333`) | Comprehensive review of Gestalt proximity, similarity, and figure-ground cues. (Grade **A**) | Support visual-area weighting (large fields vs repeated small accents) conceptually. |
| Stripes & sizing myth | Thompson & Mikellidou (*i-Perception*, 2011, DOI `10.1068/i0405`) | Horizontal stripes did not produce the simple widening distortion claimed in popular styling rules. (Grade **B**) | Never emit "flattering/slimming" claims or body-correction rules. |
| First impressions | Howlett et al. (*J. Fashion Marketing & Mgmt.*, 2013, DOI `10.1108/13612021311305128`) | 274 raters viewed four faceless male suit images (<5s); tailored fit scored higher on 4/5 impression items (not trustworthiness). (Grade **B**) | Ask the wearer's *desired impression*; never infer merit or competence from clothing. |
| Enclothed cognition | Horton, Adam & Galinsky (*PSPB*, 2025 issue / online 2023, DOI `10.1177/01461672231182478`) | Meta-analysis & Z-curve (105 effects, 40 studies, N=3,789) shows mixed replication alongside real conditional effects. (Grade **B**) | Do not promise cognitive performance boosts from outfit choices. |
| Skin tone & clothing hue | Perrett & Sprengelmeyer (*i-Perception*, 2021, DOI `10.1177/20416695211053361`) | 96 and 75 observers shifted average hue choices across 12 faces under fair vs tanned conditions. (Grade **A**) | Too narrow to justify automated 12/16-season skin typing; keep palette choices user-controlled. |

---

## 2. Anthropometry, Body Shape & Textile Behaviour

| Work | Bounded Finding (Grade) | Product Consequence |
|---|---|---|
| Parker et al. (*Ergonomics*, 2021, DOI `10.1080/00140139.2021.1902572`) | Comparing FFIT vs SizeUK landmark definitions on 1,679 scans reassigned up to **40%** of people to different body-shape labels. (Grade **B**) | **Rejected** compulsory body-shape classifications. |
| Graybeal, Brandner & Tinsley (*Br. J. Nutr.*, 2023, DOI `10.1017/S0007114523000090`) | Controlled dual-view smartphone apps (n=115 agreement / 114 precision) showed waist/hip repeatability of 0.5–1.9 cm, **but individual waist limits of agreement spanned ±6.6 to ±12.9 cm**. (Grade **A**) | **Rejected** claims of accurate single-selfie cm measurement. Measurements remain 100% optional manual inputs. |
| Mohammedkhan et al. (*J. Imaging*, 2025, DOI `10.3390/jimaging11060205`) | Review of 47 2D-image anthropometry papers highlights dataset diversity, pose, and deployment gaps. (Grade **A**) | Avoid camera-based sizing until task-specific validation exists. |
| Salopek Čubrić et al. (*Materials*, 2022, DOI `10.1140/ma15093306` / `10.3390/ma15093306`) | Air permeability and heat resistance in knitted sportswear depend on thickness, mass, yarn density, and hairiness — not fibre name alone. (Grade **A**) | Treat fabric names (e.g., "cotton") as weak thermal heuristics, never hard vetoes. |

---

## 3. Computer Vision, Indian Apparel & Outfit Compatibility

- **IndoFashion (Rajput & Aneja, CVPRW 2021, arXiv:2104.02830, Grade A):** >106K Indian ethnic retail images, 15 classes, 88.43% reported accuracy (500 val/test per class). Confusions occurred between visually similar silhouettes (e.g., kurtas vs gowns), reinforcing the need to keep owner-confirmed category and ensemble-role labels. Retail studio accuracy does not guarantee private home-photo accuracy.
- **LookMate (IEEE ISCID 2025, DOI `10.1109/ISCID68789.2025.00017`):** Scenario-based wardrobe platform integrating weather-sensitive recommendations, digital closet, Look Cards, purchase-decision support, and VTON. Abstract describes favourable walkthrough responses with moderate trust — motivating explainable trade-offs and user veto. *(Note: a Semantic Scholar snippet printed `"2018th ISCID"` as a metadata artifact; IEEE/DOI confirm 2025.)*
- **Outfit compatibility literature (e.g., Type-Aware Embedding, OutfitTransformer, Polyvore benchmarks):** Curated Polyvore datasets reward matching training-distribution item pairs and drop noticeably when test items are disjoint from training items. Therefore, the v0.1 prototype uses an inspectable deterministic set scorer rather than uncalibrated pretrained Polyvore weights on unseen user clothes.
- **Virtual try-on (VITON-HD, IDM-VTON, OOTDiffusion, CatVTON, Leffa, FitDiT, FASHN VTON 1.5):** Promising visual research, but computationally heavy (GPU-bound), largely CC BY-NC-SA 4.0 or parser-coupled (SegFormer §3.3), and unverified for faithful fabric drape or body representation. Deferred out of the daily MVP path.

---

## 4. Eight Partially Investigated Books (0 / 8 Full Texts Read)

Every book below was investigated using publisher records, library catalogues, author outlines, and partial TOC metadata — **never invented chapter prose**.

| Book | Author / Edition / ISBN | Access Verified | Design Principle Extracted (With Caveat) |
|---|---|---|---|
| *The Curated Closet* | Anuschka Rees · Ten Speed Press, 2016 · `9781607749486` | Author 21-chapter outline + Step 6 lifestyle exercise | Track real activities over ~2 weeks; prefer repeatable outfit formulas over forced minimalism; evaluate purchases by marginal event coverage. |
| *Interaction of Color* | Josef Albers · Yale UP, 2013 (50th anniv.) · `9780300179354` | Smithsonian 25-topic study sequence + publisher records | Colour appearance is contextual; garment area/proportion matters; edges need testing on both light and dark grounds. |
| *Color and Light* | James Gurney · Andrews McMeel, 2010 · `9780740797712` | Library 505 11-part subject outline + author blog post | Lighting changes observed garment hue/value — motivating photo-capture disclaimers and editable colour tags. |
| *The Pocket Stylist* | Kendall Farr · 2004 · `9781592400416` *(Avery 208 pp vs Gotham 197 pp imprint conflict preserved)* | Intro + Ch. 1–6 verified via catalog snippets (post-Ch. 6 unverified) | Fit/tailoring/footwear-hem checks translate to practical wear-test notes; Ch. 2 body-type prescriptions intentionally kept non-compulsory. |
| *A Dictionary of Color Combinations* (Vol. 1) | Sanzo Wada · Seigensha, 2010 · `9784861522475` | Publisher metadata: 348 combinations, 1933–34 origin, CMYK/chips | Historical curated palette source — requires ICC/CMYK profiling before computational use (no scraped web hexes). |
| *A Dictionary of Color Combinations, Vol. 2* | Sanzo Wada · Seigensha, 2020 · `9784861527722` | Publisher/catalog cross-check: 72 seasonal (12 months, 3–7 colours) + 161 applied schemes + removable chips | Period Japanese seasonal motifs inspire optional palettes; never override local weather or cultural context. |
| *The Fashion System* | Roland Barthes · UC Press, 1990 · `9780520071773` | Library TOC + cross-check resolving entry #3 `"worlds"` typo → `"Between Things and Words"` | Separate physical garment attributes from written/cultural labels ("smart", "festive"); account for concealed layers under outerwear. |
| *Fashion: A Very Short Introduction* | Rebecca Arnold · Oxford UP, 2009 · `9780199547906` | OUP headings (Intro + 6 ch.: Designers, Art, Industry, Shopping, Ethics, Globalization) | Preserve local garment names, repair-first gaps, and anti-shopping agency rather than purely Western retail taxonomy. |

*(Correction check: Salopek Čubrić et al. 2022 DOI is `10.3390/ma15093306`.)*
