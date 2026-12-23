# Data Dictionary

Defines every field in the **portfolio CSV datasets** (`data/`) and the **runtime SQLite schema** (`backend/app/database.py`). Zero guessed column names.

---

## 1. `data/source_inventory.csv` (315 rows)

| Field | Type | Description / Allowed Values |
|---|---|---|
| `source_id` | string (PK) | Unique short identifier preserving original ledger IDs (`i0`, `sgray`, `c1`, `wm_01`). |
| `source_name` | string | Concise description of the source or claim (truncated to 110 chars). |
| `source_category` | string | Subject bucket (`Market`, `Technology`, `Academic`, `Terms`, `Books`, `Bibliography`, `Cost and operations`, `Sample media`, etc.). |
| `source_type` | string | Artifact kind (`Store reviews`, `Journal or conference paper`, `Source code`, `Licence text`, `Garment photograph`, etc.). |
| `origin_collection` | enum | `astra_evidence_ledger` (299), `continuation_addendum` (5), `sources_md_sample_photos` (11). |
| `reference_url` | string (URL) | Unique canonical `http://` or `https://` reference URL. |
| `publication_date` | string | Recorded publication date or `undated / rolling`. |
| `retrieved_date` | ISO date | Date accessed (`2026-12-23`). |
| `data_format` | enum | `web_html`, `pdf`, `source_code`, `image`, `web_reviews`, `legal_text`. |
| `structure_class` | enum | `unstructured`, `semi_structured`, `unstructured_media`. |
| `relevant_factors` | string | Cross-reference to reports, engine modules, or factor domains. |
| `reliability_rating` | enum | `high` (direct primary/code/visual), `medium` (sections/opened), `medium_low` (abstract/snippet/self-report), `low` (pending verification). |
| `reliability_rationale` | string | Basis for assigned rating. |
| `verification_status` | string | Exact inspection depth from ledger. |
| `licensing_considerations` | string | Redistribution/reuse caution (never implies legal clearance). |
| `ownership` | string | Source owner or Wikimedia Commons author attribution. |
| `intended_application` | string | Intended role in project research or prototype. |
| `integration_status` | enum | `integrated_in_prototype`, `method_implemented_in_prototype`, `integrated_sample_media`, `conceptual_reference_only`, `informs_prototype_design`, `investigated_informational`, `investigated_not_integrated`. |
| `known_limitations` | string | Confidence caveats, bias risks, or cutout notes. |

---

## 2. `data/recommendation_factors.csv` (40 rows)

| Field | Type | Description / Constraints |
|---|---|---|
| `factor_id` | string (PK) | `F01` through `F40`. |
| `factor_name` | string (unique) | Machine-readable snake_case identifier. |
| `category` | string | `constraints`, `occasion`, `weather_exposure`, `fabric_properties`, `feedback_learning`, `fit_comfort`, `colour_theory`, `garment_compatibility`, `personal_style`, `wardrobe_usage`, `ranking_diversity`, `uncertainty_handling`, `cultural_context`, `ml_ranking`, `computer_vision`, `body_analysis`, `generative_ai`. |
| `description` | string | Plain-language explanation of the factor. |
| `source_reference` | string | Exact trace to research files, acceptance cases, or code files. |
| `data_type` | string | Conceptual representation (`categorical`, `numeric_float`, `list_of_ids`, etc.). |
| `allowed_values` | string | Valid domain or scale. |
| `evidence_status` | string | `verified_requirement`, `verified_standard`, `verified_math_implementation`, `verified_arithmetic`, `verified_implementation`, `heuristic_convention`, `expert_convention`, `expert_and_owner_note`, `user_preference_rule`, `user_reported_need`, `partial_evidence`, `owner_feedback_signal`, `contradictory_or_task_dependent`, `historical_reference`, `statistical_heuristic`, `algorithmic_design`, `user_context_proposal`, `proposed_design`, `academic_benchmark_only`, `research_prototype_only`, `insufficient_evidence`, `rejected_by_evidence`. |
| `implementation_status` | enum | `implemented` (28), `partially_implemented` (3), `proposed` (5), `deferred_or_rejected` (4). |
| `validation_status` | string | `unit_tested`, `tested_smoke_and_samples`, `partially_tested`, `implemented_not_separately_benchmarked`, `not_separately_tested`, `not_tested`, `not_implemented`, `evidence_audited`. |
| `limitations` | string | Known gaps, failure modes, or uncalibrated assumptions. |

---

## 3. `data/data_quality_assessment.csv` (13 rows)

| Field | Type | Description |
|---|---|---|
| `dataset` | string | Target dataset (`source_inventory.csv`, `recommendation_factors.csv`, `backend/data/wardrobe.db`). |
| `dimension` | string | Quality axis (`Completeness`, `Timeliness`, `Accuracy / Reliability`, `Uniqueness`, `Validity`, `Consistency`, `Traceability`, `Consistency / Retention`, etc.). |
| `metric_definition` | string | Exact formula or rule computed. |
| `measured_value` | string | Observed value computed by `build_datasets_and_eda.py`. |
| `denominator_or_scope` | string | Population size or scope. |
| `status` | enum | `pass`, `warning`, `info`. |
| `notes` | string | Interpretation and follow-up caveat. |

---

## 4. Runtime SQLite Database (`backend/app/database.py`, schema v1.1.0)

| Table | Primary Key | Key Columns & Constraints |
|---|---|---|
| `garments` | `id` (`g_<12hex>`) | `name`, `category`, `role`, `color_main`, `color_main_hex`, `color_secondary_json`, `pattern`, `fabric`, `texture`, `fit`, `silhouette`, `length`, `style`, `formality` (`CHECK 1..5`), `seasons_json`, `temp_min_c`, `temp_max_c`, `occasions_json`, `is_closed_footwear`, `rain_friendly`, `hem_clearance`, `wear_modes_json`, `image_original_path` (nullable), `image_processed_path`, `image_thumb_path`, `processing_method`, `processing_status`, `image_sha256`, `dominant_palette_json`, `purchase_price`, `is_sample` (`0|1`), `active_status` (`active|archived|deleted`), `revision`, `created_at`, `updated_at` |
| `garment_attributes` | `id` (autoinc) | `garment_id` FK (`CASCADE`), `field_name`, `value_json`, `source` (`auto_estimated|user_confirmed|system`), `confidence` (`0.0..1.0`), `model_revision`, `is_active` (`0|1`), `created_at` |
| `garment_state_events` | `id` (autoinc) | `garment_id` FK (`CASCADE`), `state` (`ready|washing|drying|repair|packed|lent|misplaced|reserved`), `effective_from`, `effective_until` (nullable), `note`, `created_at` |
| `user_profile` | `id` (`CHECK id=1`) | `display_name`, `height_cm` (optional), `optional_measurements_json`, `fit_preferences_json`, `preferred_colours_json`, `disliked_colours_json`, `preferred_silhouettes_json`, `preferred_styles_json`, `preferred_formality` (`1..5`), `comfort_requirements_json`, `disliked_combinations_json`, `lifestyle_notes`, `theme` (`light|dark|system`), `updated_at` |
| `outfits` | `id` (`o_<12hex>`) | `title`, `description`, `template`, `context_json`, `score_total`, `evidence_coverage`, `explanation_json`, `is_saved`, `is_favourite`, `status` (`suggested|saved|planned|worn|skipped`), `worn_at`, `created_at`, `updated_at` |
| `outfit_members` | `id` (autoinc) | `outfit_id` FK (`CASCADE`), `garment_id` FK (nullable, `SET NULL`), `role`, `layer_order`, `wear_mode`, `visibility_fraction`, `is_missing` (`0|1`), `missing_label` |
| `planner_entries` | `plan_date` (`YYYY-MM-DD`) | `outfit_id` FK (nullable, `SET NULL`), `note`, `updated_at` |
| `outfit_feedback` | `id` (autoinc) | `outfit_id` FK (`SET NULL`), `garment_ids_json`, `occasion`, `feedback_type` (`like|dislike|worn|too_warm|too_cold|uncomfortable|skip`), `reason`, `context_snapshot_json`, `is_undone` (`0|1`), `created_at` |
| `wishlist_items` | `id` (`w_<10hex>`) | `role_category`, `description`, `suggested_colours_json`, `occasion`, `reason`, `priority` (`low|optional|high`), `is_acquired`, `created_at` |
| `scoring_config` | `id` (`CHECK id=1`) | `weights_json` (normalized to 100), `diversity_lambda` (default `5.0`), `updated_at` |
