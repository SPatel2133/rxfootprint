import { describe, expect, it } from "vitest";
import { isNdc, isPartialNdc, looksLikeNdc, ndcKeys } from "../ndc";

describe("ndcKeys", () => {
  it("reduces two- and three-segment codes to the same product", () => {
    expect(ndcKeys("68071-3860")).toEqual(["68071-3860"]);
    expect(ndcKeys("68071-3860-30")).toEqual(["68071-3860"]);
    expect(ndcKeys("68071-3860-3")).toEqual(["68071-3860"]);
  });

  it("pads short labeler and product segments", () => {
    expect(ndcKeys("0093-4155")).toEqual(["00093-4155"]);
    expect(ndcKeys("00093-4155-73")).toEqual(["00093-4155"]);
    expect(ndcKeys("65862-700")).toEqual(ndcKeys("65862-0700-01"));
  });

  it("reads 11-digit billing codes and offers every split of a 10-digit one", () => {
    expect(ndcKeys("00093415573")).toEqual(["00093-4155"]);
    expect(ndcKeys("0093415573")).toContain("00093-4155"); // 4-4-2
    expect(ndcKeys("6586270001")).toContain("65862-0700"); // 5-3-2
    expect(ndcKeys("6807138603")).toContain("68071-3860"); // 5-4-1
  });

  it("tolerates prefixes, quotes, spaces and typographic dashes", () => {
    expect(ndcKeys("NDC 68071-3860-30")).toEqual(["68071-3860"]);
    expect(ndcKeys(" '68071 – 3860 ")).toEqual(["68071-3860"]);
  });

  it("rejects text, bare numbers and malformed codes", () => {
    for (const s of ["", "amoxicillin", "500 mg", "12500", "1-2-3", "68071-38601", "123-4567"]) expect(isNdc(s)).toBe(false);
  });

  it("accepts only segment lengths FDA or billing systems use", () => {
    for (const s of ["0781-2613", "65862-700", "68071-3860", "0781-2613-01", "65862-700-01", "68071-3860-1", "68071-3860-01"]) {
      expect(isNdc(s), s).toBe(true);
    }
    for (const s of ["0781-2613-1", "65862-700-1", "0781-261", "0781-261-01", "068071-3860", "68071-3860-001", "68071-3860-"]) {
      expect(isNdc(s), s).toBe(false);
    }
    expect(looksLikeNdc("0781-2613-1")).toBe(true);
    expect(looksLikeNdc("875-125")).toBe(false);
  });

  it("recognises a code still being typed", () => {
    expect(isPartialNdc("68071-")).toBe(true);
    expect(isPartialNdc("500 mg")).toBe(false);
  });
});
