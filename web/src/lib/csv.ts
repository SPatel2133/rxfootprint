/** Minimal RFC 4180 reader and writer. */

/** A file the reader refuses, with the 1-based line where the trouble starts. */
export class CsvError extends Error {
  constructor(
    readonly line: number,
    detail: string,
  ) {
    super(`Line ${line}: ${detail}`);
    this.name = "CsvError";
  }
}

/** Judges by the first line that holds one, so a title row above the table does not decide. Delimiters inside quotes are data and do not count. */
export function detectDelimiter(text: string): "," | "\t" | ";" {
  const n = { ",": 0, "\t": 0, ";": 0 };
  let quoted = false;
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (c === "\n" || c === "\r") {
      if (n[","] + n["\t"] + n[";"] > 0) break;
    }
    else if (c === "," || c === "\t" || c === ";") n[c]++;
  }
  if (n["\t"] > 0) return "\t";
  return n[";"] > n[","] ? ";" : ",";
}

/**
 * Throws CsvError on a broken quote. Guessing where a quote was meant to close
 * could swallow the rows after it, and an audit must not lose lines silently.
 */
export const parseCsv = (input: string, delimiter = detectDelimiter(input)): string[][] => parseCsvRows(input, delimiter).map((r) => r.cells);

export interface CsvRow {
  /** 1-based row as a spreadsheet numbers it: blank rows count, and a line break inside quotes does not start a new one. */
  line: number;
  cells: string[];
}

/** The rows that hold anything, each with the number the reader sees beside it in Excel or Sheets. */
export function parseCsvRows(input: string, delimiter = detectDelimiter(input)): CsvRow[] {
  const text = input.replace(/^\uFEFF/, "");
  const rows: CsvRow[] = [];
  let rowNumber = 1;
  let row: string[] = [];
  let cell = "";
  let state: "plain" | "quoted" | "closed" = "plain";
  let line = 1;
  let openedAt = 1;

  const endCell = () => {
    row.push(cell.trim());
    cell = "";
    state = "plain";
  };
  const endRow = () => {
    endCell();
    if (row.some((c) => c !== "")) rows.push({ line: rowNumber, cells: row });
    row = [];
    rowNumber++;
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    // CRLF is one line break: its CR is skipped here and its LF ends the line. A CR alone is a line break too.
    const lineBreak = c === "\n" || (c === "\r" && text[i + 1] !== "\n");
    if (state === "quoted") {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else state = "closed";
    } else if (c === delimiter) endCell();
    else if (lineBreak) endRow();
    else if (c === '"') {
      if (state === "closed" || cell.trim() !== "") {
        throw new CsvError(line, 'a double quote (") appears inside a value. Wrap the whole value in quotes and double the inner one ("").');
      }
      cell = "";
      state = "quoted";
      openedAt = line;
    } else if (state === "closed") {
      if (c.trim() !== "") throw new CsvError(line, "there is text after a closing quote. Put a separator after the quote, or remove it.");
    } else if (c !== "\r") cell += c;
    if (lineBreak) line++;
  }
  if (state === "quoted") throw new CsvError(openedAt, 'a double quote (") opens here and never closes. Close it or remove it.');
  if (cell !== "" || row.length > 0) endRow();
  return rows;
}

type Cell = string | number | boolean | null | undefined;

/**
 * Uploaded text goes back out in the report, so stop a spreadsheet running it as
 * a formula (OWASP, CSV Injection). A file split on semicolons, tabs or line
 * breaks can turn the middle of a value into a cell start, so those are treated
 * like the start of the value. Full-width signs count: Excel accepts them.
 */
const FORMULA_START = /(^|[;\t\r\n])([\s"]*)(?=[=+\-@\uFF0B\uFF0D\uFF1D\uFF20])/g;

function neutralise(s: string): string {
  const safe = s.replace(FORMULA_START, "$1$2'");
  return /^[\t\r\n]/.test(safe) ? `'${safe}` : safe;
}

function writeCell(value: Cell): string {
  if (value === null || value === undefined) return "";
  const s = typeof value === "string" ? neutralise(value) : String(value);
  return /[",;\t\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export const toCsv = (rows: Cell[][]): string => rows.map((r) => r.map(writeCell).join(",")).join("\r\n") + "\r\n";
