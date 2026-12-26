/**
 * Reads Canadian product numbers. Nothing here calls the US NDC code, and nothing
 * there calls this: a DIN and an undashed 8-digit NDC look the same. 02450860 is
 * a quetiapine DIN in Canada and metronidazole (0245-0860) in the US.
 */

/** Whether the Canadian index holds a DIN. A Set or a Map keyed by DIN both fit. */
export interface DinIndex {
  has(din: string): boolean;
}

export type DinReading =
  | {
      kind: "din";
      din: string;
      /** Zeros were added back and the index holds the result, so they were really missing. */
      restoredLeadingZeros: boolean;
      /** Zeros were added back, whether or not the index holds the result. */
      padded: boolean;
      /** Written with a dash where a US NDC has one. */
      ndcShaped: boolean;
    }
  /** Natural Product Number or DIN-HM, both numbered from 80000000. */
  | { kind: "npn"; number: string }
  /** Product Identification Number, given by a drug plan and not by Health Canada. */
  | { kind: "pin"; number: string }
  /** `usNdc` is set when the number is written the way a US NDC is. */
  | { kind: "invalid"; reason: string; usNdc?: string };

export const RESTORED_DIN_NOTE = "Restored leading zero(s) stripped by Excel";
export const NDC_SHAPE_NOTE = "This number is dashed like a US NDC. We read it as a DIN, so check that it is one";

export const US_NDC_REASON = "This looks like a US NDC, not a DIN. A DIN has eight digits and no dashes.";

export const NPN_NOTE = "This is a Natural Product Number (NPN) or DIN-HM, not a DIN. Natural and homeopathic products are outside this index.";
export const PIN_NOTE = "This is a Product Identification Number (PIN), which a drug plan assigns for its own claims. Health Canada does not issue it. Find the product’s DIN on its label.";

const DASHES = /[\u2010-\u2015\u2212]/g;

const clean = (input: string): string =>
  input
    .normalize("NFKC")
    .replace(DASHES, "-")
    .trim()
    .replace(/^['"=]+|['"]+$/g, "")
    .trim();

const PREFIX = /^#?\s*(?:(din[\s-]*hm|din|npn|pin)(?![a-z])[\s.:#-]*)?/i;

/**
 * A US NDC by its dashes: labeler, product and, sometimes, package. "8001-2345"
 * is the exception. It is a Natural Product Number, and no four-digit US labeler
 * code starts with 80.
 */
const US_NDC = /^(?:(?!80)\d{4}|\d{5})-\d{3,4}(?:-\d{1,2})?$/;

/** The NDC in a search, or null. Read before any dash is dropped, or 0781-1852 would become DIN 07811852. */
export function usNdcIn(input: string): string | null {
  const text = clean(clean(input).replace(/^ndc\b[\s:#]*/i, "")).replace(/\s*-\s*/g, "-");
  return US_NDC.test(text) ? text : null;
}

/** An eight-digit DIN, or one that lost its first zero, typed where a US drug was expected. Null for a number with dashes, which is an NDC. */
export function canadianDinIn(input: string): string | null {
  const body = clean(input).replace(PREFIX, "").replace(/\s+/g, "");
  if (!/^\d{7,8}$/.test(body)) return null;
  const reading = normalizeDin(body);
  return reading.kind === "din" ? reading.din : null;
}

/** Any number with a wrong digit count must fail here, because padding or cutting it could name another drug. */
export function normalizeDin(input: string, index?: DinIndex | null): DinReading {
  const text = clean(input);
  const label = PREFIX.exec(text)?.[1]?.toLowerCase().replace(/[\s-]/g, "");
  const body = clean(text.replace(PREFIX, ""));

  if (/^\d(?:[.,]\d+)?e\+?\d+$/i.test(body)) {
    return { kind: "invalid", reason: "The spreadsheet saved this DIN in scientific notation and lost digits. Format the column as text, then export it again." };
  }
  // Excel exports: "2292270.0" and "2,292,270".
  const plain = body.replace(/^(\d+)\.0+$/, "$1").replace(/^\d{1,3}(?:,\d{3})+$/, (n) => n.replaceAll(",", ""));
  // A reader who writes "DIN 0229-2270" has said which it is. Nobody else has, and dropping the dash would name another drug.
  const usNdc = usNdcIn(plain);
  if (usNdc && (!label || plain.split("-").length > 2)) return { kind: "invalid", reason: US_NDC_REASON, usNdc };
  if (!/^\d[\d\s-]*$/.test(plain) || /[\s-]$/.test(plain)) return { kind: "invalid", reason: "Not a valid DIN. A DIN has eight digits." };
  const digits = plain.replace(/[\s-]/g, "");
  const split = digits !== plain;

  if (digits.length > 8) return { kind: "invalid", reason: `Not a valid DIN. It has ${digits.length} digits, and a DIN has eight.` };
  if (label === "npn" || label === "dinhm") {
    return digits.length === 8 ? { kind: "npn", number: digits } : { kind: "invalid", reason: "Not a valid NPN. An NPN has eight digits." };
  }
  // Only a bare number is one that Excel can have shortened.
  if (digits.length < 5 || (digits.length < 8 && split)) return { kind: "invalid", reason: `Not a valid DIN. It has ${digits.length} digits, and a DIN has eight.` };
  const full = digits.padStart(8, "0");
  if (label === "pin") return { kind: "pin", number: full };

  const known = index?.has(full) ?? false;
  if (!known) {
    if (digits.length === 8 && digits.startsWith("80")) return { kind: "npn", number: digits };
    if (full.startsWith("09")) return { kind: "pin", number: full };
  }
  const padded = digits.length < 8;
  return { kind: "din", din: full, padded, restoredLeadingZeros: padded && known, ndcShaped: /^(?:\d{4}-\d{4}|\d{5}-\d{3})$/.test(plain) };
}

/** Shaped like a DIN, NPN or PIN. Used to tell which column of a list holds the numbers. */
export const couldBeDin = (input: string): boolean => normalizeDin(input).kind !== "invalid";
