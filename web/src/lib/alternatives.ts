import { isFdaOnly, type Mode } from "./buildMode";
import { oneLine, plural } from "./format";
import { isDocumented, isLabelTextLink, tierRank } from "./tiers";
import type { Drug, Factory, FactoryLink, FactoryMap, Tier } from "./types";

export interface Alternative {
  drug: Drug;
  /** Every linked site holds the alternative's headline tier, not just the best one. */
  allSites: boolean;
}

export interface EquivalenceIndex {
  groups: Map<string, Drug[]>;
  /** Sites with a tribunal or pollution board order. Null until the factory records load, which hold them. */
  ordered: ReadonlySet<string> | null;
  /** Sites tied to their record only by an address nobody has confirmed. */
  unconfirmed: ReadonlySet<string>;
  /** Labelers behind each FDA application number, over the whole index. */
  applications: ReadonlyMap<string, ReadonlySet<string>>;
}

/** Whether the pipeline found an option. Reads the old field name where a build has no other. Undefined when it says neither. */
export const hasMoreDocumentedOption = (d: Drug): boolean | undefined => d.has_more_documented_option ?? d.has_cleaner_alternative;

/** "ANDA-065523", "ANDA065523" and "065523" are one application. Null when the record names none. */
export function applicationOf(d: Pick<Drug, "application_number" | "anda" | "nda">): string | null {
  const written = [d.application_number, d.anda, d.nda].find((a) => a?.trim());
  return written?.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^(?:ANDA|NDA|BLA|BN)(?=\d)/, "") || null;
}

/** How the application is written for the reader. */
export const applicationText = (d: Drug): string => oneLine([d.application_number, d.anda, d.nda].find((a) => a?.trim()) ?? "");

/** The same application under another label is the same product from the same source, so it is never an option. */
const sameApplication = (a: Drug, b: Drug): boolean => {
  const own = applicationOf(a);
  return own !== null && own === applicationOf(b);
};

const PARENTERAL = /INTRA(?!NASAL|VAGINAL|UTERINE)|PARENTERAL|INJECT|SUBCUTANEOUS|SUBCONJUNCTIVAL|EPIDURAL|INFILTRATION/;

/** The routes on a record, with every injected route read as one. Empty when the record names none. */
export const routeKinds = (route: string | null | undefined): Set<string> =>
  new Set((route ?? "").toUpperCase().split(/[,;]/).map((r) => r.trim()).filter(Boolean).map((r) => (PARENTERAL.test(r) ? "PARENTERAL" : r)));

/** False when both routes are on record and have nothing in common. An oral product is never an option for an injected one. */
export function routesCompatible(a: Drug, b: Drug): boolean {
  const [x, y] = [routeKinds(a.route), routeKinds(b.route)];
  return x.size === 0 || y.size === 0 || [...x].some((r) => y.has(r));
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

const isUnconfirmed = (f: Factory) => Boolean(f.unconfirmed_address_match || f.bsi_amr?.unconfirmed_address_match);

/** One ID per labeler. FDA spells some names several ways, and one labeler code belongs to one firm, so either one joins two records. */
function labelerIds(drugs: Drug[]): Map<Drug, string> {
  const parent = new Map<string, string>();
  const normalized = new Map<string, string>();
  const root = (k: string): string => {
    let at = k;
    while ((parent.get(at) ?? at) !== at) at = parent.get(at)!;
    return at;
  };
  const norm = (labeler: string) => {
    let key = normalized.get(labeler);
    if (key === undefined) {
      key = `name:${squash(labeler).replace(/[^\p{L}\p{N} ]+/gu, "").replace(/ (?:incorporated|inc|llc|ltd|limited|corporation|corp|co|lp)\b/g, "")}`;
      normalized.set(labeler, key);
    }
    return key;
  };
  const code = (d: Drug) => `code:${d.ndc.split("-")[0]}`;
  for (const d of drugs) parent.set(root(code(d)), root(norm(d.labeler)));
  return new Map(drugs.map((d) => [d, root(code(d))]));
}

export function buildEquivalenceIndex(drugs: Drug[], factories: FactoryMap | null = null): EquivalenceIndex {
  const index = new Map<string, Drug[]>();
  const applications = new Map<string, Set<string>>();
  const labelers = labelerIds(drugs);
  for (const d of drugs) {
    const application = applicationOf(d);
    if (application) applications.set(application, (applications.get(application) ?? new Set()).add(labelers.get(d)!));
    const k = equivalenceKey(d);
    if (!k) continue;
    const group = index.get(k);
    if (group) group.push(d);
    else index.set(k, [d]);
  }
  const sites = Object.values(factories ?? {});
  const feis = (test: (f: Factory) => boolean) => new Set(sites.filter(test).map((f) => f.fei));
  return { groups: index, applications, ordered: factories && feis(hasOrders), unconfirmed: feis(isUnconfirmed) };
}

/** A blank code is unknown, never a wildcard: it can hide a different reference group. */
const code = (d: Drug): string | null => d.te_code?.trim().toUpperCase() || null;

/** AB covers most oral products and AP covers injected solutions. Other A codes (AA, AN, AT) are equivalent too, but outside what this list claims. */
const comparableCode = (d: Drug): string | null => {
  const c = code(d);
  return c && /^(?:AP|AB\d*(?:,AB\d*)*)$/.test(c) && d.orange_book_discontinued !== true ? c : null;
};

/** AB1 and AB2 name different reference products, so only the identical code counts. AP never meets AB. */
export function teCompatible(a: Drug, b: Drug): boolean {
  const own = comparableCode(a);
  return own !== null && own === comparableCode(b);
}

/**
 * True when every linked site is documented and beats the given tier. One undisclosed,
 * flagged or hotspot-linked site is enough to fail: the label does not say which
 * site made a bottle. An order from an Indian tribunal or pollution board counts
 * too, but it is kept with the site, so findAlternatives checks it.
 */
function everySiteBeats(d: Drug, tier: Tier, index: EquivalenceIndex): boolean {
  const barred = (f: FactoryLink) =>
    f.epa_violation_flag || f.hotspot_id || f.unconfirmed_address_match || isLabelTextLink(f) || index.ordered?.has(f.fei) || index.unconfirmed.has(f.fei);
  return d.factories.length > 0 && d.has_regulatory_order !== true && d.factories.every((f) => isDocumented(f.tier) && !barred(f) && tierRank(f.tier) < tierRank(tier));
}

/**
 * Marketed products with the same generic, form, strength, route and Orange Book code
 * whose sites are all more fully documented, under a different FDA application.
 * Mirrors the pipeline's rule for more_documented_alternatives. More documentation is not evidence of
 * lower emissions.
 */
export function findAlternatives(drug: Drug, index: EquivalenceIndex): Alternative[] {
  if (!drug.is_antibiotic) return [];
  const k = equivalenceKey(drug);
  if (!k) return [];
  // Until the factory records say which sites have an order against them, the pipeline's own list, which knows, sets the limit.
  const listed = drug.more_documented_alternatives ?? (hasMoreDocumentedOption(drug) === false ? [] : null);
  const allowed = index.ordered || !listed ? null : new Set(listed);

  return (index.groups.get(k) ?? [])
    .filter(
      (d) =>
        d.is_antibiotic && d.ndc !== drug.ndc && teCompatible(drug, d) && !sameApplication(drug, d) && routesCompatible(drug, d) &&
        everySiteBeats(d, drug.best_tier, index) && (!allowed || allowed.has(d.ndc)),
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

/** "AP" or "AB", the code shown to the reader. Multi-source codes such as AB1 keep their number. */
export const ratingOf = (d: Drug): string => comparableCode(d) ?? "AB/AP";

export const isInjectable = (d: Drug): boolean => comparableCode(d) === "AP" || routeKinds(d.route).has("PARENTERAL");

/** Why findAlternatives came back empty, in words for the reader. */
export function noAlternativeReason(d: Drug): string {
  if (!d.is_antibiotic) {
    return "We found no independent wastewater certification for this type of drug, so we do not compare equivalents on environmental disclosure.";
  }
  if (d.route === null) return "We cannot compare this product because its route of administration is missing from the FDA record.";
  if (d.ob_group_id === null) return "We cannot compare this product because the FDA Orange Book gives it no equivalence group.";
  if (!equivalenceKey(d)) return "We cannot compare this product because its strength or form is missing from the FDA record.";
  if (d.orange_book_discontinued) return "We do not compare this product because the FDA Orange Book lists it as discontinued.";
  if (!code(d)) return "We cannot compare this product because we found no FDA equivalence rating for it.";
  if (!comparableCode(d)) return `We list only AB/AP-rated options, and the FDA Orange Book codes this product ${code(d)}.`;
  return `No ${ratingOf(d)}-rated product with the same drug, form, strength, route and code, under another FDA application, is linked only to more fully documented sites in this index.`;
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
  const applications = items.map(({ drug: d }) => applicationOf(d));
  const andas = new Set(items.flatMap(({ drug: d }) => (d.anda ? [applicationOf(d)] : []))).size;
  const distinct = new Set(applications.filter((a) => a !== null)).size;
  const withoutAnda = applications.filter((a) => a === null).length;
  const sites = new Set(items.flatMap(({ drug: d }) => d.factories.map((f) => f.fei))).size;
  return {
    options: items.length, andas, withoutAnda, sites,
    concentrated: items.length > 1 && ((distinct === 1 && withoutAnda === 0) || sites === 1),
  };
}

export const overlapSummary = (o: OptionsOverlap): string =>
  `${plural(o.options, "labeled option")} across ${plural(o.andas, "ANDA")} and ${plural(o.sites, "linked establishment")}${
    o.withoutAnda > 0 ? `. ${o.withoutAnda === 1 ? "1 option has" : `${o.withoutAnda} options have`} no application number on record` : ""
  }`;

export const OVERLAP_NOTICE =
  "All more-documented options share one application or one linked establishment. Confirm independent manufacturing capacity before treating them as separate sources.";

export const OPTIONS_LABEL = "More-documented AB/AP-rated options";

/** The heading over one product's options, with its own code. */
export const optionsLabel = (d: Drug): string => {
  const c = comparableCode(d);
  return c === null ? OPTIONS_LABEL : c === "AP" ? "More-documented AP-rated injectable options" : `More-documented ${c}-rated options`;
};

/** How many labelers sell under this product's application. The pipeline's count wins. Without it, the index is counted. */
export const sharedLabelers = (d: Drug, index: EquivalenceIndex | null): number => {
  const application = applicationOf(d);
  return d.shared_anda_labeler_count ?? (application ? (index?.applications.get(application)?.size ?? 1) : 1);
};

/** Several labels on one application look like several sources and are not. Null when the application is this label's alone. */
export function sharedApplicationText(d: Drug, index: EquivalenceIndex | null): string | null {
  const n = sharedLabelers(d, index);
  return n > 1 ? `${plural(n, "labeler")} share ${applicationText(d) || "one application"} — multiple labels, one FDA application` : null;
}

/** What to check before any change, by the kind of product. Equivalence codes settle none of it. */
export function changeChecks(d: Drug): string[] {
  return [
    "Check active drug shortages (FDA and ASHP lists) and your wholesaler’s allocation before any change.",
    isInjectable(d)
      ? `${comparableCode(d) === "AP" ? "AP-rated injectable" : "Injectable"}: check vial size, concentration, diluent, premix or powder, and IV compatibility.`
      : `${comparableCode(d) ? `${comparableCode(d)} rating does not guarantee identical inactive ingredients` : "Products can differ in inactive ingredients"}: check excipients, sweeteners, dyes and allergens.`,
  ];
}

export const DOCUMENTATION_NOTE =
  "More documented means more public wastewater disclosure or third-party certification. It is not proof of lower emissions, and it is not a clinical switching recommendation.";

/**
 * What the index says about alternatives:
 * - certified_site: already at the top tier, so nothing can rank above it.
 * - has_option: at least one equivalent is more fully documented.
 * - only_product: comparable, but the index holds no equivalent from another labeler under another application.
 * - no_documented_option: equivalents exist, none more fully documented.
 * - not_comparable: form, strength, route or an AB/AP rating is missing, so nothing can be claimed.
 */
export type SupplyStatus = "certified_site" | "has_option" | "only_product" | "no_documented_option" | "not_comparable";

export function supplyStatus(drug: Drug, index: EquivalenceIndex): SupplyStatus {
  if (!drug.is_antibiotic) return "not_comparable";
  if (drug.best_tier === "bsi_certified") return "certified_site";
  if (findAlternatives(drug, index).length > 0) return "has_option";
  const k = equivalenceKey(drug);
  if (!k || !comparableCode(drug)) return "not_comparable";
  const others = (index.groups.get(k) ?? []).some((d) => d.labeler !== drug.labeler && teCompatible(drug, d) && !sameApplication(drug, d) && routesCompatible(drug, d));
  return others ? "no_documented_option" : "only_product";
}

export const OPTIONS_NOT_COMPARED =
  "This FDA-only build does not load the certification and company reporting used to compare documentation, so it cannot say whether a more-documented option exists.";

export const CERTIFIED_SITE = "Certified site linked";

export const PRESERVE_SUPPLY = "Preserve supply — escalate evidence at contract renewal";

/** Null when an option exists. Otherwise why there is none, without implying the drug should be dropped. The index supplies the count of shared labels where the build has none. */
export function supplyReason(drug: Drug, status: SupplyStatus, mode?: Mode, index: EquivalenceIndex | null = null): string | null {
  if (status === "has_option") return null;
  if (status === "no_documented_option" && isFdaOnly(mode)) return OPTIONS_NOT_COMPARED;
  if (status === "certified_site") {
    return "This product already links to a BSI certified site, the highest documented tier, so no option can rank above it. A certificate covers only the products and stages it lists.";
  }
  const shared = sharedLabelers(drug, index);
  if (status === "only_product" && shared > 1) {
    return `This index holds no equivalent under another FDA application, and ${plural(shared, "labeler")} share ${applicationText(drug) || "this one"}. Another label is not another source, so check current supply before any change.${
      drug.orange_book_other_applications ? ` The FDA Orange Book lists ${plural(drug.orange_book_other_applications, "other marketed application")} in the same group.` : ""
    }`;
  }
  if (status === "only_product" && drug.orange_book_other_applications) {
    return `This index holds no equivalent from another labeler under another FDA application, but the Orange Book lists ${plural(drug.orange_book_other_applications, "other marketed application")} in the same group. Check them before you treat this as a sole source.`;
  }
  if (status === "only_product") {
    return "This index holds no equivalent from another labeler under another FDA application. That can mean a sole-source or scarce product, so check current supply before any change.";
  }
  return noAlternativeReason(drug);
}
