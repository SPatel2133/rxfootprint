import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateDataset } from "../datasets";
import { auditFormulary, auditReportCsv, columnsInDoubt, formularyVolume, metricVolume, readFormulary, summarise } from "../formulary";
import type { ColumnMap } from "../formularyColumns";
import { indexesFor } from "../indexes";
import { ndcKeys, RESTORED_ZERO_NOTE, resolveNdc, restoredZeroKeys } from "../ndc";
import { stripPackSize } from "../packSize";
import type { Drug } from "../types";
import { drug } from "./fixtures";

/** Exports as hospitals and wholesalers really send them, checked against every product in the index. */
const drugs = validateDataset("search_index", JSON.parse(readFileSync("public/data/search_index.json", "utf8")));
const index = indexesFor(drugs);
const audit = (text: string, chosen: ColumnMap | null = null, ix = index) => {
  const { lines, layout } = readFormulary(text, ix, chosen);
  return { rows: auditFormulary(lines, ix), layout };
};
/** The 11-digit billing code of a product's package, as a wholesaler prints it. */
const billing = (d: Drug, pack = "01") => `${ndcKeys(d.ndc)[0]!.replace("-", "")}${pack}`;
/** What Excel leaves of it when the column is read as numbers. */
const excel = (d: Drug, pack?: string) => String(Number(billing(d, pack)));
const zeroLed = drugs.filter((d) => billing(d).startsWith("0"));

describe("leading zeros that Excel dropped", () => {
  it("restores every affected product in the index to itself, and says so", () => {
    expect(zeroLed.length).toBeGreaterThan(270);
    for (const pack of ["01", "30", "90"]) {
      const { rows } = audit(`NDC,Annual Qty\n${zeroLed.map((d) => `${excel(d, pack)},10`).join("\n")}`);
      expect(rows.map((r) => r.drug?.ndc)).toEqual(zeroLed.map((d) => d.ndc));
      expect(rows.every((r) => r.ndcNormalizedNote === RESTORED_ZERO_NOTE)).toBe(true);
    }
    // One to four zeros go missing, so the codes left are 7 to 10 digits long.
    expect(new Set(zeroLed.map((d) => excel(d).length)).size).toBeGreaterThan(1);
  });

  it("changes nothing for a code that kept its zeros or never had any", () => {
    const { rows } = audit(drugs.map((d) => billing(d)).join("\n"));
    expect(rows.map((r) => r.drug?.ndc)).toEqual(drugs.map((d) => d.ndc));
    expect(rows.filter((r) => r.ndcNormalizedNote)).toEqual([]);
  });

  it("refuses to pick when a short number could be two products", () => {
    // 123456789 is 12345-6789 as written, and 00123-4567 with its zeros back.
    const pair = [drug({ ndc: "12345-6789", best_tier: "undisclosed" }), drug({ ndc: "0123-4567", best_tier: "undisclosed" })];
    const ix = indexesFor(pair);
    expect(resolveNdc("123456789", ix.byNdc).hits).toHaveLength(2);
    expect(audit("123456789", null, ix).rows[0]).toMatchObject({ match: "none", drug: null, reason: expect.stringMatching(/more than one product/) });
    expect(audit("123456789", null, indexesFor([pair[1]!])).rows[0]).toMatchObject({ match: "ndc", ndcNormalizedNote: RESTORED_ZERO_NOTE });
    expect(audit("123456789", null, indexesFor([pair[0]!])).rows[0]!.ndcNormalizedNote).toBeUndefined();
  });

  it("reads only codes that can have lost zeros", () => {
    for (const s of ["0781261301", "12345678901", "123456", "0781-2613", "amoxicillin", ""]) expect(restoredZeroKeys(s), s).toEqual([]);
  });

  it("explains what it could not restore", () => {
    const { rows } = audit("NDC,Drug\n6.5862E+10,cefuroxime\n987654321,mystery\n781261301.0,amoxicillin");
    expect(rows[0]!.reason).toMatch(/scientific notation/);
    expect(rows[1]!.reason).toMatch(/not in this index\. Restoring dropped leading zeros did not find it either\. We did not guess from the name/);
    expect(rows[2]).toMatchObject({ drug: { ndc: "0781-2613" }, ndcNormalizedNote: RESTORED_ZERO_NOTE });
    expect(auditReportCsv(rows, null, "")).toContain(RESTORED_ZERO_NOTE);
  });
});

describe("which column holds the NDC", () => {
  const some = zeroLed.slice(0, 40);

  it("reads a wholesaler export under its own headings, whatever the item numbers look like", () => {
    for (const item of [(i: number) => 1000234 + i, (i: number) => 10002340001 + i, (i: number) => 781261300 + i]) {
      const { rows, layout } = audit(`Item #,National Drug Code,Description,Annual Qty\n${some.map((d, i) => `${item(i)},${excel(d)},"${d.generic_name.toUpperCase()}",${(i + 1) * 100}`).join("\n")}`);
      expect(layout.columns).toEqual({ ndc: 1, name: 2, units: 3 });
      expect(rows.map((r) => r.drug?.ndc)).toEqual(some.map((d) => d.ndc));
      expect(rows.map((r) => r.units)).toEqual(some.map((_, i) => (i + 1) * 100));
    }
  });

  it("finds the NDC in a list with no header, and does not take item numbers for quantities", () => {
    const { rows, layout } = audit(some.map((d, i) => `${4400123 + i},${excel(d)}`).join("\n"));
    expect(layout).toMatchObject({ headerLine: null, columns: { ndc: 1 } });
    expect(rows.map((r) => r.drug?.ndc)).toEqual(some.map((d) => d.ndc));
    expect(rows.every((r) => r.units === null && r.badUnits === undefined)).toBe(true);
    expect(audit("0781-2613,amoxicillin,500").rows[0]).toMatchObject({ units: 500 });
  });

  it("trusts what a column holds over what it is called", () => {
    const { rows, layout } = audit(`NDC,Product Code,Drug,Qty\n${some.map((d, i) => `A-${i},${d.ndc},${d.generic_name.split(" ")[0]},5`).join("\n")}`);
    expect(layout.columns.ndc).toBe(1);
    expect(rows.every((r) => r.match === "ndc")).toBe(true);
    // Nothing to go on but the label, so a column of bad codes is still reported as bad codes.
    expect(audit("ndc,drug_name\n0781-2613-1,amoxicillin").rows[0]!.reason).toMatch(/Not a valid NDC/);
  });

  it("builds the name from separate strength and form columns, and skips a unit-of-measure column", () => {
    const { rows, layout } = audit("Generic Name,Strength,Dosage Form,Units,Quantity\nAMOXICILLIN,500 MG,CAPSULE,EA,4000\nCeftriaxone,1 g,vial,EA,75");
    expect(layout.columns).toEqual({ ndc: null, name: 0, units: 4 });
    expect(rows.map((r) => [r.match, r.name, r.units])).toEqual([["name", "AMOXICILLIN 500 MG CAPSULE", 4000], ["name", "Ceftriaxone 1 g vial", 75]]);
    expect(rows[0]!.candidates.every((d) => d.strength === "500 mg" && d.dosage_form === "CAPSULE")).toBe(true);
  });

  it("falls back to the name where the NDC cell says there is none", () => {
    expect(audit("NDC,Drug\nN/A,amoxicillin 500 mg\n0781-2613,amoxicillin\n-,cipro 500 mg").rows.map((r) => r.match)).toEqual(["name", "ndc", "name"]);
  });

  it("asks the reader when few lines match, and obeys the answer", () => {
    const text = `Code,Alt,Drug\n${some.map((d) => `x,${d.labeler.slice(0, 3)},${d.ndc}`).join("\n")}`;
    const auto = audit(text);
    expect(columnsInDoubt(auto.layout, 0, 40)).toBe(true);
    expect(columnsInDoubt(auto.layout, 40, 40)).toBe(false);
    const fixed = audit(text, { ndc: 2, name: null, units: null });
    expect(fixed.rows.map((r) => r.drug?.ndc)).toEqual(some.map((d) => d.ndc));
    const wrong = audit("NDC,Drug\n0781-2613,amoxicillin", { ndc: null, name: 1, units: null });
    expect(wrong.rows[0]).toMatchObject({ match: "name", ndc: null });
    // Two NDC columns are worth a look even when everything matched. One column never is.
    expect(columnsInDoubt(audit(`Product NDC,Package NDC\n0781-2613,0781-2613-01`).layout, 1, 1)).toBe(true);
    expect(columnsInDoubt(audit("nothing\nhere").layout, 0, 2)).toBe(false);
  });
});

describe("row numbers", () => {
  it("match the spreadsheet through titles, blank rows and the header", () => {
    const text = [
      "City Hospital Pharmacy", "", "Antibiotic formulary, FY2026", ",,,", "Item #,NDC,Drug Name,Annual Units", "", `1,${excel(zeroLed[0]!)},x,5`, ",,,", "", `2,${zeroLed[1]!.ndc},y,6`, "3,,ciprofloxacin 500 mg tab #30,7", "", "Total,,,18", "",
    ];
    for (const eol of ["\n", "\r\n", "\r"]) {
      const { rows, layout } = audit(text.join(eol));
      expect(rows.map((r) => r.line), JSON.stringify(eol)).toEqual([7, 10, 11]);
      expect(rows.map((r) => r.match)).toEqual(["ndc", "ndc", "name"]);
      expect(layout).toMatchObject({ headerLine: 5, skippedRows: 2 });
    }
  });

  it("hold for a pasted list with gaps, and for a cell that contains a line break", () => {
    expect(audit("\n\n0781-2613\n\namoxicillin 500 mg").rows.map((r) => r.line)).toEqual([3, 5]);
    // Excel keeps the cell in one row, so the next product is on row 3, not 4.
    expect(audit('NDC,Drug\n0781-2613,"amoxicillin\n500 mg"\n0093-3160,cefdinir').rows.map((r) => r.line)).toEqual([2, 3]);
  });

  it("never drop rows above something that only looks like a header", () => {
    expect(audit("0781-2613\nNDC\n0093-3160").rows.map((r) => r.line)).toEqual([1, 2, 3]);
    // A header printed again on each page is not a product.
    expect(audit("NDC,Drug\n0781-2613,a\nNDC,Drug\n0093-3160,b").rows.map((r) => r.line)).toEqual([2, 4]);
  });
});

describe("pack sizes in the drug name", () => {
  const tails = ["#30", "# 100", "#100 UD", "qty 30", "Qty: 30", "(30ct)", "(30)", "30s", "100's", "30 ct", "UD", "UD100", "cup", "bottle", "bottle of 100", "100/bottle", "x 30", "30", "unit dose", "box"];

  it("do not change what the name matches", () => {
    const plain = audit("amoxicillin 500 mg capsule").rows[0]!.candidates.map((d) => d.ndc);
    expect(plain.length).toBeGreaterThan(20);
    for (const t of tails) expect(audit(`Drug\n"amoxicillin 500 mg capsule ${t}"`).rows[0]!.candidates.map((d) => d.ndc), t).toEqual(plain);
    for (const t of ["vial", "bag", "syringe", "#10", "vial #25"]) expect(audit(`Drug\n"ceftriaxone 1 g ${t}"`).rows[0]!.match, t).toBe("name");
  });

  it("never remove a strength", () => {
    for (const s of ["amoxicillin 500 caps", "sulfamethoxazole 800 mg 160", "amoxicillin 250 mg/5 mL", "penicillin G 5 million units", "gentamicin 40 mg/mL", "levofloxacin 500 mg/100 mL"]) expect(stripPackSize(s)).toBe(s);
    expect(audit("amoxicillin 30 mg capsule").rows[0]!.reason).toMatch(/not at that strength/);
  });

  it("reads brand names and combined strengths the way orders write them", () => {
    const generic = (name: string) => [...new Set(audit(name).rows[0]!.candidates.flatMap((d) => (d.ingredient_pnecs ?? []).map((p) => p.ingredient)))];
    expect(generic("Augmentin 875 mg tab #20")).toContain("amoxicillin");
    expect(audit("Bactrim DS tab #20").rows[0]!.candidates.every((d) => d.strength!.includes("800 mg"))).toBe(true);
    // 4.5 g is 4 g with 0.5 g. A vial that holds 4.5 g of the inhibitor alone is a different product.
    const zosyn = audit("Zosyn 4.5 g vial").rows[0]!.candidates;
    expect(zosyn.length).toBeGreaterThan(0);
    expect(zosyn.every((d) => /^4 g/.test(d.strength!))).toBe(true);
  });
});

describe("volume", () => {
  it("weighs lines by units, and by Medicaid prescriptions only when the list has none", () => {
    const list = [drug({ ndc: "1111-1111", best_tier: "undisclosed", medicaid_rx_2025: 100 }), drug({ ndc: "2222-2222", best_tier: "bsi_certified", medicaid_rx_2025: 300 })];
    const ix = indexesFor(list);
    const units = audit("ndc,qty\n1111-1111,900\n2222-2222,100\n2222-2222,\n9999-9999,5000", null, ix).rows;
    const v = formularyVolume(units)!;
    // The unmatched 5,000 units are outside the total, as unmatched lines are outside the other shares.
    expect(v).toMatchObject({ basis: "units", total: 1000, lines: 2 });
    expect(metricVolume(units, v, null)).toMatchObject({ undisclosed: 900, certified: 100, option: 900, flagged: 0 });
    const bare = audit("1111-1111\n2222-2222\n2222-2222", null, ix).rows;
    expect(formularyVolume(bare)).toMatchObject({ basis: "medicaid", total: 400, lines: 2 });
    expect(formularyVolume(audit("0781-2613", null, indexesFor([drug({ ndc: "0781-2613", best_tier: "undisclosed" })])).rows)).toBeNull();
  });

  it("tells a comparison that found nothing from no comparison at all", () => {
    const list = [drug({ ndc: "1111-1111", best_tier: "undisclosed" }), drug({ ndc: "2222-2222", best_tier: "undisclosed", te_code: null }), drug({ ndc: "3333-3333", best_tier: "undisclosed", factories: [], site_link_status: "unlinked_fda_listed", te_code: null })];
    expect(summarise(audit("1111-1111\n2222-2222\n3333-3333", null, indexesFor(list)).rows)).toMatchObject({ preserveSupply: 3, noBetterOption: 1, notComparable: 2 });
  });
});
