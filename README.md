# RxFootprint

**Manufacturers are held accountable for drug quality, not the pollution generated from it.**

RxFootprint is an open, product-specific pharmaceutical wastewater evidence auditor and hospital formulary toolkit. Rather than inventing pollution scores or over-claiming from incomplete supply-chain records, it separates **what public evidence establishes** from **what remains unresolved** across manufacturing stages, certification standards, regulatory compliance records, and regional watershed studies.

## What You Can Do

1. **Drug & Bottle NDC Lookup (`/`)** — Search by generic name, 2- or 3-segment NDC, labeler, or factory. Shows linked establishments behind distributor labels, strictly separates **product-specific API declarations** (`api_mfr`) from **FDA DECRS establishment capabilities**, displays **dual-framework PNEC targets** (WHO Sept 2024 Annex 1 `PNEC_res`/`PNEC_eco` side-by-side with AMRIA Feb 2026 `PNEC-MIC`/`PNEC-ENV`), renders a **5-row Evidence Audit Matrix** adapted from WHO 2024 Annex 6 Table A6.1, preserves conflicting multi-site evidence simultaneously, and surfaces **more-documented AB-rated options** with an explicit continuity-of-supply safeguard.
2. **Hospital Formulary & Tender CSV Auditor (`/audit`)** — Runs **100% locally in your browser** (`connect-src 'self'` CSP; no uploaded formulary leaves your device). Upload or paste NDCs/drug names—or load the 25-row sample hospital formulary—to audit disclosure coverage, distinguish certified rows (`Certified site linked`) from sole-source continuity-of-supply items (`Preserve supply — escalate evidence at contract renewal`), export a CSV audit report (hardened against CSV injection), copy or download a 1-page **P&T / GPO Executive Brief (Markdown)**, and generate missing-evidence supplier requests tailored to each manufacturer's unresolved WHO 2024 Annex 6 items and exact dual WHO/AMRIA PNEC thresholds.
3. **Disclosure Gap Leaderboard (`/leaderboard`)** — Displays the exact **2026 Access to Medicine AMR Benchmark** 17-company population context (`17` assessed / `10` report in-house / `7` report 100% in-house / `8` report supplier / `3` report 100% own+supplier / `0` report WHO Stringent pre-release compliance), separates public reporting from confidential Benchmark reporting, and tracks verified BSI antibiotic certification coverage without penalizing companies with zero US antibiotic NDCs (`N/A`).
4. **Hotspots & Methodology (`/hotspots`)** — Maps peer-reviewed pharmaceutical-pollution watershed studies (Patancheru–Bollaram in Telangana and Baddi–Barotiwala–Nalagarh in Himachal Pradesh) with explicit sampling year, matrix, location, and both WHO 2024 & AMRIA 2026 reference thresholds—never attributing regional water measurements to individual factories.

## Measured Dataset Coverage (v2, Built Dec 25, 2026)

| Metric | Verified Count |
|---|---:|
| US generic NDCs traced (ProPublica `ndc_fei.csv`) | 39,008 |
| Source NDC-to-factory links | 47,705 |
| Explicit product-specific API declarations (`api_mfr=TRUE`) | 1,065 links / 891 NDCs / 33 indexed antibiotic NDCs |
| Distinct manufacturing factories (FDA FEIs) | 962 (912 with DECRS addresses & operations) |
| Searchable NDCs (all antibiotics + high-volume comparison groups) | 3,782 (3,018 antibiotics) |
| Dual-framework PNEC targets (WHO 2024 + AMRIA Feb 2026) | 134 merged (125 WHO + 126 AMRIA) |
| Verified BSI-matched factories / product–factory links | 3 factories / 57 links (32 API-stage `partially_documented`, 25 `documented`) |
| Records with conflicting site/company evidence preserved | 225 (47 multi-site, 178 single-site) |
| Products with more-documented AB-rated options (zero flagged/hotspot sites) | 1,198 |
| US EPA ECHO exact-matched / compliance-flagged factories (NAICS 325411 & 325412) | 78 matched / 25 flagged (3,948 unique EPA registry IDs) |
| Factories in documented peer-reviewed hotspot regions | 18 |

## Quick Start

```bash
# Run the web app
cd web && npm install && npm run dev

# Rebuild datasets from live public sources (Python 3 stdlib only)
python3 pipeline/build_data.py

# Run all verification suites in one command
./scripts/verify_all.sh
# Runs 39 Python pipeline + WHO/AMRIA tests, Ruff, 161 web unit + parity tests, TypeScript check, and production next build
```

## Limits & Attribution Rules

- **Absence of evidence is not proof of pollution:** `"Undisclosed"` means no public wastewater disclosure or verified certificate was found, not that a facility is polluting. More-documented AB-rated options reflect stronger public documentation—not proof of lower emissions and not a clinical switching recommendation.
- **DECRS capabilities ≠ product role:** FDA DECRS `OPERATIONS` show what a site is registered to do globally, never what it performed for a specific NDC. Only ProPublica's explicit `api_mfr=TRUE` rows establish an API-only product declaration.
- **BSI/AMRIA certification ≠ WHO Good or Stringent:** Per WHO 2024 Box 5, AMRIA Standard certification uses dilution, treatment, and analytical rules that differ from WHO's Good and Stringent tiers. Each certificate's exact edition, stage, and product scope (including Graz/Werndorf dual-address ambiguity) is preserved.
- **WHO MQAS 2014 vs. WHO 2024 Guidance:** WHO's 2014 MQAS contains no antibiotic wastewater criteria; generated supplier requests note this plainly and ground their technical questions in WHO's Sept 2024 guidance and published Nordic criteria.
- **Data license note:** Upstream NDC-to-FEI linkage data from ProPublica (`propublica/rx-inspector-data`) is licensed under **CC BY-NC 4.0 (noncommercial)**; commercial healthcare buyers or GPOs should verify licensing terms with ProPublica before commercial redistribution.
- **Continuity of supply & clinical safety:** Never stop, skip, or change a prescribed medication without consulting a clinician or pharmacist. For sole-source or shortage antibiotics, escalate evidence requests at contract renewal without disrupting supply.

## Project Structure

- [SPEC.md](SPEC.md) — v2 epistemological rules, architecture, and JSON contracts
- [pipeline/](pipeline/) — Python stdlib ETL (`build_data.py --refresh`, `sources.py`, `reference_data.py`, `who_rules.py`)
- [tests/](tests/) — `test_pipeline.py` and `test_who_rules.py` (39 tests including EPA NAICS 325411+325412, WHO Table 2, and AMRIA Annex C)
- [web/](web/) — Next.js App Router TypeScript/Tailwind web app (161 Vitest tests)
- `web/public/data/` — Prebuilt static JSON bundles and 25-row `sample_formulary.csv`
- [docs/](docs/) — [Practitioner Validation Protocol](docs/practitioner-validation-protocol.md), [Outreach Playbook](docs/outreach-playbook.md), and [Methodology & Citations](docs/methodology-and-citations.md)
- [.github/workflows/](.github/workflows/) — CI (`ci.yml`) and quarterly auto-PR data refresh (`refresh-data.yml`)
- [vercel.json](vercel.json) & [scripts/verify_all.sh](scripts/verify_all.sh) — Deployment config and one-command full verification
