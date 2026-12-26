# RxFootprint

**Hospital pharmacists and buyers can enter a US drug code and see which factories are linked to it, what is public about their antibiotic wastewater, and what to ask the supplier next.** For [Canadian products](#canada-canada), where no factory is public, it shows the gap and writes the request.

Manufacturers are held accountable for drug quality, not the pollution generated from it. RxFootprint shows where the public record on that pollution stops. It holds no antibiotic discharge measurements for any factory and gives no pollution score.

![RxFootprint v6 home screen showing headline API transparency findings (96.5% of US-linked antibiotics have no named API maker), drug/brand/dose search, and the worked ceftriaxone 67184-1007 evidence chain.](docs/images/drug-lookup.png)

*Live screenshot from version 6.0.0.*

Every record follows one chain: **product label → declared operation → establishment → certificate or regulatory record → what is still left to ask.**

## What you can do

1. **Look up a drug (`/`).** Search by name, brand, NDC, labeler or factory.
   - Browser Back closes a product and returns to your results.
   - Operations declared on DailyMed labels, historical ProPublica links and FDA site registrations stay separate.
   - WHO 2024 and AMR Industry Alliance (AMRIA) discharge targets appear side by side.
   - EPA records are split into numeric exceedances, overdue reports and action levels.
   - Five Indian factories show a pollution board order. It records a permit or consent breach, not an antibiotic effluent measurement.
2. **Audit a formulary (`/audit`).** Paste or upload a list, or load the 25-line sample. Column headings are detected, and you can correct them. Your list stays in the browser. You get:
   - a CSV report and a one-page brief for a P&T committee
   - a letter for each supplier with an evidence gap, addressed to a contract supplier, a repackager or an unconfirmed recipient, with a technical annex and a product schedule (CSV)
   - a follow-up register that records what each supplier sent, saved as CSV or a local JSON file
3. **Compare companies (`/leaderboard`).** Shows each company's US-linked sites in our reviewed BSI set beside the certificates it holds worldwide, and the 2026 AMR Benchmark's 17 companies in context: 10 report on their own sites, 8 on suppliers, and none reports meeting WHO's Stringent level before release.
4. **Read the studies and methods (`/hotspots`).** Covers published water studies around Patancheru–Bollaram and Baddi, India, and the Pearl River Delta, China. No finding is attributed to a particular factory. The page also has a diagram of how factory wastewater reaches people, WHO's Good and Stringent rules side by side, a policy timeline, a glossary that other pages link to, and a citation box.

**Certificate expiry warnings.** A certificate with 30 days or fewer left is marked `expiring_soon`, and one past its date `expired`. The browser rechecks the date on the day you look. The warning also appears in the audit, the brief and the letter, which asks about renewal. Two certificates at Mylan's Waluj site, KM 788566 and KM 814095, expire on 9 January 2027. Neither credits a product in the index.

## Canada (`/canada`)

**Canada publishes no link from a DIN to a factory.** The Drug Product Database (DPD) and product monographs name only the DIN owner, which is often not the manufacturer. So this page shows no factory, certificate or company ranking, and no "better documented" product. It offers three things:

1. **DIN lookup.** Search by DIN, brand, ingredient, strength or owner. Each result shows the Health Canada record, WHO and AMRIA discharge targets, and whether the drug is on the Critical and Vulnerable Drug List. Zeros that Excel stripped are restored: `2292270` finds `02292270`.
2. **Formulary audit.** Measures the transparency gap in a hospital list, in the browser. It writes a CSV report, a P&T brief and a disclosure request to each DIN owner in English or French.
3. **GPO RFP insert.** Four scored tender questions, in English or French, with rules that protect supply. It is a draft that no purchasing group has endorsed.

| Measure | Count |
|---|---:|
| Marketed antibiotic DINs | 567, from 69 DIN owners |
| Systemic antibiotics (ATC J01) | 455, of which 445 (97.8%) match a PNEC |
| On the Critical and Vulnerable Drug List, by ingredient and route | 224 |
| DINs with a public factory | 0 |
| Index size | 26.5 KB gzipped, loaded only on `/canada` |

Why there is nothing more to show:

- Health Canada holds the factory names, in each product's Certified Product Information Document and in the annexes of importers' licences. It does not publish them by DIN.
- Its Drug and Health Product Inspections Database was temporarily offline as of 18 December 2026. It covers inspections and licensed establishments, not the factory for a DIN.
- Ontario's interchangeability law excludes public hospitals ([Drug Interchangeability and Dispensing Fee Act, s. 2](https://www.ontario.ca/laws/statute/90p23)). Ontario Drug Benefit (ODB) groups therefore cannot tell a hospital which products are interchangeable, and this page does not either.

Rebuild with `python3 -m pipeline.canada`. Add `--refresh` to download the sources again. It also updates `datapackage.json`. The quarterly refresh workflow does not cover Canada. Sources are in the [methodology](docs/methodology-and-citations.md#13-canada-methodology-and-sources).

## What the US data covers

Version 6.1.0 adds Canada. The US data is unchanged from 6.0.0, built 26 December 2026 (UTC). Counts come from [`meta.json`](web/public/data/meta.json) and the files beside it.

**No public record names the maker of the active ingredient for 96.5% of US-linked antibiotics** (3,187 of 3,303).

| Measure | Count |
|---|---:|
| Searchable products | 5,235 (4,471 antibiotics) |
| Antibiotics with a DailyMed label read | 4,437 of 4,471 (99.2%) |
| Antibiotics linked to a site | 3,303. The other 1,168 are FDA-listed, but no source ties them to a site |
| US product codes (NDCs) with a site link | 39,291 |
| Product–factory links | 48,101 (47,703 from ProPublica and 398 added from labels) |
| Factories | 990 (944 with a current FDA registration) |
| BSI certificates in our reviewed set | 56, at 15 US-linked sites, out of 157 in BSI's directory |
| Products that earn certificate credit | 80 (34 at Qilu Antibiotics, 24 at Sandoz, 14 at ACS Dobfar, 8 at Pfizer Ireland) |
| Products with a more-documented AB-rated option | 1,307 (929 antibiotics) |
| Factories with a matched Indian pollution board order | 5 |
| US factories matched to EPA records | 78, of which 25 are flagged |
| EPA discharge report rows reviewed | 8,497, from 6 of the 25 flagged sites |
| Discharge targets (PNECs) | 134 (125 WHO, 126 AMRIA) |
| Factories in a published study region | 26, in 3 regions |

### Medicaid volume, 2025

CMS data covers 1,531 of the indexed antibiotic NDCs: **57.3 million prescriptions and $1.705 billion**, before rebates.

- **66.7% of those prescriptions, and $1.383 billion**, were for products with no certified site and no publicly reporting company behind a linked site. Products with no linked site are included.
- **2.1%** were for products with a documented API site.

This is US Medicaid *outpatient* use. **It is not hospital spending**, and injectables look smaller here than they are.

### How accurate it is

**[Read the accuracy audit](docs/accuracy-audit.md).** It checks 100 antibiotics, drawn by group, against raw FDA inputs, with 95% Wilson intervals. It also logs what versions 3 to 6 got wrong.

| Check | Result | 95% interval |
|---|---:|---:|
| Historical and label site links share a site, all 2,085 antibiotics that have both | 99.1% | 98.6 to 99.5% |
| Orange Book group matches the product's own application, all 3,570 | 100% | 99.9 to 100% |
| Maker named in label text, sample, after one fix | 98.8% | 93.3 to 99.8% |

The two site sources are not independent, and one person read the 100 labels. Version 6 corrected two serious errors:

- **False "Only product" claims.** Version 5 made 74. The Orange Book contradicted all 74, and for 69 our own index already held another labeler. Version 6 groups products by Orange Book entry and makes none.
- **Options at sites with a pollution board order.** Version 5 offered such options for 445 products, 144 of them antibiotics. Version 6 offers none.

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
| Unit tests | 123 Python and 488 web tests |
| Property fuzzers | `tests/fuzz_rxfootprint.py` and `web/tests/fuzz_web.mjs`, each with seeds 42, 1337 and 99999: 27,438 trials, 0 failures |
| Type check and production build | Next.js |
| Browser journey | `npm run test:journey` checks the prerendered HTML and headers, then drives headless Chrome through the production build: 28 steps, 14 each at 1280×900 and 390×844 |

- The journey **skips** if Chrome is not installed. Run `npm run test:journey -- --require-browser` to make that a failure.
- Two of the 28 steps test the expiry warning. They run only while a certificate is near or past its end date.
- Lint is skipped if Ruff is not installed.
- GitHub CI runs the unit tests, both fuzzers, lint, type check and build. It does not run the browser journey.

What the fuzzers first broke, and what changed, is in the [break report](docs/break-report.md).

### Build without the noncommercial sources

```bash
python3 pipeline/build_data.py --fda-only --out <DIR>
```

This writes a separate dataset from FDA, DailyMed, EPA and CMS Medicaid inputs, with no ProPublica rows, no WHO, AMRIA or BSI data and no Indian orders. A version 6 run on 25 December 2026, with 3,019 of the 3,020 label sets it asks for already in the cache, gave 3,707 searchable antibiotics. Of those, 2,634 link to a site, through 3,967 links to 253 sites. It is meant for commercial reuse but is not legal clearance.

The web app recognizes this build. A banner on every page says which sources are missing, and the lookup, audit, brief, CSV and supplier letters say "not checked" where a full build would report a search result. The letters ask the supplier for its certificates and discharge targets directly. See the [methodology](docs/methodology-and-citations.md#licensing).

## Limits

- **No external practitioner has tested this yet.** The [test protocol](docs/practitioner-validation-protocol.md) is written, and no one has completed it.
- **Missing evidence is not evidence of pollution.** "Undisclosed" means we found no public disclosure or certificate. A "more-documented" option has more public paperwork, not proven lower emissions.
- **A label is not a batch record.** It lists the sites declared for a product, not the one that made your bottle. Listing is not FDA approval (21 CFR 207.77).
- **Reading a label is not the same as finding a maker.** We have read labels for 4,437 of 4,471 antibiotics. For 1,222, the label declares no operation. Another 1,737 declare only repacking or relabeling, and for 570 of those we found no manufacturer on a source product's label. Some labels name a maker in their text. We show that as an unverified statement and never as a site link.
- **The EPA permits we reviewed monitor no antibiotic.** Zero exceedances is not a clean result. Where no reports were returned, the result is unknown.
- **Certification is not WHO compliance.** BSI certifies the AMRIA standard. WHO's Good and Stringent levels go further (WHO 2024, Box 5). "Not in our reviewed BSI set" means we matched no certificate to that site and product. It does not mean that none exists.
- **An Indian order is about permits.** The five Polepally orders record partial breaches of consent conditions. The inspectors saw no effluent leaving the units, and nobody measured an antibiotic.
- **The register does not verify documents.** It checks that a reference looks like a file name, number or link. A person must open it.
- **Never stop, skip or change a prescribed medicine without a clinician or pharmacist.** Finding no option does not prove a drug is sole source.

## Licensing

The main dataset is for **noncommercial use**. ProPublica's [`rx-inspector-data`](https://github.com/propublica/rx-inspector-data) is CC BY-NC 4.0, and WHO's 2024 guidance, including its PNEC table, is CC BY-NC-SA 3.0 IGO. FDA, EPA and CMS data are generally public domain, though label text may carry separate rights. Health Canada's Drug Product Database extract is under the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada). BSI, AMRIA and Access to Medicine Foundation material is under their own terms.

## Project structure

- [pipeline/](pipeline/): Python data build, with [build and join rules](pipeline/README.md)
- [tests/](tests/): Python tests, offline fixtures and the pipeline fuzzer
- [web/](web/): Next.js app, with unit tests in `src/lib/__tests__/` and the fuzzer and browser journey in `tests/`
- `web/public/data/`: the prebuilt dataset
- [docs/](docs/): [methodology and sources](docs/methodology-and-citations.md), [practitioner test protocol](docs/practitioner-validation-protocol.md), [outreach playbook](docs/outreach-playbook.md), [accuracy audit](docs/accuracy-audit.md) and [break report](docs/break-report.md)
- [SPEC.md](SPEC.md): version 6.1 design and data contracts
- [CITATION.cff](CITATION.cff) and [`datapackage.json`](web/public/data/datapackage.json): how to cite the data, and each file's fields, sources and licenses
- [.github/workflows/](.github/workflows/): CI, and a quarterly data refresh that opens a pull request
