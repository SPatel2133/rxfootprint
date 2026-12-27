import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findAlternatives, supplyStatus } from "../alternatives";
import { categoryOf } from "../categories";
import { parseCsv } from "../csv";
import { validateDataset } from "../datasets";
import { decodeEveryday, validateEverydayPayload, type CompactEverydayPayload } from "../everyday";
import { everydayContextFor } from "../everydayContext";
import { evidenceMatrix, evidenceVerdict, openGaps, pageStatusLabel, plainAnswer, rowStatusLabel } from "../evidence";
import { auditFormulary, auditReportCsv, markIncomplete, NOT_CHECKED_NOTE, parseFormulary, PARTIAL_NOTE } from "../formulary";
import { indexesFor } from "../indexes";
import { matchesRecordsHeld } from "../map";
import { buildSearch, searchDrugs } from "../search";
import { recordStatus } from "../tiers";
import type { Drug, FactoryMap } from "../types";

const factories = validateDataset("factories", JSON.parse(readFileSync("public/data/factories.json", "utf8")));
const everydayPayload = validateEverydayPayload(JSON.parse(readFileSync("public/data/everyday.json", "utf8")));
const baseDrugs = validateDataset("search_index", JSON.parse(readFileSync("public/data/search_index.json", "utf8")));
const meta = validateDataset("meta", JSON.parse(readFileSync("public/data/meta.json", "utf8")));

describe("everyday compact payload & decoder", () => {
  it("decodes the published everyday.json cleanly and keeps zero NDC overlap with search_index.json", () => {
    const everydayDrugs = decodeEveryday(everydayPayload, factories);
    expect(everydayDrugs.length).toBe(everydayPayload.n);
    expect(everydayDrugs.length).toBeGreaterThan(30_000);
    const baseNdcs = new Set(baseDrugs.map((d) => d.ndc));
    for (const d of everydayDrugs) {
      expect(baseNdcs.has(d.ndc)).toBe(false);
      expect(d.is_antibiotic).toBe(false);
      expect(d.best_tier).not.toBe("bsi_certified");
      expect(d.best_tier).not.toBe("company_disclosed");
      expect(d.best_tier).not.toBe("hotspot_undisclosed");
      expect(d.more_documented_alternatives).toEqual([]);
      expect(d.has_more_documented_option).toBe(false);
      expect(d.evidence_summary?.certificate_scope).toBe("not_applicable");
      expect(d.evidence_summary?.company_reporting).toBe("not_applicable");
    }
  });

  it("avoids memo-key collisions when links.length > 1000", () => {
    const links = Array.from({ length: 1205 }, (_, i) => ({
      linkage_method: "SPL_DUNS_FEI",
      tier: "undisclosed",
      source_id: `src-${i}`,
    }));
    const payload: CompactEverydayPayload = {
      version: 1,
      n: 2,
      fei: ["1", "2"],
      links,
      sites: [[0, 1001], [1, 1]],
      cols: {
        ndc: { t: "r", v: ["1111-1111", "2222-2222"] },
        generic_name: { t: "r", v: ["ibuprofen", "ibuprofen"] },
        labeler: { t: "r", v: ["Acme", "Acme"] },
        best_tier: { t: "r", v: ["undisclosed", "undisclosed"] },
        factories: { t: "f", v: [0, 1] },
      },
    };
    const fakeFactories: FactoryMap = {
      "1": { fei: "1", name: "Site One", country: "US" } as FactoryMap[string],
      "2": { fei: "2", name: "Site Two", country: "US" } as FactoryMap[string],
    };
    const decoded = decodeEveryday(validateEverydayPayload(payload), fakeFactories);
    expect(decoded[0]!.factories[0]!.source_id).toBe("src-1001");
    expect(decoded[1]!.factories[0]!.source_id).toBe("src-1");
  });

  it("finds everyday brands like Lipitor, Advil, Zoloft, Ozempic, Tylenol, and paracetamol", () => {
    const everydayDrugs = decodeEveryday(everydayPayload, factories);
    const full = [...baseDrugs, ...everydayDrugs];
    const entries = buildSearch(full);
    const cases: [string, RegExp][] = [
      ["lipitor", /atorvastatin/i],
      ["advil", /ibuprofen/i],
      ["tylenol", /acetaminophen/i],
      ["paracetamol", /acetaminophen/i],
      ["zoloft", /sertraline/i],
      ["ozempic", /semaglutide/i],
    ];
    for (const [query, expected] of cases) {
      const hits = searchDrugs(entries, query);
      expect(hits.length, query).toBeGreaterThan(0);
      expect(hits[0]!.generic_name, query).toMatch(expected);
    }
  });
});

describe("an audit against half the catalog", () => {
  const list = ["metformin 850 mg tablet", "Lipitor 80 mg", "Synthroid 25 mcg", "lisinopril 2.5 mg tablet", "omeprazole 40 mg capsule", "metoprolol tartrate 5 mg/5mL injection", "gabapentin 300 mg", "Lipitor 10 mg", "0781-1852", "9999-9999", "12"].join("\n");
  const half = auditFormulary(parseFormulary(list), indexesFor(baseDrugs, factories));
  const marked = markIncomplete(half);
  const noteOf = (rows: typeof half, name: string) => {
    const [head, ...lines] = parseCsv(auditReportCsv(rows, factories, "2026-12-27"), ",");
    return lines.find((l) => l[head!.indexOf("input_name")] === name || l[head!.indexOf("input_ndc")] === name)![head!.indexOf("note")];
  };

  it("never says why a name found nothing, on the page or in the file", () => {
    // This is what leaked: the half that loaded has the drug, but not that strength, form or route.
    expect(half.some((r) => /^Drug found, but not/.test(r.reason ?? ""))).toBe(true);
    for (const r of marked.filter((x) => x.match === "none" && !x.ndc)) {
      expect(r.reason, r.name!).toBe("Not checked — everyday drug catalog failed to load.");
      expect(noteOf(marked, r.name!)).toBe("Not checked — everyday drug catalog failed to load.");
    }
    expect(marked[0]).toMatchObject({ match: "none", reason: NOT_CHECKED_NOTE });
    expect(marked.find((r) => r.ndc === "9999-9999")!.reason).toBe(NOT_CHECKED_NOTE);
    expect(auditReportCsv(marked, factories, "")).not.toMatch(/Drug found, but not|not (found )?in this index/);
  });

  it("marks a name that found something as partial, and leaves an NDC match alone", () => {
    const lipitor = marked.find((r) => r.name === "Lipitor 10 mg")!;
    const whole = auditFormulary(parseFormulary("Lipitor 10 mg"), indexesFor([...baseDrugs, ...decodeEveryday(everydayPayload, factories)], factories))[0]!;
    expect(lipitor.candidates.length).toBeLessThan(whole.candidates.length);
    expect(lipitor.partialNote).toBe(PARTIAL_NOTE);
    expect(noteOf(marked, "Lipitor 10 mg")).toContain("Partial match — everyday drug catalog failed to load; additional products may be missing.");
    expect(marked.find((r) => r.match === "ndc")!.partialNote).toBeUndefined();
    expect(auditReportCsv(half, factories, "")).not.toMatch(/everyday drug catalog/);
  });
});

describe("non-antibiotic honesty invariants", () => {
  const everydayDrugs = decodeEveryday(everydayPayload, factories);
  const full = [...baseDrugs, ...everydayDrugs];

  it("reports 3 applicable questions and Not checked yet when spl_status is not_fetched", () => {
    const unread = everydayDrugs.find((d) => d.spl_status === "not_fetched" && d.factories.length > 0 && !d.api_site_declared)!;
    const rows = evidenceMatrix(unread, factories);
    const verdict = evidenceVerdict(unread, rows, null);
    expect(verdict.checked).toBe(3);
    expect(verdict.headline).toMatch(/of 3 evidence questions/);
    expect(verdict.text).toContain("FDA label not yet read");
    const [api, certificate, reporting] = (["api_identity", "certificate_scope", "company_reporting"] as const).map((k) => rows.find((r) => r.key === k)!);
    expect([api, certificate, reporting].map((r) => pageStatusLabel(r!))).toEqual(["Not checked yet", "Does not apply", "Does not apply"]);
    // Letters and CSV exports keep the terms they had.
    expect([api, certificate, reporting].map((r) => rowStatusLabel(r!))).toEqual(["Label not read", "Not applicable", "Not applicable"]);
    const read = baseDrugs.find((d) => d.is_antibiotic && d.spl_status === "no_operations" && d.factories.length > 0 && !d.api_site_declared && !d.factories.some((f) => f.api_mfr))!;
    expect(pageStatusLabel(evidenceMatrix(read, factories).find((r) => r.key === "api_identity")!)).toBe("Checked, not named");
    expect(openGaps(rows).some((r) => r.notApplicable)).toBe(false);
    expect(plainAnswer(unread, rows, null)).toContain("has not yet been read");
  });

  it("never offers alternatives or antibiotic tiers for non-antibiotics", () => {
    const { equivalents } = indexesFor(baseDrugs, factories);
    for (const d of baseDrugs.filter((x) => !x.is_antibiotic)) {
      expect(findAlternatives(d, equivalents), d.ndc).toEqual([]);
      expect(supplyStatus(d, equivalents), d.ndc).toBe("not_comparable");
      expect(d.best_tier, d.ndc).not.toBe("company_disclosed");
      expect(d.best_tier, d.ndc).not.toBe("bsi_certified");
      expect(d.best_tier, d.ndc).not.toBe("hotspot_undisclosed");
    }
    const status = recordStatus(everydayDrugs[0]!, factories);
    expect(status.short).not.toMatch(/BSI|Disclosed|Hotspot/i);
  });

  it("classifies everyday categories and keeps TRI 2025 sites discoverable", () => {
    const ibu = full.find((d) => /\bibuprofen\b/i.test(d.generic_name) && !d.is_antibiotic)!;
    expect(categoryOf(ibu)).toBe("pain");
    const triSites = Object.values(factories).filter((f) => matchesRecordsHeld(f, "tri_2025"));
    expect(triSites.length).toBe(12);
    expect(meta.everyday_summary?.tri_2025_factories).toBe(12);
    expect(meta.everyday_summary?.factories_covered).toBeGreaterThanOrEqual(930);
  });

  it("maintains strict 3-state Wilkinson 2022 river statuses and EU Directive 2026/805 data", () => {
    expect(everydayContextFor("carbamazepine").river.status).toBe("found");
    expect(everydayContextFor("carbamazepine").euStandards[0]?.valueUgL).toBe(2.5);
    expect(everydayContextFor("metformin").river.status).toBe("found");
    expect(everydayContextFor("metformin").watchList.length).toBe(1);
    expect(everydayContextFor("sertraline").river.status).toBe("not_detected");
    expect(everydayContextFor("fluoxetine").river.status).toBe("found");
    expect(everydayContextFor("ibuprofen").river.status).toBe("not_tested");
    expect(everydayContextFor("ibuprofen").euStandards[0]?.valueUgL).toBe(0.14);
    expect(everydayContextFor("atorvastatin").river.status).toBe("not_tested");
  });

  it("keeps full catalog indexing fast on the main thread", () => {
    const t0 = performance.now();
    const ix = indexesFor(full, factories);
    const elapsed = performance.now() - t0;
    expect(ix.search.length).toBe(full.length);
    // Sanity bound so accidental O(n^2) regressions get caught immediately.
    expect(elapsed).toBeLessThan(1500);
  });

  it("never exposes an unlinked product with factories", () => {
    const unlinked = full.filter((d) => d.site_link_status === "unlinked_fda_listed") as Drug[];
    expect(unlinked.length).toBeGreaterThan(1000);
    expect(unlinked.every((d) => d.factories.length === 0)).toBe(true);
  });
});
