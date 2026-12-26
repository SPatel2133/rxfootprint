import { CONTRACT_COLUMNS, type ContractColumn } from "./contract";
import { parseCsvRows, type CsvRow } from "./csv";
import { readDoses } from "./doses";
import type { NameIndex } from "./drugNames";
import { couldBeNdc, isNdc, looksLikeNdc, resolveNdc } from "./ndc";
import type { Drug } from "./types";

/**
 * Works out which column of an uploaded list holds what. Headers help, but
 * wholesaler exports mislabel columns or have no header, so what a column
 * contains, checked against the index, counts for more than what it is called.
 */

/** Zero-based columns. Null means the list has none. The contract columns are left out entirely where the list has none. */
export interface ColumnMap extends Partial<Record<ContractColumn, number | null>> {
  ndc: number | null;
  name: number | null;
  units: number | null;
}

export interface FormularyLayout {
  columns: ColumnMap;
  /** One label per column: its header, or its spreadsheet letter. */
  labels: string[];
  /** The first value in each column, to recognize it by. */
  samples: string[];
  /** Row of the header, as the spreadsheet numbers it. */
  headerLine: number | null;
  /** Rows above the header, such as a report title. */
  skippedRows: number;
  /** Columns that mostly hold NDC-shaped values. More than one is worth a second look. */
  plausibleNdc: number[];
}

export interface LineParts {
  line: number;
  ndc: string | null;
  name: string | null;
  units: string | undefined;
  /** Contract cells that hold something, as written. */
  contract?: Partial<Record<ContractColumn, string>>;
}

export interface ColumnIndex {
  byNdc: ReadonlyMap<string, Drug>;
  names: NameIndex;
}

type Kind = "ndc" | "name" | "units" | "strength" | "form" | "id" | ContractColumn;

/** In order of preference where a file has several. */
const HEADERS: Record<"ndc" | "name" | "units", string[]> = {
  ndc: ["ndc", "ndccode", "ndcnumber", "ndc10", "ndc11", "productndc", "packagendc", "nationaldrugcode"],
  name: ["drugname", "drug", "name", "genericname", "generic", "product", "productname", "description", "itemdescription", "drugdescription", "item", "medication"],
  units: ["annualunits", "units", "qty", "quantity", "annualqty", "annualquantity", "volume", "annualusage", "usage"],
};

const headerKey = (cell: string) => cell.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Contract headings are read first, because "Contract #" and "Unit Price" would pass for an item number or a quantity. */
function contractKind(key: string): ContractColumn | null {
  if (/^(?:gpo|vendor|supplier|group|award)?(?:contract|agreement)(?:no|num|number|id|ref|reference|code)?$/.test(key)) return "contract_number";
  if (/^(?:gpo)?(?:contract|award|agreement|price|pricing)?tier(?:level)?$|^award(?:status|level)$/.test(key)) return "award_tier";
  if (/^(?:gpo)?(?:contract|award|agreement|price|pricing)(?:expiry|expires|expiration|expirationdate|expirydate|expdate|exp|end|enddate|enddt|termdate|through|thru)$/.test(key)) return "contract_expiry";
  if (/^(?:unit|contract|gpo|acquisition|purchase|net|invoice)(?:price|cost)(?:usd)?$|^(?:price|cost)(?:per|each)(?:unit)?$|^wac$/.test(key)) return "unit_price";
  if (/^(?:purchase|order|sell|selling|contract)?(?:uom|unitofmeasure|unitmeasure|unitofpurchase)$/.test(key)) return "unit_of_measure";
  return null;
}

function kindOf(cell: string): Kind | null {
  const key = headerKey(cell);
  if (!key || key.length > 40) return null;
  const contract = contractKind(key);
  if (contract) return contract;
  if (/ndc|nationaldrugcode/.test(key)) return /name|desc/.test(key) ? "name" : "ndc";
  // "Item #" loses its number sign above and would pass for an item name.
  if (/#|\b(?:no|num|number|id|code|sku)\.?$/i.test(cell.trim()) || /^(?:sku|cin|upc|gtin|barcode)$/.test(key)) return "id";
  if (HEADERS.units.includes(key)) return "units";
  if (/qty|quantity|usage|dispensed|purchased|units/.test(key) && !/price|cost|size|uom|measure|onhand|pack|par|min|max/.test(key)) return "units";
  if (/^(?:drug)?strength$|^dose$/.test(key)) return "strength";
  if (/^(?:dosage|dose)?form$/.test(key)) return "form";
  if (HEADERS.name.includes(key) || /(?:drug|generic|medication|item|product|brand|trade)(?:name|desc|description)$|description$/.test(key)) return "name";
  return null;
}

/** Words that a cell uses to say it holds nothing. */
const BLANK = /^(?:n\/?a|none|null|unknown|tbd|not\s+(?:listed|available)|[-.–—]+|0+)$/i;
const orNull = (cell: string | undefined): string | null => (cell && !BLANK.test(cell) ? cell : null);

/** A sum under the table is not a product line. */
const isTotal = (cells: string[]) => /^(?:grand\s+|sub-?\s*)?totals?:?$/i.test(cells.find((c) => c !== "") ?? "");

const looksNumeric = (cell: string) => /^[-+]?[\d,.\s]*\d(?:e[-+]?\d+)?$/i.test(cell);
const hasWord = (cell: string) => /[a-z]{3}/i.test(cell);
const letterOf = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : letterOf(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));

const MAX_TITLE_ROWS = 15;

/** Finds the header, which can sit under a report title. Rows above it that hold an NDC are data, so then there is no header. */
function findHeader(rows: CsvRow[]): number {
  for (let i = 0; i < Math.min(rows.length, MAX_TITLE_ROWS); i++) {
    const { cells } = rows[i]!;
    if (cells.some((c) => isNdc(c) || looksLikeNdc(c))) return -1;
    const kinds = cells.map(kindOf);
    if (!kinds.includes("ndc") && !kinds.includes("name")) continue;
    if (i === 0 || kinds.includes("ndc") || kinds.filter((k) => k !== null).length > 1) return i;
  }
  return -1;
}

const drugWords = new WeakMap<NameIndex, Set<string>>();
function vocabulary(names: NameIndex): Set<string> {
  let words = drugWords.get(names);
  if (!words) {
    words = new Set([...names.base.keys()].flatMap((k) => k.split(" ")).filter((w) => w.length > 3));
    drugWords.set(names, words);
  }
  return words;
}

interface Profile {
  filled: number;
  ndcLike: number;
  /** Values that name exactly one product in the index. */
  hits: number;
  drugs: number;
  words: number;
  numeric: number;
}

function profile(rows: CsvRow[], width: number, index: ColumnIndex | null): Profile[] {
  const words = index && vocabulary(index.names);
  const columns = Array.from({ length: width }, (): Profile => ({ filled: 0, ndcLike: 0, hits: 0, drugs: 0, words: 0, numeric: 0 }));
  for (const { cells } of rows) {
    cells.forEach((cell, j) => {
      const value = orNull(cell);
      if (!value) return;
      const c = columns[j]!;
      c.filled++;
      if (looksNumeric(value)) c.numeric++;
      if (couldBeNdc(value)) {
        c.ndcLike++;
        if (index && resolveNdc(value, index.byNdc).hits.length === 1) c.hits++;
      }
      if (hasWord(value)) {
        c.words++;
        if (words && value.toLowerCase().split(/[^a-z]+/).some((w) => words.has(w))) c.drugs++;
      }
    });
  }
  return columns;
}

/** The highest scorer, and the leftmost of equals. Null when nothing scores. */
function best(candidates: number[], score: (j: number) => number): number | null {
  let top: number | null = null;
  for (const j of candidates) if (score(j) > 0 && (top === null || score(j) > score(top))) top = j;
  return top;
}

function chooseNdc(columns: Profile[], kinds: (Kind | null)[]): number | null {
  const all = columns.map((_, j) => j);
  const labelled = all.filter((j) => kinds[j] === "ndc");
  const found = best(all, (j) => columns[j]!.hits);
  if (found !== null) {
    const named = best(labelled, (j) => columns[j]!.hits);
    // A labeled column keeps its claim unless another one clearly does the job better.
    return named !== null && columns[named]!.hits * 2 >= columns[found]!.hits ? named : found;
  }
  return best(labelled, (j) => columns[j]!.ndcLike) ?? labelled[0] ?? null;
}

const preference = (kind: "name" | "units", label: string | undefined) => {
  const at = HEADERS[kind].indexOf(headerKey(label ?? ""));
  return at < 0 ? 0 : 1 - at / 100;
};

function chooseName(columns: Profile[], kinds: (Kind | null)[], ndc: number | null, header: string[] | null): number | null {
  const open = columns.map((_, j) => j).filter((j) => j !== ndc && (kinds[j] === "name" || kinds[j] === null));
  const labelled = open.filter((j) => kinds[j] === "name");
  const share = (n: number, j: number) => n / Math.max(columns[j]!.filled, 1);
  const score = (j: number) => 2 * share(columns[j]!.drugs, j) + (kinds[j] === "name" ? 1 + preference("name", header?.[j]) : 0);
  return best(open.filter((j) => columns[j]!.words > 0), score) ?? labelled[0] ?? null;
}

function chooseUnits(columns: Profile[], kinds: (Kind | null)[], ndc: number | null, header: string[] | null): number | null {
  const labelled = columns.map((_, j) => j).filter((j) => j !== ndc && kinds[j] === "units");
  // "Units" can also head a unit-of-measure column ("EA"), so numbers decide first.
  return best(labelled.filter((j) => columns[j]!.numeric > 0), (j) => 1 + preference("units", header?.[j])) ?? labelled[0] ?? null;
}

/** Item numbers often lead a list without a header. They rise, or all have the same length; quantities do neither. */
function isItemNumbers(rows: CsvRow[], j: number, ndc: number | null): boolean {
  if (j !== 0 || ndc === null || ndc === 0) return false;
  const values = rows.map((r) => r.cells[0] ?? "").filter(Boolean);
  if (!values.every((v) => /^\d+$/.test(v))) return false;
  if (values.length === 1) return values[0]!.length > 5;
  const rising = values.every((v, i) => i === 0 || Number(v) > Number(values[i - 1]));
  return rising || (values[0]!.length > 3 && new Set(values.map((v) => v.length)).size === 1 && new Set(values).size === values.length);
}

/** Keeps "ciprofloxacin, 500 mg tablet" in one piece where a comma split it. */
function withStrength(cells: string[], at: number): string {
  const next = cells[at + 1];
  const separate = next !== undefined && !looksNumeric(next) && readDoses(cells[at]!).doses.length === 0 && readDoses(next).doses.some((d) => d.dimension !== null);
  return separate ? `${cells[at]} ${next}` : cells[at]!;
}

/**
 * Splits a list into its parts. With `chosen`, the reader has said which column
 * is which and nothing is inferred. Every line keeps its spreadsheet row number.
 */
export function readColumns(text: string, index: ColumnIndex | null = null, chosen: ColumnMap | null = null): { parts: LineParts[]; layout: FormularyLayout } {
  const rows = parseCsvRows(text);
  const at = findHeader(rows);
  const header = at >= 0 ? rows[at]!.cells : null;
  const repeated = header?.join("\u0000");
  // Paged reports print the header again on every page.
  const body = rows.slice(at + 1).filter((r) => r.cells.join("\u0000") !== repeated && !(header && isTotal(r.cells)));
  const width = rows.reduce((n, r) => Math.max(n, r.cells.length), 0);
  const kinds = Array.from({ length: width }, (_, j) => (header?.[j] ? kindOf(header[j]!) : null));
  const columns = profile(body, width, index);
  const ndc = chooseNdc(columns, kinds);
  const contracts = Object.fromEntries(CONTRACT_COLUMNS.flatMap((k) => (kinds.includes(k) ? [[k, kinds.indexOf(k)]] : [])));
  const map: ColumnMap = chosen ?? { ndc, name: chooseName(columns, kinds, ndc, header), units: chooseUnits(columns, kinds, ndc, header), ...contracts };
  const cell = (r: CsvRow, j: number | null | undefined) => (j == null ? undefined : r.cells[j]);
  const contractOf = (r: CsvRow): Pick<LineParts, "contract"> => {
    const found = CONTRACT_COLUMNS.flatMap((k) => {
      const value = cell(r, map[k])?.trim();
      return value && !/^(?:n\/?a|none|null|[-.–—]+)$/i.test(value) ? [[k, value] as const] : [];
    });
    return found.length > 0 ? { contract: Object.fromEntries(found) } : {};
  };

  const layout: FormularyLayout = {
    columns: map,
    labels: Array.from({ length: width }, (_, j) => header?.[j] || `Column ${letterOf(j)}`),
    samples: Array.from({ length: width }, (_, j) => body.find((r) => r.cells[j])?.cells[j] ?? ""),
    headerLine: at >= 0 ? rows[at]!.line : null,
    skippedRows: Math.max(at, 0),
    plausibleNdc: columns.flatMap((c, j) => (c.filled > 0 && c.ndcLike * 2 >= c.filled ? [j] : [])),
  };

  if (header || chosen) {
    const extras = kinds.flatMap((k, j) => (k === "strength" || k === "form" ? [{ k, j }] : []));
    return {
      layout,
      parts: body.flatMap((r) => {
        const code = orNull(cell(r, map.ndc));
        const base = orNull(cell(r, map.name));
        // Strength and form are often columns of their own, and a name without them matches too much.
        const strengthGiven = base !== null && readDoses(base).doses.length > 0;
        const name = base && [base, ...extras.filter((e) => e.k === "form" || !strengthGiven).map((e) => orNull(cell(r, e.j)))].filter(Boolean).join(" ");
        return code || name ? [{ line: r.line, ndc: code, name, units: cell(r, map.units), ...contractOf(r) }] : [];
      }),
    };
  }

  // No header: each row is read by its own shape, because a pasted list can mix codes and names.
  const items = columns.findIndex((_, j) => isItemNumbers(body, j, ndc));
  const parts = body.map((r): LineParts => {
    const { cells } = r;
    const inColumn = ndc !== null && couldBeNdc(cells[ndc] ?? "");
    const usable = (c: string, j: number) => j !== items && (ndc === null || c.includes("-"));
    const valid = inColumn ? ndc : cells.findIndex((c, j) => usable(c, j) && isNdc(c));
    // Keep a malformed NDC as the NDC, so the audit reports it instead of guessing from the name.
    const ndcAt = valid >= 0 ? valid : cells.findIndex((c, j) => usable(c, j) && looksLikeNdc(c));
    const nameAt = map.name !== null && map.name !== ndcAt && hasWord(cells[map.name] ?? "") ? map.name : cells.findIndex((c, j) => j !== ndcAt && hasWord(c));
    const numbers = cells.filter((c, j) => j !== ndcAt && j !== nameAt && j !== items && looksNumeric(c));
    return {
      line: r.line,
      ndc: ndcAt >= 0 ? cells[ndcAt]! : null,
      name: nameAt >= 0 ? (ndcAt >= 0 ? cells[nameAt]! : withStrength(cells, nameAt)) : ndcAt >= 0 ? null : cells.join(" ").trim(),
      units: numbers.at(-1),
    };
  });
  const quantity = best(columns.map((_, j) => j).filter((j) => j !== ndc && j !== map.name && j !== items), (j) => (columns[j]!.numeric === columns[j]!.filled ? columns[j]!.numeric + j / 1000 : 0));
  return { parts, layout: { ...layout, columns: { ...map, units: quantity } } };
}
