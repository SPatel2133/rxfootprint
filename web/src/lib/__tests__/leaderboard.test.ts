import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BsiCell, Dossier, GapCell } from "@/components/Leaderboard";
import { bsiHeadline, companyCell, companyCertificates, discloses, disclosureLabel, formatGap, sortCompanies } from "../leaderboard";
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

describe("certificates held worldwide", () => {
  const gsk = { ...company("GSK", null), bsi_company_has_certified_sites: true, bsi_company_certificate_count: 6, bsi_company_sites_note: "Worthing and Irvine, UK." };
  const viatris = { ...company("Viatris", 100), bsi_certified_factories: 1, bsi_company_certificate_count: 2 };
  const lupin = { ...company("Lupin", 100), bsi_company_has_certified_sites: false, bsi_company_certificate_count: 0 };
  const dossier = (c: Company) => renderToStaticMarkup(createElement(Dossier, { c, sites: [], factories: { status: "loading" }, onRetry: () => {} }));

  it("separates US-linked sites from certificates held elsewhere", () => {
    const { lead, rest } = bsiHeadline([gsk, viatris, lupin]);
    expect(lead).toBe("1 of 3 companies has a US-linked site in our reviewed BSI set.");
    expect(rest).toBe("1 more holds BSI certificates, but at no site we link to it: GSK.");
    const cell = renderToStaticMarkup(createElement(BsiCell, { c: gsk }));
    expect(cell).toContain("0 of 1");
    expect(cell).toContain("6 certificates worldwide");
    const html = dossier(gsk);
    for (const s of ["Worthing and Irvine, UK.", "No US-linked site of this company is in our reviewed BSI set. That set is not a complete list."]) expect(html).toContain(s);
  });

  it("states the count itself when the build gives no note, and links the directory when it can", () => {
    expect(dossier({ ...gsk, bsi_company_sites_note: null })).toContain("lists 6 certificates for this company worldwide");
    expect(dossier({ ...gsk, bsi_company_source: { source_name: "BSI product directory", source_url: "https://bsi.example" } })).toContain('href="https://bsi.example"');
  });

  it("reads older builds without the fields, and never calls a company uncertified", () => {
    const old = company("x", 100);
    expect(companyCertificates(old)).toBeNull();
    expect(renderToStaticMarkup(createElement(BsiCell, { c: old }))).not.toMatch(/worldwide/);
    expect(bsiHeadline([old]).rest).toContain("not a complete list");
    for (const c of [old, gsk, viatris, lupin]) expect(`${Object.values(bsiHeadline([c])).join(" ")} ${dossier(c)}`).not.toMatch(/no certification|uncertified|not certified|undefined|null|NaN/i);
  });

  it("copes with a count that is missing, or at odds with the flag", () => {
    const of = (o: Partial<Company>) => companyCertificates({ ...company("x", 1), ...o });
    expect(of({ bsi_company_has_certified_sites: true })).toEqual({ count: null, note: null });
    expect(of({ bsi_company_has_certified_sites: true, bsi_company_certificate_count: 0 })).toEqual({ count: null, note: null });
    expect(of({ bsi_company_certificate_count: 3 })).toEqual({ count: 3, note: null });
    expect(of({ bsi_company_certificate_count: "3" as unknown as number })).toBeNull();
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
