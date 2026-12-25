import { describe, expect, it } from "vitest";
import { parseCsv } from "../csv";
import { auditFormulary, auditReportCsv, needsEscalation, parseFormulary, summarise, supplyLabel } from "../formulary";
import { indexesFor } from "../indexes";
import type { Factory, FactoryMap } from "../types";
import { drug, site } from "./fixtures";

const drugs = [
  drug({ ndc: "0093-4155", best_tier: "undisclosed" }),
  drug({ ndc: "0781-2613", best_tier: "bsi_certified" }),
  drug({ ndc: "65862-700", best_tier: "hotspot_undisclosed", generic_name: "ciprofloxacin hydrochloride", strength: "500 mg", dosage_form: "TABLET, FILM COATED" }),
  drug({ ndc: "0781-1852", best_tier: "bsi_certified", generic_name: "amoxicillin and clavulanate potassium", strength: "875 mg + 125 mg", dosage_form: "TABLET, FILM COATED" }),
  drug({ ndc: "11111-222", best_tier: "undisclosed", generic_name: "sodium chloride", strength: "1 g", dosage_form: "TABLET" }),
];
const index = indexesFor(drugs);
const audit = (text: string) => auditFormulary(parseFormulary(text), index);

describe("parseFormulary", () => {
  it("reads headers in any order, with quotes, a BOM and CRLF", () => {
    expect(parseFormulary('\uFEFFAnnual Units,Drug Name,NDC\r\n"12,800","amoxicillin, 500 mg",0093-4155\r\n\r\n')).toEqual([
      { line: 2, ndc: "0093-4155", name: "amoxicillin, 500 mg", units: 12800 },
    ]);
  });

  it("reads headerless rows, bare NDCs and bare names", () => {
    expect(parseFormulary("0093-4155,amoxicillin,500\n0781-2613\nciprofloxacin 500 mg")).toEqual([
      { line: 1, ndc: "0093-4155", name: "amoxicillin", units: 500 },
      { line: 2, ndc: "0781-2613", name: null, units: null },
      { line: 3, ndc: null, name: "ciprofloxacin 500 mg", units: null },
    ]);
  });

  it("rejects quantities that are not safe positive whole numbers", () => {
    const units = (q: string) => parseFormulary(`ndc,annual_units\n0093-4155,"${q}"`)[0]!;
    for (const q of ["99999999999999999999", "9007199254740993", "1e400", "Infinity", "NaN", "0", "-5", "12.5"]) {
      expect(units(q), q).toMatchObject({ units: null, badUnits: q });
    }
    expect(units("1,200.00")).toEqual({ line: 2, ndc: "0093-4155", name: null, units: 1200 });
    expect(units("")).toEqual({ line: 2, ndc: "0093-4155", name: null, units: null });
    expect(parseFormulary("0093-4155,amoxicillin,99999999999999999999")[0]).toMatchObject({ units: null, badUnits: "99999999999999999999" });
  });

  it("refuses a file with an unterminated quote instead of losing the next row", () => {
    expect(() => parseFormulary('0781-2613,"broken\n0143-9939,amox')).toThrow(/^Line 1: /);
  });

  it("reads tab and semicolon files and returns nothing for blank input", () => {
    expect(parseFormulary("ndc\tdrug\n0093-4155\tamoxicillin")[0]).toMatchObject({ ndc: "0093-4155", name: "amoxicillin" });
    expect(parseFormulary("ndc;drug\n0093-4155;amoxicillin")[0]).toMatchObject({ ndc: "0093-4155", name: "amoxicillin" });
    expect(parseFormulary("  \n \n")).toEqual([]);
  });
});

describe("audit", () => {
  it("matches an NDC in any format and finds its alternative", () => {
    const [row] = audit("ndc\n00093-4155-73");
    expect(row).toMatchObject({ match: "ndc", tier: "undisclosed" });
    expect(row!.alternatives.map((a) => a.drug.ndc)).toEqual(["0781-2613"]);
  });

  it("does not guess from the name when the NDC is unknown", () => {
    const [row] = audit("ndc,drug_name\n9999-9999,amoxicillin");
    expect(row).toMatchObject({ match: "none", tier: null });
    expect(row!.reason).toMatch(/did not guess/);
  });

  it("reports a malformed NDC even when the line also has a name", () => {
    for (const text of ["ndc,drug_name\n0781-2613-1,amoxicillin", "0781-2613-1,amoxicillin,500", "0781-2613-1"]) {
      expect(audit(text)[0]).toMatchObject({ match: "none", ndc: "0781-2613-1", reason: expect.stringMatching(/Not a valid NDC/) });
    }
  });

  it("marks a name-only line as varying when its makers differ", () => {
    expect(audit("amoxicillin 500 mg caps")[0]).toMatchObject({ match: "name", tier: "varies", alternatives: [] });
  });

  it("never confuses a combination with its single ingredient", () => {
    expect(audit("amoxicillin-clavulanate 875-125 mg tab")[0]!.candidates.map((d) => d.ndc)).toEqual(["0781-1852"]);
    expect(audit("amoxicillin")[0]!.candidates.map((d) => d.ndc)).not.toContain("0781-1852");
    expect(audit("potassium chloride")[0]!.match).toBe("none");
  });

  it("resolves salts in either direction and respects strength and form", () => {
    expect(audit("ciprofloxacin")[0]!.match).toBe("name");
    expect(audit("Ciprofloxacin HCl 0.5 g tablet")[0]!.match).toBe("name");
    expect(audit("ciprofloxacin 250 mg")[0]!.reason).toMatch(/strength/);
    expect(audit("ciprofloxacin suspension")[0]!.reason).toMatch(/dosage form/);
  });

  it("aggregates over matched lines only", () => {
    const s = summarise(audit("0093-4155\n0781-2613\n65862-700\n9999-9999\namoxicillin"));
    expect(s).toMatchObject({ total: 5, matched: 4, unmatched: 1, nameOnly: 1, hotspot: 1, withAlternative: 1 });
    expect(s.counts).toEqual({ bsi_certified: 1, company_disclosed: 0, undisclosed: 1, epa_flagged: 0, hotspot_undisclosed: 1, varies: 1 });
  });
});

describe("supply label", () => {
  it("never tells the reader to preserve supply on a line that is already certified", () => {
    const rows = audit("0781-1852\n0781-2613\n65862-700\n0093-4155\namoxicillin\n9999-9999");
    expect(rows.map(supplyLabel)).toEqual([
      "Certified site linked", "Certified site linked", "Preserve supply", "1 more-documented option", null, null,
    ]);
    expect(rows.filter(needsEscalation).map((r) => r.ndc)).toEqual(["65862-700"]);
    expect(summarise(rows).preserveSupply).toBe(1);
  });

  it("covers certified products that could not be compared anyway", () => {
    const d = drug({ ndc: "7777-7777", best_tier: "bsi_certified", te_code: null, strength: null });
    const rows = auditFormulary(parseFormulary("7777-7777"), indexesFor([d]));
    expect(supplyLabel(rows[0]!)).toBe("Certified site linked");
    expect(summarise(rows).preserveSupply).toBe(0);
  });

  it("leaves the CSV supply action blank for certified lines", () => {
    const [head, row] = parseCsv(auditReportCsv(audit("0781-1852"), null, ""));
    expect(row![head!.indexOf("supply_action")]).toBe("");
  });
});

describe("auditReportCsv", () => {
  it("lists factories, tiers and alternatives", () => {
    const [head, row] = parseCsv(auditReportCsv(audit("0093-4155"), null, "2026-12-25"));
    const get = (c: string) => row![head!.indexOf(c)];
    expect(get("factories")).toContain("Hyderabad, India");
    expect(get("accountability_tier")).toBe("Undisclosed");
    expect(get("more_documented_options")).toContain("0781-2613");
    expect(get("more_documented_options")).toContain("AB-rated");
    expect(get("more_documented_option_count")).toBe("1");
    expect(get("supply_action")).toBe("");
    expect(head!.join()).not.toMatch(/clean/i);
  });

  const column = (csv: string, c: string) => {
    const [head, row] = parseCsv(csv);
    return row![head!.indexOf(c)];
  };

  it("says possible, not no, when only some name matches are hotspot-linked", () => {
    const azithro = (ndc: string, best_tier: "undisclosed" | "hotspot_undisclosed") => drug({ ndc, best_tier, generic_name: "azithromycin" });
    const status = (...list: ReturnType<typeof drug>[]) => {
      const rows = auditFormulary(parseFormulary("azithromycin"), indexesFor(list));
      return [column(auditReportCsv(rows, null, ""), "hotspot_linked"), summarise(rows).hotspot, summarise(rows).hotspotPossible];
    };
    expect(status(azithro("1111-1111", "undisclosed"), azithro("2222-2222", "hotspot_undisclosed"))).toEqual(["possible", 0, 1]);
    expect(status(azithro("1111-1111", "hotspot_undisclosed"), azithro("2222-2222", "hotspot_undisclosed"))).toEqual(["yes", 1, 0]);
    expect(status(azithro("1111-1111", "undisclosed"), azithro("2222-2222", "undisclosed"))).toEqual(["no", 0, 0]);
  });

  it("never calls a product certified when the certificate leaves it out", () => {
    const certified = (scope: string) => ({ bsi_amr: { certified: true, scope, source_url: "", verified_at: "" }, evidence: [] }) as unknown as Factory;
    const factories: FactoryMap = { "f-0781-2613": certified("Covers amoxicillin"), "f-0781-1111": certified("Covers amoxicillin") };
    const list = [
      drugs[1]!,
      drug({ ndc: "0781-1111", best_tier: "bsi_certified", generic_name: "ceftriaxone sodium" }),
      drug({ ndc: "0781-2222", best_tier: "undisclosed", generic_name: "cefdinir", factories: [site({ fei: "f-0781-2613", tier: "company_disclosed" })] }),
      drug({ ndc: "0781-3333", best_tier: "undisclosed", generic_name: "cefdinir" }),
    ];
    const report = (text: string, f: FactoryMap | null) => auditReportCsv(auditFormulary(parseFormulary(text), indexesFor(list)), f, "");

    const inScope = report("0781-2613", factories);
    expect(column(inScope, "bsi_scope_status")).toBe("in_scope");
    expect(column(inScope, "accountability_tier")).toBe("BSI AMR Certified");

    const outside = report("0781-1111", factories);
    expect(column(outside, "bsi_scope_status")).toBe("out_of_scope");
    expect(outside).not.toContain("BSI AMR Certified");
    expect(report("ceftriaxone", factories)).not.toContain("BSI AMR Certified");

    expect(column(report("0781-2222", factories), "bsi_scope_status")).toBe("out_of_scope");
    expect(column(report("0781-3333", factories), "bsi_scope_status")).toBe("not_certified");
    expect(column(report("cefdinir", factories), "bsi_scope_status")).toBe("mixed");
    expect(report("0781-2613", null)).not.toContain("BSI AMR Certified");
    expect(column(report("0781-2613", null), "bsi_scope_status")).toBe("not_checked");
  });

  it("exports the evidence matrix and preserves supply when no option exists", () => {
    const csv = auditReportCsv(audit("65862-700"), null, "");
    expect(column(csv, "more_documented_option_count")).toBe("0");
    expect(column(csv, "supply_action")).toBe("Preserve supply — escalate evidence at contract renewal");
    expect(column(csv, "api_identity")).toBe("Unresolved");
    expect(summarise(audit("65862-700\n0093-4155\namoxicillin"))).toMatchObject({ preserveSupply: 1 });
  });

  it("notes an ignored quantity", () => {
    const csv = auditReportCsv(audit("ndc,annual_units\n0093-4155,12.5"), null, "");
    expect(column(csv, "annual_units")).toBe("");
    expect(column(csv, "note")).toContain('"12.5" ignored');
  });

  it("neutralises spreadsheet formulas from the upload", () => {
    const csv = auditReportCsv(audit('drug_name\n"=HYPERLINK(""http://x"")"'), null, "");
    expect(csv).toContain("'=HYPERLINK");
  });

  it("reports the hotspot column for every site, not only the first", () => {
    const d = drug({ ndc: "7777-7777", best_tier: "company_disclosed", factories: [site({ fei: "1", tier: "company_disclosed" }), site({ fei: "2", tier: "hotspot_undisclosed" })] });
    expect(auditFormulary(parseFormulary("7777-7777"), indexesFor([d]))[0]!.hotspot).toBe(true);
  });

  it("exports label declarations and the counts behind the options", () => {
    const spl = {
      "0093-4155": {
        ndc: "0093-4155", direct_declarations: [{ fei: "9", firm_name: "ACME", operations: ["REPACK"] }], source_ndc: "0781-2613",
        source_discrepancy_note: "Forms differ.", source_declarations: [{ fei: "8", firm_name: "MAKER", operations: ["MANUFACTURE"] }],
      },
    };
    const csv = auditReportCsv(audit("0093-4155"), null, "", spl);
    expect(column(csv, "fda_label_declarations")).toBe("Acme (FEI 9): REPACK");
    expect(column(csv, "source_label_declarations")).toBe("0781-2613: Maker (FEI 8): MANUFACTURE");
    expect(column(csv, "source_label_discrepancy")).toBe("Forms differ.");
    expect(column(csv, "option_distinct_linked_establishments")).toBe("1");
    expect(column(csv, "option_overlap_note")).toBe("");
  });
});
