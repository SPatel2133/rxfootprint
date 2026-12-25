import { buildEquivalenceIndex, findAlternatives, type EquivalenceIndex } from "./alternatives";
import { buildNameIndex, type NameIndex } from "./drugNames";
import { ndcKeys } from "./ndc";
import { buildSearch, type SearchEntry } from "./search";
import type { Drug } from "./types";

export interface DrugIndexes {
  search: SearchEntry[];
  byNdc: Map<string, Drug>;
  names: NameIndex;
  equivalents: EquivalenceIndex;
  /** NDCs that have at least one more-documented equivalent. */
  withAlternative: Set<string>;
}

const cache = new WeakMap<Drug[], DrugIndexes>();

/** Built once per loaded dataset, then shared between pages. */
export function indexesFor(drugs: Drug[]): DrugIndexes {
  let ix = cache.get(drugs);
  if (!ix) {
    const equivalents = buildEquivalenceIndex(drugs);
    ix = {
      search: buildSearch(drugs),
      byNdc: new Map(drugs.map((d) => [ndcKeys(d.ndc)[0] ?? d.ndc, d])),
      names: buildNameIndex(drugs),
      equivalents,
      withAlternative: new Set(drugs.filter((d) => findAlternatives(d, equivalents).length > 0).map((d) => d.ndc)),
    };
    cache.set(drugs, ix);
  }
  return ix;
}
