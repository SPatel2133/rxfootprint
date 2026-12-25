import { describe, expect, it } from "vitest";
import { auditFormulary, parseFormulary } from "../formulary";
import { indexesFor } from "../indexes";
import { disclosureLetter, undisclosedSuppliers } from "../letter";
import type { Drug, Pnec } from "../types";
import { drug, site } from "./fixtures";

const pnec: Pnec[] = [
  { generic_name: "ciprofloxacin", pnec_env_ng_l: 450, pnec_mic_ng_l: 60, lowest_pnec_ng_l: 60, class: null, source_url: "", who_pnec_res_ng_l: 23, who_pnec_eco_ng_l: 450 },
  { generic_name: "amoxicillin", pnec_env_ng_l: 570, pnec_mic_ng_l: 250, lowest_pnec_ng_l: 250, class: null, source_url: "" },
];
const acme = (fei: string, name = "ACME LABS LIMITED") => [site({ fei, name, tier: "hotspot_undisclosed" })];
const drugs: Drug[] = [
  drug({ ndc: "1111-1111", best_tier: "hotspot_undisclosed", generic_name: "ciprofloxacin", factories: acme("1") }),
  drug({ ndc: "2222-2222", best_tier: "hotspot_undisclosed", generic_name: "metformin", is_antibiotic: false, pnec_ng_l: null, factories: acme("2", "Acme Labs Ltd.") }),
  drug({ ndc: "3333-3333", best_tier: "bsi_certified" }),
  drug({ ndc: "4444-4444", best_tier: "undisclosed", generic_name: "metformin", is_antibiotic: false, pnec_ng_l: null, factories: [site({ fei: "9", name: "Plain Pharma", tier: "undisclosed" })] }),
];
const suppliers = (text: string) => undisclosedSuppliers(auditFormulary(parseFormulary(text), indexesFor(drugs)), null);
const options = { organization: "City Hospital", contact: "Pharmacy", date: "2026-12-25", replyBy: "2027-01-24" };

describe("undisclosedSuppliers", () => {
  it("groups sites of one company and skips disclosed and name-only lines", () => {
    const found = suppliers("1111-1111\n2222-2222\n3333-3333\nmetformin");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ name: "Acme Labs Limited" });
    expect(found[0]!.items).toHaveLength(2);
  });
});

describe("supplier names", () => {
  const maker = (ndc: string, fei: string, name: string | null) =>
    drug({ ndc, best_tier: "undisclosed", factories: [site({ fei, name: name as string, tier: "undisclosed" })] });
  const group = (...list: Drug[]) =>
    undisclosedSuppliers(auditFormulary(parseFormulary(list.map((d) => d.ndc).join("\n")), indexesFor(list)), null);

  it("falls back to the FEI and never merges two nameless sites", () => {
    const found = group(maker("1111-1111", "1", null), maker("2222-2222", "2", ""), maker("3333-3333", "3", " -- "));
    expect(found.map((s) => s.key).sort()).toEqual(["fei:1", "fei:2", "fei:3"]);
    const letter = disclosureLetter(found.find((s) => s.key === "fei:1")!, [], options);
    expect(letter).toContain("To: Unnamed registrant (FEI 1)");
    expect(letter).not.toMatch(/null|undefined/);
  });

  it("keeps letters of every script in the grouping key", () => {
    const names = ["Köhler Chemie GmbH", "Khler Chemie GmbH", "正大天晴药业", "石药集团", "Éco Pharma"];
    const found = group(...names.map((n, i) => maker(`${i + 1}000-0000`, String(i), n)));
    expect(found).toHaveLength(names.length);
    expect(found.map((s) => s.key)).toContain("éco pharma");
    expect(group(maker("1111-1111", "1", "KÖHLER CHEMIE GMBH"), maker("2222-2222", "2", "Ko\u0308hler Chemie"))).toHaveLength(1);
  });

  it("does not empty a name made only of company suffixes", () => {
    expect(group(maker("1111-1111", "1", "SA Company"), maker("2222-2222", "2", "AG Limited"))).toHaveLength(2);
  });
});

describe("disclosureLetter", () => {
  const letter = disclosureLetter(suppliers("1111-1111")[0]!, pnec, options);

  it("names the maker, buyer, product, site and dates", () => {
    for (const s of ["To: Acme Labs Limited", "City Hospital", "NDC 1111-1111", "Hyderabad, India (FEI 1)", "Dec 25, 2026", "Jan 24, 2027"]) {
      expect(letter).toContain(s);
    }
  });

  it("lists WHO and AMRIA targets, and where they differ, only for antibiotics on the list", () => {
    expect(letter).toContain("WHO 2024: PNECres 23 ng/L; PNECeco 450 ng/L");
    expect(letter).toContain("AMRIA 2026: PNEC-MIC 60 ng/L; PNEC-ENV 450 ng/L");
    expect(letter).toContain("Frameworks differ on resistance: WHO 23 ng/L, AMRIA 60 ng/L.");
    expect(letter).not.toContain("Amoxicillin");
  });

  it("asks for each WHO evidence item with the thresholds WHO actually sets", () => {
    for (const s of [
      "API synthesis or fermentation, (b) active intermediates, (c) finished-dose manufacture and (d) primary packaging",
      "alternate suppliers",
      "edition 2.1, is not WHO Good or WHO Stringent certification",
      "annual average",
      "does not accept mass balance for fermentation-based processes",
      "below PNECres and no more than 10 times PNECeco",
      "strictly below PNECres (ECA < PNECres)",
      "end of pipe before release, or in receiving water after dilution",
      "municipal plant",
      "horticulture is not strictly ZLD",
      "at least 99% of the API for fermentation-based processes and at least 80% for other processes",
      "WHO Table 3",
      "corrective and preventive action plan",
    ]) {
      expect(letter).toContain(s);
    }
  });

  it("protects continuity of supply in every letter", () => {
    for (const ndc of ["1111-1111", "4444-4444"]) {
      const text = disclosureLetter(suppliers(ndc)[0]!, pnec, options);
      expect(text).toContain("CONTINUITY OF SUPPLY");
      expect(text).toContain("does not change any current order");
      expect(text).toContain("next contract renewal or group purchasing organization (GPO) request for information");
    }
  });

  it("asks only about the gaps on this supplier's lines", () => {
    const s = suppliers("1111-1111")[0]!;
    expect(s.items[0]!.gaps.map((g) => g.key)).toEqual(["api_identity", "fdf_identity", "certificate_scope", "company_reporting", "regulatory_record"]);
    expect(letter).toContain("API synthesis site: unresolved");
    const only = (key: string) => ({ ...s, items: s.items.map((i) => ({ ...i, gaps: i.gaps.filter((g) => g.key === key) })) });
    const text = disclosureLetter(only("certificate_scope"), pnec, options);
    expect(text).toContain("1. Certification");
    expect(text).not.toMatch(/Manufacturing locations|2\. |Permits and compliance/);
  });

  it("does not apply the antibiotic default to an unlisted partner ingredient", () => {
    const row = (ingredient: string, n: number | null) => ({ ingredient, who_pnec_res_ng_l: n, who_pnec_eco_ng_l: n, amria_pnec_mic_ng_l: n, amria_pnec_env_ng_l: n });
    const s = suppliers("1111-1111")[0]!;
    const combo = { ...s, items: s.items.map((i) => ({ ...i, drug: { ...i.drug, ingredient_pnecs: [row("amoxicillin", 250), row("clavulanate", null)] } })) };
    const text = disclosureLetter(combo, [], options);
    expect(text).toContain("Clavulanate: no WHO or AMRIA value found. State the target you use");
    expect(text).not.toContain("Default target of 50 ng/L");
  });

  it("cites MQAS and WHO without claiming MQAS sets effluent criteria", () => {
    expect(letter).toContain("Technical Report Series No. 986, Annex 3");
    expect(letter).toContain("Guidance on wastewater and solid waste management");
    expect(letter).toContain("does not set effluent criteria itself");
  });

  it("treats hotspot evidence as regional and accuses no one", () => {
    expect(letter).toContain("We are not attributing any discharge to your site");
  });

  it("omits antibiotic criteria and hotspot text where they do not apply", () => {
    const plain = disclosureLetter(suppliers("4444-4444")[0]!, pnec, options);
    expect(plain).not.toMatch(/PNEC|Kitemark|attributing/);
    expect(plain).toContain("Wastewater procedures");
  });

  it("states the default target when neither framework lists one, and leaves visible blanks", () => {
    const s = suppliers("1111-1111")[0]!;
    const unlisted = { ...s, items: s.items.map((i) => ({ ...i, drug: { ...i.drug, pnec_ng_l: null } })) };
    const text = disclosureLetter(unlisted, [], { ...options, organization: " ", contact: "" });
    expect(text).toContain("Default target of 50 ng/L");
    expect(text).toContain("[Organization name]");
  });
});
