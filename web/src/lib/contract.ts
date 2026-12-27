import { isoDay } from "./format";
import { wordTable } from "./lookup";

/** What a group purchasing contract says about one line of a list. Every part is optional, and all of it stays in the browser. */
export interface ContractTerms {
  contractNumber?: string;
  awardTier?: string;
  /** ISO date. */
  contractExpiry?: string;
  /** The expiry as written, set only when it could not be read as one date. */
  badExpiry?: string;
  /** As written. It is shown and exported, never compared or added up. */
  unitPrice?: string;
  unitOfMeasure?: string;
}

/** The optional columns, under the names a CSV would use. */
export const CONTRACT_COLUMNS = ["contract_number", "award_tier", "contract_expiry", "unit_price", "unit_of_measure"] as const;
export type ContractColumn = (typeof CONTRACT_COLUMNS)[number];

export const CONTRACT_LABEL: Record<ContractColumn, string> = {
  contract_number: "Contract number",
  award_tier: "Award tier",
  contract_expiry: "Contract expiry",
  unit_price: "Unit price",
  unit_of_measure: "Unit of measure",
};

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

/**
 * Reads the date forms US exports use, and the day number Excel leaves when a
 * column loses its format. Null for anything else: a wrong renewal date is
 * worse than none.
 */
export function parseContractDate(cell: string): string | null {
  const s = cell.trim().replace(/[ T]\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:\s*[ap]m)?Z?$/i, "");
  const make = (y: number, m: number, d: number) => {
    const year = y < 100 ? 2000 + y : y;
    const date = new Date(Date.UTC(year, m - 1, d));
    return year >= 1990 && year <= 2100 && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date.toISOString().slice(0, 10) : null;
  };
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) return make(+m[1]!, +m[2]!, +m[3]!);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(s);
  if (m) return make(+m[3]!, +m[1]!, +m[2]!);
  m = /^(\d{1,2})[-\s]([a-z]{3})[a-z]*\.?[-\s,]+(\d{4}|\d{2})$/i.exec(s);
  if (m) return make(+m[3]!, MONTHS.indexOf(m[2]!.toLowerCase()) + 1, +m[1]!);
  m = /^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/i.exec(s);
  if (m) return make(+m[3]!, MONTHS.indexOf(m[1]!.toLowerCase()) + 1, +m[2]!);
  // Excel counts days from 30 December 1899. 36526 is the year 2000.
  if (/^\d{5}(?:\.0+)?$/.test(s) && Number(s) >= 36526) return new Date(Date.UTC(1899, 11, 30) + Number.parseInt(s, 10) * 86_400_000).toISOString().slice(0, 10);
  return null;
}

/** How long before it ends a contract counts as up for renewal. */
export const RENEWAL_WINDOW_DAYS = 180;
export const RENEWAL_TAG = `Renewal window (<${RENEWAL_WINDOW_DAYS} days)`;

export type RenewalStatus = "renewal_window" | "expired" | "later";

/** Null when the list gives no readable date. `today` is an ISO date. */
export function renewalStatus(expiry: string | null | undefined, today = isoDay()): RenewalStatus | null {
  const days = (Date.parse(expiry ?? "") - Date.parse(today)) / 86_400_000;
  if (Number.isNaN(days)) return null;
  return days < 0 ? "expired" : days < RENEWAL_WINDOW_DAYS ? "renewal_window" : "later";
}

const UNIT_NAMES = wordTable({
  ea: "each", each: "each", vl: "vial", vial: "vial", btl: "bottle", bt: "bottle", bo: "bottle", bottle: "bottle", ctn: "carton", ct: "carton", carton: "carton", cs: "case", ca: "case", case: "case",
  bx: "box", box: "box", boxe: "box", bg: "bag", bag: "bag", pk: "pack", pkg: "pack", package: "pack", pack: "pack", tab: "tablet", tablet: "tablet", cap: "capsule", capsule: "capsule",
  syr: "syringe", syringe: "syringe", amp: "ampule", ampul: "ampule", ampule: "ampule", ampoule: "ampule",
});

/** "EA", "Each" and "each" are one unit. Null when the cell is blank. */
export function unitName(written: string | null | undefined): string | null {
  const s = (written ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return s ? (UNIT_NAMES[s] ?? UNIT_NAMES[s.replace(/s$/, "")] ?? s) : null;
}

export const UNSTATED_UNIT = "not stated";

/** The different units behind a list's quantities. Fewer than two means they can be added up. */
export function unitsInUse(lines: { units: number | null; unitOfMeasure?: string }[]): string[] {
  const counted = lines.filter((l) => l.units !== null);
  if (!counted.some((l) => unitName(l.unitOfMeasure))) return [];
  return [...new Set(counted.map((l) => unitName(l.unitOfMeasure) ?? UNSTATED_UNIT))].sort();
}
