import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { validateDataset, type DatasetName } from "../datasets";
import { indexesFor } from "../indexes";
import type { Drug } from "../types";

const path = (n: DatasetName) => `public/data/${n}.json`;
const read = <K extends DatasetName>(n: K) => validateDataset(n, JSON.parse(readFileSync(path(n), "utf8")));
const NAMES: DatasetName[] = ["meta", "search_index", "factories", "companies", "hotspots", "pnec_table"];

it.skipIf(!NAMES.every((n) => existsSync(path(n))))("reads the generated data and offers exactly the options the pipeline does", () => {
  for (const n of NAMES) expect(() => read(n)).not.toThrow();
  const drugs = read("search_index") as (Drug & { more_documented_alternatives?: string[] })[];
  const { withAlternative } = indexesFor(drugs);
  const differs = drugs.filter((d) => d.more_documented_alternatives && withAlternative.has(d.ndc) !== d.more_documented_alternatives.length > 0);
  expect(differs.map((d) => d.ndc)).toEqual([]);
});
