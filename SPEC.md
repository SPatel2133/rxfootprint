# RxFootprint v3 — Evidence-Chain Pharmaceutical Wastewater Auditor

## Mission & Core Epistemological Chain
**Product label → declared operation → establishment → applicable certificate / regulatory event → remaining supplier evidence request.**

Keep the exact same 4 routes (`/`, `/audit`, `/leaderboard`, `/hotspots`), zero backend, zero accounts, and 100% client-side privacy on `/audit`.

## Directory & File Ownership (v3 Execution)
- **`codex`:** `pipeline/**`, `tests/**`, `web/public/data/**`. Do NOT touch `web/src/` or `docs/`.
- **`claudeAgent`:** `web/src/**`, `web/next.config.ts`, `web/package.json`. Do NOT touch `pipeline/`, `tests/`, `web/public/data/`, or `docs/`.
- **`claudeAgent_2`:** `docs/**`. Do NOT touch `pipeline/`, `tests/`, or `web/`.

## v3 Normalized Data Contracts (`web/public/data/`)

### 1. Normalized `search_index.json` (Target <= 5.2 MB uncompressed with full coverage preserved!)
- Remove duplicated `site_registered_operations` from each drug's `factories[]` entries (read it once per FEI from `factories.json`!) to restore >1.5 MB headroom without dropping drugs.
- Add `route: string | null` on every drug entry (from OpenFDA NDC Directory) so BOTH Python and TypeScript equivalence keys include `(generic_name, dosage_form, strength, route, te_code)`.
- Add `spl_status: "direct_declared" | "source_linked" | "repack_only" | "no_operations" | "not_fetched"` on every drug entry (compact lookup indicator; full SPL detail lives in `spl_evidence.json`).
- Add `options_overlap: { option_count: number; distinct_andas: number; distinct_factories: number; single_factory_concentration: boolean } | null` (descriptive only — NEVER a score!).
- **BSI Re-Audit Rule:** Do NOT grant `tier = "bsi_certified"` / `best_tier = "bsi_certified"` when a product ONLY matches an API-stage certificate (`KM 787696`) while `api_identity === "unresolved"`! Those amoxicillin products stay `company_disclosed` (Sandoz) with `certificate_scope: "partially_documented"` and `bsi_certified: false`, keeping the API-stage certificate visible as partial site context.

### 2. NEW Normalized `web/public/data/spl_evidence.json`
Keyed by `ndc` (product NDC) for all fetched DailyMed SPL records (covers 100% of `sample_formulary.csv`, all key frozen regression NDCs, and prioritized antibiotic SETIDs):
```json
{
  "50090-1648": {
    "ndc": "50090-1648",
    "set_ids": ["c12b316f-811c-48b6-a320-d314991aa74f"],
    "spl_version": 8,
    "effective_date": "2025-10-14",
    "retrieved_at": "2026-12-25",
    "source_url": "https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/c12b316f-811c-48b6-a320-d314991aa74f.xml",
    "direct_declarations": [
      {
        "fei": "1450743",
        "duns": "830016429",
        "firm_name": "A-S Medication Solutions",
        "operations": ["REPACK", "RELABEL"],
        "operation_codes": ["C73606", "C73607"],
        "referenced_product_code": "50090-1648"
      }
    ],
    "source_ndc": "16571-412",
    "source_traversal_status": "form_discrepancy",
    "source_discrepancy_note": "Label dosage form TABLET differs from source 16571-412 TABLET, FILM COATED (same ANDA076639, 500 mg).",
    "source_declarations": [
      {
        "fei": "3003053502",
        "duns": "...",
        "firm_name": "Unique Pharmaceutical Laboratories",
        "operations": ["MANUFACTURE", "ANALYSIS"],
        "operation_codes": ["C43360", "C25391"],
        "referenced_product_code": "16571-412"
      }
    ],
    "lot_genealogy_note": "Label declarations list establishments registered for this product; they do not identify which factory made a specific bottle or lot."
  }
}
```

### 3. `factories.json` Additions (EPA DMR Breakdowns + BSI Certificate Lifecycle)
- On `epa_echo` (for all 25 EPA-flagged facilities, fetched from `dfr_rest_services.get_dfr` + `eff_rest_services.get_effluent_chart`):
  ```json
  "dmr_summary": {
    "permits_checked": ["NY0258636"],
    "dmr_rows_reviewed": 3896,
    "numeric_exceedances": 2,
    "overdue_report_violations": 2,
    "action_level_results": 2,
    "antibiotic_parameters_monitored": 0,
    "antibiotic_monitoring_note": "Reviewed EPA NPDES parameters did not include antibiotic concentrations. Antibiotic effluent compliance remains unknown.",
    "top_numeric_exceedances": [
      {
        "permit_id": "NY0258636",
        "outfall": "001",
        "parameter": "Solids, total suspended",
        "monitoring_date": "2024-06-30",
        "measured_value": 32.8,
        "limit_value": 10.0,
        "unit": "mg/L",
        "exceedance_pct": 228.0,
        "npdes_violation_id": "3677031171",
        "violation_code": "E90"
      }
    ],
    "retrieved_at": "2026-12-25"
  }
  ```
- On `bsi_amr`: add `effective_date`, `valid_until`, `dosage_form_scope`, and `certificates[]` array when a site has multiple verified certificates (`KM 787696`, `KM 797867`, `KM 788566`, `KM 828850`, plus any newly verified certificates that pass strict address + stage + salt + dosage-form verification!).

### 4. `meta.json` Additions
- Add `spl_coverage`: `{ "set_ids_fetched": N, "ndcs_covered": N, "direct_manufacture_ndcs": N, "source_linked_ndcs": N, "repack_only_ndcs": N, "source_url": "https://dailymed.nlm.nih.gov/dailymed/app-support-web-services.cfm", "retrieved_at": "2026-12-25" }`
- Add `data_licensing`: explicit separation noting FDA/EPA/WHO public domain sources vs. ProPublica `rx-inspector-data` (`CC BY-NC 4.0`).

### 5. Web App (`web/src/`) v3 Requirements
- **DrugDrawer & Evidence Matrix:** Load `spl_evidence.json` (gracefully optional if missing); render `Declared on FDA label (DailyMed SPL)` strictly separated from historical ProPublica links and DECRS site capabilities, including the mandatory lot-genealogy disclaimer and dosage-form discrepancy warnings. Fix `evidence.ts` so it reflects real SPL FDF/API declarations rather than hardcoding unresolved FDF!
- **EPA DMR Display (`EpaRecord.tsx`):** Render numeric `E90` exceedances vs. overdue reporting violations vs. `ALR` action levels (never a green zero!) plus the mandatory `antibiotic_monitoring_note`.
- **Descriptive Overlap Warning (`DrugDrawer.tsx`, `Auditor.tsx`):** Show `N labeled options across X ANDA(s) and Y linked establishment(s)` with a calm warning when all options share one ANDA or one establishment.
- **Contract-Aware Letters (`letter.ts`, `LetterPanel.tsx`):** Generate letters for **ALL suppliers with open evidence gaps** (`undisclosed`, `company_disclosed`, `partially_documented` certs, `epa_flagged`) with 4 accurate opening modes AND 3 recipient modes (`Confirmed contract supplier`, `Repackager/relabeler forwarding request`, `Unconfirmed editable recipient`).
- **Portable Supplier Follow-Up Register (`register.ts`, `LetterPanel.tsx`):** Exportable CSV + local JSON save/re-import + copyable/printable follow-up text tracking per-supplier response status (`evidenced`, `claimed_not_evidenced`, `not_answered`), evidence ref, document date, deficiency, and next action across the 5 concrete evidence domains (Sites, Certificate, PNEC, Result/LOQ, Regulatory) — zero composite score, zero server upload!
