import { isFdaOnly, type Mode } from "./buildMode";
import { date, isoDay, plural, siteName } from "./format";
import { apiDeclarations, declaredNames, declaredOnLabel, fdfDeclarations, isRepackLabel, labelCited, splFor } from "./spl";
import { bsiScope, isDocumented, namesDrug } from "./tiers";
import type { BsiCertificate, CertifiedStage, Drug, EvidenceKey, EvidenceStatus, Factory, FactoryLink, FactoryMap, LifecycleStatus, SplMap } from "./types";

export const STATUS_LABEL: Record<EvidenceStatus, string> = {
  documented: "Documented",
  partially_documented: "Partially documented",
  unresolved: "Unresolved",
  compliance_flag: "Compliance flag",
};

export const EVIDENCE_LABEL: Record<EvidenceKey, string> = {
  api_identity: "API synthesis site",
  fdf_identity: "Finished-dose (FDF) site",
  certificate_scope: "Product and stage certification",
  company_reporting: "Company wastewater reporting",
  regulatory_record: "Facility regulatory record",
};

export interface EvidenceRow {
  key: EvidenceKey;
  label: string;
  status: EvidenceStatus;
  detail: string;
  /** This build leaves the source out, so the status is a placeholder, not a search result. */
  unchecked?: true;
}

export const rowStatusLabel = (r: EvidenceRow): string => (r.unchecked ? "Not checked" : STATUS_LABEL[r.status]);

/** The product record names this site as an API maker. DECRS registrations never count. */
export const declaresApi = (f: FactoryLink): boolean =>
  f.product_role_declaration ? f.product_role_declaration === "api_only_declared" : f.api_mfr;

/** What FDA registers a site to do, wherever this build keeps it. Null when unknown, empty when FDA lists nothing. */
export const operationsOf = (link: FactoryLink, factory: Factory | null | undefined): string[] | null =>
  link.site_registered_operations ?? factory?.registered_operations ?? null;

export const STAGE_LABEL: Record<CertifiedStage, string> = {
  api: "Active ingredient (API)",
  fdf: "Finished dose (FDF)",
  api_and_fdf: "Active ingredient and finished dose",
};

/** One entry per certificate. Site-level fields fill in only when there is a single certificate to apply them to. */
export function certificatesOf(factory: Factory | null | undefined): BsiCertificate[] {
  const b = factory?.bsi_amr;
  if (!b?.certified) return [];
  const list = b.certificates ?? [];
  if (list.length > 1) return list;
  const only = list[0];
  return [
    {
      number: only?.number ?? b.license ?? "BSI certificate",
      scope: only?.scope ?? b.scope,
      source_url: only?.source_url ?? b.source_url,
      standard_version: only?.standard_version ?? b.standard_version,
      certified_stage: only?.certified_stage ?? b.certified_stage,
      certified_products_note: only?.certified_products_note ?? b.certified_products_note,
      address_ambiguity_note: only?.address_ambiguity_note ?? b.address_ambiguity_note,
      stage_note: only?.stage_note,
      standard_edition: only?.standard_edition ?? b.standard_edition,
      effective_date: only?.effective_date ?? b.effective_date,
      valid_until: only?.valid_until ?? b.valid_until,
      lifecycle_status: only?.lifecycle_status ?? b.lifecycle_status,
      days_until_expiry: only?.days_until_expiry ?? b.days_until_expiry,
      dosage_form_scope: only?.dosage_form_scope ?? b.dosage_form_scope,
    },
  ];
}

export const certificateEdition = (c: BsiCertificate): string | null => c.standard_version?.trim() || c.standard_edition?.trim() || null;

export const certificateForms = (c: BsiCertificate): string | null => [c.dosage_form_scope ?? []].flat().join(", ") || null;

/** The same window the pipeline uses for lifecycle_status, so the page and the data agree. */
export const EXPIRING_SOON_DAYS = 30;

const LIFECYCLE: LifecycleStatus[] = ["active", "expiring_soon", "expired"];

/** The day to judge expiry on: today, or the data's own date if the reader's clock runs behind it. */
export const expiryAsOf = (generatedAt?: string | null, today = isoDay()): string => {
  const built = generatedAt?.slice(0, 10) ?? "";
  return built > today ? built : today;
};

export interface Lifecycle {
  status: LifecycleStatus;
  /** Whole days left on `asOf`. Negative once expired, null when no date is on record. */
  days: number | null;
}

/**
 * Where a certificate stands on `asOf`, an ISO date. The pipeline's status is as
 * old as the build, so the date is checked again and the more urgent answer wins.
 * Null when the record gives neither.
 */
export function certificateLifecycle(c: Pick<BsiCertificate, "valid_until" | "lifecycle_status" | "days_until_expiry">, asOf: string): Lifecycle | null {
  const left = (Date.parse(c.valid_until?.slice(0, 10) ?? "") - Date.parse(asOf.slice(0, 10))) / 86_400_000;
  const days = Number.isNaN(left) ? null : left;
  const dated = days === null ? -1 : days < 0 ? 2 : days <= EXPIRING_SOON_DAYS ? 1 : 0;
  const status = LIFECYCLE[Math.max(dated, LIFECYCLE.indexOf(c.lifecycle_status!))];
  return status ? { status, days: days ?? c.days_until_expiry ?? null } : null;
}

/** Badge text for a certificate that needs a renewal check. Null while it has time left. */
export function expiryLabel(c: BsiCertificate, asOf: string): string | null {
  const status = certificateLifecycle(c, asOf)?.status;
  if (status === "expired") return "Expired — renewal unverified";
  if (status !== "expiring_soon") return null;
  return c.valid_until ? `Expires ${date(c.valid_until)} — verify renewal` : "Expires soon — verify renewal";
}

export interface ExpiryWarning {
  certificate: BsiCertificate;
  site: FactoryLink;
  status: LifecycleStatus;
  label: string;
}

/** Certificates at one site that have expired or soon will. */
export const siteExpiryWarnings = (site: FactoryLink, factory: Factory | null | undefined, asOf: string): ExpiryWarning[] =>
  certificatesOf(factory).flatMap((certificate) => {
    const label = expiryLabel(certificate, asOf);
    return label ? [{ certificate, site, label, status: certificateLifecycle(certificate, asOf)!.status }] : [];
  });

/** The same across every site linked to a product. `coversDrug` keeps a site's certificate from passing as the product's. */
export const expiryWarnings = (drug: Drug, factories: FactoryMap | null, asOf: string): (ExpiryWarning & { coversDrug: boolean })[] =>
  drug.factories.flatMap((site) =>
    siteExpiryWarnings(site, factories?.[site.fei], asOf).map((w) => ({
      ...w, coversDrug: namesDrug(drug, `${w.certificate.scope} ${w.certificate.certified_products_note ?? ""}`),
    })),
  );

export type CertificateGap = "stage" | "expiry_unknown" | "expiring_soon" | "expired";

/** What a certificate leaves for the supplier to answer. `today` is an ISO date. */
export function certificateGaps(c: BsiCertificate, today: string): CertificateGap[] {
  const gaps: CertificateGap[] = c.certified_stage === "api_and_fdf" ? [] : ["stage"];
  const status = certificateLifecycle(c, today)?.status;
  if (!status) gaps.push("expiry_unknown");
  else if (status !== "active") gaps.push(status);
  return gaps;
}

/** Certificates were issued against different editions, so the edition comes from the record and is never assumed. */
export const certificateStandard = (c: BsiCertificate): string =>
  `${certificateEdition(c) ?? "AMR Industry Alliance standard (edition not recorded)"} certification — not WHO Good or WHO Stringent certification (WHO 2024 Box 5)`;

/** An EPA flag replaces the tier, so a flagged site needs its evidence list read too. A site certificate is not company reporting. */
const reportsPublicly = (f: FactoryLink, factories: FactoryMap | null) =>
  f.tier === "company_disclosed" || Boolean(factories?.[f.fei]?.evidence.some((e) => e.level === "company_disclosed"));
export const isFlagged = (f: FactoryLink) => f.epa_violation_flag || f.tier === "epa_flagged";

const of = (n: number, total: number) => (total === 1 ? "The linked site" : `${n} of ${total} linked sites`);
const names = (sites: FactoryLink[]) => [...new Set(sites.map(siteName))].join("; ");
/** Ends a sentence with the names, without doubling the period in "Inc." */
const namesEnd = (sites: FactoryLink[]) => names(sites).replace(/\.?$/, ".");

const STRENGTH: EvidenceStatus[] = ["unresolved", "partially_documented", "documented"];
const stronger = (a: EvidenceStatus, b: EvidenceStatus) => (STRENGTH.indexOf(b) > STRENGTH.indexOf(a) ? b : a);
const oneLine = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

export interface MatrixOptions {
  /** Narrows the certificate, reporting and regulatory rows to one linked site. */
  site?: FactoryLink;
  /** Label declarations. Null or absent means they have not loaded. */
  spl?: SplMap | null;
  /** Decides which sources may be reported as searched. */
  buildMode?: Mode;
}

/**
 * The five questions the app can answer from public records, adapted from the
 * example audit checklist in WHO 2024, Annex 6, Table A6.1. The pipeline's own
 * status wins where it exists. The two identity rows belong to the product, not a
 * site. A declaration on the current label can raise them above that status. A
 * historical link cannot, and counts only where the pipeline gives no status.
 */
export function evidenceMatrix(drug: Drug, factories: FactoryMap | null, { site, spl, buildMode }: MatrixOptions = {}): EvidenceRow[] {
  const fdaOnly = isFdaOnly(buildMode);
  const unchecked = (key: EvidenceKey, what: string): EvidenceRow => ({
    key, label: EVIDENCE_LABEL[key], status: "unresolved", unchecked: true, detail: `This FDA-only build does not load ${what}, so this was not checked. Ask the supplier.`,
  });
  const sites = site ? [site] : drug.factories;
  const total = sites.length;
  const given = site ? undefined : drug.evidence_summary;
  const row = (key: EvidenceKey, derived: EvidenceStatus, detail: (s: EvidenceStatus) => string): EvidenceRow => {
    const status = given?.[key] ?? derived;
    return { key, label: EVIDENCE_LABEL[key], status, detail: detail(status) };
  };

  const api = drug.factories.filter(declaresApi);
  const unstated = sites.filter((f) => !declaresApi(f));
  const label = splFor(spl, drug.ndc);
  const labelApi = label ? apiDeclarations(label) : [];
  const labelFdf = label ? fdfDeclarations(label) : [];
  const sourceFdf = label ? fdfDeclarations(label, "source") : [];
  const sourceApi = label ? apiDeclarations(label, "source") : [];
  /** `direct` is on this product's own label, `viaSource` on the label of the product it was repacked from. */
  const identity = (key: "api_identity" | "fdf_identity", direct: boolean, viaSource: boolean, detail: (s: EvidenceStatus) => string): EvidenceRow => {
    const fromLabel = direct || (viaSource && label?.source_traversal_status === "verified") ? "documented" : viaSource ? "partially_documented" : "unresolved";
    const fromLink = key === "api_identity" && api.length > 0 ? "documented" : "unresolved";
    const status = stronger(drug.evidence_summary?.[key] ?? fromLink, fromLabel);
    return { key, label: EVIDENCE_LABEL[key], status, detail: detail(status) };
  };
  const viaSource = (found: typeof sourceFdf, role: string) =>
    oneLine(
      `The label of source product ${label!.source_ndc} declares ${declaredNames(found)} as ${role}. This product’s own label does not.`,
      label!.source_discrepancy_note,
    );
  const scope = bsiScope(site ? { ...drug, factories: sites, best_tier: site.tier } : drug, factories);
  const certified = sites.filter((f) => f.tier === "bsi_certified");
  const isPublic = sites.some((f) => reportsPublicly(f, factories)) || (!site && drug.evidence_flags?.has_company_disclosed === true);
  const flagged = sites.filter(isFlagged);
  const epaMatched = sites.filter((f) => factories?.[f.fei]?.epa_echo).length;

  return [
    identity("api_identity", labelApi.length > 0, sourceApi.length > 0, (status) => {
      const current = labelApi.length > 0 && `${labelCited(label!, labelApi)} ${declaredNames(labelApi)} for API manufacture.`;
      // An FDA-only build takes its links from the label itself, so repeating them as a second source would double count.
      const historical = api.length > 0 && !(fdaOnly && current) &&
        `${fdaOnly ? "DailyMed label data" : "Historical FDA label data (ProPublica)"} declares ${names(api)} as an API maker for this NDC.`;
      if (current || historical) {
        return oneLine(current, historical, !current && label !== null && declaredOnLabel(label) && "The current label does not list an API maker.",
          !current && label === null && status === "unresolved" && "We have not confirmed that against the current label.");
      }
      if (sourceApi.length > 0) return viaSource(sourceApi, "API maker");
      if (status !== "unresolved") return "Our data records an API declaration for this product, but its detail has not loaded.";
      return "No record names the site that made the active ingredient for this NDC.";
    }),
    // A link without a stated role is not evidence of finished-dose manufacture. Only the label's own declaration is.
    identity("fdf_identity", labelFdf.length > 0, sourceFdf.length > 0, (status) => {
      if (labelFdf.length > 0) return `${labelCited(label!, labelFdf)} ${declaredNames(labelFdf)} for manufacture. It does not say which site made a given lot.`;
      if (sourceFdf.length > 0) return viaSource(sourceFdf, "manufacturer");
      if (status !== "unresolved") return "Our data records a manufacturing declaration on the FDA label, but its detail has not loaded.";
      if (label && isRepackLabel(label)) return "The FDA label declares repacking or relabeling, and names no manufacturing site.";
      return unstated.length > 0
        ? `FDA data links ${plural(unstated.length, "site")} to this NDC but does not say what ${unstated.length === 1 ? "it" : "each"} did.`
        : "No linked site is identified as the finished-dose maker.";
    }),
    fdaOnly ? unchecked("certificate_scope", "BSI or other third-party certificates") : row("certificate_scope", scope === "in_scope" ? (certified.length === total ? "documented" : "partially_documented") : scope === "unconfirmed" ? "partially_documented" : "unresolved", () => {
      if (scope === "in_scope") {
        const cited = certified.map((f) => f.bsi_scope_detail).filter(Boolean).join(" ");
        return cited || `A BSI certificate at ${of(certified.length, total).toLowerCase()} names this drug. It covers only the stage and products it lists.`;
      }
      if (scope === "unconfirmed") {
        const cited = sites.map((f) => f.bsi_scope_detail).filter(Boolean).join(" ");
        const stages = new Set(sites.flatMap((f) => certificatesOf(factories?.[f.fei]).map((c) => c.certified_stage)));
        return oneLine(
          cited || "A BSI certificate at a linked site names this drug.",
          stages.size === 1 && stages.has("api")
            ? "It covers the active ingredient stage only, and no record confirms that this site made the ingredient in this product."
            : "The record does not confirm that a certificate covers this product and stage at this address.",
        );
      }
      if (scope === "out_of_scope") return "A linked site holds a BSI certificate for other products. It does not cover this one.";
      if (scope === "not_checked") return "Certificate scope is not checked until the factory records load.";
      return "Not in our reviewed BSI set for this product and stage. The set is not a complete list of certificates.";
    }),
    fdaOnly ? unchecked("company_reporting", "the AMR Benchmark or company disclosures") : row("company_reporting", isPublic ? "partially_documented" : "unresolved", (status) => {
      if (isPublic) return "A company behind the linked sites publishes some information. It covers the company, not this site or product.";
      if (status !== "unresolved") return "Reported confidentially to the AMR Benchmark. A buyer cannot check it in public.";
      return "We found no public reporting on antibiotic wastewater by the companies behind the linked sites.";
    }),
    row("regulatory_record", flagged.length > 0 ? "compliance_flag" : total > 0 && epaMatched === total ? "documented" : "unresolved", (status) =>
      flagged.length > 0
        ? `${of(flagged.length, total)} ${flagged.length === 1 ? "has" : "have"} a US EPA compliance flag: ${namesEnd(flagged)} It does not measure antibiotic discharge.`
        : status === "documented"
          ? "US EPA records match every linked site and show no compliance flag under our criteria."
          : "No public compliance record is matched to every linked site. Open EPA records cover US sites only.",
    ),
  ];
}

export const openGaps = (rows: EvidenceRow[]): EvidenceRow[] => rows.filter((r) => r.status !== "documented");

/**
 * Reasons one headline badge would mislead: linked sites differ, or a documented
 * site also carries an EPA flag or a hotspot link. Empty when the evidence agrees.
 */
export function mixedEvidence(d: Drug, mode?: Mode): string[] {
  const total = d.factories.length;
  const documented = d.factories.filter((f) => isDocumented(f.tier));
  const flagged = d.factories.filter(isFlagged);
  const hotspot = d.factories.filter((f) => f.hotspot_id != null);
  const silent = d.factories.filter((f) => f.tier === "undisclosed" || f.tier === "hotspot_undisclosed");
  const tiersDiffer = new Set(d.factories.map((f) => f.tier)).size > 1;
  const contradicts = isDocumented(d.best_tier) && flagged.length + hotspot.length > 0;
  if (!tiersDiffer && !contradicts && !d.evidence_summary?.has_conflicting_evidence && !d.evidence_flags?.has_conflicting_evidence) return [];

  const fdaOnly = isFdaOnly(mode);
  const reasons = [
    documented.length === 0 && d.evidence_flags?.has_company_disclosed && "A company behind a linked site publishes some wastewater information.",
    documented.length > 0 && `${of(documented.length, total)} ${documented.length === 1 ? "is" : "are"} certified or company disclosed.`,
    flagged.length > 0 && `${of(flagged.length, total)} ${flagged.length === 1 ? "has" : "have"} an EPA compliance flag: ${namesEnd(flagged)}`,
    hotspot.length > 0 && `${of(hotspot.length, total)} ${hotspot.length === 1 ? "is" : "are"} in a studied hotspot region: ${namesEnd(hotspot)} This is regional context, not a finding about the site.`,
    silent.length > 0 && fdaOnly && `${of(silent.length, total)} ${silent.length === 1 ? "has" : "have"} no matched EPA flag: ${namesEnd(silent)} Public disclosure was not checked in this build.`,
    silent.length > 0 && !fdaOnly && `${of(silent.length, total)} ${silent.length === 1 ? "has" : "have"} no public disclosure we found: ${namesEnd(silent)}`,
  ].filter((r): r is string => typeof r === "string");
  return reasons.length > 0 ? reasons : ["The linked records do not agree with each other."];
}
