/**
 * Reads FDA names, routes, forms and strengths the same way for a listing and for
 * a brand, so the two can be compared. scripts/build-brands.mjs and brands.ts both
 * use it. Anything it cannot read comes back empty or null, never as a guess.
 */

/** Salts, esters and hydrates. Two products that differ in one of these are not the same substance. */
export const QUALIFIERS = new Set(
  ("sodium disodium monosodium potassium calcium magnesium zinc strontium hydrochloride dihydrochloride hydrobromide hyclate " +
    "monohydrate dihydrate trihydrate tetrahydrate pentahydrate hexahydrate heptahydrate hemihydrate sesquihydrate hydrate anhydrous " +
    "sulfate bisulfate hydrogen tartrate bitartrate succinate hemisuccinate maleate mesylate dimesylate besylate tosylate fumarate hemifumarate acetate diacetate " +
    "citrate phosphate diphosphate monophosphate chloride bromide carbonate gluconate lactate nitrate oxalate stearate benzoate pamoate " +
    "axetil proxetil propionate dipropionate furoate valerate acetonide xinafoate trifenatate saccharate aspartate medoxomil cilexetil cypionate " +
    "enanthate decanoate caproate undecanoate ethylsuccinate estolate palmitate butyrate pivalate etabonate erbumine lysine arginine tromethamine " +
    "meglumine epolamine camsylate edisylate isethionate napsylate mofetil disoproxil alafenamide hippurate ethyl etexilate " +
    // The size of the crystals sets Macrodantin apart from Macrobid. The last two are FDA's own misprints of hydrochloride, which we do not correct into a match.
    "macrocrystals macrocrystal macrocrystalline lauroxil hexacetonide hci hydchloride").split(" "),
);

const SPELLINGS: [RegExp, string][] = [
  [/\bethinyl\s+estradiol\b/g, "ethinylestradiol"], [/\bhcl\b/g, "hydrochloride"], [/\bhbr\b/g, "hydrobromide"], [/\bapap\b/g, "acetaminophen"], [/\bsulphate\b/g, "sulfate"],
];
/** Words in FDA's names that describe the package or the form, never the substance. */
const NOISE = new Set(
  ("and with in for of the a an w usp nf oral tablet tablets capsule capsules injection injectable solution suspension syrup elixir liquid cream ointment gel lotion " +
    "spray film coated extended delayed release er xr sr dr ec odt orally disintegrating chewable hfa inhalation aerosol powder nasal topical ophthalmic " +
    "drops cii ciii civ cll cv c d r i v iv rx only strength regular extra mg mcg ug ml g gm unit units kit pack " +
    "xl la cd xt tm intensol susp foam granules granule transdermal vaginal dispersible pediatric percent").split(" "),
);

const tokenCache = new Map<string, string[]>();

/** The words that name the substance, sorted, with salts, esters and hydrates kept. */
export function substanceTokens(name: string | null | undefined): string[] {
  if (!name) return [];
  let tokens = tokenCache.get(name);
  if (!tokens) {
    let text = name.normalize("NFKC").toLowerCase();
    for (const [from, to] of SPELLINGS) text = text.replace(from, to);
    tokens = [...new Set(text.split(/[^\p{L}\p{N}]+/u).filter((w) => w && !/\d/.test(w) && !NOISE.has(w)))].sort();
    tokenCache.set(name, tokens);
  }
  return tokens;
}

/** The FDA suffix that sets one biological apart from another ("insulin glargine-yfgn"). */
export const withoutBiologicSuffix = (name: string): string => name.replace(/\b(insulin\s+[a-z]+)-[a-z]{4}\b/gi, "$1");

/** The substance without its salt, ester or hydrate. "Sodium chloride" is the substance itself. */
export function baseTokens(tokens: readonly string[]): string[] {
  const base = tokens.filter((t) => !QUALIFIERS.has(t));
  return base.length > 0 ? base : [...tokens];
}

export const hasQualifier = (tokens: readonly string[]): boolean => tokens.some((t) => QUALIFIERS.has(t)) && baseTokens(tokens).length < tokens.length;

export const sameWords = (a: readonly string[], b: readonly string[]): boolean => {
  const [x, y] = [new Set(a), new Set(b)];
  return x.size === y.size && [...x].every((w) => y.has(w));
};

/** Edits between two words, counting two swapped letters as one. */
export function editDistance(a: string, b: string): number {
  let [older, old]: [number[], number[]] = [[], Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const swap = i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? older[j - 2]! + 1 : Infinity;
      row[j] = Math.min(old[j]! + 1, row[j - 1]! + 1, old[j - 1]! + Number(a[i - 1] !== b[j - 1]), swap);
    }
    [older, old] = [old, row];
  }
  return old[b.length]!;
}

/** Routes by one name each. "INJECTION" in the Orange Book means a vein or a muscle, and never says which. */
export function routeSet(route: string | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const part of (route ?? "").toUpperCase().split(",").map((p) => p.trim()).filter(Boolean)) {
    if (part === "INJECTION" || part === "PARENTERAL") out.add("intravenous").add("intramuscular");
    else if (/INHALATION/.test(part)) out.add("inhalation");
    else if (/OTIC/.test(part)) out.add("otic");
    else out.add(part.toLowerCase());
  }
  return out;
}

const INJECTED = new Set(["intravenous", "intramuscular", "subcutaneous", "intrathecal", "epidural", "intradermal", "intra-articular", "intralesional", "infiltration", "perineural", "intravitreal"]);
export const isInjected = (route: string | null | undefined, form: string | null | undefined): boolean => /INJECT/i.test(form ?? "") || [...routeSet(route)].some((r) => INJECTED.has(r));

const LIQUID = /SOLUTION|SUSPENSION|SYRUP|ELIXIR|LIQUID|CONCENTRATE|GRANULE|POWDER|DROPS|EMULSION/;
const SKIN = ["CREAM", "OINTMENT", "LOTION", "GEL", "SHAMPOO", "SUPPOSITORY", "SPRAY", "AEROSOL"] as const;

/** Dosage forms that are taken the same way, by one name each. Release is part of the form: a 24-hour tablet is not a plain one. */
export function formKind(form: string | null | undefined, routes: ReadonlySet<string>): string | null {
  const f = (form ?? "").toUpperCase();
  if (!f || /\bKIT\b/.test(f)) return null;
  const release = /EXTENDED|SUSTAINED|CONTROLLED/.test(f) ? " er" : /DELAYED|ENTERIC/.test(f) ? " dr" : "";
  if (/INJECT/.test(f)) return `injection${release}`;
  if ([...routes].some((r) => INJECTED.has(r))) return /SOLUTION|SUSPENSION|POWDER|EMULSION/.test(f) ? `injection${release}` : null;
  if (/TABLET/.test(f)) return `${/DISINTEGRATING/.test(f) ? "odt" : /CHEWABLE/.test(f) ? "chewable" : /EFFERVESCENT/.test(f) ? "effervescent" : /FOR SUSPENSION/.test(f) ? "tablet for suspension" : "tablet"}${release}`;
  if (/CAPSULE/.test(f)) return `capsule${release}`;
  if (/PATCH|SYSTEM/.test(f)) return "patch";
  if (/FILM/.test(f)) return "film";
  // "INHALANT" can be a liquid or a dry powder, so it names no form.
  if (routes.has("inhalation")) return /AEROSOL|SPRAY/.test(f) ? "aerosol" : /POWDER/.test(f) ? "inhaled powder" : LIQUID.test(f) ? "inhaled liquid" : null;
  for (const s of SKIN) if (f.includes(s)) return s.toLowerCase();
  if (LIQUID.test(f)) return `liquid${release}`;
  return null;
}

/**
 * The release or tablet kind that a product's name states ("bupropion SR",
 * "aripiprazole orally disintegrating"). Null when it states none.
 */
export function statedForm(name: string | null | undefined): "er" | "dr" | "odt" | "chewable" | null {
  const n = (name ?? "").toLowerCase().replace(/[-/]/g, " ");
  if (/\bodt\b|disintegrating/.test(n)) return "odt";
  if (/\bchewable\b/.test(n)) return "chewable";
  if (/\b(extended|sustained|controlled|prolonged|modified)\b|\b(er|xr|sr|cr|xl|la|cd|xt|24\s*hr?|12\s*hr?)\b/.test(n)) return "er";
  if (/\bdelayed\b|\benteric\b|\bd\s*r\b|\bec\b/.test(n)) return "dr";
  return null;
}
/** False when a name states a release or a kind of tablet that the form does not have. */
export function formAgrees(name: string | null | undefined, kind: string): boolean {
  const said = statedForm(name);
  return said === null || (said === "er" || said === "dr" ? kind.endsWith(` ${said}`) : kind.startsWith(said));
}

const MASS: Record<string, number> = { kg: 1e6, g: 1000, mg: 1, ug: 1e-3, mcg: 1e-3, "µg": 1e-3, "μg": 1e-3, ng: 1e-6 };
const VOLUME: Record<string, number> = { ml: 1, l: 1000 };
/** Kept apart, because nothing in a listing shows that one kind of unit equals another. */
const UNITS: Record<string, string> = { u: "u", "[iu]": "iu", "[usp'u]": "uspu" };
const PART = /^(\d+(?:\.\d+)?|\.\d+)\s*([^\s\d/]+)(?:\s*\/\s*(\d+(?:\.\d+)?|\.\d+)?\s*([^\s\d/]+)?)?$/;
/** Only takes out rounding noise from the change of unit. */
const exact = (n: number) => Number(n.toPrecision(9));

export interface StrengthPart {
  /** "10mg" */
  amount: string;
  /** "/5ml", "/24h", or "" for an amount in one whole tablet, capsule or spray. */
  per: string;
}

/**
 * One amount as FDA wrote it, with its denominator kept word for word. Null when
 * any part cannot be read. A denominator is never dropped, so "10 mg/mL" and
 * "0.1 mg/24h" can never pass for an amount in one tablet.
 */
export function strengthPart(text: string): StrengthPart | null {
  const m = PART.exec(text.trim());
  if (!m) return null;
  const unit = m[2]!.toLowerCase();
  const amount = Object.hasOwn(MASS, unit) ? `${exact(Number(m[1]) * MASS[unit]!)}mg` : Object.hasOwn(UNITS, unit) ? `${exact(Number(m[1]))}${UNITS[unit]}` : null;
  if (amount === null) return null;
  if (!text.includes("/")) return { amount, per: "" };
  const [perN, perUnit] = [Number(m[3] ?? 1), m[4]?.toLowerCase()];
  if (perUnit === undefined) return perN === 1 && m[3] !== undefined ? { amount, per: "" } : null; // "10 mg/1" is FDA's own way to write one tablet
  if (Object.hasOwn(VOLUME, perUnit)) return { amount, per: `/${exact(perN * VOLUME[perUnit]!)}ml` };
  return { amount, per: `/${exact(perN)}${perUnit}` };
}

const showPart = (p: StrengthPart) => p.amount + p.per;

/** An Orange Book amount, for checking a listing against its own entry and for finding a strength that was withdrawn. "EQ 10MG BASE" gives 10 mg for those two alone. It never adds a match. */
export function printedAmounts(text: string): string[] {
  return [text.replace(/\(.*$/, ""), /\((.*)\)/.exec(text)?.[1] ?? ""].flatMap((t) => {
    const m = /^\s*(?:EQ\s+)?([\d.,]+)\s*(MG|GM|MCG)(?:\s+[A-Z]+)?(\s*\/\s*[\d.]*\s*ML)?\s*$/i.exec(t);
    const part = m && strengthPart(`${m[1]!.replaceAll(",", "")} ${m[2]!.toLowerCase().replace("gm", "g")}${m[3] ?? ""}`);
    return part ? [part.amount + part.per] : [];
  });
}

/** Every amount in a listing's strength, in its own order. Null when one of them cannot be read. */
export function strengthList(strength: string | null | undefined): string[] | null {
  const parts = (strength ?? "").replace(/(\d),(?=\d{3}\b)/g, "$1").split(/\s\+\s/).map(strengthPart);
  return parts.every((p) => p !== null) ? parts.map((p) => showPart(p!)) : null;
}

const perMl = (part: string): [number, string, number] | null => {
  const m = /^([\d.e-]+)([a-z]+)\/([\d.e-]+)ml$/.exec(part);
  return m ? [Number(m[1]), m[2]!, Number(m[3])] : null;
};

/**
 * The same strength in two encodings. "250 mg/5 mL" and "50 mg/mL" are one
 * concentration, but only for a liquid that is measured out. In a vial or a pen
 * the volume is part of the product, so there the text has to agree in full.
 */
export function sameStrength(a: string, b: string, kind: string): boolean {
  if (a === b) return true;
  if (kind !== "liquid") return false;
  const [x, y] = [perMl(a), perMl(b)];
  return x !== null && y !== null && x[1] === y[1] && (x[2] === 1 || y[2] === 1) && exact(x[0] / x[2]) === exact(y[0] / y[2]);
}

/** The ingredients of a name, one text each with salt or ester, in the order of the plain substance. */
export function substances(name: string | null | undefined): string[] {
  return (name ?? "").toLowerCase().split(/[,;/+]|\band\b|\bwith\b/).map((n) => substanceTokens(n)).filter((t) => t.length > 0).sort(byBase).map((t) => t.join(" "));
}
const baseKey = (t: readonly string[]) => baseTokens(t).join(" ");
const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export const byBase = (a: readonly string[], b: readonly string[]): number => order(baseKey(a), baseKey(b)) || order(a.join(" "), b.join(" "));

/** How FDA prints a strength for a reader: a zero before the point, and "mcg" rather than "ug". For display only. */
export const displayStrength = (strength: string | null | undefined): string =>
  (strength ?? "").replace(/(^|[^\d.])\.(?=\d)/g, "$10.").replace(/(\d\s*)(?:ug|µg|μg)\b/g, "$1mcg").replace(/\[iU\]/g, "units").replace(/\[USP'U\]/g, "USP units");
