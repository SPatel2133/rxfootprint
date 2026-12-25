import { describe, expect, it } from "vitest";
import { epaActions, epaPrograms, epaQuarters, epaSummary, naicsLabel, naicsSectors } from "../epa";
import type { EpaEcho } from "../types";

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
