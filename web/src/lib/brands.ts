import { wordTable } from "./lookup";

/**
 * Common US brand names and the ingredients a reader means by them. FDA lists most
 * generics under their generic name alone, so "Augmentin" would otherwise find
 * nothing. Each ingredient is written as the index spells it.
 */
const TMP_SMX = ["sulfamethoxazole", "trimethoprim"];
const AMOX_CLAV = ["amoxicillin", "clavulanate"];
const NITROFURANTOIN = ["nitrofurantoin"];

export const BRANDS = wordTable({
  augmentin: AMOX_CLAV, amoxil: ["amoxicillin"], bactrim: TMP_SMX, septra: TMP_SMX, sulfatrim: TMP_SMX,
  cipro: ["ciprofloxacin"], levaquin: ["levofloxacin"], avelox: ["moxifloxacin"],
  keflex: ["cephalexin"], omnicef: ["cefdinir"], rocephin: ["ceftriaxone"], ancef: ["cefazolin"], kefzol: ["cefazolin"], ceftin: ["cefuroxime"], maxipime: ["cefepime"], suprax: ["cefixime"],
  zpak: ["azithromycin"], zithromax: ["azithromycin"], biaxin: ["clarithromycin"],
  flagyl: ["metronidazole"], cleocin: ["clindamycin"], vancocin: ["vancomycin"], zyvox: ["linezolid"], cubicin: ["daptomycin"],
  zosyn: ["piperacillin", "tazobactam"], unasyn: ["ampicillin", "sulbactam"], merrem: ["meropenem"], invanz: ["ertapenem"], primaxin: ["imipenem", "cilastatin"],
  doryx: ["doxycycline"], vibramycin: ["doxycycline"], minocin: ["minocycline"], tygacil: ["tigecycline"],
  macrobid: NITROFURANTOIN, macrodantin: NITROFURANTOIN, monurol: ["fosfomycin"], bactroban: ["mupirocin"], rifadin: ["rifampin"],
});

/** Names used outside US labels, and shorthand from orders. */
export const NAME_SYNONYMS = wordTable({
  clavulanic: ["clavulanate"], coamoxiclav: AMOX_CLAV, amoxiclav: AMOX_CLAV, cotrimoxazole: TMP_SMX, tmpsmx: TMP_SMX, smxtmp: TMP_SMX, smztmp: TMP_SMX,
  piptazo: ["piperacillin", "tazobactam"], vanco: ["vancomycin"],
  smx: ["sulfamethoxazole"], smz: ["sulfamethoxazole"], tmp: ["trimethoprim"],
  rifampicin: ["rifampin"], rifampin: ["rifampicin"], cefalexin: ["cephalexin"], cefazoline: ["cefazolin"], hcl: ["hydrochloride"], hbr: ["hydrobromide"], sulphate: ["sulfate"],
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
