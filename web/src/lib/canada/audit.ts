import { parseCsvRows, toCsv, type CsvRow } from "../csv";
import { readDoses } from "../doses";
import { date, number, percent, plural } from "../format";
import { AMRIA_PNEC_URL, ngl, strictest, WHO_GUIDANCE_URL } from "../pnec";
import type { Pnec } from "../types";
import { couldBeDin, NDC_SHAPE_NOTE, normalizeDin, RESTORED_DIN_NOTE, type DinIndex, type DinReading } from "./din";
import { isSoleOwner, NOT_LISTED_LABEL, SOLE_OWNER_LABEL } from "./owners";
import { brandName, canadaPnecs, formText, hasPnec, ingredientList, OWNER_NOTE, ownerAddress, ownerName, routeText, strengthList } from "./product";
import { codeExplanation, isCodeQuery, namesAnotherDrug, searchCanada, type CanadaIndex } from "./search";
import type { CanadaDrugRecord, CanadaMeta } from "./types";

// ---------- reading the list ----------

/** Zero-based columns. Null means the list has none. */
export interface CanadaColumns {
  din: number | null;
  name: number | null;
  units: number | null;
}

export interface CanadaLayout {
  columns: CanadaColumns;
  labels: string[];
  samples: string[];
  /** Row of the header, as the spreadsheet numbers it. */
  headerLine: number | null;
  skippedRows: number;
  /** Columns that mostly hold numbers shaped like a DIN. */
  plausibleDin: number[];
}

export interface CanadaLine {
  /** 1-based row in the file, counting titles, blank rows and the header, so it matches a spreadsheet. */
  line: number;
  code: string | null;
  name: string | null;
  units: number | null;
  /** The quantity as written, set only when it was not a usable whole number. */
  badUnits?: string;
}

type Kind = "din" | "name" | "units" | "strength" | "form" | "other";

const headerKey = (cell: string) => cell.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** English and French headings, as hospital and wholesaler exports write them. */
function kindOf(cell: string): Kind | null {
  const k = headerKey(cell);
  if (!k || k.length > 48) return null;
  if (/^(?:din|dinnumber|dinno|dinnpn|dinpin|dinnpnpin|dincode|codedin|nodin|numerodin|drugidentificationnumber|numerodidentificationdu(?:medicament|dudrogue)?|numerodidentification(?:du|dun)?medicament)$/.test(k)) return "din";
  if (/^(?:npn|pin|ndc|upc|gtin|sku|itemno|itemnumber|item#?|codearticle|numeroarticle|noarticle|barcode)$/.test(k)) return "other";
  if (/price|cost|prix|cout|size|format$|pack|emballage|onhand|instock/.test(k)) return "other";
  if (/units|unites|qty|quantity|quantite|qte|usage|utilisation|volume|consommation|purchased|dispensed/.test(k)) return "units";
  if (/^(?:drug)?strength$|^dose$|^teneur$|^concentration$/.test(k)) return "strength";
  if (/^(?:dosage|dose)?form$|^formepharmaceutique$|^forme$/.test(k)) return "form";
  if (/^(?:drug|name|generic|brand|product|item|medication|medicament|nom|produit|description|designation)$/.test(k) || /(?:name|description|nom)$|^nom|^description/.test(k)) return "name";
  return null;
}

const BLANK = /^(?:n\/?a|s\/?o|none|null|aucun|unknown|inconnu|tbd|[-.–—]+|0+)$/i;
const orNull = (cell: string | undefined): string | null => (cell && !BLANK.test(cell) ? cell : null);
const isTotal = (cells: string[]) => /^(?:grand\s+|sub-?\s*|sous-?\s*)?tota(?:l|ux)s?(?:\s+g[ée]n[ée]ral)?\s*:?$/i.test(cells.find((c) => c !== "") ?? "");
const looksNumeric = (cell: string) => /^[-+]?[\d,.\s]*\d(?:e[-+]?\d+)?$/i.test(cell);
const hasWord = (cell: string) => /\p{L}{3}/u.test(cell.replace(/^\s*(?:din|npn|pin)\b/i, ""));
const isScientific = (cell: string) => /^\d(?:[.,]\d+)?e\+?\d+$/i.test(cell.trim());
/** An eight-digit number, or one that carries a label. Shorter bare numbers could as well be quantities. */
const surelyCode = (cell: string) => couldBeDin(cell) && (cell.replace(/\D/g, "").length === 8 || /^\s*(?:din|npn|pin)/i.test(cell));
const letterOf = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : letterOf(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));
const MAX_TITLE_ROWS = 15;

function findHeader(rows: CsvRow[]): number {
  for (let i = 0; i < Math.min(rows.length, MAX_TITLE_ROWS); i++) {
    const { cells } = rows[i]!;
    if (cells.some(surelyCode)) return -1;
    const kinds = cells.map(kindOf);
    if (!kinds.includes("din") && !kinds.includes("name")) continue;
    if (i === 0 || kinds.includes("din") || kinds.filter((k) => k !== null).length > 1) return i;
  }
  return -1;
}

/** The highest scorer, and the leftmost of equals. Null when nothing scores. */
function best(count: number, score: (j: number) => number): number | null {
  let top: number | null = null;
  for (let j = 0; j < count; j++) if (score(j) > 0 && (top === null || score(j) > score(top))) top = j;
  return top;
}

/** Same rule as the US reader: positive whole numbers only, and anything else is reported instead of rounded. French exports group digits with spaces. */
function parseUnits(cell: string | undefined): Pick<CanadaLine, "units" | "badUnits"> {
  const s = cell?.replace(/[,\s\u00a0\u202f]/g, "");
  if (!s) return { units: null };
  const n = /^\d+(\.0*)?$/.test(s) ? Number(s) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? { units: n } : { units: null, badUnits: cell!.trim() };
}

/**
 * Reads a CSV with or without a header, or a pasted list. With `chosen`, the
 * reader has said which column is which. The index, where given, settles which
 * column holds DINs, because item numbers can look like them.
 */
export function readCanadaFormulary(text: string, index: DinIndex | null = null, chosen: CanadaColumns | null = null): { lines: CanadaLine[]; layout: CanadaLayout } {
  const rows = parseCsvRows(text);
  const at = findHeader(rows);
  const header = at >= 0 ? rows[at]!.cells : null;
  const repeated = header?.join("\u0000");
  const body = rows.slice(at + 1).filter((r) => r.cells.join("\u0000") !== repeated && !(header && isTotal(r.cells)));
  const width = rows.reduce((n, r) => Math.max(n, r.cells.length), 0);
  const kinds = Array.from({ length: width }, (_, j) => (header?.[j] ? kindOf(header[j]!) : null));
  const count = (test: (cell: string) => boolean) => Array.from({ length: width }, (_, j) => body.filter((r) => orNull(r.cells[j]) && test(r.cells[j]!)).length);
  const filled = count(() => true);
  const shapedLikeDin = count(couldBeDin);
  const sure = count(surelyCode);
  const hits = count((c) => {
    const r = normalizeDin(c, index);
    return r.kind === "din" && (index?.has(r.din) ?? false);
  });
  const numeric = count(looksNumeric);
  const words = count(hasWord);

  const labelled = best(width, (j) => (kinds[j] === "din" ? 1 + hits[j]! * 2 + shapedLikeDin[j]! / 1000 : 0));
  const found = best(width, (j) => (kinds[j] === "units" ? 0 : hits[j]!));
  // A labeled column keeps its claim unless another one clearly does the job better.
  const din = labelled !== null && (found === null || hits[labelled]! * 2 >= hits[found]!) ? labelled : (found ?? (header ? labelled : best(width, (j) => sure[j]!)));
  const name =
    best(width, (j) => (j !== din && kinds[j] === "name" ? words[j]! + (/generic|drug|medic/.test(headerKey(header?.[j] ?? "")) ? 0.5 : 0) + 0.1 : 0)) ??
    best(width, (j) => (j !== din && kinds[j] === null ? words[j]! : 0));
  const units = header
    ? best(width, (j) => (j !== din && kinds[j] === "units" ? numeric[j]! + (/annual|annuel/.test(headerKey(header[j] ?? "")) ? 0.5 : 0) + 0.1 : 0))
    : best(width, (j) => (j !== din && j !== name && numeric[j] === filled[j] ? numeric[j]! + j / 1000 : 0));
  const columns: CanadaColumns = chosen ?? { din, name, units };

  const layout: CanadaLayout = {
    columns,
    labels: Array.from({ length: width }, (_, j) => header?.[j] || `Column ${letterOf(j)}`),
    samples: Array.from({ length: width }, (_, j) => body.find((r) => r.cells[j])?.cells[j] ?? ""),
    headerLine: at >= 0 ? rows[at]!.line : null,
    skippedRows: Math.max(at, 0),
    plausibleDin: Array.from({ length: width }, (_, j) => j).filter((j) => kinds[j] !== "units" && sure[j]! * 2 >= filled[j]! && filled[j]! > 0),
  };

  const cell = (r: CsvRow, j: number | null) => (j === null ? undefined : r.cells[j]);
  if (!header && !chosen) {
    // A pasted list can mix DINs and names, so each row is read by its own shape.
    const lines = body.map((r): CanadaLine => {
      const isCode = (c: string) => couldBeDin(c) || isScientific(c);
      const inColumn = din !== null && isCode(r.cells[din] ?? "");
      const codeAt = inColumn ? din : r.cells.findIndex((c, j) => surelyCode(c) || (j === 0 && isCode(c)) || (j === 0 && isCodeQuery(c) && c.replace(/\D/g, "").length > 4));
      const nameAt = name !== null && name !== codeAt && hasWord(r.cells[name] ?? "") ? name : r.cells.findIndex((c, j) => j !== codeAt && hasWord(c));
      const quantity = r.cells.filter((c, j) => j !== codeAt && j !== nameAt && looksNumeric(c)).at(-1);
      return {
        line: r.line,
        code: codeAt >= 0 ? r.cells[codeAt]! : null,
        name: nameAt >= 0 ? r.cells[nameAt]! : codeAt >= 0 ? null : r.cells.join(" ").trim(),
        ...parseUnits(quantity),
      };
    });
    return { lines, layout };
  }
  const extras = kinds.flatMap((k, j) => (k === "strength" || k === "form" ? [{ k, j }] : []));
  const lines = body.flatMap((r): CanadaLine[] => {
    const code = orNull(cell(r, columns.din));
    const base = orNull(cell(r, columns.name));
    const strengthGiven = base !== null && readDoses(base).doses.length > 0;
    const full = base && [base, ...extras.filter((e) => e.k === "form" || !strengthGiven).map((e) => orNull(cell(r, e.j)))].filter(Boolean).join(" ");
    return code || full ? [{ line: r.line, code, name: full, ...parseUnits(cell(r, columns.units)) }] : [];
  });
  return { lines, layout };
}

export const columnsInDoubt = (layout: CanadaLayout, matched: number, total: number): boolean =>
  layout.labels.length > 1 && total > 0 && (matched * 2 < total || layout.plausibleDin.length > 1);

// ---------- the audit ----------

export interface CanadaRow extends CanadaLine {
  /** Only "din" identifies a product. A name fits several. */
  match: "din" | "name" | "none";
  drug: CanadaDrugRecord | null;
  /** Products a name-only line could mean. */
  candidates: CanadaDrugRecord[];
  reading: DinReading | null;
  /** Why nothing matched. */
  reason: string | null;
  /** What to know about a line that did match. */
  notes: string[];
}

export const NAME_MISMATCH_NOTE = "The name on this line belongs to a different drug than the DIN. Check the DIN";

export function auditCanadaLine(line: CanadaLine, index: CanadaIndex): CanadaRow {
  const none = (reason: string, reading: DinReading | null = null): CanadaRow => ({ ...line, match: "none", drug: null, candidates: [], reading, reason, notes: [] });
  if (line.code) {
    const reading = normalizeDin(line.code, index.byDin);
    const drug = reading.kind === "din" ? index.byDin.get(reading.din) : undefined;
    if (!drug || reading.kind !== "din") {
      const why = codeExplanation(reading) ?? "Not a valid DIN.";
      return none(line.name && reading.kind === "din" ? `${why} We did not guess from the name.` : why, reading);
    }
    const notes = [
      reading.restoredLeadingZeros && RESTORED_DIN_NOTE,
      reading.ndcShaped && NDC_SHAPE_NOTE,
      line.name !== null && namesAnotherDrug(line.name, drug, index) && NAME_MISMATCH_NOTE,
    ].filter((n): n is string => typeof n === "string");
    return { ...line, match: "din", drug, candidates: [drug], reading, reason: null, notes };
  }
  const candidates = line.name ? searchCanada(index, line.name).drugs : [];
  if (candidates.length === 0) return none("No DIN on this line, and no antibiotic in this index fits the name.");
  return { ...line, match: "name", drug: null, candidates, reading: null, reason: null, notes: [] };
}

export const auditCanada = (lines: CanadaLine[], index: CanadaIndex): CanadaRow[] => lines.map((l) => auditCanadaLine(l, index));

export interface CanadaMetric {
  lines: number;
  /** Annual units behind those lines. Null when the list gives no quantity. */
  units: number | null;
}

export interface CanadaSummary {
  total: number;
  /** Matched by DIN. Every other figure is a share of these. */
  matched: CanadaMetric;
  uniqueDins: number;
  owners: number;
  nameOnly: number;
  unmatched: number;
  npn: number;
  pin: number;
  restored: number;
  nameMismatch: number;
  pnec: CanadaMetric;
  critical: CanadaMetric;
  /** DINs with a single owner for their ingredient, strength, form and route, on the critical list or not. */
  soleOwner: CanadaMetric;
  /** Annual units on every line, matched or not. Null when the list gives none. */
  totalUnits: number | null;
}

export function summariseCanada(rows: CanadaRow[]): CanadaSummary {
  const hasUnits = rows.some((r) => r.units !== null);
  const metric = (test: (r: CanadaRow) => boolean): CanadaMetric => {
    const fit = rows.filter(test);
    return { lines: fit.length, units: hasUnits ? fit.reduce((n, r) => n + (r.units ?? 0), 0) : null };
  };
  const drugs = rows.flatMap((r) => (r.drug ? [r.drug] : []));
  return {
    total: rows.length,
    matched: metric((r) => r.drug !== null),
    uniqueDins: new Set(drugs.map((d) => d.din)).size,
    owners: new Set(drugs.map(ownerName)).size,
    nameOnly: rows.filter((r) => r.match === "name").length,
    unmatched: rows.filter((r) => r.match === "none").length,
    npn: rows.filter((r) => r.reading?.kind === "npn").length,
    pin: rows.filter((r) => r.reading?.kind === "pin").length,
    restored: rows.filter((r) => r.notes.includes(RESTORED_DIN_NOTE)).length,
    nameMismatch: rows.filter((r) => r.notes.includes(NAME_MISMATCH_NOTE)).length,
    pnec: metric((r) => r.drug !== null && hasPnec(r.drug)),
    critical: metric((r) => r.drug !== null && r.drug.critical_vulnerable),
    soleOwner: metric((r) => r.drug !== null && isSoleOwner(r.drug)),
    totalUnits: hasUnits ? metric(() => true).units : null,
  };
}

// ---------- exports ----------

const NOT_PUBLIC = "Not public in Canada";

const rowNote = (r: CanadaRow) =>
  [
    r.reason,
    ...r.notes.map((n) => `${n}.`),
    r.match === "name" && `Name only: ${plural(r.candidates.length, "possible DIN")}. Add the DIN to identify the product.`,
    r.badUnits !== undefined && `Quantity "${r.badUnits}" ignored: not a positive whole number.`,
  ].filter(Boolean).join(" ");

const low = (values: (number | null)[]) => {
  const known = values.filter((v): v is number => v !== null);
  return known.length > 0 ? Math.min(...known) : null;
};

export function canadaReportCsv(rows: CanadaRow[], table: Pnec[] | null, meta: CanadaMeta | null): string {
  return toCsv([
    [
      "line", "input_code", "input_name", "annual_units", "match", "code_type", "din", "brand_name", "active_ingredients", "strength", "dosage_form", "route", "atc_code", "schedule",
      "din_owner", "din_owner_address", "din_owner_address_note", "public_manufacturing_site", "critical_vulnerable_list", "sole_din_owner", "din_owners_in_group", "supply_note",
      "who_2024_lowest_pnec_res_ng_l", "who_2024_lowest_pnec_eco_ng_l", "amria_2026_lowest_pnec_ng_l", "health_canada_dpd_url", "note", "dpd_extract_date",
    ],
    ...rows.map((r) => {
      const d = r.drug;
      const pnecs = d ? canadaPnecs(d, table) : [];
      return [
        r.line, r.code, r.name, r.units, r.match, r.reading?.kind, d?.din, d && brandName(d), d && ingredientList(d), d && strengthList(d), d && formText(d), d && routeText(d), d?.atc_code, d?.schedule,
        d && ownerName(d), d && ownerAddress(d), d && OWNER_NOTE, d && NOT_PUBLIC, d && (d.critical_vulnerable ? "On Health Canada list" : NOT_LISTED_LABEL), d && (d.sole_din_owner_in_group == null ? "not checked" : isSoleOwner(d) ? "yes" : "no"), d?.group_din_owner_count,
        d && (isSoleOwner(d) ? SOLE_OWNER_LABEL : d.critical_vulnerable ? "Protect supply" : "Not being listed does not mean safe to disrupt"),
        low(pnecs.map((p) => p.who_pnec_res_ng_l)), low(pnecs.map((p) => p.who_pnec_eco_ng_l)), low(pnecs.flatMap((p) => [p.amria_pnec_mic_ng_l, p.amria_pnec_env_ng_l])),
        d?.dpd_url, rowNote(r), d && meta?.dpd_extract_date,
      ];
    }),
  ]);
}

/** Registry and spreadsheet text goes into tables, so nothing in it may act as Markdown. */
const md = (s: string): string => s.replace(/\s+/g, " ").trim().replace(/[\\`*_[\]<>|]/g, "\\$&");
const mdTable = (head: string[], rows: string[][]) => [head, head.map(() => "---"), ...rows].map((c) => `| ${c.join(" | ")} |`).join("\n");
const MAX_BRIEF_LINES = 12;

export const INTERCHANGE_NOTE = "Ontario ODB groups do not govern public hospitals; P&T committee decides interchangeability.";

export function canadaBrief({ rows, summary: s, table, meta, preparedOn }: {
  rows: CanadaRow[];
  summary: CanadaSummary;
  table: Pnec[] | null;
  meta: CanadaMeta | null;
  /** ISO date. Passed in so the same audit always gives the same memo. */
  preparedOn: string;
}): string {
  const share = (m: CanadaMetric) => [
    number(m.lines), percent(m.lines, s.matched.lines), ...(s.matched.units ? [percent(m.units ?? 0, s.matched.units)] : []),
  ];
  const seen = new Map<string, { drug: CanadaDrugRecord; lines: number[]; units: number }>();
  for (const r of rows) {
    if (!r.drug || !(r.drug.critical_vulnerable || isSoleOwner(r.drug))) continue;
    const e = seen.get(r.drug.din) ?? { drug: r.drug, lines: [], units: 0 };
    e.lines.push(r.line);
    e.units += r.units ?? 0;
    seen.set(r.drug.din, e);
  }
  const critical = [...seen.values()].sort((a, b) => b.units - a.units || a.drug.din.localeCompare(b.drug.din));
  const targets = new Map(rows.flatMap((r) => (r.drug ? canadaPnecs(r.drug, table) : [])).map((p) => [p.ingredient, p]));
  const lowest = [...targets.values()].sort((a, b) => (strictest(a) ?? Infinity) - (strictest(b) ?? Infinity)).slice(0, 8);
  const units = s.matched.units !== null && s.totalUnits ? ` They carry ${percent(s.matched.units, s.totalUnits)} of the annual units in the list.` : "";

  return [
    "# Antibiotic manufacturing transparency: brief for the P&T Committee",
    `Prepared ${date(preparedOn)} with RxFootprint Canada.${meta ? ` Health Canada Drug Product Database extract of ${date(meta.dpd_extract_date)}.` : ""}`,
    "## 1. The gap",
    "Canada’s public records do not name the factory for any DIN on this list. The Drug Product Database and Product Monographs name the DIN owner, which is not necessarily the manufacturer. Health Canada holds the sites, in sections 2.3.S.2.1 and 2.3.P.3.1 of the Certified Product Information Document (CPID) and in the foreign building annexes of Drug Establishment Licences (DELs), but does not publish them by DIN. This is a gap in the public system, not a finding about any supplier.",
    "## 2. What this formulary shows",
    `Matched ${number(s.matched.lines)} of ${plural(s.total, "line")} to a marketed antibiotic DIN: ${plural(s.uniqueDins, "DIN")} from ${plural(s.owners, "DIN owner")}.${units}`,
    ...(s.matched.lines > 0 ? [mdTable(["Measure", "Lines", "Share of matched lines", ...(s.matched.units ? ["Share of matched units"] : [])], [
      ["Manufacturing site named in a public Canadian record", "0", "0%", ...(s.matched.units ? ["0%"] : [])],
      ["WHO 2024 or AMRIA 2026 discharge target (PNEC) exists for an ingredient", ...share(s.pnec)],
      ["On Health Canada’s Critical and Vulnerable Drug List", ...share(s.critical)],
      ["Only one DIN owner for the ingredient, strength, form and route", ...share(s.soleOwner)],
    ])] : []),
    ...(s.nameOnly > 0 ? [`${plural(s.nameOnly, "line")} gave a name and no DIN, so ${s.nameOnly === 1 ? "it is" : "they are"} left out of every figure above.`] : []),
    ...(s.nameMismatch > 0 ? [`On ${plural(s.nameMismatch, "line")}, the drug name and the DIN do not agree. Check ${s.nameMismatch === 1 ? "it" : "them"} before you rely on the figures.`] : []),
    "## 3. Supply comes first",
    ...(critical.length > 0
      ? [
          "These products are on the Critical and Vulnerable Drug List, or have a single DIN owner. Health Canada keeps its list by ingredient and route, not by DIN, and the list is not complete: a product that is not on it can still be one a hospital cannot lose. Ask for evidence, and do not stop or delay an order while you wait for it.",
          mdTable(["DIN", "Product", "DIN owner", "Why it is protected", "Lines"], critical.slice(0, MAX_BRIEF_LINES).map(({ drug: d, lines }) => [
            d.din, md(`${brandName(d)}, ${ingredientList(d)} ${strengthList(d)}`), md(ownerName(d)), [d.critical_vulnerable && "On Health Canada’s list", isSoleOwner(d) && "Sole DIN owner"].filter(Boolean).join("; "), lines.slice(0, 6).join(", ") + (lines.length > 6 ? ` and ${lines.length - 6} more` : ""),
          ])),
          ...(critical.length > MAX_BRIEF_LINES ? [`And ${number(critical.length - MAX_BRIEF_LINES)} more, in the audit report.`] : []),
        ]
      : ["No matched line is on Health Canada’s Critical and Vulnerable Drug List or has a single DIN owner. Not being on the list does not make a product safe to disrupt. The same rule holds: ask for evidence, and do not stop or delay an order while you wait for it."]),
    `**Interchangeability.** ${INTERCHANGE_NOTE} This brief makes no statement about which products can replace each other.`,
    ...(lowest.length > 0
      ? [
          "## 4. Discharge targets to ask suppliers about",
          "Lowest targets among the matched ingredients, in ng/L. They are targets for water, not measurements from any factory.",
          mdTable(["Ingredient", "WHO resistance", "WHO ecology", "AMRIA PNEC-MIC", "AMRIA PNEC-ENV"], lowest.map((p) => [
            md(p.ingredient), ngl(p.who_pnec_res_ng_l), ngl(p.who_pnec_eco_ng_l), ngl(p.amria_pnec_mic_ng_l), ngl(p.amria_pnec_env_ng_l),
          ])),
        ]
      : []),
    `## ${lowest.length > 0 ? 5 : 4}. Recommended decisions`,
    [
      "1. Approve sending the disclosure request, in English or French, to each DIN owner on the list, starting with the largest by volume.",
      "2. Ask the group purchasing organization to add the four RFP questions on manufacturing sites, licence annexes, effluent verification and change notice to the next antibiotic tender.",
      "3. Record each reply, each refusal and any claim of confidentiality in the DIN Owner Follow-Up Register on this page, and review it at a later meeting. Make no formulary change on the basis of this brief alone.",
    ].join("\n"),
    "## Sources",
    [
      `- Health Canada, Drug Product Database${meta ? `: ${meta.dpd_source_url}` : ""}`,
      ...(meta ? [`- Health Canada, Critical and Vulnerable Drug List, checked ${date(meta.critical_list_checked_at)}: ${meta.critical_list_source_url}`] : []),
      `- WHO, Guidance on wastewater and solid waste management for manufacturing of antibiotics, 2024: ${WHO_GUIDANCE_URL}`,
      `- AMR Industry Alliance, PNEC Table 1, 2026: ${AMRIA_PNEC_URL}`,
    ].join("\n"),
  ].join("\n\n") + "\n";
}

