import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findAlternatives, optionsOverlap } from "../alternatives";
import { validateDataset, type DatasetName } from "../datasets";
import { evidenceMatrix } from "../evidence";
import { indexesFor } from "../indexes";
import type { Drug } from "../types";

const path = (n: DatasetName) => `public/data/${n}.json`;
const read = <K extends DatasetName>(n: K) => validateDataset(n, JSON.parse(readFileSync(path(n), "utf8")));
const NAMES: DatasetName[] = ["meta", "search_index", "factories", "companies", "hotspots", "pnec_table"];

type Exported = Drug & { more_documented_alternatives?: string[] };

/** Recomputes every product's options. A record without the pipeline's own list is reported, never skipped. */
function compareOptions(drugs: Exported[]) {
  const { equivalents } = indexesFor(drugs);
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
    if (found.length > 0) withOptions++;
    const sameList = found.map((a) => a.drug.ndc).sort().join() === [...listed].sort().join();
    const sameCounts = counts
      ? counts.option_count === mine.options && counts.distinct_andas === mine.andas && counts.distinct_factories === mine.sites
      : found.length === 0;
    if (!sameList || !sameCounts) differs.push(d.ndc);
  }
  return { compared: drugs.length - missing.length, withOptions, missing, differs };
}

describe.skipIf(!NAMES.every((n) => existsSync(path(n))))("generated data", () => {
  it("reads every file and offers exactly the options the pipeline does", () => {
    for (const n of NAMES) expect(() => read(n)).not.toThrow();
    const drugs = read("search_index") as Exported[];
    const result = compareOptions(drugs);
    expect(result.missing).toEqual([]);
    expect(result.differs).toEqual([]);
    expect(result.compared).toBe(drugs.length);
    expect(result.withOptions).toBeGreaterThan(0);
  });

  it("does not agree by default when the pipeline's lists or counts are left out", () => {
    const drugs = read("search_index") as Exported[];
    const { withOptions } = compareOptions(drugs);
    const without = compareOptions(drugs.map(({ more_documented_alternatives: _, ...d }) => d));
    expect(without).toMatchObject({ compared: 0, withOptions: 0 });
    expect(without.missing).toHaveLength(drugs.length);
    expect(compareOptions(drugs.map((d) => ({ ...d, more_documented_alternatives: [] }))).differs).toHaveLength(withOptions);
    expect(compareOptions(drugs.map(({ options_overlap: _, ...d }) => d)).differs).toHaveLength(withOptions);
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
