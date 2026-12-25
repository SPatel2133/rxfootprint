import { doseMatches, readDoses, recordDoses } from "./doses";
import type { Drug } from "./types";

/**
 * Matches free-text drug names ("Amox/clav 875-125 mg tab") to index records.
 * Deliberately strict: "amoxicillin-clavulanate" must never resolve to plain
 * amoxicillin, and "metoprolol tartrate" never to the succinate.
 */

const SALTS = new Set(
  ("sodium potassium calcium magnesium hydrochloride hydrobromide hyclate monohydrate dihydrate trihydrate hydrate " +
    "anhydrous sulfate tartrate succinate maleate mesylate besylate fumarate acetate citrate phosphate " +
    "chloride bicarbonate carbonate gluconate axetil proxetil").split(" "),
);

const SYNONYMS: Record<string, string> = { hcl: "hydrochloride", hbr: "hydrobromide", sulphate: "sulfate", clav: "clavulanate", amox: "amoxicillin" };

const NOISE = new Set("and with for oral iv im po usp bp the in of mg mcg ug ml iu unit units kg per".split(" "));

/** Word in the input → text the record's dosage form must contain. */
const FORMS: Record<string, string> = {
  cap: "CAPSULE", caps: "CAPSULE", capsule: "CAPSULE", capsules: "CAPSULE",
  tab: "TABLET", tabs: "TABLET", tablet: "TABLET", tablets: "TABLET",
  susp: "SUSPENSION", suspension: "SUSPENSION",
  inj: "INJECT", injection: "INJECT", injectable: "INJECT", vial: "INJECT", vials: "INJECT",
  soln: "SOLUTION", solution: "SOLUTION",
  cream: "CREAM", ointment: "OINTMENT", gel: "GEL",
  er: "EXTENDED", xr: "EXTENDED", sr: "EXTENDED", extended: "EXTENDED",
  dr: "DELAYED", ec: "DELAYED", delayed: "DELAYED",
  release: "RELEASE", film: "", coated: "", powder: "",
};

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

export function matchName(input: string, index: NameIndex): NameMatch {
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
  if (!hits) return { drugs: [], reason: "Drug name not found in this index." };

  const forms = all.map((w) => FORMS[w]).filter((f): f is string => Boolean(f));
  const byForm = hits.filter((d) => forms.every((f) => (d.dosage_form ?? "").toUpperCase().includes(f)));
  if (byForm.length === 0) return { drugs: [], reason: "Drug found, but not in that dosage form." };

  const wanted = readDoses(input).doses;
  const byStrength = byForm.filter((d) => {
    const have = recordDoses(d.strength, d.dosage_form);
    return wanted.every((w) => have.some((h) => doseMatches(w, h)));
  });
  if (byStrength.length === 0) return { drugs: [], reason: "Drug found, but not at that strength." };
  return { drugs: byStrength };
}
