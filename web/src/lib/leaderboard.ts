import type { Company, ReportingChannel } from "./types";
import { number, plural } from "./format";

export type SortKey = "total_ndcs" | "antibiotic_ndcs" | "bsi_certified_factories" | "hotspot_factories" | "disclosure_gap_pct";

/** A whitelist, so a status we have not seen before never counts as disclosure. */
export const discloses = (c: Company): boolean =>
  c.amr_benchmark_disclosure === "full" || c.amr_benchmark_disclosure === "partial";

export function disclosureLabel(c: Company): string {
  switch (c.amr_benchmark_disclosure) {
    case "full":
      return "Full";
    case "partial":
      return "Partial";
    case "historical_only":
      return "Historical only";
    case "unverified":
      return "Unverified";
    default:
      return "None found";
  }
}

/** Who can see the reporting. A result given to the Benchmark in confidence is not public disclosure. */
export const CHANNEL_INFO: Record<ReportingChannel, { label: string; meaning: string }> = {
  public: { label: "Public", meaning: "The company publishes this itself." },
  partial_public: { label: "Partly public", meaning: "Some of this is published. The rest was reported confidentially to the Benchmark or is missing." },
  benchmark_only: { label: "Benchmark only", meaning: "Reported confidentially to the Benchmark. A buyer cannot check it in public." },
  historical_only: { label: "Historical only", meaning: "Last assessed in an earlier Benchmark. Current reporting is not verified." },
  none_found: { label: "None found", meaning: "No reporting against antibiotic limits was identified." },
};

export const channelOf = (c: Company) => (c.reporting_channel ? CHANNEL_INFO[c.reporting_channel] : undefined);

/**
 * BSI certificates the company holds anywhere. Null when the build does not say.
 * They describe the company, so they never count toward a site or product.
 */
export function companyCertificates(c: Company | null | undefined): { count: number | null; note: string | null } | null {
  const n = c?.bsi_company_certificate_count;
  const count = typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null;
  const note = typeof c?.bsi_company_sites_note === "string" ? c.bsi_company_sites_note.trim() || null : null;
  const holds = c?.bsi_company_has_certified_sites ?? (count === null ? null : count > 0);
  if (holds === null) return null;
  return holds ? { count: count || null, note } : { count: 0, note };
}

export const holdsCertificatesAnywhere = (c: Company | null | undefined): boolean => {
  const held = companyCertificates(c);
  return held !== null && held.count !== 0;
};

/** For beside the count of US-linked sites. */
export function worldwideLabel(c: Company): string | null {
  const held = companyCertificates(c);
  if (!held) return null;
  return held.count === null ? "Certificates held worldwide" : held.count === 0 ? "None found worldwide" : `${plural(held.count, "certificate")} worldwide`;
}

/** The headline of the company list. It never turns "not in our set" into "not certified". */
export function bsiHeadline(companies: Company[]): { lead: string; rest: string } {
  const linked = companies.filter((c) => c.bsi_certified_factories > 0);
  const elsewhere = companies.filter((c) => c.bsi_certified_factories === 0 && holdsCertificatesAnywhere(c));
  const verb = (n: number, one: string, many: string) => (n === 1 ? one : many);
  return {
    lead: `${linked.length} of ${plural(companies.length, "company", "companies")} ${verb(linked.length, "has", "have")} a US-linked site in our reviewed BSI set.`,
    rest: elsewhere.length > 0
      ? `${elsewhere.length} more ${verb(elsewhere.length, "holds", "hold")} BSI certificates, but at no site we link to ${verb(elsewhere.length, "it", "them")}: ${elsewhere.map((c) => c.name).join(", ")}.`
      : "Our set is not a complete list, so a company outside it may still hold certificates.",
  };
}

export const formatGap = (pct: number | null): string => (pct === null ? "N/A" : `${pct}%`);

export function companyCell(c: Company, k: SortKey): string {
  if (k === "disclosure_gap_pct") return formatGap(c.disclosure_gap_pct);
  if (k === "bsi_certified_factories") return `${c.bsi_certified_factories} of ${c.total_factories}`;
  return number(c[k]);
}

/** Companies with no value sort last in both directions: "not applicable" is neither best nor worst. */
export function sortCompanies(companies: Company[], key: SortKey, desc: boolean): Company[] {
  return [...companies].sort((a, b) => {
    const [x, y] = [a[key], b[key]];
    if (x === null || y === null) {
      if (x !== y) return x === null ? 1 : -1;
    } else if (x !== y) return desc ? y - x : x - y;
    return b.antibiotic_ndcs - a.antibiotic_ndcs;
  });
}
