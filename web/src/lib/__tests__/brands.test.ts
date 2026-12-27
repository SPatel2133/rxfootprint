import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResultRow } from "@/components/DrugLookup";
import { BRAND_FORMULATIONS } from "../brandFormulations";
import {
  BRAND_DISPLAY, brandBreakdown, brandHint, brandMatchRelation, brandMatchTag, BRANDS, brandSummary, commonBrandNames, drugBrandHint, matchedBrandQuery, NO_SWITCH_NOTE, OTC_AVAILABLE_BRANDS, ownBrandName,
  RELATED_NAME_NOTE, relatedBrands, routeText,
} from "../brands";
import { displayStrength, formAgrees, formKind, routeSet, sameStrength, strengthList, strengthPart, substances } from "../brandTerms";
import { validateDataset } from "../datasets";
import { decodeEveryday, validateEverydayPayload } from "../everyday";
import { buildNameIndex, matchName } from "../drugNames";
import { buildSearch, searchDrugs, suggestQueries } from "../search";
import type { Drug } from "../types";
import { drug } from "./fixtures";

const read = (n: string): unknown => JSON.parse(readFileSync(`public/data/${n}.json`, "utf8"));
const factories = validateDataset("factories", read("factories"));
const catalog = [...validateDataset("search_index", read("search_index")), ...decodeEveryday(validateEverydayPayload(read("everyday")), factories)];
const index = buildSearch(catalog);
const search = (q: string) => searchDrugs(index, q);

const tablet = { route: "ORAL", dosageForm: "TABLET" };
const vial = { route: "INTRAVENOUS", dosageForm: "INJECTION, SOLUTION" };
const rx = (o: Partial<Drug>): Drug => drug({ ndc: "1-1", best_tier: "undisclosed", is_antibiotic: false, dosage_form: "TABLET", route: "ORAL", strength: "10 mg", ...o });
const match = (q: string) => matchedBrandQuery(q)!;

describe("a related brand name", () => {
  it("is given when substance, salt, route, form and strength are all on record", () => {
    expect(commonBrandNames("atorvastatin calcium", tablet)).toEqual(["Lipitor"]);
    expect(commonBrandNames("sertraline hydrochloride", tablet)).toEqual(["Zoloft"]);
    expect(brandHint("atorvastatin calcium", tablet)).toBe("Related brand name: Lipitor");
    expect(brandHint("levothyroxine sodium", tablet)).toMatch(/^Related brand names: \w+, \w+$/);
  });

  it("is never given for a vein by the name of a tablet, or the other way round", () => {
    const [ibuprofen, acetaminophen] = ["IBUPROFEN|SOLUTION;INTRAVENOUS|800MG/8ML (100MG/ML)|", "ACETAMINOPHEN|SOLUTION;INTRAVENOUS|1GM/100ML (10MG/ML)|AP1"];
    expect(commonBrandNames("acetaminophen", { ...tablet, strength: "500 mg" })).toEqual(["Tylenol"]);
    expect(commonBrandNames("ibuprofen", { ...tablet, strength: "200 mg", obGroupId: "IBUPROFEN|TABLET;ORAL|200MG|" })).toEqual(["Advil", "Motrin"]);
    expect(commonBrandNames("ibuprofen", { ...vial, obGroupId: ibuprofen })).toEqual(["Caldolor"]);
    // Ofirmev is discontinued and no longer listed, so nothing in use supports it. And a vial is never Tylenol.
    expect(commonBrandNames("acetaminophen", { ...vial, obGroupId: acetaminophen })).toEqual([]);
    expect(commonBrandNames("acetaminophen", vial)).toEqual([]);
    const ivs = catalog.filter((d) => /^acetaminophen$/i.test(d.generic_name));
    expect(ivs.length).toBeGreaterThan(10);
    expect(ivs.every((d) => d.route === "INTRAVENOUS" && relatedBrands(d).length === 0)).toBe(true);
  });

  it.each([
    ["metoprolol tartrate", { route: "ORAL", dosageForm: "TABLET, EXTENDED RELEASE" }, []],
    ["metoprolol succinate", { route: "ORAL", dosageForm: "TABLET, EXTENDED RELEASE" }, ["Toprol-XL"]],
    ["metoprolol tartrate", tablet, ["Lopressor"]],
    ["metoprolol succinate", tablet, []],
    ["diclofenac sodium", { route: "TOPICAL", dosageForm: "GEL" }, ["Voltaren"]],
    ["diclofenac potassium", { route: "TOPICAL", dosageForm: "GEL" }, []],
    ["diclofenac epolamine", { route: "TOPICAL", dosageForm: "GEL" }, []],
    ["fluticasone propionate", { route: "NASAL", dosageForm: "SPRAY, METERED" }, ["Flonase"]],
    ["fluticasone furoate", { route: "NASAL", dosageForm: "SPRAY, METERED" }, ["Flonase Sensimist"]],
    ["fluticasone propionate", { route: "RESPIRATORY (INHALATION)", dosageForm: "AEROSOL, METERED" }, ["Flovent"]],
    ["fluticasone furoate", { route: "RESPIRATORY (INHALATION)", dosageForm: "POWDER" }, []],
    ["doxycycline monohydrate", { route: "ORAL", dosageForm: "TABLET, DELAYED RELEASE" }, []],
    ["doxycycline hyclate", { route: "ORAL", dosageForm: "TABLET, DELAYED RELEASE" }, ["Doryx"]],
    // Vistaril and Atarax are off the market, so neither salt has a name in use, whichever way round.
    ["hydroxyzine hydrochloride", tablet, []],
    ["hydroxyzine pamoate", { route: "ORAL", dosageForm: "CAPSULE" }, []],
  ])("keeps salts, esters, hydrates and forms apart: %s %j", (name, options, names) => {
    expect(commonBrandNames(name, options)).toEqual(names);
  });

  it("takes a missing salt as a missing fact, not as a match", () => {
    for (const [name, options] of [["metoprolol", tablet], ["fluticasone", { route: "NASAL", dosageForm: "SPRAY, METERED" }], ["sertraline", tablet], ["atorvastatin", tablet], ["ibuprofen", tablet], ["oxycodone and acetaminophen", tablet]] as const) {
      expect(commonBrandNames(name, options), name).toEqual([]);
    }
    // The product's own Orange Book entry can supply it. One that names another substance settles nothing.
    expect(commonBrandNames("sertraline", { ...tablet, strength: "50 mg", obGroupId: "SERTRALINE HYDROCHLORIDE|TABLET;ORAL|EQ 50MG BASE|AB" })).toEqual(["Zoloft"]);
    expect(commonBrandNames("sertraline", { ...tablet, strength: "50 mg", obGroupId: "FLUOXETINE HYDROCHLORIDE|TABLET;ORAL|EQ 50MG BASE|AB" })).toEqual([]);
    // Nor can it overrule a salt that the listing itself names.
    expect(commonBrandNames("metoprolol tartrate", { route: "ORAL", dosageForm: "TABLET, EXTENDED RELEASE", obGroupId: "METOPROLOL SUCCINATE|TABLET, EXTENDED RELEASE;ORAL|EQ 50MG TARTRATE|AB" })).toEqual([]);
  });

  it("is left out when the route or the form is missing or vague", () => {
    for (const o of [{}, { route: null, dosageForm: "TABLET" }, { route: "ORAL", dosageForm: null }, { route: "", dosageForm: "" }, { route: "ORAL", dosageForm: "KIT" }, { route: "PARENTERAL", dosageForm: "INJECTION" }, { route: "ORAL, TOPICAL", dosageForm: "TABLET" }]) {
      expect(commonBrandNames("atorvastatin calcium", o), JSON.stringify(o)).toEqual([]);
    }
  });

  it("does not cross from one release or strength to another", () => {
    expect(commonBrandNames("venlafaxine hydrochloride", { route: "ORAL", dosageForm: "CAPSULE, EXTENDED RELEASE" })).toEqual(["Effexor XR"]);
    expect(commonBrandNames("venlafaxine hydrochloride", { route: "ORAL", dosageForm: "TABLET, EXTENDED RELEASE" })).toEqual([]);
    expect(commonBrandNames("acetaminophen", { ...tablet, strength: "325 mg" })).toEqual(["Tylenol"]);
    expect(commonBrandNames("acetaminophen", { ...tablet, strength: "750 mg" })).toEqual([]);
    // Prescription ibuprofen comes in strengths that neither brand has today.
    expect(commonBrandNames("ibuprofen", { ...tablet, strength: "800 mg", obGroupId: "IBUPROFEN|TABLET;ORAL|800MG|AB" })).toEqual([]);
    // A strength that FDA leaves out is not a strength that fits.
    expect(commonBrandNames("acetaminophen", { ...tablet, strength: null })).toEqual([]);
    // FDA gives designs that do not match each other their own numbers.
    const er = { route: "ORAL", dosageForm: "CAPSULE, EXTENDED RELEASE", strength: "120 mg" };
    expect(commonBrandNames("diltiazem hydrochloride", { ...er, obGroupId: "DILTIAZEM HYDROCHLORIDE|CAPSULE, EXTENDED RELEASE;ORAL|120MG|AB9" })).toEqual([]);
  });

  it("names a combination by the whole combination, with each strength on its own ingredient", () => {
    const entry = "ACETAMINOPHEN; OXYCODONE HYDROCHLORIDE|TABLET;ORAL|325MG;5MG|AA";
    const name = "oxycodone hydrochloride and acetaminophen";
    for (const strength of ["5 mg + 325 mg", "325 mg + 5 mg"]) expect(commonBrandNames(name, { ...tablet, strength, obGroupId: entry }), strength).toEqual(["Percocet"]);
    expect(commonBrandNames("oxycodone and acetaminophen", { ...tablet, strength: "5 mg + 325 mg", obGroupId: entry })).toEqual(["Percocet"]);
    // No entry to say which amount is which, an entry that disagrees, and one that holds a single ingredient.
    expect(commonBrandNames(name, { ...tablet, strength: "5 mg + 325 mg" })).toEqual([]);
    expect(commonBrandNames(name, { ...tablet, strength: "10 mg + 325 mg", obGroupId: entry })).toEqual([]);
    expect(commonBrandNames(name, { ...tablet, strength: "5 mg", obGroupId: entry })).toEqual([]);
    for (const n of ["acetaminophen and codeine phosphate", "ibuprofen and famotidine", "ibuprofen famotidine", "acetaminophen, caffeine"]) expect(commonBrandNames(n, tablet), n).toEqual([]);
    expect(commonBrandNames("dextroamphetamine saccharate, amphetamine aspartate monohydrate, dextroamphetamine sulfate, and amphetamine sulfate", { route: "ORAL", dosageForm: "CAPSULE, EXTENDED RELEASE" })).toEqual(["Adderall XR"]);
    for (const n of ["amphetamine sulfate", "dextroamphetamine sulfate"]) expect(commonBrandNames(n, tablet), n).not.toContain("Adderall");
    // In the whole catalog no combination borrows the name of one of its parts.
    const singles = /\b(Tylenol|Advil|Motrin|Lipitor|Norvasc|Diovan|Flonase|Glucophage|OxyContin|Roxicodone)\b/;
    for (const d of catalog) if (substances(d.generic_name).length > 1) expect(relatedBrands(d).join(), d.generic_name).not.toMatch(singles);
  });

  it("leaves out names already on the listing, and has none for a listing with its own brand", () => {
    expect(commonBrandNames("semaglutide", { route: "SUBCUTANEOUS", dosageForm: "INJECTION, SOLUTION" })).toEqual(["Ozempic", "Wegovy"]);
    expect(commonBrandNames("semaglutide", { route: "SUBCUTANEOUS", dosageForm: "INJECTION, SOLUTION", skip: "WEGOVY" })).toEqual(["Ozempic"]);
    // FDA now lists oral Ozempic and oral Wegovy too, so no route belongs to one name.
    expect(commonBrandNames("semaglutide", { ...tablet, max: 5 })).toEqual(["Ozempic", "Wegovy", "Rybelsus"]);
    const pens = catalog.filter((d) => /semaglutide/i.test(d.generic_name));
    expect(pens.length).toBe(10);
    for (const d of pens) expect(drugBrandHint(d), d.ndc).toBeNull();
  });

  it("has a formulation on file behind every hint in the catalog", () => {
    let hinted = 0;
    for (const d of catalog) {
      for (const name of relatedBrands(d)) {
        hinted++;
        const key = Object.keys(BRAND_DISPLAY).find((k) => name.startsWith(BRAND_DISPLAY[k]!))!;
        expect(BRAND_FORMULATIONS[key]!.some((f) => !f[5].includes("d") && f[3] === formKind(d.dosage_form, routeSet(d.route))), `${d.ndc} ${name}`).toBe(true);
        expect(ownBrandName(d), d.ndc).toBeNull();
      }
    }
    expect(hinted).toBeGreaterThan(5000);
  });

  it("reads like a related name and never like a claim", () => {
    for (const t of [RELATED_NAME_NOTE, NO_SWITCH_NOTE, brandHint("atorvastatin calcium", tablet)!]) expect(t).not.toMatch(/\b(alternative|equivalent|generic for|same as|also known as)\b/i);
    expect(RELATED_NAME_NOTE).toContain("not sold under it");
    expect(RELATED_NAME_NOTE).toContain("Do not switch");
  });
});

describe("strengths", () => {
  it("keep their denominator, whatever it is", () => {
    expect(strengthPart("10 mg")).toEqual({ amount: "10mg", per: "" });
    expect(strengthPart("10 mg/1")).toEqual({ amount: "10mg", per: "" }); // FDA's way to write one tablet
    expect(strengthPart("10 mg/mL")).toEqual({ amount: "10mg", per: "/1ml" });
    expect(strengthPart("250 mg/5mL")).toEqual({ amount: "250mg", per: "/5ml" });
    expect(strengthPart(".1 mg/24h")).toEqual({ amount: "0.1mg", per: "/24h" });
    expect(strengthPart("1 g/1.5g")).toEqual({ amount: "1000mg", per: "/1.5g" });
    for (const bad of ["", "mg", "10", "10 mg/", "10 meq", "5 %", "x mg", "1e3 mg"]) expect(strengthPart(bad), bad).toBeNull();
    expect(strengthList("5 mg + ?")).toBeNull();
  });

  it("are one strength only where that can be shown", () => {
    const same = (a: string, b: string, kind: string) => sameStrength(strengthList(a)![0]!, strengthList(b)![0]!, kind);
    expect(same("500 ug", ".5 mg", "tablet")).toBe(true);
    expect(same("250 mg/5mL", "50 mg/mL", "liquid")).toBe(true);
    // 10 mg in a tablet is not 10 mg in each mL, in any form.
    for (const kind of ["tablet", "liquid", "injection"]) expect(same("10 mg", "10 mg/mL", kind)).toBe(false);
    expect(same("10 mg/mL", "20 mg/mL", "liquid")).toBe(false);
    expect(same("100 mg/5mL", "200 mg/10mL", "liquid")).toBe(false);
    // In a vial or a pen the volume is part of the product.
    expect(same("1000 mg/100mL", "10 mg/mL", "injection")).toBe(false);
    expect(same("100 [iU]/mL", "100 U/mL", "injection")).toBe(false);
  });

  it("decide a hint as they are printed", () => {
    const drink = { route: "ORAL", dosageForm: "SUSPENSION" };
    expect(commonBrandNames("acetaminophen", { ...drink, strength: "160 mg/5mL" })).toEqual(["Tylenol"]);
    expect(commonBrandNames("acetaminophen", { ...drink, strength: "160 mg" })).toEqual([]);
    expect(commonBrandNames("acetaminophen", { ...drink, strength: "120 mg/5mL" })).toEqual([]);
    expect(commonBrandNames("acetaminophen", { ...tablet, strength: "500 mg/mL" })).toEqual([]);
  });

  it("are shown the way FDA prints them, and never changed in the data", () => {
    expect(displayStrength(".68 mg/mL")).toBe("0.68 mg/mL");
    expect(displayStrength("1 mg/.5mL")).toBe("1 mg/0.5mL");
    expect(displayStrength("50 ug")).toBe("50 mcg");
    expect(displayStrength("100 ug/mL + .25 mg/mL")).toBe("100 mcg/mL + 0.25 mg/mL");
    expect(displayStrength("10.5 mg")).toBe("10.5 mg");
    expect(displayStrength(null)).toBe("");
    expect(catalog.some((d) => d.strength === ".68 mg/mL")).toBe(true);
  });
});

describe("a search by brand", () => {
  it("knows one brand at a time, by its proper spelling", () => {
    expect(match("tylenol")).toMatchObject({ key: "tylenol", brand: "Tylenol", ingredients: ["acetaminophen"], otcCommon: true });
    expect(match("Lipitor 20 mg tablet")).toMatchObject({ key: "lipitor", otcCommon: false, expectedRoutes: ["oral"] });
    expect(match("z-pak").brand).toBe("Z-Pak");
    expect(match("MiraLAX").brand).toBe("MiraLAX");
    expect(match("adderall").ingredients).toEqual(["dextroamphetamine", "amphetamine"]);
    expect(match("ozempic").expectedRoutes).toEqual(["oral", "subcutaneous"]);
    for (const q of ["", "acetaminophen", "lipi", "advil tylenol", "constructor", "__proto__", "toString", "hasOwnProperty"]) expect(matchedBrandQuery(q), q).toBeNull();
    for (const b of OTC_AVAILABLE_BRANDS) expect(b in BRANDS, b).toBe(true);
    expect(Object.keys(BRAND_DISPLAY)).toEqual(Object.keys(BRANDS));
  });

  it("tells the brand itself from everything that shares its ingredient", () => {
    const relation = (q: string, o: Partial<Drug>) => brandMatchRelation(rx(o), match(q));
    const pen = { generic_name: "semaglutide", route: "SUBCUTANEOUS", dosage_form: "INJECTION, SOLUTION" };
    expect(relation("ozempic", { ...pen, brand_name: "Ozempic" })).toBe("exact_brand");
    expect(relation("ozempic", { ...pen, brand_name: "WEGOVY" })).toBe("different_brand");
    expect(relation("ozempic", { generic_name: "oral semaglutide", brand_name: "RYBELSUS" })).toBe("different_brand");
    expect(relation("tylenol", { generic_name: "acetaminophen", route: "INTRAVENOUS", dosage_form: "INJECTION, SOLUTION" })).toBe("ingredient_route_differs");
    expect(relation("lipitor", { generic_name: "atorvastatin calcium" })).toBe("ingredient_only");
    expect(relation("lipitor", { generic_name: "atorvastatin calcium", dosage_form: "SUSPENSION" })).toBe("ingredient_route_differs");
    expect(relation("tylenol", { generic_name: "hydrocodone bitartrate and acetaminophen" })).toBe("combination");
    expect(relation("tylenol", { generic_name: "acetaminophen and codeine phosphate", brand_name: "Tylenol with Codeine" })).toBe("combination");
    expect(relation("prilosec", { generic_name: "esomeprazole magnesium" })).toBeNull();
    expect(relation("zyrtec", { generic_name: "levocetirizine dihydrochloride" })).toBeNull();
    expect(relation("estrace", { generic_name: "norethindrone and ethinyl estradiol" })).toBeNull();
    expect(relation("adderall", { generic_name: "dextroamphetamine sulfate" })).toBeNull();
  });

  it("does not take a generic name in FDA's brand field for a brand", () => {
    const repeated = rx({ generic_name: "atorvastatin calcium", brand_name: "Atorvastatin Calcium", brand_or_product_name: "ATORVASTATIN CALCIUM" });
    expect(ownBrandName(repeated)).toBeNull();
    expect(brandMatchRelation(repeated, match("lipitor"))).toBe("ingredient_only");
    expect(ownBrandName(rx({ generic_name: "insulin glargine-yfgn", brand_name: "Insulin Glargine-yfgn" }))).toBeNull();
    expect(ownBrandName(rx({ generic_name: "semaglutide", brand_name: "WEGOVY" }))).toBe("WEGOVY");
    for (const q of ["lipitor", "zoloft", "advil", "tylenol"]) expect(search(q).filter((d) => brandMatchRelation(d, match(q)) === "exact_brand"), q).toEqual([]);
  });

  it("names the difference in words", () => {
    expect(brandMatchTag(rx({ generic_name: "acetaminophen", route: "INTRAVENOUS", dosage_form: "INJECTION, SOLUTION" }), match("tylenol"))).toBe("Contains acetaminophen · injection, not how FDA lists Tylenol");
    expect(brandMatchTag(rx({ generic_name: "atorvastatin calcium" }), match("lipitor"))).toBe("Contains atorvastatin · not sold as Lipitor");
    expect(brandMatchTag(rx({ generic_name: "atorvastatin" }), match("lipitor"))).toBe("Contains atorvastatin · not sold as Lipitor · salt or form not matched");
    expect(brandMatchTag(rx({ generic_name: "semaglutide", brand_name: "WEGOVY" }), match("ozempic"))).toBe("Different brand (WEGOVY)");
    expect(brandMatchTag(rx({ generic_name: "hydrocodone bitartrate and acetaminophen" }), match("tylenol"))).toBe("Combination containing acetaminophen");
  });

  it("adds up, and says so without a claim", () => {
    for (const q of ["tylenol", "advil", "lipitor", "ozempic", "flonase", "adderall", "augmentin", "prilosec", "zpak", "lantus"]) {
      const found = search(q);
      const b = brandBreakdown(found, match(q));
      expect(Object.values(b.counts).reduce((x, y) => x + y), q).toBe(found.length);
      const s = brandSummary(b, match(q));
      expect([s.lead, s.rest, s.otc].join(" "), q).not.toMatch(/\b(alternatives?|equivalents?|generic for|same as)\b/i);
    }
    const said = (q: string) => brandSummary(brandBreakdown(search(q), match(q)), match(q));
    expect(said("tylenol")).toEqual({
      lead: "None of these 394 products is Tylenol.",
      rest: "14 contain acetaminophen in another route or form (injection); 380 combine acetaminophen with other ingredients.",
      otc: "Tylenol is sold over the counter, which this index doesn’t cover.",
    });
    expect(said("ozempic").lead).toBe("3 of 10 products are sold as Ozempic.");
    expect(said("ozempic").rest).toBe("7 are sold under other brand names (Wegovy, Rybelsus).");
  });

  it("puts what fits the brand first: the brand, then its route and ester", () => {
    const flonase = search("flonase");
    expect(flonase.slice(0, 18).every((d) => d.route === "NASAL" && /propionate/i.test(d.generic_name))).toBe(true);
    expect(flonase.findIndex((d) => /furoate/i.test(d.generic_name))).toBeGreaterThan(17);
    expect(search("ozempic").slice(0, 3).every((d) => /ozempic/i.test(d.brand_name ?? ""))).toBe(true);
    expect(search("toprol")[0]!.generic_name).toMatch(/succinate/i);
    expect(search("adderall")[0]!.brand_name).toMatch(/adderall/i);
  });
});

describe("order and spelling", () => {
  it("lists a vial after what is swallowed, unless the search asks for one", () => {
    for (const q of ["ibuprofen", "ondansetron", "furosemide", "levetiracetam"]) {
      const same = search(q).filter((d) => !/,|\band\b/.test(d.generic_name));
      const vials = same.map((d) => /INTRAVENOUS|INTRAMUSCULAR/.test(d.route ?? ""));
      expect(vials.includes(false), q).toBe(true);
      expect(vials.lastIndexOf(false) < (vials.indexOf(true) + 1 || Infinity), q).toBe(true);
    }
    expect(search("ondansetron injection").every((d) => /INJECT/.test(d.dosage_form ?? ""))).toBe(true);
    // One ingredient before a mixture, although the mixture is a tablet.
    expect(search("acetaminophen")[0]!.generic_name).toBe("acetaminophen");
  });

  it("corrects a longer slip, and never to a company", () => {
    const first = (q: string) => suggestQueries(index, q)[0]?.query;
    expect(first("tynalol")).toBe("tylenol");
    expect(first("acetaminphin")).toBe("acetaminophen");
    expect(suggestQueries(index, "zzzzqqq")).toEqual([]);
    expect(search("allegra")).toEqual([]);
    expect(suggestQueries(index, "allegra")).toEqual([]);
    const labelers = new Set(catalog.map((d) => d.labeler.toLowerCase()));
    for (const q of ["allegr", "alergan", "alegis", "tevva"]) for (const s of suggestQueries(index, q)) expect(["allergan", "allegis", ...labelers], `${q} → ${s.query}`).not.toContain(s.query);
  });
});

describe("a row", () => {
  const row = (d: Drug, q?: string) => renderToStaticMarkup(createElement(ResultRow, { drug: d, factories: null, onOpen: () => {}, brandMatch: q ? match(q) : null })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  it("always says how the product is given, and what it is called", () => {
    expect(row(rx({ generic_name: "acetaminophen", route: "INTRAVENOUS", dosage_form: "INJECTION, SOLUTION", strength: "10 mg/mL" }))).toContain("10 mg/mL injection, solution · intravenous");
    expect(row(rx({ route: null }))).toContain("route not listed");
    expect(routeText(undefined)).toBe("route not listed");
    expect(row(rx({ generic_name: "semaglutide", brand_name: "WEGOVY", route: "SUBCUTANEOUS", dosage_form: "INJECTION, SOLUTION", strength: ".25 mg/.5mL" }))).toMatch(/Sold as WEGOVY .*0\.25 mg\/0\.5mL/);
    expect(row(rx({ generic_name: "atorvastatin calcium", strength: "10 mg", ob_group_id: "ATORVASTATIN CALCIUM|TABLET;ORAL|EQ 10MG BASE|AB" }))).toContain("Related brand name: Lipitor");
    expect(row(rx({ generic_name: "semaglutide", brand_name: "WEGOVY" }), "ozempic")).toContain("Different brand (WEGOVY)");
  });
});

/** Defects that a scan of the whole catalog found. Each is checked on every product, and by the products that showed it. */
describe("the whole catalog", () => {
  const byNdc = new Map(catalog.map((d) => [d.ndc, d]));
  const hinted = catalog.map((d) => ({ d, names: relatedBrands(d) })).filter((x) => x.names.length > 0);

  it("holds 36,632 products", () => expect(catalog.length).toBe(36_632));

  it("never crosses a release or a kind of tablet", () => {
    for (const ndc of ["60505-0157", "10702-075", "10702-076", "43598-733", "69918-370"]) expect(byNdc.has(ndc) && relatedBrands(byNdc.get(ndc)!), ndc).toEqual([]);
    for (const { d, names } of hinted) {
      const kind = formKind(d.dosage_form, routeSet(d.route))!;
      for (const n of [d.generic_name, d.brand_name, d.brand_or_product_name]) expect(formAgrees(n, kind), `${d.ndc} ${n} ${kind}`).toBe(true);
      const form = d.ob_group_id?.split("|")[1];
      if (form) expect(formKind(form.split(";")[0], routeSet(form.split(";")[1])), d.ndc).toBe(kind);
      for (const n of names) if (/ (SR|XR|CR|XL|ER|LA|CD)$/.test(n)) expect(kind, `${d.ndc} ${n}`).toMatch(/ er$/);
    }
    for (const list of Object.values(BRAND_FORMULATIONS)) for (const [line, , , kind] of list) if (/^(SR|XR|CR|XL|ER|LA|CD)$/.test(line)) expect(kind).toMatch(/ er$/);
  });

  it("names no brand that FDA lists only as discontinued, whatever a repackager still sells", () => {
    for (const ndc of ["42806-113", "72189-348", "69097-142", "17270-0740"]) expect(byNdc.has(ndc) && relatedBrands(byNdc.get(ndc)!), ndc).toEqual([]);
    const shown = new Set(hinted.flatMap((x) => x.names));
    for (const gone of ["Norco", "Vicodin", "Lortab", "Phenergan", "Tricor", "Ofirmev", "Vistaril", "Atarax", "Glucophage", "Ultracet"]) expect([...shown].filter((n) => n.startsWith(gone)), gone).toEqual([]);
    for (const [brand, kind] of [["norco", "tablet"], ["phenergan", "tablet"], ["tricor", "tablet"]] as const) for (const f of BRAND_FORMULATIONS[brand]!.filter((x) => x[3] === kind)) expect(f[5], brand).toContain("d");
    expect(BRAND_FORMULATIONS.proair!.map((f) => f[3])).not.toContain("inhaled liquid");
    expect(formKind("INHALANT", routeSet("RESPIRATORY (INHALATION)"))).toBeNull();
  });

  it("names no brand for a strength that was withdrawn, also where FDA prints it as a base", () => {
    for (const ndc of ["13668-079", "42291-666"]) expect(byNdc.has(ndc) && relatedBrands(byNdc.get(ndc)!), ndc).toEqual([]);
    for (const [name, strength, brand] of [[/^montelukast/i, "4 mg", "Singulair"], [/^oseltamivir/i, "30 mg", "Tamiflu"], [/^oseltamivir/i, "45 mg", "Tamiflu"]] as const) {
      const listed = catalog.filter((d) => name.test(d.generic_name) && d.strength === strength);
      expect(listed.length, `${brand} ${strength}`).toBeGreaterThan(0);
      for (const d of listed) expect(relatedBrands(d), d.ndc).not.toContain(brand);
    }
    // The strengths that stay on the market keep their name.
    expect(hinted.some((x) => x.d.strength === "5 mg" && x.names.includes("Singulair"))).toBe(true);
    expect(hinted.some((x) => x.d.strength === "75 mg" && x.names.includes("Tamiflu"))).toBe(true);
  });

  it("checks the strength on the bottle against its own Orange Book entry", () => {
    const lipitor = { route: "ORAL", dosageForm: "TABLET", obGroupId: "ATORVASTATIN CALCIUM|TABLET;ORAL|EQ 10MG BASE|AB" };
    expect(commonBrandNames("atorvastatin calcium", { ...lipitor, strength: "10 mg" })).toEqual(["Lipitor"]);
    for (const strength of [null, "", "20 mg", "10 mg/mL", "10 mg/24h", "10 mg + 5 mg"]) expect(commonBrandNames("atorvastatin calcium", { ...lipitor, strength }), String(strength)).toEqual([]);
    // Nor may the form or the route of the entry differ from the bottle.
    expect(commonBrandNames("atorvastatin calcium", { ...lipitor, dosageForm: "CAPSULE", strength: "10 mg" })).toEqual([]);
    for (const { d } of hinted) expect(d.strength, d.ndc).toBeTruthy();
  });

  it("counts a mixture only where there is one", () => {
    const counts = (q: string) => brandBreakdown(search(q), match(q)).counts;
    for (const q of ["macrobid", "macrodantin", "lyrica", "cymbalta", "xanax", "zosyn", "tamiflu", "protonix"]) expect(counts(q).combination, q).toBe(0);
    for (const [q, name] of [["estrace", "estradiol transdermal"], ["phenergan", "promethazine hci"], ["xanax", "alprazolam c-iv"], ["cymbalta", "duloxetine d/r"], ["lyrica", "pregabalin capsules, cv"], ["cleocin", "clindamycin in 5 percent dextrose"], ["merrem", "meropenem and sodium chloride"], ["macrobid", "nitrofurantoin (monohydrate/macrocrystals)"]] as const) {
      expect(brandMatchRelation(rx({ generic_name: name }), match(q)), name).not.toBe("combination");
      expect(brandMatchRelation(rx({ generic_name: name }), match(q)), name).not.toBeNull();
    }
    const mixed = search("prilosec").filter((d) => /bicarbonate/i.test(`${d.generic_name} ${d.brand_or_product_name}`));
    expect(mixed.length).toBeGreaterThan(3);
    for (const d of mixed) expect(brandMatchRelation(d, match("prilosec")), d.ndc).toBe("combination");
  });

  it("calls nothing a brand that is a form, a route, a salt or a misprint", () => {
    const fake = /^(xl|xr|sr|er|ds|tmp|dextrose|otic|pediatric|phoaphate|losortan|i|p|mono|intramuscular|sublingual|infatabs|macrocryst\w*|doxycyclate|etz)$/i;
    for (const q of Object.keys(BRANDS)) {
      const m = match(q);
      for (const d of search(q)) if (brandMatchRelation(d, m) === "different_brand") for (const n of brandBreakdown([d], m).names) expect(n, `${q} ${d.ndc} ${d.brand_name}`).not.toMatch(fake);
    }
    expect(brandSummary(brandBreakdown(search("wellbutrin"), match("wellbutrin")), match("wellbutrin")).rest).not.toMatch(/\(Xl/);
    for (const [name, generic] of [["Vancocin", "vancomycin hydrochloride"], ["Minocin", "minocycline hydrochloride"], ["Amoxil", "amoxicillin"]] as const) expect(ownBrandName(rx({ generic_name: generic, brand_name: name }))).toBe(name);
  });

  it("does not take Depo-Medrol or Solu-Medrol for Medrol", () => {
    const b = brandBreakdown(search("medrol"), match("medrol"));
    expect([b.counts.exact_brand, b.counts.different_brand]).toEqual([0, 5]);
    expect(b.names.sort()).toEqual(["Depo-Medrol", "Solu-Medrol"]);
  });
});

describe("an order by brand", () => {
  const names = buildNameIndex(catalog);
  const routes = (q: string) => new Set(matchName(q, names).drugs.map((d) => d.route));
  it("stays with the brand's own route", () => {
    for (const q of ["Caldolor", "Caldolor 800 mg", "Caldolor 800 mg tablet"]) expect(matchName(q, names).drugs.filter((d) => d.route !== "INTRAVENOUS"), q).toEqual([]);
    expect(matchName("Cutivate", names).drugs).toEqual([]);
    for (const [q, route] of [["Flonase", /NASAL/], ["Flovent", /INHALATION/], ["ProAir", /INHALATION/], ["Synthroid", /ORAL/], ["Rybelsus", /ORAL/]] as const) for (const r of routes(q)) expect(r, q).toMatch(route);
    expect(matchName("Tylenol", names)).toEqual({ drugs: [], reason: "Drug found, but not for that route." });
  });
  it("still reads hospital shorthand for the injection of a tablet brand", () => {
    for (const q of ["Lasix 10 mg/mL inj", "Lasix 40 mg/4 mL vial"]) expect([...routes(q)].every((r) => /INTRAVENOUS/.test(r ?? "")) && routes(q).size > 0, q).toBe(true);
    expect(routes("Lasix 40 mg")).toEqual(new Set(["ORAL"]));
  });
});

it("answers for no word that is not a brand", () => {
  for (const w of ["constructor", "toString", "__proto__", "hasOwnProperty", "valueOf"]) {
    expect(BRANDS[w], w).toBeUndefined();
    expect(BRAND_DISPLAY[w], w).toBeUndefined();
    expect(commonBrandNames(w, tablet), w).toEqual([]);
    expect(brandHint(w, tablet), w).toBeNull();
  }
  for (const v of ["", null, undefined, "💊", ";;|/,", "a".repeat(5000)]) expect(commonBrandNames(v, tablet)).toEqual([]);
});
