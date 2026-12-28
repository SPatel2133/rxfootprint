import { validateEverydayPayload, type CompactEverydayPayload } from "./everyday";
import { TIERS } from "./tiers";
import type { Community, CommunityEvidenceKind, Company, Drug, FactoryMap, GeoPrecision, GeoSource, GeoSummary, Hotspot, Meta, Pnec, SplMap } from "./types";

export interface Datasets {
  meta: Meta;
  search_index: Drug[];
  everyday: CompactEverydayPayload;
  factories: FactoryMap;
  companies: Company[];
  hotspots: Hotspot[];
  pnec_table: Pnec[];
  /** Optional file: absent from older builds, and empty in an FDA-only one. */
  communities: Community[];
  /** Optional file: absent from older builds. */
  spl_evidence: SplMap;
}
export type DatasetName = keyof Datasets;

/**
 * Checks only what the pages rely on without a guard: the fields they iterate,
 * look up or do arithmetic with. Anything else may be missing.
 */
type Check = (v: unknown) => boolean;
type Shape = Record<string, Check>;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text: Check = (v) => typeof v === "string";
const id: Check = (v) => typeof v === "string" && v !== "";
const amount: Check = (v) => typeof v === "number" && Number.isFinite(v);
const tier: Check = (v) => (TIERS as unknown[]).includes(v);
const nullable = (check: Check): Check => (v) => v === null || check(v);
const optional = (check: Check): Check => (v) => v === undefined || v === null || check(v);
const listOf = (check: Check): Check => (v) => Array.isArray(v) && v.every(check);
const shaped = (shape: Shape): Check => (v) => isObject(v) && badField(v, shape) === null;

function badField(record: Record<string, unknown>, shape: Shape): string | null {
  return Object.keys(shape).find((k) => !shape[k]!(record[k])) ?? null;
}

const SOURCE: Shape = { id: text, name: text, retrieved_at: text };
const BENCHMARK: Shape = {
  assessed_companies: amount, report_inhouse_details: amount, report_100pct_inhouse: amount, report_supplier_details: amount,
  report_100pct_own_and_supplier: amount, report_who_stringent_prerelease: amount,
};
const MEDICAID: Shape = { year: amount, total_antibiotic_rx: amount, undisclosed_rx_share_pct: amount, api_documented_rx_share_pct: amount };
/** Which source may stand behind which precision. A city's centre must never pass as a street address. */
const GEO_SOURCES: Record<GeoPrecision, GeoSource[]> = {
  facility_reported: ["epa_echo", "eea_eprtr"], street: ["us_census", "reviewed_site"], postal_or_city: ["geonames_postal", "geonames_city", "reviewed_site"], unlocated: [],
};
const everyValue = (check: Check): Check => (v) => isObject(v) && Object.values(v).every(check);
const distance: Check = (v) => amount(v) && (v as number) >= 0;
const count: Check = (v) => Number.isInteger(v) && (v as number) >= 0;
const within = (limit: number): Check => (v) => amount(v) && Math.abs(v as number) <= limit;
const latitude = within(90);
const longitude = within(180);
/** An error with no checked point behind it is no error, and would still draw a disc. */
const SAMPLE: Shape = { n: (v) => count(v) && v !== 0, median: distance, p90: distance };
const GEO: Shape = {
  total_factories: count, mapped_count: count, unlocated_count: count, by_precision: shaped(Object.fromEntries(Object.keys(GEO_SOURCES).map((k) => [k, count]))),
  by_source: everyValue(count), source_error_km: everyValue(shaped(SAMPLE)), method_error_km: optional(everyValue(shaped(SAMPLE))),
};
/** The counts must add up, because the page prints them beside each other. */
const geoSummary: Check = (v) => {
  if (!shaped(GEO)(v)) return false;
  const g = v as GeoSummary;
  const from = Object.entries(g.by_source) as [GeoSource, number][];
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  // A reviewed site may stand behind two precisions. Every other source gives one, so it sets how many sites that one holds at least.
  const fits = (p: GeoPrecision) => {
    const all = from.filter(([s]) => GEO_SOURCES[p].includes(s));
    const own = sum(all.filter(([s]) => s !== "reviewed_site").map(([, n]) => n));
    return g.by_precision[p] >= own && g.by_precision[p] <= sum(all.map(([, n]) => n));
  };
  return g.mapped_count + g.unlocated_count === g.total_factories && g.by_precision.unlocated === g.unlocated_count &&
    g.by_precision.facility_reported + g.by_precision.street + g.by_precision.postal_or_city === g.mapped_count && sum(from.map(([, n]) => n)) === g.mapped_count &&
    from.every(([s]) => Object.values(GEO_SOURCES).some((list) => list.includes(s))) && fits("facility_reported") && fits("street") && fits("postal_or_city");
};
const CATEGORY_BUCKET: Shape = {
  total: count, linked: count, unlinked: count, epa_or_eprtr: count, tri_2025: count, api_named: count, label_read: count, otc_excluded: count,
};
const everydayBucketOk: Check = (v) => {
  if (!shaped(CATEGORY_BUCKET)(v)) return false;
  const b = v as Record<string, number>;
  return b.linked! + b.unlinked! === b.total! && b.api_named! <= b.linked! && b.tri_2025! <= b.epa_or_eprtr! && b.epa_or_eprtr! <= b.linked!;
};
const EVERYDAY_SUMMARY: Shape = {
  total_products: count, linked_products: count, unlinked_products: count, distinct_generics: count, factories_covered: count, total_factories: count,
  medicaid_rx_total: count, medicaid_rx_all_us_total: count, medicaid_rx_share_pct: distance, medicaid_spend_usd: count,
  linked_api_unknown_count: count, linked_api_unknown_pct: distance,
  non_antibiotic_linked_count: count, non_antibiotic_api_unknown_count: count, non_antibiotic_api_unknown_pct: distance,
  otc_excluded_count: count, tri_2025_factories: count, tri_2025_products: count,
  categories: everyValue(everydayBucketOk),
};
const everydaySummaryOk: Check = (v) => {
  if (!shaped(EVERYDAY_SUMMARY)(v)) return false;
  const s = v as Record<string, number>;
  return s.linked_products! + s.unlinked_products! === s.total_products! &&
    s.non_antibiotic_api_unknown_count! <= s.non_antibiotic_linked_count! &&
    s.linked_api_unknown_count! <= s.linked_products!;
};
const META: Shape = { everyday_summary: optional(everydaySummaryOk), geo_summary: optional(geoSummary), supply_note: optional(text), anda_leads_note: optional(text), clinical_notice: optional(text), data_licensing: optional((v) => isObject(v) && Object.values(v).every(text)), benchmark_2026_context: optional(shaped(BENCHMARK)), medicaid_summary: optional(shaped(MEDICAID)), generated_at: text, counts: isObject, sources: listOf(shaped(SOURCE)) };
// Registrant names can be missing in FDA data. The pages fall back to the FEI.
const LINK: Shape = { fei: id, name: optional(text), tier, site_registered_operations: optional(listOf(text)), prose_via_source_ndc: optional(text) };
const DRUG: Shape = {
  ndc: id, generic_name: text, labeler: text, strength: optional(text), dosage_form: optional(text), te_code: optional(text), route: optional(text),
  pnec_ng_l: nullable(amount), best_tier: tier, factories: listOf(shaped(LINK)),
  ob_group_id: optional(text), brand_name: optional(text), medicaid_rx_2025: optional(amount), medicaid_spend_2025: optional(amount), more_documented_alternatives: optional(listOf(text)),
  anda_leads: optional(shaped({ application_number: text, feis: listOf(id), donor_ndcs: listOf(text) })),
  shared_anda_labeler_count: optional(amount), application_number: optional(text), anda: optional(text), nda: optional(text),
  who_pnec_res_ng_l: optional(amount), who_pnec_eco_ng_l: optional(amount), evidence_summary: optional(isObject),
  ingredient_pnecs: optional(listOf(shaped({
    ingredient: text, who_pnec_res_ng_l: optional(amount), who_pnec_eco_ng_l: optional(amount),
    amria_pnec_mic_ng_l: optional(amount), amria_pnec_env_ng_l: optional(amount),
  }))),
};
const EVIDENCE: Shape = { level: (v) => v === "facility_verified" || v === "company_disclosed" || v === "regional_hotspot_context", summary: text };
const EXCEEDANCE: Shape = {
  permit_id: text, parameter: text, monitoring_date: text, measured_value: optional(amount), limit_value: optional(amount), exceedance_pct: optional(amount),
};
const DMR: Shape = {
  permits_checked: listOf(text), dmr_rows_reviewed: optional(amount), numeric_exceedances: amount, overdue_report_violations: amount,
  action_level_results: amount, antibiotic_monitoring_note: optional(text), top_numeric_exceedances: optional(listOf(shaped(EXCEEDANCE))), action_level_details: optional(listOf(shaped(EXCEEDANCE))),
  reporting_windows: optional((v) => isObject(v) && Object.values(v).every(listOf(text))),
};
const EXPIRY: Shape = { valid_until: optional(text), days_until_expiry: optional(amount) };
const ORDER: Shape = { case_id: text, authority: text, order_date: text, finding_summary: text, penalty_inr_lakh: optional(amount) };
const EPRTR_AMOUNT: Shape = { pollutant: text, quantity_kg: amount, year: amount };
const TRI_CHEM: Shape = {
  chemical: id, cas: nullable(text), on_site_air_lb: distance, on_site_water_lb: distance, on_site_total_lb: distance,
  potw_transfer_lb: distance, off_site_transfer_lb: distance,
};
const TRI: Shape = {
  trifd: id, facility_name: text, reporting_year: (v) => count(v) && (v as number) >= 2000, chemical_count: count,
  on_site_air_lb: distance, on_site_water_lb: distance, on_site_other_lb: distance, on_site_total_lb: distance,
  potw_transfer_lb: distance, off_site_transfer_lb: distance, off_site_release_lb: distance,
  chemicals: listOf(shaped(TRI_CHEM)), caveat: id, source_url: id, retrieved_at: text,
};
const FACTORY: Shape = {
  fei: id, name: optional(text), tier, ndc_count: amount, antibiotic_ndc_count: amount, evidence: listOf(shaped(EVIDENCE)),
  bsi_amr: optional(shaped({ ...EXPIRY, certificates: optional(listOf(shaped({ number: text, scope: text, ...EXPIRY }))) })),
  epa_echo: optional(shaped({ fac_name: text, epa_caveat_note: optional(text), naics_codes: optional(listOf(text)), programs_flagged: optional(listOf(text)), dmr_summary: optional(shaped(DMR)) })),
  tri_2025: optional(shaped(TRI)),
  bsi_certificates: optional(listOf(shaped({ number: text, scope: text, ...EXPIRY }))), registration_expiration_date: optional(text),
  registered_operations: optional(listOf(text)), regulatory_orders: optional(listOf(shaped(ORDER))), wastewater_destination: optional(shaped({ type: text })),
  // The caveat is what keeps this archive from reading as antibiotic data, so a record without one is refused.
  eprtr_archive: optional(shaped({
    facility_name: text, first_reporting_year: amount, latest_reporting_year: amount, caveat: id,
    water_releases: listOf(shaped(EPRTR_AMOUNT)), wastewater_transfers: listOf(shaped(EPRTR_AMOUNT)),
  })),
};
/** The field at fault, or null. Builds before version 9 say nothing about precision, and then must hold no point either. */
function badPoint(f: Record<string, unknown>): string | null {
  const { lat, lng, geo_precision: precision, geo_source: source } = f;
  if (precision === undefined && source === undefined) return lat == null && lng == null ? null : "geo_precision";
  if (typeof precision !== "string" || !Object.hasOwn(GEO_SOURCES, precision)) return "geo_precision";
  if (precision === "unlocated") return source !== null ? "geo_source" : lat !== null ? "lat" : lng !== null ? "lng" : null;
  if (!GEO_SOURCES[precision as GeoPrecision].includes(source as GeoSource)) return "geo_source";
  if (!latitude(lat)) return "lat";
  return longitude(lng) ? null : "lng";
}
const COMPANY: Shape = {
  slug: id, name: text, total_ndcs: amount, antibiotic_ndcs: amount, total_factories: amount, bsi_certified_factories: amount,
  hotspot_factories: amount, epa_flagged_factories: amount, who_pqp_products: amount, disclosure_gap_pct: optional(amount), registered_factories: optional(amount),
  sample_antibiotics: listOf(text), report_title: optional(text), report_year: optional(text), facility_coverage_note: optional(text), parent_company: optional(text),
  verification_quote: optional(shaped({ text, source_url: text })),
};
const HOTSPOT: Shape = {
  id, name: text, region: text, lat: latitude, lng: longitude, factory_count: optional(amount), ndc_count: optional(amount), antibiotic_ndc_count: optional(amount),
  key_contaminants: listOf(text), studies: listOf(shaped({ measured_ng_l: optional(amount) })),
};
const COMMUNITY_KINDS: Record<CommunityEvidenceKind, true> = {
  manufacturing_watershed: true, manufacturing_effluent: true, mixed_watershed: true, regulatory_cleanup: true, mixed_river_burden: true, regulatory_records: true,
};
const secureUrl: Check = (v) => typeof v === "string" && /^https:\/\/\S+$/.test(v);
const COMMUNITY_STUDY: Shape = {
  citation: id, finding: id, url: secureUrl, basis_reviewed: (v) => v === "full_text" || v === "abstract", data_url: optional(secureUrl),
  measured_api: optional(text), measured_ng_l: optional(distance), cumulative_mean_ng_l: optional(distance), cumulative_max_ng_l: optional(distance),
  who_pnec_res_ng_l: optional(amount), who_pnec_eco_ng_l: optional(amount), amria_pnec_mic_ng_l: optional(amount), amria_pnec_env_ng_l: optional(amount),
  pmid: optional(text), pmcid: optional(text),
};
const COMMUNITY: Shape = {
  id, name: id, region: text, country: id, evidence_kind: (v) => typeof v === "string" && Object.hasOwn(COMMUNITY_KINDS, v), feis: listOf(id),
  factory_count: count, ndc_count: count, antibiotic_ndc_count: count, key_contaminants: listOf(text), summary: text, studies: listOf(shaped(COMMUNITY_STUDY)),
  lat: nullable(latitude), lng: nullable(longitude), coord_basis: nullable(id),
  wilkinson_rank: optional(count), cumulative_mean_ng_l: optional(distance), cumulative_max_ng_l: optional(distance),
  epa_echo_count: optional(count), epa_flagged_count: optional(count), tri_2025_count: optional(count),
};
/** A point needs both coordinates and a word on what it stands for. The field at fault, or null. */
function badMarker({ lat, lng, coord_basis: basis }: Record<string, unknown>): string | null {
  if (lat === null && lng === null) return basis === null ? null : "coord_basis";
  return lat === null ? "lat" : lng === null ? "lng" : basis === null ? "coord_basis" : null;
}
const PNEC: Shape = {
  generic_name: text, pnec_env_ng_l: nullable(amount), pnec_mic_ng_l: nullable(amount), lowest_pnec_ng_l: nullable(amount),
  who_pnec_res_ng_l: optional(amount), who_pnec_eco_ng_l: optional(amount),
};

const DECLARATION: Shape = { fei: optional(text), firm_name: optional(text), operations: listOf(text), referenced_product_code: optional(text) };
const SPL: Shape = {
  ndc: id, set_ids: optional(listOf(text)), effective_date: optional(text), source_url: optional(text), direct_declarations: listOf(shaped(DECLARATION)),
  label_sets: optional(listOf(shaped({ set_id: text, effective_date: optional(text), source_url: optional(text), package_ndcs: optional(listOf(text)), declarations: listOf(shaped(DECLARATION)) }))),
  source_ndc: optional(text), source_discrepancy_note: optional(text), source_declarations: optional(listOf(shaped(DECLARATION))),
  source_chain: optional(listOf(text)), prose_site_match: optional(shaped({ fei: id, statement: text })),
  label_prose_maker: optional(shaped({ text, role: text })),
};

const RECORDS: Record<Exclude<DatasetName, "meta" | "factories" | "spl_evidence" | "everyday">, Shape> = {
  search_index: DRUG, companies: COMPANY, hotspots: HOTSPOT, communities: COMMUNITY, pnec_table: PNEC,
};

/** Returns the payload typed, or throws a message fit to show the reader. */
export function validateDataset<K extends DatasetName>(name: K, payload: unknown): Datasets[K] {
  const fail = (detail: string): never => {
    throw new Error(`/data/${name}.json is not in the expected format (${detail})`);
  };
  const check = (record: unknown, shape: Shape, where: string) => {
    if (!isObject(record)) return fail(`${where} is not a record`);
    const field = badField(record, shape);
    if (field) fail(`${where} has a missing or invalid "${field}"`);
  };

  if (name === "everyday") return validateEverydayPayload(payload) as Datasets[K];
  if (name === "meta") check(payload, META, "the file");
  else if (name === "factories") {
    if (!isObject(payload)) fail("expected factories keyed by FEI");
    else for (const [fei, record] of Object.entries(payload)) {
      check(record, FACTORY, `factory ${fei}`);
      // The pages look a site up by its key and link to it by its record, so both have to name the same one.
      const field = (record as Record<string, unknown>).fei !== fei ? "fei" : badPoint(record as Record<string, unknown>);
      if (field) fail(`factory ${fei} has a missing or invalid "${field}"`);
    }
  } else if (name === "spl_evidence") {
    if (!isObject(payload)) fail("expected label records keyed by NDC");
    else for (const [ndc, record] of Object.entries(payload)) check(record, SPL, `label ${ndc}`);
  } else {
    if (!Array.isArray(payload)) fail("expected a list");
    else {
      const seen = new Map<unknown, number>();
      payload.forEach((record, i) => {
        check(record, RECORDS[name as keyof typeof RECORDS], `record ${i + 1}`);
        if (name !== "communities") return;
        const field = badMarker(record as Record<string, unknown>);
        if (field) fail(`record ${i + 1} has a missing or invalid "${field}"`);
        // Links, markers and the join with the hotspots all find a place by its ID.
        const { id: key } = record as { id: string };
        if (seen.has(key)) fail(`record ${i + 1} has the same "id" as record ${seen.get(key)}: "${key}"`);
        seen.set(key, i + 1);
      });
    }
  }
  return payload as Datasets[K];
}
