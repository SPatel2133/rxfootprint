import { isFdaOnly, type Mode } from "./buildMode";
import type { AttributionLevel, Drug, Factory, FactoryLink, FactoryMap, Tier } from "./types";

/** Both halves, always. An empty record says nothing in either direction. */
export const GAP_MEANING = "That is a gap in the record. It is not proof of pollution, and not proof of clean operations.";

export interface TierInfo {
  label: string;
  short: string;
  /** What the tier does and does not say, in one sentence. */
  meaning: string;
  badge: string;
  dot: string;
  fill: string;
}

/**
 * Best to worst documented. An address in a studied region is context from the
 * literature, never a finding about the plant, so it never ranks below a site
 * with an entry in the US EPA's own records.
 */
export const TIERS: Tier[] = [
  "bsi_certified",
  "company_disclosed",
  "undisclosed",
  "hotspot_undisclosed",
  "epa_flagged",
];

export const TIER_INFO: Record<Tier, TierInfo> = {
  bsi_certified: {
    label: "BSI AMR Certified",
    short: "BSI certified",
    meaning:
      "BSI certified this specific site against the AMR Industry Alliance antibiotic manufacturing standard. Certificates name the antibiotics they cover. They are not WHO Good or WHO Stringent certification.",
    badge: "border-emerald-200 bg-emerald-50 text-emerald-800",
    dot: "bg-emerald-600",
    fill: "bg-emerald-600",
  },
  company_disclosed: {
    label: "Company Disclosed",
    short: "Company disclosed",
    meaning:
      "The parent company publishes some information on antibiotic wastewater. We credit no certificate to this product at this site.",
    badge: "border-sky-200 bg-sky-50 text-sky-800",
    dot: "bg-sky-600",
    fill: "bg-sky-600",
  },
  undisclosed: {
    label: "Undisclosed",
    short: "Undisclosed",
    meaning:
      `We found no public effluent disclosure, and this site is not in our reviewed BSI set, which is not a complete list of certificates. ${GAP_MEANING}`,
    badge: "border-slate-300 bg-slate-100 text-slate-700",
    dot: "bg-slate-500",
    fill: "bg-slate-400",
  },
  epa_flagged: {
    label: "EPA Compliance Flag",
    short: "EPA compliance flag",
    meaning:
      "Public US EPA ECHO records for a facility matched to this site list formal enforcement in the past five years, current significant noncompliance, or at least three quarters of noncompliance in one program. That is RxFootprint’s screening threshold, not an EPA agency designation. The records do not measure antibiotic discharge.",
    badge: "border-rose-200 bg-rose-50 text-rose-800",
    dot: "bg-rose-600",
    fill: "bg-rose-600",
  },
  hotspot_undisclosed: {
    label: "Undisclosed · Hotspot Region",
    short: "Undisclosed, hotspot",
    meaning:
      "We found no public disclosure, this site is not in our reviewed BSI set, and its registered address is in an industrial hub (Patancheru–Bollaram, Baddi–Barotiwala–Nalagarh or the Pearl River Delta) where peer-reviewed studies examined pharmaceutical residues in local water or wastewater. This is regional context, not a finding about this plant: it comes from the literature on the area, and no record we hold faults the site.",
    badge: "border-amber-300 bg-amber-50 text-amber-900",
    dot: "bg-amber-500",
    fill: "bg-amber-500",
  },
};

/** What an undisclosed tier can say when the sources behind it were never loaded. */
const NOT_CHECKED: Partial<TierInfo> = {
  label: "Disclosure not checked",
  short: "Disclosure not checked",
  meaning:
    "This FDA-only build does not load certification, AMR Benchmark or regional study sources, so public disclosure for this site was not checked. No EPA compliance flag was matched to it.",
};

/** TIER_INFO for the build on screen. */
export const tierInfo = (tier: Tier, mode?: Mode): TierInfo =>
  isFdaOnly(mode) && isUndisclosed(tier) ? { ...TIER_INFO[tier], ...NOT_CHECKED } : TIER_INFO[tier];

/** The only tie is a maker and place printed on the label, with no facility ID to confirm it. */
export const isLabelTextLink = (f: Pick<FactoryLink, "prose_match_unconfirmed" | "linkage_method">): boolean =>
  f.prose_match_unconfirmed === true || f.linkage_method === "SPL_PROSE_UNIQUE_FEI";

/**
 * The site record a link may lend to its product. A label-text link lends
 * nothing: no certificate, order, EPA entry or company report. Read the record
 * through this wherever it says something about a product.
 */
export const recordOf = (link: FactoryLink, factories: FactoryMap | null | undefined): Factory | null =>
  isLabelTextLink(link) ? null : (factories?.[link.fei] ?? null);

export const LABEL_TEXT_TAG = "Unconfirmed label-text match";
export const LABEL_TEXT_MEANING =
  "The label prints a maker and place that match only this FDA-registered factory. No facility ID confirms it. We attach no certificate, company reporting, EPA record or regulator’s order of this site to the product, and the link never supports an option.";

/** Nothing on the site's record reaches the product: the tie is an address match or text on a label. */
export const isUnconfirmedLink = (f: Pick<FactoryLink, "prose_match_unconfirmed" | "linkage_method" | "unconfirmed_address_match">): boolean =>
  f.unconfirmed_address_match === true || isLabelTextLink(f);

export const isLinked = (d: Drug): boolean => d.factories.length > 0 && d.site_link_status !== "unlinked_fda_listed";

/** The product record names this site as an API maker. DECRS registrations never count. */
export const declaresApi = (f: FactoryLink): boolean =>
  f.product_role_declaration ? f.product_role_declaration === "api_only_declared" : f.api_mfr === true;

export type MakerStatus = "named" | "checkedNotNamed" | "notCheckedYet";

/** Whether a record names the active ingredient maker, with or without a factory link. An unread label is never "not named". */
export const makerStatus = (d: Drug): MakerStatus =>
  d.api_site_declared || d.evidence_summary?.api_identity === "documented" || d.factories.some(declaresApi) ? "named"
    : !d.spl_status || d.spl_status === "not_fetched" ? "notCheckedYet" : "checkedNotNamed";

export type ApiStatus = MakerStatus | "unlinked";
export const apiStatus = (d: Drug): ApiStatus => (isLinked(d) ? makerStatus(d) : "unlinked");

export const PARENT_ONLY_TAG = "Parent ownership only";
export const parentOnlyText = (parent?: string | null): string =>
  `${parent ?? "The parent company"} publishes results on antibiotic wastewater, but nothing we read shows that they cover this site. We record who owns it and credit it with no disclosure.`;

/** For a site whose certificates do not reach the product on screen. It must never be told that it holds none. */
export const CERTIFIED_ELSEWHERE =
  "Site holds reviewed BSI certificate(s) for other products or stages; coverage for this product/stage is not confirmed.";
const UNCONFIRMED_ADDRESS = "BSI’s directory has a certificate that may belong to this site, but its address is not confirmed. We do not credit it to this product.";

/** Any BSI entry on the site's record counts, whether or not it was credited to a product. */
export const holdsBsiCertificate = (f: Factory | null | undefined): boolean =>
  Boolean(f?.bsi_amr?.certified || f?.bsi_amr?.certificates?.length || f?.bsi_certificates?.length);

/** What a tier means at one site. The general text says "not in our reviewed BSI set", which is untrue of a site that is. */
export function siteTierMeaning(tier: Tier, factory: Factory | null | undefined, mode?: Mode): string {
  const { meaning } = tierInfo(tier, mode);
  if (tier === "bsi_certified" || isFdaOnly(mode) || !holdsBsiCertificate(factory)) return meaning;
  const held = factory!.unconfirmed_address_match || factory!.bsi_amr?.unconfirmed_address_match ? UNCONFIRMED_ADDRESS : CERTIFIED_ELSEWHERE;
  if (tier === "undisclosed") return `${held} We found no public effluent disclosure by the company. ${GAP_MEANING}`;
  if (tier === "hotspot_undisclosed") return `${held} We found no public effluent disclosure by the company. Its address is in a region where peer-reviewed studies examined pharmaceutical residues. That is regional context, not a finding about this plant.`;
  if (tier === "company_disclosed") return `The parent company publishes some information on antibiotic wastewater. ${held}`;
  return `${meaning} ${held}`;
}

export const tierRank = (tier: Tier): number => TIERS.indexOf(tier);

/** Tiers backed by something published. Only these may be offered as alternatives. */
export const isDocumented = (tier: Tier): boolean => tier === "bsi_certified" || tier === "company_disclosed";

/** Tiers whose maker has published nothing we could find about effluent. */
export const isUndisclosed = (tier: Tier): boolean => tier === "undisclosed" || tier === "hotspot_undisclosed";

export const LEVEL_INFO: Record<AttributionLevel, { label: string; short: string; meaning: string }> = {
  facility_verified: {
    label: "Facility Verified",
    short: "This site",
    meaning: "The record names this specific site.",
  },
  company_disclosed: {
    label: "Company Disclosed",
    short: "Parent company, not this site alone",
    meaning: "The record covers the parent company, not this site on its own.",
  },
  regional_hotspot_context: {
    label: "Regional Hotspot Context",
    short: "Surrounding area, not this site",
    meaning: "The record describes the surrounding area. It does not attribute pollution to this site.",
  },
};

export const isFlagged = (f: FactoryLink): boolean => f.epa_violation_flag === true || f.tier === "epa_flagged";

export type SiteFlag = "epa_screening" | "indian_order";

/** The two records that count against a site, each under its own name. Neither says anything about the drug or its wastewater. */
export const SITE_FLAG: Record<SiteFlag, { label: string; short: string; note: string }> = {
  epa_screening: {
    label: "EPA compliance flag at a linked site",
    short: "EPA compliance flag",
    note: "Linked site meets our EPA screening threshold (not an EPA designation).",
  },
  indian_order: {
    label: "Indian pollution-board order at a linked site",
    short: "Indian pollution-board order",
    note: "Indian pollution-board order on file for a linked site (not a wastewater measurement).",
  },
};

/** What a product's confirmed links bring with them. An unconfirmed link brings nothing. */
export function siteFlags(d: Drug, factories?: FactoryMap | null): SiteFlag[] {
  if (!isLinked(d)) return [];
  const links = d.factories.filter((f) => !isUnconfirmedLink(f));
  const flags: SiteFlag[] = [];
  if (links.some((f) => isFlagged(f) || factories?.[f.fei]?.epa_violation_flag)) flags.push("epa_screening");
  // The pipeline sets the product field from the same orders, so it stands in until the factory file is here.
  if (factories ? links.some((f) => factories[f.fei]?.regulatory_orders?.length) : d.has_regulatory_order) flags.push("indian_order");
  return flags;
}

/** The flags a product's badge leaves unsaid. The badge already names an EPA flag, unless an antibiotic's tier says something else. */
export const flagsBesideBadge = (d: Drug, factories?: FactoryMap | null): SiteFlag[] =>
  siteFlags(d, factories).filter((flag) => flag !== "epa_screening" || (d.is_antibiotic && d.best_tier !== "epa_flagged"));

export const hasHotspotSite = (d: Drug): boolean => d.hotspot_linked === true || d.factories.some((f) => f.hotspot_id != null);
export const hasEpaFlag = (d: Drug): boolean =>
  d.factories.some(isFlagged);
export const hasBsiSite = (d: Drug): boolean =>
  d.factories.some((f) => f.bsi_certified || f.tier === "bsi_certified");

/** Whether a text names the drug's lead ingredient. */
export function namesDrug(d: Drug, text: string): boolean {
  const ingredient = d.generic_name.toLowerCase().split(/[^a-z]+/)[0];
  return !ingredient || text.toLowerCase().includes(ingredient); // nothing to compare, so claim no mismatch
}

/** Whether any certificate text on record for the site names the drug's lead ingredient. */
const certificateNames = (d: Drug, site: Factory | undefined): boolean =>
  namesDrug(d, [
    site?.bsi_amr?.scope,
    ...(site?.evidence ?? []).filter((e) => e.level === "facility_verified").map((e) => e.summary),
  ].join(" "));

/**
 * A BSI certificate covers named antibiotics at a site, not everything made there.
 * True when a product's headline tier is BSI but no certificate at its certified
 * sites names it. False while the factory records are still loading.
 */
export function outsideBsiScope(d: Drug, factories: FactoryMap | null): boolean {
  if (d.best_tier !== "bsi_certified" || !factories) return false;
  return !d.factories.some((f) => f.tier === "bsi_certified" && certificateNames(d, factories[f.fei]));
}

/**
 * How BSI certification applies to one product:
 * - in_scope: a certificate at a linked site covers it.
 * - out_of_scope: a linked site is certified, but for other drugs.
 * - unconfirmed: a certificate names the drug, but not provably for this site or form.
 * - not_certified: no linked site is in our reviewed set. Others may hold one.
 * - not_checked: factory records did not load, or this build leaves certificates out.
 */
export type BsiScope = "in_scope" | "out_of_scope" | "unconfirmed" | "not_certified" | "not_checked";

export function bsiScope(d: Drug, factories: FactoryMap | null, mode?: Mode): BsiScope {
  if (!factories || isFdaOnly(mode)) return "not_checked";
  if (d.best_tier === "bsi_certified") return outsideBsiScope(d, factories) ? "out_of_scope" : "in_scope";
  const certified = d.factories.map((f) => recordOf(f, factories)).filter((f) => f?.bsi_amr?.certified);
  if (certified.length === 0) return "not_certified";
  return certified.some((f) => certificateNames(d, f ?? undefined)) ? "unconfirmed" : "out_of_scope";
}

/** Tier label for one product. Never says "certified" for a product its certificate leaves out. */
export function productTierLabel(d: Drug, tier: Tier, factories: FactoryMap | null, mode?: Mode): string {
  if (!d.is_antibiotic) return recordStatus(d, factories).label;
  if (tier !== "bsi_certified") return tierInfo(tier, mode).label;
  if (!factories) return "BSI site, certificate scope not checked";
  return outsideBsiScope(d, factories) ? "BSI site, product not in certificate scope" : TIER_INFO[tier].label;
}

export interface RecordStatus {
  label: string;
  short: string;
  meaning: string;
  badge: string;
  dot: string;
}

/**
 * Honest record status for everyday (non-antibiotic) prescription drugs, avoiding
 * antibiotic-only tier labels like BSI AMR Certified, Company Disclosed, or Hotspot.
 * The audit CSV prints the label once per linked site, so it never names an Indian
 * order, which belongs to one site. flagsBesideBadge gives the screen that note.
 */
export function recordStatus(d: Drug, factories?: FactoryMap | null): RecordStatus {
  if (siteFlags(d, factories).includes("epa_screening")) {
    return {
      label: SITE_FLAG.epa_screening.label,
      short: SITE_FLAG.epa_screening.short,
      meaning: TIER_INFO.epa_flagged.meaning,
      badge: "border-rose-200 bg-rose-50 text-rose-800",
      dot: "bg-rose-600",
    };
  }
  const maker = apiStatus(d);
  if (maker === "unlinked") {
    return {
      label: "No factory on record",
      short: "No factory on record",
      meaning: "No public source we hold links this FDA-listed prescription product to a registered manufacturing site.",
      badge: "border-dashed border-line-strong bg-surface text-ink-2",
      dot: "bg-zinc-400",
    };
  }
  if (maker === "named") {
    return {
      label: "Ingredient maker named",
      short: "Ingredient maker named",
      meaning: "A public FDA-derived record names an active-ingredient (API) maker for this product. That says who, not how cleanly. We found no independent wastewater certification for this type of drug.",
      // Never the green of a BSI certificate. A name on record is not a clean bill.
      badge: "border-indigo-200 bg-indigo-50 text-indigo-900",
      dot: "bg-indigo-600",
    };
  }
  return {
    label: "Factory linked, ingredient maker not named",
    short: "Ingredient maker not named",
    meaning: maker === "notCheckedYet"
      ? "A factory is linked in ProPublica's FDA-derived file, with no active-ingredient maker named. Not checked yet: we have not read this product's DailyMed FDA label. That says nothing about how it is made."
      : `Checked, not named: a factory is linked, and no public record we read names the active-ingredient (API) maker. ${GAP_MEANING}`,
    badge: "border-slate-300 bg-slate-100 text-slate-700",
    dot: "bg-slate-500",
  };
}
