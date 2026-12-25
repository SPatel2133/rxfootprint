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
