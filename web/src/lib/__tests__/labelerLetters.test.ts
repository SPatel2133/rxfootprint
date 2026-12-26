import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Metrics } from "@/components/Auditor";
import { SitePanel } from "@/components/DrugDrawer";
import { EvidenceMatrix } from "@/components/Evidence";
import { CoverageNote, LetterPanel } from "@/components/LetterPanel";
import { buildExecutiveBrief } from "../brief";
import { parseCsv } from "../csv";
import { validateDataset, type DatasetName } from "../datasets";
import { evidenceMatrix } from "../evidence";
import { auditFormulary, certifiedElsewhere, parseFormulary, summarise } from "../formulary";
import { indexesFor } from "../indexes";
import {
  BENCHMARKED_COMPANIES, COMPILED, disclosureLetter, letterCoverage, letterOpenings, openQuestionSuppliers, productScheduleCsv, RECORDED, technicalAnnex, undisclosedSuppliers, type GroupBy, type RecipientMode,
} from "../letter";
import { CERTIFIED_ELSEWHERE, holdsBsiCertificate, isLabelTextLink, siteTierMeaning, TIERS } from "../tiers";
import type { Drug } from "../types";
import { drug, site } from "./fixtures";

const read = <K extends DatasetName>(n: K) => validateDataset(n, JSON.parse(readFileSync(`public/data/${n}.json`, "utf8")));
const drugs = read("search_index");
const factories = read("factories");
const companies = read("companies");
const spl = read("spl_evidence");
const table = read("pnec_table");
const index = indexesFor(drugs, factories);
const TODAY = "2026-12-26";
const options = { organization: "City Hospital", contact: "Pharmacy", date: TODAY, replyBy: "2027-01-25" };
const MODES: RecipientMode[] = ["contract_supplier", "repackager", "unconfirmed"];
const audit = (list: Drug[]) => auditFormulary(parseFormulary(list.map((d) => d.ndc).join("\n"), index), index);
const everything = audit(drugs);
const write = (rows: typeof everything, groupBy?: GroupBy) => openQuestionSuppliers(rows, { factories, spl, companies }, TODAY, groupBy);
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

const isInjected = (d: Drug) => /INTRAVENOUS|INTRAMUSCULAR|PARENTERAL/.test(d.route ?? "");
const unlinked = drugs.filter((d) => d.factories.length === 0);
const NOT_IN_SET = /this site is not in our reviewed BSI set/i;

describe("letters to the awarded labeler", () => {
  const byLabeler = write(everything);

  it("write to the firm on the label by default", () => {
    const names = byLabeler.map((s) => s.name);
    for (const firm of [/^Hospira/, /^Fresenius Kabi/, /^Sagent/, /^WG Critical Care/, /^Teva/, /^Sandoz/, /^Baxter/, /^B\. Braun/]) expect(names.some((n) => firm.test(n)), String(firm)).toBe(true);
    for (const s of byLabeler) {
      expect(s.groupBy).toBe("labeler");
      expect(disclosureLetter(s, table, options)).toContain(`To: ${s.name}`);
    }
  });

  it("drop no product, linked or not, and least of all an injectable", () => {
    const injected = unlinked.filter(isInjected);
    expect(injected.length).toBeGreaterThan(100);
    const written = new Set(byLabeler.flatMap((s) => s.items.map((i) => i.drug.ndc)));
    expect(unlinked.filter((d) => !written.has(d.ndc)).map((d) => d.ndc)).toEqual([]);
    // Baxter's own labels now name its plant by ID, so its vancomycin bags have a site, and still get a letter.
    const baxter = drugs.filter((d) => /^Baxter/.test(d.labeler) && isInjected(d) && /vancomycin/.test(d.generic_name));
    expect(baxter.length).toBeGreaterThan(0);
    for (const d of baxter) {
      expect(d.factories.map((f) => [f.fei, f.linkage_method]), d.ndc).toEqual([["1416980", "DAILYMED_SPL"]]);
      expect(written.has(d.ndc)).toBe(true);
    }
    for (const firm of [/^Sagent/, /^B\. ?Braun/]) {
      const own = injected.filter((d) => firm.test(d.labeler));
      expect(own.length, String(firm)).toBeGreaterThan(0);
      const [first] = write(audit(own));
      const letter = disclosureLetter(first!, table, options);
      expect(letterOpenings(first!)).toContain("unlinked");
      expect(letter).toMatch(/please disclose both the finished-dose manufacturing site and the active ingredient \(API\) site/);
      expect(letter).toContain("Site on record: none in the public records we hold. Please name the finished-dose and API sites");
      expect(letter).not.toMatch(/undefined|null|NaN|\n{3}/);
      const [head, ...rows] = parseCsv(productScheduleCsv(first!, table, {}));
      expect(rows.map((r) => r[head!.indexOf("ndc")])).toEqual(expect.arrayContaining(own.map((d) => d.ndc)));
      expect(rows.every((r) => r[head!.indexOf("linked_site")] !== "")).toBe(true);
    }
  });

  it("say how many audited lines they reach, and why the rest are left out", () => {
    const rows = [...audit([unlinked[0]!, drugs.find((d) => d.factories.length > 0)!]), ...auditFormulary(parseFormulary("9999-9999\namoxicillin 500 mg", index), index)];
    expect(letterCoverage(rows, write(rows))).toEqual({ total: 4, covered: 2, unlinked: 0, settled: 0, unidentified: 2 });
    const factory = letterCoverage(rows, write(rows, "factory"));
    expect(factory).toEqual({ total: 4, covered: 1, unlinked: 1, settled: 0, unidentified: 2 });
    const html = text(renderToStaticMarkup(createElement(CoverageNote, { c: factory, groupBy: "factory" })));
    expect(html).toContain("Letters cover 1 of 4 audited lines.");
    expect(html).toContain("1 line has no linked factory, so only the awarded labeler view writes about it. 2 lines have no NDC match");
    expect(letterCoverage(everything, byLabeler)).toMatchObject({ unlinked: 0, unidentified: 0 });
  });

  it("offer both groupings", () => {
    const html = text(renderToStaticMarkup(createElement(LetterPanel, { suppliers: [], asOf: TODAY, groupBy: "labeler", onGroupBy: () => {}, coverage: letterCoverage(everything, byLabeler) })));
    for (const s of ["Awarded labeler", "Linked factory", "Letters cover"]) expect(html).toContain(s);
    expect(write(everything, "factory").every((s) => s.groupBy === "factory")).toBe(true);
  });

  it("claim nothing for EPA, and let the hospital swear to nothing", () => {
    let cited = 0;
    for (const s of [...byLabeler, ...write(everything, "factory")]) {
      for (const recipientMode of MODES) {
        const letter = disclosureLetter(s, table, { ...options, recipientMode });
        expect(letter).not.toMatch(/US EPA records show|EPA compliance flag|We verified|we (?:also )?searched|We found/i);
        expect(letter).not.toMatch(/does not change any current order|changes no order/i);
        for (const required of ["This inquiry does not disrupt active clinical supply", RECORDED, "mutual confidentiality (NDA) handling"]) expect(letter).toContain(required);
        expect(letter.split(COMPILED).length).toBeLessThanOrEqual(2);
        if (letterOpenings(s).includes("epa_flagged")) {
          cited++;
          expect(letter).toMatch(/Public US EPA ECHO records list .+ at (?:a linked facility|\d+ linked facilities) \(meeting RxFootprint's screening threshold; not an EPA agency designation\)/);
        }
      }
    }
    expect(cited).toBeGreaterThan(0);
    // The count in that sentence is the companies reviewed against the Benchmark, and never everyone in the file.
    const benchmarked = companies.filter((c) => c.amr_benchmark_2026_assessed === true).length;
    expect(benchmarked).toBeLessThan(companies.length);
    expect(BENCHMARKED_COMPANIES).toBe(benchmarked);
    expect(COMPILED).toContain(`reviewing ${benchmarked} benchmarked companies`);
  });

  it("state no WHO threshold in an FDA-only build", () => {
    const s = byLabeler.find((x) => x.items.some((i) => i.drug.is_antibiotic && i.site))!;
    const [annex, full] = [technicalAnnex(s, [], { ...options, buildMode: "fda_only" }), technicalAnnex(s, table, options)];
    const threshold = /WHO Tables? [2-5]|99%|80%|ECA < PNECres|10 times PNECeco|below PNECres|WHO Stringent, the LOQ/;
    expect(full).toMatch(threshold);
    expect(annex).not.toMatch(threshold);
    expect(annex).toContain("the discharge target you compare it with and its source");
  });
});

describe("sites that hold BSI certificates", () => {
  const holders = drugs.flatMap((d) => d.factories.filter((f) => holdsBsiCertificate(factories[f.fei]) && f.tier !== "bsi_certified" && !isLabelTextLink(f)).map((link) => ({ d, link, factory: factories[link.fei]! })));

  it("are never told that they are outside our set, in the site card, the badge text or the matrix", () => {
    expect(holders.length).toBeGreaterThan(40);
    for (const { d, link, factory } of holders) {
      const panel = text(
        renderToStaticMarkup(createElement(SitePanel, { link, factory, loading: false, source: undefined, outsideScope: false, role: "", startOpen: true, asOf: TODAY, company: null, buildMode: "full" })),
      );
      expect(panel, `${d.ndc} ${link.fei}`).not.toMatch(NOT_IN_SET);
      expect(panel).toContain(CERTIFIED_ELSEWHERE);
      const matrix = text(renderToStaticMarkup(createElement(EvidenceMatrix, { drug: { ...d, factories: [link] }, factories })));
      expect(matrix).not.toMatch(/not in our reviewed BSI set/i);
    }
  });

  it("keep the plain wording where a site really has none", () => {
    expect(siteTierMeaning("undisclosed", { evidence: [], bsi_amr: null } as never)).toMatch(NOT_IN_SET);
    const held = { evidence: [], bsi_amr: null, bsi_certificates: [{ number: "KM 1", scope: "x" }] } as never;
    for (const tier of TIERS) expect(siteTierMeaning(tier, held)).not.toMatch(NOT_IN_SET);
    expect(siteTierMeaning("undisclosed", held)).toContain(CERTIFIED_ELSEWHERE);
  });

  it("are counted apart in the audit tiles", () => {
    const { d } = holders.find((h) => h.d.factories.length === 1 && h.d.best_tier === "undisclosed")!;
    const rows = audit([d]);
    expect(certifiedElsewhere(rows[0]!, factories)).toBe(true);
    const html = text(renderToStaticMarkup(createElement(Metrics, { s: summarise(rows), epaFlagged: 0, elsewhere: 1 })));
    expect(html).toContain("a linked site holds reviewed BSI certificate(s) for other products or stages");
    expect(html).not.toContain("not in our reviewed BSI set");
  });

  it("never sit in the brief under makers with nothing, while a letter cites their certificates", () => {
    const rows = audit(drugs.filter((d) => d.is_antibiotic));
    const none = new Set<string>();
    // The brief shows five makers at a time, so each one is asked for on its own.
    for (const s of undisclosedSuppliers(rows, factories, companies)) {
      const own = audit([...new Set(s.items.map((i) => i.drug))]);
      const memo = buildExecutiveBrief({ rows: own, summary: summarise(own), companies }, factories);
      const section = memo.split("**No corporate disclosure or BSI certificates found**")[1]?.split("\n\n")[1] ?? "";
      for (const line of section.split("\n").slice(2)) none.add(line.split(" | ")[0]!.replace(/^\| /, ""));
    }
    expect(none.size).toBeGreaterThan(5);
    for (const name of none) expect(name).not.toMatch(/ACS Dobfar|Qilu Antibiotics/i);
    const bare = (s: string) => s.replace(/\\/g, "");
    const listed = new Set([...none].map(bare));
    for (const s of write(rows, "factory")) {
      const letter = disclosureLetter(s, table, options);
      if (s.items.every((i) => i.site && ["undisclosed", "hotspot_undisclosed"].includes(i.site.tier)) && listed.has(s.name)) expect(letter, s.name).not.toMatch(/KM \d+|BSI's directory lists|public company-level reporting/);
    }
  });

  it("get a table of their own in the brief", () => {
    const rows = audit(holders.filter((h) => /ACS DOBFAR/i.test(h.link.name)).map((h) => h.d));
    expect(rows.length).toBeGreaterThan(0);
    const memo = buildExecutiveBrief({ rows, summary: summarise(rows), companies }, factories);
    expect(memo.split("**Holds BSI certificates (not covering this product/stage)**")[1]).toMatch(/ACS Dobfar/i);
    expect(memo).not.toContain("not in our reviewed BSI set");
  });
});

describe("tiers", () => {
  it("rank a compliance record below a studied region, which is only context", () => {
    expect(TIERS).toEqual(["bsi_certified", "company_disclosed", "undisclosed", "hotspot_undisclosed", "epa_flagged"]);
    expect(siteTierMeaning("hotspot_undisclosed", null)).toMatch(/regional context, not a finding about this plant.*no record we hold faults the site/);
    expect(siteTierMeaning("epa_flagged", null)).toMatch(/RxFootprint’s screening threshold, not an EPA agency designation/);
    const d = drug({ ndc: "1111-1111", best_tier: "epa_flagged", factories: [site({ fei: "1", tier: "epa_flagged" })] });
    expect(evidenceMatrix(d, {}).find((r) => r.key === "regulatory_record")!.detail).toMatch(/not an EPA designation/);
  });
});
