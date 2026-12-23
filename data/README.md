# Portfolio Data Assets (`data/`)

All CSV datasets in this folder are **generated reproducibly** by `data/build_datasets_and_eda.py` from actual project research, `SOURCES.md`, and code audits — zero fabricated values.

| File | Rows | Purpose |
|---|---:|---|
| `source_inventory.csv` | 315 | Deduplicated inventory of external research sources (299 Astra ledger + 5 continuation addendum + 11 Wikimedia Commons local sample photos) classified by structure, format, reliability, license caution, and integration status. |
| `recommendation_factors.csv` | 40 | Structured taxonomy of constraints, scoring signals, proposed ML/CV features, and evidence-rejected concepts with traceability to source docs and codebase modules. |
| `data_quality_assessment.csv` | 13 | Measured quality metrics across Completeness, Timeliness, Accuracy/Reliability, Uniqueness, Validity, Consistency, Retention, and Traceability. |
| `build_datasets_and_eda.py` | — | Reproducible Python/Pandas/Matplotlib script that rebuilds all 3 CSVs, renders 4 charts in `docs/charts/`, and compiles `notebooks/exploratory_data_analysis.ipynb`. |

## Re-running the Analysis

```bash
uv pip install --python backend/.venv/bin/python -r requirements-analysis.txt
backend/.venv/bin/python data/build_datasets_and_eda.py
```

*Note:* When run inside the standalone cloned GitHub repository (without the parent private research archive), `data/*.csv` remain committed as the canonical public-safe snapshots; `build_datasets_and_eda.py` expects the parent `../Wardrove-research/` directory only when regenerating `source_inventory.csv` from raw upstream logs.

## Synthetic Test Fixture Notice

Any synthetic ranking numbers (e.g., Astra's 36-row wet/dry kurta example verified by `test_astra_exact_ranking_trace`) are **explicitly labelled as synthetic test fixtures** inside automated tests and kept completely separate from research-derived datasets here.
