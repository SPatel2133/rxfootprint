import { describe, expect, it } from "vitest";
import { buildExecutiveBrief, type AuditResult } from "../brief";
import { auditFormulary, parseFormulary, summarise } from "../formulary";
import { indexesFor } from "../indexes";
import type { Drug, Factory, FactoryMap, IngredientPnec, Pnec } from "../types";
import { drug, site } from "./fixtures";

const pnec = (ingredient: string, res: number | null, eco: number | null, mic: number | null, env: number | null): IngredientPnec => ({
  ingredient, who_pnec_res_ng_l: res, who_pnec_eco_ng_l: eco, amria_pnec_mic_ng_l: mic, amria_pnec_env_ng_l: env,
});

const certified = drug({ ndc: "0781-1852", best_tier: "bsi_certified", generic_name: "amoxicillin and clavulanate potassium", strength: "875 mg" });
const cipro = drug({
  ndc: "65862-700", best_tier: "hotspot_undisclosed", generic_name: "ciprofloxacin", labeler: "Solo Labs",
  ingredient_pnecs: [pnec("ciprofloxacin", 23, 450, 60, 450)], factories: [site({ fei: "c1", tier: "hotspot_undisclosed", name: "ACME LTD" })],
});
const azithro = drug({
  ndc: "70710-1457", best_tier: "undisclosed", generic_name: "azithromycin", te_code: "AP",
  ingredient_pnecs: [pnec("azithromycin", 250, 30, 250, 30)], factories: [site({ fei: "c2", tier: "undisclosed", name: "Acme Limited" })],
});
const metro = drug({
  ndc: "70771-1046", best_tier: "undisclosed", generic_name: "metronidazole", te_code: null,
  ingredient_pnecs: [pnec("metronidazole", 130, null, 125, null)], factories: [site({ fei: "z1", tier: "undisclosed", name: "Zeta Pharma" })],
});
const flagged = drug({
  ndc: "0409-1207", best_tier: "company_disclosed", generic_name: "gentamicin", ingredient_pnecs: [],
  factories: [site({ fei: "h0", tier: "company_disclosed" }), site({ fei: "h1", tier: "epa_flagged", name: "Hospira", country: "US", city: "Rocky Mount" })],
});
const all = [certified, cipro, azithro, metro, flagged];

const factories = {
  "f-0781-1852": { bsi_amr: { certified: true, scope: "Covers amoxicillin / clavulanic acid", source_url: "", verified_at: "" }, evidence: [] },
  h1: { evidence: [], epa_echo: { registry_id: "1", fac_name: "HOSPIRA", cwa_qtrs_in_nc: 9, rcra_qtrs_in_nc: 0, formal_actions_5yr: 1, penalties_5yr_usd: 0, match_confidence: "", source_url: "" } },
} as unknown as FactoryMap;

const audit = (text: string, drugs: Drug[] = all, extra: Partial<AuditResult> = {}): AuditResult => {
  const rows = auditFormulary(parseFormulary(text), indexesFor(drugs));
  return { rows, summary: summarise(rows), ...extra };
};
const brief = (text: string, drugs?: Drug[], f: FactoryMap | null = factories, extra?: Partial<AuditResult>) =>
  buildExecutiveBrief(audit(text, drugs, extra), f);
const section = (md: string, n: number) => md.split(/^## /m).find((s) => s.startsWith(`${n}. `))!;
const everything = [...all.map((d) => d.ndc), "9999-9999"].join("\n");

describe("buildExecutiveBrief", () => {
  it("is a pure function of the audit", () => {
    const a = audit(everything, all, { preparedOn: "2026-12-25", dataGeneratedAt: "2026-12-20" });
    const before = structuredClone(a);
    expect(buildExecutiveBrief(a, factories)).toBe(buildExecutiveBrief(a, factories));
    expect(a).toEqual(before);
    expect(buildExecutiveBrief(a, factories)).toContain("Prepared Dec 25, 2026. RxFootprint data from Dec 20, 2026.");
  });

  it("reports the summary metrics over matched lines", () => {
    const s = section(brief(everything), 1);
    expect(s).toContain("Matched 5 of 6 formulary lines.");
    expect(s).toContain("| BSI AMR certified site linked | 1 | 20% |");
    expect(s).toContain("| Company disclosed | 1 | 20% |");
    expect(s).toContain("| Undisclosed: no public disclosure found, not in our reviewed BSI set | 3 | 60% |");
    expect(s).toContain("| Site in a studied hotspot region (regional context only) | 1 | 20% |");
    expect(s).toContain("| Mixed or conflicting site evidence | 1 | 20% |");
  });

  it("counts an EPA flag hidden behind a better headline tier, and names the program", () => {
    const s = section(brief(everything), 1);
    expect(s).toContain("| Public US EPA ECHO entries at a linked site that meet our screening threshold | 1 | 20% |");
    expect(s).toContain("not an EPA designation");
    expect(s).toContain("- Hospira, Rocky Mount, United States: Clean Water Act (CWA); 9 quarters (CWA) in noncompliance; 1 formal action in five years");
    expect(brief("0409-1207", all, null)).toContain("program details not available");
  });

  it("asks for evidence without disrupting supply, and leaves certified lines out", () => {
    const md = brief(everything);
    const s = section(md, 2);
    expect(md).toContain("**For decision:** keep current supply in place, and make wastewater evidence a contract-renewal request for 4 lines");
    expect(s).toContain("Preserve supply on 4 lines");
    expect(s).toContain("WHO 2024, Section 6");
    expect(s).toContain("| 2 | Ciprofloxacin 500 mg | 65862-700 | Solo Labs | Undisclosed · Hotspot Region | No equivalent under another FDA application in this index |");
    expect(s).toContain("Cannot be compared");
    expect(s).not.toContain("0781-1852");
    // Undisclosed lines come first even when a disclosed one has no other labeler.
    expect(s.indexOf("70771-1046")).toBeLessThan(s.indexOf("0409-1207"));
    // Sole-source lines come before those that merely cannot be compared.
    expect(s.indexOf("65862-700")).toBeLessThan(s.indexOf("70710-1457"));
  });

  it("asks for no decision when every line is certified", () => {
    const md = brief("0781-1852");
    expect(md).toContain("**For information:**");
    expect(md).not.toMatch(/preserve supply/i);
  });

  it("says how many supply lines it left out", () => {
    const many = Array.from({ length: 13 }, (_, i) => drug({ ndc: `1111-${1000 + i}`, best_tier: "undisclosed", strength: `${i + 1} mg` }));
    const s = section(brief(many.map((d) => d.ndc).join("\n"), many), 2);
    expect(s.match(/^\| \d+ \|/gm)).toHaveLength(10);
    expect(s).toContain("Showing 10 of 13, those with no public disclosure first.");
  });

  it("ranks undisclosed manufacturers by audited lines, merging spellings of one firm", () => {
    const rows = section(brief(`${everything}\n70771-1046\n70771-1046`), 3).split("\n").filter((l) => /^\| (Acme|Zeta)/.test(l));
    expect(rows).toEqual(["| Zeta Pharma | 3 | Hyderabad, India |", "| Acme LTD | 2 | Hyderabad, India |"].map((l) => expect.stringMatching(new RegExp(l.replace(/\|/g, "\\|"), "i"))));
  });

  it("calls out where WHO is stricter than AMRIA, and the reverse", () => {
    const s = section(brief(everything), 4);
    expect(s).toContain("| Ciprofloxacin | **23 ng/L** (stricter) | 60 ng/L | 1 |");
    expect(s).not.toMatch(/^\| (Azithromycin|Metronidazole)/m);
    expect(s).toContain("AMRIA is the stricter one for: metronidazole (125 ng/L, against WHO 130 ng/L).");
    expect(s).toContain("azithromycin (30 ng/L, against 250 ng/L)");
  });

  it("finds PNEC values for name-only lines and from the table for older records", () => {
    expect(section(brief("ciprofloxacin"), 4)).toContain("| Ciprofloxacin | **23 ng/L**");
    const old = { ...cipro, ingredient_pnecs: undefined };
    const pnecTable: Pnec[] = [{
      generic_name: "ciprofloxacin", pnec_env_ng_l: 450, pnec_mic_ng_l: 60, lowest_pnec_ng_l: 60, class: null, source_url: "", who_pnec_res_ng_l: 23,
    }];
    expect(section(brief(old.ndc, [old], null, { pnecTable }), 4)).toContain("**23 ng/L**");
    expect(section(brief(old.ndc, [old], null), 4)).toContain("No WHO or AMRIA target was found");
  });

  it("does not credit a product its certificate leaves out", () => {
    const other = { ...certified, generic_name: "ceftriaxone sodium" };
    expect(brief(other.ndc, [other])).toContain("the certificate names other drugs");
    expect(brief(certified.ndc)).not.toContain("the certificate names other drugs");
    expect(brief(certified.ndc, all, null)).toContain("Certificate scope was not checked");
  });

  it("states its limits and never calls a product cleaner", () => {
    const md = brief(everything);
    expect(section(md, 5)).toMatch(/Disclosure is not emissions/);
    expect(section(md, 5)).toMatch(/not clinical switching advice/);
    expect(section(md, 5)).toContain("1 line did not match the index");
    expect(md).not.toMatch(/cleaner|undefined|null|NaN/);
  });

  it("keeps registry text from breaking the tables", () => {
    const odd = drug({ ndc: "1111-1111", best_tier: "undisclosed", labeler: "A|B\n*Labs* [x](y)" });
    expect(section(brief("1111-1111", [odd], {} as Record<string, Factory>), 2)).toContain("| A\\|B \\*Labs\\* \\[x\\](y) |");
  });

  it("still reads sensibly when nothing matched", () => {
    const md = brief("9999-9999");
    expect(md).toContain("Matched 0 of 1 formulary line.");
    expect(md).not.toMatch(/undefined|NaN|\n{3}/);
  });

  it("never reports a source an FDA-only build leaves out as searched and empty", () => {
    const bare = [cipro, azithro, metro].map((d) => ({ ...d, best_tier: "undisclosed" as const, ingredient_pnecs: [], pnec_ng_l: null, factories: [site({ fei: `u-${d.ndc}`, tier: "undisclosed" })] }));
    const epa = { ...bare[0]!, ndc: "0409-1207", best_tier: "epa_flagged" as const, factories: [site({ fei: "h1", tier: "epa_flagged", name: "Hospira" })] };
    const drugs = [...bare, epa];
    const lines = [...drugs.map((d) => d.ndc), "9999-9999"].join("\n");
    const md = brief(lines, drugs, factories, { buildMode: "fda_only" });
    expect(md).toContain("**Not checked in this build.**");
    expect(section(md, 1)).toContain("| Public US EPA ECHO entries at a linked site that meet our screening threshold | 1 | 25% |");
    expect(section(md, 1)).toContain("| Certification, company disclosure and study regions | Not checked | Not checked |");
    expect(section(md, 2)).toContain("| Disclosure not checked |");
    expect(section(md, 3)).toMatch(/^3\. Manufacturers to ask for evidence/);
    expect(section(md, 4)).toContain("does not load WHO or AMRIA discharge targets");
    expect(section(md, 5)).toContain("Their absence here is not a finding");
    const claims = /nothing public|no public disclosure|undisclosed|reviewed BSI set|BSI AMR certified|Company disclosed|No WHO or AMRIA target|more-documented (option|equivalent)|Hotspot studies/i;
    expect(md).not.toMatch(claims);
    expect(md).not.toMatch(/undefined|null|NaN|\n{3}/);
    // The same audit in a full build, and in one too old to say, makes those statements.
    for (const buildMode of ["full", undefined] as const) {
      const full = brief(lines, drugs, factories, { buildMode });
      expect(full).toMatch(claims);
      expect(full).not.toMatch(/not checked in this build/i);
    }
  });

  it("does not call a maker outside our BSI set uncertified", () => {
    const md = brief(everything);
    expect(md).toContain("is not a complete list");
    expect(md).not.toMatch(/no (site-level |verified )?certifi|uncertified/i);
  });

  it("names lines whose options all share one source, and never shows monitoring counts without the antibiotic note", () => {
    const buyer = drug({ ndc: "1111-1111", best_tier: "undisclosed" });
    const shared = [site({ fei: "s", tier: "company_disclosed" })];
    const options = ["2222-2222", "3333-3333"].map((ndc) => drug({ ndc, best_tier: "company_disclosed", anda: "ANDA-1", factories: shared }));
    expect(section(brief("1111-1111", [buyer, ...options]), 2)).toMatch(/Shared sources on 1 line with options\*\* \(line 1\)\. All more-documented options share one application/);
    expect(brief("1111-1111", [buyer, options[0]!])).not.toContain("Shared sources");

    const h1 = factories.h1!;
    const dmr_summary = { permits_checked: ["P1"], dmr_rows_reviewed: 5, numeric_exceedances: 0, overdue_report_violations: 24, action_level_results: 0 };
    const s = section(brief("0409-1207", all, { ...factories, h1: { ...h1, epa_echo: { ...h1.epa_echo!, dmr_summary } } }), 1);
    expect(s).toContain("Discharge reports: 24 overdue monitoring report violations");
    expect(s).toContain("Antibiotic effluent compliance remains unknown.");
  });
});
