# Key References & Attributions

A curated index of primary references, standards, repositories, datasets, and legal records cited across this repository. The complete **315-row URL-level inventory** (with reliability ratings, dates, verification statuses, and licensing notes) lives in [`../data/source_inventory.csv`](../data/source_inventory.csv).

---

## 1. Colour Science & Standards

- **CIELAB / CIELCh & CIEDE2000** — Sharma, G., Wu, W., & Dalal, E. N. (2005). *The CIEDE2000 Color-Difference Formula: Implementation Notes, Supplementary Test Data, and Mathematical Observations.* Color Research & Application. (Standard math implemented in `backend/app/services/colour_engine.py`.)
- **Japan Color Research Institute (JCRI) — PCCS** — <https://www.jcri.jp/achievement_1> (Conceptual vocabulary only; approximate tone bins used, no licensed JCRI colour chips.)

## 2. Scholarly Literature (Selected Primary Citations)

1. Gray, K., Schmitt, P., Strohminger, N., & Kassam, K. S. (2014). *The Science of Style: In Fashion, Colors Should Match Only Moderately.* PLOS ONE. <https://doi.org/10.1371/journal.pone.0102772>
2. Schloss, K. B., & Palmer, S. E. (2011). *Aesthetic response to color combinations: preference, harmony, and similarity.* Attention, Perception, & Psychophysics. <https://doi.org/10.3758/s13414-010-0027-0>
3. Taylor, C., Clifford, A., & Franklin, A. (2013). *Color preferences are not universal.* Journal of Experimental Psychology: General. <https://doi.org/10.1037/a0030273>
4. Wagemans, J., et al. (2012). *A Century of Gestalt Psychology in Visual Perception: I.* Psychological Bulletin. <https://doi.org/10.1037/a0029333>
5. Thompson, P., & Mikellidou, K. (2011). *Applying the Helmholtz illusion to fashion: horizontal stripes won't make you look fatter.* i-Perception. <https://doi.org/10.1068/i0405>
6. Howlett, N., Pine, K., Orakçıoğlu, I., & Fletcher, B. (2013). *The influence of clothing on first impressions.* Journal of Fashion Marketing and Management. <https://doi.org/10.1108/13612021311305128>
7. Horton, C. B., Jr., Adam, H., & Galinsky, A. D. (2025 issue, online 2023). *Evaluating the Evidence for Enclothed Cognition.* PSPB. <https://doi.org/10.1177/01461672231182478>
8. Perrett, D. I., & Sprengelmeyer, R. (2021). *Clothing Aesthetics: Consistent Colour Choices to Match Fair and Tanned Skin Tones.* i-Perception. <https://doi.org/10.1177/20416695211053361>
9. Parker, C. J., Hayes, S. G., Brownbridge, K., & Gill, S. (2021). *Assessing the female figure identification technique's reliability.* Ergonomics. <https://doi.org/10.1080/00140139.2021.1902572>
10. Graybeal, A. J., Brandner, C. F., & Tinsley, G. M. (2023). *Evaluation of automated anthropometrics produced by smartphone-based machine learning.* British Journal of Nutrition. <https://doi.org/10.1017/S0007114523000090>
11. Mohammedkhan, H., Fleuren, H., Güven, Ç., & Postma, E. (2025). *Inferring Body Measurements from 2D Images: A Comprehensive Review.* Journal of Imaging. <https://doi.org/10.3390/jimaging11060205>
12. Salopek Čubrić, I., et al. (2022). *Material and Structural Functionalization of Knitted Fabrics for Sportswear.* Materials. <https://doi.org/10.3390/ma15093306>
13. Rajput, P. S., & Aneja, S. (2021). *IndoFashion: Apparel Classification for Indian Ethnic Clothes.* CVPR Workshops (CVFAD). <https://arxiv.org/abs/2104.02830>
14. *LookMate: Scenario-based wardrobe platform* (IEEE ISCID, 2025). <https://doi.org/10.1109/ISCID68789.2025.00017>

## 3. Books (Metadata & Partial TOC Only — 0 Full Texts Read)

- Rees, A. (2016). *The Curated Closet.* Ten Speed Press. ISBN `9781607749486`.
- Farr, K. (2004). *The Pocket Stylist.* ISBN `9781592400416` *(imprint discrepancy preserved: Avery 208 pp vs Gotham 197 pp)*.
- Albers, J. (2013, 50th anniv.). *Interaction of Color.* Yale University Press. ISBN `9780300179354`.
- Wada, S. (2010). *A Dictionary of Color Combinations.* Seigensha. ISBN `9784861522475`.
- Wada, S. (2020). *A Dictionary of Color Combinations, Vol. 2.* Seigensha. ISBN `9784861527722`.
- Barthes, R. (1990). *The Fashion System.* UC Press. ISBN `9780520071773`.
- Arnold, R. (2009). *Fashion: A Very Short Introduction.* Oxford University Press. ISBN `9780199547906`.
- Gurney, J. (2010). *Color and Light.* Andrews McMeel. ISBN `9780740797712`.

## 4. Key Software, Models, Datasets & Licences Audited

- **U²-Net (`u2netp.onnx`)** — <https://github.com/xuebinqin/U-2-Net> (Apache-2.0; runtime weight used locally, SHA-256 verified in [`../docs/DEPLOYMENT.md`](../docs/DEPLOYMENT.md))
- **ONNX Runtime** — <https://github.com/microsoft/onnxruntime> (MIT)
- **`rembg`** — <https://github.com/danielgatis/rembg> (MIT wrapper; default session couples to BRIA RMBG-2.0 CC BY-NC 4.0)
- **SAM 2** — <https://github.com/facebookresearch/sam2> (Apache-2.0; SA-V dataset separate; SAM 3 Meta terms separate)
- **BiRefNet / BiRefNet-V2** — <https://github.com/ZhengPeng7/BiRefNet> (MIT; V2 weights add DINOv3 conditions)
- **Fashionpedia / API** — <https://fashionpedia.github.io/home/data_license.html> (CC BY 4.0 annotations/ontology; per-image licences separate)
- **DeepFashion2 / ModaNet** — research/non-commercial restrictions documented in `data/source_inventory.csv`
- **IDM-VTON / CatVTON / OOTDiffusion / VITON-HD / FitDiT** — CC BY-NC-SA 4.0 or BY-NC 4.0
- **FASHN VTON 1.5** — <https://github.com/fashn-AI/fashn-vton-1.5> (Apache-2.0 core; invokes `fashn-human-parser` referencing NVIDIA SegFormer §3.3 non-commercial terms)

## 5. Regulatory & Media Sources

- **India MeitY DPDP Commencement Notifications (Nov 2025)** — referenced via `data/source_inventory.csv` (planning milestone: May 2027 18-month period; **not legal advice**).
- **Sample Garment Photographs (11 Wikimedia Commons files)** — exact authors, titles, CC BY-SA 3.0/4.0 / Public Domain licences, and source links in [`../SOURCES.md`](../SOURCES.md).
