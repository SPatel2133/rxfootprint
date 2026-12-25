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
