# RxFootprint v5: design and data contracts

## Mission

Every record follows one chain: **product label → declared operation → establishment → certificate or regulatory record → what is still left to ask.**

Four routes (`/`, `/audit`, `/leaderboard`, `/hotspots`), static JSON, no backend and no accounts. A formulary pasted into `/audit` stays in the browser. There is no pollution score.

## Evidence rules

- Label declarations, ProPublica links and FDA site registrations stay separate. A registration never shows what a site did for one product, and a label never shows which site made a lot.
- Certificate credit needs an in-date certificate, every active ingredient, the same company and address, and the right form and stage. API credit needs an API declaration at that FEI. A certificate with no stated stage, at a site registered for both stages, certifies nothing.
- AMRIA certification is not WHO Good or Stringent (WHO 2024, Box 5).
- Company reporting, EPA records and regional studies never stand in for a measurement at a site. Zero exceedances is not a clean antibiotic result.
- Tiers, strongest first: `bsi_certified`, `company_disclosed`, `undisclosed`, `epa_flagged`, `hotspot_undisclosed`. A product's headline tier is its strongest link, so conflicting sites are shown beside it.
- "More documented" means more public paperwork. It is not lower emissions or a switching recommendation.

## Pipeline (`pipeline/`)

Python 3.9+, standard library only. [pipeline/README.md](pipeline/README.md) holds the join rules.

| File | Role |
|---|---|
| `build_data.py` | Builds `web/public/data/`. `--refresh` downloads again, `--fda-only --out <DIR>` builds the government-only set |
| `spl.py` | DailyMed labels, operation codes, and one verified hop from a repackager's label to its source |
| `bsi.py` | Snapshots BSI's full directory to `bsi_directory.csv`. The build reads it offline |
| `reference_data.py` | Hand-reviewed site matches (`BSI_SITES`), near misses (`BSI_NOT_MATCHED`), companies and studies |
| `who_rules.py` | WHO and AMRIA effluent rules |
| `datapackage.py` | Writes `datapackage.json` |
| `coverage_guard.py` | Fails a refresh if label coverage drops by more than 5% |

## Data contracts (`web/public/data/`)

`datapackage.json` is a [Data Package v2](https://datapackage.org) descriptor listing each published file with its fields, size, SHA-256, licenses and sources. [`CITATION.cff`](CITATION.cff) says how to cite the dataset.

| File | Contents |
|---|---|
| `search_index.json` | Array of products keyed by `ndc`, with `factories[]`, `best_tier`, `evidence_summary`, `evidence_flags`, `spl_status`, `te_code`, `route` and `options_overlap`. The build fails above 5,500,000 bytes |
| `factories.json` | Sites by FEI: address, `registered_operations`, `bsi_amr.certificates[]`, `epa_echo.dmr_summary`, `hotspot_id` and `evidence[]` |
| `spl_evidence.json` | Label records by NDC: `direct_declarations`, `source_declarations`, `source_traversal_status`, `source_discrepancy_note` and `label_sets` |
| `companies.json` | Site counts, disclosure gap, Benchmark reporting and company-level BSI counts |
| `hotspots.json` | Three study regions and their studies |
| `pnec_table.json` | 134 targets (125 WHO, 126 AMRIA) in ng/L |
| `meta.json` | Build mode, counts, sources, `spl_coverage`, `bsi_directory_review` and `global_context_studies` |
| `sample_formulary.csv` | 25 real NDCs with made-up quantities |

`spl_status` is `direct_declared`, `source_linked`, `repack_only`, `no_operations` or `not_fetched`. Product equivalence uses generic name, dosage form, strength, route and Orange Book code.

### Version 5 coverage

- **Labels:** 2,420 SETIDs. 3,002 of 3,018 indexed antibiotic NDCs have a label read (99.5%).
- **Label links:** where a label declares API or finished-dose manufacture, the historical data lacks the site and DECRS gives one FEI, the full build adds a link with `linkage_method: DAILYMED_SPL` (46 links, 13 sites). Packing, labeling and testing never add one.
- **BSI:** 157 certificates (177 listings). 56 are matched to 15 US-linked sites, 13 were reviewed and not matched, and 88 have no linked site.
- **Company-level BSI:** `bsi_company_certificate_count`, `bsi_company_has_certified_sites` and `bsi_company_sites_note` describe a company. They never certify a site or product.
- **Certificate expiry:** `lifecycle_status` is `expiring_soon` at 30 days or fewer and `expired` after the date. The browser rechecks on the day.
- **Regions:** Patancheru–Bollaram, Baddi–Barotiwala–Nalagarh and the Pearl River Delta. Global context studies change no tier.

### `--fda-only` mode

Reads the FDA NDC Directory, DailyMed, DECRS, the Orange Book and EPA ECHO. It loads no ProPublica rows, WHO product export, BSI, company, region or PNEC data, and sets `meta.build_mode` to `fda_only`. The web app then shows a banner and says "not checked" wherever a source is missing. It removes the noncommercial sources but is not legal clearance.

## Web app (`web/`)

- **`/`:** search, evidence matrix, label declarations, EPA numeric exceedances, overdue reports and action levels, certificate warnings, more-documented AB-rated options.
- **`/audit`:** CSV report, P&T brief, supplier letters (recipient: contract supplier, repackager or unconfirmed) and a follow-up register exported as CSV or JSON.
- **`/leaderboard`:** disclosure gap by company, US-linked and worldwide certificates, and the 2026 AMR Benchmark figures.
- **`/hotspots`:** study regions, global river and policy explainers, pathway diagram, policy timeline, glossary, methodology, WHO Good and Stringent levels, sources, data package download and BibTeX.

## Verification

`./scripts/verify_all.sh` runs the Python and web tests, both fuzzers, lint when Ruff is installed, type check, production build and the browser journey. CI omits the journey. A quarterly workflow refreshes the data and opens a pull request.
