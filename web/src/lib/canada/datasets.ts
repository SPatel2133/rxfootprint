import { DISCLOSURE_ORDER } from "../leaderboard";
import type { ReportingChannel } from "../types";
import type { CanadaDrugRecord, CanadaMeta } from "./types";

export interface CanadaDatasets {
  drugs: CanadaDrugRecord[];
  meta: CanadaMeta;
}
export type CanadaDatasetName = keyof CanadaDatasets;

/**
 * Words that name a factory, a certificate or a US record. Canada publishes none
 * of these for a DIN, so a field that carries one was copied from the US data by
 * mistake. The whole file is refused, because showing it would invent evidence.
 */
const LEAKS = new Set(
  ("factory factories facility facilities fei feis bsi kitemark certified certificate certificates epa propublica manufacturer manufacturers " +
    "ndc ndcs anda labeler hotspot hotspots tier").split(" "),
);
const wordsOfKey = (key: string) => key.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase().split(/[^a-z]+/);

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown) => typeof v === "string";
const isCount = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const isFlag = (v: unknown) => typeof v === "boolean";
const orNull = (check: (v: unknown) => boolean) => (v: unknown) => v === null || check(v);

function leakedField(value: unknown): string | null {
  if (Array.isArray(value)) {
    for (const v of value) {
      const found = leakedField(v);
      if (found) return found;
    }
  } else if (isObject(value)) {
    for (const [key, v] of Object.entries(value)) {
      if (wordsOfKey(key).some((w) => LEAKS.has(w))) return key;
      const found = leakedField(v);
      if (found) return found;
    }
  }
  return null;
}

type Shape = Record<string, (v: unknown) => boolean>;
const badField = (record: Record<string, unknown>, shape: Shape) => Object.keys(shape).find((k) => !shape[k]!(record[k])) ?? null;
const shaped = (shape: Shape) => (v: unknown) => isObject(v) && badField(v, shape) === null;

const orMissing = (check: (v: unknown) => boolean) => (v: unknown) => v === undefined || v === null || check(v);
const isUrl = (v: unknown) => typeof v === "string" && /^https:\/\//.test(v);

const INGREDIENT: Shape = { name: isText, strength: isText, strength_unit: isText, dosage_value: isText, dosage_unit: isText, pnec_key: orNull(isText) };
const DRUG: Shape = {
  din: (v) => typeof v === "string" && /^\d{8}$/.test(v),
  drug_code: isCount, brand_name: isText, din_owner: isText, din_owner_city: isText, din_owner_province: isText, din_owner_country: isText,
  atc_code: orNull(isText), atc_name: orNull(isText), schedule: isText, dosage_form: isText, route: isText,
  ingredients: (v) => Array.isArray(v) && v.every(shaped(INGREDIENT)),
  pnec_keys: (v) => Array.isArray(v) && v.every(isText),
  // Both carry the sentence that keeps them from being misread, so a record without it is refused.
  corporate_context: orMissing(shaped({ company_slug: isText, company_name: isText, reporting_channel: (v) => DISCLOSURE_ORDER.includes(v as ReportingChannel), note: (v) => isText(v) && /does not identify/.test(v as string) })),
  literature_pnec: orMissing(shaped({
    ingredient: isText, pnec_res_ng_l: isCount, source: isText, source_url: isUrl, uncertainty: (v) => v === "high" || v === "standard", uncertainty_note: isText,
    method_note: (v) => isText(v) && /does not use an assessment factor/.test(v as string),
  })),
  is_systemic_j01: isFlag, critical_vulnerable: isFlag,
  critical_vulnerable_note: (v) => v === undefined || v === null || isText(v),
  group_din_owner_count: (v) => v === undefined || v === null || isCount(v), sole_din_owner_in_group: (v) => v === undefined || v === null || isFlag(v),
  site_link_status: (v) => v === "not_public_in_canada",
  dpd_url: (v) => typeof v === "string" && /^https:\/\/[\w.-]+\.canada\.ca\//.test(v),
};
const COUNTS: Shape = Object.fromEntries(
  ["total_marketed_human_dins", "total_marketed_rx_human_dins", "indexed_antibiotic_dins", "systemic_j01_dins", "j01_with_pnec", "unique_din_owners", "critical_vulnerable_dins", "leading_zero_dins"]
    .map((k) => [k, isCount]),
);
const META: Shape = {
  generated_at: isText, dpd_extract_date: isText, dpd_source_url: isText, critical_list_source_url: isText, critical_list_checked_at: isText,
  counts: shaped(COUNTS),
  transparency_status: shaped({ del_database_status: isText, del_checked_at: isText, npri_antibiotic_count: isCount, npri_note: isText, carss_2024_retail_rx: isCount }),
};

export function validateCanada<K extends CanadaDatasetName>(name: K, payload: unknown): CanadaDatasets[K] {
  const fail = (detail: string): never => {
    throw new Error(`/data/canada/${name}.json is not in the expected format (${detail})`);
  };
  if (name === "meta") {
    if (!isObject(payload)) return fail("expected a record");
    const field = badField(payload, META);
    if (field) fail(`missing or invalid "${field}"`);
    return payload as unknown as CanadaDatasets[K];
  }
  if (!Array.isArray(payload)) return fail("expected a list");
  const seen = new Set<string>();
  payload.forEach((record, i) => {
    if (!isObject(record)) return fail(`record ${i + 1} is not a record`);
    const leak = leakedField(record);
    if (leak) fail(`record ${i + 1} carries "${leak}", which Canadian sources do not publish for a DIN`);
    const field = badField(record, DRUG);
    if (field) fail(`record ${i + 1} has a missing or invalid "${field}"`);
    if (seen.has(record.din as string)) fail(`DIN ${record.din} appears twice`);
    seen.add(record.din as string);
  });
  return payload as CanadaDatasets[K];
}
