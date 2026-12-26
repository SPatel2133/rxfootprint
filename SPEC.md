# RxFootprint v6.1: design and data contracts

## Mission

Every record follows one chain: **product label → declared operation → establishment → certificate or regulatory record → what is still left to ask.**

Five routes (`/`, `/audit`, `/leaderboard`, `/hotspots`, `/canada`), static JSON, no backend and no accounts. A formulary pasted into `/audit` stays in the browser. There is no pollution score.

## Evidence rules

- Label declarations, ProPublica links and FDA site registrations stay separate. A registration never shows what a site did for one product, and a label never shows which site made a lot.
- Certificate credit needs an in-date certificate, every active ingredient, the same company and address, and the right form and stage. API credit needs an API declaration at that FEI. A certificate with no stated stage, at a site registered for both stages, certifies nothing.
- AMRIA certification is not WHO Good or Stringent (WHO 2024, Box 5).
- Company reporting, EPA records and regional studies never stand in for a measurement at a site. Zero exceedances is not a clean antibiotic result.
- Tiers, strongest first: `bsi_certified`, `company_disclosed`, `undisclosed`, `epa_flagged`, `hotspot_undisclosed`. A product's headline tier is its strongest link, so conflicting sites are shown beside it.
- An Indian pollution board order is a permit record. It sets no tier, EPA flag or regional flag, but a site with one cannot qualify a product as an option.
- A maker named in label text is an unverified statement. It never adds a site, tier or certificate credit.
- Medicaid volume ranks and weighs. It never changes evidence, and it is not hospital spending.
- "More documented" means more public paperwork. It is not lower emissions or a switching recommendation.

## Pipeline (`pipeline/`)

Python 3.9+, standard library only. [pipeline/README.md](pipeline/README.md) holds the join rules.

| File | Role |
|---|---|
| `build_data.py` | Builds `web/public/data/`. `--refresh` downloads again, `--fda-only --out <DIR>` builds the government-only set |
| `equivalence.py` | Orange Book groups (`ob_group_id`) and more-documented options |
| `label_prose.py` | The maker named in label text (`label_prose_maker`) |
| `medicaid.py` | CMS State Drug Utilization Data 2025, national rows only |
| `indian_orders.py` | Five hand-matched Polepally orders and where each unit sends its wastewater |
| `quality.py`, `accuracy_audit.py` | Published self-checks, and the sampled [accuracy audit](docs/accuracy-audit.md) |
| `summaries.py` | Company, region and source summaries |
| `spl.py` | DailyMed labels, operation codes, and one verified hop from a repackager's label to its source |
| `bsi.py` | Snapshots BSI's full directory to `bsi_directory.csv`. The build reads it offline |
| `reference_data.py` | Hand-reviewed site matches (`BSI_SITES`), near misses (`BSI_NOT_MATCHED`), companies and studies |
| `who_rules.py` | WHO and AMRIA effluent rules |
| `canada.py` | Builds `web/public/data/canada/` and updates `datapackage.json`. Run `python3 -m pipeline.canada` |
| `datapackage.py` | Writes `datapackage.json` |
| `coverage_guard.py` | Fails a refresh if label coverage drops by more than 5% |

## Data contracts (`web/public/data/`)

`datapackage.json` is a [Data Package v2](https://datapackage.org) descriptor at version 6.1.0, listing each published file, `canada/` included, with its fields, size, SHA-256, licenses and sources. [`CITATION.cff`](CITATION.cff) says how to cite the dataset.

| File | Contents |
|---|---|
| `search_index.json` | Array of products keyed by `ndc`, with `factories[]`, `best_tier`, `evidence_summary`, `evidence_flags`, `spl_status`, `te_code`, `route`, `more_documented_alternatives` and the version 6 fields below. The build fails above 7,000,000 bytes |
| `factories.json` | Sites by FEI: address, `registered_operations`, `bsi_amr.certificates[]`, `epa_echo.dmr_summary`, `hotspot_id`, `evidence[]`, `regulatory_orders[]` and `wastewater_destination` |
| `spl_evidence.json` | Label records by NDC: `direct_declarations`, `source_declarations`, `source_traversal_status`, `source_discrepancy_note`, `label_sets` and `label_prose_maker` |
| `companies.json` | Site counts, disclosure gap, Benchmark reporting and company-level BSI counts |
| `hotspots.json` | Three study regions and their studies |
| `pnec_table.json` | 134 targets (125 WHO, 126 AMRIA) in ng/L |
| `meta.json` | Build mode, counts, sources, `spl_coverage`, `bsi_directory_review`, `global_context_studies`, `medicaid_summary` and `quality_metrics` |
| `sample_formulary.csv` | 25 real NDCs with made-up quantities |

`spl_status` is `direct_declared`, `source_linked`, `repack_only`, `no_operations` or `not_fetched`. Product equivalence uses `ob_group_id` alone.

### Fields added in version 6

| Field | Where | Meaning |
|---|---|---|
| `ob_group_id` | Product | Orange Book ingredient, form and route, strength and single A-series code, joined by `\|`. Null when unrated, discontinued, conflicting or multi-code. Only AB groups produce options |
| `orange_book_other_applications` | Product | Other marketed applications in the group, given only where the index holds no other labeler. Never call such a product the only one |
| `site_link_status` | Product | `linked`, or `unlinked_fda_listed` for an active FDA listing that no source ties to a site. An unlinked product has the tier `undisclosed` |
| `brand_name` | Product | Proprietary name, when it differs from the generic name |
| `medicaid_rx_2025`, `medicaid_spend_2025` | Product | National Medicaid outpatient prescriptions, and US dollars before rebates |
| `label_prose_maker` | Label | `text`, `role`, `country_mentioned` and `section`, or null |
| `regulatory_orders` | Factory | Case, authority, dates, finding, `status`, `appeal_status`, `penalty_inr_lakh`, `match_basis`, source and its SHA-256 |
| `wastewater_destination` | Factory | `type`, `facility_name`, `region_id` and `source_note`. It describes routing, not what the water contains |
| `medicaid_summary` | `meta.json` | Totals and shares for indexed antibiotics, with `scope_note` |
| `quality_metrics` | `meta.json` | Site agreement, false "only product" count, sites with orders and unlinked antibiotics |

**Left out when false or null**, to keep the file small:

- on a product: `has_cleaner_alternative`, `api_site_declared`, `options_overlap`, `brand_name`, `medicaid_rx_2025` and `medicaid_spend_2025`
- on a site link: `api_mfr` and `bsi_certified`
- in `evidence_flags`: every false flag

Read a missing flag as false. Read missing Medicaid volume as unknown, not zero, because CMS withholds small counts. `ob_group_id: null` is always sent, and means FDA gives no single rating.

**Removed:** `evidence_summary.sole_source_or_no_documented_option`. It mixed "no option found" with "sole source".

### Version 6 coverage

- **Products:** 5,235, of which 4,471 are antibiotics. 3,303 antibiotics link to a site and 1,168 are unlinked. No public record names the API maker for 96.5% of the linked ones.
- **Labels:** 3,561 label sets. 4,437 of 4,471 antibiotic NDCs have a label read (99.2%). 3,785 antibiotics name a maker in label text.
- **Label links:** where a product's own label declares API or finished-dose manufacture, the historical data lacks the site and DECRS gives one FEI, the full build adds a link with `linkage_method: DAILYMED_SPL` (398 links, 139 sites). Packing, labeling and testing never add one.
- **Equivalence:** 3,570 products fall in 246 Orange Book groups. 1,307 have a more-documented option. No product is wrongly called the only one.
- **BSI:** 157 certificates (177 listings). 56 are matched to 15 US-linked sites, 13 were reviewed and not matched, and 88 have no linked site. 80 products earn credit.
- **Medicaid:** 1,531 antibiotic NDCs, 57.3 million prescriptions, $1.705 billion before rebates.
- **Indian orders:** 5 factories. No product is offered an option from one of them.
- **Company-level BSI:** `bsi_company_certificate_count`, `bsi_company_has_certified_sites` and `bsi_company_sites_note` describe a company. They never certify a site or product.
- **Certificate expiry:** `lifecycle_status` is `expiring_soon` at 30 days or fewer and `expired` after the date. The browser rechecks on the day.
- **Regions:** Patancheru–Bollaram, Baddi–Barotiwala–Nalagarh and the Pearl River Delta. Global context studies change no tier.

## Canada (`/canada`)

**No public Canadian record links a DIN to a factory.** The DPD and product monographs name only the DIN owner. The route is therefore a DIN lookup, a transparency-gap audit, and a bilingual disclosure-request and GPO RFP toolkit. It is not a Canadian copy of the US site search.

| File in `canada/` | Contents |
|---|---|
| `drugs.json` | 567 marketed human antibiotic DINs: `din` (eight-digit text), `din_owner` and address, `ingredients[]`, `pnec_keys[]`, `is_systemic_j01` (455, of which 445 or 97.8% match a PNEC), `critical_vulnerable` (224) and `site_link_status`, always `not_public_in_canada`. 69 DIN owners |
| `meta.json` | Extract date, sources, counts, list-matching method and `transparency_status` |
| `sample_formulary.csv` | 18 real DINs with made-up quantities. Two lack their leading zeros on purpose |

Rules:

- **No US evidence crosses over.** The build and the browser both reject a record with a factory, FEI, certificate, tier or manufacturer field. No corporate BSI certificate is credited to a DIN.
- **A DIN is never read as an NDC.** `02450860` is quetiapine in Canada, and the same digits are a US metronidazole NDC. The Canadian search returns nothing for it.
- **Zeros are restored, digits are never guessed.** `2292270` becomes `02292270`, and `15547` becomes `00015547`. NPNs and PINs are set apart.
- **The DIN owner is never called the manufacturer**, and its address is never shown as a site.
- **No ranking and no substitution advice.** Ontario's interchangeability law excludes public hospitals, so the hospital's P&T committee decides.
- **Letters and RFP inserts exist in English and French.** Typed and registry text is reduced to one line, so it cannot add lines to a letter.
- `drugs.json` is 26.5 KB gzipped and loads only on `/canada`. The browser journey checks this.

The `--fda-only` build and its descriptor leave Canada out. The quarterly refresh does not rebuild it.

## US government-only build (`--fda-only`)

Reads the FDA NDC Directory, DailyMed, DECRS, the Orange Book, EPA ECHO and CMS Medicaid data. It loads no ProPublica rows, WHO product export, Indian orders, BSI, company, region or PNEC data. It leaves out `medicaid_summary` and `quality_metrics`, and sets `meta.build_mode` to `fda_only`. The web app then shows a banner and says "not checked" wherever a source is missing. It removes the noncommercial sources but is not legal clearance.

## Web app (`web/`)

- **`/`:** search by name, brand or NDC, headline findings, evidence matrix, label declarations, EPA numeric exceedances, overdue reports and action levels, certificate warnings, Indian orders, more-documented AB-rated options.
- **`/audit`:** column mapping, CSV report, P&T brief, supplier letters (recipient: contract supplier, repackager or unconfirmed), each with a technical annex and product schedule, and a follow-up register exported as CSV or JSON.
- **`/leaderboard`:** disclosure gap by company, US-linked and worldwide certificates, and the 2026 AMR Benchmark figures.
- **`/hotspots`:** study regions, global river and policy explainers, pathway diagram, policy timeline, glossary, methodology, WHO Good and Stringent levels, sources, data package download and BibTeX.
- **`/canada`:** three tabs: DIN lookup, DIN formulary audit, and GPO RFP insert with a Canada, US and EU comparison and Canadian water evidence.

## Verification

`./scripts/verify_all.sh` runs the Python and web tests, both fuzzers, lint when Ruff is installed, type check, production build and the browser journey. At version 6.1.0 that is 123 Python tests, 488 web tests and 27,438 fuzzer trials, with 0 failures. CI omits the journey. A quarterly workflow refreshes the data and opens a pull request.
