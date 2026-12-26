import { CERTIFIED_SITE, findAlternatives, optionsOverlap, OVERLAP_NOTICE, PRESERVE_SUPPLY, supplyStatus, type Alternative, type EquivalenceIndex, type SupplyStatus } from "./alternatives";
import { isFdaOnly, type Mode } from "./buildMode";
import { parseCsv, toCsv } from "./csv";
import { matchName, type NameIndex } from "./drugNames";
import { evidenceMatrix, mixedEvidence, rowStatusLabel } from "./evidence";
import { place, plural, siteName } from "./format";
import { pnecRow } from "./pnec";
import { declarationTexts, directDeclarations, sourceDeclarations, splFor } from "./spl";
import { cleanNdc, isNdc, looksLikeNdc, ndcKeys } from "./ndc";
import { bsiScope, hasHotspotSite, productTierLabel, tierInfo, TIERS } from "./tiers";
import type { Drug, EvidenceKey, FactoryMap, SplMap, Tier } from "./types";

export interface FormularyLine {
  /** 1-based row in the file, counting the header, so it matches a spreadsheet. */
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
  /** Lines matched by NDC whose linked sites carry mixed or conflicting evidence. */
  mixedEvidence: number;
}

const HEADERS = {
  ndc: ["ndc", "ndccode", "ndcnumber", "ndc10", "ndc11", "productndc", "packagendc"],
  name: ["drugname", "drug", "name", "genericname", "generic", "product", "productname", "description", "item", "medication"],
  units: ["annualunits", "units", "qty", "quantity", "annualqty", "annualquantity", "volume", "annualusage", "usage"],
};

const headerKey = (cell: string) => cell.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Positive whole numbers a double holds exactly. "1,200.00" is 1200; anything else is reported, not rounded. */
function parseUnits(cell: string | undefined): Pick<FormularyLine, "units" | "badUnits"> {
  const s = cell?.replace(/[,\s]/g, "");
  if (!s) return { units: null };
  const n = /^\d+(\.0*)?$/.test(s) ? Number(s) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? { units: n } : { units: null, badUnits: cell!.trim() };
}

const looksNumeric = (cell: string) => /^[-+]?[\d,.\s]*\d(?:e[-+]?\d+)?$/i.test(cell);

/** Reads a CSV with or without a header, or a pasted list of NDCs and drug names. */
export function parseFormulary(text: string): FormularyLine[] {
  const rows = parseCsv(text);
  const head = rows[0];
  if (!head) return [];

  const keys = head.map(headerKey);
  const find = (names: string[]) => {
    for (const n of names) {
      const i = keys.indexOf(n);
      if (i >= 0) return i;
    }
    return -1;
  };
  const col = { ndc: find(HEADERS.ndc), name: find(HEADERS.name), units: find(HEADERS.units) };
  const hasHeader = (col.ndc >= 0 || col.name >= 0) && !head.some(isNdc);

  if (hasHeader) {
    return rows.slice(1).flatMap((cells, i) => {
      const ndc = (cells[col.ndc] ?? "") || null;
      const name = (cells[col.name] ?? "") || null;
      return ndc || name ? [{ line: i + 2, ndc, name, ...parseUnits(cells[col.units]) }] : [];
    });
  }

  return rows.map((cells, i) => {
    const valid = cells.findIndex(isNdc);
    // Keep a malformed NDC as the NDC, so the audit reports it instead of guessing from the name.
    const ndcAt = valid >= 0 ? valid : cells.findIndex(looksLikeNdc);
    const nameAt = cells.findIndex((c, j) => j !== ndcAt && /[a-z]{3}/i.test(c));
    const unitCells = cells.filter((c, j) => j !== ndcAt && j !== nameAt && looksNumeric(c));
    return {
      line: i + 1,
      ndc: ndcAt >= 0 ? cells[ndcAt]! : null,
      name: nameAt >= 0 ? cells[nameAt]! : ndcAt >= 0 ? null : cells.join(" ").trim(),
      ...parseUnits(unitCells.at(-1)),
    };
  });
}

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
    const keys = ndcKeys(line.ndc);
    if (keys.length === 0) return none(line, "Not a valid NDC. Check for dropped leading zeros or extra characters.");
    const hits = keys.map((k) => index.byNdc.get(k)).filter((d): d is Drug => d !== undefined);
    if (hits.length > 1) return none(line, "This undashed NDC fits more than one product. Add the dashes.");
    const drug = hits[0];
    if (!drug) {
      return none(
        line,
        line.name
          ? "NDC not in this index. We did not guess from the name, because the factory could differ."
          : "NDC not in this index.",
      );
    }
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
    r.match === "name" && `Name only: ${r.candidates.length} possible products. Add an NDC to identify the factory.`,
    r.badUnits !== undefined && `Quantity "${r.badUnits}" ignored: not a positive whole number.`,
  ].filter(Boolean);
  return notes.join(" ") || null;
}

export function summarise(rows: AuditRow[]): AuditSummary {
  const counts = Object.fromEntries(ROW_TIERS.map((t) => [t, 0])) as Record<RowTier, number>;
  const s: AuditSummary = {
    total: rows.length, matched: 0, unmatched: 0, nameOnly: 0, counts, hotspot: 0, hotspotPossible: 0, withAlternative: 0,
    preserveSupply: 0, mixedEvidence: 0,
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
    if (needsEscalation(r)) s.preserveSupply++;
    if (r.drug && mixedEvidence(r.drug).length > 0) s.mixedEvidence++;
  }
  return s;
}

const MATRIX_COLUMNS: EvidenceKey[] = ["api_identity", "fdf_identity", "certificate_scope", "company_reporting", "regulatory_record"];

export function auditReportCsv(rows: AuditRow[], factories: FactoryMap | null, generatedAt: string, spl: SplMap | null = null, buildMode?: Mode): string {
  const fdaOnly = isFdaOnly(buildMode);
  /** A blank or a zero would read as "searched and not found". */
  const loaded = <T,>(value: T) => (fdaOnly ? "not checked in this build" : value);
  return toCsv([
    [
      "line", "input_ndc", "input_name", "annual_units", "match", "matched_ndc", "generic_name", "strength", "dosage_form", "route",
      "labeler", "factories", "accountability_tier", "bsi_scope_status", "all_site_tiers", "hotspot_linked",
      "mixed_or_conflicting_site_evidence", "fda_label_declarations", "source_label_declarations", "source_label_discrepancy", ...MATRIX_COLUMNS, "amria_2026_lowest_pnec_ng_l", "who_2024_pnec_res_ng_l", "who_2024_pnec_eco_ng_l",
      "more_documented_option_count", "more_documented_options", "option_distinct_andas", "option_distinct_linked_establishments", "option_overlap_note", "supply_action", "note", "data_generated_at",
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
        d?.factories.map((f) => `${siteName(f)} (${place(f)}; FEI ${f.fei})`).join(" | "),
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
        generatedAt,
      ];
    }),
  ]);
}
