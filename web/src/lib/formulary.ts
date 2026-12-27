import { applicationText, CERTIFIED_SITE, findAlternatives, optionsOverlap, OVERLAP_NOTICE, PRESERVE_SUPPLY, sharedLabelers, supplyStatus, type Alternative, type EquivalenceIndex, type SupplyStatus } from "./alternatives";
import { isFdaOnly, type Mode } from "./buildMode";
import { parseContractDate, renewalStatus, RENEWAL_TAG, unitsInUse, type ContractTerms } from "./contract";
import { toCsv } from "./csv";
import { matchName, type NameIndex } from "./drugNames";
import { evidenceMatrix, mixedEvidence, rowStatusLabel } from "./evidence";
import { readColumns, type ColumnIndex, type ColumnMap, type FormularyLayout, type LineParts } from "./formularyColumns";
import { isoDay, place, plural, siteName } from "./format";
import { destinationText, orderedSites, orderText } from "./orders";
import { pnecRow } from "./pnec";
import { declarationTexts, directDeclarations, sourceDeclarations, splFor } from "./spl";
import { cleanNdc, isScientific, ndcKeys, RESTORED_ZERO_NOTE, resolveNdc, restoredZeroKeys } from "./ndc";
import { bsiScope, hasEpaFlag, hasHotspotSite, holdsBsiCertificate, isLabelTextLink, isUndisclosed, LABEL_TEXT_TAG, productTierLabel, recordOf, tierInfo, TIERS } from "./tiers";
import type { Drug, EvidenceKey, FactoryMap, SplMap, Tier } from "./types";

export interface FormularyLine extends ContractTerms {
  /** 1-based row in the file, counting titles, blank rows and the header, so it matches a spreadsheet. */
  line: number;
  ndc: string | null;
  name: string | null;
  units: number | null;
  /** The quantity as written, set only when it was not a usable whole number. */
  badUnits?: string;
}

/** "varies" marks a name-only line whose possible products fall in different tiers. */
export type RowTier = Tier | "varies";
export const ROW_TIERS: RowTier[] = [...TIERS, "varies"];
export const rowTierLabel = (t: RowTier, mode?: Mode) => (t === "varies" ? "Varies by supplier" : tierInfo(t, mode).label);

export interface AuditRow extends FormularyLine {
  match: "ndc" | "name" | "none";
  /** Set only when an NDC pinned down one product. */
  drug: Drug | null;
  /** Every product the line could mean. */
  candidates: Drug[];
  tier: RowTier | null;
  /** Every product the line could mean has a site in a hotspot region. See hotspotStatus for the partial case. */
  hotspot: boolean;
  alternatives: Alternative[];
  /** Null unless an NDC pinned down one product. */
  supply: SupplyStatus | null;
  reason: string | null;
  /** What was changed in the NDC before it matched. */
  ndcNormalizedNote?: string;
  /** Set when part of the catalog did not load, so there may be more products than these. */
  partialNote?: string;
  /** Labelers that share this product's FDA application. Set only when there is more than one. */
  sharedLabelers?: number;
}

export interface AuditSummary {
  total: number;
  matched: number;
  unmatched: number;
  nameOnly: number;
  counts: Record<RowTier, number>;
  hotspot: number;
  /** Name-only lines where some possible products are hotspot-linked and others are not. */
  hotspotPossible: number;
  withAlternative: number;
  /** Lines matched by NDC with no more-documented equivalent to offer. Leaves out lines already at a certified site. */
  preserveSupply: number;
  /** The part of preserveSupply that was compared: an equivalent could exist, and none is more documented. */
  noBetterOption: number;
  /** The rest: no usable rating, group, strength, form or route, so nothing can be claimed either way. */
  notComparable: number;
  /** Lines matched by NDC whose linked sites carry mixed or conflicting evidence. */
  mixedEvidence: number;
}

/** Positive whole numbers a double holds exactly. "1,200.00" is 1200; anything else is reported, not rounded. */
function parseUnits(cell: string | undefined): Pick<FormularyLine, "units" | "badUnits"> {
  const s = cell?.replace(/[,\s]/g, "");
  if (!s) return { units: null };
  const n = /^\d+(\.0*)?$/.test(s) ? Number(s) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? { units: n } : { units: null, badUnits: cell!.trim() };
}

function contractTerms(c: LineParts["contract"]): ContractTerms {
  if (!c) return {};
  const expiry = c.contract_expiry ? parseContractDate(c.contract_expiry) : null;
  const terms: ContractTerms = {
    contractNumber: c.contract_number, awardTier: c.award_tier, contractExpiry: expiry ?? undefined, badExpiry: c.contract_expiry && !expiry ? c.contract_expiry : undefined,
    unitPrice: c.unit_price, unitOfMeasure: c.unit_of_measure,
  };
  return Object.fromEntries(Object.entries(terms).filter(([, v]) => v !== undefined));
}

/** Reads a CSV with or without a header, or a pasted list of NDCs and drug names. The index, where given, settles which column holds the NDCs. */
export function readFormulary(text: string, index: ColumnIndex | null = null, chosen: ColumnMap | null = null): { lines: FormularyLine[]; layout: FormularyLayout } {
  const { parts, layout } = readColumns(text, index, chosen);
  return { lines: parts.map(({ units, contract, ...p }) => ({ ...p, ...parseUnits(units), ...contractTerms(contract) })), layout };
}

export const parseFormulary = (text: string, index: ColumnIndex | null = null): FormularyLine[] => readFormulary(text, index).lines;

/** Whether to put the column choice in front of the reader instead of leaving it folded away. */
export const columnsInDoubt = (layout: FormularyLayout, matched: number, total: number): boolean =>
  layout.labels.length > 1 && total > 0 && (matched * 2 < total || layout.plausibleNdc.length > 1);

export interface AuditIndex {
  byNdc: Map<string, Drug>;
  names: NameIndex;
  equivalents: EquivalenceIndex;
}

function none(line: FormularyLine, reason: string): AuditRow {
  return { ...line, match: "none", drug: null, candidates: [], tier: null, hotspot: false, alternatives: [], supply: null, reason };
}

export function auditLine(line: FormularyLine, index: AuditIndex): AuditRow {
  if (line.ndc) {
    const { hits, restored } = resolveNdc(line.ndc, index.byNdc);
    if (hits.length > 1) return none(line, "This undashed NDC fits more than one product. Add the dashes.");
    const drug = hits[0];
    if (!drug && isScientific(line.ndc)) {
      return none(line, "The spreadsheet saved this NDC in scientific notation and lost digits. Format the column as text, then export it again.");
    }
    const lostZeros = restoredZeroKeys(line.ndc).length > 0;
    if (!drug && !lostZeros && ndcKeys(line.ndc).length === 0) return none(line, "Not a valid NDC. Check for dropped leading zeros or extra characters.");
    if (!drug) {
      return none(
        line,
        [
          "NDC not in this index.",
          lostZeros && "Restoring dropped leading zeros did not find it either.",
          line.name && "We did not guess from the name, because the factory could differ.",
        ].filter(Boolean).join(" "),
      );
    }
    const labelers = sharedLabelers(drug, index.equivalents);
    return {
      ...line,
      match: "ndc",
      drug,
      candidates: [drug],
      tier: drug.best_tier,
      hotspot: hasHotspotSite(drug),
      alternatives: findAlternatives(drug, index.equivalents),
      supply: supplyStatus(drug, index.equivalents),
      reason: null,
      ...(restored ? { ndcNormalizedNote: RESTORED_ZERO_NOTE } : {}),
      ...(labelers > 1 ? { sharedLabelers: labelers } : {}),
    };
  }

  const found = matchName(line.name ?? "", index.names);
  if ("reason" in found) return none(line, found.reason);
  const tiers = new Set(found.drugs.map((d) => d.best_tier));
  return {
    ...line,
    match: "name",
    drug: null,
    candidates: found.drugs,
    tier: tiers.size === 1 ? found.drugs[0]!.best_tier : "varies",
    hotspot: found.drugs.every(hasHotspotSite),
    alternatives: [], // nothing to compare against until the reader says which product they buy
    supply: null,
    reason: null,
  };
}

export const auditFormulary = (lines: FormularyLine[], index: AuditIndex): AuditRow[] =>
  lines.map((l) => auditLine(l, index));

export const NOT_CHECKED_NOTE = "Not checked — everyday drug catalog failed to load.";
export const PARTIAL_NOTE = "Partial match — everyday drug catalog failed to load; additional products may be missing.";

/**
 * For an audit against half the catalog. A name that found nothing was not looked
 * up in full, whatever the search made of the half it had: "not at that strength"
 * would be a claim about products nobody saw. A name that found something may have
 * more. A code that is no NDC at all stays wrong, and one that was found is found.
 */
export const markIncomplete = (rows: AuditRow[]): AuditRow[] =>
  rows.map((r) => {
    if (r.match === "name") return { ...r, partialNote: PARTIAL_NOTE };
    if (r.match === "none" && (!r.ndc || /^NDC not in this index/.test(r.reason ?? ""))) return { ...r, reason: NOT_CHECKED_NOTE };
    return r;
  });

/** The buyer has nothing more documented to move to, and the evidence is still missing. */
export const needsEscalation = (r: AuditRow): boolean =>
  r.supply !== null && r.supply !== "has_option" && r.supply !== "certified_site";

/** Short text for the options column. Null unless an NDC pinned down one product. */
export function supplyLabel(r: AuditRow): string | null {
  if (r.supply === null) return null;
  if (r.supply === "has_option") return plural(r.alternatives.length, "more-documented option");
  return r.supply === "certified_site" ? CERTIFIED_SITE : "Preserve supply";
}

export type HotspotStatus = "yes" | "possible" | "no";

/** Null for unmatched lines. "possible" means it depends on which product the hospital buys. */
export function hotspotStatus(r: AuditRow): HotspotStatus | null {
  if (r.tier === null) return null;
  if (r.hotspot) return "yes";
  return r.candidates.some(hasHotspotSite) ? "possible" : "no";
}

/** One value when every possible product agrees, "mixed" when they do not. */
function agreed(values: string[]): string | null {
  const distinct = new Set(values);
  return distinct.size > 1 ? "mixed" : (values[0] ?? null);
}

function exportNote(r: AuditRow): string | null {
  const notes = [
    r.reason,
    r.ndcNormalizedNote && `${r.ndcNormalizedNote}.`,
    r.match === "name" && `Name only: ${r.candidates.length} possible products. Add an NDC to identify the factory.`,
    r.partialNote,
    r.badUnits !== undefined && `Quantity "${r.badUnits}" ignored: not a positive whole number.`,
    r.badExpiry !== undefined && `Contract expiry "${r.badExpiry}" ignored: not a date we can read.`,
  ].filter(Boolean);
  return notes.join(" ") || null;
}

export function summarise(rows: AuditRow[]): AuditSummary {
  const counts = Object.fromEntries(ROW_TIERS.map((t) => [t, 0])) as Record<RowTier, number>;
  const s: AuditSummary = {
    total: rows.length, matched: 0, unmatched: 0, nameOnly: 0, counts, hotspot: 0, hotspotPossible: 0, withAlternative: 0,
    preserveSupply: 0, noBetterOption: 0, notComparable: 0, mixedEvidence: 0,
  };
  for (const r of rows) {
    if (r.tier === null) {
      s.unmatched++;
      continue;
    }
    s.matched++;
    counts[r.tier]++;
    if (r.match === "name") s.nameOnly++;
    const hotspot = hotspotStatus(r);
    if (hotspot === "yes") s.hotspot++;
    if (hotspot === "possible") s.hotspotPossible++;
    if (r.alternatives.length > 0) s.withAlternative++;
    if (needsEscalation(r)) {
      s.preserveSupply++;
      if (r.supply === "not_comparable") s.notComparable++;
      else s.noBetterOption++;
    }
    if (r.drug && mixedEvidence(r.drug).length > 0) s.mixedEvidence++;
  }
  return s;
}

/** Every product the line could mean has a linked site with a US EPA flag or an order from an Indian regulator. */
export const hasRegulatoryFlag = (r: AuditRow, factories: FactoryMap | null): boolean =>
  r.tier !== null && r.candidates.every((d) => hasEpaFlag(d) || orderedSites(d.factories, factories).length > 0);

/** What stands behind "share of volume". Medicaid prescriptions step in only when the list gives no quantity at all. */
export type VolumeBasis = "units" | "medicaid";

export interface FormularyVolume {
  basis: VolumeBasis;
  /** Zero for a line that states no quantity. */
  of: (r: AuditRow) => number;
  /** Volume of every matched line. */
  total: number;
  /** Matched lines that carry a quantity. */
  lines: number;
}

/** The different units of measure behind the matched quantities, such as carton and vial. Empty when they can be added up. */
export function mixedUnits(rows: AuditRow[]): string[] {
  const found = unitsInUse(rows.filter((r) => r.tier !== null));
  return found.length > 1 ? found : [];
}

/** Matched lines at an undisclosed site that nevertheless holds BSI certificates, for other products or stages. */
export const certifiedElsewhere = (r: AuditRow, factories: FactoryMap | null): boolean =>
  r.tier !== null && r.tier !== "varies" && isUndisclosed(r.tier) && r.candidates.every((d) => d.factories.some((f) => holdsBsiCertificate(recordOf(f, factories))));

/** Null when no line carries a quantity, and when the quantities are in different units: a carton plus a vial is not a volume. */
export function formularyVolume(rows: AuditRow[]): FormularyVolume | null {
  if (mixedUnits(rows).length > 0) return null;
  const basis: VolumeBasis = rows.some((r) => r.units !== null) ? "units" : "medicaid";
  // Several lines can name one product. Its Medicaid volume is national, so it counts once.
  const first = new Map<string, AuditRow>();
  for (const r of rows) if (r.drug && !first.has(r.drug.ndc)) first.set(r.drug.ndc, r);
  const of = (r: AuditRow) => (basis === "units" ? (r.units ?? 0) : r.drug && first.get(r.drug.ndc) === r ? (r.drug.medicaid_rx_2025 ?? 0) : 0);
  const counted = rows.filter((r) => r.tier !== null && of(r) > 0);
  return counted.length === 0 ? null : { basis, of, total: counted.reduce((n, r) => n + of(r), 0), lines: counted.length };
}

export const VOLUME_LABEL: Record<VolumeBasis, string> = {
  units: "formulary volume",
  medicaid: "2025 US Medicaid prescriptions",
};

export type Metric = "certified" | "disclosed" | "undisclosed" | "flagged" | "hotspot" | "option";

const METRIC: Record<Metric, (r: AuditRow, factories: FactoryMap | null) => boolean> = {
  certified: (r) => r.tier === "bsi_certified",
  disclosed: (r) => r.tier === "company_disclosed",
  undisclosed: (r) => r.tier === "undisclosed" || r.tier === "hotspot_undisclosed",
  flagged: hasRegulatoryFlag,
  hotspot: (r) => hotspotStatus(r) === "yes",
  option: (r) => r.alternatives.length > 0,
};

/** Volume behind each headline number, on the same matched lines the counts use. */
export const metricVolume = (rows: AuditRow[], volume: FormularyVolume, factories: FactoryMap | null): Record<Metric, number> =>
  Object.fromEntries(
    Object.entries(METRIC).map(([k, test]) => [k, rows.reduce((n, r) => n + (r.tier !== null && test(r, factories) ? volume.of(r) : 0), 0)]),
  ) as Record<Metric, number>;

const MATRIX_COLUMNS: EvidenceKey[] = ["api_identity", "fdf_identity", "certificate_scope", "company_reporting", "regulatory_record"];

const CONTRACT_FIELDS: [string, (r: AuditRow, today: string) => string | null | undefined][] = [
  ["contract_number", (r) => r.contractNumber],
  ["award_tier", (r) => r.awardTier],
  ["contract_expiry", (r) => r.contractExpiry],
  ["contract_renewal", (r, today) => ({ renewal_window: RENEWAL_TAG, expired: "Contract expired", later: null })[renewalStatus(r.contractExpiry, today) ?? "later"]],
  ["unit_price", (r) => r.unitPrice],
  ["unit_of_measure", (r) => r.unitOfMeasure],
];

export function auditReportCsv(rows: AuditRow[], factories: FactoryMap | null, generatedAt: string, spl: SplMap | null = null, buildMode?: Mode, today = isoDay()): string {
  // A list without contract terms gets a report without empty columns for them.
  const contract = rows.some((r) => CONTRACT_FIELDS.some(([, get]) => get(r, today))) ? CONTRACT_FIELDS : [];
  const fdaOnly = isFdaOnly(buildMode);
  /** A blank or a zero would read as "searched and not found". */
  const loaded = <T,>(value: T) => (fdaOnly ? "not checked in this build" : value);
  return toCsv([
    [
      "line", "input_ndc", "input_name", "annual_units", "match", "matched_ndc", "generic_name", "strength", "dosage_form", "route",
      "labeler", "factories", "accountability_tier", "bsi_scope_status", "all_site_tiers", "hotspot_linked",
      "mixed_or_conflicting_site_evidence", "fda_label_declarations", "source_label_declarations", "source_label_discrepancy", ...MATRIX_COLUMNS, "amria_2026_lowest_pnec_ng_l", "who_2024_pnec_res_ng_l", "who_2024_pnec_eco_ng_l",
      "more_documented_option_count", "more_documented_options", "option_distinct_andas", "option_distinct_linked_establishments", "option_overlap_note", "supply_action", "note",
      "regulatory_orders", "wastewater_destination", "medicaid_rx_2025", "medicaid_spend_2025_usd_before_rebates", "fda_application", "shared_application_labeler_count", ...contract.map(([name]) => name), "data_generated_at",
    ],
    ...rows.map((r) => {
      const d = r.drug;
      const matrix = d && evidenceMatrix(d, factories, { spl, buildMode });
      const label = d && splFor(spl, d.ndc);
      const overlap = r.alternatives.length > 0 ? optionsOverlap(r.alternatives) : null;
      const pnec = d && pnecRow(d);
      return [
        r.line, r.ndc && cleanNdc(r.ndc), r.name, r.units, r.match, d?.ndc,
        d?.generic_name, d?.strength, d?.dosage_form, d?.route, d?.labeler,
        d?.factories.map((f) => `${siteName(f)} (${place(f)}; FEI ${f.fei}${isLabelTextLink(f) ? `; ${LABEL_TEXT_TAG.toLowerCase()}` : ""})`).join(" | "),
        r.tier === "varies" ? rowTierLabel(r.tier) : r.tier && agreed(r.candidates.map((c) => productTierLabel(c, c.best_tier, factories, buildMode))),
        agreed(r.candidates.map((c) => bsiScope(c, factories, buildMode))),
        d?.factories.map((f) => productTierLabel(d, f.tier, factories, buildMode)).join(" | "),
        r.tier && loaded(hotspotStatus(r)),
        d && mixedEvidence(d, buildMode).join(" "),
        label && declarationTexts(directDeclarations(label)).join(" | "),
        label?.source_ndc && `${label.source_ndc}: ${declarationTexts(sourceDeclarations(label)).join(" | ") || "no declarations held"}`,
        label?.source_discrepancy_note,
        ...MATRIX_COLUMNS.map((k) => matrix && rowStatusLabel(matrix.find((m) => m.key === k)!)),
        ...[pnec?.amria, pnec?.whoRes, pnec?.whoEco].map((n) => (d?.is_antibiotic ? loaded(n) : n)),
        r.match === "ndc" ? loaded(r.alternatives.length) : null,
        r.alternatives
          .slice(0, 5)
          .map((a) => `${a.drug.ndc} ${a.drug.labeler} [${productTierLabel(a.drug, a.drug.best_tier, factories)}; ${a.drug.te_code}-rated]`)
          .join(" | "),
        overlap?.andas, overlap?.sites, overlap?.concentrated ? OVERLAP_NOTICE : null,
        needsEscalation(r) ? PRESERVE_SUPPLY : null,
        exportNote(r),
        d && orderedSites(d.factories, factories).flatMap((f) => (factories?.[f.fei]?.regulatory_orders ?? []).map((o) => `FEI ${f.fei}: ${orderText(o)}`)).join(" | "),
        d?.factories.flatMap((f) => destinationText(recordOf(f, factories)) ?? []).join(" | "),
        d?.medicaid_rx_2025, d?.medicaid_spend_2025, d && applicationText(d), d && (r.sharedLabelers ?? 1), ...contract.map(([, get]) => get(r, today)),
        generatedAt,
      ];
    }),
  ]);
}
