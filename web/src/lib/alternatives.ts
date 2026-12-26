import { isFdaOnly, type Mode } from "./buildMode";
import { plural } from "./format";
import { isDocumented, tierRank } from "./tiers";
import type { Drug, FactoryMap, Tier } from "./types";

export interface Alternative {
  drug: Drug;
  /** Every linked site holds the alternative's headline tier, not just the best one. */
  allSites: boolean;
}

export interface EquivalenceIndex {
  groups: Map<string, Drug[]>;
  /** Sites with a tribunal or pollution board order. Null until the factory records load, which hold them. */
  ordered: ReadonlySet<string> | null;
}

const squash = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Formats "500 mg", "500MG" and openFDA's "500 mg/1" the same way. */
export function normaliseStrength(strength: string): string {
  return strength
    .toLowerCase()
    .replace(/(\d),(?=\d{3}\b)/g, "$1")
    .replace(/\s+/g, "")
    .replace(/\/1(?![\d.a-z])/g, "");
}

/**
 * Null when form, strength or route is missing: equivalence cannot be claimed without them.
 * The generic name includes the salt or ester, so cefuroxime axetil never meets
 * cefuroxime sodium. Older builds never recorded a route, so there it is undefined
 * on every record and compares equal. A recorded route never matches a missing one.
 *
 * The Orange Book group decides wherever the build records one. Null there means
 * the Orange Book gives no group, which is not a reason to guess from the names.
 */
export function equivalenceKey(d: Drug): string | null {
  if (d.ob_group_id !== undefined) return d.ob_group_id ? `ob|${d.ob_group_id}` : null;
  if (!d.generic_name || !d.dosage_form || !d.strength || d.route === null) return null;
  return [squash(d.generic_name), squash(d.dosage_form), normaliseStrength(d.strength), squash(d.route ?? "")].join("|");
}

export const hasOrders = (f: { regulatory_orders?: unknown[] | null } | null | undefined): boolean => (f?.regulatory_orders?.length ?? 0) > 0;

export function buildEquivalenceIndex(drugs: Drug[], factories: FactoryMap | null = null): EquivalenceIndex {
  const index = new Map<string, Drug[]>();
  for (const d of drugs) {
    const k = equivalenceKey(d);
    if (!k) continue;
    const group = index.get(k);
    if (group) group.push(d);
    else index.set(k, [d]);
  }
  return { groups: index, ordered: factories && new Set(Object.values(factories).filter(hasOrders).map((f) => f.fei)) };
}

/** A blank code is unknown, never a wildcard: it can hide a different reference group. */
const code = (d: Drug): string | null => d.te_code?.trim().toUpperCase() || null;

/** Only the AB group is offered. Other A codes (AP, AA...) are equivalent too, but outside what this list claims. */
const comparableCode = (d: Drug): string | null => {
  const c = code(d);
  return c && /^AB\d*(,AB\d*)*$/.test(c) && d.orange_book_discontinued !== true ? c : null;
};

/** AB1 and AB2 name different reference products, so only the identical code counts. */
export function teCompatible(a: Drug, b: Drug): boolean {
  const own = comparableCode(a);
  return own !== null && own === comparableCode(b);
}

/**
 * True when every linked site is documented and beats the given tier. One silent,
 * flagged or hotspot-linked site is enough to fail: the label does not say which
 * site made a bottle. An order from an Indian tribunal or pollution board counts
 * too, but it is kept with the site, so findAlternatives checks it.
 */
function everySiteBeats(d: Drug, tier: Tier): boolean {
  return (
    d.factories.length > 0 &&
    d.factories.every((f) => isDocumented(f.tier) && !f.epa_violation_flag && !f.hotspot_id && tierRank(f.tier) < tierRank(tier))
  );
}

/**
 * Marketed products with the same generic, form, strength, route and Orange Book code
 * whose sites are all more fully documented. Mirrors the pipeline's rule for
 * more_documented_alternatives. More documentation is not evidence of
 * lower emissions.
 */
export function findAlternatives(drug: Drug, index: EquivalenceIndex): Alternative[] {
  const k = equivalenceKey(drug);
  if (!k) return [];
  // Until the factory records say which sites have an order against them, the pipeline's own list, which knows, sets the limit.
  const allowed = index.ordered || !drug.more_documented_alternatives ? null : new Set(drug.more_documented_alternatives);

  return (index.groups.get(k) ?? [])
    .filter(
      (d) =>
        d.ndc !== drug.ndc && teCompatible(drug, d) && everySiteBeats(d, drug.best_tier) &&
        !d.factories.some((f) => index.ordered?.has(f.fei)) && (!allowed || allowed.has(d.ndc)),
    )
    .map((d) => ({
      drug: d,
      allSites: d.factories.every((f) => f.tier === d.best_tier),
    }))
    .sort(
      (a, b) =>
        tierRank(a.drug.best_tier) - tierRank(b.drug.best_tier) ||
        Number(b.allSites) - Number(a.allSites) ||
        a.drug.labeler.localeCompare(b.drug.labeler),
    );
}

/** Why findAlternatives came back empty, in words for the reader. */
export function noAlternativeReason(d: Drug): string {
  if (d.route === null) return "We cannot compare this product because its route of administration is missing from the FDA record.";
  if (d.ob_group_id === null) return "We cannot compare this product because the FDA Orange Book gives it no equivalence group.";
  if (!equivalenceKey(d)) return "We cannot compare this product because its strength or form is missing from the FDA record.";
  if (d.orange_book_discontinued) return "We do not compare this product because the FDA Orange Book lists it as discontinued.";
  if (!code(d)) return "We cannot compare this product because we found no FDA equivalence rating for it.";
  if (!comparableCode(d)) return `We list only AB-rated options, and the FDA Orange Book codes this product ${code(d)}.`;
  return "No AB-rated product with the same drug, form, strength, route and code is linked only to more fully documented sites in this index.";
}

/** How far a set of options rests on the same application or site. Counts only: supply independence needs facts we do not hold. */
export interface OptionsOverlap {
  options: number;
  andas: number;
  /** Options whose application number the FDA record leaves out. */
  withoutAnda: number;
  sites: number;
  /** Two or more options, and every one of them rests on the same application or the same site. */
  concentrated: boolean;
}

export function optionsOverlap(items: Alternative[]): OptionsOverlap {
  const applications = items.map(({ drug: d }) => d.anda?.toUpperCase().replace(/[^A-Z0-9]/g, "") || null);
  const andas = new Set(applications.filter((a) => a !== null)).size;
  const withoutAnda = applications.filter((a) => a === null).length;
  const sites = new Set(items.flatMap(({ drug: d }) => d.factories.map((f) => f.fei))).size;
  return {
    options: items.length, andas, withoutAnda, sites,
    concentrated: items.length > 1 && ((andas === 1 && withoutAnda === 0) || sites === 1),
  };
}

export const overlapSummary = (o: OptionsOverlap): string =>
  `${plural(o.options, "labeled option")} across ${plural(o.andas, "ANDA")} and ${plural(o.sites, "linked establishment")}${
    o.withoutAnda > 0 ? `. ${o.withoutAnda === 1 ? "1 option has" : `${o.withoutAnda} options have`} no application number on record` : ""
  }`;

export const OVERLAP_NOTICE =
  "All more-documented options share one application or one linked establishment. Confirm independent manufacturing capacity before treating them as separate sources.";

export const OPTIONS_LABEL = "More-documented AB-rated options";

export const DOCUMENTATION_NOTE =
  "More documented means more public wastewater disclosure or third-party certification. It is not proof of lower emissions, and it is not a clinical switching recommendation.";

/**
 * What the index says about alternatives:
 * - certified_site: already at the top tier, so nothing can rank above it.
 * - has_option: at least one equivalent is more fully documented.
 * - only_product: comparable, but no other labeler's equivalent is in the index.
 * - no_documented_option: equivalents exist, none more fully documented.
 * - not_comparable: form, strength, route or an AB rating is missing, so nothing can be claimed.
 */
export type SupplyStatus = "certified_site" | "has_option" | "only_product" | "no_documented_option" | "not_comparable";

export function supplyStatus(drug: Drug, index: EquivalenceIndex): SupplyStatus {
  if (drug.best_tier === "bsi_certified") return "certified_site";
  if (findAlternatives(drug, index).length > 0) return "has_option";
  const k = equivalenceKey(drug);
  if (!k || !comparableCode(drug)) return "not_comparable";
  const others = (index.groups.get(k) ?? []).some((d) => d.labeler !== drug.labeler && teCompatible(drug, d));
  return others ? "no_documented_option" : "only_product";
}

export const OPTIONS_NOT_COMPARED =
  "This FDA-only build does not load the certification and company reporting used to compare documentation, so it cannot say whether a more-documented option exists.";

export const CERTIFIED_SITE = "Certified site linked";

export const PRESERVE_SUPPLY = "Preserve supply — escalate evidence at contract renewal";

/** Null when an option exists. Otherwise why there is none, without implying the drug should be dropped. */
export function supplyReason(drug: Drug, status: SupplyStatus, mode?: Mode): string | null {
  if (status === "has_option") return null;
  if (status === "no_documented_option" && isFdaOnly(mode)) return OPTIONS_NOT_COMPARED;
  if (status === "certified_site") {
    return "This product already links to a BSI certified site, the highest documented tier, so no option can rank above it. A certificate covers only the products and stages it lists.";
  }
  if (status === "only_product" && drug.orange_book_other_applications) {
    return `This index holds no equivalent from another labeler, but the FDA Orange Book lists ${plural(drug.orange_book_other_applications, "other marketed application")} in the same group. Check them before you treat this as a sole source.`;
  }
  if (status === "only_product") {
    return "This index holds no equivalent from another labeler. That can mean a sole-source or scarce product, so check current supply before any change.";
  }
  return noAlternativeReason(drug);
}
