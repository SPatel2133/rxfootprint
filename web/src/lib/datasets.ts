import { TIERS } from "./tiers";
import type { Company, Drug, FactoryMap, Hotspot, Meta, Pnec } from "./types";

export interface Datasets {
  meta: Meta;
  search_index: Drug[];
  factories: FactoryMap;
  companies: Company[];
  hotspots: Hotspot[];
  pnec_table: Pnec[];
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
const META: Shape = { benchmark_2026_context: optional(shaped(BENCHMARK)), generated_at: text, counts: isObject, sources: listOf(shaped(SOURCE)) };
// Registrant names can be missing in FDA data. The pages fall back to the FEI.
const LINK: Shape = { fei: id, name: optional(text), tier, site_registered_operations: optional(listOf(text)) };
const DRUG: Shape = {
  ndc: id, generic_name: text, labeler: text, strength: optional(text), dosage_form: optional(text), te_code: optional(text),
  pnec_ng_l: nullable(amount), best_tier: tier, factories: listOf(shaped(LINK)),
  who_pnec_res_ng_l: optional(amount), who_pnec_eco_ng_l: optional(amount), evidence_summary: optional(isObject),
  ingredient_pnecs: optional(listOf(shaped({
    ingredient: text, who_pnec_res_ng_l: optional(amount), who_pnec_eco_ng_l: optional(amount),
    amria_pnec_mic_ng_l: optional(amount), amria_pnec_env_ng_l: optional(amount),
  }))),
};
const EVIDENCE: Shape = { level: (v) => v === "facility_verified" || v === "company_disclosed" || v === "regional_hotspot_context", summary: text };
const FACTORY: Shape = {
  fei: id, name: optional(text), tier, ndc_count: amount, antibiotic_ndc_count: amount, evidence: listOf(shaped(EVIDENCE)),
  bsi_amr: optional(shaped({ certificates: optional(listOf(shaped({ number: text, scope: text }))) })), 
  epa_echo: optional(shaped({ fac_name: text, naics_codes: optional(listOf(text)), programs_flagged: optional(listOf(text)) })),
  registered_operations: optional(listOf(text)),
};
const COMPANY: Shape = {
  slug: id, name: text, total_ndcs: amount, antibiotic_ndcs: amount, total_factories: amount, bsi_certified_factories: amount,
  hotspot_factories: amount, epa_flagged_factories: amount, who_pqp_products: amount, disclosure_gap_pct: nullable(amount),
  sample_antibiotics: listOf(text),
};
const HOTSPOT: Shape = {
  id, name: text, region: text, lat: amount, lng: amount, factory_count: amount, ndc_count: amount, antibiotic_ndc_count: amount,
  key_contaminants: listOf(text), studies: listOf(shaped({ measured_ng_l: optional(amount) })),
};
const PNEC: Shape = {
  generic_name: text, pnec_env_ng_l: nullable(amount), pnec_mic_ng_l: nullable(amount), lowest_pnec_ng_l: nullable(amount),
  who_pnec_res_ng_l: optional(amount), who_pnec_eco_ng_l: optional(amount),
};

const RECORDS: Record<Exclude<DatasetName, "meta" | "factories">, Shape> = {
  search_index: DRUG, companies: COMPANY, hotspots: HOTSPOT, pnec_table: PNEC,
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

  if (name === "meta") check(payload, META, "the file");
  else if (name === "factories") {
    if (!isObject(payload)) fail("expected factories keyed by FEI");
    else for (const [fei, record] of Object.entries(payload)) check(record, FACTORY, `factory ${fei}`);
  } else {
    if (!Array.isArray(payload)) fail("expected a list");
    else payload.forEach((record, i) => check(record, RECORDS[name as keyof typeof RECORDS], `record ${i + 1}`));
  }
  return payload as Datasets[K];
}
