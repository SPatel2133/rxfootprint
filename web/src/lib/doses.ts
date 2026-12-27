import { wordTable } from "./lookup";

/**
 * Reads drug strengths with their units, so that 5 mg, 5 mL and 250 mg/5 mL are
 * three different things.
 */

interface Per {
  amount: number;
  /** "any" comes from a percentage, which is per 100 mL or per 100 g. */
  unit: "ml" | "g" | "any";
}

export interface Dose {
  /** In mg for a mass, otherwise as written. */
  amount: number;
  /** The number as written, for input that leaves the unit out ("ciprofloxacin 500"). */
  raw: number;
  /** "mass", "unit" (IU and USP units), "volume", another unit's name, or null when none was written. */
  dimension: string | null;
  per: Per | null;
  /** The "per" weight is the powder in the vial (1 g/1.5 g), so the amount is still a whole dose. */
  fillWeight?: boolean;
}

const MG = wordTable({ kg: 1e6, g: 1000, gm: 1000, gram: 1000, grams: 1000, mg: 1, mcg: 1e-3, ug: 1e-3, "µg": 1e-3, "μg": 1e-3, ng: 1e-6 });
const ML = wordTable({ ml: 1, cc: 1, l: 1000 });

function dose(n: string, unit: string | undefined, perN?: string, perUnit?: string): Dose {
  const raw = Number(n);
  const u = unit?.toLowerCase();
  if (u === "%") return { raw, amount: raw * 10, dimension: "mass", per: { amount: 1, unit: "any" } }; // 1% is 10 mg per mL or g

  const pu = perUnit?.toLowerCase();
  const pn = perN ? Number(perN) : 1;
  const per: Per | null =
    pu === undefined ? null : pu in ML ? { amount: pn * ML[pu]!, unit: "ml" } : pu in MG ? { amount: (pn * MG[pu]!) / 1000, unit: "g" } : null;

  if (u === undefined) return { raw, amount: raw, dimension: null, per };
  if (u in MG) return { raw, amount: raw * MG[u]!, dimension: "mass", per };
  if (u in ML) return { raw, amount: raw * ML[u]!, dimension: "volume", per };
  // openFDA writes [iU] and [USP'U].
  return { raw, amount: raw, dimension: /^(\[?iu\]?|\[usp'u\]|units?|u)$/.test(u) ? "unit" : u, per };
}

const dropCommas = (text: string) => text.replace(/(\d),(?=\d{3}\b)/g, "$1");
const NUM = String.raw`(?:\d+(?:\.\d+)?|\.\d+)`;

const RECORD_PART = new RegExp(String.raw`^(${NUM})\s*([^\s\d/]\S*?)(?:\s*/\s*(${NUM})?\s*(\S+)?)?$`);

/** Strengths from an index record, one per ingredient: "400 mg/5mL + 57 mg/5mL". */
export function recordDoses(strength: string | null, form: string | null = null): Dose[] {
  const powder = /powder/i.test(form ?? "");
  return dropCommas(strength ?? "")
    .split(/\s\+\s/)
    .flatMap((part) => {
      const m = RECORD_PART.exec(part.trim());
      if (!m) return [];
      const d = dose(m[1]!, m[2], m[3], m[4]);
      return [powder && d.per?.unit === "g" ? { ...d, fillWeight: true } : d];
    });
}

const UNIT = "mg|mcg|ug|µg|μg|ng|grams?|gm|g|\\[iu\\]|\\[usp'u\\]|iu|(?:usp\\s+)?units?|u|meq|mmol|ml|cc|l|%";
/** A mass after a slash is a second ingredient ("875 mg/125 mg"), except grams under a smaller unit ("10 mg/g"). */
const PER = String.raw`\s*(?:/|\bper\b|\bin\b)\s*(${NUM})?\s*(ml|cc|l|gm|g)(?![a-z])`;
const TEXT_DOSE = new RegExp(String.raw`(?<![\d.])(${NUM})(?!\.?\d)(?:\s*(${UNIT})(?![a-z]))?(?:${PER})?`, "gi");

export interface ParsedText {
  doses: Dose[];
  /** The text with every strength cut out, leaving the drug name and form. */
  rest: string;
}

export function readDoses(input: string): ParsedText {
  const text = dropCommas(input);
  const found: { dose: Dose; start: number; end: number }[] = [];
  TEXT_DOSE.lastIndex = 0;
  for (let m = TEXT_DOSE.exec(text); m; m = TEXT_DOSE.exec(text)) {
    let [whole, n, unit, perN, perUnit] = m as unknown as [string, string, string?, string?, string?];
    if (perN && /^g/i.test(perUnit ?? "") && (!unit || /^g/i.test(unit))) {
      // "2 g/1 g" and "2/1 g" are two ingredients: give the second amount back to the scan.
      whole = whole.slice(0, whole.search(/\s*(?:\/|\bper\b|\bin\b)/i));
      perN = perUnit = undefined;
      TEXT_DOSE.lastIndex = m.index + whole.length;
    }
    found.push({ dose: dose(n, unit?.replace(/^usp\s+/i, ""), perN, perUnit), start: m.index, end: m.index + whole.length });
  }

  // "400-57 mg/5 mL": the first amount shares what is written after the last.
  for (let i = found.length - 2; i >= 0; i--) {
    const [a, b] = [found[i]!, found[i + 1]!];
    if (!/^\s*[-–/+&]\s*$/.test(text.slice(a.end, b.start)) || b.dose.dimension === "volume") continue;
    if (a.dose.dimension === null && b.dose.dimension !== null) {
      const factor = b.dose.raw === 0 ? 1 : b.dose.amount / b.dose.raw;
      a.dose = { ...a.dose, amount: a.dose.raw * factor, dimension: b.dose.dimension, per: a.dose.per ?? b.dose.per };
    } else if (a.dose.per === null) a.dose = { ...a.dose, per: b.dose.per };
  }

  let rest = "";
  let at = 0;
  for (const f of found) {
    rest += `${text.slice(at, f.start)} `;
    at = f.end;
  }
  return {
    // A volume on its own is a pack size, not a strength. One too large to hold is kept, so the line matches nothing instead of the name alone.
    doses: found.map((f) => f.dose).filter((d) => d.dimension !== "volume" || !Number.isFinite(d.amount)),
    rest: rest + text.slice(at),
  };
}

/** False for an amount too large to hold. Infinity is within any tolerance of itself, so it would otherwise match every strength. */
const same = (a: number, b: number) =>
  Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b));

function sameAmount(amount: number, per: Per | null, have: Dose, haveAmount: number): boolean {
  // Buyers often drop the volume ("daptomycin 500 mg" for 500 mg/10 mL). A cream's mg per g is never a dose.
  if (!per) return same(amount, haveAmount) && (have.per?.unit !== "g" || have.fillWeight === true);
  if (!have.per || (per.unit !== have.per.unit && per.unit !== "any")) return false;
  if (same(amount, haveAmount) && same(per.amount, have.per.amount)) return true;
  // 50 mg/mL describes 250 mg/5 mL. But 350 mg/7 mL and 500 mg/10 mL are different vials.
  return (per.amount === 1 || have.per.amount === 1) && same(amount * have.per.amount, haveAmount * per.amount);
}

/** Whether a written strength could describe a record's. Only amounts of the same kind are ever compared. */
export function doseMatches(want: Dose, have: Dose): boolean {
  if (want.dimension === null) return sameAmount(want.raw, want.per, have, have.raw) || sameAmount(want.raw, want.per, have, have.amount);
  return want.dimension === have.dimension && sameAmount(want.amount, want.per, have, have.amount);
}

/**
 * The doses one written strength could mean. Piperacillin-tazobactam and
 * ampicillin-sulbactam are ordered by the sum of both parts ("4.5 g" is 4 g with
 * 0.5 g), or by the lead ingredient. The inhibitor's own amount is never meant.
 */
export function comparableDoses(have: Dose[], generic: string, wanted: number): Dose[] {
  // FDA lists some of them inhibitor first. The antibiotic is always the larger part.
  const [lead, inhibitor] = [...have].sort((a, b) => b.amount - a.amount);
  if (wanted !== 1 || have.length !== 2 || !lead || !inhibitor || !/tazobactam|sulbactam/i.test(generic)) return have;
  if (lead.dimension !== "mass" || inhibitor.dimension !== "mass" || lead.per?.amount !== inhibitor.per?.amount || lead.per?.unit !== inhibitor.per?.unit) return have;
  const amount = Math.round((lead.amount + inhibitor.amount) * 1e6) / 1e6;
  return [lead, { ...lead, amount, raw: amount / 1000 }];
}
