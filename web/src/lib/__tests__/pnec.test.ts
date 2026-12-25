import { describe, expect, it } from "vitest";
import { concentration, ecoStricter, frameworksDiverge, ingredientPnecs, pnecNotes, pnecRow, strictest } from "../pnec";
import type { IngredientPnec, Pnec } from "../types";
import { drug } from "./fixtures";

const p = (ingredient: string, res: number | null, eco: number | null, mic: number | null, env: number | null): IngredientPnec => ({
  ingredient, who_pnec_res_ng_l: res, who_pnec_eco_ng_l: eco, amria_pnec_mic_ng_l: mic, amria_pnec_env_ng_l: env,
});
const cipro = p("ciprofloxacin", 23, 450, 60, 450);
const azithro = p("azithromycin", 250, 30, 250, 30);
const of = (...items: IngredientPnec[]) => drug({ ndc: "1111-1111", best_tier: "undisclosed", pnec_ng_l: null, ingredient_pnecs: items });

describe("dual-framework PNEC", () => {
  it("flags ciprofloxacin, where WHO is stricter than AMRIA on resistance", () => {
    expect(frameworksDiverge(cipro)).toBe(true);
    expect(ecoStricter(cipro)).toBe(false);
    expect(strictest(cipro)).toBe(23);
    expect(pnecNotes(cipro)).toEqual(["Frameworks differ on resistance: WHO 23 ng/L, AMRIA 60 ng/L."]);
  });

  it("flags azithromycin, where ecology is stricter than resistance", () => {
    expect(frameworksDiverge(azithro)).toBe(false);
    expect(ecoStricter(azithro)).toBe(true);
    expect(pnecNotes(azithro)).toEqual(["Ecological toxicity is the stricter target: 30 ng/L, against 250 ng/L for resistance."]);
  });

  it("does not read a missing value as a disagreement or a zero", () => {
    const partial = p("cefdinir", 250, null, null, null);
    expect(frameworksDiverge(partial)).toBe(false);
    expect(ecoStricter(partial)).toBe(false);
    expect(strictest(p("clavulanate", null, null, null, null))).toBeNull();
  });

  it("summarises a row by the lowest value across ingredients", () => {
    expect(pnecRow(of(cipro))).toEqual({ whoRes: 23, whoEco: 450, amria: 60, strictest: 23, note: "Frameworks differ" });
    expect(pnecRow(of(azithro, p("clavulanate", null, null, null, null)))).toEqual({ whoRes: 250, whoEco: 30, amria: 30, strictest: 30, note: "Ecology is stricter" });
  });

  it("works from v1 records that carry only the AMRIA value", () => {
    const v1 = drug({ ndc: "1111-1111", best_tier: "undisclosed", generic_name: "ciprofloxacin hydrochloride", pnec_ng_l: 60 });
    expect(pnecRow(v1)).toEqual({ whoRes: null, whoEco: null, amria: 60, strictest: 60, note: null });
    const table: Pnec[] = [{ generic_name: "ciprofloxacin", pnec_env_ng_l: 450, pnec_mic_ng_l: 60, lowest_pnec_ng_l: 60, class: null, source_url: "" }];
    expect(ingredientPnecs(v1, table)).toEqual([p("ciprofloxacin", null, null, 60, 450)]);
    expect(ingredientPnecs({ ...v1, is_antibiotic: false }, table)).toEqual([]);
  });

  it("keeps the thresholds' unit on measured values", () => {
    expect(concentration(31_000_000)).toBe("31,000,000 ng/L (31 mg/L)");
    expect(concentration(694_100)).toBe("694,100 ng/L");
  });
});
