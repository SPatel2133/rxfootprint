import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ColumnMapping } from "@/components/ColumnMapping";
import { RenewalTag } from "@/components/LetterPanel";
import { buildExecutiveBrief } from "../brief";
import { parseContractDate, renewalStatus, RENEWAL_TAG, unitName } from "../contract";
import { parseCsv } from "../csv";
import { auditFormulary, auditReportCsv, formularyVolume, mixedUnits, readFormulary, summarise } from "../formulary";
import { indexesFor } from "../indexes";
import { defaultRecipientMode, disclosureLetter, nextRenewal, openQuestionSuppliers } from "../letter";
import { drug } from "./fixtures";

const TODAY = "2026-12-26";
const list = ["1111-1111", "2222-2222", "3333-3333"].map((ndc, i) => drug({ ndc, best_tier: "undisclosed", labeler: ["Hospira, Inc.", "Sagent", "Baxter"][i] }));
const index = indexesFor(list);
const audit = (text: string) => {
  const { lines, layout } = readFormulary(text, index);
  return { rows: auditFormulary(lines, index), layout };
};
const HEAD = "ndc,annual_units,contract_number,award_tier,contract_expiry,unit_price,unit_of_measure";

describe("contract columns", () => {
  it("reads all five under the plain names", () => {
    const { rows, layout } = audit(`${HEAD}\n1111-1111,100,GPO-77,Tier 1,2027-03-01,$4.10,carton`);
    expect(rows[0]).toMatchObject({ units: 100, contractNumber: "GPO-77", awardTier: "Tier 1", contractExpiry: "2027-03-01", unitPrice: "$4.10", unitOfMeasure: "carton" });
    expect(layout.columns).toEqual({ ndc: 0, name: null, units: 1, contract_number: 2, award_tier: 3, contract_expiry: 4, unit_price: 5, unit_of_measure: 6 });
  });

  it("finds them under the headings that GPO and wholesaler exports use, in a tab-separated file too", () => {
    const { rows } = audit("NDC\tContract #\tContract Tier\tContract End Date\tUnit Cost\tUOM\tQty\n1111-1111\tMS-1\t2\t3/1/2027\t4.10\tEA\t100");
    expect(rows[0]).toMatchObject({ contractNumber: "MS-1", awardTier: "2", contractExpiry: "2027-03-01", unitPrice: "4.10", unitOfMeasure: "EA", units: 100 });
  });

  it("leaves no trace where the list has none", () => {
    const { rows, layout } = audit("ndc,annual_units\n1111-1111,100");
    expect(Object.keys(layout.columns)).toEqual(["ndc", "name", "units"]);
    for (const k of ["contractNumber", "contractExpiry", "unitOfMeasure"]) expect(rows[0]).not.toHaveProperty(k);
    expect(parseCsv(auditReportCsv(rows, null, ""))[0]!.join()).not.toMatch(/contract|unit_price/);
    const html = renderToStaticMarkup(createElement(ColumnMapping, { layout, inDoubt: false, matched: 1, total: 1, chosen: false, onChange: () => {}, onReset: () => {} }));
    expect(html).toContain("Contract columns (optional, none found)");
    expect(html).not.toMatch(/<details[^>]* open/);
  });

  it("carries them into the report", () => {
    const { rows } = audit(`${HEAD}\n1111-1111,100,=GPO,Tier 1,2027-03-01,4.10,carton\n2222-2222,5,G2,,soon,,carton`);
    const [head, first, second] = parseCsv(auditReportCsv(rows, null, "", null, undefined, TODAY));
    const cell = (row: string[], c: string) => row[head!.indexOf(c)];
    expect(["contract_number", "award_tier", "contract_expiry", "contract_renewal", "unit_price", "unit_of_measure"].map((c) => cell(first!, c))).toEqual(["'=GPO", "Tier 1", "2027-03-01", RENEWAL_TAG, "4.10", "carton"]);
    expect(cell(second!, "note")).toContain('Contract expiry "soon" ignored');
  });
});

it("reads dates it can be sure of, and no others", () => {
  for (const s of ["2027-03-01", "3/1/2027", "03/01/27", "1-Mar-2027", "Mar 1, 2027", "2027-03-01T00:00:00", "46447"]) expect(parseContractDate(s), s).toBe("2027-03-01");
  for (const s of ["", "31/12/2027", "2027-02-30", "soon", "12", "13/13/2027", "99999999"]) expect(parseContractDate(s), s).toBeNull();
});

describe("renewal window", () => {
  it("is open for 180 days before the end, and not after", () => {
    expect(["2026-12-25", "2026-12-26", "2027-06-23", "2027-06-24", null, ""].map((d) => renewalStatus(d, TODAY))).toEqual(["expired", "renewal_window", "renewal_window", "later", null, null]);
    expect(renderToStaticMarkup(createElement(RenewalTag, { expiry: "2027-02-01", asOf: TODAY }))).toContain("Renewal window (&lt;180 days)");
    expect(renderToStaticMarkup(createElement(RenewalTag, { expiry: "2029-02-01", asOf: TODAY }))).toBe("");
  });

  it("puts those suppliers first in the letter queue, whatever their volume, and names the contract", () => {
    const { rows } = audit(`${HEAD}\n1111-1111,90000,G1,,2029-01-01,,vial\n2222-2222,10,G2,,2027-05-01,,vial\n3333-3333,10,G3,,2027-02-01,,vial`);
    const suppliers = openQuestionSuppliers(rows, { factories: null }, TODAY);
    expect(suppliers.map((s) => s.name)).toEqual(["Baxter", "Sagent", "Hospira, Inc."]);
    expect(suppliers.map((s) => nextRenewal(s, TODAY))).toEqual(["2027-02-01", "2027-05-01", null]);
    // The hospital's own list says who holds the contract, so this is no longer a draft.
    expect(defaultRecipientMode(suppliers[0]!)).toBe("contract_supplier");
    const letter = disclosureLetter(suppliers[0]!, [], { organization: "City Hospital", contact: "Buyer", date: TODAY, replyBy: "2027-01-25" });
    expect(letter).toContain("under contract G3 (ends Feb 1, 2027). Please coordinate one reply");
    expect(letter).not.toContain("[DRAFT.");
  });
});

describe("units of measure", () => {
  it("never adds cartons to vials", () => {
    const { rows } = audit(`${HEAD}\n1111-1111,100,,,,,carton\n2222-2222,100,,,,,VL\n3333-3333,5,,,,,bottles`);
    expect(mixedUnits(rows)).toEqual(["bottle", "carton", "vial"]);
    expect(formularyVolume(rows)).toBeNull();
    expect(buildExecutiveBrief({ rows, summary: summarise(rows) }, null)).toContain("Quantities use different units of measure (bottle, carton, vial), so this memo adds none of them up.");
  });

  it("adds up one unit under its different spellings, and lists that state none", () => {
    expect(formularyVolume(audit(`${HEAD}\n1111-1111,100,,,,,EA\n2222-2222,50,,,,,each`).rows)).toMatchObject({ basis: "units", total: 150 });
    expect(formularyVolume(audit("ndc,qty\n1111-1111,100\n2222-2222,50").rows)).toMatchObject({ total: 150 });
    expect(mixedUnits(audit(`${HEAD}\n1111-1111,100,,,,,EA\n2222-2222,50,,,,,`).rows)).toEqual(["each", "not stated"]);
    expect(["VL", "Vials", "vial.", "BTL", " Carton "].map(unitName)).toEqual(["vial", "vial", "vial", "bottle", "carton"]);
  });

  it("does not add up one product bought both ways", () => {
    const { rows } = audit(`${HEAD}\n1111-1111,100,,,,,carton\n1111-1111,100,,,,,vial`);
    expect(openQuestionSuppliers(rows, { factories: null }, TODAY)[0]!.items[0]).toMatchObject({ units: null, unitOfMeasure: null });
  });
});
