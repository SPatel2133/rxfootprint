import { isFdaOnly, type Mode } from "./buildMode";
import { brandOrder, BRANDS, DOUBLE_STRENGTH_MG, isDoubleStrength, joinBrandSpellings, matchedBrandQuery, NAME_SYNONYMS, type BrandMatch } from "./brands";
import { editDistance, isInjected } from "./brandTerms";
import { comparableDoses, doseMatches, readDoses, recordDoses, type Dose } from "./doses";
import { FORMS, SALTS } from "./drugNames";
import { wordTable } from "./lookup";
import { cleanNdc, isPartialNdc, ndcKeys, restoredZeroKeys } from "./ndc";
import { stripPackSize } from "./packSize";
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
  /** Words of the generic, brand and ingredient names. */
  names: string[];
  /** Every other word a reader might type: form, route, labeler, linked sites and places. */
  others: string[];
  doses: Dose[];
}

const splitWords = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
const wordsOf = (...texts: (string | null | undefined)[]) => [...new Set(texts.flatMap((t) => (t ? splitWords(t) : [])))];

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
  const siteWords = new Map<string, string[]>();
  const wordsForSite = (f: Drug["factories"][number]) => {
    let w = siteWords.get(f.fei);
    if (!w) {
      w = wordsOf(f.name, f.city, f.region);
      siteWords.set(f.fei, w);
    }
    return w;
  };
  const doseCache = new Map<string, Dose[]>();
  const dosesFor = (strength: string | null, dosageForm: string | null) => {
    const k = `${strength ?? ""}\0${dosageForm ?? ""}`;
    let d = doseCache.get(k);
    if (!d) {
      d = recordDoses(strength, dosageForm);
      doseCache.set(k, d);
    }
    return d;
  };
  return drugs
    .map((drug) => ({
      drug,
      key: ndcKeys(drug.ndc)[0] ?? drug.ndc,
      generic: drug.generic_name.toLowerCase(),
      // FDA's own listings misspell some generics ("ciprofolxacin"), so the reviewed ingredient names count too.
      names: wordsOf(drug.generic_name, drug.brand_or_product_name, drug.brand_name, ...(drug.ingredient_pnecs ?? []).map((p) => p.ingredient)),
      others: [...new Set([...wordsOf(drug.dosage_form, drug.route, drug.labeler), ...drug.factories.flatMap(wordsForSite)])],
      doses: dosesFor(drug.strength, drug.dosage_form),
    }))
    .sort(
      (a, b) =>
        a.generic.localeCompare(b.generic) ||
        (b.drug.medicaid_rx_2025 ?? 0) - (a.drug.medicaid_rx_2025 ?? 0) ||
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

/** A form or route by its usual shorthand. Any one of the listed texts is enough. */
const SHORTHAND = wordTable({
  ...Object.fromEntries(Object.entries(FORMS).flatMap(([w, f]) => (f ? [[w, [f]]] : []))),
  pill: ["TABLET", "CAPSULE"], pills: ["TABLET", "CAPSULE"], liquid: ["LIQUID", "SUSPENSION", "SOLUTION"], syrup: ["SUSPENSION", "SOLUTION", "SYRUP"],
  drops: ["DROPS"], chewable: ["CHEWABLE"], iv: ["INTRAVENOUS"], im: ["INTRAMUSCULAR"], po: ["ORAL"], eye: ["OPHTHALMIC"], ear: ["OTIC"],
});

const FILLER = new Set("and with for of the a in mg mcg ug g ml m mc iu unit units usp generic strength medicine ds".split(" "));

/** Long enough to be deliberate, so part of a word may match too ("floxacin"). */
const MIN_INSIDE = 4;
const inWords = (words: string[], t: string) => words.some((w) => w.startsWith(t) || (t.length >= MIN_INSIDE && w.includes(t)));

interface Term {
  inName: (e: SearchEntry) => boolean;
  elsewhere: (e: SearchEntry) => boolean;
  salt: boolean;
  form: boolean;
  /** Ingredients the word stands for, or the word itself. */
  means: string[];
  /** Set for a brand, so products sold under it come first. */
  brand: string | null;
}

function termFor(word: string): Term {
  const texts = SHORTHAND[word];
  const known = BRANDS[word] ?? NAME_SYNONYMS[word];
  // "augm" and "zithro" already say which brand is being typed.
  const partial = !known && word.length >= MIN_INSIDE ? Object.keys(BRANDS).filter((b) => b.startsWith(word)) : [];
  const recipes = known ? [known] : partial.map((b) => BRANDS[b]!);
  return {
    inName: (e) => inWords(e.names, word) || recipes.some((all) => all.every((i) => inWords(e.names, i))),
    elsewhere: (e) => (texts ? texts.some((t) => `${e.drug.dosage_form ?? ""} ${e.drug.route ?? ""}`.toUpperCase().includes(t)) : inWords(e.others, word)),
    salt: SALTS.has(known?.[0] ?? word),
    form: texts !== undefined,
    means: recipes[0] ?? [word],
    brand: word in BRANDS ? word : null,
  };
}

interface Query {
  terms: Term[];
  doses: Dose[];
  /** FDA facility IDs and hyphenated NDCs typed beside other words. */
  codes: string[];
}

function readQuery(query: string): Query {
  const codes: string[] = [];
  const text = stripPackSize(joinBrandSpellings(query.normalize("NFKC").toLowerCase()))
    .replace(/(?<![\d-])(?:\d{4,5}-\d{3,4}-\d{1,2}|\d{5}-\d{3,4}|0\d{3}-\d{4}|\d{7,11})(?![\d-]|\s*(?:units?|iu)\b)/g, (code) => {
      codes.push(code);
      return " ";
    })
    .replace(/\bmilligrams?\b/g, "mg").replace(/\bmicrograms?\b/g, "mcg").replace(/\bmillilit(?:er|re)s?\b/g, "ml");
  const { doses, rest } = readDoses(text);
  const words = splitWords(rest);
  if (doses.length === 0 && isDoubleStrength(words)) doses.push(...readDoses(`${DOUBLE_STRENGTH_MG} mg`).doses);
  const useful = words.filter((w) => !FILLER.has(w));
  return { terms: (useful.length > 0 || doses.length + codes.length > 0 ? useful : words).map(termFor), doses, codes };
}

const hasCode = (e: SearchEntry, code: string) =>
  ndcKeys(code).includes(e.key) || e.drug.factories.some((f) => f.fei === code);

const hasDose = (e: SearchEntry, want: Dose, wanted: number) =>
  // A number with no unit may be part of a name instead: "Unit 3", "doxy 100".
  comparableDoses(e.doses, e.generic, wanted).some((d) => doseMatches(want, d)) || (want.dimension === null && [...e.names, ...e.others].includes(String(want.raw)));

/** "amoxicillin 50" on the way to 500. */
const startsDose = (e: SearchEntry, want: Dose) => want.dimension === null && e.doses.some((d) => String(d.raw).startsWith(String(want.raw)));

const ingredientCount = (generic: string) => generic.split(/\s*(?:,|\/|\band\b)\s*/).filter(Boolean).length;

function rank(entries: SearchEntry[], q: Query, match: BrandMatch | null): Drug[] {
  const naming = q.terms.filter((t) => !t.form);
  const wanted = new Set(naming.flatMap((t) => t.means));
  const phrase = [...wanted].join(" ");
  // Someone who names no form most often holds a tablet or a capsule, so a vial never comes before one of the same drug.
  const vialsLast = naming.length > 0 && !q.terms.some((t) => t.form);
  const score = (e: SearchEntry): number[] => {
    const named = naming.filter((t) => t.inName(e)).length;
    const branded = naming.some((t) => t.brand && e.names.includes(t.brand));
    return [
      match ? -brandOrder(e.drug, match) : 0,
      (naming.length > 0 && named === naming.length ? 2 : 0) + (branded ? 1 : 0),
      1 / (1 + Math.abs(ingredientCount(e.generic) - wanted.size)),
      vialsLast && isInjected(e.drug.route, e.drug.dosage_form) ? 0 : 1,
      e.generic === phrase ? 2 : e.generic.startsWith(phrase) ? 1 : 0,
    ];
  };
  return entries
    .map((e, i) => ({ e, i, s: score(e) }))
    .sort((a, b) => b.s.map((x, k) => x - a.s[k]!).find((x) => x !== 0) ?? a.i - b.i)
    .map(({ e }) => e.drug);
}

/**
 * Every word must match the start of a word in the record, and every strength
 * must match with its unit, so "1 g" never finds a stray "1" or "g". Two things
 * give way when nothing fits: a strength still being typed, and a salt the
 * listing leaves out ("ciprofloxacin HCl").
 */
export function searchDrugs(entries: SearchEntry[], query: string): Drug[] {
  if (!query.trim()) return entries.map((e) => e.drug);

  if (isPartialNdc(query)) {
    const keys = new Set(ndcKeys(query));
    const exact = entries.filter((e) => keys.has(e.key));
    if (exact.length > 0) return exact.map((e) => e.drug);
    const typed = cleanNdc(query);
    const digits = typed.replaceAll("-", "");
    const starting = entries.filter(({ drug }) =>
      typed.includes("-")
        ? drug.ndc.startsWith(typed)
        : drug.ndc.replaceAll("-", "").startsWith(digits) || drug.factories.some((f) => f.fei === digits),
    );
    const restored = new Set(starting.length === 0 ? restoredZeroKeys(query) : []);
    return (starting.length > 0 ? starting : entries.filter((e) => restored.has(e.key))).map((e) => e.drug);
  }

  const q = readQuery(query);
  if (q.terms.length + q.doses.length + q.codes.length === 0) return [];
  const find = (terms: Term[], dose: typeof hasDose) =>
    entries.filter((e) => q.codes.every((c) => hasCode(e, c)) && terms.every((t) => t.inName(e) || t.elsewhere(e)) && q.doses.every((d) => dose(e, d, q.doses.length)));
  const typing: typeof hasDose = (e, d, wanted) => hasDose(e, d, wanted) || (d === q.doses.at(-1) && startsDose(e, d));
  const saltless = q.terms.filter((t) => !t.salt);
  let found = find(q.terms, hasDose);
  if (found.length === 0) found = find(q.terms, typing);
  if (found.length === 0 && saltless.length > 0 && saltless.length < q.terms.length) found = find(saltless, typing);
  return rank(found, q, matchedBrandQuery(query));
}

/** With more labelers than this, a name and a strength do not say which bottle the reader holds. */
export const MANY_LABELERS = 5;
const LABELER_CHIPS = 8;

/** Companies behind a list of products, those with the most products first. */
export function topLabelers(drugs: Drug[], max = LABELER_CHIPS): { labeler: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const d of drugs) counts.set(d.labeler, (counts.get(d.labeler) ?? 0) + 1);
  return [...counts].map(([labeler, count]) => ({ labeler, count })).sort((a, b) => b.count - a.count || a.labeler.localeCompare(b.labeler)).slice(0, max);
}

// ---------- suggestions ----------

export interface Suggestion {
  query: string;
  /** What had to change for the search to find something. */
  reason: "spelling" | "strength" | "form";
}

export { editDistance };

const vocabularies = new WeakMap<SearchEntry[], Map<string, number>>();

/** Drug and brand names with how many products use them. No company names: "Allegra" must never lead to Allergan. */
function vocabulary(entries: SearchEntry[]): Map<string, number> {
  let words = vocabularies.get(entries);
  if (words) return words;
  words = new Map();
  const add = (w: string, n: number) => w.length >= MIN_INSIDE && !/\d/.test(w) && words!.set(w, (words!.get(w) ?? 0) + n);
  for (const { drug } of entries) {
    // A listing's own misspelling must never come back as the correction.
    const reviewed = (drug.ingredient_pnecs ?? []).map((p) => p.ingredient);
    for (const w of wordsOf(...(reviewed.length > 0 ? reviewed : [drug.generic_name]))) add(w, 1);
    for (const w of wordsOf(drug.generic_name)) if (SALTS.has(w)) add(w, 0.1);
  }
  for (const [brand, ingredients] of Object.entries(BRANDS)) for (const w of [brand, ...ingredients]) add(w, 1);
  vocabularies.set(entries, words);
  return words;
}

const tolerance = (length: number) => (length < 5 ? 1 : length < 9 ? 2 : 3);

/** A longer word may be three letters off, if it starts the same and is about as long ("tynalol"). */
const LOOSE_MIN = 6;

/** Letters two words share at the start, which people rarely get wrong, and at the end. */
function sameEnds(a: string, b: string): number {
  let [start, end] = [0, 0];
  while (start < a.length && a[start] === b[start]) start++;
  while (end < a.length && a.at(-1 - end) === b.at(-1 - end)) end++;
  return 2 * start + end;
}

function nearest(word: string, words: Map<string, number>, max: number): string[] {
  const within = (fits: (w: string) => boolean, limit: number, ends: (w: string) => number = () => 0) =>
    [...words]
      .filter(([w]) => fits(w))
      .map(([w, n]) => ({ w, n, d: editDistance(word, w) + (w[0] === word[0] ? 0 : 0.5) }))
      .filter(({ d }) => d <= limit)
      .sort((a, b) => a.d - b.d || ends(b.w) - ends(a.w) || b.n - a.n)
      .slice(0, max)
      .map(({ w }) => w);
  const near = within((w) => Math.abs(w.length - word.length) <= tolerance(word.length), tolerance(word.length));
  if (near.length > 0 || word.length < LOOSE_MIN) return near;
  return within((w) => w[0] === word[0] && Math.abs(w.length - word.length) <= 1, 3, (w) => sameEnds(word, w));
}

/** What to offer when a search finds nothing. Every suggestion is one that does find something. */
export function suggestQueries(entries: SearchEntry[], query: string, max = 3): Suggestion[] {
  const text = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (!text || isPartialNdc(text) || searchDrugs(entries, text).length > 0) return [];
  // A brand we know is spelled right. Its drug is not in the index, and another name would mislead.
  if (splitWords(joinBrandSpellings(text)).some((w) => w in BRANDS && !entries.some((e) => termFor(w).inName(e)))) return [];
  const works = (q: string) => q !== "" && q !== text && searchDrugs(entries, q).length > 0;
  const withoutDoses = (q: string) => splitWords(readDoses(q).rest).join(" ");
  const withoutForms = (q: string) => splitWords(q).filter((w) => !(w in SHORTHAND)).join(" ");

  const unknown = splitWords(readDoses(text).rest).filter((w) => {
    const t = termFor(w);
    return w.length >= 3 && !FILLER.has(w) && !entries.some((e) => t.inName(e) || t.elsewhere(e));
  });
  let spelled = [text];
  for (const w of unknown) {
    const options = nearest(w, vocabulary(entries), max);
    if (options.length === 0) return [];
    spelled = spelled.flatMap((q) => options.map((o) => q.replace(w, o))).slice(0, max * max);
  }
  const found: Suggestion[] = [];
  const offer = (q: string, reason: Suggestion["reason"]) => {
    if (found.length < max && works(q) && !found.some((f) => f.query === q)) found.push({ query: q, reason });
  };
  if (unknown.length > 0) for (const q of spelled) offer(q, "spelling");
  if (found.length === 0) for (const q of spelled) offer(withoutDoses(q), unknown.length > 0 ? "spelling" : "strength");
  if (found.length === 0) for (const q of spelled) offer(withoutForms(q), unknown.length > 0 ? "spelling" : "form");
  return found;
}
