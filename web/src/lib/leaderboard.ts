import type { Company, ReportingChannel } from "./types";
import { number } from "./format";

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
