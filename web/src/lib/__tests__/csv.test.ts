import { describe, expect, it } from "vitest";
import { CsvError, detectDelimiter, parseCsv, toCsv } from "../csv";

const errorOf = (text: string): CsvError => {
  try {
    parseCsv(text);
  } catch (e) {
    if (e instanceof CsvError) return e;
    throw e;
  }
  throw new Error("expected a CsvError");
};

describe("parseCsv", () => {
  it("names the line where a quote opens and never closes", () => {
    expect(errorOf('0781-2613,"broken\n0143-9939,amox')).toMatchObject({ line: 1, message: expect.stringContaining("never closes") });
    expect(errorOf('ndc,name\n"a\nb",ok\n0143-9939,"amox').line).toBe(4);
  });

  it("rejects quotes in the middle of a value and text after a closing quote", () => {
    expect(errorOf('ndc,name\n1,am"ox').line).toBe(2);
    expect(errorOf('ndc,name\n1,"amox" 500').line).toBe(2);
    expect(errorOf('"a""b"c').line).toBe(1);
  });

  it("still reads valid quoting, including line breaks and doubled quotes", () => {
    expect(parseCsv('a, "x, ""y""\nz" ,c\r\n"",,1')).toEqual([["a", 'x, "y"\nz', "c"], ["", "", "1"]]);
  });

  it("ends a row at a lone CR, a lone LF or a CRLF pair", () => {
    expect(parseCsv("12345-123\r12345-456")).toEqual([["12345-123"], ["12345-456"]]);
    const rows = [["ndc", "name"], ["1", "a"], ["2", "b"]];
    for (const eol of ["\r", "\n", "\r\n"]) {
      for (const end of ["", eol, eol + eol]) expect(parseCsv(`ndc,name${eol}1,"a"${eol}2,b${end}`), JSON.stringify(eol + end)).toEqual(rows);
    }
    expect(parseCsv("a\rb\r\nc\nd")).toEqual([["a"], ["b"], ["c"], ["d"]]);
  });

  it("keeps line breaks inside quotes, and counts each kind as one line", () => {
    expect(parseCsv('"a\rb","c\r\nd"\r1,2')).toEqual([["a\rb", "c\r\nd"], ["1", "2"]]);
    for (const eol of ["\r", "\n", "\r\n"]) expect(errorOf(`ndc,name${eol}"a${eol}b",ok${eol}1,"amox`).line).toBe(4);
  });

  it("detects the delimiter from the first line of a CR-only file", () => {
    expect(detectDelimiter("a;b\r1,2,3")).toBe(";");
  });

  it("ignores delimiters inside quotes when detecting the delimiter", () => {
    expect(detectDelimiter('"a;b;c",d')).toBe(",");
    expect(detectDelimiter('"a\tb",d')).toBe(",");
    expect(detectDelimiter("a;b\n1,2,3")).toBe(";");
  });
});

describe("toCsv formula escaping", () => {
  const hostile = [
    "=1+1", "+1", "-1", "@SUM(A1)", "\t=1+1", "\r=1+1", "\n=1+1", " =1+1", "＝1+1", "foo;=1+1;bar", "foo\t@x", "foo; +1", 'foo;"=1+1"', "foo\n=1+1", "foo\r-1",
  ];

  it.each(hostile)("leaves no cell of %j starting a formula under any delimiter", (value) => {
    const csv = toCsv([["safe", value, "safe"]]);
    // What a spreadsheet sees when it splits on the wrong delimiter and ignores the quotes.
    for (const cell of csv.split(/[;\t\r\n]/).concat(parseCsv(csv, ",").flat())) {
      expect(cell.replace(/^[\s"]+/, "")).not.toMatch(/^[=+\-@＝＋－＠]/);
    }
  });

  it("round-trips: one cell stays one cell, changed only by the guard", () => {
    expect(parseCsv(toCsv([["foo;=1+1;bar", "x"]]))).toEqual([["foo;'=1+1;bar", "x"]]);
    expect(parseCsv(toCsv([["foo;=1+1;bar"]]))).toEqual([["foo;'=1+1;bar"]]);
    const plain = ["875 mg + 125 mg", "a, b", 'say "hi"', "0781-2613", "x;y", "two\nlines"];
    expect(parseCsv(toCsv([plain]))).toEqual([plain]);
  });

  it("leaves real numbers alone", () => {
    expect(toCsv([[-5, 1.5, true, null]])).toBe("-5,1.5,true,\r\n");
  });
});
