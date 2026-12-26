import { BRANDS, DOUBLE_STRENGTH_MG, isDoubleStrength, joinBrandSpellings, NAME_SYNONYMS } from "../brands";
import { comparableDoses, doseMatches, readDoses, recordDoses, type Dose } from "../doses";
import { FORMS, SALTS } from "../drugNames";
import { stripPackSize } from "../packSize";
import { editDistance } from "../search";
import { normalizeDin, NPN_NOTE, PIN_NOTE, type DinReading } from "./din";
import { hasPnec, ingredientList, strengthList } from "./product";
import type { CanadaDrugRecord } from "./types";

export type CanadaFilter = "all" | "j01" | "critical" | "pnec";

export const CANADA_FILTERS: { id: CanadaFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "j01", label: "Systemic (ATC J01)" },
  { id: "critical", label: "Critical / Vulnerable list" },
  { id: "pnec", label: "With PNEC target" },
];

export const matchesCanadaFilter = (d: CanadaDrugRecord, filter: CanadaFilter): boolean =>
  filter === "all" || (filter === "j01" ? d.is_systemic_j01 : filter === "critical" ? d.critical_vulnerable : hasPnec(d));

const AMOX_CLAV = ["amoxicillin", "clavulan"];
const PIP_TAZO = ["piperacillin", "tazobactam"];
const TMP_SMX = ["sulfamethoxazole", "trimethoprim"];

/** Brands known in Canada. A name off the market still points to the drug the reader means. */
const CANADIAN_BRANDS: Record<string, string[]> = {
  clavulin: AMOX_CLAV, novamoxin: ["amoxicillin"], tazocin: PIP_TAZO, cotrim: TMP_SMX, dalacin: ["clindamycin"], fucidin: ["fusi"], keflex: ["cephalexin"],
  ceporex: ["cephalexin"], penbritin: ["ampicillin"], cefzil: ["cefprozil"], duricef: ["cefadroxil"], tobi: ["tobramycin"], flagystatin: ["metronidazole"],
  avelox: ["moxifloxacin"], ceclor: ["cefaclor"], fortaz: ["ceftazidime"], claforan: ["cefotaxime"], pvf: ["penicillin"], macrobid: ["nitrofurantoin"], bicillin: ["penicillin", "benzathine"],
};

const SPELLINGS: Record<string, string[]> = {
  clavulanate: ["clavulan"], clavulanic: ["clavulan"], clav: ["clavulan"], amox: ["amoxicillin"], amoxi: ["amoxicillin"], pip: ["piperacillin"], tazo: ["tazobactam"], piptazo: PIP_TAZO,
  cefalexin: ["cephalexin"], cephalexin: ["cefalexin"], cefazoline: ["cefazolin"], sulfa: ["sulfamethoxazole"], coamoxiclav: AMOX_CLAV, amoxiclav: AMOX_CLAV,
};

/** Form and route words, English and French, and the text the record must hold. Any one is enough. */
const SHORTHAND: Record<string, string[]> = {
  ...Object.fromEntries(Object.entries(FORMS).flatMap(([w, f]) => (f ? [[w, [f]]] : []))),
  pill: ["TABLET", "CAPSULE"], pills: ["TABLET", "CAPSULE"], liquid: ["LIQUID", "SUSPENSION", "SOLUTION", "SYRUP"],
  iv: ["INTRAVENOUS"], im: ["INTRAMUSCULAR"], po: ["ORAL"], eye: ["OPHTHALMIC"], ear: ["OTIC"],
  vial: ["INJECT", "POWDER FOR SOLUTION", "INTRAVENOUS", "INTRAMUSCULAR"], vials: ["INJECT", "POWDER FOR SOLUTION", "INTRAVENOUS", "INTRAMUSCULAR"],
  inj: ["INJECT", "INTRAVENOUS", "INTRAMUSCULAR"], injection: ["INJECT", "INTRAVENOUS", "INTRAMUSCULAR"], injectable: ["INJECT", "INTRAVENOUS", "INTRAMUSCULAR"],
  comprime: ["TABLET"], comprimes: ["TABLET"], gelule: ["CAPSULE"], gelules: ["CAPSULE"], creme: ["CREAM"], onguent: ["OINTMENT"], poudre: ["POWDER"], orale: ["ORAL"],
};

const FILLER = new Set("and with for of the a in mg mcg ug g ml m mc iu unit units usp generic strength medicine ds din et de la le pour each per".split(" "));

const plain = (text: string) => text.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase();
const splitWords = (text: string): string[] => plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export interface CanadaEntry {
  drug: CanadaDrugRecord;
  ingredients: string;
  /** Words of the ingredient and brand names. */
  names: string[];
  /** Words of the ingredients alone, for spelling and for telling one drug from another. */
  substances: string[];
  /** DIN owner, form, route, class and schedule. */
  others: string[];
  formRoute: string;
  doses: Dose[];
}

export interface CanadaIndex {
  entries: CanadaEntry[];
  byDin: ReadonlyMap<string, CanadaDrugRecord>;
  entryOf: ReadonlyMap<string, CanadaEntry>;
  /** Every ingredient word, with how many products use it. */
  substances: ReadonlyMap<string, number>;
}

const cache = new WeakMap<CanadaDrugRecord[], CanadaIndex>();

export function canadaIndex(drugs: CanadaDrugRecord[]): CanadaIndex {
  const kept = cache.get(drugs);
  if (kept) return kept;
  const entries = drugs
    .map((drug): CanadaEntry => {
      const substances = [...new Set(drug.ingredients.flatMap((i) => splitWords(i.name)))];
      return {
        drug,
        ingredients: ingredientList(drug),
        substances,
        names: [...new Set([...substances, ...splitWords(drug.brand_name)])],
        others: [...new Set([drug.din_owner, drug.dosage_form, drug.route, drug.atc_code ?? "", drug.atc_name ?? "", drug.schedule].flatMap(splitWords))],
        formRoute: `${drug.dosage_form} ${drug.route}`.toUpperCase(),
        doses: recordDoses(strengthList(drug), drug.dosage_form),
      };
    })
    .sort(
      (a, b) =>
        Number(b.drug.is_systemic_j01) - Number(a.drug.is_systemic_j01) || a.ingredients.localeCompare(b.ingredients) ||
        a.drug.brand_name.localeCompare(b.drug.brand_name) || a.drug.din.localeCompare(b.drug.din),
    );
  const substances = new Map<string, number>();
  for (const e of entries) for (const w of e.substances) if (w.length >= 4 && !SALTS.has(w)) substances.set(w, (substances.get(w) ?? 0) + 1);
  const index: CanadaIndex = { entries, byDin: new Map(drugs.map((d) => [d.din, d])), entryOf: new Map(entries.map((e) => [e.drug.din, e])), substances };
  cache.set(drugs, index);
  return index;
}

const MIN_INSIDE = 4;
const inWords = (words: string[], t: string) => words.some((w) => w.startsWith(t) || (t.length >= MIN_INSIDE && w.includes(t)));

interface Term {
  word: string;
  inName: (e: CanadaEntry) => boolean;
  elsewhere: (e: CanadaEntry) => boolean;
  form: boolean;
  salt: boolean;
  brand: boolean;
}

/** US recipes spell the inhibitor "clavulanate". Health Canada lists clavulanic acid. */
const stem = (recipe: string[]) => recipe.map((w) => (w === "clavulanate" ? "clavulan" : w));

function termFor(word: string): Term {
  const texts = SHORTHAND[word];
  const own = CANADIAN_BRANDS[word] ?? (BRANDS[word] && stem(BRANDS[word]));
  const known = own ?? SPELLINGS[word] ?? (NAME_SYNONYMS[word] && stem(NAME_SYNONYMS[word]));
  // "ciprofloxacine" and "amoxicilline" are the French names.
  const french = !known && word.length > 7 && word.endsWith("e") ? word.slice(0, -1) : null;
  return {
    word,
    inName: (e) => inWords(e.names, word) || (known !== undefined && known.every((i) => inWords(e.names, i))) || (french !== null && inWords(e.names, french)),
    elsewhere: (e) => (texts ? texts.some((t) => e.formRoute.includes(t)) : inWords(e.others, word)),
    form: texts !== undefined,
    salt: SALTS.has(word) || word === "acid",
    brand: own !== undefined,
  };
}

interface Query {
  terms: Term[];
  doses: Dose[];
  dins: string[];
}

function readQuery(query: string): Query {
  const dins: string[] = [];
  const text = stripPackSize(joinBrandSpellings(query.normalize("NFKC").toLowerCase()))
    // An eight-digit number, or a seven-digit one that lost its zero, typed beside a name. Never a strength unless a unit follows.
    .replace(/(?<![\d.,-])\d{7,8}(?![\d.,-]|\s*(?:mg|mcg|g|ml|units?|iu)\b)/g, (code) => {
      dins.push(code.padStart(8, "0"));
      return " ";
    });
  const { doses, rest } = readDoses(text);
  const words = splitWords(rest);
  if (doses.length === 0 && isDoubleStrength(words)) doses.push(...readDoses(`${DOUBLE_STRENGTH_MG} mg`).doses);
  const useful = words.filter((w) => !FILLER.has(w));
  return { terms: (useful.length > 0 || doses.length + dins.length > 0 ? useful : words).map(termFor), doses, dins };
}

const hasDose = (e: CanadaEntry, want: Dose, wanted: number) =>
  comparableDoses(e.doses, e.ingredients, wanted).some((d) => doseMatches(want, d)) || (want.dimension === null && [...e.names, ...e.others].includes(String(want.raw)));

const ingredientCount = (e: CanadaEntry) => new Set(e.drug.ingredients.map((i) => i.name)).size;

function rank(entries: CanadaEntry[], terms: Term[]): CanadaDrugRecord[] {
  const naming = terms.filter((t) => !t.form);
  const score = (e: CanadaEntry) =>
    (naming.length > 0 && naming.every((t) => t.inName(e)) ? 4 : 0) + (naming.some((t) => t.brand && e.names.includes(t.word)) ? 2 : 0) + 1 / ingredientCount(e);
  return entries.map((e, i) => ({ e, i, s: score(e) })).sort((a, b) => b.s - a.s || a.i - b.i).map(({ e }) => e.drug);
}

function findText(index: CanadaIndex, query: string): CanadaDrugRecord[] {
  const q = readQuery(query);
  if (q.terms.length + q.doses.length + q.dins.length === 0) return [];
  const find = (terms: Term[]) =>
    index.entries.filter((e) => q.dins.every((d) => e.drug.din === d) && terms.every((t) => t.inName(e) || t.elsewhere(e)) && q.doses.every((d) => hasDose(e, d, q.doses.length)));
  let found = find(q.terms);
  const saltless = q.terms.filter((t) => !t.salt);
  if (found.length === 0 && saltless.length > 0 && saltless.length < q.terms.length) found = find(saltless);
  return rank(found, q.terms);
}

/** A number on its own, with or without its label: "DIN 0229 2270", "2292270", "NPN 80012345". */
const CODE_ONLY = /^\s*#?(?:(?:din[\s-]*hm|din|npn|pin)(?![a-z])[\s.:#-]*)?\d[\d\s,.\u2010-\u2015\u2212-]*$/i;
export const isCodeQuery = (query: string): boolean => CODE_ONLY.test(query.normalize("NFKC"));

export interface CanadaResults {
  drugs: CanadaDrugRecord[];
  /** How a number was read, for the note above the results. */
  reading: DinReading | null;
}

/**
 * A full number either is a DIN in this index or finds nothing. It never falls
 * back to a drug whose number merely resembles it.
 */
export function searchCanada(index: CanadaIndex, query: string): CanadaResults {
  if (!query.trim()) return { drugs: index.entries.map((e) => e.drug), reading: null };
  if (!isCodeQuery(query)) return { drugs: findText(index, query), reading: null };

  const typed = query.normalize("NFKC").replace(/\D/g, "");
  const reading = normalizeDin(query, index.byDin);
  if (reading.kind === "din" && index.byDin.has(reading.din)) return { drugs: [index.byDin.get(reading.din)!], reading };
  if (typed.length >= 8 || reading.kind === "npn" || reading.kind === "pin") return { drugs: [], reading };
  // Still typing: the start of a DIN, with its zeros or without them.
  const starting = index.entries.filter(({ drug: { din } }) => (typed.startsWith("0") ? din.startsWith(typed) : typed.length >= 3 && din.replace(/^0+/, "").startsWith(typed))).map((e) => e.drug);
  // "500" may be a strength as well.
  const byStrength = typed.length < 5 && !/^\s*#?(?:din|npn|pin)/i.test(query) ? findText(index, query) : [];
  return { drugs: [...new Set([...byStrength, ...starting])], reading: typed.length >= 5 ? reading : null };
}

/** Why a number found nothing, in one sentence. */
export function codeExplanation(reading: DinReading | null): string | null {
  switch (reading?.kind) {
    case "npn":
      return NPN_NOTE;
    case "pin":
      return PIN_NOTE;
    case "invalid":
      return reading.reason;
    case "din":
      return `DIN ${reading.din} is not in this antibiotic index. It may be a valid DIN for another kind of drug, or for a product no longer marketed.`;
    default:
      return null;
  }
}

/** Words to offer when a search finds nothing. Each one does find something. */
export function suggestCanada(index: CanadaIndex, query: string, max = 3): string[] {
  if (!query.trim() || isCodeQuery(query) || findText(index, query).length > 0) return [];
  const words = splitWords(readDoses(query.toLowerCase()).rest).filter((w) => !FILLER.has(w));
  const unknown = words.find((w) => w.length >= 4 && !index.entries.some((e) => termFor(w).inName(e) || termFor(w).elsewhere(e)));
  if (!unknown) {
    const nameOnly = words.filter((w) => !(w in SHORTHAND)).join(" ");
    return nameOnly && plain(nameOnly) !== plain(query.trim()) && findText(index, nameOnly).length > 0 ? [nameOnly] : [];
  }
  const limit = unknown.length < 5 ? 1 : unknown.length < 9 ? 2 : 3;
  return [...index.substances]
    .map(([w, n]) => ({ w, n, d: editDistance(unknown, w) }))
    .filter(({ d }) => d <= limit)
    .sort((a, b) => a.d - b.d || b.n - a.n)
    .slice(0, max)
    .map(({ w }) => w);
}

/**
 * True when a line's own words name an antibiotic, and it is not the one the DIN
 * stands for. A mistyped DIN can be a valid DIN for something else.
 */
export function namesAnotherDrug(name: string, drug: CanadaDrugRecord, index: CanadaIndex): boolean {
  const entry = index.entryOf.get(drug.din);
  const terms = splitWords(readDoses(joinBrandSpellings(name.toLowerCase())).rest).filter((w) => w.length >= 4 && !FILLER.has(w) && !SALTS.has(w) && !(w in SHORTHAND)).map(termFor);
  if (!entry || terms.some((t) => t.inName(entry))) return false;
  return terms.some((t) => index.substances.has(t.word) || (t.brand && index.entries.some((e) => t.inName(e))));
}
