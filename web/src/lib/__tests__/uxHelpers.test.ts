import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CanadaDrugDetails } from "@/components/CanadaDrugDrawer";
import { DinRow } from "@/components/DinLookup";
import { SitePanel } from "@/components/DrugDrawer";
import { ResultRow } from "@/components/DrugLookup";
import { EvidenceMatrix, PnecSection } from "@/components/Evidence";
import { HeroFinding } from "@/components/Findings";
import { Term } from "@/components/Term";
import { canadianDinIn, normalizeDin, usNdcIn } from "../canada/din";
import { canadaIndex, searchCanada } from "../canada/search";
import { validateDataset, type DatasetName } from "../datasets";
import { decodeEveryday, validateEverydayPayload } from "../everyday";
import {
  EVIDENCE_LABEL, evidenceMatrix, evidenceVerdict, governingTarget, isFlagged, linkCaveat, logPosition, plainAnswer, PNEC_SCALE, pnecScale, SAFETY_LINE, targetMeaning,
} from "../evidence";
import { accountabilityFindings } from "../findings";
import { buildSearch, searchDrugs, topLabelers } from "../search";
import { fdfDeclarations, splFor } from "../spl";
import { isLabelTextLink, siteFlags } from "../tiers";
import type { Drug, Factory, IngredientPnec, RegulatoryOrder, SplMap } from "../types";
import { DRUGS } from "./canadaFixtures";
import { drug, site } from "./fixtures";

const read = <K extends DatasetName>(n: K) => validateDataset(n, JSON.parse(readFileSync(`public/data/${n}.json`, "utf8")));
const drugs = read("search_index");
const factories = read("factories");
const spl = read("spl_evidence");
const table = read("pnec_table");
const search = buildSearch(drugs);

const render = <P extends object>(type: React.FunctionComponent<P>, props: P) => renderToStaticMarkup(createElement(type, props));
const words = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

describe("numbers from the other side of the border", () => {
  it.each(["0781-1852", "0781-1852-20", "NDC 0781-1852", "50090-1648", "55150-208", "0781 - 1852", "0781–1852"])("reads %j as a US NDC, never as a DIN", (s) => {
    expect(usNdcIn(s)).toMatch(/^\d{4,5}-\d{3,4}/);
    expect(normalizeDin(s.replace(/^NDC /, "")).kind).toBe("invalid");
    expect(canadianDinIn(s)).toBeNull();
  });

  it("never turns 0781-1852 into DIN 07811852, even where an index holds that number", () => {
    const reading = normalizeDin("0781-1852", new Set(["07811852"]));
    expect(reading).toMatchObject({ kind: "invalid", usNdc: "0781-1852" });
    expect(JSON.stringify(reading)).not.toContain("07811852");
    expect(searchCanada(canadaIndex(DRUGS), "0781-1852").drugs).toEqual([]);
    expect(searchDrugs(search, "0781-1852").map((d) => d.ndc)).toEqual(["0781-1852"]);
  });

  it.each(["02292270", "2292270", "DIN 2292270", "0229 2270"])("reads %j as a Canadian DIN that the US index does not hold", (s) => {
    expect(canadianDinIn(s)).toBe("02292270");
    expect(usNdcIn(s)).toBeNull();
    expect(searchDrugs(search, s)).toEqual([]);
  });

  it.each(["", "amoxicillin 500 mg", "500", "0781261301", "80012345", "09857123", "8001-2345", "229-2270"])("makes no cross-border guess about %j", (s) => {
    expect(usNdcIn(s)).toBeNull();
    expect(canadianDinIn(s)).toBeNull();
  });
});

describe("the plain answer at the top of the drawer", () => {
  const answer = (d: (typeof drugs)[number], map: SplMap | null = spl) => plainAnswer(d, evidenceMatrix(d, factories, { spl: map }), map);

  it("says that 0781-1852 is linked to Kundl, and what the link leaves out", () => {
    const d = drugs.find((x) => x.ndc === "0781-1852")!;
    expect(answer(d)).toBe("Public records link this product to Sandoz GmbH in Kundl, Austria. They do not say what that site did, or who made the active ingredient.");
    expect(linkCaveat(d)).toBe("This link rests on an address match that nobody has confirmed.");
  });

  it("calls no site a maker unless an FDA label declares it, for every product", () => {
    const kinds = { declared: 0, linked: 0, unlinked: 0 };
    for (const d of drugs) {
      const text = answer(d);
      const label = splFor(spl, d.ndc);
      const declared = label !== null && [...fdfDeclarations(label), ...fdfDeclarations(label, "source")].some((x) => x.fei);
      expect(text, d.ndc).not.toMatch(/\b(?:made|manufactured|produced) (?:in|at|by)\b|undefined|null|\.\./i);
      expect(/names .+, for (?:the )?manufacture/.test(text), `${d.ndc}: ${text}`).toBe(declared);
      if (declared) kinds.declared++;
      else if (d.factories.length > 0) {
        kinds.linked++;
        // Text on a label is not a record that links a product to a site, and the answer must not call it one.
        expect(text, d.ndc).toMatch(d.factories.every(isLabelTextLink) ? /^Text on the label .*names a maker and place that match .+, but no facility ID confirms the link\./ : /^Public records link this product to /);
      } else {
        kinds.unlinked++;
        expect(text, d.ndc).toMatch(/^No public record we found links this product to a factory\./);
      }
      // The answer and the row under it must agree on whether anyone names the API maker.
      const open = /who made the active ingredient|or its active ingredient/.test(text);
      if (evidenceMatrix(d, factories, { spl }).find((r) => r.key === "api_identity")!.status === "documented") expect(open, `${d.ndc}: ${text}`).toBe(false);
    }
    for (const n of Object.values(kinds)) expect(n).toBeGreaterThan(100);
  });

  it("names the makers on a source label that carry no facility ID, and claims no site", () => {
    const d = drugs.find((x) => x.ndc === "63187-320")!;
    expect(d.factories).toEqual([]);
    const text = answer(d);
    expect(text).toMatch(/^No public record we found links this product to a factory\. The source product’s label names Dr\. Reddy's Laboratories .+ for manufacture, with no FDA facility ID we could match\./);
    expect(text).toMatch(/names Beecham Pharmaceuticals \(PTE\) Limited; SmithKline Beecham Limited for the active ingredient, with no FDA facility ID we could match\.$/);
    expect(evidenceVerdict(d, evidenceMatrix(d, factories, { spl }), spl).points).toContain("Source product’s label declares finished-dose site, with no matched facility");
  });

  it("keeps to the link while the label is missing", () => {
    const declared = drugs.find((d) => d.ndc === "67184-1007")!;
    expect(answer(declared)).toMatch(/^The FDA label names 2 sites, Qilu .+, for the manufacture of this product\./);
    expect(answer(declared, null)).toMatch(/^Public records link this product to /);
  });

  it("carries the safety line", () => {
    expect(SAFETY_LINE).toBe("A gap in the record is not evidence of pollution, and not evidence of clean operations. Don’t stop or switch a medicine because of this page.");
  });
});

describe("a closed site panel", () => {
  const order = { case_id: "O.A. 1", authority: "NGT", order_type: "closure", source_url: "https://example.org" } as unknown as RegulatoryOrder;
  const factory = {
    fei: "1", evidence: [], epa_echo: null, ndc_count: 1, antibiotic_ndc_count: 1, regulatory_orders: [order],
    bsi_amr: { certified: true, scope: "Covers cefazolin", source_url: "", verified_at: "", certificates: [{ number: "KM 1", scope: "Covers cefazolin", valid_until: "2026-12-30" }] },
  } as unknown as Factory;
  const link = site({ fei: "1", tier: "bsi_certified", epa_violation_flag: true });
  const header = (o: Partial<typeof link> = {}) => {
    const html = render(SitePanel, { drug: drug({ ndc: "1111-1111", best_tier: "bsi_certified" }), link: { ...link, ...o }, factory, loading: false, source: undefined, outsideScope: true, role: "", asOf: "2026-12-25", company: null, buildMode: "full" });
    expect(html).toContain('aria-expanded="false"');
    expect(html).toMatch(/<div id="site-1" hidden=""/);
    return words(html.split("</h4>")[0]!);
  };

  it("still shows the flag, the order, the expiry and the certificate for other drugs", () => {
    for (const s of ["EPA compliance flag", "1 Indian regulator’s order", "Expires Dec 30, 2026 — verify renewal", "Certificate names other drugs"]) expect(header()).toContain(s);
  });

  it("does not pass on an order through an address nobody confirmed", () => {
    const shown = header({ unconfirmed_address_match: true, epa_violation_flag: false });
    expect(shown).toContain("Unconfirmed address match");
    expect(shown).not.toMatch(/order|EPA/);
  });

  it("shows every flagged site in the data as flagged", () => {
    for (const d of drugs) {
      for (const f of d.factories.filter(isFlagged)) {
        const html = render(SitePanel, { drug: d, link: f, factory: factories[f.fei] ?? null, loading: false, source: undefined, outsideScope: false, role: "", asOf: "2026-12-25", company: null, buildMode: "full" });
        expect(words(html.split("</h4>")[0]!), `${d.ndc} ${f.fei}`).toMatch(/EPA compliance flag/i);
      }
    }
  });
});

describe("a lookup row", () => {
  const row = (d: Drug) => words(render(ResultRow, { drug: d, factories, onOpen: () => {} }));
  const count = (text: string, s: string) => text.split(s).length - 1;

  it("warns when an address is all that ties the product to its site", () => {
    const amlodipine = drugs.find((d) => d.ndc === "29300-397")!;
    expect(row(amlodipine)).toContain("Unconfirmed address matches");
    const [first] = amlodipine.factories;
    const confirmed = site({ fei: "x", tier: "undisclosed" });
    expect(row({ ...amlodipine, factories: [first!] })).toMatch(/Unconfirmed address match(?!es)/);
    expect(row({ ...amlodipine, factories: [first!, confirmed] })).toMatch(/Unconfirmed address match(?!es)/);
    expect(row({ ...amlodipine, factories: [confirmed] })).not.toContain("Unconfirmed");
    // Text on a label is the weaker tie, and keeps its own words.
    const text = row({ ...amlodipine, factories: [{ ...first!, prose_match_unconfirmed: true }] });
    expect(text).toContain("Unconfirmed label-text match");
    expect(text).not.toContain("Unconfirmed address");
    expect(render(ResultRow, { drug: amlodipine, factories, onOpen: () => {} })).toMatch(/data-unconfirmed-address="true" class="[^"]*text-amber-900/);
  });

  it("names an Indian order once in neutral ink, and an EPA flag once", () => {
    const everyday = decodeEveryday(validateEverydayPayload(JSON.parse(readFileSync("public/data/everyday.json", "utf8"))), factories);
    const all = [...drugs, ...everyday];
    const order = "Indian pollution-board order at a linked site";
    const ibuprofen = all.find((d) => d.ndc === "59651-362")!;
    expect(count(row(ibuprofen), order)).toBe(1);
    const html = render(ResultRow, { drug: ibuprofen, factories, onOpen: () => {} });
    expect(html).toMatch(/data-site-flag="indian_order" class="mt-1 block text-\[13px\]"/);
    expect(html).not.toMatch(/rose/);
    const flagged = all.find((d) => !d.is_antibiotic && siteFlags(d, factories).includes("epa_screening"))!;
    expect(count(row(flagged), "EPA compliance flag")).toBe(1);
    // In the drawer the note stands on the card of the site that has the order, and not on its sister's.
    const mixed = all.find((d) => d.ndc === "0615-8015")!;
    for (const d of [ibuprofen, mixed]) {
      for (const f of d.factories) {
        const card = words(render(SitePanel, { drug: d, link: f, factory: factories[f.fei]!, loading: false, source: undefined, outsideScope: false, role: "", asOf: "2026-12-25", company: null, buildMode: "full" }).split("</h4>")[0]!);
        expect(count(card, order), `${d.ndc} ${f.fei}`).toBe(factories[f.fei]!.regulatory_orders?.length ? 1 : 0);
      }
    }
  });
});

describe("discharge targets", () => {
  const target = (o: Partial<IngredientPnec>): IngredientPnec => ({ ingredient: "x", who_pnec_res_ng_l: null, who_pnec_eco_ng_l: null, amria_pnec_mic_ng_l: null, amria_pnec_env_ng_l: null, ...o });

  it("takes the ends and the median from the table, and falls back to the same figures", () => {
    expect(pnecScale(table)).toEqual({ min: 16, max: 210_000, median: 500, count: 134 });
    expect(PNEC_SCALE).toEqual(pnecScale(table));
    expect(pnecScale(null)).toEqual(PNEC_SCALE);
  });

  it("places a value by its logarithm, and never off the scale", () => {
    expect(logPosition(16, PNEC_SCALE)).toBe(0);
    expect(logPosition(210_000, PNEC_SCALE)).toBe(1);
    expect(logPosition(Math.sqrt(16 * 210_000), PNEC_SCALE)).toBeCloseTo(0.5);
    expect(logPosition(500, PNEC_SCALE)).toBeCloseTo(0.363, 3);
    for (const [v, at] of [[1, 0], [0, 0], [Number.NaN, 0], [1e9, 1]] as const) expect(logPosition(v, PNEC_SCALE)).toBe(at);
  });

  it("names what the strictest target protects", () => {
    expect(governingTarget(target({ who_pnec_res_ng_l: 60, who_pnec_eco_ng_l: 500 }))).toEqual({ value: 60, endpoint: "resistance" });
    expect(governingTarget(target({ who_pnec_res_ng_l: 250, who_pnec_eco_ng_l: 20 }))).toEqual({ value: 20, endpoint: "ecology" });
    expect(governingTarget(target({ who_pnec_res_ng_l: 250, amria_pnec_env_ng_l: 30 }))).toEqual({ value: 30, endpoint: "ecology" });
    expect(governingTarget(target({}))).toBeNull();
    expect(targetMeaning("resistance")).toBe("Below this, the antibiotic is not expected to promote resistant bacteria. This is a target, not a measurement from any factory.");
    expect(targetMeaning("ecology")).toBe("Below this, the antibiotic is not expected to harm aquatic life. This is a target, not a measurement from any factory.");
  });

  it("opens with the sentence, keeps both frameworks behind a toggle, and judges nothing by color", () => {
    const html = render(PnecSection, { items: [target({ ingredient: "azithromycin", who_pnec_res_ng_l: 250, who_pnec_eco_ng_l: 20 }), target({ ingredient: "clavulanate" })], table });
    expect(words(html)).toMatch(/^Target level in water: 20 ng\/L\. For azithromycin/);
    expect(html).toContain("harm aquatic life");
    expect(words(html)).toContain("Neither WHO nor the AMR Industry Alliance lists a target for clavulanate.");
    const [before, after] = html.split("<details") as [string, string];
    expect(after).toContain("Compare frameworks");
    for (const s of ["WHO 2024", "AMRIA 2026"]) {
      expect(before).not.toContain(s);
      expect(after).toContain(s);
    }
    expect(before).not.toMatch(/(?:bg|text|border)-(?:red|rose|green|emerald|amber|lime|orange)-/);
    expect(html).not.toMatch(/safe level|safe limit/i);
  });

  it("stay out of the search rows in both countries", () => {
    const us = drugs.find((d) => d.ndc === "0781-1852")!;
    for (const html of [render(ResultRow, { drug: us, factories, onOpen: () => {} }), render(DinRow, { drug: DRUGS[0]!, onOpen: () => {} })]) expect(html).not.toMatch(/PNEC|ng\/L|AMRIA|\bWHO\b/);
  });
});

describe("plain words on the page", () => {
  it("shares its headline figure over linked antibiotics only, and says how many were left out", () => {
    const f = accountabilityFindings(drugs);
    const text = words(render(HeroFinding, { initial: f }));
    expect(text).toMatch(/^For [\d.]+% of the products we traced to a factory, we found no public record\./);
    expect(text).toContain(`of ${f.linked.toLocaleString("en-US")} US antibiotic products linked to a factory`);
    expect(text).toContain(`Not counted: ${f.unlinked} with no factory on record (${f.leads} with a same-application lead, ${f.unlinked - f.leads} with no lead).`);
    expect(text).toContain(`For ${f.labelText} of those, the only link is unconfirmed label text.`);
    expect(text).not.toContain((f.linked + f.unlinked).toLocaleString("en-US"));
    expect(words(render(HeroFinding, { initial: null }))).not.toMatch(/\d/);
  });

  it("uses the plain label in the matrix and leaves the exact term to letters", () => {
    const html = render(EvidenceMatrix, { drug: drugs[0]!, factories, spl });
    expect(html).toContain("Active ingredient maker (API)");
    expect(html).not.toContain("API synthesis site");
    expect(EVIDENCE_LABEL.api_identity).toBe("API synthesis site");
  });

  it("makes a term a button that says it is closed, and passes an unknown one through", () => {
    const html = render(Term, { id: "pnec", children: "PNEC" });
    expect(html).toMatch(/<button[^>]*type="button"[^>]*aria-expanded="false"[^>]*>PNEC<\/button>/);
    expect(render(Term, { id: "nope", children: "PNEC" })).toBe("PNEC");
  });

  it("names Health Canada’s file in plain words before its section numbers", () => {
    const html = words(render(CanadaDrugDetails, { drug: DRUGS[0]!, meta: null }));
    expect(html.indexOf("Health Canada’s confidential product file")).toBeGreaterThan(-1);
    expect(html.indexOf("Health Canada’s confidential product file")).toBeLessThan(html.indexOf("CPID sections 2.3.S.2.1 & 2.3.P.3.1"));
  });

  it("ranks the companies to pick from by how many products each has", () => {
    const hits = searchDrugs(search, "amoxicillin 500 mg");
    expect(new Set(hits.map((d) => d.labeler)).size).toBeGreaterThan(5);
    const top = topLabelers(hits);
    expect(top.length).toBeLessThanOrEqual(8);
    expect(top.map((l) => l.count)).toEqual(top.map((l) => l.count).toSorted((a, b) => b - a));
    for (const { labeler, count } of top) expect(hits.filter((d) => d.labeler === labeler)).toHaveLength(count);
  });
});
