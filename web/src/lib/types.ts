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

/** "fda_only" leaves out BSI, Benchmark, WHO and AMRIA data, so nothing about them may be reported as searched for. */
export type BuildMode = "full" | "fda_only";

export type DrugCategory =
  | "pain"
  | "heart"
  | "cholesterol"
  | "diabetes"
  | "mental_health"
  | "nerve"
  | "hormones"
  | "stomach"
  | "breathing"
  | "antibiotics"
  | "other";

export interface CategoryGapStats {
  total: number;
  linked: number;
  unlinked: number;
  epa_or_eprtr: number;
  tri_2025: number;
  api_named: number;
  label_read: number;
  otc_excluded: number;
}

export interface EverydaySummary {
  total_products: number;
  linked_products: number;
  unlinked_products: number;
  distinct_generics: number;
  factories_covered: number;
  total_factories: number;
  medicaid_rx_total: number;
  medicaid_rx_all_us_total: number;
  medicaid_rx_share_pct: number;
  medicaid_spend_usd: number;
  linked_api_unknown_count: number;
  linked_api_unknown_pct: number;
  non_antibiotic_linked_count: number;
  non_antibiotic_api_unknown_count: number;
  non_antibiotic_api_unknown_pct: number;
  otc_excluded_count: number;
  tri_2025_factories: number;
  tri_2025_products: number;
  categories: Record<"all" | DrugCategory, CategoryGapStats>;
}

export interface Meta {
  generated_at: string;
  /** Missing in older builds, which were all full. */
  build_mode?: BuildMode;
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
    epa_flagged_factories?: number;
    /** Links that rest on the maker and place printed on a label. */
    unconfirmed_prose_links?: number;
    unlinked_antibiotics?: number;
    unlinked_with_application_lead?: number;
    unlinked_without_lead?: number;
    eprtr_archive_factories?: number;
    companies?: number;
    everyday_indexed_drugs?: number;
    total_searchable_drugs?: number;
    tri_2025_factories?: number;
    factories_with_searchable_drugs?: number;
    /** Records in communities.json. The regions in hotspots.json are not counted. Zero in an FDA-only build. */
    communities_count?: number;
    communities_with_factories?: number;
    community_linked_factories?: number;
  };
  everyday_summary?: EverydaySummary | null;
  benchmark_2026_context?: BenchmarkContext | null;
  spl_coverage?: SplCoverage | null;
  medicaid_summary?: MedicaidSummary | null;
  quality_metrics?: QualityMetrics | null;
  /** Reuse terms by source group. */
  data_licensing?: Record<string, string> | null;
  /** Shown beside every list of options. */
  supply_note?: string | null;
  clinical_notice?: string | null;
  /** How far a same-application lead can be trusted. */
  anda_leads_note?: string | null;
  /** How factory points were found and checked. Missing before version 9. */
  geo_summary?: GeoSummary | null;
  sources: Source[];
}

/** How closely a factory's point is known. "unlocated" has no point, and must never be drawn at a country's centre. */
export type GeoPrecision = "facility_reported" | "street" | "postal_or_city" | "unlocated";
export type GeoSource = "epa_echo" | "eea_eprtr" | "us_census" | "geonames_postal" | "geonames_city" | "reviewed_site";

/** Distance between our point and an independent one, over a sample of `n`. */
export interface GeoError {
  n: number;
  median: number;
  p90: number;
}

export interface GeoSummary {
  total_factories: number;
  mapped_count: number;
  unlocated_count: number;
  by_precision: Record<GeoPrecision, number>;
  by_source: Partial<Record<GeoSource, number>>;
  stale_count?: number;
  missing_count?: number;
  method_error_km?: Record<string, GeoError>;
  source_error_km: Partial<Record<GeoSource, GeoError>>;
}

/** National CMS Medicaid outpatient volume behind the indexed antibiotics. Spend is before rebates. */
export interface MedicaidSummary {
  year: number;
  source_url: string;
  source_modified: string;
  scope_note: string;
  matched_antibiotic_ndcs: number;
  total_antibiotic_rx: number;
  total_antibiotic_spend_usd: number;
  undisclosed_rx_share_pct: number;
  undisclosed_spend_usd: number;
  api_documented_rx_share_pct: number;
}

export interface QualityMetrics {
  cross_source_site_agreement_pct: number;
  cross_source_checked: number;
  cross_source_agreed: number;
  ob_false_only_product_count: number;
  indian_orders_factories: number;
  unlinked_fda_antibiotics: number;
}

/** How much of the index has a DailyMed label behind it. */
export interface SplCoverage {
  set_ids_fetched: number;
  ndcs_covered: number;
  direct_manufacture_ndcs?: number;
  source_linked_ndcs?: number;
  repack_only_ndcs?: number;
  source_url?: string;
  retrieved_at?: string;
}

export type EvidenceStatus = "documented" | "partially_documented" | "unresolved" | "compliance_flag";
export type EvidenceKey = "api_identity" | "fdf_identity" | "certificate_scope" | "company_reporting" | "regulatory_record";

export type EvidenceSummary = Partial<Record<EvidenceKey, EvidenceStatus | "not_applicable">> & {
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
  /** This and the two flags below are left out when false in newer builds. */
  api_mfr?: boolean;
  linkage_method: string;
  tier: Tier;
  bsi_certified?: boolean;
  epa_violation_flag?: boolean;
  hotspot_id?: string | null;
  /** What the product record says this site did. "unspecified" is never evidence of a role. */
  product_role_declaration?: "api_only_declared" | "unspecified";
  /** Older builds only. Current ones keep this once per site, in Factory.registered_operations. See operationsOf. */
  site_registered_operations?: string[];
  bsi_scope_detail?: string | null;
  /** The record behind this link was matched by an address nobody has confirmed. It never supports an option. */
  unconfirmed_address_match?: boolean | null;
  /** The label's own text names another country or state than this site's. Only set beside the field above. */
  address_match_contradicted?: boolean | null;
  /** The label prints a maker and place that match one registered factory, and no facility ID confirms it. The site's own records never reach the product. */
  prose_match_unconfirmed?: boolean | null;
  /** The source product whose label prints them, where this one's does not. */
  prose_via_source_ndc?: string | null;
  /** The file behind the link, as a source ID in meta.json. Missing means the historical data. */
  source_id?: string | null;
}

/** Where another labeler's product under the same FDA application is made. Never a link: it says nothing certain about this product. */
export interface AndaLeads {
  application_number: string;
  feis: string[];
  donor_ndcs: string[];
  /** The application names several finished-dose sites, so not even the lead is one place. */
  multi_site: boolean;
  evidence_method?: string;
  note?: string | null;
}

export interface Drug {
  ndc: string;
  generic_name: string;
  brand_or_product_name: string | null;
  labeler: string;
  dosage_form: string | null;
  strength: string | null;
  /** Null means FDA lists none. Missing means an older build that never recorded it. */
  route?: string | null;
  is_antibiotic: boolean;
  /** Everyday therapeutic category ID. Omitted on antibiotics in search_index.json to save bytes. */
  category?: DrugCategory;
  pnec_ng_l: number | null;
  te_code: string | null;
  /** Sent only when true: every matching Orange Book entry is discontinued. */
  orange_book_discontinued?: boolean;
  /** Marketed applications the Orange Book lists in this group beyond ours. Set only where this index holds no other labeler. */
  orange_book_other_applications?: number;
  anda: string | null;
  factories: FactoryLink[];
  best_tier: Tier;
  who_pnec_res_ng_l?: number | null;
  who_pnec_eco_ng_l?: number | null;
  ingredient_pnecs?: IngredientPnec[];
  api_site_declared?: boolean;
  evidence_summary?: EvidenceSummary;
  evidence_flags?: { has_company_disclosed?: boolean; has_conflicting_evidence?: boolean };
  spl_status?: SplStatus;
  /** Canonical Orange Book group. Null means the Orange Book gives none. Missing means an older build. */
  ob_group_id?: string | null;
  /** "unlinked_fda_listed" is an active FDA listing that no source ties to a factory. */
  site_link_status?: "linked" | "unlinked_fda_listed";
  /** National CMS Medicaid outpatient prescriptions and spend for 2025. Spend is before rebates. */
  medicaid_rx_2025?: number | null;
  medicaid_spend_2025?: number | null;
  brand_name?: string | null;
  /** The pipeline's own list of options. Newer builds only. */
  more_documented_alternatives?: string[];
  has_more_documented_option?: boolean;
  /** The name that field had before v7. Read it through hasMoreDocumentedOption. */
  has_cleaner_alternative?: boolean;
  /** Labelers in the index that sell under this product's FDA application. */
  shared_anda_labeler_count?: number | null;
  /** The FDA application under one name, where a build gives it. Otherwise it is in `anda` or `nda`. Read it through applicationOf. */
  application_number?: string | null;
  nda?: string | null;
  /** A site tied to the product by ID is named in an Indian regulator's order. The orders are in Factory.regulatory_orders. */
  has_regulatory_order?: boolean;
  /** A site tied to the product is located in or routes wastewater to a studied hotspot region (e.g., PETL Patancheru). */
  hotspot_linked?: boolean;
  /** Only on products with no linked site. */
  anda_leads?: AndaLeads | null;
  options_overlap?: { option_count: number; distinct_andas: number; distinct_factories: number; single_factory_concentration: boolean } | null;
}

/** What the DailyMed label shows. The detail is in spl_evidence.json. */
export type SplStatus = "direct_declared" | "source_linked" | "repack_only" | "no_operations" | "not_fetched";

/** One establishment on an FDA label, with the operations the label declares for one product. */
export interface SplDeclaration {
  fei?: string | null;
  duns?: string | null;
  firm_name?: string | null;
  operations: string[];
  operation_codes?: string[];
  referenced_product_code?: string | null;
  set_id?: string | null;
}

/** A maker named in the label's text. Never a verified link to a facility. */
export interface LabelProseMaker {
  text: string;
  role: "manufactured_by" | "manufactured_for" | "distributed_by";
  country_mentioned: string | null;
  section: string;
}

/** One label file. A product can have several current ones, each for its own packages. */
export interface SplLabelSet {
  set_id: string;
  spl_version?: number | string | null;
  effective_date?: string | null;
  retrieved_at?: string | null;
  source_url?: string | null;
  package_ndcs?: string[] | null;
  application?: string | null;
  declarations: SplDeclaration[];
}

/** The one registered factory that the maker and place printed on a label match. Not a declaration by ID. */
export interface ProseSiteMatch {
  fei: string;
  statement: string;
  match_basis?: string | null;
  match_level?: string | null;
  via_source_ndc?: string | null;
}

export interface SplEvidence {
  ndc: string;
  set_ids?: string[];
  /** Null, like the two fields after it, when there are several label sets. */
  spl_version?: number | string | null;
  effective_date?: string | null;
  source_url?: string | null;
  retrieved_at?: string | null;
  label_sets?: SplLabelSet[] | null;
  direct_declarations: SplDeclaration[];
  /** The product whose label holds source_declarations: the one this label names or, after a second step, the source's own source. */
  source_ndc?: string | null;
  /** Every source product followed, in order. The last one is source_ndc. */
  source_chain?: string[] | null;
  /** False where the label names a source and declares no repacking itself. */
  repack_operation_declared?: boolean | null;
  source_traversal_status?: string | null;
  source_discrepancy_note?: string | null;
  source_declarations?: SplDeclaration[] | null;
  label_prose_maker?: LabelProseMaker | null;
  prose_site_match?: ProseSiteMatch | null;
}

/** Keyed by product NDC. */
export type SplMap = Record<string, SplEvidence>;

export interface Evidence {
  level: AttributionLevel;
  title: string;
  summary: string;
  source_name: string;
  source_url: string;
  retrieved_at: string;
  linkage_method?: string;
}

export interface DmrExceedance {
  permit_id: string;
  outfall?: string | null;
  parameter: string;
  monitoring_date: string;
  measured_value: number | null;
  limit_value: number | null;
  unit?: string | null;
  exceedance_pct?: number | null;
  npdes_violation_id?: string | null;
  violation_code?: string | null;
}

/** Discharge monitoring reports (DMR) filed under a site's Clean Water Act (NPDES) permits. */
export interface DmrSummary {
  permits_checked: string[];
  dmr_rows_reviewed?: number | null;
  /** Code E90: a measured value over an enforceable numeric limit. */
  numeric_exceedances: number;
  overdue_report_violations: number;
  /** Code ALR: over an action level, which is not an enforceable limit. */
  action_level_results: number;
  action_level_details?: DmrExceedance[] | null;
  /** First and last date searched for each permit, as MM/DD/YYYY. */
  reporting_windows?: Record<string, string[]> | null;
  antibiotic_parameters_monitored?: number | null;
  antibiotic_monitoring_note?: string | null;
  top_numeric_exceedances?: DmrExceedance[] | null;
  retrieved_at?: string | null;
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
  /** What a reader must know before using the counts, such as one case filed twice or a shared campus. */
  epa_caveat_note?: string | null;
  source_url: string;
  dmr_summary?: DmrSummary | null;
}

export type CertifiedStage = "api" | "fdf" | "api_and_fdf";

export type LifecycleStatus = "active" | "expiring_soon" | "expired";

/** When a certificate runs out. The last two are as of the build, so read them through certificateLifecycle. */
interface CertificateDates {
  effective_date?: string | null;
  valid_until?: string | null;
  lifecycle_status?: LifecycleStatus | null;
  days_until_expiry?: number | null;
}

export interface BsiCertificate extends CertificateDates {
  number: string;
  scope: string;
  source_url?: string;
  standard_version?: string | null;
  certified_stage?: CertifiedStage | null;
  certified_products_note?: string | null;
  address_ambiguity_note?: string | null;
  /** Why a stage is provisional, when BSI's directory does not state one. */
  stage_note?: string | null;
  standard_edition?: string | null;
  dosage_form_scope?: string | string[] | null;
}

export interface BsiAmr extends CertificateDates {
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
  standard_edition?: string | null;
  dosage_form_scope?: string | string[] | null;
  certificates?: BsiCertificate[];
  /** BSI's entry could not be tied to this address with certainty. */
  unconfirmed_address_match?: boolean | null;
}

/** An order from an Indian tribunal or pollution board, matched to a site by name and address. */
export interface RegulatoryOrder {
  case_id: string;
  authority: string;
  order_type: string;
  order_date: string;
  finding_summary: string;
  status: string;
  appeal_status: string;
  penalty_inr_lakh: number | null;
  match_basis: string;
  source_url: string;
  document_sha256: string;
  last_checked: string;
}

export interface WastewaterDestination {
  type: "shared_cetp" | "industrial_park_wwtp" | "on_site" | "unknown";
  facility_name: string | null;
  region_id: string | null;
  source_note: string;
  source_name?: string | null;
  source_url?: string | null;
  match_basis?: string | null;
  retrieved_at?: string | null;
}

/** One pollutant's latest figure in the EU register. `method` is M (measured), C (calculated) or E (estimated). */
export interface EprtrAmount {
  pollutant: string;
  quantity_kg: number;
  method?: string | null;
  year: number;
}

/** The EU pollutant register's archive for one site, 2007–2019. It has no antibiotic on its list, so it sets no tier or flag. */
export interface EprtrArchive {
  source: string;
  facility_name: string;
  activity?: string | null;
  first_reporting_year: number;
  latest_reporting_year: number;
  /** Empty means nothing above the reporting threshold, which is not a zero. */
  water_releases: EprtrAmount[];
  wastewater_transfers: EprtrAmount[];
  portal_url?: string | null;
  archive_url?: string | null;
  caveat: string;
  site_note?: string | null;
  retrieved_at?: string | null;
}

export interface TriChemical {
  chemical: string;
  cas: string | null;
  on_site_air_lb: number;
  on_site_water_lb: number;
  on_site_total_lb: number;
  potw_transfer_lb: number;
  off_site_transfer_lb: number;
}

/** US EPA Toxics Release Inventory (2025) site-wide annual estimates. Never alters tier or compliance flags. */
export interface TriRecord {
  trifd: string;
  facility_name: string;
  reporting_year: number;
  chemical_count: number;
  on_site_air_lb: number;
  on_site_water_lb: number;
  on_site_other_lb: number;
  on_site_total_lb: number;
  potw_transfer_lb: number;
  off_site_transfer_lb: number;
  off_site_release_lb: number;
  chemicals: TriChemical[];
  caveat: string;
  source_url: string;
  retrieved_at: string;
}

export interface Factory {
  fei: string;
  name: string;
  company_slug: string | null;
  /** Who says the site belongs to that company. */
  ownership_source?: { source_name?: string; source_url?: string; retrieved_at?: string } | null;
  /** The parent publishes results, and nothing read shows that they cover this site. company_slug is then ownership and nothing more. */
  parent_disclosure_unconfirmed?: boolean | null;
  address: string | null;
  city: string | null;
  region: string | null;
  country: string;
  /** FDA's address line word for word, with city, region and country. */
  registered_address?: string | null;
  lat: number | null;
  lng: number | null;
  /** Missing before version 9, which held no points. */
  geo_precision?: GeoPrecision;
  /** Null for an unlocated site. */
  geo_source?: GeoSource | null;
  ndc_count: number;
  antibiotic_ndc_count: number;
  api_mfr_count: number;
  tier: Tier;
  bsi_amr: BsiAmr | null;
  bsi_certificates?: BsiCertificate[] | null;
  unconfirmed_address_match?: boolean | null;
  /** Whether FDA's current registration file lists the site. Older builds only show it through registered_operations. */
  registration_active?: boolean | null;
  registration_expiration_date?: string | null;
  registered_operations?: string[];
  epa_echo: EpaEcho | null;
  tri_2025?: TriRecord | null;
  epa_violation_flag?: boolean;
  hotspot_id: string | null;
  who_pqp_count: number;
  regulatory_orders?: RegulatoryOrder[] | null;
  wastewater_destination?: WastewaterDestination | null;
  eprtr_archive?: EprtrArchive | null;
  evidence: Evidence[];
}

export type FactoryMap = Record<string, Factory>;

/** Only "full" and "partial" mean someone verified a current disclosure. */
export type AmrDisclosure = "full" | "partial" | "none" | "undisclosed" | "unverified" | "historical_only" | "not_assessed";

export type ReportingChannel = "public" | "benchmark_only" | "partial_public" | "historical_only" | "general_esg_only" | "none_found";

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
  /** Linked sites that FDA's registration file lists today, and those known only from history. Newer builds only. */
  registered_factories?: number;
  unregistered_factories?: number;
  who_pqp_products: number;
  amria_member: boolean;
  amr_benchmark_disclosure: AmrDisclosure | null;
  amr_benchmark_summary: string | null;
  amr_benchmark_url: string | null;
  /** True for the companies reviewed against the AMR Benchmark. The others were judged on their own reports. Missing in older builds, which held no others. */
  amr_benchmark_2026_assessed?: boolean;
  /** The company's own report, where one was read. */
  report_title?: string | null;
  report_year?: string | null;
  report_url?: string | null;
  /** Claims zero liquid discharge at some site. Never evidence that an antibiotic target is met. Null where nothing is recorded. */
  zld_claimed?: boolean | null;
  /** Which linked sites the company's statements cover, and which they leave out. */
  facility_coverage_note?: string | null;
  parent_company?: string | null;
  /** Copied word for word from the report. */
  verification_quote?: { text: string; source_url: string } | null;
  /** Share of antibiotic product-to-site links with no BSI certificate covering the drug. Null when there are no links. Missing since v7. */
  disclosure_gap_pct?: number | null;
  /** Publishes results against antibiotic limits, and not only methods or intentions. */
  public_quantitative_reporting?: boolean;
  sample_antibiotics: string[];
  reporting_channel?: ReportingChannel;
  public_disclosure_note?: string;
  /**
   * BSI certificates the company holds anywhere, from BSI's directory. They are
   * about the company, never evidence for a US-linked site or product. Missing in older builds.
   */
  bsi_company_has_certified_sites?: boolean | null;
  bsi_company_certificate_count?: number | null;
  bsi_company_sites_note?: string | null;
  bsi_company_source?: { source_name?: string; source_url?: string; retrieved_at?: string } | null;
}

/** The name used in the data contract. */
export type CompanyRecord = Company;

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
  /** The three counts are zero or missing for a region we link no US product to. */
  factory_count?: number | null;
  ndc_count?: number | null;
  antibiotic_ndc_count?: number | null;
  summary: string;
  key_contaminants: string[];
  studies: Study[];
}

/** What kind of record a place rests on. Only the first three are studies of water near drug factories. */
export type CommunityEvidenceKind =
  | "manufacturing_watershed"
  | "manufacturing_effluent"
  | "mixed_watershed"
  | "regulatory_cleanup"
  | "mixed_river_burden"
  | "regulatory_records";

export interface CommunityStudy extends Study {
  basis_reviewed: "full_text" | "abstract";
  pmid?: string;
  pmcid?: string;
  data_url?: string;
  /** Every detected drug added up. No PNEC exists for such a sum. */
  cumulative_mean_ng_l?: number;
  cumulative_max_ng_l?: number;
}

/** One place in communities.json. It sets no tier, flag or alternative on any factory or product. */
export interface Community {
  id: string;
  name: string;
  region: string;
  country: string;
  /** Null, with coord_basis, where the study does not name the place. */
  lat: number | null;
  lng: number | null;
  coord_basis: string | null;
  evidence_kind: CommunityEvidenceKind;
  /** Listed factories in the area. Never the ones a study found to be a source. */
  feis: string[];
  factory_count: number;
  ndc_count: number;
  antibiotic_ndc_count: number;
  key_contaminants: string[];
  summary: string;
  studies: CommunityStudy[];
  wilkinson_rank?: number;
  cumulative_mean_ng_l?: number;
  cumulative_max_ng_l?: number;
  epa_echo_count?: number;
  epa_flagged_count?: number;
  tri_2025_count?: number;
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
