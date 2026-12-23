# Competitor Analysis

**Snapshot Date:** 2026-12-23 · **Method:** Desk audit of official Apple App Store (India unless noted US), Google Play headers, 9 public privacy policies, iOS version notes, and **180 coded public review cards**.
**Boundary:** Zero apps were installed, purchased, or benchmarked hands-on. Store ratings and download bands reflect different user populations and snapshot ages — they **cannot** establish India market share, retention, or revenue.

---

## 1. Active Wardrobe Applications (9 Products)

| App | Apple Rating / Count (IN unless noted) | Play Rating / Reviews / Downloads | Observed Pricing Examples (INR unless noted) | Core Focus |
|---|---|---|---|---|
| **Whering** | 4.5 / 245 | 4.4 / 26.1K / 5M+ | Free core; Outfit Maker ₹299; 10 credits ₹249 | Canvas, shuffle, weather/trips, social boards |
| **Acloset** | 4.6 / 253 | 4.5 / 32.7K / 5M+ | 100 free items; Basic ₹199/mo or ₹1,499/yr | Chat stylist, daily picks, Beautify, email import |
| **Indyx** | 3.7 / 9 | 4.5 / 1.36K / 100K+ | Free core; ₹1,299/mo or ₹7,900/yr membership | Boards, wear calendar, cost/wear, human styling |
| **OpenWardrobe** | 3.7 / 3 | 3.6 / 662 / 100K+ | 500 free items; Circle ₹1,299/mo, ₹19,900 lifetime | LolaAI, shared closets, packing, Style Blueprint |
| **Stylebook** | 4.7 / 18 | No matching Play listing verified | ₹499 one-time (iOS) | On-device stats, calendar, packing, iCloud sync |
| **Cladwell** | 4.3 / 7 | 5.0 / 515 / 100K+ *(header snapshot only)* | Closet free; ₹299 monthly entry (+ legacy tiers) | Capsule roles, daily picks, missing-role shop |
| **Combyne** | 4.6 / 202 | 4.2 / 232K / 10M+ *(GL=IN)* | Free w/ ads; Premium ₹299 entry | Outfit collage community, partner retail links |
| **Pureple** | 3.6 / 40 | 2.5 / 3.99K / 1M+ | Free w/ ads; ₹699/wk, ₹9,900/yr | Auto-suggestions, outfit scoring, batch edit |
| **Alta Daily** | 4.9 / 24K *(US)* | — / — / 500K+ | Free on US listing; India offer unresolved | Daily/occasion picks, avatar try-on, shopping |

*Why earlier comparison blogs were replaced:* Initial Perplexity leads cited third-party USD blog tables (some authored by competing apps) without matching storefront countries. Direct store snapshots are strictly labelled by region above.

---

## 2. Google Ecosystem Observations (2 Separate Items)

1. **Google Doppl (Closed):** Experimental US try-on app using full-body + outfit photos. Announced closure on **30 April 2026**; former landing page returned 404. No active ratings or pricing.
2. **Google Photos Wardrobe (Announced):** Separate feature announced for eligible Android/iOS users in India, Brazil, and the US on 24 September (scanning up to 4 years of photos with user permission). Auto-catalogued items may include borrowed, sold, or unavailable garments — confirming the value of explicit availability states.

---

## 3. Insights from 180 Coded User Reviews

Convenience sample: **20 cards × 9 active apps = 180 records** (`159` Apple, `21` Google Play; `16` explicitly dated 2026, `73` older, `91` missing year; storefronts: `US` 59, `GB` 35, `CA` 29, `IN` 19, `AU` 18, `NZ` 2, `unspecified` 18).

### Top Coded Signals (Non-Prevalence, Test-Case Generation Only)

| Signal | Count | Product / Engineering Test Derived |
|---|---:|---|
| Setup / onboarding time | 6 | Batch upload, progressive optional tags, fast save (`Add item`) |
| Crashes / freezes | 6 | Protect unsaved edits; clean error recovery and offline states |
| Ads / paywall friction | 5 | Zero ads, zero item caps, local export always accessible |
| Tracking / cost-per-wear | 4 | Accurate wear history, odometers backed solely by user events |
| Planning / packing | 3 | Weekly planner + proposed trip-only item scope |
| Slow loading / cutout errors | 5 | Lightweight local assets; retry/skip cutout + original fallback |

Additional high-value single-card edge cases surfaced:
- **Work-only garment exclusions** (e.g., scrubs appearing in casual suggestions) → supported via `excluded_garment_ids` and context rules.
- **Trip-only candidate pool** → documented as proposed post-MVP factor (`F_TRIP_SCOPE`).
- **Apparently arbitrary combinations** (observed on 3 apps: Acloset, OpenWardrobe, Cladwell) → motivated transparent plain-word reasons, compromises, and deterministic role rules.
- **Hot commute vs cooled indoor room** → supported via `indoor_ac` toggle in Today's `"Change details"` sheet.
- **Laundry awareness** → supported via explicit availability states (`ready`, `wearing`, `in_wash`, `drying`, `in_repair`, `archived`).
- **Purchase pressure** → mitigated by **owned-only alternatives first** and optional wishlist (no affiliate feeds).

---

## 4. Differentiation Reality Check

Earlier drafts claimed that *weather awareness*, *explanations*, and *gap shopping* alone would be unique. This audit **disproved** that claim: Whering offers weather/trip context, Cladwell offers explanations and missing-role suggestions, and Alta combines planning with learning.

A defensible wedge to test instead is **verifiable, calm reliability for an owned closet**:
1. Local-first privacy and zero item caps/ads.
2. Hard physical/availability constraint enforcement before aesthetic scoring.
3. Honest partial-outfit reporting when garments are missing or in the wash (instead of silently hiding gaps or pushing shopping).
4. Indian garment/weather flexibility without hard-coded stereotypes.
5. Attribute provenance separating AI guesses from owner-confirmed edits.
