import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Dossier, GapCell } from "@/components/Leaderboard";
import { companyCell, discloses, disclosureLabel, formatGap, sortCompanies } from "../leaderboard";
import type { AmrDisclosure, Company } from "../types";

const company = (slug: string, disclosure_gap_pct: number | null, amr: AmrDisclosure | null = "none"): Company => ({
  slug, name: slug, hq_country: "GB", total_ndcs: 1, antibiotic_ndcs: 0, total_factories: 1, bsi_certified_factories: 0, hotspot_factories: 0,
  epa_flagged_factories: 0, who_pqp_products: 0, amria_member: false, amr_benchmark_disclosure: amr, amr_benchmark_summary: null,
  amr_benchmark_url: null, disclosure_gap_pct, sample_antibiotics: [],
});

describe("BSI certification gap", () => {
  it("shows N/A and no bar when there is no value", () => {
    expect(formatGap(null)).toBe("N/A");
    expect(companyCell(company("gsk", null), "disclosure_gap_pct")).toBe("N/A");
    const html = renderToStaticMarkup(createElement(GapCell, { pct: null }));
    expect(html).toContain("N/A");
    expect(html).not.toMatch(/null|width/);
  });

  it("keeps zero a real value", () => {
    expect(formatGap(0)).toBe("0%");
    expect(renderToStaticMarkup(createElement(GapCell, { pct: 0 }))).toContain("width:0%");
  });

  it("sorts companies without a value last in both directions", () => {
    const list = [company("gsk", null), company("a", 0), company("b", 100), company("none", null), company("c", 61.7)];
    const order = (desc: boolean) => sortCompanies(list, "disclosure_gap_pct", desc).map((c) => c.slug);
    expect(order(true)).toEqual(["b", "c", "a", "gsk", "none"]);
    expect(order(false)).toEqual(["a", "c", "b", "gsk", "none"]);
    expect(list[0]!.slug).toBe("gsk"); // the loaded dataset is shared, so sorting must not reorder it
  });
});

it("counts only full and partial as verified disclosure", () => {
  const statuses: (AmrDisclosure | null)[] = ["full", "partial", "none", "undisclosed", "unverified", "historical_only", null];
  expect(statuses.filter((s) => discloses(company("x", 1, s)))).toEqual(["full", "partial"]);
  expect(discloses(company("x", 1, "something_new" as AmrDisclosure))).toBe(false);
  expect(disclosureLabel(company("x", 1, "historical_only"))).toBe("Historical only");
  expect(disclosureLabel(company("x", 1, "unverified"))).toBe("Unverified");
});

it("shows a factory-load failure with a retry instead of loading forever", () => {
  const html = renderToStaticMarkup(
    createElement(Dossier, { c: company("x", 1), sites: null, factories: { status: "error", message: "boom" }, onRetry: () => {} }),
  );
  expect(html).toContain("boom");
  expect(html).toContain("Try again");
  expect(html).not.toContain("Loading sites");
});
