import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChangeChecks, SharedApplicationBadge } from "@/components/Evidence";
import { applicationOf, findAlternatives, isInjectable, ratingOf, routeKinds, sharedLabelers, supplyStatus } from "../alternatives";
import { validateDataset, type DatasetName } from "../datasets";
import { matchName } from "../drugNames";
import { auditFormulary, parseFormulary } from "../formulary";
import { indexesFor } from "../indexes";
import { stripPackSize } from "../packSize";
import { searchDrugs } from "../search";
import type { Drug } from "../types";
import { drug, site } from "./fixtures";

const read = <K extends DatasetName>(n: K) => validateDataset(n, JSON.parse(readFileSync(`public/data/${n}.json`, "utf8")));
const drugs = read("search_index");
const factories = read("factories");
const index = indexesFor(drugs, factories);
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

describe("hospital injectables", () => {
  const HOSPITAL = ["vancomycin", "piperacillin", "meropenem", "cefepime", "ceftriaxone", "cefazolin"];

  it.each(HOSPITAL)("compares AP-rated %s, instead of leaving it out", (name) => {
    const rated = drugs.filter((d) => d.generic_name.includes(name) && ratingOf(d) === "AP" && d.ob_group_id);
    expect(rated.length).toBeGreaterThan(0);
    for (const d of rated) expect(supplyStatus(d, index.equivalents), d.ndc).not.toBe("not_comparable");
  });

  it("offers AP-rated options for some of them, and for none on the same application, another route or an unconfirmed site", () => {
    let offered = 0;
    for (const d of drugs) {
      for (const { drug: o } of findAlternatives(d, index.equivalents)) {
        if (ratingOf(d) === "AP") offered++;
        expect(ratingOf(o)).toBe(ratingOf(d));
        expect(applicationOf(d) !== null && applicationOf(d) === applicationOf(o), `${d.ndc} ${o.ndc} share an application`).toBe(false);
        const [a, b] = [routeKinds(d.route), routeKinds(o.route)];
        expect(a.size > 0 && b.size > 0 && ![...a].some((r) => b.has(r)), `${d.ndc} ${o.ndc} cross routes`).toBe(false);
        expect(o.factories.filter((f) => f.unconfirmed_address_match)).toEqual([]);
      }
    }
    expect(offered).toBeGreaterThan(0);
    expect(HOSPITAL.filter((name) => drugs.some((d) => d.generic_name.includes(name) && ratingOf(d) === "AP" && findAlternatives(d, index.equivalents).length > 0)).length).toBeGreaterThan(1);
  });

  it("marks the four labels of piperacillin-tazobactam ANDA-065523 as one application", () => {
    const one = drugs.find((d) => d.anda === "ANDA-065523")!;
    expect(sharedLabelers(one, index.equivalents)).toBeGreaterThan(1);
    const html = text(renderToStaticMarkup(createElement(SharedApplicationBadge, { drug: one, index: index.equivalents })));
    expect(html).toMatch(/\d+ labelers share ANDA-065523 — multiple labels, one FDA application/);
    const [row] = auditFormulary(parseFormulary(one.ndc, index), index);
    expect(row!.sharedLabelers).toBe(sharedLabelers(one, index.equivalents));
    expect(renderToStaticMarkup(createElement(SharedApplicationBadge, { drug: { ...one, shared_anda_labeler_count: 1 }, index: null }))).toBe("");
  });

  it("puts the right checks beside the options, with the notes the build carries", () => {
    const meta = { supply_note: "Supply note from the build.", clinical_notice: "Clinical notice from the build." };
    const show = (d: Drug, m: typeof meta | null = meta) => text(renderToStaticMarkup(createElement(ChangeChecks, { drug: d, meta: m })));
    const vial = drug({ ndc: "1111-1111", best_tier: "undisclosed", te_code: "AP", route: "INTRAVENOUS" });
    const suspension = drug({ ndc: "2222-2222", best_tier: "undisclosed", te_code: "AB", route: "ORAL", dosage_form: "POWDER, FOR SUSPENSION" });
    for (const d of [vial, suspension]) for (const s of [...Object.values(meta), "active drug shortages", "FDA drug shortages"]) expect(show(d)).toContain(s);
    expect(show(vial)).toContain("vial size, concentration, diluent, premix or powder, and IV compatibility");
    expect(show(suspension)).toContain("excipients, sweeteners, dyes and allergens");
    // A build without the notes still warns.
    expect(show(vial, null)).toMatch(/does not establish sole sourcing.*Consult a clinician or pharmacist/);
    expect(read("meta").supply_note).toBeTruthy();
    expect(read("meta").clinical_notice).toBeTruthy();
    expect(isInjectable(suspension)).toBe(false);
  });
});

describe("drug names as hospital systems write them", () => {
  const find = (q: string) => matchName(q, index.names).drugs;
  const injected = (d: Drug) => routeKinds(d.route).has("PARENTERAL");

  it("reads a piggyback of piperacillin-tazobactam by the sum of its parts", () => {
    for (const q of ["piperacillin-tazobactam 3.375 g IVPB", "PIPERACILLIN/TAZOBACTAM 3.375 GM IVPB 10", "pip-tazo 3.375 GM VL", "ZOSYN 3.375 GM/50ML GALAXY 24"]) {
      const found = find(q);
      expect(found.length, q).toBeGreaterThan(0);
      for (const d of found) {
        expect(d.generic_name).toMatch(/piperacillin/);
        expect(d.strength).toMatch(/(?:^| )3 g/);
        expect(injected(d)).toBe(true);
      }
    }
  });

  it("reads CEFAZOLIN SOD 1GM VL 25 as the 1 g vial, not a strength of 25", () => {
    const found = find("CEFAZOLIN SOD 1GM VL 25");
    expect(found.length).toBeGreaterThan(0);
    for (const d of found) expect([d.generic_name, /^1 g/.test(d.strength!), injected(d)]).toEqual([expect.stringMatching(/cefazolin/), true, true]);
  });

  it("reads VANCOMYCIN HCL 1GM/200ML GALAXY as the premixed bag", () => {
    const found = find("VANCOMYCIN HCL 1GM/200ML GALAXY");
    expect(found.length).toBeGreaterThan(0);
    for (const d of found) expect([d.generic_name, d.strength]).toEqual([expect.stringMatching(/vancomycin/), "1 g/200mL"]);
  });

  it.each([
    "CEFTRIAXONE SOD 1 GM ADD-VANTAGE 10", "MEROPENEM 500 MG VL 10", "LEVOFLOXACIN 750MG/150ML PREMIX 24", "AMPICILLIN SOD 2 GM IV 10", "GENTAMICIN 80MG/2ML VL 25", "vancomycin 1 gm minibag",
    "CEFAZOLIN 2GM/100ML GALAXY 24", "CEFEPIME HCL 2GM VIAL 10", "PENICILLIN G POT 5 MU VL 10",
  ])("matches %s, in the name matcher and in the search box", (q) => {
    expect(find(q).length).toBeGreaterThan(0);
    expect(find(q).every(injected)).toBe(true);
    expect(searchDrugs(index.search, q).length).toBeGreaterThan(0);
  });

  it("keeps routes apart when the order names one", () => {
    expect(find("levofloxacin 500 mg IVPB").every(injected)).toBe(true);
    const oral = find("levofloxacin 500 mg PO");
    expect(oral.length).toBeGreaterThan(0);
    expect(oral.some(injected)).toBe(false);
    const tablets = indexesFor([drug({ ndc: "1111-1111", best_tier: "undisclosed", route: "ORAL", dosage_form: "TABLET" })]);
    expect(matchName("amoxicillin 500 mg IVPB", tablets.names)).toEqual({ drugs: [], reason: "Drug found, but not for that route." });
  });

  it("never strips a strength", () => {
    for (const [q, plain] of [["CEFAZOLIN SOD 1GM VL 25", "CEFAZOLIN sodium 1GM vial"], ["gentamicin 40 mg/mL VL", "gentamicin 40 mg/mL vial"], ["amoxicillin 500 iv 10", "amoxicillin 500 iv 10"]] as const) expect(stripPackSize(q)).toBe(plain);
    expect(find("cefazolin 25 mg VL 25")).toEqual([]);
  });
});

it("does not lend an unconfirmed site's flags to a product", () => {
  const f = site({ fei: "1", tier: "undisclosed", unconfirmed_address_match: true });
  const d = drug({ ndc: "1111-1111", best_tier: "undisclosed", factories: [f] });
  const map = { "1": { fei: "1", evidence: [], bsi_amr: null, epa_echo: null, regulatory_orders: [{ case_id: "X", authority: "", order_date: "", finding_summary: "" }] } } as never;
  const ix = indexesFor([d], map);
  expect(auditFormulary(parseFormulary("1111-1111", ix), ix)[0]!.supply).toBe("only_product");
});
