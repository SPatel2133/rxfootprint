import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SupplySafeguard } from "@/components/Evidence";
import { ChannelCell, Dossier } from "@/components/Leaderboard";
import { Methodology } from "@/components/Methodology";
import { OpenData } from "@/components/OpenData";
import { validateDataset, type DatasetName } from "../datasets";
import { COMPANY_FILTERS, companyRegistrations, isRegistered, registrationText, siteRegistrations } from "../leaderboard";
import { licenseTerms } from "../licensing";
import type { Factory } from "../types";
import { drug } from "./fixtures";

const read = <K extends DatasetName>(n: K) => validateDataset(n, JSON.parse(readFileSync(`public/data/${n}.json`, "utf8")));
const companies = read("companies");
const factories = read("factories");
const meta = read("meta");
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const sitesOf = (slug: string) => Object.values(factories).filter((f) => f.company_slug === slug);

describe("the company list", () => {
  it("gives confidential Benchmark reporting its own name, apart from no report at all", () => {
    expect(COMPANY_FILTERS.map((f) => f.label)).toEqual(expect.arrayContaining(["Benchmark-reported (confidential)", "General ESG only", "No public or Benchmark report"]));
    const sun = companies.find((c) => c.slug === "sun-pharma")!;
    const holds = (id: string) => COMPANY_FILTERS.find((f) => f.id === id)!.test(sun);
    expect([holds("benchmark_confidential"), holds("no_report"), holds("disclosing")]).toEqual([true, false, false]);
    expect(text(renderToStaticMarkup(createElement(ChannelCell, { c: sun })))).toContain("Benchmark-reported (confidential)");
    // Every company falls under exactly one reporting filter.
    for (const c of companies) expect(COMPANY_FILTERS.filter((f) => !["all", "hotspot"].includes(f.id) && f.test(c)).length, c.name).toBe(1);
  });

  it("calls nobody silent, anywhere in the app", () => {
    const files = ["src/components", "src/lib", "src/app"].flatMap((dir) => readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !f.includes("__tests__")).map((f) => `${dir}/${f}`));
    expect(files.length).toBeGreaterThan(60);
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(/\bsilent\b|Vizient|\bor Premier\b|Premier,? Inc/i);
  });

  it("says how many of a company's linked sites FDA registers today", () => {
    const teva = sitesOf("teva");
    const counts = siteRegistrations(teva);
    expect(counts.total).toBe(teva.length);
    expect(counts.active).toBeGreaterThan(0);
    expect(counts.active).toBeLessThan(counts.total);
    const page = text(renderToStaticMarkup(createElement(Dossier, { c: companies.find((c) => c.slug === "teva")!, sites: teva, factories: { status: "ready", data: factories, fallback: false }, onRetry: () => {} })));
    expect(page).toContain(`${counts.active} of ${counts.total} linked sites currently FDA-registered`);
    expect(page.match(/Not currently FDA-registered\. Historical link only/g)).toHaveLength(counts.total - counts.active);
    // Where the build counts them itself, both counts agree.
    for (const c of companies) {
      const own = companyRegistrations(c);
      if (own) expect(siteRegistrations(sitesOf(c.slug)), c.name).toEqual(own);
    }
  });

  it("reads registrations from newer and older builds, and does not guess", () => {
    const f = (o: Partial<Factory>) => o as Factory;
    expect([f({ registration_active: false, registered_operations: ["PACK"] }), f({ registered_operations: ["PACK"] }), f({ registered_operations: [] }), f({})].map(isRegistered)).toEqual([false, true, false, null]);
    expect(registrationText({ total: 3, active: 0, unknown: 3 })).toBe("3 linked sites, current FDA registration not in this build");
    expect(registrationText({ total: 0, active: 0, unknown: 0 })).toBe("No US-linked sites");
  });
});

describe("licences", () => {
  const row = (id: string, licensing = meta.data_licensing) => licenseTerms(licensing).find((t) => t.id === id)!;

  it("states the terms of each source accurately, whatever an older build leaves out", () => {
    for (const licensing of [meta.data_licensing, null, {}, { who: "Publicly available WHO publications and data." }]) {
      expect(`${row("who", licensing).license} ${row("who", licensing).terms}`).toMatch(/CC BY-NC-SA 3\.0 IGO/);
      expect(row("propublica", licensing).license).toBe("CC BY-NC 4.0");
      expect(row("amria", licensing).terms).toMatch(/all rights reserved/i);
      expect(row("bsi", licensing).license).toMatch(/Rights reserved/);
      expect(row("atmf", licensing).terms).toMatch(/Foundation/);
      expect(row("health_canada_dpd", licensing).license).toBe("Open Government Licence – Canada");
      expect(row("health_canada_critical_list", licensing).terms).toMatch(/noncommercial/i);
      expect(row("health_canada_critical_list", licensing).license).not.toMatch(/Open Government/);
    }
  });

  it("uses the build's own words where they name the licence, and shows a source it does not know", () => {
    expect(row("who", { who: "Our text. CC BY-NC-SA 3.0 IGO." }).terms).toBe("Our text. CC BY-NC-SA 3.0 IGO.");
    expect(licenseTerms({ new_source: "Special terms." }).at(-1)).toMatchObject({ id: "new_source", source: "New source", terms: "Special terms." });
    expect(licenseTerms(null, "fda_only").map((t) => t.id)).toEqual(["fda_epa"]);
  });

  it("shows them on the open data tab", () => {
    const html = text(renderToStaticMarkup(createElement(OpenData, { bibtex: "@misc{x}", hasPackage: true, licensing: meta.data_licensing, buildMode: "full" })));
    for (const s of ["CC BY-NC-SA 3.0 IGO", "CC BY-NC 4.0", "All rights reserved", "Open Government Licence – Canada", "Canada.ca terms, noncommercial"]) expect(html).toContain(s);
  });
});

describe("an FDA-only build", () => {
  it("draws no WHO levels on the methods page", () => {
    const page = (buildMode: "full" | "fda_only") => renderToStaticMarkup(createElement(Methodology, { buildMode }));
    expect(page("full")).toContain('id="who-levels"');
    expect(page("fda_only")).not.toMatch(/id="who-levels"|EC ÷ 10|at least 99%|Good and Stringent levels/);
  });
});

it("solicits no purchasing organization by name, and links the licence terms", () => {
  const html = renderToStaticMarkup(createElement(SupplySafeguard, { drug: drug({ ndc: "1111-1111", best_tier: "undisclosed" }), status: "only_product" }));
  expect(text(html)).toContain("through your group purchasing organization. Reuse of this data has licensing terms");
  expect(html).toContain('href="/hotspots#reuse"');
});
