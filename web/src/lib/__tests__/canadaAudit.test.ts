import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CanadaMetrics } from "@/components/CanadaAuditor";
import { CanadaDrugDetails, SupplyStatusBadges } from "@/components/CanadaDrugDrawer";
import { auditCanada, canadaBrief, canadaReportCsv, INTERCHANGE_NOTE, NAME_MISMATCH_NOTE, readCanadaFormulary, summariseCanada } from "../canada/audit";
import { readFileSync } from "node:fs";
import { validateCanada } from "../canada/datasets";
import { RESTORED_DIN_NOTE } from "../canada/din";
import { withOwnerCounts } from "../canada/owners";
import { canadaIndex } from "../canada/search";
import { parseCsv } from "../csv";
import { din, DRUGS, PNECS } from "./canadaFixtures";

const index = canadaIndex(DRUGS);
const audit = (text: string, columns = null as Parameters<typeof readCanadaFormulary>[2]) => {
  const { lines, layout } = readCanadaFormulary(text, index.byDin, columns);
  const rows = auditCanada(lines, index);
  return { rows, layout, summary: summariseCanada(rows) };
};
const brief = (text: string) => {
  const { rows, summary } = audit(text);
  return canadaBrief({ rows, summary, table: PNECS, meta: null, preparedOn: "2026-12-25" });
};

const EXPORT = [
  "Hôpital général,,,,", // 1
  "", // 2
  "Item #,DIN,Drug name,Qty on hand,Annual units", // 3
  '1000234,2292270,"Ceftriaxone 1 g', // 4, and its name runs on to 5
  'vial",10,"18,500"',
  "1000235,00406716,Novamoxin 500 mg,3,1500", // row 5 in the spreadsheet
  "", // 6
  "1000236,NPN 80012345,Vitamin D,1,40", // 7
  "1000237,9857123,Compounded cream,1,20", // 8
  "1000238,02450860,Quetiapine XR 50 mg,1,300", // 9
  "1000239,,piperacillin tazobactam 4.5 g,1,60", // 10
  "1000240,02402084,Pip-tazo 4.5 g vial,1,7.5", // 11
  "Total,,,,20420", // 12
].join("\r\n");

describe("the Canadian audit", () => {
  const { rows, layout, summary } = audit(EXPORT);

  it("finds the columns and keeps the row numbers of the spreadsheet", () => {
    expect(layout).toMatchObject({ columns: { din: 1, name: 2, units: 4 }, headerLine: 3, skippedRows: 1 });
    expect(rows.map((r) => r.line)).toEqual([4, 5, 7, 8, 9, 10, 11]);
  });

  it("restores zeros and keeps NPNs, PINs and other drugs apart", () => {
    expect(rows.map((r) => [r.match, r.reading?.kind ?? null, r.drug?.din ?? null])).toEqual([
      ["din", "din", "02292270"], ["din", "din", "00406716"], ["none", "npn", null], ["none", "pin", null], ["none", "din", null], ["name", null, null], ["din", "din", "02402084"],
    ]);
    expect(rows[0]!.notes).toEqual([RESTORED_DIN_NOTE]);
    expect(rows[4]!.reason).toMatch(/02450860 is not in this antibiotic index.*did not guess/);
    expect(rows[6]).toMatchObject({ units: null, badUnits: "7.5" });
  });

  it("counts lines and volume, with name-only lines left out", () => {
    expect(summary).toMatchObject({
      total: 7, matched: { lines: 3, units: 20000 }, nameOnly: 1, unmatched: 3, npn: 1, pin: 1, restored: 1, owners: 3, totalUnits: 20420, pnec: { lines: 3, units: 20000 }, critical: { lines: 2, units: 18500 },
    });
    expect(audit("02292270").summary).toMatchObject({ totalUnits: null, matched: { lines: 1, units: null } });
  });

  it("lets the reader correct a column", () => {
    expect(audit(EXPORT, { din: 0, name: 2, units: 4 }).summary.matched.lines).toBe(0);
  });

  it("reads French headings, tabs and semicolons", () => {
    const fr = audit("Numéro d’identification du médicament;Nom du médicament;Quantité annuelle\n2292270;Ceftriaxone 1 g;1 200\n00406716;Amoxicilline 500 mg;15\nTotal général;;1215");
    expect(fr.rows.map((r) => [r.drug?.din, r.units])).toEqual([["02292270", 1200], ["00406716", 15]]);
    expect(audit("DIN\tdescription\tunits\n02292270\tceftriaxone\t5").summary.matched).toEqual({ lines: 1, units: 5 });
  });

  it("reads a pasted list, one line at a time", () => {
    const { rows: pasted } = audit("DIN 02292270\n2402084\n\n15547, 30\nceftriaxone 1 g\n123456789\n2.29227E+06");
    expect(pasted.map((r) => [r.line, r.match, r.drug?.din ?? null, r.units])).toEqual([
      [1, "din", "02292270", null], [2, "din", "02402084", null], [4, "din", "00015547", 30], [5, "name", null, null], [6, "none", null, null], [7, "none", null, null],
    ]);
    expect(pasted[5]!.reason).toMatch(/scientific notation/);
  });

  it("warns when the name and the DIN are two different drugs", () => {
    const notes = (name: string) => audit(`din,drug_name\n02292270,${name}`).rows[0]!.notes;
    expect(notes("metronidazole 250 mg")).toEqual([NAME_MISMATCH_NOTE]);
    expect(notes("Clavulin")).toEqual([NAME_MISMATCH_NOTE]);
    for (const ok of ["Ceftriaxone 1 g", "Rocephin", "IV antibiotic, ward stock", "CEFTRIAX"]) expect(notes(ok)).toEqual([]);
  });

  it("exports a report that names no factory and cannot run as a formula", () => {
    const out = canadaReportCsv(audit('din,drug_name,annual_units\n02292270,"=HYPERLINK(""x"")",5\n09857123,x,1').rows, PNECS, null);
    const [head, first, second] = parseCsv(out);
    const cell = (row: string[], name: string) => row[head!.indexOf(name)];
    expect(cell(first!, "din")).toBe("02292270");
    expect(cell(first!, "public_manufacturing_site")).toBe("Not public in Canada");
    expect(cell(first!, "din_owner_address_note")).toMatch(/not necessarily the manufacturing site/);
    expect(cell(first!, "input_name")).toMatch(/^'=/);
    expect(cell(second!, "code_type")).toBe("pin");
    expect(head!.join()).not.toMatch(/fei|bsi|tier|option|epa/);
  });
});

describe("supply that the critical list leaves out", () => {
  const drugs = withOwnerCounts(validateCanada("drugs", JSON.parse(readFileSync("public/data/canada/drugs.json", "utf8"))));
  const cipro = drugs.find((d) => d.din === "02304759")!;
  const badges = (d: typeof cipro) => renderToStaticMarkup(createElement(SupplyStatusBadges, { drug: d })).replace(/<[^>]+>/g, "|");

  it("marks IV ciprofloxacin, whose one owner is not on the list", () => {
    expect(cipro).toMatchObject({ critical_vulnerable: false, sole_din_owner_in_group: true });
    expect(badges(cipro)).toContain("Not on Health Canada list");
    expect(badges(cipro)).toContain("Sole DIN owner — protect supply");
    const html = renderToStaticMarkup(createElement(CanadaDrugDetails, { drug: cipro, meta: null }));
    expect(html).toContain("does not make it safe to disrupt");
    const ix = canadaIndex(drugs);
    const rows = auditCanada([{ line: 1, code: "02304759", name: null, units: 5 }], ix);
    const summary = summariseCanada(rows);
    expect(summary).toMatchObject({ critical: { lines: 0 }, soleOwner: { lines: 1, units: 5 } });
    expect(canadaBrief({ rows, summary, table: PNECS, meta: null, preparedOn: "2026-12-25" })).toMatch(/\| 02304759 \|.*\| Sole DIN owner \| 1 \|/);
    const [head, row] = parseCsv(canadaReportCsv(rows, PNECS, null));
    expect(["critical_vulnerable_list", "sole_din_owner", "supply_note"].map((c) => row![head!.indexOf(c)])).toEqual(["Not on Health Canada list", "yes", "Sole DIN owner — protect supply"]);
  });

  it("never answers a bare no, for any DIN", () => {
    const rows = auditCanada(drugs.map((d, i) => ({ line: i + 1, code: d.din, name: null, units: null })), canadaIndex(drugs));
    const [head, ...lines] = parseCsv(canadaReportCsv(rows, PNECS, null));
    expect(new Set(lines.map((l) => l[head!.indexOf("critical_vulnerable_list")]))).toEqual(new Set(["On Health Canada list", "Not on Health Canada list"]));
    for (const d of drugs) expect(badges(d)).toMatch(d.critical_vulnerable ? /Critical \/ Vulnerable list/ : /Not on Health Canada list/);
  });

  it("counts owners itself where the build does not, and leaves the build's own count alone", () => {
    const [a, b, c] = [din({ din: "02000001" }), din({ din: "02000002", din_owner: "APOTEX INC", route: "INTRAMUSCULAR" }), din({ din: "02000003", route: "ORAL" })];
    expect(withOwnerCounts([a!, b!, c!]).map((d) => [d.group_din_owner_count, d.sole_din_owner_in_group])).toEqual([[2, false], [2, false], [1, true]]);
    expect(withOwnerCounts([{ ...a!, sole_din_owner_in_group: true }, b!])[0]!.sole_din_owner_in_group).toBe(true);
  });

  it("sends the reader of the brief to the register on the page", () => {
    expect(brief("02292270")).toMatch(/Record each reply, each refusal and any claim of confidentiality in the DIN Owner Follow-Up Register/);
  });
});

/** Claims that Canadian records cannot support. */
const FORBIDDEN = /more-documented|safe to switch|made in canada|leaderboard|FEI\b|ProPublica|BSI certified/i;

describe("what the Canadian page says", () => {
  it("writes a P&T brief with the Canadian boundary and no comparison", () => {
    const text = brief(EXPORT);
    expect(text).toContain(INTERCHANGE_NOTE);
    expect(text).toContain("Matched 3 of 7 lines");
    expect(text).toContain("| Manufacturing site named in a public Canadian record | 0 | 0% | 0% |");
    expect(text).toContain("| 02292270 |");
    expect(text).toContain("not a finding about any supplier");
    expect(text).not.toMatch(FORBIDDEN);
    expect(brief("99999999")).toContain("Matched 0 of 1 line");
  });

  it("keeps list text from adding Markdown or lines to the brief", () => {
    const odd = canadaIndex([din({ din: "02292270", critical_vulnerable: true, brand_name: "A | B\n# Heading", din_owner: "X\n\n## Y" })]);
    const rows = auditCanada([{ line: 1, code: "02292270", name: null, units: null }], odd);
    const text = canadaBrief({ rows, summary: summariseCanada(rows), table: PNECS, meta: null, preparedOn: "2026-12-25" });
    expect(text).toContain("A \\| B # Heading");
    expect(text).not.toMatch(/^## Y|^# Heading/m);
  });

  it("shows four honest figures", () => {
    const html = renderToStaticMarkup(createElement(CanadaMetrics, { s: audit(EXPORT).summary }));
    for (const s of ["Matched antibiotic DINs", "Publicly named manufacturing sites", "0%", "Not public in Canada", "WHO or AMRIA PNEC target", "Critical and Vulnerable Drug List"]) expect(html).toContain(s);
    expect(html).not.toMatch(FORBIDDEN);
  });

  it("opens every drug with the same gap, and never calls the owner a manufacturer", () => {
    for (const drug of DRUGS) {
      const html = renderToStaticMarkup(createElement(CanadaDrugDetails, { drug, meta: null }));
      expect(html).toContain("Canada’s public records do not name the factory for this DIN.");
      expect(html.indexOf("do not name the factory")).toBeLessThan(html.indexOf("Health Canada record"));
      expect(html).toContain("DIN owner address — not necessarily the manufacturing site");
      expect(html).toContain(drug.dpd_url.replace("&", "&amp;"));
      expect(html.includes("Protect continuity of supply")).toBe(drug.critical_vulnerable);
      expect(html).not.toMatch(/Manufacturer:|<dt[^>]*>Manufacturer/);
      expect(html).not.toMatch(FORBIDDEN);
    }
  });
});
