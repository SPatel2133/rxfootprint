# RxFootprint v7.0.0: design and data contracts

## Mission

Every record follows one chain: **product label → declared operation → establishment → certificate or regulatory record → what is still left to ask.**

Five routes (`/`, `/audit`, `/leaderboard`, `/hotspots`, `/canada`), static JSON, no backend and no accounts. A formulary pasted into `/audit` or `/canada` stays in the browser. There is no pollution score.

## Evidence rules

- Label declarations, ProPublica links and FDA site registrations stay separate. A registration never shows what a site did for one product, and a label never shows which site made a lot.
- **An address match is not proof.** Unless a current label names the site by establishment ID, an `ADDRESS_MATCH` link carries `unconfirmed_address_match`. It sets no EPA or regional flag and never supports an option. It keeps a company or certificate tier only where the label's text names the registered firm as the maker.
- Certificate credit needs an in-date certificate, every active ingredient, the same company and address, and the right form and stage. API credit needs an API declaration at that FEI. A certificate with no stated stage, at a site registered for both stages, certifies nothing.
- AMRIA certification is not WHO Good or Stringent (WHO 2024, Box 5).
- **`company_disclosed` needs published compliance results.** Aurobindo, Cipla, GSK, Sandoz, Shionogi and Teva qualify. A public method without results, or a report to the Benchmark in confidence, does not.
- Company reporting, EPA records and regional studies never stand in for a measurement at a site. Zero exceedances is not a clean antibiotic result.
- Tiers, strongest first: `bsi_certified`, `company_disclosed`, `undisclosed`, `epa_flagged`, `hotspot_undisclosed`. A product's headline tier is its strongest link, so conflicting sites are shown beside it.
- An Indian pollution board order is a permit record. It sets no tier or EPA flag. It sets `has_regulatory_order` on linked products and stops a site from qualifying a product as an option.
- A maker named in label text is an unverified statement. It never adds a site or raises a tier by itself. It can only corroborate or contradict an address match.
- Medicaid volume ranks and weighs. It never changes evidence, and it is not hospital spending.
- "More documented" means more public paperwork. It is not lower emissions or a switching recommendation.

## More-documented options

An option must meet every condition:

1. The same `ob_group_id`, with the exact same `AB` or `AP` code, and not discontinued.
2. A **different FDA application**. Another label on the same ANDA is the same source.
3. A shared route class. An oral product never meets an injected one.
4. Every linked site ranks above the target's best tier and is certified or company disclosed.
5. No linked site has an EPA flag, a study-region location, a pollution board order or an unconfirmed address match.

Injectable strengths are compared within one application, by amount per container or per millilitre, because the Orange Book writes "EQ 1GM BASE/VIAL" and the NDC Directory "1 g/20mL". A listing joins a group only when one Orange Book row fits.

## Pipeline (`pipeline/`)

Python 3.9+, standard library only. [pipeline/README.md](pipeline/README.md) holds the join rules.

| File | Role |
|---|---|
| `build_data.py` | Builds `web/public/data/`. `--refresh` downloads again, `--fda-only --out <DIR>` builds the government-only set |
| `sources.py` | Downloads and parses bulk inputs, registration expiry dates, route classes and injectable strengths |
| `equivalence.py` | Orange Book groups (`ob_group_id`), more-documented options and labelers per application |
| `label_prose.py` | The maker named in label text (`label_prose_maker`) |
| `medicaid.py` | CMS State Drug Utilization Data 2025, national rows only |
| `indian_orders.py` | Five hand-matched Polepally orders and where each unit sends its wastewater |
| `quality.py`, `accuracy_audit.py` | Published self-checks and application counts, and the [accuracy audit](docs/accuracy-audit.md) |
| `summaries.py` | Company, region and source summaries |
| `spl.py` | DailyMed labels, operation codes, and one verified hop from a repackager's label to its source |
| `bsi.py` | A small hand-reviewed table of certificates, each linked to BSI's own page. BSI's directory is not copied |
| `reference_data.py` | Reviewed site matches (`BSI_SITES`), near misses (`BSI_NOT_MATCHED`), companies, subsidiaries and studies |
| `who_rules.py` | WHO and AMRIA effluent rules |
| `canada.py` | Builds `web/public/data/canada/` and updates `datapackage.json`. Run `python3 -m pipeline.canada` |
| `datapackage.py` | Writes `datapackage.json`, and holds the version and the third-party terms |
| `coverage_guard.py` | Fails a refresh if label coverage drops by more than 5% |

## Data contracts (`web/public/data/`)

`datapackage.json` is a [Data Package v2](https://datapackage.org) descriptor at version 7.0.0. It lists each published file, `canada/` included, with its fields, size, SHA-256, licenses and sources. [`CITATION.cff`](CITATION.cff) says how to cite the dataset.

| File | Contents |
|---|---|
| `search_index.json` | Array of products keyed by `ndc`, with `factories[]`, `best_tier`, `evidence_summary`, `evidence_flags`, `spl_status`, `te_code`, `route`, `more_documented_alternatives` and the fields below. The build fails above 7,000,000 bytes. It now holds 6,805,215 |
| `factories.json` | Sites by FEI: address, `registered_operations`, `registration_active`, `bsi_amr.certificates[]`, `epa_echo.dmr_summary`, `hotspot_id`, `evidence[]`, `regulatory_orders[]` and `wastewater_destination` |
| `spl_evidence.json` | Label records by NDC: `direct_declarations`, `source_declarations`, `source_traversal_status`, `source_discrepancy_note`, `label_sets` and `label_prose_maker` |
| `companies.json` | Site counts, current registrations, reporting channel, Benchmark reporting and company-level BSI counts |
| `hotspots.json` | Three study regions and their studies |
| `pnec_table.json` | 134 targets (125 WHO, 126 AMRIA) in ng/L |
| `meta.json` | Build mode, counts, sources, `data_licensing`, `spl_coverage`, `application_counts`, `bsi_certificate_review`, `global_context_studies`, `medicaid_summary` and `quality_metrics` |
| `sample_formulary.csv` | 25 real NDCs, 16 of them injectables, with made-up quantities |

`spl_status` is `direct_declared`, `source_linked`, `repack_only`, `no_operations` or `not_fetched`. Product equivalence uses `ob_group_id` alone.

### Fields added in version 7

| Field | Where | Meaning |
|---|---|---|
| `has_more_documented_option` | Product | Whether `more_documented_alternatives` lists anything |
| `shared_anda_labeler_count` | Product | Labelers here selling this exact FDA application, its own included |
| `has_regulatory_order` | Product | A site tied to it by ID has an Indian tribunal or board order |
| `hotspot_linked` | Product | A site tied to it by ID is in a study region, or a filing says it sends wastewater to a shared plant in one |
| `unconfirmed_address_match` | Site link | Only an address ties the product to the site |
| `address_match_contradicted` | Site link | The label's text names another country, or another state for a US site |
| `historical_linkage_method` | Site link | `ADDRESS_MATCH`, kept where a label later confirmed the site by ID |
| `registration_active`, `registration_expiration_date` | Factory | FDA lists the site, and its registration had not expired at build time |
| `registered_factories`, `unregistered_factories` | Company | Linked sites with and without a current FDA registration |
| `public_quantitative_reporting` | Company | The company itself publishes compliance results |
| `application_counts` | `meta.json` | API gap and site gap by FDA application as well as by NDC |
| `undisclosed_rx_share_factory_only_pct`, `undisclosed_rx_share_with_labeler_pct` | `medicaid_summary` | 68.0 and 54.0. The second also gives credit for the labeler's own reporting |
| `sole_din_owner_in_group`, `group_din_owner_count` | Canadian product | DIN owners with the same ingredients, strength, form and route |

`linkage_method` can also be `DAILYMED_SPL_SOURCE`, for a site named by a repackager's verified source label.

### Fields kept from version 6

| Field | Where | Meaning |
|---|---|---|
| `ob_group_id` | Product | Orange Book ingredient, form and route, strength and single A-series code, joined by `\|`. Null when unrated, discontinued, conflicting or multi-code. Only AB and AP groups produce options |
| `orange_book_other_applications` | Product | Other marketed applications in the group, given only where the index holds no other labeler. Never call such a product the only one |
| `site_link_status` | Product | `linked`, or `unlinked_fda_listed` for an active FDA listing that no source ties to a site. An unlinked product has the tier `undisclosed` |
| `brand_name` | Product | Proprietary name, when it differs from the generic name |
| `medicaid_rx_2025`, `medicaid_spend_2025` | Product | National Medicaid outpatient prescriptions, and US dollars before rebates |
| `label_prose_maker` | Label | `text`, `role`, `country_mentioned` and `section`, or null |
| `regulatory_orders` | Factory | Case, authority, dates, finding, `status`, `appeal_status`, `penalty_inr_lakh`, `match_basis`, source and its SHA-256 |
| `wastewater_destination` | Factory | `type`, `facility_name`, `region_id` and `source_note`. It describes routing, not what the water contains |
| `medicaid_summary`, `quality_metrics` | `meta.json` | Volume totals and shares, and published self-checks |

**Left out when false or null**, to keep the file small:

- on a product: `has_more_documented_option`, `has_regulatory_order`, `hotspot_linked`, `api_site_declared`, `options_overlap`, `brand_name`, `medicaid_rx_2025` and `medicaid_spend_2025`
- on a site link: `api_mfr`, `bsi_certified`, `unconfirmed_address_match` and `address_match_contradicted`
- in `evidence_flags`: every false flag

Read a missing flag as false. Read missing Medicaid volume as unknown, not zero, because CMS withholds small counts. `ob_group_id: null` is always sent, and means FDA gives no single rating.

### Version 7 coverage

- **Products:** 5,235, of which 4,471 are antibiotics. 3,525 antibiotics link to a site and 946 are unlinked. No public record names the API maker for 96.6% of the linked ones.
- **By application:** the 4,471 antibiotics sit under 1,034 applications (856 ANDA, 178 NDA), and 137 list no application number. The API maker is missing for 93.9% of applications and 97.3% of NDCs. 206 applications have no linked site. Repackagers account for 1,737 NDCs but 0.03% of Medicaid prescriptions.
- **Labels:** 3,556 label sets. 4,437 of 4,471 antibiotic NDCs have a label read (99.2%). 3,785 antibiotics name a maker in label text.
- **Label links:** 693 links at 170 sites come from labels: 398 from the product's own label and 295 from a verified source label. Each needs a declaration of API or finished-dose manufacture and one DECRS match. Packing, labeling and testing never add one.
- **Address matches:** 987 links in the index stay unconfirmed. The label's text contradicts 73 of them.
- **Equivalence:** 3,922 products fall in 266 Orange Book groups. 876 have a more-documented option, 810 rated AB and 66 rated AP. No product is wrongly called the only one.
- **Injectables:** 714 AP-rated products have a group, and 705 have an equivalent under another application.
- **BSI:** 56 reviewed certificates at 15 US-linked sites. 13 more were reviewed and not matched. 76 products earn credit.
- **Medicaid:** 1,531 antibiotic NDCs, 57.3 million prescriptions, $1.705 billion before rebates.
- **Indian orders:** 5 factories. 166 antibiotics are tied to one by ID. All 166 carry both product flags, and none is offered as an option.
- **Company-level BSI:** `bsi_company_certificate_count`, `bsi_company_has_certified_sites` and `bsi_company_sites_note` describe a company. They never certify a site or product.
- **Certificate expiry:** `lifecycle_status` is `expiring_soon` at 30 days or fewer and `expired` after the date. The browser rechecks on the day.
- **Regions:** Patancheru–Bollaram, Baddi–Barotiwala–Nalagarh and the Pearl River Delta. Global context studies change no tier.

## Licensing contract

The root [`LICENSE`](LICENSE) puts the code under MIT and lists the third-party terms that apply to the data. `meta.data_licensing` and `datapackage.json` carry the same terms for software to read, and the app shows them on `/hotspots`. WHO (CC BY-NC-SA 3.0 IGO) and AMRIA (all rights reserved) are always listed apart, although `pnec_table.json` holds both. So are Health Canada's DPD (Open Government Licence – Canada) and its Critical and Vulnerable Drug List (Canada.ca terms). The combined data is not cleared for commercial use. The full matrix is in the [methodology](docs/methodology-and-citations.md#licensing).

## Canada (`/canada`)

**No public Canadian record links a DIN to a factory.** The DPD and product monographs name only the DIN owner. The route is therefore a DIN lookup, a transparency-gap audit, a follow-up register, and a bilingual disclosure-request and GPO RFP toolkit. It is not a Canadian copy of the US site search.

| File in `canada/` | Contents |
|---|---|
| `drugs.json` | 569 marketed human DINs for antibiotics and tuberculosis drugs: `din` (eight-digit text), `din_owner` and address, `ingredients[]`, `pnec_keys[]`, `is_systemic_j01` (455, of which 445 or 97.8% match a PNEC), `critical_vulnerable` (225), `sole_din_owner_in_group` (126) and `site_link_status`, always `not_public_in_canada`. 69 DIN owners |
| `meta.json` | Extract date, sources, counts, license notes, list-matching method and `transparency_status` |
| `sample_formulary.csv` | 18 real DINs with made-up quantities. Two lack their leading zeros on purpose |

Rules:

- **No US evidence crosses over.** The build and the browser both reject a record with a factory, FEI, certificate, tier or manufacturer field. No corporate BSI certificate is credited to a DIN.
- **A DIN is never read as an NDC.** `02450860` is quetiapine in Canada, and the same digits are a US metronidazole NDC. The Canadian search returns nothing for it.
- **Zeros are restored, digits are never guessed.** `2292270` becomes `02292270`, and `15547` becomes `00015547`. NPNs and PINs are set apart.
- **The DIN owner is never called the manufacturer**, and its address is never shown as a site.
- **A single DIN owner is a supply warning.** 93 of the 126 are not on Health Canada's list, and the page says that does not make them safe to disrupt. The count does not show how many makers supply the owner.
- **No ranking and no substitution advice.** Ontario's interchangeability law excludes public hospitals, so the hospital's P&T committee decides.
- **The RFP insert scores 10 points:** sites 2, licence annex 2, effluent verification 4, change notice and audit 2.
- **Letters and RFP inserts exist in English and French.** Typed and registry text is reduced to one line, so it cannot add lines to a letter.
- `drugs.json` loads only on `/canada`. The browser journey checks this.

The `--fda-only` build and its descriptor leave Canada out. The quarterly refresh does not rebuild it.

## US government-only build (`--fda-only`)

Reads the FDA NDC Directory, DailyMed, DECRS, the Orange Book, EPA ECHO and CMS Medicaid data. It loads no ProPublica rows, WHO product export, Indian orders, BSI, company, region or PNEC data. It leaves out `medicaid_summary` and `quality_metrics`, and sets `meta.build_mode` to `fda_only`. The web app then shows a banner and says "not checked" wherever a source is missing. It removes the noncommercial sources but is not legal clearance.

## Web app (`web/`)

- **`/`:** search by name, brand or NDC, including drug strings pasted from an EHR or wholesaler export, such as `CEFAZOLIN SOD 1GM VL 25`. Shows headline findings, evidence matrix, label declarations, labels that share an application, EPA numeric exceedances, overdue reports and action levels, certificate warnings, Indian orders and more-documented AB- and AP-rated options.
- **`/audit`:** column mapping, five optional contract columns (`contract_number`, `award_tier`, `contract_expiry`, `unit_price`, `unit_of_measure`), a CSV report and a P&T brief.
  - A contract with fewer than 180 days left is in its renewal window, and its letter comes first. Quantities in different units are never added.
  - Letters go to the **awarded labeler** by default, and a toggle groups them by **linked factory**. Labeler mode also covers products with no linked factory. In the full index that is all 946 unlinked antibiotics, 253 of them injectables.
  - The recipient is a contract supplier, a repackager or unconfirmed. A contract number in the list settles it as a contract supplier, unless every product is repackaged.
- **Follow-Up Register** (`/audit` and `/canada`): saved in `localStorage`, under a separate key for each market. It can be exported as CSV or JSON. A request is `not_contacted`, `sent`, `no_response`, `refused`, `claimed_confidential` or `replied`. Each of five subjects is `not_answered`, `refused`, `claimed_confidential`, `claimed_not_evidenced` or `evidenced`.
- **`/leaderboard`:** reporting by company, linked and currently registered sites, worldwide certificates, and the 2026 AMR Benchmark figures.
- **`/hotspots`:** study regions, global river and policy explainers, pathway diagram, policy timeline, glossary, methodology, WHO Good and Stringent levels, sources, license terms, data package download and BibTeX.
- **`/canada`:** DIN lookup, DIN formulary audit with register, and GPO RFP insert with a Canada, US and EU comparison and Canadian water evidence.

The audit's "Hotspot-linked" count and its `hotspot_linked` CSV column use a factory's registered address. They do not read the product field `hotspot_linked`, which also covers wastewater routing. The app shows routing as a separate fact.

## Verification

`./scripts/verify_all.sh` runs the Python and web tests, both fuzzers, lint when Ruff is installed, type check, production build and the browser journey. At version 7.0.0 that is 137 Python tests, 569 web tests, 28,638 fuzzer trials over three seeds with 0 failures, and 31 browser journey steps. CI omits the journey. A quarterly workflow refreshes the data and opens a pull request.
