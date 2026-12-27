import { buildEquivalenceIndex, findAlternatives, type EquivalenceIndex } from "./alternatives";
import { buildNameIndex, type NameIndex } from "./drugNames";
import { ndcKeys } from "./ndc";
import { buildSearch, type SearchEntry } from "./search";
import type { Drug, FactoryMap } from "./types";

export interface DrugIndexes {
  search: SearchEntry[];
  byNdc: Map<string, Drug>;
  names: NameIndex;
  equivalents: EquivalenceIndex;
  /** NDCs that have at least one more-documented equivalent. */
  withAlternative: Set<string>;
}

type Options = Pick<DrugIndexes, "equivalents" | "withAlternative">;
const cache = new WeakMap<Drug[], Omit<DrugIndexes, keyof Options>>();
const options = new WeakMap<Drug[], WeakMap<object, Options>>();
const NOT_LOADED = {};

/**
 * Built once per loaded dataset, then shared between pages. Only the options
 * depend on the factory records, which say which sites have a regulator's order
 * against them, so only that part is built again when those arrive.
 */
export function indexesFor(drugs: Drug[], factories: FactoryMap | null = null): DrugIndexes {
  let base = cache.get(drugs);
  if (!base) {
    base = {
      search: buildSearch(drugs),
      byNdc: new Map(drugs.map((d) => [ndcKeys(d.ndc)[0] ?? d.ndc, d])),
      names: buildNameIndex(drugs),
    };
    cache.set(drugs, base);
    options.set(drugs, new WeakMap());
  }
  const known = options.get(drugs)!;
  let own = known.get(factories ?? NOT_LOADED);
  if (!own) {
    const equivalents = buildEquivalenceIndex(drugs, factories);
    own = { equivalents, withAlternative: new Set(drugs.filter((d) => d.is_antibiotic && findAlternatives(d, equivalents).length > 0).map((d) => d.ndc)) };
    known.set(factories ?? NOT_LOADED, own);
  }
  return { ...base, ...own };
}
