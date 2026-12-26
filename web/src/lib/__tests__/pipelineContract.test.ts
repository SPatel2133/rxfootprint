import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applicationOf, findAlternatives, hasMoreDocumentedOption, optionsOverlap, ratingOf, routeKinds, routesCompatible } from "../alternatives";
import { validateDataset, type DatasetName } from "../datasets";
import { evidenceMatrix } from "../evidence";
import { indexesFor } from "../indexes";
import type { Drug, FactoryMap } from "../types";

const path = (n: DatasetName) => `public/data/${n}.json`;
const read = <K extends DatasetName>(n: K) => validateDataset(n, JSON.parse(readFileSync(path(n), "utf8")));
const NAMES: DatasetName[] = ["meta", "search_index", "factories", "companies", "hotspots", "pnec_table"];

/** Builds before v7 list AB options only, and do not leave out other labels on the same application or another route. */
const isLegacy = (drugs: Drug[]) => !drugs.some((d) => d.has_more_documented_option !== undefined);

/** What such a build's list comes to under today's rules. */
function underTodaysRules(d: Drug, listed: string[], byNdc: Map<string, Drug>): string[] {
  return listed.filter((ndc) => {
    const o = byNdc.get(ndc)!;
    return (applicationOf(d) === null || applicationOf(d) !== applicationOf(o)) && routesCompatible(d, o);
  });
}

/** Recomputes every product's options. A record without the pipeline's own list is reported, never skipped. */
function compareOptions(drugs: Drug[], factories: FactoryMap) {
  const legacy = isLegacy(drugs);
  const byNdc = new Map(drugs.map((d) => [d.ndc, d]));
  // With the factory records in hand the app works the list out by itself and never reads the pipeline's.
  const { equivalents } = indexesFor(drugs, factories);
  const missing: string[] = [];
  const differs: string[] = [];
  let withOptions = 0;
  for (const d of drugs) {
    const listed = d.more_documented_alternatives;
    if (!Array.isArray(listed)) {
      missing.push(d.ndc);
      continue;
    }
    const found = findAlternatives(d, equivalents);
    const mine = optionsOverlap(found);
    const counts = d.options_overlap;
    if (legacy && ratingOf(d) === "AP") continue; // the old list never covered injectables
    if (found.length > 0) withOptions++;
    const expected = legacy ? underTodaysRules(d, listed, byNdc) : listed;
    const sameList = found.map((a) => a.drug.ndc).sort().join() === [...expected].sort().join();
    if (!legacy && Boolean(hasMoreDocumentedOption(d)) !== found.length > 0) differs.push(d.ndc);
    const sameCounts = legacy && expected.length !== listed.length ? true : counts
      ? counts.option_count === mine.options && counts.distinct_andas === mine.andas && counts.distinct_factories === mine.sites
      : found.length === 0;
    if (!sameList || !sameCounts) differs.push(d.ndc);
  }
  return { compared: drugs.length - missing.length, withOptions, missing, differs };
}

describe.skipIf(!NAMES.every((n) => existsSync(path(n))))("generated data", () => {
  it("reads every file and offers exactly the options the pipeline does", () => {
    for (const n of NAMES) expect(() => read(n)).not.toThrow();
    const drugs = read("search_index");
    const result = compareOptions(drugs, read("factories"));
    expect(result.missing).toEqual([]);
    expect(result.differs).toEqual([]);
    expect(result.compared).toBe(drugs.length);
    expect(result.withOptions).toBeGreaterThan(0);
  });

  it("does not agree by default when the pipeline's lists or counts are left out", () => {
    const drugs = read("search_index");
    const { withOptions } = compareOptions(drugs, read("factories"));
    const without = compareOptions(drugs.map(({ more_documented_alternatives: _, ...d }) => d), read("factories"));
    expect(without).toMatchObject({ compared: 0, withOptions: 0 });
    expect(without.missing).toHaveLength(drugs.length);
    expect(new Set(compareOptions(drugs.map((d) => ({ ...d, more_documented_alternatives: [] })), read("factories")).differs).size).toBeGreaterThanOrEqual(withOptions);
    if (!isLegacy(drugs)) expect(compareOptions(drugs.map(({ options_overlap: _, ...d }) => d), read("factories")).differs).toHaveLength(withOptions);
  });

  it("never offers a product with a flagged, hotspot-linked or ordered site, and compares only within one Orange Book group", () => {
    const [drugs, factories] = [read("search_index"), read("factories")];
    const { equivalents } = indexesFor(drugs, factories);
    for (const d of drugs) {
      for (const { drug: option } of findAlternatives(d, equivalents)) {
        if (d.ob_group_id !== undefined) expect(option.ob_group_id).toBe(d.ob_group_id);
        expect(option.te_code).toBe(d.te_code);
        if (applicationOf(d)) expect(applicationOf(option), `${d.ndc} and ${option.ndc}`).not.toBe(applicationOf(d));
        const [own, theirs] = [routeKinds(d.route), routeKinds(option.route)];
        expect([own.has("PARENTERAL") && !own.has("ORAL") && theirs.has("ORAL") && !theirs.has("PARENTERAL"), own.has("ORAL") && !own.has("PARENTERAL") && theirs.has("PARENTERAL") && !theirs.has("ORAL")]).toEqual([false, false]);
        expect(option.factories.some((f) => f.unconfirmed_address_match)).toBe(false);
        for (const f of option.factories) {
          const site = factories[f.fei]!;
          expect([f.epa_violation_flag === true, f.tier === "epa_flagged", f.tier === "hotspot_undisclosed", (site.regulatory_orders?.length ?? 0) > 0]).toEqual([false, false, false, false]);
        }
      }
    }
  });

  it.skipIf(!existsSync(path("spl_evidence")))("reads the label file and agrees with the pipeline on who the label names", () => {
    const spl = read("spl_evidence");
    const differs = read("search_index").flatMap((d) =>
      evidenceMatrix(d, null, { spl })
        .filter((r) => (r.key === "api_identity" || r.key === "fdf_identity") && d.evidence_summary?.[r.key] && r.status !== d.evidence_summary[r.key])
        .map((r) => `${d.ndc} ${r.key}`),
    );
    expect(differs).toEqual([]);
  });
});
