import { routeKinds } from "../alternatives";
import { recordDoses } from "../doses";
import { ingredientName, strengthOf } from "./product";
import type { CanadaDrugRecord } from "./types";

/**
 * Health Canada's critical list is not a list of every product a hospital cannot
 * lose. A DIN whose owner is the only one selling that ingredient, strength,
 * form and route has nobody to take over, so it is marked on its own.
 */
export const SOLE_OWNER_LABEL = "Sole DIN owner — protect supply";
export const NOT_LISTED_LABEL = "Not on Health Canada list";
export const SOLE_OWNER_NOTE =
  "No other DIN owner markets this ingredient, strength, form and route in this index. Not being on the Critical and Vulnerable Drug List does not make it safe to disrupt. Protect continuity of supply.";

export const isSoleOwner = (d: CanadaDrugRecord): boolean => d.sole_din_owner_in_group === true;

/** Injected routes count as one, because a vial labeled for both serves both. */
const groupKey = (d: CanadaDrugRecord): string => {
  const parts = d.ingredients.map((i) => {
    const [dose] = recordDoses(strengthOf(i), d.dosage_form);
    const strength = dose ? `${dose.per?.unit === "ml" ? dose.amount / dose.per.amount : dose.amount}${dose.dimension}${dose.per?.unit ?? ""}` : strengthOf(i);
    return `${ingredientName(i.name)} ${strength}`;
  });
  return [parts.sort().join("+"), d.dosage_form.toUpperCase(), [...routeKinds(d.route)].sort().join(",")].join("|");
};

/** Builds before v7 hold no owner counts. These fill them in from the same index, and leave a count the build gives alone. */
export function withOwnerCounts(drugs: CanadaDrugRecord[]): CanadaDrugRecord[] {
  if (drugs.every((d) => typeof d.sole_din_owner_in_group === "boolean")) return drugs;
  const owners = new Map<string, Set<string>>();
  for (const d of drugs) {
    const key = groupKey(d);
    owners.set(key, (owners.get(key) ?? new Set()).add(d.din_owner.trim().toLowerCase()));
  }
  return drugs.map((d) => {
    if (typeof d.sole_din_owner_in_group === "boolean") return d;
    const n = owners.get(groupKey(d))!.size;
    return { ...d, group_din_owner_count: n, sole_din_owner_in_group: n === 1 };
  });
}
