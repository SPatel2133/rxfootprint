/**
 * NDC normalisation.
 *
 * FDA assigns 10-digit codes as 4-4-2, 5-3-2 or 5-4-1; billing systems pad them
 * to 11 digits (5-4-2). The index is keyed by product (labeler + product code),
 * so every spelling is reduced to a zero-padded "LLLLL-PPPP" key and the package
 * segment is dropped.
 */

const DASHES = /[\u2010-\u2015\u2212]/g;

function clean(input: string): string {
  return input
    .replace(DASHES, "-")
    .trim()
    .replace(/^ndc\b[\s:#]*/i, "")
    .replace(/^['"]+|['"]+$/g, "")
    .replace(/\s*-\s*/g, "-")
    .trim();
}

const key = (labeler: string, product: string) => `${labeler.padStart(5, "0")}-${product.padStart(4, "0")}`;

const PRODUCT = /^(?:(\d{4})-(\d{4})|(\d{5})-(\d{3,4}))$/; // 4-4, 5-3, 5-4
const PACKAGE = /^(?:(\d{4})-(\d{4})-\d{2}|(\d{5})-(\d{3})-\d{2}|(\d{5})-(\d{4})-\d{1,2})$/; // 4-4-2, 5-3-2, 5-4-1, 5-4-2

/**
 * Product keys an input could refer to; empty when it is not an NDC. Hyphenated
 * codes give exactly one. An undashed 10- or 8-digit code is ambiguous, so every
 * valid split is returned for the caller to check against the index.
 */
export function ndcKeys(input: string): string[] {
  const s = clean(input);

  const dashed = PRODUCT.exec(s) ?? PACKAGE.exec(s);
  if (dashed) {
    const [labeler, product] = dashed.slice(1).filter((part) => part !== undefined);
    return [key(labeler!, product!)];
  }
  if (!/^\d+$/.test(s)) return [];

  switch (s.length) {
    case 11: // 5-4-2
    case 9: // 5-4, package omitted
      return [key(s.slice(0, 5), s.slice(5, 9))];
    case 10: // 5-4-1, 5-3-2, 4-4-2
      return [
        ...new Set([
          key(s.slice(0, 5), s.slice(5, 9)),
          key(s.slice(0, 5), s.slice(5, 8)),
          key(s.slice(0, 4), s.slice(4, 8)),
        ]),
      ];
    case 8: // 4-4 or 5-3, package omitted
      return [...new Set([key(s.slice(0, 4), s.slice(4, 8)), key(s.slice(0, 5), s.slice(5, 8))])];
    default:
      return [];
  }
}

export const isNdc = (input: string): boolean => ndcKeys(input).length > 0;

/** Shaped like a hyphenated NDC, valid or not. Lets a mistyped code be reported instead of skipped. */
export const looksLikeNdc = (input: string): boolean => /^\d{4,6}-\d{1,5}(?:-\d{1,3})?$/.test(clean(input));

/** Digits and dashes only: the start of an NDC the reader is still typing. */
export function isPartialNdc(input: string): boolean {
  const s = clean(input);
  return s.length >= 2 && /^\d[\d-]*$/.test(s);
}

export const cleanNdc = clean;

export const RESTORED_ZERO_NOTE = "Restored leading zero(s) stripped by Excel";

/**
 * Spreadsheets read an 11-digit NDC as a number and drop its leading zeros: one
 * or two for most codes, up to four for the oldest labelers (0009, 0093). Putting
 * them back gives one candidate. It is only a candidate: the index has to hold it.
 */
export const restoredZeroKeys = (input: string): string[] => {
  const s = clean(input);
  return /^[1-9]\d{6,9}$/.test(s) ? ndcKeys(s.padStart(11, "0")) : [];
};

/** A number exported as a decimal ("781261301.0") is still that number. */
const withoutDecimals = (input: string) => clean(input).replace(/^(\d{7,11})\.0+$/, "$1");

/** "6.5862E+10": the spreadsheet kept a few digits and lost the rest. */
export const isScientific = (input: string): boolean => /^\d(?:[.,]\d+)?e\+?\d+$/i.test(clean(input));

/** Shaped like an NDC in any form this page can look up, including one that lost its zeros. */
export const couldBeNdc = (input: string): boolean => {
  const s = withoutDecimals(input);
  return isNdc(s) || looksLikeNdc(s) || restoredZeroKeys(s).length > 0 || isScientific(s);
};

/**
 * Every product a code could mean. More than one is ambiguous, and the caller
 * must not pick. `restored` is set when only the zero-padded reading was found.
 */
export function resolveNdc<T>(input: string, byNdc: ReadonlyMap<string, T>): { hits: T[]; restored: boolean } {
  const s = withoutDecimals(input);
  const find = (keys: string[]) => keys.flatMap((k) => byNdc.get(k) ?? []);
  const direct = find(ndcKeys(s));
  const hits = [...new Set([...direct, ...find(restoredZeroKeys(s))])];
  return { hits, restored: direct.length === 0 && hits.length > 0 };
}
