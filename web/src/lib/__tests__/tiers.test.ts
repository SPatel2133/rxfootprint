import { expect, it } from "vitest";
import { bsiScope, TIER_INFO } from "../tiers";
import type { Factory } from "../types";
import { drug, site } from "./fixtures";

it("describes the EPA flag as compliance, covering each way a site can earn it", () => {
  const { label, meaning } = TIER_INFO.epa_flagged;
  expect(label).toBe("EPA Compliance Flag");
  for (const s of ["formal enforcement", "significant noncompliance", "three quarters of noncompliance", "do not measure antibiotic discharge"]) {
    expect(meaning).toContain(s);
  }
});

it("describes hotspots as regional context from residue studies", () => {
  const { meaning } = TIER_INFO.hotspot_undisclosed;
  for (const s of ["peer-reviewed", "pharmaceutical residues", "Patancheru–Bollaram", "Baddi–Barotiwala–Nalagarh", "regional context, not a finding"]) {
    expect(meaning).toContain(s);
  }
});

it("does not call a drug covered when its certified site could not be confirmed", () => {
  const amikacin = drug({ ndc: "1111-1111", best_tier: "company_disclosed", generic_name: "amikacin sulfate", factories: [site({ fei: "1", tier: "company_disclosed" })] });
  const graz = { bsi_amr: { certified: true, scope: "Covers amikacin sulfate at one of two addresses", source_url: "", verified_at: "" }, evidence: [] } as unknown as Factory;
  expect(bsiScope(amikacin, { "1": graz })).toBe("unconfirmed");
});
