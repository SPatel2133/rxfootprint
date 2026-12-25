import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EpaRecord } from "@/components/EpaRecord";
import { ANTIBIOTIC_MONITORING_NOTE, dmrCounts, dmrView, epaActions, epaPrograms, epaQuarters, epaSummary, naicsLabel, naicsSectors } from "../epa";
import type { DmrSummary, EpaEcho } from "../types";

const echo = (o: Partial<EpaEcho> = {}): EpaEcho => ({
  registry_id: "1", fac_name: "PLANT", cwa_qtrs_in_nc: null, formal_actions_5yr: null, penalties_5yr_usd: null,
  match_confidence: "exact_city_name", source_url: "https://echo.epa.gov/detailed-facility-report?fid=1", ...o,
});

describe("EPA programs", () => {
  it("names the programs the pipeline lists, however they are spelled, once each", () => {
    expect(epaPrograms(echo({ programs_flagged: ["CWA", "Clean Water Act (CWA)", "RCRA", "TSCA"] }))).toEqual([
      "Clean Water Act (CWA)", "Hazardous Waste (RCRA)", "TSCA",
    ]);
  });

  it("trusts an empty list over the quarter counts", () => {
    expect(epaPrograms(echo({ programs_flagged: [], cwa_qtrs_in_nc: 12 }))).toEqual([]);
  });

  it("falls back to quarter counts, and never guesses from actions alone", () => {
    expect(epaPrograms(echo({ cwa_qtrs_in_nc: 12, rcra_qtrs_in_nc: 1 }))).toEqual(["Clean Water Act (CWA)", "Hazardous Waste (RCRA)"]);
    expect(epaPrograms(echo({ cwa_qtrs_in_nc: 0, rcra_qtrs_in_nc: 3 }))).toEqual(["Hazardous Waste (RCRA)"]);
    expect(epaPrograms(echo({ formal_actions_5yr: 2, significant_noncompliance: true }))).toEqual([]);
  });
});

describe("EPA display", () => {
  it("labels NAICS sectors, pharmaceutical codes first, and keeps unknown codes", () => {
    expect(naicsLabel("325411")).toBe("325411 API / Botanical");
    expect(naicsLabel("325412")).toBe("325412 Pharmaceutical Preparation");
    expect(naicsSectors(echo({ naics_codes: ["424210", "325412", "325411", "325412"] }))).toEqual([
      "325411 API / Botanical", "325412 Pharmaceutical Preparation", "NAICS 424210",
    ]);
    expect(naicsSectors(echo())).toEqual([]);
  });

  it("keeps zero apart from missing, and never adds quarters across programs", () => {
    expect(epaQuarters(echo())).toBeNull();
    expect(epaActions(echo())).toBeNull();
    expect(epaQuarters(echo({ cwa_qtrs_in_nc: 0 }))).toBe("0 quarters (CWA)");
    expect(epaQuarters(echo({ cwa_qtrs_in_nc: 12, rcra_qtrs_in_nc: 1 }))).toBe("12 quarters (CWA), 1 quarter (RCRA)");
    expect(epaActions(echo({ formal_actions_5yr: 2, penalties_5yr_usd: 12500 }))).toBe("2 in the past five years, $12,500 in penalties");
    expect(epaActions(echo({ formal_actions_5yr: 0, penalties_5yr_usd: 0 }))).toBe("0 in the past five years");
  });

  it("sums up a record in one line", () => {
    expect(epaSummary(echo({ cwa_qtrs_in_nc: 12, formal_actions_5yr: 1, significant_noncompliance: true }))).toBe(
      "Clean Water Act (CWA); 12 quarters (CWA) in noncompliance; 1 formal action in five years; significant noncompliance",
    );
    expect(epaSummary(echo({ formal_actions_5yr: 2 }))).toBe("program not recorded; 2 formal actions in five years");
  });
});

describe("discharge monitoring", () => {
  const dmr = (o: Partial<DmrSummary> = {}): EpaEcho =>
    echo({
      dmr_summary: {
        permits_checked: ["NY0258636"], dmr_rows_reviewed: 3896, numeric_exceedances: 2, overdue_report_violations: 3, action_level_results: 1,
        reporting_windows: { NY0258636: ["10/01/2023", "12/18/2026"] },
        top_numeric_exceedances: [{ permit_id: "NY0258636", outfall: "001", parameter: "Solids, total suspended", monitoring_date: "2024-06-30", measured_value: 32.8, limit_value: 10, unit: "mg/L", exceedance_pct: 228, npdes_violation_id: "3677031171", violation_code: "E90" }],
        action_level_details: [{ permit_id: "NY0258636", outfall: "002", parameter: "BOD, 5-day", monitoring_date: "2026-08-31", measured_value: 12.9, limit_value: 10, unit: "mg/L", exceedance_pct: 29 }],
        ...o,
      },
    });
  const render = (e: EpaEcho) => renderToStaticMarkup(createElement(EpaRecord, { echo: e, flagged: true }));

  it("counts numeric, overdue and action-level findings separately", () => {
    expect(dmrView(dmr())!.findings!.map((f) => [f.key, f.count])).toEqual([["numeric", 2], ["overdue", 3], ["action_level", 1]]);
    expect(dmrCounts(dmr())).toBe("2 numeric limit exceedances (E90), 3 overdue monitoring report violations, 1 non-enforcement action-level result (ALR)");
  });

  it("shows each exceedance with pollutant, date, value, limit, excess and violation ID", () => {
    const html = render(dmr());
    for (const s of ["Solids, total suspended", "Jun 30, 2024", "32.8 mg/L", "10 mg/L", "228% over", "3677031171", "NY0258636", "Oct 1, 2023 to Dec 18, 2026", "1 more in the EPA report"]) expect(html).toContain(s);
    expect(html).toContain("Action-level results (ALR), not enforceable");
    expect(html.match(/<table/g)).toHaveLength(2);
  });

  it("always shows the antibiotic note with monitoring data, and nothing without it", () => {
    const shapes: Partial<DmrSummary>[] = [
      {}, { antibiotic_monitoring_note: null }, { permits_checked: [], dmr_rows_reviewed: 0 },
      { numeric_exceedances: 0, overdue_report_violations: 0, action_level_results: 0, top_numeric_exceedances: [] },
    ];
    for (const o of shapes) expect(render(dmr(o))).toContain(ANTIBIOTIC_MONITORING_NOTE);
    expect(render(dmr({ antibiotic_monitoring_note: "From the pipeline." }))).toContain("From the pipeline.");
    expect(render(echo())).not.toContain("NPDES");
    expect(dmrView(echo())).toBeNull();
  });

  it("never renders a green zero", () => {
    const none = { numeric_exceedances: 0, overdue_report_violations: 0, action_level_results: 0, top_numeric_exceedances: [], action_level_details: [] };
    const clean = render(dmr(none));
    expect(clean).toContain("None in the reports reviewed");
    expect(clean).not.toMatch(/green|emerald|>0</);

    // A permit with no report rows, or no permit at all, is unknown rather than zero.
    for (const o of [{ dmr_rows_reviewed: 0 }, { dmr_rows_reviewed: 0, permits_checked: [] }]) {
      const empty = dmr({ ...none, ...o });
      expect(dmrView(empty)!.findings).toBeNull();
      expect(dmrCounts(empty)).toBeNull();
      expect(render(empty)).not.toContain("None in the reports reviewed");
    }
    expect(render(dmr({ ...none, dmr_rows_reviewed: 0 }))).toContain("discharge against permit limits is unknown");
  });
});
