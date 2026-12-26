import { number } from "./format";
import type { Drug, IngredientPnec, Pnec } from "./types";

export const WHO_GUIDANCE_URL = "https://www.who.int/publications/i/item/9789240097254";
export const AMRIA_PNEC_URL = "https://www.amrindustryalliance.org/wp-content/uploads/2026/02/PNEC-Table-1-AMRIA-Feb-2026.pdf";

/** WHO (Box 3) and the Nordic criteria both use 50 ng/L where a substance has no value of its own. */
export const DEFAULT_PNEC_NG_L = 50;

export const ngl = (n: number | null | undefined): string => (n == null ? "not listed" : `${number(n)} ng/L`);

export const fromTable = (p: Pnec): IngredientPnec => ({
  ingredient: p.generic_name,
  who_pnec_res_ng_l: p.who_pnec_res_ng_l ?? null,
  who_pnec_eco_ng_l: p.who_pnec_eco_ng_l ?? null,
  amria_pnec_mic_ng_l: p.pnec_mic_ng_l,
  amria_pnec_env_ng_l: p.pnec_env_ng_l,
});

/** One entry per active ingredient, from the drug record or, failing that, the PNEC table. Empty when neither lists any. */
export function ingredientPnecs(drug: Drug, table: Pnec[] | null): IngredientPnec[] {
  if (!drug.is_antibiotic) return [];
  if (drug.ingredient_pnecs?.length) return drug.ingredient_pnecs;
  const name = ` ${drug.generic_name.toLowerCase().replace(/[^a-z]+/g, " ")} `;
  return (table ?? []).filter((p) => name.includes(` ${p.generic_name.toLowerCase()} `)).map(fromTable);
}

const lowest = (...values: (number | null | undefined)[]): number | null => {
  const known = values.filter((v): v is number => v != null);
  return known.length > 0 ? Math.min(...known) : null;
};

export const strictest = (p: IngredientPnec): number | null =>
  lowest(p.who_pnec_res_ng_l, p.who_pnec_eco_ng_l, p.amria_pnec_mic_ng_l, p.amria_pnec_env_ng_l);

const differ = (a: number | null, b: number | null) => a !== null && b !== null && a !== b;

/** WHO and AMRIA publish different values for the same endpoint. A value missing from one is not a disagreement. */
export const frameworksDiverge = (p: IngredientPnec): boolean =>
  differ(p.who_pnec_res_ng_l, p.amria_pnec_mic_ng_l) || differ(p.who_pnec_eco_ng_l, p.amria_pnec_env_ng_l);

/** The ecological target, not resistance, sets the limit. Uses WHO values, or AMRIA's when WHO lists neither. */
export function ecoStricter(p: IngredientPnec): boolean {
  const who = p.who_pnec_res_ng_l !== null || p.who_pnec_eco_ng_l !== null;
  const [res, eco] = who ? [p.who_pnec_res_ng_l, p.who_pnec_eco_ng_l] : [p.amria_pnec_mic_ng_l, p.amria_pnec_env_ng_l];
  return res !== null && eco !== null && eco < res;
}

/** What a reader would miss by looking at one number. */
export function pnecNotes(p: IngredientPnec): string[] {
  const notes: string[] = [];
  if (differ(p.who_pnec_res_ng_l, p.amria_pnec_mic_ng_l)) {
    notes.push(`Frameworks differ on resistance: WHO ${ngl(p.who_pnec_res_ng_l)}, AMRIA ${ngl(p.amria_pnec_mic_ng_l)}.`);
  }
  if (differ(p.who_pnec_eco_ng_l, p.amria_pnec_env_ng_l)) {
    notes.push(`Frameworks differ on ecology: WHO ${ngl(p.who_pnec_eco_ng_l)}, AMRIA ${ngl(p.amria_pnec_env_ng_l)}.`);
  }
  if (ecoStricter(p)) {
    const eco = p.who_pnec_eco_ng_l ?? p.amria_pnec_env_ng_l;
    const res = p.who_pnec_res_ng_l ?? p.amria_pnec_mic_ng_l;
    notes.push(`Ecological toxicity is the stricter target: ${ngl(eco)}, against ${ngl(res)} for resistance.`);
  }
  return notes;
}

export interface PnecRow {
  whoRes: number | null;
  whoEco: number | null;
  /** The lower of PNEC-MIC and PNEC-ENV. */
  amria: number | null;
  strictest: number | null;
  note: "Frameworks differ" | "Ecology is stricter" | null;
}

/** One line for the search table: the lowest value across a product's ingredients. */
export function pnecRow(d: Drug): PnecRow {
  const items = d.ingredient_pnecs ?? [];
  const whoRes = lowest(d.who_pnec_res_ng_l, ...items.map((p) => p.who_pnec_res_ng_l));
  const whoEco = lowest(d.who_pnec_eco_ng_l, ...items.map((p) => p.who_pnec_eco_ng_l));
  const amria = lowest(d.pnec_ng_l, ...items.flatMap((p) => [p.amria_pnec_mic_ng_l, p.amria_pnec_env_ng_l]));
  return {
    whoRes, whoEco, amria,
    strictest: lowest(whoRes, whoEco, amria),
    note: items.some(frameworksDiverge) ? "Frameworks differ" : items.some(ecoStricter) ? "Ecology is stricter" : null,
  };
}

/** Measured values keep the thresholds' unit, with mg/L beside it when the number is hard to read. */
export const concentration = (n: number): string =>
  n >= 1_000_000 ? `${number(n)} ng/L (${number(n / 1_000_000)} mg/L)` : `${number(n)} ng/L`;
