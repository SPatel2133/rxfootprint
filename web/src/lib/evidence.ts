import { isFdaOnly, type Mode } from "./buildMode";
import { date, isoDay, place, plural, siteName } from "./format";
import { orderedSites, orderDate } from "./orders";
import { strictest } from "./pnec";
import { apiDeclarations, declarationName, declaredNames, declaredOnLabel, directDeclarations, fdfDeclarations, isRepackLabel, labelCited, operationNames, sourceChain, sourceDeclarations, splFor } from "./spl";
import { bsiScope, CERTIFIED_ELSEWHERE, declaresApi, holdsBsiCertificate, isDocumented, isFlagged, isLabelTextLink, namesDrug, recordOf } from "./tiers";
import type { BsiCertificate, CertifiedStage, Drug, EvidenceKey, EvidenceStatus, Factory, FactoryLink, FactoryMap, IngredientPnec, LifecycleStatus, Pnec, SplDeclaration, SplMap } from "./types";

export { declaresApi, isFlagged };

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

/** The same questions in plain words, for the page. Letters and exports keep the exact terms above. */
export const PLAIN_EVIDENCE_LABEL: Record<EvidenceKey, string> = { ...EVIDENCE_LABEL, api_identity: "Active ingredient maker (API)" };

export interface EvidenceRow {
  key: EvidenceKey;
  label: string;
  status: EvidenceStatus;
  detail: string;
  /** This build leaves the source out, so the status is a placeholder, not a search result. */
  unchecked?: true;
  /** Antibiotic-only standard that does not apply to everyday non-antibiotic drugs. */
  notApplicable?: true;
  /** DailyMed label has not yet been read, so unresolved must not imply the label was checked and blank. */
  notFetched?: true;
}

/** For letters and exports, which keep their exact terms. The page uses pageStatusLabel. */
export const rowStatusLabel = (r: EvidenceRow): string =>
  r.notApplicable ? "Not applicable" : r.unchecked ? "Not checked" : r.notFetched && r.status === "unresolved" ? "Label not read" : STATUS_LABEL[r.status];

const NO_API_MAKER = "No record names the site that made the active ingredient for this NDC.";
/** The same status in the page's own words: a label nobody has read is not a label that names no one. */
export const pageStatusLabel = (r: EvidenceRow): string =>
  r.notApplicable ? "Does not apply"
    : r.notFetched && r.status === "unresolved" ? "Not checked yet"
      : r.status === "unresolved" && !r.unchecked && r.detail === NO_API_MAKER ? "Checked, not named"
        : rowStatusLabel(r);

const sameFei = (a: string | null | undefined, b: string) => Boolean(a) && a!.replace(/^0+/, "") === b.replace(/^0+/, "");

/**
 * What the record says one linked site did for one product. The current label
 * comes first, then the label of the product it was repacked from, then the
 * historical link. The drawer, the letters and the product schedule all read it
 * from here, so they cannot disagree with each other or with the matrix.
 */
export interface SiteRole {
  basis: "label" | "source_label" | "history" | "none";
  /** Operations the label declares at this FEI, by FDA name. */
  operations: string[];
  makesApi: boolean;
  makesFdf: boolean;
}

export function siteRole(drug: Drug, link: FactoryLink, spl: SplMap | null | undefined): SiteRole {
  const label = splFor(spl, drug.ndc);
  const at = (list: SplDeclaration[]) => list.filter((d) => sameFei(d.fei, link.fei));
  const history = declaresApi(link);
  for (const basis of ["label", "source_label"] as const) {
    const where = basis === "label" ? "direct" : "source";
    const operations = label ? [...new Set(at(basis === "label" ? directDeclarations(label) : sourceDeclarations(label)).flatMap(operationNames))] : [];
    if (label && operations.length > 0) {
      return { basis, operations, makesApi: history || at(apiDeclarations(label, where)).length > 0, makesFdf: at(fdfDeclarations(label, where)).length > 0 };
    }
  }
  return { basis: history ? "history" : "none", operations: [], makesApi: history, makesFdf: false };
}

const ROLE_SOURCE = { label: "the FDA label declares", source_label: "the source product’s label declares" } as const;

/** The role in a few words, for a letter or a table cell. */
export function siteRoleText(r: SiteRole): string {
  if (r.basis === "history") return "historical FDA label data declares API manufacture";
  if (r.basis === "none") return "role not specified";
  const history = r.makesApi && !r.operations.includes("API MANUFACTURE");
  return `${ROLE_SOURCE[r.basis]} ${r.operations.join(", ")}${history ? "; historical data declares API manufacture" : ""}`;
}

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

/**
 * A site can hold many certificates, and few may concern the product on screen.
 * Those whose own text names the drug come first. The rest are kept apart, so a
 * long list cannot pass for evidence about this product.
 */
export function certificatesFor(drug: Drug, factory: Factory | null | undefined): { naming: BsiCertificate[]; other: BsiCertificate[] } {
  const naming: BsiCertificate[] = [];
  const other: BsiCertificate[] = [];
  for (const c of certificatesOf(factory)) (namesDrug(drug, `${c.scope} ${c.certified_products_note ?? ""}`) ? naming : other).push(c);
  return { naming, other };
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
    siteExpiryWarnings(site, recordOf(site, factories), asOf).map((w) => ({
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
  f.tier === "company_disclosed" || Boolean(recordOf(f, factories)?.evidence.some((e) => e.level === "company_disclosed"));

const of = (n: number, total: number) => (total === 1 ? "The linked site" : `${n} of ${total} linked sites`);
const names = (sites: FactoryLink[]) => [...new Set(sites.map(siteName))].join("; ");
/** Links that rest on text printed on a label. No row may read one as a record of the site. */
const textOnly = (sites: FactoryLink[]) => sites.length > 0 && sites.every(isLabelTextLink);
const TEXT_ONLY = "The only tie to a site is text printed on a label, which no facility ID confirms";
const NOT_CREDITED: Partial<Record<EvidenceKey, string>> = {
  certificate_scope: `${TEXT_ONLY}, so we credit no certificate of that site to this product.`,
  company_reporting: `${TEXT_ONLY}, so we credit no company reporting to this product.`,
  regulatory_record: `${TEXT_ONLY}, so we pass on no EPA record or regulator’s order of that site.`,
};
/** Where the text is printed: on this label, or on the one it was sourced from. */
const textLabel = (sites: FactoryLink[]) => {
  const via = sites.find((f) => f.prose_via_source_ndc)?.prose_via_source_ndc;
  return via ? `the label of source product ${via}` : "the label";
};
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
  const notApplicable = (key: EvidenceKey): EvidenceRow => ({
    key,
    label: EVIDENCE_LABEL[key],
    status: "unresolved",
    notApplicable: true,
    detail: "Antibiotic standard — does not apply to this drug. We found no independent wastewater certification for this type of drug.",
  });
  const unchecked = (key: EvidenceKey, what: string): EvidenceRow => ({
    key, label: EVIDENCE_LABEL[key], status: "unresolved", unchecked: true, detail: `This FDA-only build does not load ${what}, so this was not checked. Ask the supplier.`,
  });
  const sites = site ? [site] : drug.factories;
  const total = sites.length;
  const given = site ? undefined : drug.evidence_summary;
  const row = (key: EvidenceKey, derived: EvidenceStatus, detail: (s: EvidenceStatus) => string): EvidenceRow => {
    const raw = given?.[key];
    const status = raw && raw !== "not_applicable" ? raw : derived;
    return { key, label: EVIDENCE_LABEL[key], status, detail: detail(status) };
  };

  const api = drug.factories.filter(declaresApi);
  const unstated = sites.filter((f) => !declaresApi(f));
  const label = splFor(spl, drug.ndc);
  // Some establishments carry a DUNS number that maps to no FDA facility. The label names them, but they identify no site.
  const identified = (list: SplDeclaration[]) => list.filter((d) => d.fei);
  const labelApi = label ? identified(apiDeclarations(label)) : [];
  const labelFdf = label ? identified(fdfDeclarations(label)) : [];
  const unmatched = label ? [...apiDeclarations(label), ...fdfDeclarations(label)].filter((d) => !d.fei) : [];
  const noFacility = (list: SplDeclaration[]) => `The FDA label names ${declaredNames(list)} for manufacture, with no FDA facility ID we could match, so the site is not confirmed.`;
  const sourceFdf = label ? fdfDeclarations(label, "source") : [];
  const sourceApi = label ? apiDeclarations(label, "source") : [];
  /** `direct` is on this product's own label, `viaSource` on the label of the product it was repacked from. */
  const unreadLabel = drug.spl_status === "not_fetched" && label === null;
  const identity = (key: "api_identity" | "fdf_identity", direct: boolean, viaSource: boolean, detail: (s: EvidenceStatus) => string): EvidenceRow => {
    const fromLabel = direct || (viaSource && label?.source_traversal_status === "verified") ? "documented" : viaSource ? "partially_documented" : "unresolved";
    const fromLink = key === "api_identity" && api.length > 0 ? "documented" : "unresolved";
    const raw = drug.evidence_summary?.[key];
    const summaryStatus = raw && raw !== "not_applicable" ? raw : undefined;
    const status = stronger(summaryStatus ?? fromLink, fromLabel);
    return {
      key,
      label: EVIDENCE_LABEL[key],
      status,
      ...(unreadLabel && status === "unresolved" ? { notFetched: true as const } : {}),
      detail: detail(status),
    };
  };
  const viaSource = (found: typeof sourceFdf, role: string) => {
    const chain = sourceChain(label!);
    return oneLine(
      `The label of source product ${label!.source_ndc} declares ${declaredNames(found)} as ${role}${found.every((d) => !d.fei) ? ", with no FDA facility ID we could match" : ""}. This product’s own label does not.`,
      chain.length > 1 && `We reached it in ${chain.length} steps: ${chain.join(", then ")}.`,
      label!.source_discrepancy_note,
    );
  };
  const scope = bsiScope(site ? { ...drug, factories: sites, best_tier: site.tier } : drug, factories);
  const certified = sites.filter((f) => f.tier === "bsi_certified");
  const isPublic = sites.some((f) => reportsPublicly(f, factories)) || (!site && drug.evidence_flags?.has_company_disclosed === true);
  const flagged = sites.filter(isFlagged);
  const ordered = orderedSites(sites, factories);
  // "Matches every site and shows nothing" is only true of a site the product is surely tied to.
  const epaMatched = sites.filter((f) => !f.unconfirmed_address_match && recordOf(f, factories)?.epa_echo).length;

  const regulatory = (): EvidenceRow => {
    const found = [
      flagged.length > 0 && `${of(flagged.length, total)} ${flagged.length === 1 ? "has" : "have"} public US EPA ECHO entries that meet RxFootprint’s screening threshold: ${namesEnd(flagged)} That is not an EPA designation, and it does not measure antibiotic discharge.`,
      ordered.length > 0 && `${of(ordered.length, total)} ${ordered.length === 1 ? "is" : "are"} named in an Indian regulator’s order: ${ordered
        .map((f) => `${siteName(f)} (${factories![f.fei]!.regulatory_orders!.map((o) => `${o.case_id}, ${orderDate(o)}`).join("; ")})`)
        .join("; ")}. It concerns permits or consents and measures no antibiotic.`,
    ].filter((t): t is string => typeof t === "string");
    // The order sits with the site, so it counts even where the product's own summary was written without it.
    if (found.length > 0) return { key: "regulatory_record", label: EVIDENCE_LABEL.regulatory_record, status: "compliance_flag", detail: found.join(" ") };
    return row("regulatory_record", total > 0 && epaMatched === total ? "documented" : "unresolved", (status) =>
      status === "documented"
        ? "US EPA records match every linked site and show nothing that meets our screening threshold."
        : status === "compliance_flag"
          ? "Our data records a compliance finding at a linked site, but its detail has not loaded."
          : "No public compliance record is matched to every linked site. Open EPA records cover US sites only.",
    );
  };

  /** These three are questions about a site, so without one there was nothing to look up. */
  const noSite = (r: EvidenceRow): EvidenceRow =>
    r.notApplicable ? r : textOnly(sites) && !r.unchecked && r.status === "unresolved" && NOT_CREDITED[r.key] ? { ...r, detail: NOT_CREDITED[r.key]! } : total > 0 || r.unchecked || r.status !== "unresolved" || r.key.endsWith("_identity") ? r : { ...r, detail: "No factory is linked to this product, so there is no site to check." };

  const rows = [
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
      const named = unmatched.filter((d) => apiDeclarations(label!).includes(d));
      if (named.length > 0) return noFacility(named);
      if (unreadLabel) {
        return "FDA label on DailyMed has not yet been read for this product. Historical ProPublica records name no active-ingredient maker.";
      }
      return NO_API_MAKER;
    }),
    // A link without a stated role is not evidence of finished-dose manufacture. Only the label's own declaration is.
    identity("fdf_identity", labelFdf.length > 0, sourceFdf.length > 0, (status) => {
      if (labelFdf.length > 0) return `${labelCited(label!, labelFdf)} ${declaredNames(labelFdf)} for manufacture. It does not say which site made a given lot.`;
      if (sourceFdf.length > 0) return viaSource(sourceFdf, "manufacturer");
      const named = unmatched.filter((d) => fdfDeclarations(label!).includes(d));
      if (named.length > 0) return noFacility(named);
      if (status !== "unresolved") return "Our data records a manufacturing declaration on the FDA label, but its detail has not loaded.";
      if (textOnly(sites)) return `Text on ${textLabel(sites)} names a maker and place that match ${namesEnd(sites)} No facility ID confirms it, so the finished-dose site stays open.`;
      if (label && isRepackLabel(label)) return "The FDA label declares repacking or relabeling, and names no manufacturing site.";
      if (label && declaredOnLabel(label)) return "The FDA label declares operations for this NDC, but none of them is manufacture.";
      if (unreadLabel) {
        return unstated.length > 0
          ? "FDA label on DailyMed has not yet been read for this product. Historical ProPublica records link a site without stating its manufacturing role."
          : "FDA label on DailyMed has not yet been read for this product, and no factory is on record.";
      }
      return unstated.length > 0
        ? `FDA data links ${plural(unstated.length, "site")} to this NDC but does not say what ${unstated.length === 1 ? "it" : "each"} did.`
        : "No linked site is identified as the finished-dose maker.";
    }),
    !drug.is_antibiotic ? notApplicable("certificate_scope") : fdaOnly ? unchecked("certificate_scope", "BSI or other third-party certificates") : row("certificate_scope", scope === "in_scope" ? (certified.length === total ? "documented" : "partially_documented") : scope === "unconfirmed" ? "partially_documented" : "unresolved", () => {
      if (scope === "in_scope") {
        const cited = certified.map((f) => f.bsi_scope_detail).filter(Boolean).join(" ");
        return cited || `A BSI certificate at ${of(certified.length, total).toLowerCase()} names this drug. It covers only the stage and products it lists.`;
      }
      if (scope === "unconfirmed") {
        const cited = sites.map((f) => f.bsi_scope_detail).filter(Boolean).join(" ");
        const stages = new Set(sites.flatMap((f) => certificatesOf(recordOf(f, factories)).map((c) => c.certified_stage)));
        return oneLine(
          cited || "A BSI certificate at a linked site names this drug.",
          stages.size === 1 && stages.has("api")
            ? "It covers the active ingredient stage only, and no record confirms that this site made the ingredient in this product."
            : "The record does not confirm that a certificate covers this product and stage at this address.",
        );
      }
      if (scope === "out_of_scope") return `${total === 1 ? "" : "At a linked site: "}${CERTIFIED_ELSEWHERE} No certificate on record names this drug.`;
      if (scope === "not_checked") return "Certificate scope is not checked until the factory records load.";
      if (sites.some((f) => holdsBsiCertificate(recordOf(f, factories)))) return CERTIFIED_ELSEWHERE;
      return "Not in our reviewed BSI set for this product and stage. The set is not a complete list of certificates.";
    }),
    !drug.is_antibiotic ? notApplicable("company_reporting") : fdaOnly ? unchecked("company_reporting", "the AMR Benchmark or company disclosures") : row("company_reporting", isPublic ? "partially_documented" : "unresolved", (status) => {
      if (isPublic) return "A company behind the linked sites publishes some information. It covers the company, not this site or product.";
      if (status !== "unresolved") return "A company behind a linked site publishes general information without results against antibiotic limits, or reported confidentially to the AMR Benchmark. A buyer cannot check it in public.";
      return oneLine(
        "We found no public results on antibiotic wastewater by the companies behind the linked sites.",
        sites.some((f) => recordOf(f, factories)?.parent_disclosure_unconfirmed) && "A parent company publishes some, but nothing we read shows that they cover the linked site.",
      );
    }),
    regulatory(),
  ];
  return rows.map(noSite);
}

export interface Verdict {
  documented: number;
  /** Items this build could check. */
  checked: number;
  /** "2 of 5 evidence questions answered by public records" */
  headline: string;
  /** What was found and what is missing, most telling first. */
  points: string[];
  /** The two together, in one line. */
  text: string;
}

/** The matrix as a count, for the top of the drawer. Built from the same rows, so it cannot say more than they do. */
export function evidenceVerdict(drug: Drug, rows: EvidenceRow[], spl: SplMap | null | undefined): Verdict {
  const label = splFor(spl, drug.ndc);
  const rowOf = (key: EvidenceKey) => rows.find((r) => r.key === key && !r.unchecked && !r.notApplicable);
  const status = (key: EvidenceKey) => rowOf(key)?.status;
  const checked = rows.filter((r) => !r.unchecked && !r.notApplicable);
  const documented = checked.filter((r) => r.status === "documented").length;
  const [fdfRow, apiRow] = [rowOf("fdf_identity"), rowOf("api_identity")];
  const [fdf, api, certificate] = [fdfRow?.status, apiRow?.status, status("certificate_scope")];
  const own = label && fdfDeclarations(label).some((d) => d.fei);
  const sourceMatched = label && fdfDeclarations(label, "source").some((d) => d.fei);
  const unmatched = (list: SplDeclaration[]) => list.some((d) => !d.fei);
  const points = [
    drug.factories.length === 0 && (!drug.is_antibiotic && drug.spl_status === "not_fetched" && !label ? "Not linked in ProPublica’s generic factory file; FDA label not yet read" : "No source links this product to a factory"),
    textOnly(drug.factories) && "Linked only by unconfirmed label text",
    fdf === "documented"
      ? own ? "Label declares finished-dose site" : label ? (sourceMatched || !unmatched(fdfDeclarations(label, "source")) ? "Source product’s label declares finished-dose site" : "Source product’s label declares finished-dose site, with no matched facility") : "Finished-dose site documented"
      : fdf === "partially_documented" ? "Finished-dose site partly documented"
        : label && isRepackLabel(label) ? "Label declares repacking only"
          : label && unmatched(fdfDeclarations(label)) ? "Label names a finished-dose maker with no matched facility"
            : fdfRow?.notFetched ? "Finished-dose site unresolved (FDA label not yet read)" : "Finished-dose site unresolved",
    api === "documented" ? "API maker named"
      : api === "partially_documented" ? "API maker partly documented"
        : drug.factories.some(declaresApi) ? "API maker named only in historical data"
          : label && unmatched(apiDeclarations(label)) ? "Label names an API maker with no matched facility"
            : apiRow?.notFetched ? "API maker not named (FDA label not yet read)" : "API maker undisclosed",
    certificate === "documented" && "certificate covers this product",
    certificate === "partially_documented" && "certificate scope partly confirmed",
    status("regulatory_record") === "compliance_flag" && "compliance record at a linked site",
  ].filter((p): p is string => typeof p === "string");
  const headline = `${documented} of ${checked.length} evidence questions answered by public records`;
  return { documented, checked: checked.length, headline, points, text: `${headline} — ${points.join("; ")}` };
}

const closed = (s: string) => s.replace(/\.?$/, ".");

/** "X in Kundl, Austria", or a count with the first one named. */
const sitesText = (sites: string[]) =>
  sites.length === 1 ? sites[0]! : sites.length === 2 ? `2 sites, ${sites[0]} and ${sites[1]}` : `${sites.length} sites, including ${sites[0]}`;

/**
 * What the record says about this product, in one or two plain sentences. A link
 * is only ever a link: a site is called a manufacturer where an FDA label
 * declares it, and the sentence then says that the label is the source.
 */
export function plainAnswer(drug: Drug, rows: EvidenceRow[], spl: SplMap | null | undefined): string {
  const label = splFor(spl, drug.ndc);
  const status = (key: EvidenceKey) => rows.find((r) => r.key === key)?.status ?? "unresolved";
  const linked = (sites: FactoryLink[]) => sitesText([...new Set(sites.map((f) => `${siteName(f)} in ${place(f)}`))]);
  const declared = (list: SplDeclaration[]) =>
    sitesText([...new Map(list.map((d) => {
      const link = drug.factories.find((f) => sameFei(d.fei, f.fei));
      return [d.fei?.replace(/^0+/, "") || declarationName(d), `${declarationName(d)}${link ? ` in ${place(link)}` : ""}`] as const;
    })).values()]);
  const found = (list: SplDeclaration[]) => ({ matched: list.filter((d) => d.fei), unmatched: list.filter((d) => !d.fei) });
  const own = { fdf: found(label ? fdfDeclarations(label) : []), api: found(label ? apiDeclarations(label) : []) };
  const source = { fdf: found(label ? fdfDeclarations(label, "source") : []), api: found(label ? apiDeclarations(label, "source") : []) };
  const steps = label ? sourceChain(label).length : 0;
  const history = drug.factories.filter(declaresApi);
  const sentences: string[] = [];

  // Nobody has looked yet, so the answer must not read like the result of a search.
  if (drug.factories.length === 0 && drug.spl_status === "not_fetched" && !label && !drug.is_antibiotic) {
    return "Not checked yet: this product is not linked to a factory in ProPublica’s generic-drug file, and we have not read its DailyMed FDA label. We do not know who made it, or who made the active ingredient.";
  }

  let makerKnown = true;
  if (own.fdf.matched.length > 0) {
    sentences.push(`The FDA label names ${declared(own.fdf.matched)}, for the manufacture of this product`);
  } else if (source.fdf.matched.length > 0) {
    sentences.push(
      steps > 1
        ? `This label names a source product, which names a source of its own. The last label in that chain names ${declared(source.fdf.matched)}, for manufacture`
        : `This label names the product it was repacked from, and that product’s label names ${declared(source.fdf.matched)}, for manufacture`,
    );
  } else {
    if (textOnly(drug.factories)) sentences.push(`Text on ${textLabel(drug.factories)} names a maker and place that match ${linked(drug.factories)}, but no facility ID confirms the link`);
    else if (drug.factories.length > 0) sentences.push(`Public records link this product to ${linked(drug.factories)}`);
    else sentences.push("No public record we found links this product to a factory");
    makerKnown = status("fdf_identity") !== "unresolved";
    // A firm with no facility ID is still a name, and the reader should get it.
    if (makerKnown && source.fdf.unmatched.length > 0) sentences.push(`The source product’s label names ${declaredNames(source.fdf.unmatched)} for manufacture, with no FDA facility ID we could match`);
    else if (makerKnown) sentences.push("An FDA label declaration of its manufacturer is on record, but we do not hold its detail");
    else if (own.fdf.unmatched.length > 0) {
      sentences.push(`The FDA label names ${declaredNames(own.fdf.unmatched)} for manufacture, with no FDA facility ID we could match`);
      makerKnown = true;
    }
  }

  let apiKnown = true;
  if (own.api.matched.length > 0) {
    const same = declared(own.api.matched) === declared(own.fdf.matched);
    const names = same ? (new Set(own.api.matched.map((d) => d.fei)).size === 1 ? "the same site" : "the same sites") : `${declared(own.api.matched)},`;
    sentences.push(`${own.fdf.matched.length > 0 ? "It also" : "The FDA label"} names ${names} for the active ingredient`);
  }
  else if (source.api.matched.length > 0) sentences.push(`The source product’s label names ${declared(source.api.matched)}, for the active ingredient`);
  else if (history.length > 0) {
    sentences.push(`Older FDA label data names ${linked(history)}, for the active ingredient${status("api_identity") === "unresolved" ? ", and no current label we hold confirms it" : ""}`);
  } else if (source.api.unmatched.length > 0) sentences.push(`The source product’s label names ${declaredNames(source.api.unmatched)} for the active ingredient, with no FDA facility ID we could match`);
  else if (status("api_identity") !== "unresolved") sentences.push("A record of who made the active ingredient exists, but we do not hold its detail");
  else if (own.api.unmatched.length > 0) sentences.push(`The FDA label names ${declaredNames(own.api.unmatched)} for the active ingredient, with no FDA facility ID we could match`);
  else apiKnown = false;

  const unreadLabel = drug.spl_status === "not_fetched" && !label;
  if (makerKnown && !apiKnown) {
    sentences.push(
      unreadLabel
        ? "Historical ProPublica records do not name who made the active ingredient, and this product’s DailyMed FDA label has not yet been read"
        : "No public record we found says who made the active ingredient",
    );
  }
  if (!makerKnown && apiKnown) {
    sentences.push(
      unreadLabel
        ? "Historical ProPublica records do not say who made the finished product, and this product’s DailyMed FDA label has not yet been read"
        : "No public record we found says who made the finished product",
    );
  }
  if (!makerKnown && !apiKnown) {
    sentences.push(
      label && isRepackLabel(label) ? "The FDA label declares only repacking or relabeling, so we do not know who made the product or its active ingredient"
        : label && declaredOnLabel(label) ? "The FDA label declares other work but no manufacture, so we do not know who made the product or its active ingredient"
          : unreadLabel && drug.factories.length > 0 ? "Historical ProPublica records do not say what each linked site did or who made the active ingredient, and this product’s DailyMed FDA label has not yet been read"
            : unreadLabel ? "This product’s DailyMed FDA label has not yet been read, and no factory is on record"
              : drug.factories.length === 0 || textOnly(drug.factories) ? "We do not know who made it, or who made the active ingredient"
                : `They do not say what ${drug.factories.length === 1 ? "that site" : "each site"} did, or who made the active ingredient`,
    );
  }
  return sentences.map(closed).join(" ");
}

/** The first thing to doubt about the answer above. Null when every link rests on an ID, or the label itself declares the site. */
export function linkCaveat(drug: Drug): string | null {
  if (textOnly(drug.factories)) return "This link rests on label text that nobody has confirmed. It brings no certificate, company reporting, EPA record or order with it.";
  const weak = drug.factories.filter((f) => f.unconfirmed_address_match);
  if (weak.length === 0) return null;
  const which = drug.factories.length === 1 ? "This link rests" : weak.length === drug.factories.length ? "These links rest" : `${weak.length} of these ${drug.factories.length} links ${weak.length === 1 ? "rests" : "rest"}`;
  return `${which} on an address match that nobody has confirmed.${weak.some((f) => f.address_match_contradicted) ? " The label’s own text names another place." : ""}`;
}

export const SAFETY_LINE = "A gap in the record is not evidence of pollution, and not evidence of clean operations. Don’t stop or switch a medicine because of this page.";

// ---------- discharge targets in plain words ----------

export interface PnecScale {
  min: number;
  max: number;
  median: number;
  count: number;
}

/** The published table's own range. Used until the table loads. */
export const PNEC_SCALE: PnecScale = { min: 16, max: 210_000, median: 500, count: 134 };

/** The strictest target of every antibiotic in the table. */
export function pnecScale(table: Pnec[] | null | undefined): PnecScale {
  const values = (table ?? [])
    .map((p) => strictest({ ingredient: p.generic_name, who_pnec_res_ng_l: p.who_pnec_res_ng_l ?? null, who_pnec_eco_ng_l: p.who_pnec_eco_ng_l ?? null, amria_pnec_mic_ng_l: p.pnec_mic_ng_l, amria_pnec_env_ng_l: p.pnec_env_ng_l }))
    .filter((v): v is number => v !== null && v > 0)
    .sort((a, b) => a - b);
  if (values.length < 2) return PNEC_SCALE;
  const mid = values.length / 2;
  return { min: values[0]!, max: values.at(-1)!, median: values.length % 2 ? values[Math.floor(mid)]! : (values[mid - 1]! + values[mid]!) / 2, count: values.length };
}

/** Where a value sits between the ends of a log scale, from 0 to 1. */
export function logPosition(value: number, { min, max }: Pick<PnecScale, "min" | "max">): number {
  if (!(value > 0) || max <= min) return 0;
  return Math.min(1, Math.max(0, Math.log(value / min) / Math.log(max / min)));
}

/** The strictest target, and what it protects. Ecology only where its target is the lower of the two. */
export function governingTarget(p: IngredientPnec): { value: number; endpoint: "resistance" | "ecology" } | null {
  const value = strictest(p);
  if (value === null) return null;
  return { value, endpoint: value === p.who_pnec_res_ng_l || value === p.amria_pnec_mic_ng_l ? "resistance" : "ecology" };
}

export const targetMeaning = (endpoint: "resistance" | "ecology"): string =>
  `Below this, the antibiotic is not expected to ${endpoint === "ecology" ? "harm aquatic life" : "promote resistant bacteria"}. This is a target, not a measurement from any factory.`;

export const openGaps = (rows: EvidenceRow[]): EvidenceRow[] => rows.filter((r) => !r.notApplicable && r.status !== "documented");

/**
 * Reasons one headline badge would mislead: linked sites differ, or a documented
 * site also carries an EPA flag or a hotspot link. Empty when the evidence agrees.
 */
export function mixedEvidence(d: Drug, mode?: Mode): string[] {
  const total = d.factories.length;
  const documented = d.factories.filter((f) => isDocumented(f.tier));
  const flagged = d.factories.filter(isFlagged);
  const hotspot = d.factories.filter((f) => f.hotspot_id != null);
  const undisclosed = d.factories.filter((f) => f.tier === "undisclosed" || f.tier === "hotspot_undisclosed");
  const tiersDiffer = new Set(d.factories.map((f) => f.tier)).size > 1;
  const contradicts = isDocumented(d.best_tier) && flagged.length + hotspot.length > 0;
  if (!tiersDiffer && !contradicts && !d.evidence_summary?.has_conflicting_evidence && !d.evidence_flags?.has_conflicting_evidence) return [];

  const fdaOnly = isFdaOnly(mode);
  const reasons = [
    documented.length === 0 && d.evidence_flags?.has_company_disclosed && "A company behind a linked site publishes some wastewater information.",
    documented.length > 0 && `${of(documented.length, total)} ${documented.length === 1 ? "is" : "are"} certified or company disclosed.`,
    flagged.length > 0 && `${of(flagged.length, total)} ${flagged.length === 1 ? "has" : "have"} an EPA compliance flag from public ECHO records: ${namesEnd(flagged)}`,
    hotspot.length > 0 && `${of(hotspot.length, total)} ${hotspot.length === 1 ? "is" : "are"} in a studied hotspot region: ${namesEnd(hotspot)} This is regional context, not a finding about the site.`,
    undisclosed.length > 0 && fdaOnly && `${of(undisclosed.length, total)} ${undisclosed.length === 1 ? "has" : "have"} no matched EPA flag: ${namesEnd(undisclosed)} Public disclosure was not checked in this build.`,
    undisclosed.length > 0 && !fdaOnly && `${of(undisclosed.length, total)} ${undisclosed.length === 1 ? "has" : "have"} no public disclosure we found: ${namesEnd(undisclosed)}`,
  ].filter((r): r is string => typeof r === "string");
  return reasons.length > 0 ? reasons : ["The linked records do not agree with each other."];
}

/** The disagreement as a count, short enough for a badge. Null when the evidence agrees. */
export function mixedLabel(d: Drug, mode?: Mode): string | null {
  if (mixedEvidence(d, mode).length === 0) return null;
  const total = d.factories.length;
  const has = (n: number, one: string, many = one) => (total === 1 ? `Linked site ${one}` : `${n} of ${total} sites ${n === 1 ? one : many}`);
  const flagged = d.factories.filter(isFlagged).length;
  const documented = d.factories.filter((f) => isDocumented(f.tier)).length;
  const studied = d.factories.filter((f) => f.hotspot_id != null).length;
  if (flagged > 0) return has(flagged, "has an EPA compliance flag", "have an EPA compliance flag");
  if (documented > 0 && documented < total) return has(documented, "is certified or company disclosed", "are certified or company disclosed");
  if (studied > 0 && (total === 1 || studied < total)) return has(studied, "is in a study region", "are in a study region");
  return total > 1 ? "Evidence differs across sites" : "Records differ for the linked site";
}
