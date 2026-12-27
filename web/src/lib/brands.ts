import { BRAND_FORMULATIONS } from "./brandFormulations";
import { baseTokens, editDistance, formAgrees, formKind, hasQualifier, isInjected, printedAmounts, QUALIFIERS, routeSet, sameStrength, sameWords, strengthList, substances, substanceTokens, withoutBiologicSuffix } from "./brandTerms";
import { wordTable } from "./lookup";
import type { Drug } from "./types";

/**
 * Common US brand names and the ingredients a reader means by them. FDA lists most
 * generics under their generic name alone, so "Augmentin" would otherwise find
 * nothing. Each ingredient is written as the index spells it.
 */
const TMP_SMX = ["sulfamethoxazole", "trimethoprim"];
const AMOX_CLAV = ["amoxicillin", "clavulanate"];
const NITROFURANTOIN = ["nitrofurantoin"];
const HYDROCODONE_APAP = ["hydrocodone", "acetaminophen"];

export const BRANDS = wordTable({
  augmentin: AMOX_CLAV, amoxil: ["amoxicillin"], bactrim: TMP_SMX, septra: TMP_SMX, sulfatrim: TMP_SMX,
  cipro: ["ciprofloxacin"], levaquin: ["levofloxacin"], avelox: ["moxifloxacin"],
  keflex: ["cephalexin"], omnicef: ["cefdinir"], rocephin: ["ceftriaxone"], ancef: ["cefazolin"], kefzol: ["cefazolin"], ceftin: ["cefuroxime"], maxipime: ["cefepime"], suprax: ["cefixime"],
  zpak: ["azithromycin"], zithromax: ["azithromycin"], biaxin: ["clarithromycin"],
  flagyl: ["metronidazole"], cleocin: ["clindamycin"], vancocin: ["vancomycin"], zyvox: ["linezolid"], cubicin: ["daptomycin"],
  zosyn: ["piperacillin", "tazobactam"], unasyn: ["ampicillin", "sulbactam"], merrem: ["meropenem"], invanz: ["ertapenem"], primaxin: ["imipenem", "cilastatin"],
  doryx: ["doxycycline"], vibramycin: ["doxycycline"], minocin: ["minocycline"], tygacil: ["tigecycline"],
  macrobid: NITROFURANTOIN, macrodantin: NITROFURANTOIN, monurol: ["fosfomycin"], bactroban: ["mupirocin"], rifadin: ["rifampin"],
  // Everyday US brand names across major therapeutic categories
  advil: ["ibuprofen"], motrin: ["ibuprofen"], tylenol: ["acetaminophen"], aleve: ["naproxen"], celebrex: ["celecoxib"],
  voltaren: ["diclofenac"], mobic: ["meloxicam"], toradol: ["ketorolac"], ultram: ["tramadol"], indocin: ["indomethacin"],
  prinivil: ["lisinopril"], zestril: ["lisinopril"], norvasc: ["amlodipine"], cozaar: ["losartan"], lopressor: ["metoprolol"],
  toprol: ["metoprolol"], inderal: ["propranolol"], coreg: ["carvedilol"], tenormin: ["atenolol"], diovan: ["valsartan"],
  lasix: ["furosemide"], cardizem: ["diltiazem"], calan: ["verapamil"], procardia: ["nifedipine"], benicar: ["olmesartan"],
  avapro: ["irbesartan"], micardis: ["telmisartan"], altace: ["ramipril"], aldactone: ["spironolactone"], eliquis: ["apixaban"],
  xarelto: ["rivaroxaban"], plavix: ["clopidogrel"], coumadin: ["warfarin"], lanoxin: ["digoxin"],
  lipitor: ["atorvastatin"], crestor: ["rosuvastatin"], zocor: ["simvastatin"], pravachol: ["pravastatin"], mevacor: ["lovastatin"],
  zetia: ["ezetimibe"], tricor: ["fenofibrate"], vascepa: ["icosapent"],
  glucophage: ["metformin"], glucotrol: ["glipizide"], amaryl: ["glimepiride"], januvia: ["sitagliptin"], tradjenta: ["linagliptin"],
  actos: ["pioglitazone"], jardiance: ["empagliflozin"], farxiga: ["dapagliflozin"], invokana: ["canagliflozin"],
  ozempic: ["semaglutide"], wegovy: ["semaglutide"], rybelsus: ["semaglutide"], trulicity: ["dulaglutide"], victoza: ["liraglutide"],
  mounjaro: ["tirzepatide"], zepbound: ["tirzepatide"],
  zoloft: ["sertraline"], prozac: ["fluoxetine"], lexapro: ["escitalopram"], celexa: ["citalopram"], effexor: ["venlafaxine"],
  pristiq: ["desvenlafaxine"], wellbutrin: ["bupropion"], desyrel: ["trazodone"], cymbalta: ["duloxetine"], paxil: ["paroxetine"],
  remeron: ["mirtazapine"], elavil: ["amitriptyline"], xanax: ["alprazolam"], ativan: ["lorazepam"], klonopin: ["clonazepam"],
  valium: ["diazepam"], buspar: ["buspirone"], seroquel: ["quetiapine"], abilify: ["aripiprazole"], risperdal: ["risperidone"],
  zyprexa: ["olanzapine"], ritalin: ["methylphenidate"], concerta: ["methylphenidate"], adderall: ["amphetamine"],
  vyvanse: ["lisdexamfetamine"], strattera: ["atomoxetine"], ambien: ["zolpidem"],
  neurontin: ["gabapentin"], lyrica: ["pregabalin"], tegretol: ["carbamazepine"], lamictal: ["lamotrigine"], keppra: ["levetiracetam"],
  topamax: ["topiramate"], dilantin: ["phenytoin"], depakote: ["divalproex"], trileptal: ["oxcarbazepine"], imitrex: ["sumatriptan"],
  maxalt: ["rizatriptan"], flexeril: ["cyclobenzaprine"], zanaflex: ["tizanidine"], robaxin: ["methocarbamol"], aricept: ["donepezil"],
  namenda: ["memantine"], sinemet: ["carbidopa", "levodopa"],
  synthroid: ["levothyroxine"], levoxyl: ["levothyroxine"], cytomel: ["liothyronine"], estrace: ["estradiol"], prometrium: ["progesterone"],
  provera: ["medroxyprogesterone"], deltasone: ["prednisone"], decadron: ["dexamethasone"], medrol: ["methylprednisolone"],
  proscar: ["finasteride"], flomax: ["tamsulosin"], fosamax: ["alendronate"],
  prilosec: ["omeprazole"], protonix: ["pantoprazole"], pepcid: ["famotidine"], nexium: ["esomeprazole"], prevacid: ["lansoprazole"],
  aciphex: ["rabeprazole"], zofran: ["ondansetron"], phenergan: ["promethazine"], reglan: ["metoclopramide"], carafate: ["sucralfate"],
  bentyl: ["dicyclomine"], lialda: ["mesalamine"], imodium: ["loperamide"],
  proair: ["albuterol"], ventolin: ["albuterol"], proventil: ["albuterol"], xopenex: ["levalbuterol"], singulair: ["montelukast"],
  flonase: ["fluticasone"], flovent: ["fluticasone"], pulmicort: ["budesonide"], nasonex: ["mometasone"], symbicort: ["budesonide", "formoterol"],
  advair: ["fluticasone", "salmeterol"], zyrtec: ["cetirizine"], xyzal: ["levocetirizine"], claritin: ["loratadine"],
  allegra: ["fexofenadine"], astelin: ["azelastine"], atrovent: ["ipratropium"], spiriva: ["tiotropium"], tessalon: ["benzonatate"],
  mucinex: ["guaifenesin"], benadryl: ["diphenhydramine"],
  diflucan: ["fluconazole"], tamiflu: ["oseltamivir"], valtrex: ["valacyclovir"], zovirax: ["acyclovir"], nizoral: ["ketoconazole"],
  lantus: ["insulin", "glargine"], humalog: ["insulin", "lispro"], novolog: ["insulin", "aspart"],
  vistaril: ["hydroxyzine"], atarax: ["hydroxyzine"], catapres: ["clonidine"], intuniv: ["guanfacine"], minipress: ["prazosin"],
  lioresal: ["baclofen"], miralax: ["polyethylene", "glycol"], kenalog: ["triamcinolone"], cutivate: ["fluticasone"],
  oxycontin: ["oxycodone"], roxicodone: ["oxycodone"], dilaudid: ["hydromorphone"], ofirmev: ["acetaminophen"], caldolor: ["ibuprofen"],
  norco: HYDROCODONE_APAP, vicodin: HYDROCODONE_APAP, lortab: HYDROCODONE_APAP, percocet: ["oxycodone", "acetaminophen"],
  fioricet: ["butalbital", "acetaminophen", "caffeine"], ultracet: ["tramadol", "acetaminophen"], suboxone: ["buprenorphine", "naloxone"],
  entresto: ["sacubitril", "valsartan"], janumet: ["sitagliptin", "metformin"], paxlovid: ["nirmatrelvir", "ritonavir"],
});

/** Where BRANDS is looser than the bottle, so that a search finds every spelling. Used wherever a name is attached to a product. */
export const FULL_INGREDIENTS = wordTable<string[]>({ adderall: ["dextroamphetamine", "amphetamine"] });

/** Names used outside US labels, and shorthand from orders. */
export const NAME_SYNONYMS = wordTable({
  clavulanic: ["clavulanate"], coamoxiclav: AMOX_CLAV, amoxiclav: AMOX_CLAV, cotrimoxazole: TMP_SMX, tmpsmx: TMP_SMX, smxtmp: TMP_SMX, smztmp: TMP_SMX,
  piptazo: ["piperacillin", "tazobactam"], vanco: ["vancomycin"],
  smx: ["sulfamethoxazole"], smz: ["sulfamethoxazole"], tmp: ["trimethoprim"],
  rifampicin: ["rifampin"], rifampin: ["rifampicin"], cefalexin: ["cephalexin"], cefazoline: ["cefazolin"], hcl: ["hydrochloride"], hbr: ["hydrobromide"], sulphate: ["sulfate"],
  paracetamol: ["acetaminophen"], salbutamol: ["albuterol"], adrenaline: ["epinephrine"], frusemide: ["furosemide"],
  lthyroxine: ["levothyroxine"], hctz: ["hydrochlorothiazide"], apap: ["acetaminophen"],
});

/** Spellings that a split on hyphens and spaces would break up. */
export const joinBrandSpellings = (text: string): string =>
  text
    .replace(/\bz[\s-]?pa(?:k|c|ck)s?\b/gi, "zpak")
    .replace(/\bco[\s-](amoxiclav|trimoxazole)\b/gi, "co$1")
    .replace(/\b(tmp|sm[xz])\s*[-/]\s*(tmp|sm[xz])\b/gi, "$1 $2")
    .replace(/\bclavulanic\s+acid\b/gi, "clavulanic")
    .replace(/\bpip(?:eracillin)?\s*[-/ ]\s*tazo\b/gi, "piptazo");

/** "Bactrim DS" is the double-strength tablet, 800 mg with 160 mg. */
export const isDoubleStrength = (words: string[]): boolean =>
  words.includes("ds") && words.some((w) => BRANDS[w] === TMP_SMX || NAME_SYNONYMS[w] === TMP_SMX || TMP_SMX.includes(w));
export const DOUBLE_STRENGTH_MG = 800;

// ---------- brand names beside a product ----------

/** How each name is written on its box. The rest only need a capital. */
const CASED = wordTable({ zpak: "Z-Pak", proair: "ProAir", miralax: "MiraLAX", oxycontin: "OxyContin", buspar: "BuSpar", toprol: "Toprol-XL" });
export const BRAND_DISPLAY: Record<string, string> = wordTable(Object.fromEntries(Object.keys(BRANDS).map((b) => [b, CASED[b] ?? b[0]!.toUpperCase() + b.slice(1)])));

/** Names with products sold over the counter, which this index does not cover. */
export const OTC_AVAILABLE_BRANDS: ReadonlySet<string> = new Set(
  ("tylenol advil motrin aleve voltaren prilosec pepcid nexium prevacid imodium miralax flonase nasonex zyrtec xyzal claritin allegra mucinex benadryl").split(" "),
);

/** The words a bottle of this brand may carry, where one is not the name searched for. A Z-Pak is a pack of Zithromax tablets. */
const SOLD_AS = wordTable({ zpak: "zithromax" });

const recipeOf = (key: string): string[] => FULL_INGREDIENTS[key] ?? BRANDS[key]!;
interface Formulation { line: string; substance: string; routes: Set<string>; kind: string; strengths: string[]; inUse: boolean; ambiguous: boolean; codes: string[] }
const formulations = new Map<string, Formulation[]>();
function formulationsOf(key: string): Formulation[] {
  let list = formulations.get(key);
  if (!list) {
    const name = SOLD_AS[key] ?? key;
    list = (Object.hasOwn(BRAND_FORMULATIONS, name) ? BRAND_FORMULATIONS[name]! : []).map(([line, substance, routes, kind, strengths, flags, codes]) => ({
      line, substance, routes: new Set(routes.split(",")), kind, strengths: strengths.split(" ").filter(Boolean), inUse: !flags.includes("d"), ambiguous: flags.includes("a"), codes: codes.split(" ").filter(Boolean),
    }));
    formulations.set(key, list);
  }
  return list;
}

export interface BrandHintOptions {
  route?: string | null;
  dosageForm?: string | null;
  /** The listing's strength. Leave it out only when the question is not about one strength. Null means FDA gives none, and then nothing matches. */
  strength?: string | null;
  /** The listing's own Orange Book entry, "INGREDIENTS|FORM;ROUTE|STRENGTH|CODE". The only thing that can supply a salt the name leaves out. */
  obGroupId?: string | null;
  max?: number;
  /** Names already on the listing. */
  skip?: (string | null | undefined)[] | string | null;
}

interface Identity { substance: string; certain: boolean; strengths: string[]; codes: string[] }

/**
 * The listing's strengths in the order of its substances. Where it has an Orange
 * Book entry the two must agree, and for a combination only that entry shows which
 * amount belongs to which.
 */
function orderedStrength(strength: string | null | undefined, count: number, ob: string[] | null, kind: string): string | null {
  const given = strengthList(strength);
  if (!given || given.length !== count) return null;
  if (!ob) return count === 1 ? given[0]! : null;
  const [names, printed] = [ob[0]!.split(";"), ob[2]!.split(";")];
  if (names.length !== count || printed.length !== count) return null;
  const left = [...given];
  const amounts = new Map<string, string[]>();
  for (const [i, name] of names.entries()) {
    const said = printedAmounts(printed[i]!);
    const at = left.findIndex((have) => said.some((want) => sameStrength(have, want, kind)));
    const key = substances(name)[0];
    if (at < 0 || key === undefined) return null;
    amounts.set(key, [...(amounts.get(key) ?? []), left.splice(at, 1)[0]!]);
  }
  return substances(ob[0]).map((k) => amounts.get(k)!.shift()!).join("+");
}

/**
 * What the listing's own record says it contains. A name without a salt is no
 * evidence that there is none, so it counts as certain only when the Orange Book
 * entry names the substance too. Null when the sources disagree: on the substance,
 * the route, the form, or a release that the name itself states.
 */
function identityOf(genericName: string, { obGroupId, strength, route, dosageForm }: BrandHintOptions): Identity | null {
  const named = substances(genericName);
  const routes = routeSet(route);
  const kind = formKind(dosageForm, routes);
  if (named.length === 0 || kind === null || !formAgrees(genericName, kind)) return null;
  const ob = obGroupId?.split("|") ?? null;
  const entry = ob && ob.length >= 3 ? ob : null;
  if (entry) {
    const [form, into] = entry[1]!.split(";");
    const listedRoutes = routeSet(into);
    if (formKind(form, listedRoutes) !== kind || ![...routes].some((r) => listedRoutes.has(r))) return null;
  }
  const listed = entry ? substances(entry[0]) : [];
  const words = (list: string[]) => list.flatMap((t) => t.split(" "));
  if (entry && (listed.length !== named.length || !sameWords(baseTokens(words(listed)), baseTokens(words(named))))) return null;
  const saltGiven = hasQualifier(words(named));
  const use = saltGiven || !entry ? named : listed;
  const ordered = orderedStrength(strength, use.length, entry, kind);
  return { substance: use.join("+"), certain: saltGiven || entry !== null, strengths: [...(ordered ? [ordered] : []), ...(entry && ordered ? [`=${entry[2]!.replace(/\s+/g, "").toUpperCase()}`] : [])],
    codes: (entry?.[3] ?? "").split(",").map((c) => c.trim()).filter((c) => /\d$/.test(c)) };
}

const strengthFits = (f: Formulation, have: string[]) => f.strengths.some((s) => have.some((h) => sameStrength(s, h, f.kind)));

/**
 * US brand names FDA lists with this very substance, salt or ester, route, form
 * and, when given, strength. It is a related name and nothing more: the listing is
 * not that brand, and the match says nothing about switching. Whatever is missing,
 * ambiguous or different gives no name at all.
 */
export function commonBrandNames(genericName: string | null | undefined, options: BrandHintOptions = {}): string[] {
  const { route, dosageForm, strength, max = 2, skip } = options;
  const routes = routeSet(route);
  if (!genericName || routes.size === 0 || /PARENTERAL|\bINJECTION\b/i.test(route!)) return [];
  const kind = formKind(dosageForm, routes);
  const own = identityOf(genericName, options);
  if (kind === null || own === null) return [];
  const taken = [skip].flat().filter(Boolean).join(" ").toLowerCase();
  const names: string[] = [];
  for (const key of Object.keys(BRANDS)) {
    if (names.length >= max) break;
    if (SOLD_AS[key]) continue; // a pack, not a name of its own
    const f = formulationsOf(key).find((x) =>
      x.inUse && x.substance === own.substance && (own.certain || !x.ambiguous) && x.kind === kind && [...routes].every((r) => x.routes.has(r)) &&
      // FDA numbers the codes where designs of one substance do not match each other.
      (own.codes.length === 0 || own.codes.some((c) => x.codes.includes(c))) &&
      (strength === undefined || strengthFits(x, own.strengths)));
    if (!f || new RegExp(`\\b${key}\\b`).test(taken)) continue;
    const name = BRAND_DISPLAY[key]!;
    names.push(f.line && !name.toUpperCase().endsWith(f.line.toUpperCase()) ? `${name} ${f.line}` : name);
  }
  return names;
}

const relatedText = (names: string[]) => (names.length === 0 ? null : `Related brand name${names.length > 1 ? "s" : ""}: ${names.join(", ")}`);
/** "Related brand name: Lipitor". Null unless every part of the match is on record. */
export const brandHint = (genericName: string | null | undefined, options: BrandHintOptions = {}): string | null => relatedText(commonBrandNames(genericName, options));

/**
 * False for a product given by a route FDA has never listed for the brand. An
 * order for Caldolor, a vial, can then not be filled with ibuprofen tablets. True
 * where either side leaves the route out, because then nothing rules it out.
 */
export function brandRouteFits(key: string, route: string | null | undefined): boolean {
  const [listed, known] = [routeSet(route), formulationsOf(key)];
  return listed.size === 0 || known.length === 0 || known.some((f) => [...listed].some((r) => f.routes.has(r)));
}

/** FDA has listed the brand as something that is swallowed. */
export const isOralBrand = (key: string): boolean => formulationsOf(key).some((f) => f.routes.has("oral"));

/** Said wherever a related name is shown in full. */
export const RELATED_NAME_NOTE = "A related name only. This listing is not sold under it, and it is a separate product. Do not switch between products because of a shared ingredient; ask your pharmacist or prescriber.";
export const NO_SWITCH_NOTE = "A shared ingredient does not make products interchangeable. Don’t switch without asking your pharmacist or prescriber.";

type Named = Pick<Drug, "generic_name" | "brand_name" | "brand_or_product_name">;
/** Words that FDA's name fields add to a generic name: a release, a device, a route, a diluent, a claim on the box. None of them is a brand. */
const PLAIN_PRODUCT_WORDS = new Set(
  ("mixed salts single entity amphetamine product hydrofluoroalkane diskus kwikpen solostar junior max inhub unit dose sulfa free concentrated buffered compound tabs caps cap tab vial premixed system " +
    "rectal nasal otic sublingual buccal intravenous intramuscular subcutaneous intrathecal insert inserts ultramicrosize infatabs mono ds pm dextrose water saline galaxy containers mucus relief allergy pain reliever " +
    "extended sustained delayed immediate modified dispersible bicarbonate sulfur wash cleanser emollient emulsion oil rinse microsize microsphere volatile viscous spinal sterile bacteriostatic ophthalmic").split(" "),
);
const INGREDIENT_WORDS = new Set(Object.values(BRANDS).flat());

/** Part of the generic name, cut short or misprinted: "sulfamethox", "losortan". */
const isGenericWord = (w: string, generic: readonly string[]): boolean =>
  INGREDIENT_WORDS.has(w) || w in NAME_SYNONYMS || generic.some((g) => g === w || (w.length >= 4 && g.startsWith(w)) || (w.length >= 6 && editDistance(w, g) <= 1) || (w.length >= 7 && g.slice(0, 7) === w.slice(0, 7)));

/** The word that makes a product name a brand. FDA's brand field often repeats the generic name, and then there is none. */
function ownBrandWord(d: Named): { word: string; name: string } | null {
  const generic = substanceTokens(withoutBiologicSuffix(d.generic_name));
  const qualifiers = [...QUALIFIERS];
  const plain = (w: string) => w.length < 3 || PLAIN_PRODUCT_WORDS.has(w) || QUALIFIERS.has(w) || (!(w in BRANDS) && isGenericWord(w, generic)) || (w.length >= 6 && qualifiers.some((q) => editDistance(w, q) <= 1));
  for (const name of [d.brand_name, d.brand_or_product_name]) {
    if (!name) continue;
    const known = new Set(substanceTokens(withoutBiologicSuffix(name)));
    // "Depo-Medrol" is one name, and not Medrol.
    for (const word of name.toLowerCase().split(/[^\p{L}\p{N}-]+/u)) if (word.split("-").some((w) => known.has(w) && !plain(w))) return { word, name: name.trim() };
  }
  return null;
}
export const ownBrandName = (d: Named): string | null => ownBrandWord(d)?.name ?? null;

type Hinted = Named & Pick<Drug, "route" | "dosage_form" | "strength" | "ob_group_id">;
/** Related names for one listing. None for a listing that has a brand of its own. */
export const relatedBrands = (d: Hinted): string[] =>
  // The product name can state a release that the generic name leaves out.
  ownBrandName(d) || [d.brand_name, d.brand_or_product_name].some((n) => !formAgrees(n, formKind(d.dosage_form, routeSet(d.route)) ?? "")) ? [] : commonBrandNames(d.generic_name, { route: d.route ?? null, dosageForm: d.dosage_form, strength: d.strength, obGroupId: d.ob_group_id, skip: [d.brand_name, d.brand_or_product_name] });
export const drugBrandHint = (d: Hinted): string | null => relatedText(relatedBrands(d));

// ---------- a search by brand ----------

export interface BrandMatch {
  key: string;
  brand: string;
  ingredients: string[];
  otcCommon: boolean;
  /** Every route FDA lists the brand for, past or present. */
  expectedRoutes: string[];
}

/** The one brand a search names. Null for none, and for two, which ask about different things. */
export function matchedBrandQuery(query: string): BrandMatch | null {
  const words = joinBrandSpellings(query.slice(0, 500).normalize("NFKC").toLowerCase()).split(/[^\p{L}\p{N}]+/u);
  const keys = [...new Set(words.filter((w) => w in BRANDS))];
  if (keys.length !== 1) return null;
  const key = keys[0]!;
  return { key, brand: BRAND_DISPLAY[key]!, ingredients: recipeOf(key), otcCommon: OTC_AVAILABLE_BRANDS.has(key), expectedRoutes: [...new Set(formulationsOf(key).flatMap((f) => [...f.routes]))].sort() };
}

/**
 * How a product found by a brand relates to that brand:
 * - exact_brand: its own name is that brand.
 * - different_brand: the same ingredients under another brand.
 * - ingredient_only: the same ingredients, by a route and in a form FDA lists for the brand.
 * - ingredient_route_differs: the same ingredients, by another route or in another form.
 * - combination: the ingredients together with others.
 * Null for a different ingredient, which a search can find by part of a word
 * ("esomeprazole" for omeprazole). None of them says that products can be swapped.
 */
export type BrandRelation = "exact_brand" | "different_brand" | "ingredient_only" | "ingredient_route_differs" | "combination";
type Related = Hinted & Pick<Drug, "ingredient_pnecs">;

const fitsRoute = (d: Related, f: Formulation) => {
  const routes = routeSet(d.route);
  return [...routes].some((r) => f.routes.has(r)) && formKind(d.dosage_form, routes) === f.kind;
};

/** What a vial is mixed with. FDA names it beside the drug and does not count it as an active ingredient. */
const DILUENT = /^(?:dextrose|water|chloride sodium|sodium chloride)$/;
/** The active ingredients in a listing's name, without salts, form words, diluents and cut-off repeats. */
function activeWords(names: string[]): string[] {
  const words = names.flatMap((n) => substances(withoutBiologicSuffix(n)))
    .filter((s) => !DILUENT.test(s) && s.split(" ").some((w) => !QUALIFIERS.has(w)))
    .flatMap((s) => baseTokens(s.split(" ")).filter((w) => w !== "dextrose" && w !== "acid"));
  return [...new Set(words)].filter((w, _, all) => !all.some((x) => x !== w && w.length >= 4 && x.startsWith(w)));
}

/** The brand a name field starts with. "Solu-Medrol" starts with another word, so it is not Medrol. */
const startsWithBrand = (name: string | null | undefined, key: string): boolean =>
  joinBrandSpellings((name ?? "").toLowerCase()).split(/[^\p{L}\p{N}]+/u).find(Boolean) === key;

export function brandMatchRelation(d: Related, match: BrandMatch): BrandRelation | null {
  if (/methoxy polyethylene glycol/i.test(d.generic_name)) return null; // a biologic's carrier, not the laxative
  // FDA misspells some generics, so the reviewed ingredient names count too.
  const listed = activeWords([d.generic_name]);
  const reviewed = activeWords((d.ingredient_pnecs ?? []).map((p) => p.ingredient));
  const has = (list: string[]) => match.ingredients.every((i) => list.some((w) => w === i || (i === "rifampin" && w === "rifampicin") || (i === "clavulanate" && w === "clavulanic")));
  const branded = [d.brand_name, d.brand_or_product_name].some((n) => startsWithBrand(n, match.key) || startsWithBrand(n, SOLD_AS[match.key] ?? match.key));
  const contains = has(listed) || has(reviewed);
  if (!contains) return branded ? "exact_brand" : null;
  // One name with two amounts is a mixture that FDA's name field cuts short. Nitrofurantoin comes as two crystals of one drug.
  const amounts = (d.strength ?? "").split(/\s\+\s/).length;
  const hidden = match.ingredients.length === 1 && amounts > 1 && match.ingredients[0] !== "nitrofurantoin";
  if (hidden || (has(listed) ? listed : reviewed).length > match.ingredients.length) return "combination";
  if (branded) return "exact_brand";
  if (ownBrandName(d)) return "different_brand";
  const known = formulationsOf(match.key);
  return known.length > 0 && !known.some((f) => fitsRoute(d, f)) ? "ingredient_route_differs" : "ingredient_only";
}

/** The salt or ester, route and form are all on record for the brand. For order in a list, not for a claim. */
export function brandFormOnRecord(d: Related, match: BrandMatch): boolean {
  const own = identityOf(d.generic_name, { obGroupId: d.ob_group_id, route: d.route, dosageForm: d.dosage_form });
  return own !== null && formulationsOf(match.key).some((f) => fitsRoute(d, f) && f.substance === own.substance && (own.certain || !f.ambiguous));
}

/**
 * Order for a search by brand: that brand, then the same ingredient with its salt,
 * route and form on record for the brand, then what differs in more and more ways.
 * It puts "Flonase" on the nasal propionate sprays, not on the inhaled furoate.
 */
export function brandOrder(d: Related, match: BrandMatch): number {
  const relation = brandMatchRelation(d, match);
  if (relation === "exact_brand") return 0;
  if (relation === "ingredient_only") return brandFormOnRecord(d, match) ? 1 : 2;
  return relation === "different_brand" ? 3 : relation === "ingredient_route_differs" ? 4 : relation === "combination" ? 5 : 6;
}

const listText = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);
export const ingredientText = (match: BrandMatch): string => (match.ingredients[0] === "insulin" ? match.ingredients.join(" ") : match.ingredients[0] === "polyethylene" ? "polyethylene glycol" : listText(match.ingredients));

/** Route and form in plain words. Never left out: a vial must not read like a tablet. */
export const routeText = (route: string | null | undefined): string => (route ? route.toLowerCase().replace("respiratory (inhalation)", "inhalation").replace("auricular (otic)", "ear") : "route not listed");

const formText = (kind: string | null): string =>
  kind === null ? "form not listed" : kind.endsWith(" er") ? `extended-release ${kind.slice(0, -3)}` : kind.endsWith(" dr") ? `delayed-release ${kind.slice(0, -3)}` : kind === "odt" ? "disintegrating tablet" : kind === "chewable" ? "chewable tablet" : kind;
const soldName = (match: BrandMatch) => (SOLD_AS[match.key] ? BRAND_DISPLAY[SOLD_AS[match.key]!]! : match.brand);
/** What keeps a product off the brand's list: the route, or the form where the route agrees. */
const difference = (d: Related, match: BrandMatch): string =>
  isInjected(d.route, d.dosage_form) && !match.expectedRoutes.some((r) => routeSet(d.route).has(r)) ? "injection"
    : [...routeSet(d.route)].some((r) => match.expectedRoutes.includes(r)) ? formText(formKind(d.dosage_form, routeSet(d.route)))
      : routeText(d.route);

/** The relation in words, for the row. It names what differs and what is not known. */
export function brandMatchTag(d: Related, match: BrandMatch): string {
  const what = ingredientText(match);
  switch (brandMatchRelation(d, match)) {
    case "exact_brand":
      return `Sold as ${ownBrandName(d) ?? soldName(match)}`;
    case "different_brand":
      return `Different brand (${ownBrandName(d)})`;
    case "combination":
      return `Combination containing ${what}`;
    case "ingredient_route_differs":
      return `Contains ${what} · ${difference(d, match)}, not how FDA lists ${match.brand}`;
    case "ingredient_only":
      return `Contains ${what} · not sold as ${match.brand}${brandFormOnRecord(d, match) ? "" : " · salt or form not matched"}`;
    default:
      return "Different ingredient, similar name";
  }
}

export interface BrandBreakdown { total: number; counts: Record<BrandRelation | "other", number>; routes: string[]; names: string[] }
export function brandBreakdown(drugs: Related[], match: BrandMatch): BrandBreakdown {
  const counts = { exact_brand: 0, different_brand: 0, ingredient_only: 0, ingredient_route_differs: 0, combination: 0, other: 0 };
  const [routes, names] = [new Map<string, number>(), new Map<string, number>()];
  const add = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
  for (const d of drugs) {
    const relation = brandMatchRelation(d, match);
    counts[relation ?? "other"]++;
    if (relation === "ingredient_route_differs") add(routes, difference(d, match));
    if (relation === "different_brand") add(names, titled(ownBrandWord(d)!.word));
  }
  const top = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([k]) => k);
  return { total: drugs.length, counts, routes: top(routes), names: top(names) };
}
const titled = (word: string) => word.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join("-");

/** What a brand search found, in counts. The banner shows it and a screen reader hears the same words. */
export function brandSummary({ total, counts: c, routes, names }: BrandBreakdown, match: BrandMatch): { lead: string; rest: string; otc: string | null } {
  const n = (x: number) => x.toLocaleString("en-US");
  const [what, sold] = [ingredientText(match), SOLD_AS[match.key] ? `${soldName(match)} (a ${match.brand} is a pack of its tablets)` : match.brand];
  const lead = c.exact_brand > 0
    ? `${n(c.exact_brand)} of ${n(total)} ${total === 1 ? "product" : "products"} ${c.exact_brand === 1 ? "is" : "are"} sold as ${sold}.`
    : total === 1 ? `This product is not ${sold}.` : `None of these ${n(total)} products is ${sold}.`;
  const parts = [
    c.ingredient_only > 0 && `${n(c.ingredient_only)} contain${c.ingredient_only === 1 ? "s" : ""} ${what} without that brand name`,
    c.different_brand > 0 && `${n(c.different_brand)} ${c.different_brand === 1 ? "is" : "are"} sold under other brand names (${names.join(", ")})`,
    c.ingredient_route_differs > 0 && `${n(c.ingredient_route_differs)} contain${c.ingredient_route_differs === 1 ? "s" : ""} ${what} in another route or form (${routes.join(", ")})`,
    c.combination > 0 && `${n(c.combination)} combine${c.combination === 1 ? "s" : ""} ${what} with other ingredients`,
    c.other > 0 && `${n(c.other)} ${c.other === 1 ? "has" : "have"} a different ingredient with a similar name`,
  ].filter((p): p is string => typeof p === "string");
  return { lead, rest: parts.length > 0 ? `${parts.join("; ")}.` : "", otc: match.otcCommon ? `${match.brand} is ${c.exact_brand > 0 ? "also " : ""}sold over the counter, which this index doesn’t cover.` : null };
}
