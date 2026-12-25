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

describe.skipIf(!NAMES.every((n) => existsSync(path(n))))("generated data", () => {
  it("reads every file and offers exactly the options the pipeline does", () => {
    for (const n of NAMES) expect(() => read(n)).not.toThrow();
    const drugs = read("search_index") as (Drug & { more_documented_alternatives?: string[] })[];
    const { equivalents } = indexesFor(drugs);
    const differs = drugs.filter((d) => {
      if (!d.more_documented_alternatives) return false;
      const found = findAlternatives(d, equivalents);
      const counts = d.options_overlap;
      const mine = optionsOverlap(found);
      return (
        found.map((a) => a.drug.ndc).sort().join() !== [...d.more_documented_alternatives].sort().join() ||
        (counts != null && (counts.option_count !== mine.options || counts.distinct_andas !== mine.andas || counts.distinct_factories !== mine.sites))
      );
    });
    expect(differs.map((d) => d.ndc)).toEqual([]);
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
