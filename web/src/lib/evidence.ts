import { plural, siteName } from "./format";
import { bsiScope, isDocumented } from "./tiers";
import type { BsiCertificate, CertifiedStage, Drug, EvidenceKey, EvidenceStatus, Factory, FactoryLink, FactoryMap } from "./types";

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
}

/** The product record names this site as an API maker. DECRS registrations never count. */
export const declaresApi = (f: FactoryLink): boolean =>
  f.product_role_declaration ? f.product_role_declaration === "api_only_declared" : f.api_mfr;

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
    },
  ];
}

/** Certificates were issued against different editions, so the edition comes from the record and is never assumed. */
export const certificateStandard = (c: BsiCertificate): string =>
  `${c.standard_version?.trim() || "AMR Industry Alliance standard (edition not recorded)"} certification — not WHO Good or WHO Stringent certification (WHO 2024 Box 5)`;

/** An EPA flag replaces the tier, so a flagged site needs its evidence list read too. */
const reportsPublicly = (f: FactoryLink, factories: FactoryMap | null) =>
  isDocumented(f.tier) || Boolean(factories?.[f.fei]?.evidence.some((e) => e.level === "company_disclosed"));
export const isFlagged = (f: FactoryLink) => f.epa_violation_flag || f.tier === "epa_flagged";

const of = (n: number, total: number) => (total === 1 ? "The linked site" : `${n} of ${total} linked sites`);
const names = (sites: FactoryLink[]) => [...new Set(sites.map(siteName))].join("; ");
/** Ends a sentence with the names, without doubling the period in "Inc." */
const namesEnd = (sites: FactoryLink[]) => names(sites).replace(/\.?$/, ".");

/**
 * The five questions the app can answer from public records, adapted from the
 * example audit checklist in WHO 2024, Annex 6, Table A6.1. The pipeline's own
 * status wins where it exists. `site` narrows everything except API identity,
 * which belongs to the product, to one linked site.
 */
export function evidenceMatrix(drug: Drug, factories: FactoryMap | null, site?: FactoryLink): EvidenceRow[] {
  const sites = site ? [site] : drug.factories;
  const total = sites.length;
  const given = site ? undefined : drug.evidence_summary;
  const row = (key: EvidenceKey, derived: EvidenceStatus, detail: (s: EvidenceStatus) => string): EvidenceRow => {
    const status = given?.[key] ?? derived;
    return { key, label: EVIDENCE_LABEL[key], status, detail: detail(status) };
  };

  const api = drug.factories.filter(declaresApi);
  const unstated = sites.filter((f) => !declaresApi(f));
  const scope = bsiScope(site ? { ...drug, factories: sites, best_tier: site.tier } : drug, factories);
  const certified = sites.filter((f) => f.tier === "bsi_certified");
  const isPublic = sites.some((f) => reportsPublicly(f, factories)) || (!site && drug.evidence_flags?.has_company_disclosed === true);
  const flagged = sites.filter(isFlagged);
  const epaMatched = sites.filter((f) => factories?.[f.fei]?.epa_echo).length;

  return [
    row("api_identity", api.length > 0 ? "documented" : "unresolved", () =>
      api.length > 0
        ? `The product record declares ${names(api)} as an API maker for this NDC.`
        : "No record names the site that made the active ingredient for this NDC.",
    ),
    // A link without a stated role is not evidence of finished-dose manufacture.
    row("fdf_identity", "unresolved", () =>
      unstated.length > 0
        ? `FDA data links ${plural(unstated.length, "site")} to this NDC but does not say what ${unstated.length === 1 ? "it" : "each"} did.`
        : "No linked site is identified as the finished-dose maker.",
    ),
    row("certificate_scope", scope === "in_scope" ? (certified.length === total ? "documented" : "partially_documented") : scope === "unconfirmed" ? "partially_documented" : "unresolved", () => {
      if (scope === "in_scope") {
        const cited = certified.map((f) => f.bsi_scope_detail).filter(Boolean).join(" ");
        return cited || `A BSI certificate at ${of(certified.length, total).toLowerCase()} names this drug. It covers only the stage and products it lists.`;
      }
      if (scope === "unconfirmed") return "A BSI certificate names this drug, but the record does not confirm that it covers this product at this address.";
      if (scope === "out_of_scope") return "A linked site holds a BSI certificate for other products. It does not cover this one.";
      if (scope === "not_checked") return "Certificate scope is not checked until the factory records load.";
      return "We found no public certificate for this product and stage.";
    }),
    row("company_reporting", isPublic ? "partially_documented" : "unresolved", (status) => {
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
export function mixedEvidence(d: Drug): string[] {
  const total = d.factories.length;
  const documented = d.factories.filter((f) => isDocumented(f.tier));
  const flagged = d.factories.filter(isFlagged);
  const hotspot = d.factories.filter((f) => f.hotspot_id != null);
  const silent = d.factories.filter((f) => f.tier === "undisclosed" || f.tier === "hotspot_undisclosed");
  const tiersDiffer = new Set(d.factories.map((f) => f.tier)).size > 1;
  const contradicts = isDocumented(d.best_tier) && flagged.length + hotspot.length > 0;
  if (!tiersDiffer && !contradicts && !d.evidence_summary?.has_conflicting_evidence && !d.evidence_flags?.has_conflicting_evidence) return [];

  const reasons = [
    documented.length === 0 && d.evidence_flags?.has_company_disclosed && "A company behind a linked site publishes some wastewater information.",
    documented.length > 0 && `${of(documented.length, total)} ${documented.length === 1 ? "is" : "are"} certified or company disclosed.`,
    flagged.length > 0 && `${of(flagged.length, total)} ${flagged.length === 1 ? "has" : "have"} an EPA compliance flag: ${namesEnd(flagged)}`,
    hotspot.length > 0 && `${of(hotspot.length, total)} ${hotspot.length === 1 ? "is" : "are"} in a studied hotspot region: ${namesEnd(hotspot)} This is regional context, not a finding about the site.`,
    silent.length > 0 && `${of(silent.length, total)} ${silent.length === 1 ? "has" : "have"} no public disclosure: ${namesEnd(silent)}`,
  ].filter((r): r is string => typeof r === "string");
  return reasons.length > 0 ? reasons : ["The linked records do not agree with each other."];
}
