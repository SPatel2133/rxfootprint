import { number } from "./format";
import { declaresApi, isLabelTextLink, isLinked, makerStatus } from "./tiers";
import type { Drug, EvidenceKey, EvidenceStatus } from "./types";

/** What the index says about accountability, over every antibiotic it links to a factory. */
export interface Findings {
  /** Antibiotics linked to at least one site. FDA-listed products with no link are counted apart, not mixed in. */
  linked: number;
  unlinked: number;
  /** Unlinked products where another label under the same application names a site. A lead, never a link. */
  leads: number;
  /** Linked products whose every link rests on text printed on a label. */
  labelText: number;
  /** No record of any kind names the maker of the active ingredient. */
  apiUnknown: number;
  doseSiteUnknown: number;
  /** A BSI certificate covers the product and stage at every linked site. */
  certified: number;
  /** No company behind a linked site reports publicly, or to the Benchmark. */
  noReporting: number;
  flagged: number;
}

const statusOf = (d: Drug, key: EvidenceKey): EvidenceStatus | undefined => {
  const raw = d.evidence_summary?.[key];
  return raw && raw !== "not_applicable" ? raw : undefined;
};

export function accountabilityFindings(drugs: Drug[]): Findings {
  const antibiotics = drugs.filter((d) => d.is_antibiotic);
  const linked = antibiotics.filter(isLinked);
  const count = (key: EvidenceKey, status: EvidenceStatus) => linked.filter((d) => statusOf(d, key) === status).length;
  return {
    linked: linked.length,
    unlinked: antibiotics.length - linked.length,
    leads: antibiotics.filter((d) => d.factories.length === 0 && d.anda_leads).length,
    labelText: linked.filter((d) => d.factories.every(isLabelTextLink)).length,
    // A historical record that no current label confirms still names a maker.
    apiUnknown: linked.filter((d) => (statusOf(d, "api_identity") ?? "unresolved") === "unresolved" && !d.factories.some(declaresApi)).length,
    doseSiteUnknown: count("fdf_identity", "unresolved"),
    certified: count("certificate_scope", "documented"),
    noReporting: count("company_reporting", "unresolved"),
    flagged: count("regulatory_record", "compliance_flag"),
  };
}

/** How many antibiotic labels were read and what they gave. meta.json counts unread labels but not whether they belong to linked products. */
export interface LabelCounts { named: number; namedLinked: number; unread: number; unreadLinked: number }

export function antibioticLabels(drugs: Drug[]): LabelCounts {
  const out = { named: 0, namedLinked: 0, unread: 0, unreadLinked: 0 };
  for (const d of drugs) {
    if (!d.is_antibiotic) continue;
    const linked = Number(isLinked(d));
    const status = makerStatus(d);
    if (status === "named") {
      out.named++;
      out.namedLinked += linked;
    } else if (status === "notCheckedYet") {
      out.unread++;
      out.unreadLinked += linked;
    }
  }
  return out;
}

/** Percent of all US Medicaid prescriptions that went to products with a factory link. */
export function linkedMedicaidShare(drugs: Drug[], allRx: number): number {
  const rx = drugs.reduce((sum, d) => sum + (isLinked(d) ? (d.medicaid_rx_2025 ?? 0) : 0), 0);
  return (100 * rx) / allRx;
}

/** "636 with no factory on record (88 with a same-application lead, 548 with no lead)". A build without leads says only the first part. */
export const unlinkedText = (unlinked: number, leads: number): string =>
  `${number(unlinked)} with no factory on record${leads > 0 ? ` (${number(leads)} with a same-application lead, ${number(unlinked - leads)} with no lead)` : ""}`;

/** One decimal, because the headline turns on a few percent. Never rounds a real remainder away. */
export function sharePct(part: number, whole: number): string {
  if (whole === 0) return "0%";
  const p = (part / whole) * 100;
  if (part > 0 && p < 0.1) return "<0.1%";
  if (part < whole && p > 99.9) return ">99.9%";
  return `${p.toFixed(1).replace(/\.0$/, "")}%`;
}

/** Null when the index holds no linked antibiotic to say anything about. */
export const headline = (f: Pick<Findings, "apiUnknown" | "linked">): string | null =>
  f.linked === 0 ? null : `No public record names the API maker for ${sharePct(f.apiUnknown, f.linked)} of US-linked antibiotics.`;
