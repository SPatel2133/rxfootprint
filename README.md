# RxFootprint

**Hospital pharmacists and buyers can enter a US drug code and see which factories are linked to it, what is public about their antibiotic wastewater, and what to ask the supplier next.** For [Canadian products](#canada-canada), where no factory is public, it shows the gap and writes the request.

Manufacturers are held accountable for drug quality, not the pollution generated from it. RxFootprint shows where the public record on that pollution stops. It holds no antibiotic discharge measurements for any factory and gives no pollution score.

![RxFootprint v8.0.2 home screen showing the active-ingredient finding (96.9%), how many products have no factory on record, task shortcuts, search, and the worked ceftriaxone 67184-1007 chain.](docs/images/drug-lookup.png)

*Live screenshot from version 8.0.2.*

Every record follows one chain: **product label → declared operation → establishment → certificate or regulatory record → what is still left to ask.**

## What you can do

1. **Look up a drug (`/`).** Search by name, brand, NDC, labeler or factory, or paste the string from an EHR or wholesaler export, such as `CEFAZOLIN SOD 1GM VL 25`.
   - Operations declared on DailyMed labels, historical ProPublica links and FDA site registrations stay separate.
   - WHO 2024 and AMR Industry Alliance (AMRIA) discharge targets appear side by side.
   - EPA records are split into numeric exceedances, overdue reports and action levels.
   - Five Indian factories show a pollution board order. It records a permit or consent breach, not an antibiotic effluent measurement.
   - Labels that share one FDA application are marked. Several names on the box can be one source.
   - Weak evidence is named as such. A maker known only from text on the label is an **unconfirmed label-text match**, and a site named by another label under the same application is a **lead, not a link**. Neither brings any site record with it.
   - Fourteen European sites show the EU pollutant register's archive (2007–2019). It covers general industrial pollutants and no antibiotic.
2. **Audit a formulary (`/audit`).** Paste or upload a list, or load the 25-line hospital sample (16 injectables). Your list stays in the browser. You get:
   - a CSV report and a one-page brief for a P&T committee
   - **letters to the labelers you buy from.** Every labeler with an evidence gap gets one, including the labelers of products with no linked factory. A toggle groups the letters by linked factory instead. Each comes with a technical annex and a product schedule (CSV)
   - **optional contract columns:** `contract_number`, `award_tier`, `contract_expiry`, `unit_price` and `unit_of_measure`. Contracts that end within 180 days are marked and their letters come first. Cartons are never added to vials
   - a **Follow-Up Register** kept in this browser's local storage, with CSV and JSON export. It tells a firm that `refused` or `claimed_confidential` from one that was never asked
3. **Company openness (`/leaderboard`).** Shows 44 companies: 14 reviewed against the AMR Benchmark (Lupin and Dr. Reddy's only in its 2018 edition) and 30 judged on their own reports. **None of those 30 publishes results against antibiotic limits** in what we read. 23 publish general environmental reports only, which has its own filter. Each entry gives the company's reporting, which sites its claims leave out, its linked sites, how many FDA registers today, and its BSI certificates worldwide. For example, 11 of Teva's 20 linked sites have a current FDA registration. The page also gives the 2026 AMR Benchmark's 17 companies in context: 10 report on their own sites, 8 on suppliers, and none reports meeting WHO's Stringent level before release.
4. **Read the studies and methods (`/hotspots`).** Covers published water studies around Patancheru–Bollaram and Baddi, India, and the Pearl River Delta, China. No finding is attributed to a particular factory. The page also has a pathway diagram, WHO's Good and Stringent rules side by side, a policy timeline, a glossary, license terms by source and a citation box.

**Certificate expiry warnings.** A certificate with 30 days or fewer left is marked `expiring_soon`, and one past its date `expired`. The browser rechecks the date on the day you look. Two certificates at Mylan's Waluj site, KM 788566 and KM 814095, expire on 9 January 2027. Neither credits a product in the index.

## Canada (`/canada`)

**Canada publishes no link from a DIN to a factory.** The Drug Product Database (DPD) and product monographs name only the DIN owner, which is often not the manufacturer. So this page shows no factory, certificate or company ranking, and no "better documented" product. It offers four things, and two kinds of context that are kept apart from the DIN record:

1. **DIN lookup.** Search by DIN, brand, ingredient, strength or owner. Zeros that Excel stripped are restored: `2292270` finds `02292270`.
2. **Formulary audit.** Measures the transparency gap in a hospital list, in the browser. It writes a CSV report, a P&T brief and a disclosure request to each DIN owner in English or French.
3. **Follow-Up Register.** Works like the US one and is stored apart from it. It asks for Canadian documents, not FDA site numbers.
4. **GPO RFP insert.** Four tender questions worth 10 points, 4 of them for effluent verification, in English or French, with rules that protect supply. It is a draft that no purchasing group has endorsed.

| Measure | Count |
|---|---:|
| Marketed antibiotic and tuberculosis DINs | 569, from 69 DIN owners |
| Systemic antibiotics (ATC J01) | 455, of which 445 (97.8%) match a PNEC |
| On the Critical and Vulnerable Drug List, by ingredient and route | 225 |
| Only one DIN owner for that ingredient, strength, form and route | 126, including `pyrazinamide` and `rifabutin` |
| DIN owners matched by name to a company we reviewed. Company-level reporting only, which does not identify the factory | 247 DINs, 13 owners |
| With a research value from Kneis et al. (2025), where WHO and AMRIA list none | 5: dalbavancin, delafloxacin (2), rifabutin and pyrazinamide |
| DINs with a public factory | 0 |

Of the 126 with a single owner, 93 are not on Health Canada's list. Not being listed does not make a product safe to disrupt.

The Kneis values use a conversion factor of 0.004, equal to dividing by 250, and no assessment factor. They are not comparable with WHO or AMRIA targets, and the ones for rifabutin and pyrazinamide are highly uncertain.

Why there is nothing more to show:

- Health Canada holds the factory names, in each product's Certified Product Information Document and in the annexes of importers' licences. It does not publish them by DIN.
- Its Drug and Health Product Inspections Database was temporarily offline as of 18 December 2026. It covers inspections and licensed establishments, not the factory for a DIN.
- Ontario's interchangeability law excludes public hospitals ([Drug Interchangeability and Dispensing Fee Act, s. 2](https://www.ontario.ca/laws/statute/90p23)). Ontario Drug Benefit (ODB) groups therefore cannot tell a hospital which products are interchangeable, and this page does not either.

Rebuild with `python3 -m pipeline.canada`. Add `--refresh` to download the sources again. It also updates `datapackage.json`. The quarterly refresh workflow does not cover Canada. Sources are in the [methodology](docs/methodology-and-citations.md#13-canada-methodology-and-sources).

## What the US data covers

Version 8.0.2, built 26 December 2026 (UTC). Counts come from [`meta.json`](web/public/data/meta.json) and the files beside it.

**No public record names the maker of the active ingredient for 96.9% of US-linked antibiotics** (3,710 of 3,829). The share rose from 96.6% in version 7 because 304 more products now have a site, and none of the new links says who made the ingredient. One application can sit behind many product codes, so the gap is also given by application:

| Antibiotics with no named API maker | Share |
|---|---:|
| Product codes linked to a site (3,829) | 96.9% |
| All indexed product codes (4,471) | 97.3% |
| FDA applications (1,034: 856 ANDA and 178 NDA) | 93.8% |

| Measure | Count |
|---|---:|
| Searchable products | 5,235 (4,471 antibiotics) |
| Antibiotics with a DailyMed label read | 4,456 of 4,471 (99.7%) |
| Antibiotics linked to a site | 3,829, of which 188 only by unconfirmed label text |
| Antibiotics with no factory on record | 642: 88 with a same-application lead, 554 with no lead |
| US product codes (NDCs) with a site link | 39,817 |
| Product–factory links | 48,725 (47,703 from ProPublica, 409 from the product's own label, 425 from a verified source label, 18 of them two steps away, and 188 from label text) |
| Links known only from an address match | 987 among searchable products, each marked unconfirmed |
| Factories | 995 (949 with a current FDA registration) |
| BSI certificates in our reviewed set | 57, at 16 US-linked sites |
| Products that earn certificate credit | 79 (36 at Qilu Antibiotics, 18 at Sandoz, 14 at ACS Dobfar, 9 at Pfizer Ireland, 2 at Wyeth Lederle, Catania) |
| Products with a more-documented AB- or AP-rated option | 876 (648 antibiotics) |
| Factories with a matched Indian pollution board order | 5 |
| US factories matched to EPA records | 121, of which 36 are flagged. 41 were matched by hand |
| US sites linked to an antibiotic, with an EPA record | 64 of 76 |
| EPA discharge report rows reviewed | 11,841, from 9 of the 36 flagged sites |
| European sites with an E-PRTR archive record (2007–2019, no antibiotics) | 14 |
| Sites with a known wastewater destination | 9 |
| Companies reviewed | 44 (14 against the AMR Benchmark, 30 on their own reports) |
| Discharge targets (PNECs) | 134 (125 WHO, 126 AMRIA) |
| Factories in a published study region | 26, in 3 regions |

The raw ProPublica file contains 47,705 rows across 39,008 NDCs. Two rows refer to reassigned codes, leaving 47,703 links before DailyMed and label-text additions.

### Hospital injectables

FDA rates most generic injectables `AP`, not `AB`. Both are compared.

- **714** AP-rated injectables have an Orange Book group. **705** of them have an equivalent under another FDA application, and **66** have a more-documented option.
- **Several labels can be one source.** `shared_anda_labeler_count` says how many labelers sell a product's exact application. Piperacillin/tazobactam under `ANDA-065523` carries four labelers and one linked plant. Cefepime under `ANDA-065441` also carries four labelers, with three linked sites behind them.

### What version 8 added

| Addition | Before | Now |
|---|---:|---:|
| Antibiotics with no factory on record | 946 | 642 |
| US sites linked to an antibiotic, with an EPA record | 21 of 74 | 64 of 76 |
| Companies whose public reporting we have read | 14 | 44 |

The 304 products that gained a site did so in two very different ways. **116** come from a label that names the site by ID: the product's own, its source's, or its source's source. The other **188** rest on a maker and place printed as text that match one FDA registration. Those are marked unconfirmed, sit in the tier `undisclosed`, and pass on no EPA flag, order, certificate, company report or option. Version 8.0.0 had 194. [Six were withdrawn](docs/accuracy-audit.md#second-pass-by-an-ai-reviewer-v801) after a second pass.

For another 88 products we show a **same-application lead**. In our own test, 9 of 589 single-site leads were wrong, so a lead is never counted as a link.

All **172 of 172** antibiotics tied to a Polepally unit that sends its wastewater to the PETL plant at Patancheru now carry both a regulatory order flag and a regional flag in the data. That describes routing, not what the water contains.

A company now counts as `company_disclosed` only if it **publishes compliance results itself**. Pfizer, Viatris and Fresenius Kabi do not qualify. Sun Pharma reported only to the Benchmark and is labeled `benchmark_only`. Five subsidiaries carry `parent_disclosure_unconfirmed`: we know who owns them, but nothing we read says the parent's results cover them.

### Medicaid volume, 2025

CMS data covers 1,531 of the indexed antibiotic NDCs: **57.3 million prescriptions and $1.705 billion**, before rebates.

| Share of prescriptions | |
|---|---:|
| No certified site, and no company behind a linked site that publishes results | **68.0%** ($1.416 billion) |
| The same, and the labeler does not publish results either | **54.0%** |
| A documented API site | **2.1%** |

Products with no linked site are included. A labeler's reporting does not show who made the product. This is US Medicaid *outpatient* use. **It is not hospital spending**, and injectables look smaller here than they are.

### How accurate it is

**[Read the accuracy audit](docs/accuracy-audit.md).** It checks 100 antibiotics from version 6, drawn by group, against raw FDA inputs, with 95% Wilson intervals. The checks that run on the whole index were repeated for version 8. One person read the 100 labels, for version 6 only. An independent **AI** reviewer made a [second pass over version 8.0.0](docs/v801-ai-label-audit.json). No external practitioner has completed the validation protocol.

| Check | Result | 95% interval |
|---|---:|---:|
| Historical and label site links share a site, all 2,113 antibiotics that have both (v8) | 99.1% | 98.7 to 99.5% |
| Orange Book group matches the product's own application, all 3,922 (v8) | 100% | 99.9 to 100% |
| Maker named in label text, one person's reading, after one fix (v6) | 98.8% | 93.3 to 99.8% |
| Maker named in label text, AI reading of 95 other labels, before the 8.0.1 fixes (v8.0.0) | 97.5% precision, 95.1% recall | 91.2 to 99.3%, 88.0 to 98.1% |

The two site sources are not independent. The AI reviewer approved 188 of the 194 label-text matches in version 8.0.0, and the other 6 are gone. No person has checked them against a second source. The audit also logs what versions 3 to 8 got wrong.

## Quick start

Needs Python 3.9 or later and Node 22.12 or later.

```bash
# Run the web app
cd web && npm install && npm run dev

# Rebuild the data (standard library only). Add --refresh for new downloads.
python3 pipeline/build_data.py

# Rebuild the Canadian files
python3 -m pipeline.canada

# Run every check
./scripts/verify_all.sh
```

Set `NEXT_PUBLIC_SITE_URL` when you build for a public address. Canonical links, the sitemap and structured data use it. On Vercel you can leave it out, and the production domain is used. Without either, they point to `localhost`.

### What `verify_all.sh` checks

| Step | What it does |
|---|---|
| Unit tests | 167 Python tests and 655 web tests (Vitest) |
| Property fuzzers | `tests/fuzz_rxfootprint.py` and `web/tests/fuzz_web.mjs`, each with seeds 42, 1337 and 99999: 28,638 trials, 0 failures |
| Type check and production build | Next.js |
| Browser journey | `npm run test:journey` checks the prerendered HTML and headers, then drives headless Chrome through the production build: 39 steps, one for the HTML and 19 each at 1280×900 and 390×844 |

- The journey **skips** if Chrome is not installed. Run `npm run test:journey -- --require-browser` to make that a failure.
- Two of the 39 steps test the expiry warning. They run only while a certificate is near or past its end date.
- Lint is skipped if Ruff is not installed.
- GitHub CI runs the Python tests on 3.9 and 3.12, the web tests, both fuzzers, lint, type check and build. It does not run the browser journey.

What the fuzzers first broke, and what changed, is in the [break report](docs/break-report.md).

### Build without the noncommercial sources

```bash
python3 pipeline/build_data.py --fda-only --out <DIR>
```

This writes a separate dataset from FDA, DailyMed, EPA and CMS Medicaid inputs, with no ProPublica rows, no WHO, AMRIA or BSI data and no Indian orders. A version 8.0.2 run on 26 December 2026, with 3,039 of the 3,040 label sets it asks for already in the cache, gave 3,707 searchable antibiotics. Of those, 2,989 link to a site, 133 of them only by unconfirmed label text, through 4,421 links to 268 sites. It is meant for commercial reuse but is not legal clearance.

The web app recognizes this build. A banner on every page says which sources are missing, and the lookup, audit, brief, CSV and supplier letters say "not checked" where a full build would report a search result. The letters ask the supplier for its certificates and discharge targets directly. See the [methodology](docs/methodology-and-citations.md#licensing).

## Limits

- **No external practitioner has tested this yet.** The [test protocol](docs/practitioner-validation-protocol.md) is written, and no one has completed it.
- **Missing evidence is not evidence of pollution.** "Undisclosed" means we found no public disclosure or certificate. A "more-documented" option has more public paperwork, not proven lower emissions.
- **A label is not a batch record.** It lists the sites declared for a product, not the one that made your bottle. Listing is not FDA approval (21 CFR 207.77).
- **Reading a label is not the same as finding a maker.** We have read labels for 4,456 of 4,471 antibiotics. For 1,132, the label declares no operation. Another 528 declare only repacking or relabeling, and we found no manufacturer on a source product's label. Some labels name a maker in their text. We show that as an unverified statement, and as an unconfirmed link only where the name and place match exactly one FDA registration.
- **The EPA permits we reviewed monitor no antibiotic.** Zero exceedances is not a clean result. Where no reports were returned, the result is unknown. Read the note beside the counts: Cerovene's 3 formal actions, for example, are one case recorded twice.
- **The EU register is old and general.** The E-PRTR archive stops in 2019, covers only pollutants above a reporting threshold, and has no antibiotic on its list. The EEA's live services still returned HTTP 503 when rechecked on 26 December 2026 at 18:12 UTC, so newer years are not included.
- **A company report is not a site result.** A zero liquid discharge claim is the company's own statement. The coverage note says which linked sites it leaves out.
- **Certification is not WHO compliance.** BSI certifies the AMRIA standard. WHO's Good and Stringent levels go further (WHO 2024, Box 5). "Not in our reviewed BSI set" means we matched no certificate to that site and product. It does not mean that none exists.
- **An address match is not proof.** Where only an address ties a product to a site, the link is marked unconfirmed. It never sets an EPA or regional flag and never supports an option. It keeps a company or certificate tier only where the label names the same firm as the maker.
- **Regional flags differ by view.** The data flags products whose wastewater goes to a shared plant in a studied region. The audit's "Hotspot-linked" count uses the factory's registered address only, and shows the routing separately.
- **An Indian order is about permits.** The five Polepally orders record partial breaches of consent conditions. The inspectors saw no effluent leaving the units, and nobody measured an antibiotic.
- **The register does not verify documents.** It checks that a reference looks like a file name, number or link. A person must open it. Anyone who uses the same browser profile can read it, so clear it on a shared computer.
- **Never stop, skip or change a prescribed medicine without a clinician or pharmacist.** Finding no option does not prove a drug is sole source.

## Licensing

**The code is under the MIT License. The data is not.** [`LICENSE`](LICENSE) covers `pipeline/`, `web/src/`, `scripts/` and `tests/`, and carries a notice for the third-party data. [`datapackage.json`](web/public/data/datapackage.json) lists the terms that apply to each published file.

| Source | Terms |
|---|---|
| FDA, DailyMed, EPA and CMS | Generally US public domain. Label text may carry separate rights |
| ProPublica [`rx-inspector-data`](https://github.com/propublica/rx-inspector-data) | [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) |
| WHO 2024 guidance, Annex 1 | [CC BY-NC-SA 3.0 IGO](https://creativecommons.org/licenses/by-nc-sa/3.0/igo/). WHO has not endorsed this work |
| AMRIA PNEC table | All rights reserved. Redistribution needs AMRIA's permission |
| BSI certificate records | Rights reserved by BSI. Facts on a small reviewed set, each linked. The directory is not copied |
| Access to Medicine Foundation AMR Benchmark | The Foundation's terms. Short summaries with links |
| EEA Industrial Reporting (E-PRTR) v4 archive | [CC BY 4.0](https://www.eea.europa.eu/en/legal-notice). Attribute the EEA. Extract for 14 sites |
| Kneis et al. (2025), *The ISME Journal* | [CC BY 4.0](https://pmc.ncbi.nlm.nih.gov/articles/PMC12395333/). Four ingredients, Canada only |
| Company sustainability reports | Rights reserved by each company. Short summaries and quotations, linked |
| Health Canada Drug Product Database | [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada) |
| Health Canada Critical and Vulnerable Drug List | [Canada.ca terms](https://www.canada.ca/en/transparency/terms.html): noncommercial, with attribution. Not under the Open Government Licence |

**The combined datasets are not cleared for commercial use.** Ask each rights holder first. This is not legal advice.

## Project structure

- [pipeline/](pipeline/): Python data build, with [build and join rules](pipeline/README.md)
- [tests/](tests/): Python tests, offline fixtures and the pipeline fuzzer
- [web/](web/): Next.js app, with unit tests in `src/lib/__tests__/` and the fuzzer and browser journey in `tests/`
- `web/public/data/`: the prebuilt dataset
- [docs/](docs/): [methodology and sources](docs/methodology-and-citations.md), [practitioner test protocol](docs/practitioner-validation-protocol.md), [outreach playbook](docs/outreach-playbook.md), [accuracy audit](docs/accuracy-audit.md) and [break report](docs/break-report.md)
- [SPEC.md](SPEC.md): version 8.0.2 design and data contracts
- [LICENSE](LICENSE): MIT for the code, and the third-party data notice
- [CITATION.cff](CITATION.cff) and [`datapackage.json`](web/public/data/datapackage.json): how to cite the data, and each file's fields, sources and licenses
- [.github/workflows/](.github/workflows/): CI, and a quarterly data refresh that opens a pull request
