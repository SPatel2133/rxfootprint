# RxFootprint v10.0.0: design and data contracts

## Mission

Every record follows one chain: **product label → declared operation → establishment → certificate or regulatory record → what is still left to ask.**

Seven routes (`/`, `/cabinet`, `/map`, `/audit`, `/leaderboard`, `/hotspots`, `/canada`), static JSON, no backend and no accounts. A formulary pasted into `/audit` or `/canada` stays in the browser, and so does the list in `/cabinet`. There is no pollution score.

## Evidence rules

- Label declarations, ProPublica links and FDA site registrations stay separate. A registration never shows what a site did for one product, and a label never shows which site made a lot.
- **An address match is not proof.** Unless a current label names the site by establishment ID, an `ADDRESS_MATCH` link carries `unconfirmed_address_match`. It sets no EPA or regional flag and never supports an option. It keeps a company or certificate tier only where the label's text names the registered firm as the maker.
- **Label text is not an ID.** Where a label declares no establishment but prints a maker and place that match exactly one FDA registration, the link has `linkage_method: SPL_PROSE_UNIQUE_FEI` and `prose_match_unconfirmed`. It sets no flag, tier, certificate, company credit or order, and never supports an option. The app reads the site's record through one function, `recordOf`, which returns nothing for such a link.
- **A lead is not a link.** `anda_leads` names sites that another labeler's product under the same FDA application declares. It appears only on unlinked products, counts in no total, and is always titled "Same-application lead — not a direct NDC site link".
- **Antibiotic-only standards never apply to everyday drugs.** BSI AMR certificates, AMR Benchmark / company antibiotic reporting, WHO 2024 / AMRIA PNECs, AMR hotspot regions, and "more-documented" switching options apply strictly to `is_antibiotic: true`. Non-antibiotic products get `certificate_scope: "not_applicable"`, `company_reporting: "not_applicable"`, `hotspot_id: null`, and a 3-question evidence verdict. Unread DailyMed labels (`spl_status: "not_fetched"`) explicitly show `"Label not read"` rather than `"undisclosed"`.
- **Site-wide EPA TRI 2025 records never change tiers.** Matched strictly on EPA FRS `registry_id` (12 US sites, 353 products). Off-site transfers are stored separately from on-site releases and never called releases. Zero contact PII is retained.
- **Over-the-counter (OTC) listings are never inferred or counted as undisclosed.** 56,670 active FDA `HUMAN OTC DRUG` listings are excluded because ProPublica covers prescription generics only.
- Certificate credit needs an in-date certificate, every active ingredient, the same company and address, and the right form and stage. API credit needs an API declaration at that FEI. A certificate with no stated stage, at a site registered for both stages, certifies nothing.
- AMRIA certification is not WHO Good or Stringent (WHO 2024, Box 5).
- **`company_disclosed` needs published compliance results.** Aurobindo, Cipla, GSK, Sandoz, Shionogi and Teva qualify. A public method without results, or a report to the Benchmark in confidence, does not.
- A `general_esg_only` report has no results against antibiotic limits and earns nothing. A zero liquid discharge (ZLD) claim is a company statement.
- Company reporting, EPA records, the EU register archive and regional studies never stand in for a measurement at a site. Zero exceedances is not a clean antibiotic result.
- Tiers, strongest first: `bsi_certified`, `company_disclosed`, `undisclosed`, `hotspot_undisclosed`, `epa_flagged`. A study region is only context, so `epa_flagged` ranks last. The pipeline (`pipeline/equivalence.py`) and the web app (`web/src/lib/tiers.ts`) use the same `TIERS` order, and `test_tier_order_matches_the_web_app` fails if they differ. A product's headline tier is its strongest link, so conflicting sites are shown beside it.
- An Indian pollution board order is a permit record. It sets no tier or EPA flag. It sets `has_regulatory_order` on linked products and stops a site from qualifying a product as an option. The app names it "Indian pollution-board order", apart from the EPA compliance flag, which is our own screening threshold. `siteFlags` in `web/src/lib/tiers.ts` decides both for the lookup, the cabinet, the drawer and the cards. An unconfirmed link carries neither.
- A maker named in label text is an unverified statement. It never raises a tier. It can corroborate or contradict an address match, or add an unconfirmed link as described above.
- Medicaid volume ranks and weighs. It never changes evidence, and it is not hospital spending.
- "More documented" means more public paperwork. It is not lower emissions or a switching recommendation.

## More-documented options

An option must meet every condition:

1. The same `ob_group_id`, with the exact same `AB` or `AP` code, and not discontinued.
2. A **different FDA application**. Another label on the same ANDA is the same source.
3. A shared route class. An oral product never meets an injected one.
4. Every linked site ranks above the target's best tier and is certified or company disclosed.
5. No linked site has an EPA flag, a study-region location, a pollution board order, an unconfirmed address match or an unconfirmed label-text match.

Injectable strengths are compared within one application, by amount per container or per millilitre, because the Orange Book writes "EQ 1GM BASE/VIAL" and the NDC Directory "1 g/20mL". A listing joins a group only when one Orange Book row fits.

## Pipeline (`pipeline/`)

Python 3.9+, standard library only. [pipeline/README.md](pipeline/README.md) holds the join rules.

| File | Role |
|---|---|
| `build_data.py` | Builds `web/public/data/` including `everyday.json` and `meta.everyday_summary`. `--refresh` downloads again, `--fda-only --out <DIR>` builds the government-only set |
| `categories.py` | Deterministic 11-category everyday therapeutic classifier (`CABINET_ORDER` + `other`). Niacin and icosapent count as cholesterol medicines only when they stand alone, and vitamin or prenatal products go to `other` |
| `everyday.py` | Lossless compact columnar encoder/decoder for `web/public/data/everyday.json` |
| `tri.py`, `tri_snapshot.json` | EPA TRI 2025 site-wide chemical records (committed offline snapshot, exact FRS ID join, zero PII) |
| `sources.py` | Downloads and parses bulk inputs, registration expiry dates, route classes and injectable strengths |
| `equivalence.py` | Orange Book groups (`ob_group_id`), more-documented options and labelers per application |
| `label_prose.py`, `prose_sites.py` | The maker named in label text (`label_prose_maker`), and the reviewed rules that match one to a single registration |
| `reviewed_sites.py` | Hand-reviewed EPA matches (41), the E-PRTR archive (14 sites) and wastewater routing, each pinned to one FDA registration |
| `geocode.py` | Geocodes FDA registrations to `factory_coords.json` (offline replay and `--refresh`), checks `address_sha256`, India Post PIN polygons and land slices, and evaluates the 60-site control ledger (`geocode_audit.json`) and locked non-exact Census matches (`census_review.json`) |
| `company_reports.py` | Public reporting by the 30 companies outside the Benchmark review |
| `medicaid.py` | CMS State Drug Utilization Data 2025, national rows only |
| `indian_orders.py` | Five hand-matched Polepally orders and where each unit sends its wastewater |
| `quality.py`, `accuracy_audit.py` | Published self-checks and application counts, and the [accuracy audit](docs/accuracy-audit.md) |
| `summaries.py` | Company, region and source summaries |
| `spl.py` | DailyMed labels, operation codes, and up to two verified steps from a label to its source |
| `bsi.py` | A small hand-reviewed table of certificates, each linked to BSI's own page. BSI's directory is not copied |
| `reference_data.py` | Reviewed site matches (`BSI_SITES`), near misses (`BSI_NOT_MATCHED`), companies, subsidiaries and studies |
| `who_rules.py` | WHO and AMRIA effluent rules |
| `canada.py` | Builds `web/public/data/canada/` and updates `datapackage.json`. Run `python3 -m pipeline.canada` |
| `communities.py` | Reviewed records of 32 more places, written to `communities.json`. It sets no tier, flag or alternative |
| `datapackage.py` | Writes `datapackage.json`, and holds the version and the third-party terms |
| `coverage_guard.py` | Fails a refresh if label coverage drops by more than 5% |

## Data contracts (`web/public/data/`)

`datapackage.json` is a [Data Package v2](https://datapackage.org) descriptor at version 10.0.0. It lists each published file, `canada/` included, with its fields, size, SHA-256, licenses and sources. [`CITATION.cff`](CITATION.cff) says how to cite the dataset.

| File | Contents |
|---|---|
| `search_index.json` | Array of products keyed by `ndc`, with `factories[]`, `best_tier`, `evidence_summary`, `evidence_flags`, `spl_status`, `te_code`, `route`, `more_documented_alternatives` and the fields below. The build fails above 7,000,000 bytes. It now holds 6,889,873 |
| `everyday.json` | Compact columnar payload of the remaining 31,397 everyday US prescription products (3,220,194 bytes raw / 535,627 bytes gz; budget ≤ 6 MB raw, ≤ 750 KB gz), lazily appended in the browser via `useFullCatalog()` |
| `factories.json` | Sites by FEI: address, `registered_address`, `lat`, `lng`, `geo_precision`, `geo_source`, `registered_operations`, `registration_active`, `bsi_amr.certificates[]`, `epa_echo.dmr_summary`, `tri_2025`, `hotspot_id`, `evidence[]`, `regulatory_orders[]`, `wastewater_destination`, `eprtr_archive` and `parent_disclosure_unconfirmed` |
| `spl_evidence.json` | Label records by NDC: `direct_declarations`, `source_declarations`, `source_traversal_status`, `source_discrepancy_note`, `source_chain`, `repack_operation_declared`, `label_sets`, `label_prose_maker` and `prose_site_match` |
| `companies.json` | 44 companies: site counts, current registrations, reporting channel, Benchmark review or own report, and company-level BSI counts |
| `hotspots.json` | Three antibiotic study regions and their studies. Only these regions set a site's `hotspot_id` and the `hotspot_undisclosed` tier |
| `communities.json` | 32 more documented places: water studies, EPA solvent cleanups, river surveys and state permit summaries. Context only, as described below |
| `pnec_table.json` | 134 targets (125 WHO, 126 AMRIA) in ng/L |
| `meta.json` | Build mode, counts, sources, `geo_summary`, `data_licensing`, `spl_coverage`, `application_counts`, `bsi_certificate_review`, `global_context_studies`, `medicaid_summary` and `quality_metrics` |
| `sample_formulary.csv` | 25 real NDCs, 16 of them injectables, with made-up quantities |

`registered_operations` lists the union of operations across active DECRS rows for the FEI. The name, address and expiration come from one row. The last manufacturing or API manufacturing row wins, unless the last active row already matches an EPA record. Without a manufacturing row, the last active row wins. An operation can belong to another building under the same FEI.

The ProPublica coverage note in `meta.json` counts rows and distinct NDCs in the raw CSV before any filtering or label additions.

`spl_status` is `direct_declared`, `source_linked`, `repack_only`, `no_operations` or `not_fetched`. Product equivalence uses `ob_group_id` alone.

### Documented places (`communities.json`)

With the three regions of `hotspots.json`, the app shows **35 documented places in 15 countries**. The two files stay apart on purpose. `pipeline/communities.py` writes a companion dataset that never feeds `HOTSPOTS` in `reference_data.py`, so it changes no tier, flag, alternative, audit count or letter, and `hotspots.json` and `factories.json` keep the same bytes.

| Filter on `/hotspots` | `evidence_kind` | Places |
|---|---|---:|
| Manufacturing hubs | the regions of `hotspots.json` (3), `manufacturing_watershed` (3), `manufacturing_effluent` (2) | 8 |
| Mixed watersheds | `mixed_watershed` | 9 |
| EPA solvent cleanups | `regulatory_cleanup` | 3 |
| Global river burden | `mixed_river_burden` | 8 |
| US permit & TRI hubs | `regulatory_records` | 7 |

- **Record:** `id`, `name`, `region`, `country`, `evidence_kind`, `feis[]`, `factory_count`, `ndc_count`, `antibiotic_ndc_count`, `key_contaminants[]`, `summary`, `studies[]`, `lat`, `lng` and `coord_basis`. River surveys add `wilkinson_rank` and the cumulative concentrations. State summaries add ECHO, compliance-flag and TRI counts.
- **Points:** `lat`, `lng` and `coord_basis` are all set or all `null`. 34 of the 35 places have a point, which marks an area and never a source. `us_pharma_wwtps` has none, because the studies do not name the sampled plants.
- **Studies:** each has an `https` address and `basis_reviewed`, either `full_text` or `abstract`, which the page shows.
- **Factory links:** a river survey never ties to a factory, whatever its `feis` hold. State permit summaries are returned apart from the communities (`regulatoryHubs` in `linkedPlacesForFeis`), and a cabinet does not list them. Sites in `unconfirmedFeis` tie no place to a product.
- **Optional file:** a 404 means an older build and reads as an empty list. Any other error leaves the three regions on the page with a retry, and never holds up the cabinet's counts or card. The `--fda-only` build writes an empty list.

### Fields added in version 10

| Field | Where | Meaning |
|---|---|---|
| `category` | Product | One of 10 Medicine Cabinet buckets (`pain`, `heart`, `cholesterol`, `diabetes`, `mental_health`, `nerve`, `hormones`, `stomach`, `breathing`, `antibiotics`) or `other` (omitted on antibiotics to stay under the `search_index.json` budget) |
| `everyday_summary` | `meta.json` | Combined 36,632-product totals (`2,136` generics, `940/995` factories covered, `87.5%` Medicaid Rx share, `97.6%` non-antibiotic API unknown, `56,670` OTC excluded, `12` TRI 2025 factories / `353` products) plus per-category 5-bar chart buckets |
| `tri_2025` | Factory | EPA TRI 2025 site-wide estimates (`on_site_air_lb`, `on_site_water_lb`, `on_site_other_lb`, `on_site_total_lb`, `potw_transfer_lb`, `off_site_transfer_lb`, `off_site_release_lb`, `chemicals[]`, `caveat`, `source_url`, `retrieved_at`) |
| `everyday.json` | Data file | Compact columnar payload (`version: 1`, `n`, `fei[]`, `links[]`, `sites[][]`, `cols{}`) validated strictly by `validateEverydayPayload()` |

### Fields added in version 9

| Field | Where | Meaning |
|---|---|---|
| `lat`, `lng` | Factory | WGS84 decimal coordinates, or `null` when `geo_precision` is `unlocated`. Never substituted with a country centroid |
| `geo_precision` | Factory | `facility_reported` (135), `street` (171), `postal_or_city` (463) or `unlocated` (226) |
| `geo_source` | Factory | `epa_echo` (121), `eea_eprtr` (14), `us_census` (158), `reviewed_site` (105), `geonames_postal` (294), `geonames_city` (77), or `null` when `unlocated` |
| `registered_address` | Factory | Verbatim FDA DECRS address string with city, region and country, hashed in `pipeline/factory_coords.json` to invalidate stale points automatically |
| `geo_summary` | `meta.json` | Strict integer totals (`total_factories`, `mapped_count`, `unlocated_count`, `by_precision`, `by_source`, `stale_count`, `missing_count`) plus `method_error_km` and `source_error_km` (`{ n, median, p90 }` with positive-integer `n`) from the 60-site control ledger |

Web dataset validation (`web/src/lib/dataset.ts`) enforces strict FEI key agreement on `factories.json`, `±90° / ±180°` bounds on factory and hotspot coordinates, exact integer equality across `geo_summary` breakdowns, and positive-integer sample sizes `n`.

### Fields added in version 8

| Field | Where | Meaning |
|---|---|---|
| `prose_match_unconfirmed`, `prose_via_source_ndc` | Site link | The site is known only from text on a label, and the source product whose label prints it |
| `anda_leads` | Product | `application_number`, `feis[]`, `donor_ndcs[]`, `multi_site`, `evidence_method` and `note`. Only on unlinked products |
| `source_chain`, `repack_operation_declared` | Label | The source products followed, in order, and whether this label itself declares repacking |
| `prose_site_match` | Label | The one registration the printed maker and place match, with the statement and the basis |
| `epa_echo.epa_caveat_note` | Factory | What a reader must know before using the counts. 24 of the 121 matched sites carry one |
| `eprtr_archive` | Factory | EU pollutant register, 2007–2019: latest water releases and wastewater transfers, years and `caveat`. An empty list means nothing above the threshold, not zero |
| `parent_disclosure_unconfirmed` | Factory | Ownership only, as above. 5 sites |
| `wastewater_destination.type` | Factory | Also `industrial_park_wwtp`, with `source_url` |
| `amr_benchmark_2026_assessed` | Company | True for the 14 reviewed against the AMR Benchmark. Lupin and Dr. Reddy's rest on its 2018 edition. For the other 30, `amr_benchmark_disclosure` is `not_assessed` |
| `reporting_channel` | Company | Also `general_esg_only` (23 companies) |
| `report_title`, `report_year`, `report_url`, `verification_quote` | Company | The report read, and a quotation from it |
| `zld_claimed`, `facility_coverage_note`, `parent_company` | Company | A ZLD claim (null where nothing is recorded), and which linked sites the claims leave out |
| `corporate_context` | Canadian product | The DIN owner's group and its reporting channel. It never identifies the factory |
| `literature_pnec` | Canadian product | A Kneis et al. (2025) resistance value, with its method and uncertainty |

`bsi_company_certificate_count` and `bsi_company_has_certified_sites` can be null. The directory was not searched for that company, or the total was not counted.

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

`linkage_method` can also be `DAILYMED_SPL_SOURCE`, for a site named by a verified source label, `DAILYMED_SPL_SOURCE_2HOP`, for one named by the source's own source, or `SPL_PROSE_UNIQUE_FEI`.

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
- on a product, too: `anda_leads`
- on a site link: `api_mfr`, `bsi_certified`, `unconfirmed_address_match`, `address_match_contradicted` and `prose_match_unconfirmed`
- on a factory: `eprtr_archive`, `wastewater_destination`, `regulatory_orders` and `parent_disclosure_unconfirmed`
- in `evidence_flags`: every false flag

Read a missing flag as false. Read missing Medicaid volume as unknown, not zero, because CMS withholds small counts. `ob_group_id: null` is always sent, and means FDA gives no single rating.

### Version 8 coverage

- **Products:** 5,235, of which 4,471 are antibiotics. 3,829 antibiotics link to a site, 188 of them only by label text. 642 are unlinked: 88 have a same-application lead and 554 have none. No public record names the API maker for 96.9% of the linked ones.
- **By application:** the 4,471 antibiotics sit under 1,034 applications (856 ANDA, 178 NDA), and 137 list no application number. The API maker is missing for 93.8% of applications and 97.3% of NDCs. 156 applications have no linked site. Repackagers account for 1,835 NDCs but 0.03% of Medicaid prescriptions.
- **Labels:** 3,577 label sets. 4,456 of 4,471 antibiotic NDCs have a label read (99.7%). 3,810 antibiotics name a maker in label text.
- **Label links:** 834 links at 176 sites come from label declarations: 409 from the product's own label and 425 from a verified source label, 18 of them two steps away. Each needs a declaration of API or finished-dose manufacture and one DECRS match. Packing, labeling and testing never add one.
- **Address matches:** 987 links in the index stay unconfirmed. The label's text contradicts 73 of them.
- **Equivalence:** 3,922 products fall in 266 Orange Book groups. 876 have a more-documented option, 810 rated AB and 66 rated AP. No product is wrongly called the only one.
- **Injectables:** 714 AP-rated products have a group, and 705 have an equivalent under another application.
- **BSI:** 57 reviewed certificates at 16 US-linked sites. 13 more were reviewed and not matched. 79 products earn credit.
- **Medicaid:** 1,531 antibiotic NDCs, 57.3 million prescriptions, $1.705 billion before rebates.
- **Companies:** 44. Six publish results against antibiotic limits, all of them among the 14 reviewed against the Benchmark. 0 of the other 30 do.
- **EPA:** 121 US sites matched, 36 flagged. 41 were matched by hand through a permit record that names the FDA firm. Of 76 US sites linked to an antibiotic, 64 have a record.
- **EU register archive:** 14 sites. **Wastewater destinations:** 9 sites.
- **Indian orders:** 5 factories. 172 antibiotics are tied to one by ID. All 172 carry both product flags, and none is offered as an option.
- **Company-level BSI:** `bsi_company_certificate_count`, `bsi_company_has_certified_sites` and `bsi_company_sites_note` describe a company. They never certify a site or product.
- **O.A. 24/2023:** listed for final hearing on 19 August 2026. No later final order, stay or dismissal was found through 24 December 2026.
- **Certificate expiry:** `lifecycle_status` is `expiring_soon` at 30 days or fewer and `expired` after the date. The browser rechecks on the day.
- **Factory coordinates (v9):** 769 of 995 (77.3%) factories have a map point (`135` `facility_reported`, `171` `street`, `463` `postal_or_city`) and 226 stay `unlocated` (46 inactive with no address + 180 unresolved/conflicting), with `0` stale and `0` missing snapshot entries. See [docs/geocoding-audit.md](docs/geocoding-audit.md).
- **Regions:** Patancheru–Bollaram, Baddi–Barotiwala–Nalagarh and the Pearl River Delta. Global context studies change no tier.

## Licensing contract

The root [`LICENSE`](LICENSE) puts the code under MIT and lists the third-party terms that apply to the data. `meta.data_licensing` and `datapackage.json` carry the same terms for software to read, and the app shows them on `/hotspots`. WHO (CC BY-NC-SA 3.0 IGO) and AMRIA (all rights reserved) are always listed apart, although `pnec_table.json` holds both. So are the two CC BY 4.0 sources, the EEA's E-PRTR archive and Kneis et al. (2025), and Health Canada's DPD (Open Government Licence – Canada) and its Critical and Vulnerable Drug List (Canada.ca terms). The combined data is not cleared for commercial use. The full matrix is in the [methodology](docs/methodology-and-citations.md#licensing).

## Canada (`/canada`)

**No public Canadian record links a DIN to a factory.** The DPD and product monographs name only the DIN owner. The route is therefore a DIN lookup, a transparency-gap audit, a follow-up register, and a bilingual disclosure-request and GPO RFP toolkit. It is not a Canadian copy of the US site search.

| File in `canada/` | Contents |
|---|---|
| `drugs.json` | 569 marketed human DINs for antibiotics and tuberculosis drugs: `din` (eight-digit text), `din_owner` and address, `ingredients[]`, `pnec_keys[]`, `is_systemic_j01` (455, of which 445 or 97.8% match a PNEC), `critical_vulnerable` (225), `sole_din_owner_in_group` (126), `corporate_context` (247), `literature_pnec` (5) and `site_link_status`, always `not_public_in_canada`. 69 DIN owners |
| `meta.json` | Extract date, sources, counts, license notes, list-matching method and `transparency_status` |
| `sample_formulary.csv` | 18 real DINs with made-up quantities. Two lack their leading zeros on purpose |

Rules:

- **No US site evidence crosses over.** The build and the browser both reject a record with a factory, FEI, certificate, tier or manufacturer field. No corporate BSI certificate is credited to a DIN.
- **Corporate context is a separate panel.** For 247 DINs whose owner matches a reviewed company by name, the drawer shows that company's reporting channel under "Corporate-level reporting (does not identify this DIN's factory)". The browser rejects a record whose note does not say so.
- **A research PNEC never joins the framework tables.** The five Kneis values stand in a block of their own with the method: conversion factor 0.004 (equal to dividing by 250), with no assessment factor. Rifabutin and pyrazinamide carry a high-uncertainty warning.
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

Reads the FDA NDC Directory, DailyMed, DECRS, the Orange Book, EPA ECHO, US Census coordinates (for EPA/Census sites in the full snapshot) and CMS Medicaid data. It loads no ProPublica rows, WHO product export, Indian orders, BSI, company, region, E-PRTR, GeoNames, OpenStreetMap or PNEC data. It leaves out `medicaid_summary` and `quality_metrics`, and sets `meta.build_mode` to `fda_only`. The web app then shows a banner and says "not checked" wherever a source is missing. It removes the noncommercial sources but is not legal clearance.

## Web app (`web/`)

- **`/`:** search by name, brand or NDC, including drug strings pasted from an EHR or wholesaler export, such as `CEFAZOLIN SOD 1GM VL 25`. Shows headline findings, evidence matrix, label declarations, labels that share an application, EPA numeric exceedances, overdue reports and action levels, certificate warnings, Indian orders and more-documented AB- and AP-rated options. Unconfirmed label-text matches, same-application leads, EPA notes and the EU register archive each carry their own limit.
- **`/cabinet`:** up to 12 products, with their linked sites, countries, site-wide records and ingredient-maker status.
  - **Address:** `#items=<ndc>,~<ndc>`. The products stay after the hash, so no request carries them. `~` marks an example listing that nobody matched to a bottle, and links without it still work. `?items=` from older links moves behind the hash on load. An entry that is no product code is left out with a notice.
  - **Tab memory:** `sessionStorage["rxfootprint:cabinet"]` holds the cabinet built in this tab. A list that differs from it is shown as "Shared medicine cabinet". From `/audit`, "Add to cabinet" opens a new tab on `/cabinet#items=<ndc>`.
  - **Unconfirmed links:** `unconfirmedOnly` marks a product whose every link is an address match or label text that nothing confirms. The page and both cards count them.
- **Share cards (`web/src/lib/shareCard.ts`):** 2400×1350 PNGs of one product, a cabinet or a map trace, drawn in the browser. Site flags have a line of their own, never on the wastewater row. Posts for X stay within 280 weighted characters and always end with the caveat, the advice not to stop or switch, and one link.
- **Link previews (`web/public/og/`):** `home`, `cabinet`, `map` and `audit`, 1200×630, drawn by `npm run og` from the published data. The script stops if a count does not match `meta.json`, or once an everyday label has been read and the headline sentence is out of date.
- **`/map`:** interactive 3D factory globe and street map using MapLibre GL JS `6.23.1` (WebGL2).
  - **Bundled globe → street tiles:** zoom `0–5` renders bundled local Natural Earth 50m geometry (`web/public/geo/world-50m.json`, built by `web/scripts/build-geo.mjs`). Zooming past zoom `5` loads keyless OpenFreeMap Positron light vector tiles (`https://tiles.openfreemap.org/styles/positron`) up to zoom `15`.
  - **Route-scoped CSP & worker isolation:** in `web/next.config.ts`, `/`, `/cabinet`, `/audit`, `/leaderboard`, `/hotspots` and `/canada` enforce `connect-src 'self'; worker-src 'none'`. Only `/map` and `/maplibre-gl-csp-worker.js` (synced from `maplibre-gl` by `web/scripts/sync-map-worker.mjs`, zero `blob:` workers) allow `connect-src 'self' https://tiles.openfreemap.org; worker-src 'self'`. Every link into or out of `/map` uses a plain `<a>` via `SiteLink.tsx` so browser CSP switches cleanly in both directions.
  - **Build hygiene:** `web/scripts/maplibre-loader.cjs` prevents Turbopack from copying ~5 MB of unused MapLibre files into `.next/static` (trimming `.next/static` from ~7.8 MB to ~2.8 MB). MapLibre loads only on `/map`, never in initial scripts for any other route.
  - **Honest visual grammar & fallbacks:** solid dots for `facility_reported` and `street` points (auto-zoom 14, cap 15, never claiming rooftop); hollow rings plus p90 uncertainty discs at zoom `8+` (`discRing`, with polar cap handling) for `postal_or_city` points (auto-zoom 9, cap 11 for postal / 9 for city/locality). Shared coordinates (with antimeridian `±180°` / `-0` normalization) open a selectable multi-site picker instead of spiderfying. `unlocated` sites are listed in the rail and never placed on a country center. Zero-WebGL2 browsers fall back to the SVG `FlatMap` plus the full searchable list; blocked or offline tiles cap zoom at `5` with a plain notice.
  - **Client-side search safety:** typed queries stay in `#` URL hash fragments, never sent to any server. All word-lookup tables across US and Canada search (`web/src/lib/lookup.ts`) use `wordTable()` (`Object.create(null)`) so prototype keys such as `"constructor"` or `"toString"` cannot throw or match.
  - **Arcs:** dashed great circles join the linked sites outside the US to one point in the US, for a product or a cabinet. They are not shipping routes. The note stands in the trace panel on a desktop and above the globe on a phone. The legend repeats it only when that copy is covered: by a site or picker panel on a desktop, or by the full-screen map on a phone, where it sits inside the closed “Legend” control. Two copies never show at once, and a journey step checks that the first screen of a trace shows exactly one.
  - **Cabinet traces:** `/map#feis=<fei>,…&unconfirmed=<fei>,…`. The second list names the sites that no confirmed link ties to the cabinet. A link without it, such as an older `?feis=` link, says that some links may be unconfirmed.
  - **Region traces:** `/map#feis=<fei>,…&unconfirmed=&place=<id>`. The map names the region only if the region's own record lists every site in the link. Otherwise it says "factories from this link", so an edited address cannot tie a factory to a place.
  - **Studied places:** hollow rings for the 24 mapped records in `communities.json` that are not state permit summaries. They take no clicks and are hidden during an everyday drug trace. `data-communities` on the globe frame holds their number.
  - **Bidirectional Drug ↔ Factory linkage:** `siteDrugsIndex` / `siteDrugsLine` power linked-drug previews on every factory row and hover tooltip. Focusing one product renders `[data-drug-trace]` (matching `DrugDrawer`'s API-declaration logic across `search_index.json` and lazy-loaded `spl_evidence.json`), clickable collision-clamped numbered `.map-trace-pin` callouts on the globe (no invented shipping routes), a `Reset globe view` control, and a Prev/Next site stepper in `SiteInspector`. Multi-product queries offer a collapsible bottle picker; every linked drug in `SiteInspector` offers a **Trace** button. On `/` and `/audit`, `DrugMiniMap` renders a pure-SVG adaptive preview card inside `DrugDrawer` with zero MapLibre dependency.
- **`/audit`:** column mapping, five optional contract columns (`contract_number`, `award_tier`, `contract_expiry`, `unit_price`, `unit_of_measure`), a CSV report and a P&T brief.
  - A contract with fewer than 180 days left is in its renewal window, and its letter comes first. Quantities in different units are never added.
  - Letters go to the **awarded labeler** by default, and a toggle groups them by **linked factory**. Labeler mode also covers products with no linked factory. In the full index that is all 642 unlinked antibiotics, 188 of them injectables.
  - A site known only from label text gets its own opening, which asks the labeler to confirm it. Letters say that 14 companies were benchmarked, never 44, and a test ties that number to `amr_benchmark_2026_assessed`.
  - The recipient is a contract supplier, a repackager or unconfirmed. A contract number in the list settles it as a contract supplier, unless every product is repackaged.
- **Follow-Up Register** (`/audit` and `/canada`): saved in `localStorage`, under a separate key for each market. It can be exported as CSV or JSON. A request is `not_contacted`, `sent`, `no_response`, `refused`, `claimed_confidential` or `replied`. Each of five subjects is `not_answered`, `refused`, `claimed_confidential`, `claimed_not_evidenced` or `evidenced`.
- **`/leaderboard`:** reporting by 44 companies, with a `General ESG only` filter, the split between Benchmark reviews and own reports, coverage notes and ZLD claims, linked and currently registered sites, worldwide certificates, and the 2026 AMR Benchmark figures.
- **`/hotspots`:** pure-SVG atlas of the 35 documented places with filters for five evidence categories, one record per place under a note on what its kind of evidence cannot say, and links such as `/hotspots#pk_lahore`, which clear a filter that would hide the place. MapLibre never loads here. Below it: global river and policy explainers, pathway diagram, policy timeline, glossary, methodology, WHO Good and Stringent levels, sources, license terms, data package download and BibTeX.
- **`/canada`:** DIN lookup, DIN formulary audit with register, and GPO RFP insert with a Canada, US and EU comparison and Canadian water evidence.

The audit's "Hotspot-linked" count and its `hotspot_linked` CSV column use a factory's registered address. They do not read the product field `hotspot_linked`, which also covers wastewater routing. The app shows routing as a separate fact.

## Verification

`./scripts/verify_all.sh` runs the Python and web tests, both fuzzers, lint when Ruff is installed, type check, production build and the browser journey. At version 10.0.0 that is 206 Python tests (3.9 and 3.15), 869 web tests, 61,743 fuzzer trials over three seeds with 0 failures (`9,160 × 3` Python + `11,421 × 3` web), and 115 browser journey steps. CI omits the journey, and runs the Python tests on 3.9 and 3.12. A quarterly workflow refreshes the data and opens a pull request.
