import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BRANDS } from "../brands";
import { validateDataset } from "../datasets";
import { buildSearch, editDistance, FILTERS, matchesFilter, searchDrugs, suggestQueries } from "../search";
import type { Drug } from "../types";
import { drug, site } from "./fixtures";

const entries = buildSearch([
  drug({ ndc: "68071-3860", best_tier: "company_disclosed", labeler: "NuCare", factories: [site({ fei: "3004446312", name: "Aurobindo Pharma", tier: "company_disclosed", hotspot_id: "x" })] }),
  drug({ ndc: "0093-4155", best_tier: "undisclosed", labeler: "Teva" }),
  drug({ ndc: "0781-1852", best_tier: "bsi_certified", generic_name: "amoxicillin and clavulanate potassium" }),
]);
const find = (q: string) => searchDrugs(entries, q).map((d) => d.ndc);

it("finds products by NDC, package code, prefix and FEI", () => {
  expect(find("68071-3860-30")).toEqual(["68071-3860"]);
  expect(find("68071-3860")).toEqual(["68071-3860"]);
  expect(find("0093")).toEqual(["0093-4155"]);
  expect(find("3004446312")).toEqual(["68071-3860"]);
});

it("finds by labeler or factory, and ranks exact generics above combinations", () => {
  expect(find("nucare")).toEqual(["68071-3860"]);
  expect(find("aurobindo amox")).toEqual(["68071-3860"]);
  expect(find("amoxicillin").at(-1)).toBe("0781-1852");
  expect(find("zzz")).toEqual([]);
});

it("labels the alternative filter by documentation, not cleanliness", () => {
  expect(FILTERS.find((f) => f.id === "alternative")!.label).toBe("Has more-documented option");
});

it("applies the hotspot filter to any linked site, whatever the headline tier", () => {
  expect(entries.filter((e) => matchesFilter(e.drug, "hotspot", () => false)).map((e) => e.drug.ndc)).toEqual(["68071-3860"]);
});

/** Runs on the committed index: these are the searches that used to find nothing. */
describe("searches readers really type", () => {
  const drugs = validateDataset("search_index", JSON.parse(readFileSync("public/data/search_index.json", "utf8")));
  const index = buildSearch(drugs);
  const search = (q: string) => searchDrugs(index, q);
  const holds = (d: Drug, ...ingredients: string[]) => {
    const names = `${d.generic_name} ${(d.ingredient_pnecs ?? []).map((p) => p.ingredient).join(" ")}`.toLowerCase().replace(/rifampicin/g, "rifampicin rifampin");
    return ingredients.every((i) => names.includes(i));
  };
  /** Every result fits, and every product that fits is a result. */
  const exactly = (q: string, fits: (d: Drug) => boolean) => {
    const found = search(q);
    expect(found.length, q).toBeGreaterThan(0);
    expect(found.filter((d) => !fits(d)).map((d) => `${d.ndc} ${d.generic_name} ${d.strength}`), q).toEqual([]);
    expect(found.length, q).toBe(drugs.filter(fits).length);
  };
  const strength = (d: Drug, ...parts: string[]) => parts.some((p) => new RegExp(`(^|\\s)${p.replace(".", "\\.")}(?![\\d.])`).test(d.strength ?? ""));

  it("match a name with a strength, with or without its unit", () => {
    exactly("ciprofloxacin 500 mg", (d) => holds(d, "cipro") && strength(d, "500 mg"));
    exactly("amoxicillin 500", (d) => holds(d, "amoxicillin") && strength(d, "500 mg"));
    for (const q of ["ceftriaxone 1 g", "ceftriaxone 1g", "ceftriaxone 1000 mg", "ceftriaxone 1 gram"]) exactly(q, (d) => holds(d, "ceftriaxone") && strength(d, "1 g"));
  });

  it("match a name with a form, abbreviated or not", () => {
    for (const q of ["amoxicillin capsule", "amoxicillin caps", "amoxicillin cap"]) exactly(q, (d) => holds(d, "amoxicillin") && /CAPSULE/.test(d.dosage_form!));
    exactly("gentamicin eye drops", (d) => holds(d, "gentamicin") && /DROPS/.test(d.dosage_form!) && /OPHTHALMIC/.test(d.route!));
    expect(search("amoxicillin 500 mg capsule #30")).toEqual(search("amoxicillin 500 mg capsule"));
  });

  it("match a combination however it is joined", () => {
    for (const q of ["amoxicillin-clavulanate", "amoxicillin/clavulanate", "amoxicillin clavulanate", "amoxicillin, clavulanate", "amoxicillin and clavulanic acid", "co-amoxiclav", "amox/clav"]) exactly(q, (d) => holds(d, "amoxicillin", "clav"));
    expect(search("amox-clav 875-125 mg").every((d) => strength(d, "875 mg") && strength(d, "125 mg"))).toBe(true);
  });

  it("read every brand on the list as its ingredients", () => {
    for (const [brand, ingredients] of Object.entries(BRANDS)) {
      if (!drugs.some((d) => holds(d, ...ingredients))) continue;
      const found = search(brand);
      expect(found.length, brand).toBeGreaterThan(0);
      expect(found.filter((d) => !holds(d, ...ingredients)).map((d) => d.generic_name), brand).toEqual([]);
    }
    exactly("augmentin", (d) => holds(d, "amoxicillin", "clav"));
    exactly("bactrim", (d) => holds(d, "sulfamethoxazole", "trimethoprim"));
    for (const q of ["z-pak", "Z Pak", "zpack"]) expect(search(q)).toEqual(search("zpak"));
    // Products sold as Zithromax come first for that name, but the set is the same.
    expect(new Set(search("Zithromax"))).toEqual(new Set(search("zpak")));
    expect(search("bactrim ds").every((d) => strength(d, "800 mg"))).toBe(true);
    expect(search("zosyn 4.5 g").every((d) => strength(d, "4 g"))).toBe(true);
  });

  it("find the products that FDA itself misspells", () => {
    const misspelled = drugs.filter((d) => /ciprofolxacin/i.test(d.generic_name));
    expect(misspelled.length).toBeGreaterThan(0);
    const found = new Set(search("ciprofloxacin"));
    expect(misspelled.every((d) => found.has(d))).toBe(true);
  });

  it("put the plain drug above combinations, and the leading products of a brand first", () => {
    expect(search("amoxicillin").slice(0, 50).every((d) => d.generic_name.toLowerCase() === "amoxicillin")).toBe(true);
    const entries = buildSearch([drug({ ndc: "1111-1111", best_tier: "undisclosed" }), drug({ ndc: "2222-2222", best_tier: "undisclosed", brand_name: "Amoxil" })]);
    expect(searchDrugs(entries, "amoxil").map((d) => d.ndc)).toEqual(["2222-2222", "1111-1111"]);
  });

  it("keep finding something while a strength is being typed", () => {
    for (const q of ["amoxicillin 5", "amoxicillin 50", "amoxicillin 500", "amoxicillin 500 m", "amoxicillin 500 mg"]) expect(search(q).length, q).toBeGreaterThan(0);
    expect(search("amoxicillin 333 mg")).toEqual([]);
    expect(search("ciprofloxacin 500 mg gel")).toEqual([]);
  });

  it("restore zeros in a code typed from a spreadsheet, and mix codes with words", () => {
    expect(search("781261301").map((d) => d.ndc)).toEqual(["0781-2613"]);
    expect(search("amoxicillin 0781-2613").map((d) => d.ndc)).toEqual(["0781-2613"]);
    expect(search("cephalexin 0781-2613")).toEqual([]);
  });

  it("survive input that is not a search", () => {
    for (const q of ["((", "\\", ".*", "%", "500", "mg", "and", "a".repeat(5000), "9".repeat(400) + " mg", "🙂", "\u0000"]) expect(() => search(q)).not.toThrow();
    expect(search("amoxicillin " + "9".repeat(400) + " mg")).toEqual([]);
  });

  it("offer a correction that works, and never a misspelling from the data", () => {
    const first = (q: string) => suggestQueries(index, q)[0];
    for (const [typed, meant] of [
      ["ciprofloxcin", "ciprofloxacin"], ["amoxicilin 500 mg", "amoxicillin 500 mg"], ["azithromicin", "azithromycin"], ["augmentn", "augmentin"], ["bactrum", "bactrim"], ["ceftriaxzone 1 g", "ceftriaxone 1 g"], ["kelfex", "keflex"],
    ] as const) {
      expect(search(typed), typed).toEqual([]);
      expect(first(typed), typed).toEqual({ query: meant, reason: "spelling" });
    }
    expect(first("amoxicillin 333 mg")).toEqual({ query: "amoxicillin", reason: "strength" });
    expect(first("ciprofloxacin 500 mg gel")).toEqual({ query: "ciprofloxacin 500 mg", reason: "form" });
    for (const q of ["zzzzqqq", "9999-9999", "", "amoxicillin"]) expect(suggestQueries(index, q), q).toEqual([]);
    for (const q of ["ciprofolxacn", "nitrofurantionn"]) for (const s of suggestQueries(index, q)) expect(s.query).not.toMatch(/ciprofolxacin|nitrofurantion$/);
    expect(editDistance("bactrim", "bactirm")).toBe(1);
  });

  it("list an FDA product with no factory beside the linked ones", () => {
    const entries = buildSearch([drug({ ndc: "1111-1111", best_tier: "undisclosed", factories: [], site_link_status: "unlinked_fda_listed", brand_name: "Amoxil" })]);
    expect(searchDrugs(entries, "amoxil 500 mg caps").map((d) => d.ndc)).toEqual(["1111-1111"]);
  });
});
