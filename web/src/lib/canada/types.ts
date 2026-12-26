import type { ReportingChannel } from "../types";

/**
 * Health Canada records. Kept apart from the US types on purpose: a DIN has no
 * factory, certificate or compliance record behind it, and nothing from the US
 * data may be carried over to one.
 */
export interface CanadaIngredient {
  name: string;
  strength: string;
  strength_unit: string;
  dosage_value: string;
  dosage_unit: string;
  /** Matches generic_name in /data/pnec_table.json. */
  pnec_key: string | null;
}

/** What the owner's corporate group reports. It is about the company and never names the factory behind a DIN. */
export interface CorporateContext {
  company_slug: string;
  company_name: string;
  reporting_channel: ReportingChannel;
  public_quantitative_reporting?: boolean;
  note: string;
}

/** A resistance target from Kneis et al. (2025), for ingredients with no WHO or AMRIA value. It rests on another method, so it never joins theirs. */
export interface LiteraturePnec {
  ingredient: string;
  pnec_res_ng_l: number;
  source: string;
  source_url: string;
  uncertainty: "high" | "standard";
  uncertainty_note: string;
  method_note: string;
}

export interface CanadaDrugRecord {
  /** Eight digits, zero-padded. */
  din: string;
  drug_code: number;
  brand_name: string;
  /** Holds the market authorization. Often an importer or brand owner, so never call it the manufacturer. */
  din_owner: string;
  din_owner_city: string;
  din_owner_province: string;
  din_owner_country: string;
  atc_code: string | null;
  atc_name: string | null;
  schedule: string;
  dosage_form: string;
  route: string;
  ingredients: CanadaIngredient[];
  pnec_keys: string[];
  literature_pnec?: LiteraturePnec | null;
  corporate_context?: CorporateContext | null;
  is_systemic_j01: boolean;
  critical_vulnerable: boolean;
  critical_vulnerable_note?: string | null;
  /** DIN owners that market the same ingredients, strength, form and route. Filled in by withOwnerCounts for older builds. */
  group_din_owner_count?: number | null;
  sole_din_owner_in_group?: boolean | null;
  site_link_status: "not_public_in_canada";
  dpd_url: string;
}

export interface CanadaMeta {
  generated_at: string;
  version: string;
  dpd_extract_date: string;
  dpd_source_url: string;
  dpd_license: string;
  critical_list_source_url: string;
  critical_list_checked_at: string;
  counts: {
    total_marketed_human_dins: number;
    total_marketed_rx_human_dins: number;
    indexed_antibiotic_dins: number;
    systemic_j01_dins: number;
    j01_with_pnec: number;
    unique_din_owners: number;
    critical_vulnerable_dins: number;
    leading_zero_dins: number;
    corporate_context_dins?: number;
    literature_pnec_dins?: number;
  };
  transparency_status: {
    del_database_status: string;
    del_checked_at: string;
    npri_antibiotic_count: number;
    npri_note: string;
    carss_2024_retail_rx: number;
  };
}

export type Lang = "en" | "fr";
