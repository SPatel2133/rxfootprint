/** Shared data contracts. Mirrors SPEC.md; the pipeline owns the files themselves. */

export type Tier =
  | "bsi_certified"
  | "company_disclosed"
  | "undisclosed"
  | "epa_flagged"
  | "hotspot_undisclosed";

export type AttributionLevel = "facility_verified" | "company_disclosed" | "regional_hotspot_context";

export interface Source {
  id: string;
  name: string;
  url: string;
  retrieved_at: string;
  coverage?: string;
}

/** Population-level results of the 2026 AMR Benchmark (report p. 33–35). */
export interface BenchmarkContext {
  source_url: string;
  assessed_companies: number;
  report_inhouse_details: number;
  report_100pct_inhouse: number;
  report_supplier_details: number;
  report_100pct_own_and_supplier: number;
  report_who_stringent_prerelease: number;
  full_coverage_companies?: string[];
  receiving_water_note?: string;
}

export interface Meta {
  generated_at: string;
  counts: {
    total_drugs: number;
    total_ndc_factory_links: number;
    total_factories: number;
    total_antibiotic_drugs: number;
    bsi_certified_factories: number;
    epa_matched_us_factories: number;
    hotspot_linked_factories: number;
    who_pqp_entries: number;
    explicit_api_links?: number;
    explicit_api_ndcs?: number;
    explicit_api_antibiotic_ndcs?: number;
  };
  benchmark_2026_context?: BenchmarkContext | null;
  sources: Source[];
}

export type EvidenceStatus = "documented" | "partially_documented" | "unresolved" | "compliance_flag";
export type EvidenceKey = "api_identity" | "fdf_identity" | "certificate_scope" | "company_reporting" | "regulatory_record";

export type EvidenceSummary = Partial<Record<EvidenceKey, EvidenceStatus>> & {
  has_conflicting_evidence?: boolean;
  sole_source_or_no_documented_option?: boolean;
};

export interface IngredientPnec {
  ingredient: string;
  who_pnec_res_ng_l: number | null;
  who_pnec_eco_ng_l: number | null;
  amria_pnec_mic_ng_l: number | null;
  amria_pnec_env_ng_l: number | null;
}

/** Fields marked optional below may be absent from an older pipeline build. */
export interface FactoryLink {
  fei: string;
  name: string;
  country: string;
  city: string | null;
  region: string | null;
  api_mfr: boolean;
  linkage_method: string;
  tier: Tier;
  bsi_certified: boolean;
  epa_violation_flag: boolean;
  hotspot_id: string | null;
  /** What the product record says this site did. "unspecified" is never evidence of a role. */
  product_role_declaration?: "api_only_declared" | "unspecified";
  /** What FDA registers the establishment for. Says nothing about this product. */
  site_registered_operations?: string[];
  bsi_scope_detail?: string | null;
}

export interface Drug {
  ndc: string;
  generic_name: string;
  brand_or_product_name: string | null;
  labeler: string;
  dosage_form: string | null;
  strength: string | null;
  is_antibiotic: boolean;
  pnec_ng_l: number | null;
  te_code: string | null;
  /** Sent only when true: every matching Orange Book entry is discontinued. */
  orange_book_discontinued?: boolean;
  anda: string | null;
  factories: FactoryLink[];
  best_tier: Tier;
  who_pnec_res_ng_l?: number | null;
  who_pnec_eco_ng_l?: number | null;
  ingredient_pnecs?: IngredientPnec[];
  api_site_declared?: boolean;
  evidence_summary?: EvidenceSummary;
  evidence_flags?: { has_company_disclosed?: boolean; has_conflicting_evidence?: boolean };
}

export interface Evidence {
  level: AttributionLevel;
  title: string;
  summary: string;
  source_name: string;
  source_url: string;
  retrieved_at: string;
  linkage_method?: string;
}

export interface EpaEcho {
  registry_id: string;
  fac_name: string;
  naics_codes?: string[];
  /** Programs with any noncompliance quarter, formal action or SNC, such as "CWA". Wider than the site's compliance flag. */
  programs_flagged?: string[];
  significant_noncompliance?: boolean | null;
  cwa_qtrs_in_nc: number | null;
  rcra_qtrs_in_nc?: number | null;
  formal_actions_5yr: number | null;
  penalties_5yr_usd: number | null;
  match_confidence: string;
  source_url: string;
}

export type CertifiedStage = "api" | "fdf" | "api_and_fdf";

export interface BsiCertificate {
  number: string;
  scope: string;
  source_url?: string;
  standard_version?: string | null;
  certified_stage?: CertifiedStage | null;
  certified_products_note?: string | null;
  address_ambiguity_note?: string | null;
}

export interface BsiAmr {
  certified: boolean;
  scope: string;
  source_url: string;
  verified_at: string;
  license?: string | null;
  standard_version?: string | null;
  certified_stage?: CertifiedStage | null;
  certified_products_note?: string | null;
  not_who_certified?: boolean;
  address_ambiguity_note?: string | null;
  certificates?: BsiCertificate[];
}

export interface Factory {
  fei: string;
  name: string;
  company_slug: string | null;
  address: string | null;
  city: string | null;
  region: string | null;
  country: string;
  lat: number | null;
  lng: number | null;
  ndc_count: number;
  antibiotic_ndc_count: number;
  api_mfr_count: number;
  tier: Tier;
  bsi_amr: BsiAmr | null;
  registered_operations?: string[];
  epa_echo: EpaEcho | null;
  hotspot_id: string | null;
  who_pqp_count: number;
  evidence: Evidence[];
}

export type FactoryMap = Record<string, Factory>;

/** Only "full" and "partial" mean someone verified a current disclosure. */
export type AmrDisclosure = "full" | "partial" | "none" | "undisclosed" | "unverified" | "historical_only";

export type ReportingChannel = "public" | "benchmark_only" | "partial_public" | "historical_only" | "none_found";

export interface Company {
  slug: string;
  name: string;
  hq_country: string | null;
  total_ndcs: number;
  antibiotic_ndcs: number;
  total_factories: number;
  bsi_certified_factories: number;
  hotspot_factories: number;
  epa_flagged_factories: number;
  who_pqp_products: number;
  amria_member: boolean;
  amr_benchmark_disclosure: AmrDisclosure | null;
  amr_benchmark_summary: string | null;
  amr_benchmark_url: string | null;
  /** Share of antibiotic product-to-site links with no BSI certificate covering the drug. Null when there are no links. */
  disclosure_gap_pct: number | null;
  sample_antibiotics: string[];
  reporting_channel?: ReportingChannel;
  public_disclosure_note?: string;
}

export interface Study {
  citation: string;
  finding: string;
  url: string;
  sampling_year?: string | number | null;
  matrix?: string | null;
  location?: string | null;
  measured_api?: string | null;
  measured_ng_l?: number | null;
  who_pnec_res_ng_l?: number | null;
  who_pnec_eco_ng_l?: number | null;
  amria_pnec_mic_ng_l?: number | null;
  amria_pnec_env_ng_l?: number | null;
}

export interface Hotspot {
  id: string;
  name: string;
  region: string;
  country: string;
  lat: number;
  lng: number;
  factory_count: number;
  ndc_count: number;
  antibiotic_ndc_count: number;
  summary: string;
  key_contaminants: string[];
  studies: Study[];
}

export interface Pnec {
  generic_name: string;
  pnec_env_ng_l: number | null;
  pnec_mic_ng_l: number | null;
  /** Null when only WHO lists a value. */
  lowest_pnec_ng_l: number | null;
  class: string | null;
  source_url: string;
  who_pnec_res_ng_l?: number | null;
  who_pnec_eco_ng_l?: number | null;
  who_lowest_ng_l?: number | null;
  who_governing_endpoint?: string | null;
  who_source_url?: string | null;
  frameworks_diverge?: boolean;
  divergence_note?: string | null;
}
