import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateCanada } from "../canada/datasets";
import { normalizeDin, US_NDC_REASON } from "../canada/din";
import { canadaPnecs, strengthList } from "../canada/product";
import { canadaIndex, codeExplanation, matchesCanadaFilter, searchCanada, suggestCanada } from "../canada/search";
import { ndcKeys } from "../ndc";
import { din, DRUGS, ingredient, PNECS } from "./canadaFixtures";

const index = canadaIndex(DRUGS);
const find = (q: string) => searchCanada(index, q).drugs.map((d) => d.din);
const read = (s: string) => normalizeDin(s, index.byDin);

describe("normalizeDin", () => {
  it.each(["02292270", "DIN 02292270", "DIN: 02292270", "din02292270", "DIN 0229-2270", "0229 2270", "02 292 270", "'02292270", "02292270.0", "\u200902292270", "０２２９２２７０"])("reads %j as an eight-digit DIN", (s) => {
    expect(read(s)).toMatchObject({ kind: "din", din: "02292270", restoredLeadingZeros: false, padded: false });
  });

  it("restores the zeros a spreadsheet dropped, and says so only when the index confirms it", () => {
    expect(read("2292270")).toMatchObject({ kind: "din", din: "02292270", restoredLeadingZeros: true });
    expect(read("2292270.0")).toMatchObject({ din: "02292270", restoredLeadingZeros: true });
    expect(read("2,292,270")).toMatchObject({ din: "02292270", restoredLeadingZeros: true });
    expect(read("15547")).toMatchObject({ kind: "din", din: "00015547", restoredLeadingZeros: true });
    expect(normalizeDin("15547")).toMatchObject({ kind: "din", din: "00015547", padded: true, restoredLeadingZeros: false });
    expect(read("2999999")).toMatchObject({ din: "02999999", padded: true, restoredLeadingZeros: false });
  });

  it("tells an NPN and a PIN from a DIN", () => {
    for (const s of ["NPN 80012345", "80012345", "8001-2345", "DIN-HM 80012345"]) expect(read(s)).toEqual({ kind: "npn", number: "80012345" });
    for (const s of ["09857123", "9857123", "PIN 09857123"]) expect(read(s)).toEqual({ kind: "pin", number: "09857123" });
    expect(read("PIN 00990123")).toEqual({ kind: "pin", number: "00990123" });
    expect(codeExplanation(read("80012345"))).toMatch(/Natural Product Number/);
    expect(codeExplanation(read("09857123"))).toMatch(/Product Identification Number/);
    // A real DIN always wins over the shape of its number.
    expect(normalizeDin("09857123", new Set(["09857123"]))).toMatchObject({ kind: "din", din: "09857123" });
  });

  it.each(["", "123", "1234", "123456789", "0245-0860-06", "50090-1648-0", "0229-2270", "0245-0860", "0781-1852", "50090-164", "50090-1648", "2.29227E+06", "0229227X", "229-2270", "ceftriaxone", "-2292270", "DIN", "0229-"])("refuses %j", (s) => {
    expect(read(s).kind).toBe("invalid");
  });

  it("reads a number dashed like a US NDC as one, unless the reader calls it a DIN", () => {
    // The index holds 02292270, and even so the dash is not dropped to reach it.
    for (const s of ["0229-2270", "0245-0860", "0781-1852", "0781\u20111852"]) expect(read(s)).toMatchObject({ kind: "invalid", reason: US_NDC_REASON });
    expect(read("DIN 0245-0860")).toMatchObject({ kind: "din", din: "02450860", ndcShaped: true });
  });
});

describe("DIN and NDC never mix", () => {
  it("never answers 02450860 with metronidazole", () => {
    // In the US the same digits are NDC 0245-0860, metronidazole.
    expect(ndcKeys("02450860")).toContain("00245-0860");
    for (const q of ["02450860", "2450860", "0245-0860", "DIN 02450860", "0245-0860-06", "02450860 metronidazole", "metronidazole 02450860"]) expect(find(q)).toEqual([]);
    expect(codeExplanation(searchCanada(index, "02450860").reading)).toContain("not in this antibiotic index");
  });

  it("returns the Canadian product where the index holds that DIN", () => {
    const quetiapine = canadaIndex([...DRUGS, din({ din: "02450860", brand_name: "ACT QUETIAPINE XR", din_owner: "ACCORD HEALTHCARE INC", ingredients: [ingredient("QUETIAPINE", "50", "MG", "", null)] })]);
    expect(searchCanada(quetiapine, "02450860").drugs.map((d) => d.brand_name)).toEqual(["ACT QUETIAPINE XR"]);
  });
});

describe("searchCanada", () => {
  it.each([
    ["2292270", ["02292270"]], ["DIN 02292270", ["02292270"]], ["0229", ["02292270"]], ["229", ["02292270"]], ["15547", ["00015547"]],
    ["ceftriaxone 1 g", ["02292270"]], ["ceftriaxone 1g vial", ["02292270"]], ["ceftriaxone 1000 mg", ["02292270"]], ["ceftriaxone apotex", ["02250276"]], ["ceftriaxone sodium 2 g iv", ["02250276"]],
    ["clavulin", ["02238830"]], ["augmentin", ["02238830"]], ["amoxi-clav", ["02238830"]], ["amoxicillin/clavulanate 400 mg/5 mL", ["02238830"]], ["amoxicillin 500 mg capsule", ["00406716"]],
    ["pip-tazo 4.5 g", ["02402084"]], ["tazocin", ["02402084"]], ["zosyn 4.5 g", ["02402084"]], ["métronidazole comprimé", ["00545066"]], ["amoxicilline 500 mg", ["00406716"]],
    ["02292270 ceftriaxone", ["02292270"]], ["sterimax", ["02402084"]], ["ceftriaxone 4 g", []], ["80012345", []], ["09857123", []],
  ])("finds %j", (q, expected) => expect(find(q)).toEqual(expected));

  it("filters by class, supply list and discharge target", () => {
    const count = (f: Parameters<typeof matchesCanadaFilter>[1]) => DRUGS.filter((d) => matchesCanadaFilter(d, f)).length;
    expect([count("all"), count("j01"), count("critical"), count("pnec")]).toEqual([7, 6, 2, 6]);
  });

  it("offers a spelling that finds something, and nothing for a number", () => {
    expect(suggestCanada(index, "ceftriaxon 1 g")).toEqual([]);
    expect(suggestCanada(index, "ceftriaxnoe")).toEqual(["ceftriaxone"]);
    expect(suggestCanada(index, "ceftriaxone 9 g")).toEqual(["ceftriaxone"]);
    expect(suggestCanada(index, "02450860")).toEqual([]);
  });

  it("writes strengths and finds targets by key", () => {
    expect(DRUGS.map(strengthList)).toEqual(["1 g/vial", "2 g/vial", "400 mg/5 mL + 57 mg/5 mL", "500 mg", "4 g/vial + 0.5 g/vial", "250 mg", "2 %"]);
    expect(canadaPnecs(DRUGS[2]!, PNECS).map((p) => p.ingredient)).toEqual(["amoxicillin"]);
    expect(canadaPnecs(DRUGS[6]!, PNECS)).toEqual([]);
  });
});

describe("validateCanada", () => {
  it("accepts records in the agreed shape", () => expect(validateCanada("drugs", DRUGS)).toHaveLength(DRUGS.length));

  it.each([
    "factory_feis", "bsi_certified", "factories", "fei", "epa_violation_flag", "manufacturer", "propublica_url", "best_tier", "hotspot_id", "bsiCertified", "facilityName", "ndc",
  ])("refuses a record that carries %s", (field) => {
    expect(() => validateCanada("drugs", [{ ...DRUGS[0], [field]: [] }])).toThrow(field);
    expect(() => validateCanada("drugs", [{ ...DRUGS[0], ingredients: [{ ...DRUGS[0]!.ingredients[0], [field]: "x" }] }])).toThrow(field);
  });

  it.each([
    [{ din: "2292270" }, "din"], [{ din: 2292270 }, "din"], [{ site_link_status: "linked" }, "site_link_status"], [{ dpd_url: "https://example.com/" }, "dpd_url"],
    [{ dpd_url: "https://evil.example/.canada.ca/" }, "dpd_url"], [{ is_systemic_j01: "yes" }, "is_systemic_j01"], [{ ingredients: null }, "ingredients"],
  ])("refuses %j", (change, field) => expect(() => validateCanada("drugs", [{ ...DRUGS[0], ...change }])).toThrow(field));

  it("refuses a repeated DIN and a file of the wrong kind", () => {
    expect(() => validateCanada("drugs", [DRUGS[0], DRUGS[0]])).toThrow("appears twice");
    expect(() => validateCanada("drugs", {})).toThrow("expected a list");
    expect(() => validateCanada("meta", {})).toThrow("meta.json");
  });
});

const DATA = "public/data/canada";
describe.skipIf(!existsSync(`${DATA}/drugs.json`) || !existsSync(`${DATA}/meta.json`))("generated Canadian data", () => {
  it("passes validation, agrees with its own counts and never leaks a US record", () => {
    const drugs = validateCanada("drugs", JSON.parse(readFileSync(`${DATA}/drugs.json`, "utf8")));
    const { counts } = validateCanada("meta", JSON.parse(readFileSync(`${DATA}/meta.json`, "utf8")));
    expect(drugs.length).toBe(counts.indexed_antibiotic_dins);
    expect(drugs.filter((d) => d.is_systemic_j01).length).toBe(counts.systemic_j01_dins);
    expect(drugs.filter((d) => d.critical_vulnerable).length).toBe(counts.critical_vulnerable_dins);
    expect(new Set(drugs.map((d) => d.din_owner)).size).toBe(counts.unique_din_owners);
    const real = canadaIndex(drugs);
    const table = new Set((JSON.parse(readFileSync("public/data/pnec_table.json", "utf8")) as { generic_name: string }[]).map((p) => p.generic_name));
    expect(drugs.flatMap((d) => d.pnec_keys).filter((k) => !table.has(k))).toEqual([]);
    // Every DIN is found with its zeros and without them.
    for (const d of drugs) for (const q of [d.din, d.din.replace(/^0+/, "")]) expect(searchCanada(real, q).drugs).toEqual([d]);
    expect(searchCanada(real, "2292270").drugs[0]!.din_owner).toMatch(/SANDOZ/);
    expect(searchCanada(real, "02450860").drugs).toEqual([]);
  });
});
