import { afterEach, describe, expect, it, vi } from "vitest";
import { loadDataset } from "../data";
import { validateDataset, type DatasetName } from "../datasets";
import { FALLBACK } from "../fallbackData";
import { drug, site } from "./fixtures";

const NAMES = Object.keys(FALLBACK) as DatasetName[];

describe("validateDataset", () => {
  it("accepts the fixture for every dataset", () => {
    for (const n of NAMES) expect(validateDataset(n, FALLBACK[n])).toBe(FALLBACK[n]);
  });

  it("rejects the wrong container with a readable message", () => {
    for (const n of NAMES) {
      for (const bad of [null, "text", 3, n === "meta" || n === "factories" ? [] : {}]) {
        expect(() => validateDataset(n, bad), `${n} ${JSON.stringify(bad)}`).toThrow(`/data/${n}.json is not in the expected format`);
      }
    }
  });

  it("names the record and field at fault", () => {
    const good = drug({ ndc: "1111-1111", best_tier: "undisclosed" });
    const second = (bad: object) => () => validateDataset("search_index", [good, { ...good, ...bad }]);
    expect(second({ factories: null })).toThrow('record 2 has a missing or invalid "factories"');
    expect(second({ factories: [{ ...good.factories[0], tier: "great" }] })).toThrow('"factories"');
    expect(second({ best_tier: "great" })).toThrow('"best_tier"');
    expect(second({ ndc: undefined })).toThrow('"ndc"');
    expect(() => validateDataset("search_index", [null])).toThrow("record 1 is not a record");
    expect(() => validateDataset("factories", { "7": { fei: "7", tier: "undisclosed" } })).toThrow('factory 7 has a missing or invalid "ndc_count"');
  });

  it("tolerates a missing registrant name", () => {
    const d = drug({ ndc: "1111-1111", best_tier: "undisclosed", factories: [{ ...site({ fei: "1", tier: "undisclosed" }), name: null as unknown as string }] });
    expect(() => validateDataset("search_index", [d])).not.toThrow();
  });
});

describe("loadDataset", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("fails cleanly on a bad payload, then succeeds on retry", async () => {
    const responses = [new Response("<html>"), Response.json({ drugs: [] }), Response.json([])];
    vi.stubGlobal("fetch", vi.fn(async () => responses.shift()!));
    await expect(loadDataset("search_index")).rejects.toThrow("/data/search_index.json is not valid JSON");
    await expect(loadDataset("search_index")).rejects.toThrow("expected a list");
    await expect(loadDataset("search_index")).resolves.toEqual({ value: [], fallback: false });
  });
});
