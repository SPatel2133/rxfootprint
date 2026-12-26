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
      for (const bad of [null, "text", 3, ["meta", "factories", "spl_evidence"].includes(n) ? [] : {}]) {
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

  it("accepts older records with no v3 field, and names a broken label record", () => {
    const older = { fei: "7", tier: "epa_flagged", ndc_count: 1, antibiotic_ndc_count: 0, evidence: [], epa_echo: { fac_name: "PLANT" } };
    expect(() => validateDataset("factories", { "7": older })).not.toThrow();
    expect(() => validateDataset("factories", { "7": { ...older, epa_echo: { fac_name: "PLANT", dmr_summary: { permits_checked: [] } } } })).toThrow('"epa_echo"');
    expect(validateDataset("spl_evidence", {})).toEqual({});
    expect(() => validateDataset("spl_evidence", { "1111-1111": { ndc: "1111-1111" } })).toThrow('label 1111-1111 has a missing or invalid "direct_declarations"');
  });

  it("tolerates a missing registrant name", () => {
    const d = drug({ ndc: "1111-1111", best_tier: "undisclosed", factories: [{ ...site({ fei: "1", tier: "undisclosed" }), name: null as unknown as string }] });
    expect(() => validateDataset("search_index", [d])).not.toThrow();
  });
});

it("accepts certificate dates, their absence and an unknown status, but not a date that is not text", () => {
  const load = (o: object) => () =>
    validateDataset("factories", { "1": { fei: "1", name: "A", tier: "undisclosed", ndc_count: 1, antibiotic_ndc_count: 0, evidence: [], bsi_amr: { certificates: [{ number: "KM 1", scope: "", ...o }] } } });
  for (const ok of [{}, { valid_until: null, days_until_expiry: null }, { valid_until: "2027-01-09", lifecycle_status: "suspended", days_until_expiry: 15 }]) expect(load(ok)).not.toThrow();
  expect(load({ valid_until: 20270109 })).toThrow(/bsi_amr/);
});

it("reads the newer fields, their absence and null, and refuses the wrong type", () => {
  const good = drug({ ndc: "1111-1111", best_tier: "undisclosed" });
  const index = (o: object) => () => validateDataset("search_index", [{ ...good, ...o }]);
  for (const ok of [{}, { ob_group_id: null, brand_name: null, medicaid_rx_2025: null, medicaid_spend_2025: null }, { ob_group_id: "A|B|C|AB", medicaid_rx_2025: 12 }, { factories: [], site_link_status: "unlinked_fda_listed" }]) expect(index(ok)).not.toThrow();
  // Newer builds leave a false flag out of each site link.
  expect(index({ factories: [{ fei: "1", name: "A", country: "IN", city: null, region: null, linkage_method: "x", tier: "undisclosed" }] })).not.toThrow();
  expect(index({ ob_group_id: 7 })).toThrow('"ob_group_id"');
  expect(index({ medicaid_rx_2025: "12" })).toThrow('"medicaid_rx_2025"');
  const factory = (o: object) => () => validateDataset("factories", { "1": { fei: "1", name: "A", tier: "undisclosed", ndc_count: 1, antibiotic_ndc_count: 0, evidence: [], ...o } });
  const order = { case_id: "1", authority: "NGT", order_date: "2021-01-05", finding_summary: "x", penalty_inr_lakh: null };
  for (const ok of [{ regulatory_orders: [] }, { regulatory_orders: [order], wastewater_destination: { type: "unknown" } }, { regulatory_orders: null }]) expect(factory(ok)).not.toThrow();
  expect(factory({ regulatory_orders: [{ ...order, case_id: null }] })).toThrow('"regulatory_orders"');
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

  it("treats a missing label file as empty, without probing the others or raising the fixture banner", async () => {
    const fetched = vi.fn(async (_url: string) => new Response("Not found", { status: 404 }));
    vi.stubGlobal("fetch", fetched);
    await expect(loadDataset("spl_evidence")).resolves.toEqual({ value: {}, fallback: false });
    expect(fetched.mock.calls.map(([u]) => u)).toEqual(["/data/spl_evidence.json"]);
  });
});
