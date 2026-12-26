import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BsiCell, ChannelCell, Dossier } from "@/components/Leaderboard";
import { validateDataset } from "../datasets";
import { bsiHeadline, companyCertificates, discloses, disclosureLabel, disclosureRank, formatGap, publicNote, sortCompanies } from "../leaderboard";
import type { AmrDisclosure, Company } from "../types";

const company = (slug: string, disclosure_gap_pct: number | null, amr: AmrDisclosure | null = "none"): Company => ({
  slug, name: slug, hq_country: "GB", total_ndcs: 1, antibiotic_ndcs: 0, total_factories: 1, bsi_certified_factories: 0, hotspot_factories: 0,
  epa_flagged_factories: 0, who_pqp_products: 0, amria_member: false, amr_benchmark_disclosure: amr, amr_benchmark_summary: null,
  amr_benchmark_url: null, disclosure_gap_pct, sample_antibiotics: [],
});

describe("ranking", () => {
  const of = (slug: string, reporting_channel: Company["reporting_channel"], linked = 0, held: number | null = 0): Company => ({
    ...company(slug, 100), reporting_channel, bsi_certified_factories: linked, bsi_company_certificate_count: held, bsi_company_has_certified_sites: held !== 0,
  });

  it("orders by who can read the results, then certificates at US-linked sites, then worldwide, then name", () => {
    const list = [
      of("silent", "none_found", 0, 40), of("old", "historical_only"), of("confidential", "benchmark_only", 3), of("partly b", "partial_public", 1, 3), of("partly a", "partial_public", 1, 3),
      of("partly linked", "partial_public", 2, 2), of("partly held", "partial_public", 1, 19), of("open", "public"),
    ];
    const names = (desc = true) => sortCompanies(list, "disclosure", desc).map((c) => c.name);
    expect(names()).toEqual(["open", "partly linked", "partly held", "partly a", "partly b", "confidential", "old", "silent"]);
    expect(names(false)).toEqual(names().reverse());
    expect(sortCompanies(list, "bsi_certified_factories").map((c) => c.name)[0]).toBe("confidential");
    expect(list[0]!.slug).toBe("silent"); // the loaded dataset is shared, so sorting must not reorder it
  });

  it("ranks the reviewed companies without a tie for first, and never puts a closed one above an open one", () => {
    const real = validateDataset("companies", JSON.parse(readFileSync("public/data/companies.json", "utf8")));
    const ranks = sortCompanies(real).map(disclosureRank);
    expect(ranks).toEqual(ranks.toSorted((a, b) => a - b));
    expect(new Set(ranks).size).toBeGreaterThan(2);
  });

  it("copes with an older build that has no channel", () => {
    expect(sortCompanies([company("x", 1, "none"), company("y", 1, "partial")]).map((c) => c.slug)).toEqual(["y", "x"]);
    for (const c of [company("x", 1, "none"), of("y", "public")]) expect(renderToStaticMarkup(createElement(ChannelCell, { c }))).not.toMatch(/undefined|null/);
  });

  it("shows N/A for a share that does not apply", () => {
    expect(formatGap(null)).toBe("N/A");
    expect(formatGap(0)).toBe("0%");
  });

  it("leaves a reviewer's remarks about the source out of what readers see", () => {
    expect(publicNote("Public own-site results. The report card limits supplier results to the Benchmark, despite broader wording in the overview. Both reached 100% in receiving waters."))
      .toBe("Public own-site results. Both reached 100% in receiving waters.");
    expect(publicNote(null)).toBeNull();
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
  expect(html).toContain('data-cause="boom"');
  expect(html.replace(/<[^>]+>/g, "")).not.toMatch(/boom|pipeline/);
  expect(html).toContain("Could not load the dataset. Check your connection and try again.");
  expect(html).toContain("Try again");
  expect(html).not.toContain("Loading sites");
});
