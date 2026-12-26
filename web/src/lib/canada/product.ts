import { oneLine, titleCase } from "../format";
import { fromTable } from "../pnec";
import type { IngredientPnec, Pnec } from "../types";
import type { CanadaDrugRecord, CanadaIngredient } from "./types";

const UNIT: Record<string, string> = { MG: "mg", G: "g", MCG: "mcg", UG: "mcg", ML: "mL", L: "L", UNIT: "units", UNITS: "units", IU: "IU", MEQ: "mEq", MMOL: "mmol", KG: "kg", NG: "ng" };
const unit = (u: string) => UNIT[u.trim().toUpperCase()] ?? u.trim().toLowerCase();

/** "250 mg/5 mL", "1 g/vial", "500 mg". Reads the way doses.ts expects. */
export function strengthOf(i: CanadaIngredient): string {
  if (!i.strength.trim()) return "";
  const amount = `${oneLine(i.strength)} ${unit(oneLine(i.strength_unit))}`.trim();
  const per = [oneLine(i.dosage_value), unit(oneLine(i.dosage_unit))].filter((s) => s && s !== "%").join(" ");
  return per && i.strength_unit.trim() !== "%" ? `${amount}/${per}` : amount;
}

/** Health Canada writes "AMOXICILLIN (AMOXICILLIN TRIHYDRATE)". The part before the bracket is the active substance. */
export const ingredientName = (name: string): string => oneLine(name.replace(/\s*\([^)]*\)\s*$/, "") || name).toLowerCase();

const distinct = (list: string[]) => [...new Set(list.filter(Boolean))];

/** One entry for a product that lists the same ingredient twice, as some kits do. */
export const ingredientList = (d: CanadaDrugRecord): string => distinct(d.ingredients.map((i) => ingredientName(i.name))).join(" and ") || "ingredient not listed";
export const strengthList = (d: CanadaDrugRecord): string => d.ingredients.map(strengthOf).filter(Boolean).join(" + ");
export const formText = (d: CanadaDrugRecord): string => oneLine(d.dosage_form).toLowerCase();
export const routeText = (d: CanadaDrugRecord): string => oneLine(d.route).toLowerCase();
export const ownerName = (d: Pick<CanadaDrugRecord, "din_owner">): string => oneLine(d.din_owner) || "DIN owner not listed";
export const brandName = (d: CanadaDrugRecord): string => oneLine(d.brand_name) || `DIN ${d.din}`;

export const ownerAddress = (d: CanadaDrugRecord): string =>
  [d.din_owner_city, d.din_owner_province, d.din_owner_country].map((s) => titleCase(oneLine(s))).filter(Boolean).join(", ");

const tables = new WeakMap<Pnec[], Map<string, Pnec>>();

/** Targets for each matched ingredient, in the order of the record. Matched by key, never by resemblance. */
export function canadaPnecs(d: CanadaDrugRecord, table: Pnec[] | null): IngredientPnec[] {
  if (!table) return [];
  let byName = tables.get(table);
  if (!byName) tables.set(table, (byName = new Map(table.map((p) => [p.generic_name.toLowerCase(), p]))));
  return distinct(d.pnec_keys.map((k) => k.toLowerCase())).flatMap((k) => {
    const row = byName.get(k);
    return row ? [fromTable(row)] : [];
  });
}

/** Active ingredients that neither framework gives a target for, such as clavulanic acid. */
export const withoutPnec = (d: CanadaDrugRecord): string[] => distinct(d.ingredients.filter((i) => i.pnec_key === null).map((i) => ingredientName(i.name)));

export const hasPnec = (d: CanadaDrugRecord): boolean => d.pnec_keys.length > 0;

export const TRANSPARENCY_HEADLINE = "Canada’s public records do not name the factory for this DIN.";
export const OWNER_NOTE = "DIN owner address — not necessarily the manufacturing site";
export const CRITICAL_NOTE =
  "On Health Canada’s Critical and Vulnerable Drug List. Protect continuity of supply: ask for evidence, and do not interrupt an order while you wait. Being listed does not mean the drug is in shortage now.";
