# RxFootprint

**Manufacturers are held accountable for drug quality, not the pollution generated from it.**

RxFootprint is an open, evidence-chain pharmaceutical wastewater auditor and hospital formulary toolkit. It tracks one explicit, inspectable chain—**product label → declared operation → establishment → applicable certificate or regulatory event → remaining supplier evidence request**—without fabricating pollution scores, guessing lot genealogy, or hiding unresolved supply-chain gaps.

## What You Can Do

1. **Drug & Bottle NDC Lookup (`/`)** — Search by generic name, 2- or 3-segment NDC, labeler, or factory. Separates **DailyMed SPL label declarations** (versioned by `SETID` with exact FDA operation codes and guarded 1-hop repackager source-NDC traversal), **historical ProPublica links**, and **FDA DECRS registered site capabilities**. Displays **dual-framework PNEC targets** (WHO Sept 2024 Annex 1 `PNEC_res`/`PNEC_eco` alongside AMRIA 2026 `PNEC-MIC`/`PNEC-ENV`), an **adapted WHO Annex 6 Evidence Audit Matrix**, **EPA NPDES DMR breakdowns** (numeric `E90` exceedances vs. overdue reports vs. non-enforcement `ALR` action levels, always noting antibiotic concentrations are not monitored), and **more-documented AB-rated options** (route-safe, preserving salts/esters) with descriptive ANDA/establishment overlap warnings and a WHO §6 continuity-of-supply safeguard.
2. **Hospital Formulary & Tender CSV Auditor (`/audit`)** — Runs **100% locally in your browser** (`connect-src 'self'` CSP; no uploaded formulary leaves your device). Upload or paste NDCs/drug names—or load the 25-row sample hospital formulary—to audit disclosure coverage, export an injection-hardened CSV report, copy/download a 1-page **P&T / GPO Executive Brief (Markdown)**, generate **contract-aware supplier letters** for every supplier with open evidence questions (4 true openings × 3 recipient modes including repackager source-confirmation/forwarding, ending in a 5-item structured reply table), and track replies in a **portable Supplier Follow-Up Register** (CSV export + local JSON save/re-import + automatic follow-up draft for unresolved items).
3. **Disclosure Gap Leaderboard (`/leaderboard`)** — Displays the exact **2026 Access to Medicine AMR Benchmark** 17-company population context (`17` assessed / `10` report in-house / `7` report 100% in-house / `8` report supplier / `3` report 100% own+supplier / `0` report WHO Stringent pre-release compliance), separates public reporting from confidential Benchmark reporting, and tracks verified BSI antibiotic certification coverage (`N/A` where a company has zero US antibiotic NDCs).
4. **Hotspots & Methodology (`/hotspots`)** — Maps peer-reviewed pharmaceutical-pollution watershed studies (Patancheru–Bollaram in Telangana and Baddi–Barotiwala–Nalagarh in Himachal Pradesh) with explicit sampling year, matrix, location, and both WHO 2024 & AMRIA 2026 reference thresholds—never attributing regional water measurements to individual factories.

## Measured Dataset Coverage (v3, Built Dec 25, 2026)

| Metric | Verified Count |
|---|---:|
| US generic NDCs traced (ProPublica `ndc_fei.csv`) | 39,008 (47,705 source links) |
| Explicit product-specific API declarations (`api_mfr=TRUE`) | 1,065 links / 891 NDCs / 33 indexed antibiotic NDCs |
| Distinct manufacturing factories (FDA FEIs) | 962 (912 with DECRS addresses & operations) |
| Searchable NDCs (`search_index.json`, normalized to `5.12 MB`) | 3,782 (3,018 antibiotics; 25/25 sample formulary) |
| Versioned DailyMed SPL XML labels (`spl_evidence.json`) | 160 SETIDs / 245 product records |
| Dual-framework PNEC targets (WHO 2024 + AMRIA 2026) | 134 merged (125 WHO + 126 AMRIA) |
| Re-audited product-scoped BSI links (excluding API-only unresolved rows) | 24 verified links across 3 matched sites |
| US EPA ECHO matched / compliance-flagged factories (NAICS 325411 & 325412) | 78 matched / 25 flagged (`8,497` NPDES DMR rows reviewed) |
| Products with route-safe, more-documented AB-rated options | 1,099 |
| Factories in documented peer-reviewed hotspot regions | 18 |

## Quick Start

```bash
# Run the web app
cd web && npm install && npm run dev

# Rebuild datasets from live public sources (Python 3 stdlib only)
python3 pipeline/build_data.py
# Or force fresh upstream downloads:
python3 pipeline/build_data.py --refresh

# Run all verification suites in one command (53 Python + 228 Web tests + typecheck + next build)
./scripts/verify_all.sh
```

## Limits & Attribution Rules

- **Absence of evidence is not proof of pollution:** `"Undisclosed"` means no public wastewater disclosure or verified certificate was found, not that a facility is polluting. More-documented AB-rated options reflect stronger public documentation—not proof of lower emissions and not a clinical switching recommendation.
- **Label declarations ≠ lot genealogy:** DailyMed SPL XML lists establishments declared for a product; it does not prove which site produced a specific bottle or lot, and under `21 CFR 207.77` registration/listing is not FDA approval.
- **EPA NPDES permits rarely monitor antibiotics:** Even when a facility shows zero numeric exceedances on conventional parameters (e.g., TSS/BOD), antibiotic effluent compliance remains unknown unless API-specific monitoring is provided. Permits with zero retrieved DMR rows display as unknown, not zero.
- **BSI/AMRIA certification ≠ WHO Good or Stringent:** Per WHO 2024 Box 5, AMRIA Standard certification uses dilution, treatment, and analytical rules that differ from WHO's Good and Stringent tiers. API-stage certificates (`KM 787696`) with unresolved `api_identity` are shown as partial context rather than top-tier certification.
- **Data licensing:** FDA, EPA ECHO, and DailyMed sources are US government public data. Upstream NDC-to-FEI links from ProPublica (`propublica/rx-inspector-data`) are **CC BY-NC 4.0 (noncommercial)**, and WHO's Sept 2024 guidance / Annex 1 PNEC table is **CC BY-NC-SA 3.0 IGO**. Verify licensing before commercial redistribution.
- **Continuity of supply & clinical safety:** Never stop, skip, or change a prescribed medication without consulting a clinician or pharmacist. For sole-source or shortage antibiotics, escalate evidence requests at contract renewal without disrupting supply.

## Project Structure

- [SPEC.md](SPEC.md) — v3 evidence-chain architecture and JSON contracts
- [pipeline/](pipeline/) — Python stdlib ETL (`build_data.py`, `sources.py`, `spl.py`, `reference_data.py`, `who_rules.py`)
- [tests/](tests/) — `test_pipeline.py`, `test_spl.py`, `test_who_rules.py`, and frozen offline fixtures (`tests/fixtures/`, 53 tests)
- [web/](web/) — Next.js App Router TypeScript/Tailwind web app (228 Vitest tests)
- `web/public/data/` — Prebuilt normalized static JSON bundles (`search_index.json`, `spl_evidence.json`, `factories.json`, `companies.json`, `hotspots.json`, `pnec_table.json`, `meta.json`, `sample_formulary.csv`)
- [docs/](docs/) — [Practitioner Validation Protocol](docs/practitioner-validation-protocol.md), [Outreach Playbook](docs/outreach-playbook.md), and [Methodology & Citations](docs/methodology-and-citations.md)
- [.github/workflows/](.github/workflows/) — CI (`ci.yml`) and quarterly auto-PR data refresh (`refresh-data.yml`)
- [vercel.json](vercel.json) & [scripts/verify_all.sh](scripts/verify_all.sh) — Deployment config and one-command full verification
