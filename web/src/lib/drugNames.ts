import { brandRouteFits, BRANDS, DOUBLE_STRENGTH_MG, isDoubleStrength, isOralBrand, joinBrandSpellings, NAME_SYNONYMS } from "./brands";
import { comparableDoses, doseMatches, readDoses, recordDoses } from "./doses";
import { wordTable } from "./lookup";
import { routeKinds } from "./alternatives";
import { stripPackSize } from "./packSize";
import type { Drug } from "./types";

/**
 * Matches free-text drug names ("Amox/clav 875-125 mg tab") to index records.
 * Deliberately strict: "amoxicillin-clavulanate" must never resolve to plain
 * amoxicillin, and "metoprolol tartrate" never to the succinate.
 */

export const SALTS = new Set(
  ("sodium potassium calcium magnesium hydrochloride hydrobromide hyclate monohydrate dihydrate trihydrate hydrate " +
    "anhydrous sulfate tartrate succinate maleate mesylate besylate fumarate acetate citrate phosphate " +
    "chloride bicarbonate carbonate gluconate axetil proxetil").split(" "),
);

const SYNONYMS = wordTable({ hcl: "hydrochloride", hbr: "hydrobromide", sulphate: "sulfate", clav: "clavulanate", amox: "amoxicillin", sod: "sodium" });

const NOISE = new Set("and with for oral iv im po usp bp the in of mg mcg ug ml iu unit units kg per sdv mdv pf ds rx".split(" "));

/** Word in the input → text the record's dosage form must contain. */
export const FORMS = wordTable({
  cap: "CAPSULE", caps: "CAPSULE", capsule: "CAPSULE", capsules: "CAPSULE",
  tab: "TABLET", tabs: "TABLET", tablet: "TABLET", tablets: "TABLET",
  susp: "SUSPENSION", suspension: "SUSPENSION",
  inj: "INJECT", injection: "INJECT", injectable: "INJECT", vial: "INJECT", vials: "INJECT", syringe: "INJECT", syringes: "INJECT",
  soln: "SOLUTION", solution: "SOLUTION",
  cream: "CREAM", ointment: "OINTMENT", gel: "GEL",
  er: "EXTENDED", xr: "EXTENDED", sr: "EXTENDED", extended: "EXTENDED",
  dr: "DELAYED", ec: "DELAYED", delayed: "DELAYED",
  release: "RELEASE", film: "", coated: "", powder: "",
});

/** A container is a weaker hint than a form: it narrows the match where it can and is ignored where it cannot. */
const CONTAINERS = new Set(["vial", "vials", "syringe", "syringes"]);

/** A route written on the order. Weaker orders leave it out, so only these words count. */
const ROUTES = wordTable({ iv: "PARENTERAL", im: "PARENTERAL", intravenous: "PARENTERAL", intramuscular: "PARENTERAL", po: "ORAL", oral: "ORAL" });

/** Drops products that FDA lists for other routes only. One without a route on record stays, because it may still fit. */
function byRoute(list: Drug[], text: string): Drug[] {
  const given = new Set(text.toLowerCase().split(/[^a-z]+/).flatMap((w) => (Object.hasOwn(ROUTES, w) ? [ROUTES[w]!] : [])));
  return given.size === 0 ? list : list.filter((d) => {
    const listed = routeKinds(d.route);
    return listed.size === 0 || [...given].some((r) => listed.has(r));
  });
}

const words = (text: string): string[] =>
  readDoses(text)
    .rest.toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w && !NOISE.has(w))
    .map((w) => SYNONYMS[w] ?? w);

const setKey = (tokens: string[]): string => [...new Set(tokens)].sort().join(" ");

function withoutSalts(tokens: string[]): string[] {
  const rest = tokens.filter((t) => !SALTS.has(t));
  return rest.length > 0 ? rest : tokens; // "sodium chloride" is the drug, not a salt of one
}

export interface NameIndex {
  full: Map<string, Drug[]>;
  base: Map<string, Drug[]>;
}

export function buildNameIndex(drugs: Drug[]): NameIndex {
  const full = new Map<string, Drug[]>();
  const base = new Map<string, Drug[]>();
  const add = (map: Map<string, Drug[]>, k: string, d: Drug) => {
    if (!k) return;
    const list = map.get(k);
    if (!list) map.set(k, [d]);
    else if (list.at(-1) !== d) list.push(d);
  };
  for (const d of drugs) {
    for (const name of [d.generic_name, d.brand_or_product_name]) {
      if (!name) continue;
      const tokens = words(name).filter((w) => !(w in FORMS));
      add(full, setKey(tokens), d);
      add(base, setKey(withoutSalts(tokens)), d);
    }
  }
  return { full, base };
}

export type NameMatch = { drugs: Drug[] } | { drugs: []; reason: string };

export function matchName(written: string, index: NameIndex): NameMatch {
  const input = stripPackSize(joinBrandSpellings(written));
  const all = words(input);
  const tokens = all.filter((w) => !(w in FORMS));
  if (tokens.length === 0) return { drugs: [], reason: "No drug name found on this line." };

  const base = withoutSalts(tokens);
  let hits = index.full.get(setKey(tokens));
  if (base.length === tokens.length) {
    // No salt given: accept every salt of the drug.
    hits = index.base.get(setKey(tokens)) ?? hits;
  } else {
    // Salt given but absent from the index entry, e.g. "ciprofloxacin HCl" against "ciprofloxacin".
    hits ??= index.full.get(setKey(base));
  }
  if (tokens.some((t) => t in BRANDS || t in NAME_SYNONYMS)) {
    // An order by brand is usually filled with a generic, so both are possible products.
    const expanded = tokens.flatMap((t) => BRANDS[t] ?? NAME_SYNONYMS[t] ?? [t]);
    const generics = index.full.get(setKey(expanded)) ?? index.base.get(setKey(withoutSalts(expanded))) ?? [];
    const brands = tokens.filter((t) => t in BRANDS);
    const fitting = generics.filter((d) => brands.every((b) => brandRouteFits(b, d.route)));
    const own = hits ?? [];
    const narrow = (list: Drug[]) => (list.length > 0 ? narrowed([...new Set([...own, ...list])], input, all) : null);
    // "Lasix 10 mg/mL vial" is an order for the injection, although Lasix is a tablet. Only the order's own words can say so, and never for a brand that is no tablet: "Caldolor" is a vial.
    const wider = generics.length > fitting.length && brands.every(isOralBrand) ? generics : null;
    const tries = [
      wider && namesInjection(input, all) ? wider : null,
      fitting.length > 0 ? fitting : own,
      wider && readDoses(input).doses.some((d) => d.per?.unit === "ml") ? wider : null,
    ].map((list) => list && narrow(list)).filter((m): m is NameMatch => m !== null);
    const best = tries.find((m) => m.drugs.length > 0) ?? tries[0];
    if (best) return best;
    if (generics.length > 0) return { drugs: [], reason: "Drug found, but not for that route." };
  }
  if (!hits) return { drugs: [], reason: "Drug name not found in this index." };
  return narrowed(hits, input, all);
}

const INJECTED_FORMS = new Set(["inj", "injection", "injectable", "vial", "vials", "syringe", "syringes"]);
/** The order names a vein, a muscle, a vial or a syringe. */
const namesInjection = (input: string, words: string[]): boolean => words.some((w) => INJECTED_FORMS.has(w)) || /\b(iv|im|intravenous|intramuscular|subq|sq|subcutaneous)\b/i.test(input);

/** Keeps the products that fit the form, route and strength of an order. */
function narrowed(hits: Drug[], input: string, all: string[]): NameMatch {
  const inForm = (list: Drug[], given: string[]) => {
    const forms = given.map((w) => FORMS[w]).filter((f): f is string => Boolean(f));
    return list.filter((d) => forms.every((f) => (d.dosage_form ?? "").toUpperCase().includes(f)));
  };
  let byForm = inForm(hits, all.filter((w) => !CONTAINERS.has(w)));
  const contained = inForm(byForm, all.filter((w) => CONTAINERS.has(w)));
  if (contained.length > 0) byForm = contained;
  if (byForm.length === 0) return { drugs: [], reason: "Drug found, but not in that dosage form." };

  const routed = byRoute(byForm, input);
  if (routed.length === 0) return { drugs: [], reason: "Drug found, but not for that route." };

  const wanted = readDoses(input).doses;
  if (wanted.length === 0 && isDoubleStrength(input.toLowerCase().split(/[^a-z]+/))) wanted.push(...readDoses(`${DOUBLE_STRENGTH_MG} mg`).doses);
  const byStrength = routed.filter((d) => {
    const have = comparableDoses(recordDoses(d.strength, d.dosage_form), d.generic_name, wanted.length);
    return wanted.every((w) => have.some((h) => doseMatches(w, h)));
  });
  if (byStrength.length === 0) return { drugs: [], reason: "Drug found, but not at that strength." };
  return { drugs: byStrength };
}
