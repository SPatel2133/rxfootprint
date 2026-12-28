import { readFileSync } from "node:fs";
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

  it("accepts an FDA-only meta file, where no site is placed by post code or city, and rejects one that leaves the zero out", () => {
    const by_precision = { facility_reported: 1, postal_or_city: 0, street: 1, unlocated: 1 };
    const geo_summary = { total_factories: 3, mapped_count: 2, unlocated_count: 1, by_precision, by_source: { epa_echo: 1, us_census: 1 }, stale_count: 0, missing_count: 0, method_error_km: {}, source_error_km: {} };
    const meta = { ...FALLBACK.meta, build_mode: "fda_only", geo_summary };
    expect(validateDataset("meta", meta)).toBe(meta);
    const { postal_or_city: _, ...three } = by_precision;
    expect(() => validateDataset("meta", { ...meta, geo_summary: { ...geo_summary, by_precision: three } })).toThrow('"geo_summary"');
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

describe("communities.json", () => {
  const study = { citation: "A", finding: "B", url: "https://example.org/a", basis_reviewed: "abstract", measured_ng_l: null };
  const good = {
    id: "a", name: "A", region: "R", country: "US", lat: 1, lng: 2, coord_basis: "Approximate area marker", evidence_kind: "mixed_watershed", feis: ["1"],
    factory_count: 1, ndc_count: 1, antibiotic_ndc_count: 0, key_contaminants: [], summary: "S", studies: [study],
  };
  const load = (o: object) => () => validateDataset("communities", [{ ...good, ...o }]);

  it("accepts the published file, an empty one and a place with no point", () => {
    expect(validateDataset("communities", JSON.parse(readFileSync("public/data/communities.json", "utf8")))).toHaveLength(32);
    expect(validateDataset("communities", [])).toEqual([]);
    for (const ok of [{}, { lat: null, lng: null, coord_basis: null }, { lat: 0, lng: 0 }, { studies: [], epa_echo_count: 0 }]) expect(load(ok), JSON.stringify(ok)).not.toThrow();
  });

  it("refuses half a point, and a point that does not say what it stands for", () => {
    for (const [bad, field] of [
      [{ lat: null }, "lat"], [{ lng: null }, "lng"], [{ lat: 91 }, "lat"], [{ lng: "2" }, "lng"], [{ lat: undefined }, "lat"],
      [{ coord_basis: null }, "coord_basis"], [{ coord_basis: "" }, "coord_basis"], [{ coord_basis: undefined }, "coord_basis"], [{ lat: null, lng: null }, "coord_basis"],
    ] as const) expect(load(bad), JSON.stringify(bad)).toThrow(`record 1 has a missing or invalid "${field}"`);
  });

  it("refuses two records with one ID, wherever they stand", () => {
    const load = (...ids: string[]) => () => validateDataset("communities", ids.map((id) => ({ ...good, id })));
    expect(load("a", "b", "A", "constructor")).not.toThrow();
    expect(load("a", "a")).toThrow('/data/communities.json is not in the expected format (record 2 has the same "id" as record 1: "a")');
    expect(load("x", "a", "y", "a")).toThrow('record 4 has the same "id" as record 2: "a"');
  });

  it("names any other field at fault", () => {
    for (const [field, bad] of [["id", ""], ["evidence_kind", "constructor"], ["evidence_kind", "affected"], ["feis", [1]], ["feis", null], ["factory_count", 1.5], ["ndc_count", -1], ["key_contaminants", null], ["summary", null], ["wilkinson_rank", "1"]] as const) {
      expect(load({ [field]: bad }), `${field} ${JSON.stringify(bad)}`).toThrow(`"${field}"`);
    }
    for (const bad of [{ url: "http://example.org" }, { url: "javascript:alert(1)" }, { data_url: "http://example.org" }, { basis_reviewed: "title" }, { basis_reviewed: undefined }, { measured_ng_l: "5" }, { citation: "" }]) {
      expect(load({ studies: [{ ...study, ...bad }] }), JSON.stringify(bad)).toThrow('"studies"');
    }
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

  it("treats a missing label file as empty, without probing the others or raising the fixture banner", async () => {
    const fetched = vi.fn(async (_url: string) => new Response("Not found", { status: 404 }));
    vi.stubGlobal("fetch", fetched);
    await expect(loadDataset("spl_evidence")).resolves.toEqual({ value: {}, fallback: false });
    expect(fetched.mock.calls.map(([u]) => u)).toEqual(["/data/spl_evidence.json"]);
  });

  it("treats missing community records as an older build, without the fixture banner", async () => {
    const fetched = vi.fn(async (_url: string) => new Response("Not found", { status: 404 }));
    vi.stubGlobal("fetch", fetched);
    await expect(loadDataset("communities")).resolves.toEqual({ value: [], fallback: false });
    expect(fetched.mock.calls.map(([u]) => u)).toEqual(["/data/communities.json"]);
  });
});
