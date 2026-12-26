import { isFdaOnly, type Mode } from "./buildMode";
import { isPartialNdc, ndcKeys, cleanNdc } from "./ndc";
import { hasBsiSite, hasEpaFlag, hasHotspotSite } from "./tiers";
import type { Drug } from "./types";

export type Filter = "all" | "antibiotics" | "bsi" | "alternative" | "hotspot" | "epa";

export const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "antibiotics", label: "Antibiotics only" },
  { id: "bsi", label: "BSI certified" },
  { id: "alternative", label: "Has more-documented option" },
  { id: "hotspot", label: "Hotspot region" },
  { id: "epa", label: "EPA compliance flag" },
];

/** An FDA-only build holds no certificates, options or regions to filter by. An empty result would read as a finding. */
export const filtersFor = (mode: Mode) => (isFdaOnly(mode) ? FILTERS.filter((f) => ["all", "antibiotics", "epa"].includes(f.id)) : FILTERS);

export interface SearchEntry {
  drug: Drug;
  key: string;
  generic: string;
  text: string;
}

/**
 * Repackagers list the same product under many NDCs. Numbering the repeats lets
 * the first of each maker-and-factory pair sort ahead of its near-duplicates.
 */
function repeatNumbers(drugs: Drug[]): Map<Drug, number> {
  const seen = new Map<string, number>();
  return new Map(
    drugs.map((d) => {
      const k = [d.generic_name, d.labeler, ...d.factories.map((f) => f.fei)].join("|").toLowerCase();
      const n = seen.get(k) ?? 0;
      seen.set(k, n + 1);
      return [d, n];
    }),
  );
}

export function buildSearch(drugs: Drug[]): SearchEntry[] {
  const repeat = repeatNumbers(drugs);
  return drugs
    .map((drug) => ({
      drug,
      key: ndcKeys(drug.ndc)[0] ?? drug.ndc,
      generic: drug.generic_name.toLowerCase(),
      text: [
        drug.generic_name,
        drug.brand_or_product_name,
        drug.labeler,
        ...drug.factories.flatMap((f) => [f.name, f.city, f.region, f.fei]),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase(),
    }))
    .sort(
      (a, b) =>
        Number(b.drug.is_antibiotic) - Number(a.drug.is_antibiotic) ||
        a.generic.localeCompare(b.generic) ||
        repeat.get(a.drug)! - repeat.get(b.drug)! ||
        a.drug.labeler.localeCompare(b.drug.labeler),
    );
}

export function matchesFilter(d: Drug, filter: Filter, hasAlternative: (d: Drug) => boolean): boolean {
  switch (filter) {
    case "all":
      return true;
    case "antibiotics":
      return d.is_antibiotic;
    case "bsi":
      return hasBsiSite(d);
    case "alternative":
      return hasAlternative(d);
    case "hotspot":
      return hasHotspotSite(d);
    case "epa":
      return hasEpaFlag(d);
  }
}

function score(e: SearchEntry, tokens: string[], phrase: string): number {
  if (e.generic === phrase) return 4;
  if (e.generic.startsWith(phrase)) return 3;
  if (tokens.every((t) => e.generic.includes(t))) return 2;
  return 1;
}

/** Every word must appear. Drug-name hits rank above labeler and factory hits. */
export function searchDrugs(entries: SearchEntry[], query: string): Drug[] {
  const phrase = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (!phrase) return entries.map((e) => e.drug);

  if (isPartialNdc(query)) {
    const keys = new Set(ndcKeys(query));
    const exact = entries.filter((e) => keys.has(e.key));
    if (exact.length > 0) return exact.map((e) => e.drug);
    const typed = cleanNdc(query);
    const digits = typed.replaceAll("-", "");
    return entries
      .filter(({ drug }) =>
        typed.includes("-")
          ? drug.ndc.startsWith(typed)
          : drug.ndc.replaceAll("-", "").startsWith(digits) || drug.factories.some((f) => f.fei === digits),
      )
      .map((e) => e.drug);
  }

  const tokens = phrase.split(/[\s,/]+/).filter(Boolean);
  return entries
    .filter((e) => tokens.every((t) => e.text.includes(t)))
    .map((e, i) => ({ e, i, s: score(e, tokens, phrase) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map(({ e }) => e.drug);
}
