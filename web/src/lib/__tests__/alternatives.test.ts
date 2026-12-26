import { describe, expect, it } from "vitest";
import { buildEquivalenceIndex, changeChecks, DOCUMENTATION_NOTE, findAlternatives, hasMoreDocumentedOption, noAlternativeReason, normaliseStrength, OPTIONS_LABEL, optionsLabel, optionsOverlap, OVERLAP_NOTICE, overlapSummary, PRESERVE_SUPPLY, sharedApplicationText, supplyReason, supplyStatus } from "../alternatives";
import { outsideBsiScope } from "../tiers";
import type { Drug, Factory } from "../types";
import { drug, site } from "./fixtures";

const alts = (d: Drug, ...others: Drug[]) => findAlternatives(d, buildEquivalenceIndex([d, ...others]));
const own = drug({ ndc: "1111-1111", best_tier: "hotspot_undisclosed" });
const bsi = drug({ ndc: "2222-2222", best_tier: "bsi_certified" });

describe("findAlternatives", () => {
  it("ranks certified ahead of company-disclosed", () => {
    const company = drug({ ndc: "3333-3333", best_tier: "company_disclosed" });
    expect(alts(own, company, bsi).map((a) => a.drug.ndc)).toEqual(["2222-2222", "3333-3333"]);
  });

  it("requires the same generic, form and strength", () => {
    expect(alts(own, { ...bsi, strength: "250 mg" })).toEqual([]);
    expect(alts(own, { ...bsi, dosage_form: "TABLET, CHEWABLE" })).toEqual([]);
    expect(alts(own, { ...bsi, generic_name: "amoxicillin and clavulanate potassium" })).toEqual([]);
    expect(alts({ ...own, strength: null }, { ...bsi, strength: null })).toEqual([]);
  });

  it("never offers an undisclosed product as more documented", () => {
    expect(alts(own, drug({ ndc: "4444-4444", best_tier: "undisclosed" }))).toEqual([]);
    expect(alts(drug({ ndc: "5555-5555", best_tier: "epa_flagged" }), drug({ ndc: "4444-4444", best_tier: "undisclosed" }))).toEqual([]);
  });

  it("offers nothing at the same tier or below", () => {
    expect(alts(bsi, drug({ ndc: "6666-6666", best_tier: "bsi_certified" }), own)).toEqual([]);
  });

  it("drops conflicting and non-equivalent Orange Book codes", () => {
    expect(alts({ ...own, te_code: "AB1" }, { ...bsi, te_code: "AB2" })).toEqual([]);
    expect(alts(own, { ...bsi, te_code: "BX" })).toEqual([]);
    expect(alts({ ...own, te_code: null }, { ...bsi, te_code: "BX" })).toEqual([]);
  });

  it("offers AB- and AP-rated products, each only for its own code, and says so for other codes", () => {
    expect(alts(own, bsi)).toHaveLength(1);
    expect(alts({ ...own, te_code: "AP" }, { ...bsi, te_code: "AP" })).toHaveLength(1);
    expect(alts({ ...own, te_code: "AP" }, bsi)).toEqual([]);
    expect(alts(own, { ...bsi, te_code: "AP" })).toEqual([]);
    for (const other of ["AA", "AN", "AT", "AP1", "APX"]) {
      expect(alts({ ...own, te_code: other }, { ...bsi, te_code: other }), other).toEqual([]);
      expect(noAlternativeReason({ ...own, te_code: other })).toContain(`We list only AB/AP-rated options, and the FDA Orange Book codes this product ${other}.`);
    }
    expect(optionsLabel({ ...own, te_code: "AP" })).toBe("More-documented AP-rated injectable options");
    expect(optionsLabel({ ...own, te_code: "AB1" })).toBe("More-documented AB1-rated options");
  });

  it("never offers another label on the same FDA application, however the number is written", () => {
    const pair = (a: Partial<Drug>, b: Partial<Drug>) => alts({ ...own, ...a }, { ...bsi, ...b }).length;
    expect(pair({ anda: "ANDA-065523" }, { anda: "ANDA065523" })).toBe(0);
    expect(pair({ nda: "NDA-050679" }, { nda: "NDA050679" })).toBe(0);
    expect(pair({ application_number: "ANDA065523" }, { anda: "065523" })).toBe(0);
    expect(pair({ anda: "ANDA-065523" }, { anda: "ANDA-065524" })).toBe(1);
    // Two unknown numbers are not the same number.
    expect(pair({ anda: null }, { anda: null })).toBe(1);
  });

  it("never offers an oral product for an injected one, even inside one Orange Book group", () => {
    const g = { ob_group_id: "X|Y|1G|AP", te_code: "AP" };
    const pair = (a: string | null, b: string | null) => alts({ ...own, ...g, route: a }, { ...bsi, ...g, route: b }).length;
    for (const injected of ["INTRAVENOUS", "INTRAMUSCULAR, INTRAVENOUS", "PARENTERAL", "SUBCUTANEOUS"]) {
      expect([pair(injected, "ORAL"), pair("ORAL", injected)], injected).toEqual([0, 0]);
      expect(pair(injected, "INTRAVENOUS, PARENTERAL")).toBe(1);
    }
    expect(pair("INTRAVENOUS", null)).toBe(1);
  });

  it("never lets an unconfirmed address match support an option", () => {
    const [f] = bsi.factories;
    expect(alts(own, { ...bsi, factories: [{ ...f!, unconfirmed_address_match: true }] })).toEqual([]);
    expect(alts(own, { ...bsi, factories: [f!, { ...f!, fei: "z", unconfirmed_address_match: true }] })).toEqual([]);
    expect(alts(own, { ...bsi, factories: [{ ...f!, unconfirmed_address_match: false }] })).toHaveLength(1);
    const map = { [f!.fei]: { fei: f!.fei, unconfirmed_address_match: true } } as unknown as Record<string, Factory>;
    expect(findAlternatives(own, buildEquivalenceIndex([own, bsi], map))).toEqual([]);
  });

  it("reads the option flag under its new name, then its old one", () => {
    expect(hasMoreDocumentedOption({ ...own, has_more_documented_option: false, has_cleaner_alternative: true })).toBe(false);
    expect(hasMoreDocumentedOption({ ...own, has_cleaner_alternative: true })).toBe(true);
    expect(hasMoreDocumentedOption(own)).toBeUndefined();
    // Before the factory records load, a build that says "none" is believed.
    expect(alts({ ...own, has_more_documented_option: false }, bsi)).toEqual([]);
  });

  it("treats a missing code as unknown, never as a wildcard", () => {
    for (const blank of [null, "", "  "]) {
      expect(alts({ ...own, te_code: blank }, bsi)).toEqual([]);
      expect(alts(own, { ...bsi, te_code: blank })).toEqual([]);
      expect(alts({ ...own, te_code: blank }, { ...bsi, te_code: blank })).toEqual([]);
    }
    expect(alts({ ...own, te_code: null }, { ...bsi, te_code: "AB1,AB2,AB3,AB4" })).toEqual([]);
  });

  it("requires the identical code", () => {
    expect(alts({ ...own, te_code: "AB1" }, { ...bsi, te_code: "AB1" })).toHaveLength(1);
    expect(alts({ ...own, te_code: "AB1" }, { ...bsi, te_code: "AB" })).toEqual([]);
    expect(alts({ ...own, te_code: "BX" }, { ...bsi, te_code: "BX" })).toEqual([]);
  });

  it("neither recommends nor compares discontinued products", () => {
    expect(alts(own, { ...bsi, orange_book_discontinued: true })).toEqual([]);
    expect(alts({ ...own, orange_book_discontinued: true }, bsi)).toEqual([]);
    expect(alts(own, { ...bsi, orange_book_discontinued: false })).toHaveLength(1);
  });

  it("rejects a product when any one of its sites is flagged or undisclosed", () => {
    const clean = site({ fei: "a", tier: "bsi_certified" });
    for (const tier of ["epa_flagged", "hotspot_undisclosed", "undisclosed"] as const) {
      expect(alts(own, { ...bsi, factories: [clean, site({ fei: "b", tier })] })).toEqual([]);
    }
    const flagged = site({ fei: "b", tier: "company_disclosed", epa_violation_flag: true });
    expect(alts(own, { ...bsi, factories: [clean, flagged] })).toEqual([]);
    expect(alts(own, { ...bsi, factories: [] })).toEqual([]);
    const hotspot = site({ fei: "b", tier: "company_disclosed", hotspot_id: "x" });
    expect(alts(own, { ...bsi, factories: [clean, hotspot] })).toEqual([]);
  });

  it("requires every site to beat the original, not just the best one", () => {
    const company = drug({ ndc: "7777-7777", best_tier: "company_disclosed" });
    const mixed = { ...bsi, factories: [site({ fei: "a", tier: "bsi_certified" }), site({ fei: "b", tier: "company_disclosed" })] };
    expect(alts(company, mixed)).toEqual([]);
    expect(alts(company, bsi)).toHaveLength(1);
  });

  it("says why nothing was offered", () => {
    expect(noAlternativeReason({ ...own, strength: null })).toMatch(/strength or form is missing/);
    expect(noAlternativeReason({ ...own, te_code: null })).toMatch(/no FDA equivalence rating/);
    expect(noAlternativeReason({ ...own, te_code: null, orange_book_discontinued: true })).toMatch(/discontinued/);
    expect(noAlternativeReason(own)).toMatch(/more fully documented/);
  });

  it("reports when only some of the alternative's sites hold its tier", () => {
    const mixed = { ...bsi, factories: [site({ fei: "a", tier: "bsi_certified" }), site({ fei: "b", tier: "company_disclosed" })] };
    expect(alts(own, mixed)[0]!.allSites).toBe(false);
    expect(alts(own, bsi)[0]!.allSites).toBe(true);
  });
});

describe("more-documented options and supply", () => {
  const status = (d: Drug, ...others: Drug[]) => supplyStatus(d, buildEquivalenceIndex([d, ...others]));

  it("describes options by documentation, never cleanliness", () => {
    expect(OPTIONS_LABEL).toBe("More-documented AB/AP-rated options");
    expect(DOCUMENTATION_NOTE).toMatch(/not proof of lower emissions/);
    expect(DOCUMENTATION_NOTE).toMatch(/not a clinical switching recommendation/);
  });

  it("escalates evidence instead of implying a switch when nothing is more documented", () => {
    const silent = drug({ ndc: "4444-4444", best_tier: "undisclosed" });
    expect(PRESERVE_SUPPLY).toBe("Preserve supply — escalate evidence at contract renewal");
    expect(status(own, bsi)).toBe("has_option");
    expect(supplyReason(own, "has_option")).toBeNull();
    expect(status(own, silent)).toBe("no_documented_option");
    expect(status(own)).toBe("only_product");
    expect(status(own, { ...silent, labeler: own.labeler })).toBe("only_product");
    expect(supplyReason(own, "only_product")).toMatch(/sole-source or scarce/);
  });

  it("does not count another label on the same application as another source", () => {
    const shared = { ...own, anda: "ANDA-065523" };
    const label = (n: number) => drug({ ndc: `900${n}-0001`, best_tier: "undisclosed", anda: "ANDA-065523" });
    const index = buildEquivalenceIndex([shared, label(1), label(2), label(3)]);
    expect(supplyStatus(shared, index)).toBe("only_product");
    expect(sharedApplicationText(shared, index)).toBe("4 labelers share ANDA-065523 — multiple labels, one FDA application");
    expect(supplyReason(shared, "only_product", undefined, index)).toMatch(/4 labelers share ANDA-065523\. Another label is not another source/);
    // The pipeline's count wins over ours. One labeler, or no number at all, says nothing.
    expect(sharedApplicationText({ ...shared, shared_anda_labeler_count: 7 }, index)).toMatch(/^7 labelers/);
    expect(sharedApplicationText({ ...shared, shared_anda_labeler_count: 1 }, index)).toBeNull();
    expect(sharedApplicationText({ ...own, anda: null }, index)).toBeNull();
  });

  it("asks for the checks that a code does not settle", () => {
    expect(changeChecks({ ...own, route: "ORAL" }).join(" ")).toMatch(/active drug shortages.*AB rating does not guarantee identical inactive ingredients.*excipients, sweeteners, dyes and allergens/);
    const injected = changeChecks({ ...own, te_code: "AP", route: "INTRAVENOUS" }).join(" ");
    expect(injected).toMatch(/active drug shortages.*vial size, concentration, diluent, premix or powder, and IV compatibility/);
    expect(injected).not.toContain("sweeteners");
  });

  it("does not call a product sole-source when it cannot be compared", () => {
    expect(status({ ...own, te_code: null })).toBe("not_comparable");
    expect(status({ ...own, strength: null })).toBe("not_comparable");
    expect(supplyReason({ ...own, te_code: null }, "not_comparable")).not.toMatch(/sole-source/);
  });
});

it("normalises strength spelling without merging different strengths", () => {
  expect(normaliseStrength("500 mg/1")).toBe(normaliseStrength("500MG"));
  expect(normaliseStrength("1,000 mg")).toBe("1000mg");
  expect(normaliseStrength("250 mg/10mL")).toBe("250mg/10ml");
  expect(normaliseStrength("250 mg/1mL")).not.toBe("250mg");
});

it("flags products a site's BSI certificate does not name", () => {
  const factories = {
    "f-2222-2222": {
      bsi_amr: { certified: true, scope: "Covers amoxicillin / clavulanic acid", source_url: "", verified_at: "" },
      evidence: [],
    } as unknown as Factory,
  };
  expect(outsideBsiScope(bsi, factories)).toBe(false);
  expect(outsideBsiScope({ ...bsi, generic_name: "ceftriaxone sodium" }, factories)).toBe(true);
  expect(outsideBsiScope({ ...bsi, generic_name: "ceftriaxone sodium" }, null)).toBe(false);
});

describe("route and salt controls", () => {
  const pair = (a: Partial<Drug>, b: Partial<Drug>) => alts({ ...own, ...a }, { ...bsi, ...b }).length;

  it("matches only the same route, however it is spaced or cased", () => {
    expect(pair({ route: "ORAL" }, { route: "ORAL" })).toBe(1);
    expect(pair({ route: "Oral " }, { route: "ORAL" })).toBe(1);
    expect(pair({ route: "INTRAVENOUS" }, { route: "INTRAMUSCULAR, INTRAVENOUS" })).toBe(0);
    expect(pair({ route: "OPHTHALMIC" }, { route: "AURICULAR (OTIC)" })).toBe(0);
  });

  it("falls back for older data that never recorded a route, but not for a route FDA leaves out", () => {
    expect(pair({}, {})).toBe(1);
    expect(pair({ route: "ORAL" }, {})).toBe(0);
    expect(pair({ route: null }, { route: null })).toBe(0);
    expect(noAlternativeReason({ ...own, route: null })).toMatch(/route of administration is missing/);
  });

  it("never treats a different salt or ester as equivalent", () => {
    for (const [a, b] of [
      ["cefuroxime axetil", "cefuroxime sodium"], ["metoprolol tartrate", "metoprolol succinate"], ["doxycycline hyclate", "doxycycline monohydrate"],
      ["penicillin v potassium", "penicillin g potassium"], ["erythromycin ethylsuccinate", "erythromycin stearate"],
    ] as const) {
      expect(pair({ generic_name: a, route: "ORAL" }, { generic_name: b, route: "ORAL" }), `${a} / ${b}`).toBe(0);
      expect(pair({ generic_name: a, route: "ORAL" }, { generic_name: a, route: "ORAL" }), a).toBe(1);
    }
  });
});

describe("options overlap", () => {
  const kundl = [site({ fei: "3002806523", tier: "company_disclosed" })];
  const option = (ndc: string, anda: string | null, factories = kundl) => ({ drug: drug({ ndc, best_tier: "company_disclosed", anda, factories }), allSites: true });
  const elsewhere = [site({ fei: "2", tier: "company_disclosed" })];

  it("warns when every option rests on one application or one site, as with the two cefdinir labels", () => {
    const o = optionsOverlap([option("0781-2176", "ANDA-065330"), option("63187-989", "ANDA065330")]);
    expect(o).toEqual({ options: 2, andas: 1, withoutAnda: 0, sites: 1, concentrated: true });
    expect(overlapSummary(o)).toBe("2 labeled options across 1 ANDA and 1 linked establishment");
    expect(OVERLAP_NOTICE).toMatch(/Confirm independent manufacturing capacity/);
    expect(optionsOverlap([option("1", "A1"), option("2", "A1", elsewhere)]).concentrated).toBe(true);
    expect(optionsOverlap([option("1", "A1"), option("2", "A2")]).concentrated).toBe(true);
  });

  it("stays quiet when both differ, for a single option, and when a number is unknown", () => {
    expect(optionsOverlap([option("1", "A1"), option("2", "A2", elsewhere)]).concentrated).toBe(false);
    expect(optionsOverlap([option("1", "A1")]).concentrated).toBe(false);
    const unknown = optionsOverlap([option("1", "A1"), option("2", null, elsewhere)]);
    expect(unknown.concentrated).toBe(false);
    expect(overlapSummary(unknown)).toContain("1 option has no application number on record");
  });
});

describe("Orange Book groups and regulators' orders", () => {
  const group = "AMOXICILLIN|CAPSULE;ORAL|500MG|AB";

  it("groups by the Orange Book where the build records it, whatever the names say", () => {
    const named = { ...bsi, generic_name: "amoxicillin trihydrate", dosage_form: "CAPSULE, GELATIN COATED" };
    expect(alts({ ...own, ob_group_id: group }, { ...named, ob_group_id: group })).toHaveLength(1);
    expect(alts({ ...own, ob_group_id: group }, { ...bsi, ob_group_id: "other" })).toEqual([]);
    // Without the field on either side this is an older build, so the names decide.
    expect(alts(own, bsi)).toHaveLength(1);
    expect(alts(own, named)).toEqual([]);
  });

  it("does not fall back to names where the Orange Book gives no group", () => {
    expect(alts({ ...own, ob_group_id: null }, { ...bsi, ob_group_id: null })).toEqual([]);
    expect(alts({ ...own, ob_group_id: group }, bsi)).toEqual([]);
    expect(supplyStatus({ ...own, ob_group_id: null }, buildEquivalenceIndex([own, bsi]))).toBe("not_comparable");
    expect(noAlternativeReason({ ...own, ob_group_id: null })).toMatch(/no equivalence group/);
  });

  it("leaves out a product with an ordered site once the factory records say so", () => {
    const fei = bsi.factories[0]!.fei;
    const factories = (regulatory_orders: unknown[] | undefined) => ({ [fei]: { fei, regulatory_orders } }) as unknown as Record<string, Factory>;
    const found = (f: Record<string, Factory> | null, d = own) => findAlternatives(d, buildEquivalenceIndex([d, bsi], f)).length;
    expect(found(factories([{ case_id: "O.A. 1" }]))).toBe(0);
    expect(found(factories([]))).toBe(1);
    expect(found(factories(undefined))).toBe(1);
    // Before they load, the pipeline's own list keeps a barred product off the screen.
    expect(found(null, { ...own, more_documented_alternatives: [] })).toBe(0);
    expect(found(null, { ...own, more_documented_alternatives: [bsi.ndc] })).toBe(1);
  });
});
