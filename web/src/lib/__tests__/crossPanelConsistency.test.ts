import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { COMPANIES_WARNING, CompaniesWarning } from "@/components/Auditor";
import { RoleText } from "@/components/DrugDrawer";
import { LabelProse } from "@/components/LabelDeclarations";
import { Dossier } from "@/components/Leaderboard";
import { LetterPanel } from "@/components/LetterPanel";
import { RegulatoryOrders, WastewaterDestination } from "@/components/Orders";
import { parseCsv } from "../csv";
import { validateDataset, type DatasetName } from "../datasets";
import { declaresApi, evidenceMatrix, evidenceVerdict, siteRole, siteRoleText, type SiteRole } from "../evidence";
import { auditFormulary, auditReportCsv, hasRegulatoryFlag, parseFormulary } from "../formulary";
import { indexesFor } from "../indexes";
import { byPriority, disclosureLetter, letterOpenings, openQuestionSuppliers, productScheduleCsv, technicalAnnex, type RecipientMode, type Supplier } from "../letter";
import { ORDER_CAVEAT } from "../orders";
import { apiDeclarations, fdfDeclarations, splFor } from "../spl";
import type { Company, Factory, FactoryMap, RegulatoryOrder } from "../types";
import { drug, site } from "./fixtures";

/** Every product in the index: the matrix, the site cards, the letters and the schedule must tell one story. */
const read = <K extends DatasetName>(n: K) => validateDataset(n, JSON.parse(readFileSync(`public/data/${n}.json`, "utf8")));
const drugs = read("search_index");
const factories = read("factories");
const spl = read("spl_evidence");
const companies = read("companies");
const table = read("pnec_table");
const TODAY = "2026-12-25";
const options = { organization: "City Hospital", contact: "Pharmacy", date: TODAY, replyBy: "2027-01-24" };
const MODES: RecipientMode[] = ["contract_supplier", "repackager", "unconfirmed"];

const index = indexesFor(drugs, factories);
const everyProduct = auditFormulary(parseFormulary(drugs.map((d) => d.ndc).join("\n"), index), index);
const suppliers = openQuestionSuppliers(everyProduct, { factories, spl, companies }, TODAY, "factory");
const byLabeler = openQuestionSuppliers(everyProduct, { factories, spl, companies }, TODAY);

const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'");
const card = (role: SiteRole) => text(renderToStaticMarkup(createElement(RoleText, { role, labelState: "ready", labelNamesOthers: false, apiKnown: true, fdaOnly: false })));
const same = (a: string | null | undefined, b: string) => a?.replace(/^0+/, "") === b.replace(/^0+/, "");

describe("declared roles", () => {
  it("agree between the label, the matrix, the site card and the letter for every product and site", () => {
    const contradictions: string[] = [];
    let declared = 0;
    for (const d of drugs) {
      const label = splFor(spl, d.ndc);
      const matrix = evidenceMatrix(d, factories, { spl });
      const status = (key: string) => matrix.find((r) => r.key === key)!.status;
      for (const link of d.factories) {
        const role = siteRole(d, link, spl);
        const [shown, written] = [card(role), siteRoleText(role)];
        const labelSays = {
          api: label !== null && [...apiDeclarations(label), ...apiDeclarations(label, "source")].some((x) => same(x.fei, link.fei)),
          fdf: label !== null && [...fdfDeclarations(label), ...fdfDeclarations(label, "source")].some((x) => same(x.fei, link.fei)),
        };
        const fail = (what: string) => contradictions.push(`${d.ndc} ${link.fei}: ${what}`);
        if (labelSays.api || labelSays.fdf) {
          declared++;
          if (/Not specified/.test(shown)) fail("the card says not specified");
          if (/not specified/.test(written)) fail("the letter says not specified");
          if (labelSays.fdf && !/MANUFACTURE/.test(shown + written)) fail("manufacture is missing");
          if (labelSays.fdf && status("fdf_identity") === "unresolved") fail("the matrix leaves the finished-dose site open");
          if (labelSays.api && status("api_identity") === "unresolved") fail("the matrix leaves the API site open");
        } else if (/finished-dose manufacturer/i.test(shown)) fail("the card claims manufacture that no label declares");
        if (/Not specified/.test(shown) !== (written === "role not specified")) fail("the card and the letter differ");
        // Where no label confirms a historical record, the matrix keeps the item open but still names the site.
        if (role.makesApi && !/as (an )?API maker|for API manufacture/.test(matrix.find((r) => r.key === "api_identity")!.detail)) fail("the card names an API maker the matrix does not");
        if (role.makesApi && /API maker undisclosed/.test(evidenceVerdict(d, matrix, spl).text)) fail("the verdict denies the API maker on the card");
      }
    }
    expect(contradictions).toEqual([]);
    // The number of cards that used to deny what the matrix above them said.
    expect(declared).toBeGreaterThan(1300);
  });

  it("reach the letters and schedules unchanged", () => {
    const byNdc = new Map(drugs.map((d) => [d.ndc, d]));
    let checked = 0;
    for (const s of suppliers) {
      const [head, ...rows] = parseCsv(productScheduleCsv(s, [], {}));
      const at = (row: string[], c: string) => row[head!.indexOf(c)]!;
      expect(rows).toHaveLength(s.items.length);
      for (const row of rows) {
        const d = byNdc.get(at(row, "ndc"))!;
        const link = d.factories.find((f) => f.fei === at(row, "fei"))!;
        expect(at(row, "site_role_on_record")).toBe(siteRoleText(siteRole(d, link, spl)));
        checked++;
      }
      // The page itself carries the same words for the first product.
      const letter = disclosureLetter(s, [], { ...options, recipientMode: "contract_supplier" });
      const top = byPriority(s)[0]![0]!;
      expect(letter).toContain(`(FEI ${top.site!.fei}); ${siteRoleText(siteRole(top.drug, top.site!, spl))}`);
    }
    expect(checked).toBeGreaterThan(3000);
  });

  it("say why a site has none, without denying what was never read", () => {
    const none: SiteRole = { basis: "none", operations: [], makesApi: false, makesFdf: false };
    const show = (labelState: "loading" | "error" | "ready", labelNamesOthers = false) =>
      text(renderToStaticMarkup(createElement(RoleText, { role: none, labelState, labelNamesOthers, apiKnown: false, fdaOnly: false })));
    expect(show("loading")).toBe("Checking the FDA label…");
    expect(show("error")).toContain("did not load, so they were not checked");
    expect(show("ready", true)).toContain("declares other facilities for this product, not this one");
    expect(show("ready")).toContain("The site that made the active ingredient is unresolved");
  });
});

describe("verdict", () => {
  it("counts exactly what the matrix below it shows, for every product", () => {
    for (const d of drugs) {
      const rows = evidenceMatrix(d, factories, { spl });
      const v = evidenceVerdict(d, rows, spl);
      const applicable = rows.filter((r) => !r.unchecked && !r.notApplicable);
      expect(v.headline).toBe(`${applicable.filter((r) => r.status === "documented").length} of ${applicable.length} evidence questions answered by public records`);
      const status = (key: string) => rows.find((r) => r.key === key)!.status;
      const apiRow = rows.find((r) => r.key === "api_identity")!;
      expect(v.points.includes("API maker undisclosed") || v.points.includes("API maker not named (FDA label not yet read)")).toBe(apiRow.status === "unresolved" && !d.factories.some(declaresApi));
      if (apiRow.notFetched) expect(v.points.includes("API maker not named (FDA label not yet read)")).toBe(apiRow.status === "unresolved" && !d.factories.some(declaresApi));
      else expect(v.points.includes("API maker undisclosed")).toBe(apiRow.status === "unresolved" && !d.factories.some(declaresApi));
      expect(v.points.some((p) => /declares finished-dose site|Finished-dose site documented/.test(p))).toBe(status("fdf_identity") === "documented");
    }
  });

  it("reads as one sentence, and counts only what this build checked", () => {
    const qilu = drugs.find((d) => d.ndc === "67184-1007")!;
    expect(evidenceVerdict(qilu, evidenceMatrix(qilu, factories, { spl }), spl).text).toMatch(/^\d of 5 evidence questions answered by public records — Label declares finished-dose site; API maker undisclosed/);
    expect(evidenceVerdict(qilu, evidenceMatrix(qilu, factories, { spl, buildMode: "fda_only" }), spl).headline).toMatch(/of 3 evidence questions/);
  });
});

describe("letters", () => {
  const INTERNAL = /report card|overview|broader wording|reviewed by hand|provisional(?! targets)|never certifies|confirm the .* independently|despite/i;
  const lettersOf = (s: Supplier) => MODES.map((recipientMode) => disclosureLetter(s, table, { ...options, recipientMode }));

  it("carry no reviewer's note about any benchmarked company", () => {
    expect(companies.length).toBeGreaterThanOrEqual(14);
    const base = suppliers[0]!;
    for (const company of companies) {
      const own = [...suppliers.filter((s) => s.company?.slug === company.slug), { ...base, company }];
      for (const s of own) {
        for (const letter of [...lettersOf(s), technicalAnnex(s, table, options)]) {
          expect(letter.match(INTERNAL)?.[0], company.name).toBeUndefined();
          for (const note of [company.public_disclosure_note, company.amr_benchmark_summary]) if (note) expect(letter).not.toContain(note);
        }
      }
      const page = text(renderToStaticMarkup(createElement(Dossier, { c: company, sites: [], factories: { status: "loading" }, onRetry: () => {} })));
      expect(page).not.toMatch(/report card|overview/i);
    }
  });

  it("stay short whatever the supplier, because the schedule carries the list", () => {
    expect(suppliers.length).toBeGreaterThan(300);
    const lengths = suppliers.map((s) => disclosureLetter(s, table, { ...options, recipientMode: "contract_supplier" }).length).sort((a, b) => a - b);
    expect(lengths[Math.floor(lengths.length / 2)]).toBeLessThan(5800);
    // The longest quotes an EPA record, a tribunal order and company reporting for one maker of 300 products.
    expect(lengths.at(-1)).toBeLessThan(10_500);
    // A repackager of 500 products by many makers adds a cover letter to all of that.
    for (const s of byLabeler) expect(disclosureLetter(s, table, options).length, s.name).toBeLessThan(12_000);
    for (const s of [...suppliers, ...byLabeler]) for (const letter of lettersOf(s)) expect(letter).not.toMatch(/undefined|NaN|\bnull\b|\n{3}/);
  });

  it("put the words of the page together with their spaces", () => {
    const html = text(renderToStaticMarkup(createElement(LetterPanel, { suppliers: [], asOf: TODAY, buildMode: "full" })));
    expect(html).toContain("Each letter starts from what we found, whether that is a certificate");
    expect(html).not.toMatch(/,(?=[a-z])/);
  });

  it("do not hide that the company file is missing", () => {
    expect(COMPANIES_WARNING).toBe("Company disclosure summaries could not be loaded — letters omit corporate reporting context");
    const html = renderToStaticMarkup(createElement(CompaniesWarning, { failed: true, onRetry: () => {} }));
    expect(html).toContain('role="alert"');
    expect(html).toContain(COMPANIES_WARNING);
    expect(html).toContain("Try again");
    expect(renderToStaticMarkup(createElement(CompaniesWarning, { failed: false, onRetry: () => {} }))).toBe("");
    // This is what the warning is about: without the file, the same supplier's letter says less.
    const withFile = suppliers.find((s) => s.company?.reporting_channel === "partial_public")!;
    const without = openQuestionSuppliers(everyProduct, { factories, spl, companies: null }, TODAY, "factory").find((s) => s.key === withFile.key)!;
    expect(without.company).toBeNull();
    expect(disclosureLetter(without, table, options)).not.toContain("Others reached the AMR Benchmark in confidence");
  });
});

describe("regulators' orders", () => {
  const order: RegulatoryOrder = {
    case_id: "O.A. No. 90/2013", authority: "National Green Tribunal, Southern Zone", order_type: "closure_direction", order_date: "2021-07-12",
    finding_summary: "The board found discharge outside the consent.", status: "Complied, reopened", appeal_status: "No appeal found", penalty_inr_lakh: 12.5,
    match_basis: "Name and plot number", source_url: "https://example.org/order.pdf", document_sha256: "ab".repeat(32), last_checked: "2026-12-20",
  };
  const plain = site({ fei: "7", name: "Plant Seven", tier: "undisclosed" });
  const d = drug({ ndc: "1111-1111", best_tier: "undisclosed", factories: [plain], evidence_summary: { regulatory_record: "unresolved" } });
  const factory = {
    fei: "7", name: "Plant Seven", evidence: [], bsi_amr: null, epa_echo: null, company_slug: null, regulatory_orders: [order],
    wastewater_destination: { type: "shared_cetp", facility_name: "PETL, Patancheru", region_id: "patancheru_bollaram", source_note: "Listed as a member unit." },
  } as unknown as Factory;
  const map: FactoryMap = { "7": factory };
  const ix = indexesFor([d], map);
  const rows = auditFormulary(parseFormulary("1111-1111", ix), ix);

  it("show the case, its status and appeal, the source and the limit of what it proves", () => {
    const html = renderToStaticMarkup(createElement("div", null, createElement(RegulatoryOrders, { factory }), createElement(WastewaterDestination, { factory })));
    for (const s of [order.case_id, order.authority, order.status, order.appeal_status, order.finding_summary, order.document_sha256, ORDER_CAVEAT, "Closure direction, Jul 12, 2021", "₹12.5 lakh (₹1,250,000)", 'href="https://example.org/order.pdf"', "PETL, Patancheru", "Listed as a member unit."]) expect(html).toContain(s);
    expect(html).not.toMatch(/polluter/i);
    expect(ORDER_CAVEAT).toBe("Permit/consent breach — not an antibiotic effluent measurement");
    expect(renderToStaticMarkup(createElement(RegulatoryOrders, { factory: { ...factory, regulatory_orders: [] } }))).toBe("");
  });

  it("reach the matrix, the audit, the report and the letter, each with the same caveat", () => {
    expect(evidenceMatrix(d, map).find((r) => r.key === "regulatory_record")).toMatchObject({ status: "compliance_flag", detail: expect.stringMatching(/O\.A\. No\. 90\/2013.*measures no antibiotic/) });
    expect(hasRegulatoryFlag(rows[0]!, map)).toBe(true);
    expect(hasRegulatoryFlag(rows[0]!, null)).toBe(false);
    const [supplier] = openQuestionSuppliers(rows, { factories: map }, TODAY);
    expect(letterOpenings(supplier!)).toEqual(["regulatory_order"]);
    for (const out of [auditReportCsv(rows, map, ""), disclosureLetter(supplier!, [], options), productScheduleCsv(supplier!, [], {})]) for (const s of [order.case_id, order.appeal_status, ORDER_CAVEAT]) expect(out).toContain(s);
  });

  it("are quoted in full in the letter, and told once when a case names several plants", () => {
    const cleared = { ...order, finding_summary: "The board charged compensation. The inspection saw no effluent leaving the site.", status: "Paid. A later case is pending." };
    const both = drug({ ndc: "2222-2222", best_tier: "undisclosed", factories: [plain, site({ fei: "8", name: "Plant Seven", tier: "undisclosed" })] });
    const two: FactoryMap = { "7": { ...factory, regulatory_orders: [cleared] }, "8": { ...factory, fei: "8", regulatory_orders: [cleared] } };
    const list = indexesFor([both], two);
    const letter = disclosureLetter(openQuestionSuppliers(auditFormulary(parseFormulary("2222-2222", list), list), { factories: two }, TODAY)[0]!, [], options);
    for (const s of ["The inspection saw no effluent leaving the site.", "A later case is pending.", "The same case names Plant Seven, Hyderabad, India (FEI 8)."]) expect(letter).toContain(s);
    expect(letter.split(order.case_id)).toHaveLength(2);
  });

  it("stay apart from a name that only the label's text gives", () => {
    const html = renderToStaticMarkup(createElement(LabelProse, { maker: { text: "Acme Ltd, Hyderabad", role: "manufactured_by", country_mentioned: "IN", section: "Package label" } }));
    for (const s of ["Label prose (unverified site link)", "Manufactured by", "Acme Ltd, Hyderabad", "India", "not a facility ID"]) expect(text(html).replace(/\s+/g, " ")).toContain(s);
  });
});

it("does not speak of linked sites where a product has none", () => {
  const bare = drug({ ndc: "1111-1111", best_tier: "undisclosed", factories: [], site_link_status: "unlinked_fda_listed" });
  for (const d of [bare, ...drugs.filter((x) => x.factories.length === 0).slice(0, 200)]) {
    for (const r of evidenceMatrix(d, factories, { spl })) if (r.status === "unresolved") expect(r.detail, `${d.ndc} ${r.key}`).not.toMatch(/linked sites|every linked/);
    expect(evidenceVerdict(d, evidenceMatrix(d, factories, { spl }), spl).points[0]).toBe("No source links this product to a factory");
  }
});

it("quotes a label once, without repeating its own opening words", () => {
  const show = (words: string) => text(renderToStaticMarkup(createElement(LabelProse, { maker: { text: words, role: "manufactured_by", country_mentioned: null, section: "" } })));
  expect(show("Manufactured by: Acme").match(/Manufactured by/g)).toHaveLength(1);
  expect(show("Acme, Pune").match(/Manufactured by/g)).toHaveLength(1);
});

it("says nothing of a company it never loaded", () => {
  const company = { slug: "x", name: "X" } as Company;
  expect(() => letterOpenings({ ...suppliers[0]!, company })).not.toThrow();
});
