import { expect, it } from "vitest";
import { buildSearch, FILTERS, matchesFilter, searchDrugs } from "../search";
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
