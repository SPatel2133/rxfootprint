/**
 * Strictly sourced environmental and regulatory context for everyday (non-antibiotic) drugs.
 *
 * Only CC BY 4.0 article text from Wilkinson et al. (2022) PNAS (PMC8872717) is cited here.
 * Dataset S1/S3/S12 per-drug tables are NOT imported because they carry research/teaching-only terms.
 * FASS is linked at most once generally (never scraped or systematically deep-linked).
 */

export const WILKINSON_ARTICLE_URL = "https://pmc.ncbi.nlm.nih.gov/articles/PMC8872717/";
export const EU_WATER_2026_URL = "https://eur-lex.europa.eu/eli/dir/2026/805/oj/eng";
export const EU_WATCHLIST_2025_URL = "https://eur-lex.europa.eu/eli/dec_impl/2025/439/oj/eng";
export const EU_UWWTD_2024_URL = "https://eur-lex.europa.eu/eli/dir/2024/3019/oj/eng";
export const EU_PHARMA_2026_URL = "https://eur-lex.europa.eu/eli/dir/2026/2649/oj/eng";
export const EU_C193_25_NOTE =
  "On 3 September 2026 the Advocate General proposed annulling the 80% producer-pays rule (CJEU Case C-193/25); final judgment pending.";
export const JANUSINFO_URL = "https://janusinfo.se/beslutsstod/lakemedelochmiljo/pharmaceuticalsandenvironment.4.7b57ecc216251fae47487d9a.html";
export const JANUSINFO_QUOTE = "Currently, no data are available regarding environmental risk during the manufacturing phase.";
export const FASS_URL = "https://www.fass.se/";
export const EFPIA_GUIDANCE_URL = "https://efpia.eu/media/677262/technical-guidance.pdf";

export const EVERYDAY_OVERSIGHT_NOTE =
  "We found no independent wastewater certification for this type of drug. That is a gap in oversight, not a finding about this product.";

export const RIVER_CAVEAT =
  "River measurements reflect everyday human use, municipal sewage, and manufacturing combined. They are never attributed to an individual factory.";

export const EU_SURFACE_WATER_CAVEAT =
  "EU surface-water quality standard — not a factory discharge limit or a US rule.";

export type RiverStatus = "found" | "not_detected" | "not_tested";

export interface EuWaterStandard {
  ingredient: string;
  valueUgL: number;
  statusNote: string;
}

export interface WatchListEntry {
  ingredient: string;
  note: string;
}

export interface RiverEntry {
  ingredient: string;
  status: RiverStatus;
  detail: string;
}

const EU_STANDARDS: Record<string, EuWaterStandard> = {
  ibuprofen: {
    ingredient: "ibuprofen",
    valueUgL: 0.14,
    statusNote: "Directive (EU) 2026/805 (in force 11 May 2026; transposition due 22 Dec 2027; good status by 22 Dec 2039).",
  },
  diclofenac: {
    ingredient: "diclofenac",
    valueUgL: 0.04,
    statusNote: "Directive (EU) 2026/805 (in force 11 May 2026; transposition due 22 Dec 2027; good status by 22 Dec 2039).",
  },
  carbamazepine: {
    ingredient: "carbamazepine",
    valueUgL: 2.5,
    statusNote: "Directive (EU) 2026/805 (in force 11 May 2026; transposition due 22 Dec 2027; good status by 22 Dec 2039).",
  },
  estradiol: {
    ingredient: "estradiol",
    valueUgL: 0.00018,
    statusNote: "Directive (EU) 2026/805 (in force 11 May 2026; transposition due 22 Dec 2027; good status by 22 Dec 2039).",
  },
};

const EU_WATCH_LIST: Record<string, WatchListEntry> = {
  metformin: {
    ingredient: "metformin",
    note: "Included on EU Surface Water Watch List under Implementing Decision (EU) 2025/439 (28 Feb 2025).",
  },
  fluoxetine: {
    ingredient: "fluoxetine",
    note: "Included on EU Surface Water Watch List under Implementing Decision (EU) 2025/439 (28 Feb 2025).",
  },
  propranolol: {
    ingredient: "propranolol",
    note: "Included on EU Surface Water Watch List under Implementing Decision (EU) 2025/439 (28 Feb 2025).",
  },
  venlafaxine: {
    ingredient: "venlafaxine",
    note: "Previously listed under Decision (EU) 2022/1307, which was repealed by Decision (EU) 2025/439.",
  },
};

/** Strictly from CC BY 4.0 article text of Wilkinson et al. (2022), PMC8872717. */
const RIVER_DATA: Record<string, RiverEntry> = {
  carbamazepine: {
    ingredient: "carbamazepine",
    status: "found",
    detail: "Tested and detected at 62% of sampled sites across 258 global rivers (PMC8872717 article text).",
  },
  metformin: {
    ingredient: "metformin",
    status: "found",
    detail: "Tested and detected at more than half of sampled sites across 258 global rivers (PMC8872717 article text).",
  },
  fluoxetine: {
    ingredient: "fluoxetine",
    status: "found",
    detail: "Tested and detected at 0.1% of sampled sites across 258 global rivers (PMC8872717 article text).",
  },
  sertraline: {
    ingredient: "sertraline",
    status: "not_detected",
    detail: "Tested and never detected in the Wilkinson et al. (2022) global river survey (PMC8872717 article text).",
  },
  ibuprofen: { ingredient: "ibuprofen", status: "not_tested", detail: "Not tested in the Wilkinson et al. (2022) global river survey." },
  diclofenac: { ingredient: "diclofenac", status: "not_tested", detail: "Not tested in the Wilkinson et al. (2022) global river survey." },
  atorvastatin: { ingredient: "atorvastatin", status: "not_tested", detail: "Not tested in the Wilkinson et al. (2022) global river survey." },
  lisinopril: { ingredient: "lisinopril", status: "not_tested", detail: "Not tested in the Wilkinson et al. (2022) global river survey." },
  losartan: { ingredient: "losartan", status: "not_tested", detail: "Not tested in the Wilkinson et al. (2022) global river survey." },
  metoprolol: { ingredient: "metoprolol", status: "not_tested", detail: "Not tested in the Wilkinson et al. (2022) global river survey." },
  amlodipine: { ingredient: "amlodipine", status: "not_tested", detail: "Not tested in the Wilkinson et al. (2022) global river survey." },
  omeprazole: { ingredient: "omeprazole", status: "not_tested", detail: "Not tested in the Wilkinson et al. (2022) global river survey." },
  estradiol: { ingredient: "estradiol", status: "not_tested", detail: "Not tested in the Wilkinson et al. (2022) global river survey." },
};

export interface EverydayDrugContext {
  leadIngredient: string;
  euStandards: EuWaterStandard[];
  watchList: WatchListEntry[];
  river: RiverEntry;
  janusinfoUrl: string;
}

const saltTail = /\b(hydrochloride|hcl|hydrobromide|sodium|potassium|calcium|magnesium|tartrate|succinate|maleate|mesylate|besylate|fumarate|acetate|citrate|phosphate|sulfate|sulphate|dihydrate|monohydrate|trihydrate|hydrate|hemihydrate|er|xr|sr|dr)\b/g;

function normalizeIngredient(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z\s-]/g, " ").replace(saltTail, " ").replace(/\s+/g, " ").trim();
}

export function everydayContextFor(genericName: string): EverydayDrugContext {
  const parts = genericName.toLowerCase().split(/\s*(?:,|\/|\band\b)\s*/).map(normalizeIngredient).filter(Boolean);
  const tokens = parts.flatMap((p) => [p, ...p.split(/\s+/)]);
  const uniq = [...new Set(tokens)];
  const euStandards = uniq.flatMap((t) => (Object.hasOwn(EU_STANDARDS, t) ? [EU_STANDARDS[t]!] : []));
  const watchList = uniq.flatMap((t) => (Object.hasOwn(EU_WATCH_LIST, t) ? [EU_WATCH_LIST[t]!] : []));
  const foundRiver = uniq.map((t) => (Object.hasOwn(RIVER_DATA, t) ? RIVER_DATA[t]! : null)).find((r) => r !== null);
  const lead = parts[0] ?? genericName.trim().toLowerCase();
  const letter = (lead[0] ?? "a").toUpperCase();
  const janusinfoUrl = /^[A-Z]$/.test(letter) ? `${JANUSINFO_URL}?letter=${letter}` : JANUSINFO_URL;
  return {
    leadIngredient: lead,
    euStandards,
    watchList,
    river: foundRiver ?? {
      ingredient: lead,
      status: "not_tested",
      detail: "Not listed in the Wilkinson et al. (2022) CC BY 4.0 article summary cited here.",
    },
    janusinfoUrl,
  };
}
