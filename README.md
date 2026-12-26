# RxFootprint

**Hospital pharmacists and buyers can enter a US drug code and see which factories are linked to it, what is public about their antibiotic wastewater, and what to ask the supplier next.**

Manufacturers are held accountable for drug quality, not the pollution generated from it. RxFootprint shows where the public record on that pollution stops. It holds no antibiotic discharge measurements for any factory and gives no pollution score.

![Drug lookup for a repackaged ciprofloxacin tablet. The label names a repackager, the source label names the maker, and four of five evidence checks are unresolved.](docs/images/drug-lookup.png)

Every record follows one chain: **product label → declared operation → establishment → certificate or regulatory record → what is still left to ask.**

## What you can do

1. **Look up a drug (`/`).** Search by name, NDC, labeler or factory.
   - Browser Back closes a product and returns to your results.
   - Operations declared on DailyMed labels, historical ProPublica links and FDA site registrations stay separate.
   - WHO 2024 and AMR Industry Alliance (AMRIA) discharge targets appear side by side.
   - EPA records are split into numeric exceedances, overdue reports and action levels.
2. **Audit a formulary (`/audit`).** Paste or upload a list, or load the 25-line sample. Your list stays in the browser. You get:
   - a CSV report and a one-page brief for a P&T committee
   - a letter for each supplier with an evidence gap, addressed to a contract supplier, a repackager or an unconfirmed recipient
   - a follow-up register that records what each supplier sent, saved as CSV or a local JSON file
3. **Compare companies (`/leaderboard`).** Shows each company's US-linked sites in our reviewed BSI set beside the certificates it holds worldwide, and the 2026 AMR Benchmark's 17 companies in context: 10 report on their own sites, 8 on suppliers, and none reports meeting WHO's Stringent level before release.
4. **Read the studies and methods (`/hotspots`).** Covers published water studies around Patancheru–Bollaram and Baddi, India, and the Pearl River Delta, China. No finding is attributed to a particular factory. The page also has a diagram of how factory wastewater reaches people, WHO's Good and Stringent rules side by side, a policy timeline, a glossary that other pages link to, and a citation box.

**Certificate expiry warnings.** A certificate with 30 days or fewer left is marked `expiring_soon`, and one past its date `expired`. The browser rechecks the date on the day you look. The warning also appears in the audit, the brief and the letter, which asks about renewal. Two certificates at Mylan's Waluj site, KM 788566 and KM 814095, expire on 9 January 2027. Neither credits a product in the index.

## What the data covers

Version 5, built 26 December 2026 (UTC). Counts come from [`meta.json`](web/public/data/meta.json) and the files beside it.

| Measure | Count |
|---|---:|
| US product codes (NDCs) traced | 39,008 |
| Product–factory links | 47,751 (47,705 ProPublica rows and 46 added from labels) |
| Factories | 967 (917 with a current FDA registration) |
| Searchable products | 3,782 (3,018 antibiotics) |
| DailyMed label sets read | 2,420, covering 3,040 NDCs |
| Antibiotics with a label read | 3,002 of 3,018 (99.5%) |
| Ingredient-only sites named (`api_mfr`) | 1,075 links, 896 NDCs, 38 indexed antibiotics |
| BSI certificates in our reviewed set | 56, at 15 US-linked sites, out of 157 in BSI's directory |
| Product links that earn certificate credit | 70 (34 at Qilu Antibiotics, 24 at Sandoz, 12 at ACS Dobfar) |
| US factories matched to EPA records | 78, of which 25 are flagged |
| EPA discharge report rows reviewed | 8,497, from 6 of the 25 flagged sites |
| Discharge targets (PNECs) | 134 (125 WHO, 126 AMRIA) |
| Products with a more-documented AB-rated option | 1,089 |
| Factories in a published study region | 25, in 3 regions |

## Quick start

Needs Python 3.9 or later and Node 22.12 or later.

```bash
# Run the web app
cd web && npm install && npm run dev

# Rebuild the data (standard library only). Add --refresh for new downloads.
python3 pipeline/build_data.py

# Run every check
./scripts/verify_all.sh
```

Set `NEXT_PUBLIC_SITE_URL` when you build for a public address. Canonical links, the sitemap and structured data use it. On Vercel you can leave it out, and the production domain is used. Without either, they point to `localhost`.

### What `verify_all.sh` checks

| Step | What it does |
|---|---|
| Unit tests | 78 Python and 326 web tests on 25 December 2026 |
| Property fuzzers | `tests/fuzz_rxfootprint.py` and `web/tests/fuzz_web.mjs`, each with seeds 42, 1337 and 99999 |
| Type check and production build | Next.js |
| Browser journey | `npm run test:journey` checks the prerendered HTML and headers, then drives headless Chrome through the production build: 18 steps, 9 each at 1280×900 and 390×844 |

- The journey **skips** if Chrome is not installed. Run `npm run test:journey -- --require-browser` to make that a failure.
- Two of the 18 steps test the expiry warning. They run only while a certificate is near or past its end date.
- Lint is skipped if Ruff is not installed.
- GitHub CI runs the unit tests, both fuzzers, lint, type check and build. It does not run the browser journey.

What the fuzzers first broke, and what changed, is in the [break report](docs/break-report.md).

### Build without the noncommercial sources

```bash
python3 pipeline/build_data.py --fda-only --out <DIR>
```

This writes a separate dataset from FDA, DailyMed and EPA inputs, with no ProPublica rows and no WHO, AMRIA or BSI data. The count depends on which labels are in your cache. A run on 25 December 2026 from the version 5 cache, which holds 2,031 of the 2,910 label sets this mode asks for, gave 2,004 searchable antibiotics, 3,023 links and 183 sites. It is meant for commercial reuse but is not legal clearance.

The web app recognizes this build. A banner on every page says which sources are missing, and the lookup, audit, brief, CSV and supplier letters say "not checked" where a full build would report a search result. The letters ask the supplier for its certificates and discharge targets directly. See the [methodology](docs/methodology-and-citations.md#licensing).

## Limits

- **No external practitioner has tested this yet.** The [test protocol](docs/practitioner-validation-protocol.md) is written, and no one has completed it.
- **Missing evidence is not evidence of pollution.** "Undisclosed" means we found no public disclosure or certificate. A "more-documented" option has more public paperwork, not proven lower emissions.
- **A label is not a batch record.** It lists the sites declared for a product, not the one that made your bottle. Listing is not FDA approval (21 CFR 207.77).
- **Reading a label is not the same as finding a maker.** We have read 3,002 of 3,018 antibiotic labels. 513 of them declare no operation. Another 1,312 declare only repacking or relabeling, and for 387 of those we found no manufacturer on a source product's label.
- **The EPA permits we reviewed monitor no antibiotic.** Zero exceedances is not a clean result. Where no reports were returned, the result is unknown.
- **Certification is not WHO compliance.** BSI certifies the AMRIA standard. WHO's Good and Stringent levels go further (WHO 2024, Box 5). "Not in our reviewed BSI set" means we matched no certificate to that site and product. It does not mean that none exists.
- **The register does not verify documents.** It checks that a reference looks like a file name, number or link. A person must open it.
- **Never stop, skip or change a prescribed medicine without a clinician or pharmacist.** Finding no option does not prove a drug is sole source.

## Licensing

The main dataset is for **noncommercial use**. ProPublica's [`rx-inspector-data`](https://github.com/propublica/rx-inspector-data) is CC BY-NC 4.0, and WHO's 2024 guidance, including its PNEC table, is CC BY-NC-SA 3.0 IGO. FDA and EPA data are generally public domain, though label text may carry separate rights. BSI, AMRIA and Access to Medicine Foundation material is under their own terms.

## Project structure

- [pipeline/](pipeline/): Python data build, with [build and join rules](pipeline/README.md)
- [tests/](tests/): Python tests, offline fixtures and the pipeline fuzzer
- [web/](web/): Next.js app, with unit tests in `src/lib/__tests__/` and the fuzzer and browser journey in `tests/`
- `web/public/data/`: the prebuilt dataset
- [docs/](docs/): [methodology and sources](docs/methodology-and-citations.md), [practitioner test protocol](docs/practitioner-validation-protocol.md), [outreach playbook](docs/outreach-playbook.md) and [break report](docs/break-report.md)
- [SPEC.md](SPEC.md): version 5 design and data contracts
- [CITATION.cff](CITATION.cff) and [`datapackage.json`](web/public/data/datapackage.json): how to cite the data, and each file's fields, sources and licenses
- [.github/workflows/](.github/workflows/): CI, and a quarterly data refresh that opens a pull request
