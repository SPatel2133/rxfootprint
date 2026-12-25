# RxFootprint v2 — Product-Specific Pharmaceutical Wastewater Evidence Auditor

## Mission & Core Epistemological Rules (Non-Negotiable)
1. **Deeper, not bigger:** Keep the exact same 4 routes (`/`, `/audit`, `/leaderboard`, `/hotspots`) and clean zero-backend static architecture. Deepen evidence precision, never add bloat.
2. **Never exceed the primary evidence:**
   - **Never conflate establishment capability with product role:** Keep ProPublica `api_mfr` (product-specific declaration: 1,065 rows / 891 NDCs / 33 indexed antibiotic NDCs) strictly separate from FDA DECRS `OPERATIONS` (`site_registered_operations`: what the establishment is registered to do, NEVER what it did for a specific NDC).
   - **Never call disclosure-based alternatives "cleaner":** Missing evidence is not proof of pollution. Use `more_documented_alternatives` / **"More-documented AB-rated options"** with an explicit **Continuity-of-Supply / Sole-Source Safeguard** (WHO 2024 §6).
   - **Preserve conflicting evidence simultaneously:** On multi-site products, expose `evidence_flags` (`has_bsi_certified`, `has_company_disclosed`, `has_undisclosed`, `has_epa_flag`, `has_hotspot_context`, `has_conflicting_evidence`) alongside `best_tier` so a site with an EPA flag or hotspot link is never hidden behind a sibling site's badge.
   - **BSI/AMRIA 2.1 ≠ WHO Good or Stringent (WHO 2024 Box 5):** State explicitly on every BSI record which standard (AMRIA 2.1), manufacturing stage, and dosage/ingredient scope the primary certificate covers (`KM 787696`, `KM 797867`, `KM 788566`, `KM 828850` + Graz/Werndorf registration ambiguity).
   - **Dual-framework PNEC targets:** Surface BOTH **WHO Sept 2024 Annex 1 Table A1.1** (`who_pnec_res_ng_l`, `who_pnec_eco_ng_l`) and **AMRIA Feb 2026 Table 1** (`amria_pnec_mic_ng_l`, `amria_pnec_env_ng_l`) per active ingredient, highlighting divergences (e.g., Ciprofloxacin `23 ng/L` WHO vs `60 ng/L` AMRIA) and governing endpoints (e.g., Azithromycin `30 ng/L` eco vs `250 ng/L` res).
   - **Exact 2026 AMR Benchmark context:** Display the 17-company Benchmark population (`17` assessed, `10` in-house, `7` 100% in-house, `8` supplier, `3` 100% own+supplier [Aurobindo, GSK, Sandoz], `0` WHO Stringent pre-release) and distinguish confidential Benchmark reporting from public disclosure.

## Directory & File Ownership
- **Pipeline Worker (`codex`):** `pipeline/**`, `tests/test_pipeline.py`, `tests/test_who_rules.py`, and regenerated `web/public/data/*.json` & `sample_formulary.csv`. Do NOT edit `web/src/` or `web/package.json`.
- **Web App Worker (`claudeAgent`):** `web/src/**`, `web/next.config.ts`, `web/package.json`. Do NOT edit `pipeline/` or overwrite `web/public/data/`.

## v2 Additive Schema Extensions (`web/public/data/`) — Backwards-Compatible Where Possible

### 1. `pnec_table.json` (Dual-Framework WHO 2024 + AMRIA Feb 2026)
Each entry keeps existing fields (`generic_name`, `pnec_env_ng_l`, `pnec_mic_ng_l`, `lowest_pnec_ng_l`, `class`, `source_url`) AND adds:
```json
{
  "generic_name": "ciprofloxacin",
  "class": "Fluoroquinolone",
  "pnec_env_ng_l": 450,
  "pnec_mic_ng_l": 60,
  "lowest_pnec_ng_l": 60,
  "source_url": "https://www.amrindustryalliance.org/wp-content/uploads/2026/02/PNEC-Table-1-AMRIA-Feb-2026.pdf",
  "who_pnec_res_ng_l": 23,
  "who_pnec_eco_ng_l": 450,
  "who_lowest_ng_l": 23,
  "who_governing_endpoint": "resistance",
  "who_source_url": "https://www.who.int/publications/i/item/9789240097254",
  "frameworks_diverge": true,
  "divergence_note": "WHO 2024 PNEC_res (23 ng/L) is stricter than AMRIA Feb 2026 PNEC-MIC (60 ng/L)."
}
```

### 2. `search_index.json` (Stage Separation + Multi-Site Evidence Preservation + Dual PNEC)
Each drug entry keeps all v1 fields AND adds:
- `who_pnec_res_ng_l: number | null` (lowest WHO `PNEC_res` across active ingredients)
- `who_pnec_eco_ng_l: number | null` (lowest WHO `PNEC_eco` across active ingredients)
- `ingredient_pnecs: Array<{ ingredient: string; who_pnec_res_ng_l: number | null; who_pnec_eco_ng_l: number | null; amria_pnec_mic_ng_l: number | null; amria_pnec_env_ng_l: number | null }>`
- `api_site_declared: boolean` (`true` ONLY if at least one linked factory has ProPublica `api_mfr === true`; NEVER inferred from DECRS `OPERATIONS`!)
- `evidence_summary`:
  ```json
  {
    "api_identity": "documented" | "unresolved",
    "fdf_identity": "documented" | "partially_documented" | "unresolved",
    "certificate_scope": "documented" | "partially_documented" | "unresolved",
    "company_reporting": "documented" | "partially_documented" | "unresolved",
    "regulatory_record": "compliance_flag" | "documented" | "unresolved",
    "has_conflicting_evidence": false,
    "sole_source_or_no_documented_option": false
  }
  ```
- Each factory link inside `drug.factories[]` keeps v1 fields AND adds:
  - `product_role_declaration: "api_only_declared" | "unspecified"` (strictly from ProPublica `api_mfr`)
  - `site_registered_operations: string[]` (strictly from FDA DECRS col 5, e.g. `["API MANUFACTURE", "MANUFACTURE"]` — displayed strictly as site capability, NOT product role!)
  - `bsi_scope_detail: string | null` (e.g. `"KM 797867 (AMRIA 2.1): Amoxicillin/clavulanate — AMRIA certification, not WHO Good/Stringent"`)

### 3. `factories.json`
Each factory keeps v1 fields AND adds:
- `registered_operations: string[]` (from FDA DECRS col 5; empty array if missing from DECRS)
- `bsi_amr` (when present) includes: `license`, `standard_version`, `certified_stage` (`"api"` | `"fdf"` | `"api_and_fdf"`), `certified_products_note`, `not_who_certified: true`, `address_ambiguity_note: string | null` (e.g. Graz/Werndorf dual-address registration!).

### 4. `companies.json` & `meta.json`
- `meta.json` adds `benchmark_2026_context`:
  ```json
  {
    "source_url": "https://accesstomedicinefoundation.org/medialibrary/2026_antimicrobial_resistance_benchmark_report.pdf#page=33",
    "assessed_companies": 17,
    "report_inhouse_details": 10,
    "report_100pct_inhouse": 7,
    "report_supplier_details": 8,
    "report_100pct_own_and_supplier": 3,
    "report_who_stringent_prerelease": 0,
    "receiving_water_note": "All 8 companies reporting supplier compliance in the 2026 Benchmark assess compliance in receiving waters (after dilution); 0 report WHO Stringent pre-release compliance across own and supplier sites."
  }
  ```
- `meta.json` `counts` adds exact stage denominators: `explicit_api_links` (1,065), `explicit_api_ndcs` (891), `explicit_api_antibiotic_ndcs` (33).
- Each company in `companies.json` adds `reporting_channel: "public" | "benchmark_only" | "partial_public" | "historical_only" | "none_found"` and `public_disclosure_note: string`.

### 5. `hotspots.json`
Each study inside `hotspot.studies[]` adds structured empirical context (no single-factory attribution, no six-digit headline rankings):
```json
{
  "citation": "...",
  "sampling_year": "2007",
  "matrix": "Shared CETP effluent (PETL)",
  "location": "Patancheru, Telangana",
  "measured_api": "Ciprofloxacin",
  "measured_ng_l": 31000000,
  "who_pnec_res_ng_l": 23,
  "amria_pnec_mic_ng_l": 60,
  "finding": "...",
  "url": "..."
}
```
