/**
 * DEVELOPMENT FIXTURE. NOT THE DATASET.
 *
 * Used only when no pipeline output exists in public/data (see data.ts), so the
 * app can build and render before the pipeline has run. Every page shows a banner
 * while it is active. It holds one real record, copied from FDA data,
 * and the counts describe this fixture, not the real index.
 */
import { EMPTY_EVERYDAY } from "./everyday";
import type { Company, Drug, FactoryMap, Hotspot, Meta, Pnec } from "./types";

const meta: Meta = {
  generated_at: "2026-12-25T00:00:00Z",
  counts: {
    total_drugs: 1,
    total_ndc_factory_links: 1,
    total_factories: 1,
    total_antibiotic_drugs: 1,
    bsi_certified_factories: 0,
    epa_matched_us_factories: 0,
    hotspot_linked_factories: 0,
    who_pqp_entries: 0,
    explicit_api_links: 0,
    explicit_api_ndcs: 0,
    explicit_api_antibiotic_ndcs: 0,
  },
  benchmark_2026_context: {
    source_url: "https://accesstomedicinefoundation.org/medialibrary/2026_antimicrobial_resistance_benchmark_report.pdf#page=33",
    assessed_companies: 17,
    report_inhouse_details: 10,
    report_100pct_inhouse: 7,
    report_supplier_details: 8,
    report_100pct_own_and_supplier: 3,
    report_who_stringent_prerelease: 0,
    full_coverage_companies: ["Aurobindo", "GSK", "Sandoz"],
  },
  sources: [
    {
      id: "propublica_rx_inspector",
      name: "ProPublica Rx Inspector Public Data (ndc_fei.csv)",
      url: "https://github.com/propublica/rx-inspector-data",
      retrieved_at: "2026-12-25",
      coverage: "Fixture: one example record",
    },
  ],
};

const search_index: Drug[] = [
  {
    ndc: "68071-3860",
    generic_name: "amoxicillin and clavulanate potassium",
    brand_or_product_name: "Amoxicillin and Clavulanate Potassium",
    labeler: "NuCare Pharmaceuticals, Inc.",
    dosage_form: "TABLET, FILM COATED",
    strength: "875 mg + 125 mg",
    is_antibiotic: true,
    pnec_ng_l: 250,
    te_code: "AB",
    anda: "ANDA-091568",
    factories: [
      {
        fei: "3004446312",
        name: "Aurobindo Pharma Limited",
        country: "IN",
        city: "Medchal",
        region: "Telangana",
        api_mfr: false,
        linkage_method: "SPL_DUNS_FEI",
        tier: "company_disclosed",
        bsi_certified: false,
        epa_violation_flag: false,
        hotspot_id: null,
        product_role_declaration: "unspecified",
        site_registered_operations: ["ANALYSIS", "MANUFACTURE"],
        bsi_scope_detail: null,
      },
    ],
    best_tier: "company_disclosed",
    who_pnec_res_ng_l: 250,
    who_pnec_eco_ng_l: 570,
    ingredient_pnecs: [
      { ingredient: "amoxicillin", who_pnec_res_ng_l: 250, who_pnec_eco_ng_l: 570, amria_pnec_mic_ng_l: 250, amria_pnec_env_ng_l: 570 },
    ],
    api_site_declared: false,
    evidence_summary: {
      api_identity: "unresolved",
      fdf_identity: "unresolved",
      certificate_scope: "unresolved",
      company_reporting: "partially_documented",
      regulatory_record: "unresolved",
      has_conflicting_evidence: false,
      sole_source_or_no_documented_option: true,
    },
  },
];

const factories: FactoryMap = {};

const companies: Company[] = [];

const hotspots: Hotspot[] = [
  {
    id: "patancheru_bollaram",
    name: "Patancheru–Bollaram Industrial Corridor",
    region: "Hyderabad, Telangana",
    country: "IN",
    lat: 17.5326,
    lng: 78.2648,
    factory_count: 0,
    ndc_count: 0,
    antibiotic_ndc_count: 0,
    summary: "Fixture record. Run the pipeline to load the documented hotspots and their studies.",
    key_contaminants: ["Ciprofloxacin"],
    studies: [
      {
        citation:
          "Larsson DGJ, de Pedro C, Paxeus N (2007). Effluent from drug manufactures contains extremely high levels of pharmaceuticals. J Hazard Mater.",
        finding: "Measured ciprofloxacin concentrations up to 31 mg/L in effluent from the Patancheru CETP (PETL).",
        url: "https://pubmed.ncbi.nlm.nih.gov/17706342/",
        sampling_year: "2006",
        matrix: "Shared PETL treatment plant effluent",
        location: "Patancheru, Telangana",
        measured_api: "Ciprofloxacin",
        measured_ng_l: 31_000_000,
        who_pnec_res_ng_l: 23,
        amria_pnec_mic_ng_l: 60,
      },
    ],
  },
];

const pnec_table: Pnec[] = [];

export const FALLBACK = { meta, search_index, everyday: EMPTY_EVERYDAY, factories, companies, hotspots, communities: [], pnec_table, spl_evidence: {} };
