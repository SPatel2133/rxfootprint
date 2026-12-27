import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CanadaDrugDetails, CORPORATE_TITLE, LITERATURE_TITLE, LiteratureTarget } from "@/components/CanadaDrugDrawer";
import { SitePanel } from "@/components/DrugDrawer";
import { ResultRow } from "@/components/DrugLookup";
import { EpaRecord } from "@/components/EpaRecord";
import { LabelDeclarations, LabelProse } from "@/components/LabelDeclarations";
import { Dossier, ReviewGroups } from "@/components/Leaderboard";
import { WastewaterDestination } from "@/components/Orders";
import { AndaLead, EPRTR_TITLE, EprtrArchive, LEAD_TITLE, MULTI_SITE_WARNING } from "@/components/SiteRecords";
import { findAlternatives } from "../alternatives";
import { buildExecutiveBrief } from "../brief";
import { validateCanada } from "../canada/datasets";
import { validateDataset, type DatasetName } from "../datasets";
import { caveatText, countCaveat } from "../epa";
import { evidenceMatrix, evidenceVerdict, isFlagged, linkCaveat, plainAnswer } from "../evidence";
import { accountabilityFindings, unlinkedText } from "../findings";
import { auditFormulary, auditReportCsv, parseFormulary, summarise } from "../formulary";
import { indexesFor } from "../indexes";
import { benchmarkYear, COMPANY_FILTERS, companyGroups, isBenchmarked, reviewBasis, worldwideLabel } from "../leaderboard";
import { disclosureLetter, letterOpenings, openQuestionSuppliers } from "../letter";
import { licenseTerms } from "../licensing";
import { destinationText, orderedSites } from "../orders";
import { matchesFilter } from "../search";
import { bsiScope, isLabelTextLink, LABEL_TEXT_MEANING, LABEL_TEXT_TAG, parentOnlyText } from "../tiers";
import type { Drug, Factory, FactoryLink } from "../types";
import { drug, site } from "./fixtures";

const read = <K extends DatasetName>(n: K) => validateDataset(n, JSON.parse(readFileSync(`public/data/${n}.json`, "utf8")));
const drugs = read("search_index");
const factories = read("factories");
const companies = read("companies");
const spl = read("spl_evidence");
const table = read("pnec_table");
const meta = read("meta");
const dins = validateCanada("drugs", JSON.parse(readFileSync("public/data/canada/drugs.json", "utf8")));
const canadaMeta = validateCanada("meta", JSON.parse(readFileSync("public/data/canada/meta.json", "utf8")));
const index = indexesFor(drugs, factories);

const render = <P extends object>(type: React.FunctionComponent<P>, props: P) => renderToStaticMarkup(createElement(type, props));
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").replace(/ ([.,:])/g, "$1");
const panel = (d: Drug | undefined, link: FactoryLink, factory: Factory) =>
  words(render(SitePanel, {
    drug: d, link, factory, loading: false, source: undefined, outsideScope: false, role: "", startOpen: true, asOf: "2026-12-26",
    company: companies.find((c) => c.slug === factory.company_slug) ?? null, buildMode: "full",
  }));
const audit = (list: Drug[]) => auditFormulary(parseFormulary(list.map((d) => d.ndc).join("\n"), index), index);
const options = { organization: "City Hospital", contact: "Pharmacy", date: "2026-12-26", replyBy: "2027-01-25" };
const letters = (list: Drug[], groupBy: "labeler" | "factory") =>
  openQuestionSuppliers(audit(list), { factories, spl, companies }, options.date, groupBy).map((s) => ({ s, text: disclosureLetter(s, table, options) }));

describe("the 44 companies", () => {
  const filter = (id: string) => companies.filter(COMPANY_FILTERS.find((f) => f.id === id)!.test);
  const dossier = (slug: string) => words(render(Dossier, { c: companies.find((c) => c.slug === slug)!, sites: [], factories: { status: "loading" }, onRetry: () => {} }));

  it("load, and General ESG only finds the 23 newly read companies that report nothing on antibiotic limits", () => {
    expect(companies).toHaveLength(44);
    expect(meta.counts.companies).toBe(44);
    const general = filter("general_esg");
    expect(COMPANY_FILTERS.find((f) => f.id === "general_esg")!.label).toBe("General ESG only");
    expect(general).toHaveLength(23);
    for (const c of general) {
      expect(isBenchmarked(c), c.name).toBe(false);
      expect(c.public_quantitative_reporting, c.name).toBe(false);
      expect(c.report_title && c.report_url, c.name).toBeTruthy();
    }
  });

  it("keep the 14 Benchmark reviews apart from the 30 others, none of which publishes results", () => {
    const g = companyGroups(companies);
    expect(g).toEqual({
      total: 44, benchmarked: 14, ownReports: 30, ownReportsWithResults: 0,
      earlier: [{ name: "Lupin", year: "2018" }, { name: "Dr. Reddy’s Laboratories", year: "2018" }],
    });
    const text = words(render(ReviewGroups, { companies }));
    expect(text).toContain("14 of 44 companies were reviewed against the AMR Benchmark. For Lupin and Dr. Reddy’s Laboratories that rests on its 2018 edition, not the 2026 one.");
    expect(text).toContain("0 of the other 30 publish results against antibiotic limits (PNEC) in what we read of their own reports.");
    for (const c of companies) expect(reviewBasis(c).includes("AMR Benchmark"), c.name).toBe(isBenchmarked(c));
    expect(benchmarkYear(companies.find((c) => c.slug === "sandoz")!)).toBe("2026");
  });

  it("say which sites a statement covers, and treat a ZLD claim as a claim", () => {
    expect(dossier("jb-chemicals")).toMatch(/merged into Torrent Pharmaceuticals on 8 July 2026.*Which sites this covers The ZLD claim comes from a company that has since been dissolved/);
    expect(dossier("alembic")).toMatch(/Which sites this covers The ZLD and "0ppb" claims cover API units only\. They do not cover the Panelav formulation site/);
    for (const c of companies) {
      const text = dossier(c.slug);
      expect(text, c.name).not.toMatch(/undefined|null|NaN/);
      expect(text.includes("Claims zero liquid discharge (ZLD)"), c.name).toBe(typeof c.zld_claimed === "boolean");
      if (c.facility_coverage_note) expect(text, c.name).toContain(c.facility_coverage_note.slice(0, 60));
      if (!isBenchmarked(c)) expect(text, c.name).toContain("nothing here is a Benchmark assessment");
    }
    expect(dossier("alembic")).toContain("A claim is not evidence that an antibiotic limit is met");
    expect(dossier("encube")).toContain("No such claim found");
  });

  it("do not read a directory nobody searched as a zero", () => {
    const micro = companies.find((c) => c.slug === "micro-labs")!;
    expect(micro.bsi_company_certificate_count).toBeNull();
    expect(worldwideLabel(micro)).toBe("BSI directory not searched");
    expect(dossier("micro-labs")).toContain("was not searched for Micro Labs, so whether it holds a certificate is unknown");
    expect(worldwideLabel(companies.find((c) => c.slug === "qilu")!)).toBe("Certificates held worldwide");
  });
});

describe("links that rest on label text", () => {
  const linked = drugs.flatMap((d) => d.factories.filter(isLabelTextLink).map((link) => ({ d, link, factory: factories[link.fei]! })));

  it("pass on nothing from the site: no flag, order, certificate, company report or option", () => {
    expect(linked).toHaveLength(meta.counts.unconfirmed_prose_links!);
    // The data must hold what could leak, or this proves nothing.
    expect(linked.filter((x) => x.factory.epa_echo).length).toBeGreaterThan(10);
    expect(linked.filter((x) => x.factory.bsi_amr).length).toBeGreaterThan(5);
    expect(linked.filter((x) => x.factory.evidence.some((e) => e.level === "company_disclosed")).length).toBeGreaterThan(5);
    for (const { d, link, factory } of linked) {
      expect([isFlagged(link), link.bsi_certified === true, link.hotspot_id ?? null, link.tier], d.ndc).toEqual([false, false, null, "undisclosed"]);
      expect(orderedSites([link], factories)).toEqual([]);
      expect(bsiScope(d, factories)).toBe("not_certified");
      for (const f of ["bsi", "epa", "hotspot"] as const) expect(matchesFilter(d, f, () => false)).toBe(false);
      for (const key of ["certificate_scope", "company_reporting", "regulatory_record"]) {
        for (const opts of [{ spl }, { spl, site: link }]) {
          const row = evidenceMatrix(d, factories, opts).find((r) => r.key === key)!;
          expect(row.status, `${d.ndc} ${key}`).toBe("unresolved");
          expect(row.detail, `${d.ndc} ${key}`).toMatch(/^The only tie to a site is text printed on a label, which no facility ID confirms/);
        }
      }
      const text = panel(d, link, factory);
      expect(text, d.ndc).toContain(LABEL_TEXT_TAG);
      expect(text, d.ndc).toContain(LABEL_TEXT_MEANING);
      expect(text, d.ndc).not.toMatch(/US EPA record|EPA compliance flag|Company wastewater reporting|KM \d+|E-PRTR|Wastewater goes to|not in our reviewed BSI set|publishes/);
    }
    const offered = new Set(drugs.flatMap((d) => findAlternatives(d, index.equivalents).map((a) => a.drug.ndc)));
    for (const { d } of linked) expect(offered.has(d.ndc), d.ndc).toBe(false);
  });

  it("would pass nothing on even if every record of the site were bad", () => {
    const link = site({ fei: "9", tier: "undisclosed", linkage_method: "SPL_PROSE_UNIQUE_FEI", prose_match_unconfirmed: true });
    const factory = {
      ...factories["3005890568"]!, fei: "9", hotspot_id: null, bsi_amr: { certified: true, scope: "amoxicillin", source_url: "", verified_at: "", certificates: [{ number: "KM 9", scope: "amoxicillin", valid_until: "2020-01-01" }] },
      regulatory_orders: [{ case_id: "O.A. 9", authority: "NGT", order_date: "2021-01-01", finding_summary: "x" }],
    } as unknown as Factory;
    const d = drug({ ndc: "1111-1111", best_tier: "undisclosed", factories: [link] });
    expect(evidenceMatrix(d, { 9: factory }).map((r) => r.status)).toEqual(Array(5).fill("unresolved"));
    expect(panel(d, link, factory)).not.toMatch(/KM 9|O\.A\. 9|renewal|formal action|Cerovene, Inc.*penalties/i);
  });

  it("are named as text in the row, the answer, the audit export and the letter", () => {
    const { d, link } = linked[0]!;
    expect(words(render(ResultRow, { drug: d, factories, onOpen: () => {} }))).toContain(LABEL_TEXT_TAG);
    expect(plainAnswer(d, evidenceMatrix(d, factories, { spl }), spl)).toMatch(/^Text on the label names a maker and place that match .+, but no facility ID confirms the link\./);
    expect(evidenceVerdict(d, evidenceMatrix(d, factories, { spl }), spl).points[0]).toBe("Linked only by unconfirmed label text");
    expect(linkCaveat(d)).toMatch(/brings no certificate, company reporting, EPA record or order/);
    expect(auditReportCsv(audit([d]), factories, "2026-12-26", spl)).toContain(`FEI ${link.fei}; unconfirmed label-text match`);
    const prose = render(LabelProse, { maker: spl[d.ndc]!.label_prose_maker!, match: spl[d.ndc]!.prose_site_match });
    expect(words(prose)).toContain("which we list below as an unconfirmed link");
  });

  it("open a letter that asks the labeler to confirm, and never one about disclosure or a flag", () => {
    const list = linked.map((x) => x.d);
    for (const groupBy of ["labeler", "factory"] as const) {
      const written = letters(list, groupBy);
      expect(written.length).toBeGreaterThan(10);
      for (const { s, text } of written) {
        expect(letterOpenings(s), s.name).toEqual(["label_text"]);
        expect(text, s.name).toContain("No facility ID confirms it. Please confirm or correct the finished-dose site");
        expect(text, s.name).toContain("matched by label text only, please confirm");
        expect(text, s.name).not.toMatch(/public company-level reporting|EPA ECHO|BSI's (?:public )?directory lists|no current public company disclosure/);
      }
    }
    const rows = audit(list);
    const memo = buildExecutiveBrief({ rows, summary: summarise(rows), companies }, factories);
    expect(memo).toContain("None among the lines matched by NDC.");
    expect(memo).toContain("tied to a factory only by a maker and place printed on a label");
  });
});

describe("subsidiaries whose parent reports", () => {
  const owned = Object.values(factories).filter((f) => f.parent_disclosure_unconfirmed);
  const withSite = (fei: string) => drugs.flatMap((d) => d.factories.filter((f) => f.fei === fei && !isLabelTextLink(f)).map((link) => ({ d, link })));

  it("show who owns them and earn no disclosure", () => {
    expect(owned).toHaveLength(5);
    for (const f of owned) {
      const parent = companies.find((c) => c.slug === f.company_slug)!;
      expect(["bsi_certified", "company_disclosed"], f.name).not.toContain(f.tier);
      const text = panel(undefined, site({ fei: f.fei, tier: f.tier, epa_violation_flag: false }), f);
      expect(text).toContain(parentOnlyText(parent.name));
      expect(text).not.toMatch(/The parent company publishes some information/);
      const page = words(render(Dossier, { c: parent, sites: [f], factories: { status: "ready", data: factories, fallback: false }, onRetry: () => {} }));
      expect(page).toContain("Parent ownership only.");
    }
  });

  it("never lend the parent's reporting to a product or a letter", () => {
    let checked = 0;
    for (const f of owned) {
      for (const { d, link } of withSite(f.fei)) {
        const row = evidenceMatrix(d, factories, { spl, site: link }).find((r) => r.key === "company_reporting")!;
        expect(row.status).toBe("unresolved");
        if (d.is_antibiotic) expect(row.detail).toContain("nothing we read shows that they cover the linked site");
        else expect(row.notApplicable).toBe(true);
        if (!d.is_antibiotic || d.factories.length > 1) continue;
        for (const { s, text } of letters([d], "factory")) {
          expect(s.company, d.ndc).toBeNull();
          expect(letterOpenings(s)).not.toContain("company_disclosed");
          expect(text).not.toContain("public company-level reporting");
          expect(text).toContain("nothing in the records shows that they cover that site");
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(5);
  });
});

describe("same-application leads", () => {
  const leads = drugs.filter((d) => d.anda_leads);
  const show = (d: Drug) => words(render(AndaLead, { leads: d.anda_leads, factories }));

  it("are 88 of the 642 unlinked products, and the page counts say so", () => {
    const f = accountabilityFindings(drugs);
    expect([f.unlinked, f.leads, f.unlinked - f.leads]).toEqual([meta.counts.unlinked_antibiotics, meta.counts.unlinked_with_application_lead, meta.counts.unlinked_without_lead]);
    expect(unlinkedText(f.unlinked, f.leads)).toBe("642 with no factory on record (88 with a same-application lead, 554 with no lead)");
    expect(unlinkedText(3, 0)).toBe("3 with no factory on record");
    expect(leads.every((d) => d.factories.length === 0)).toBe(true);
  });

  it("say that they are no site link, and warn when the application names several sites", () => {
    expect(LEAD_TITLE).toContain("not a direct NDC site link");
    for (const d of leads) {
      const text = show(d);
      expect(text, d.ndc).toContain(LEAD_TITLE);
      expect(text.includes(MULTI_SITE_WARNING), d.ndc).toBe(d.anda_leads!.multi_site);
      expect(text).toContain("We attach no certificate, tier, EPA record or order from it");
      expect(text).not.toMatch(/EPA compliance flag|Company Disclosed|BSI AMR Certified|undefined/);
      expect(words(render(ResultRow, { drug: d, factories, onOpen: () => {} }))).toMatch(/no factory on record Same-application lead only/);
    }
    expect(leads.filter((d) => d.anda_leads!.multi_site)).toHaveLength(8);
    expect(render(AndaLead, { leads: null, factories })).toBe("");
  });
});

describe("the EU register archive", () => {
  const archived = Object.values(factories).filter((f) => f.eprtr_archive);

  it("shows the years and the caveat with every figure", () => {
    expect(archived).toHaveLength(14);
    expect(EPRTR_TITLE).toContain("2007–2019");
    for (const f of archived) {
      const text = words(render(EprtrArchive, { archive: f.eprtr_archive }));
      expect(text, f.name).toContain(`${EPRTR_TITLE} Historical archive (2007–2019). Tracks general industrial pollutants only; no antibiotic APIs are reported in E-PRTR.`);
      expect(text.includes("That is not a zero"), f.name).toBe(f.eprtr_archive!.water_releases.length === 0 || f.eprtr_archive!.wastewater_transfers.length === 0);
      expect(text).toContain("Archived EEA data file");
      expect(text).not.toMatch(/undefined|null|NaN/);
    }
    const kundl = drugs.find((d) => d.ndc === "0781-1852")!;
    expect(panel(kundl, kundl.factories[0]!, factories["3002806523"]!)).toContain(EPRTR_TITLE);
    expect(render(EprtrArchive, { archive: null })).toBe("");
  });

  it("is refused without its caveat", () => {
    const { caveat: _, ...bare } = archived[0]!.eprtr_archive!;
    expect(() => validateDataset("factories", { x: { ...archived[0]!, eprtr_archive: bare } })).toThrow(/eprtr_archive/);
  });
});

describe("EPA caveats", () => {
  const noted = Object.values(factories).filter((f) => f.epa_echo?.epa_caveat_note);

  it("stand beside the counts they qualify", () => {
    expect(noted).toHaveLength(24);
    for (const f of noted) {
      const text = words(render(EpaRecord, { echo: f.epa_echo!, flagged: f.epa_violation_flag === true }));
      expect(text, f.name).toContain(`Read with care ${words(caveatText(f.epa_echo!)!)}`);
    }
    const cerovene = words(render(EpaRecord, { echo: factories["3005890568"]!.epa_echo!, flagged: true }));
    expect(cerovene).toContain("they are one RCRA case");
    expect(words(render(EpaRecord, { echo: factories["1610287"]!.epa_echo!, flagged: false }))).toContain("the same company family, not the same legal entity");
  });

  it("travel with the counts into the letter and the brief", () => {
    // Baxter's flag rests on three quarters, exactly at the threshold. Whoever reads the count should read that too.
    const own = drugs.find((d) => d.ndc === "0338-3551")!;
    const note = countCaveat(factories["1416980"]!.epa_echo!)!;
    expect(note).toMatch(/exactly at the threshold/);
    for (const groupBy of ["labeler", "factory"] as const) expect(letters([own], groupBy)[0]!.text).toContain(note);
    const rows = audit([own]);
    expect(buildExecutiveBrief({ rows, summary: summarise(rows), companies }, factories)).toContain("exactly at the threshold");
    // How a record was matched is for the page. A letter gets the part about the counts.
    expect(countCaveat(factories["2246963"]!.epa_echo!)).toMatch(/^The 12 CWA quarters/);
  });

  it("do not call a site below the threshold when only the product's link is unconfirmed", () => {
    const text = words(render(EpaRecord, { echo: factories["3005890568"]!.epa_echo!, flagged: false, siteFlagged: true }));
    expect(text).toContain("The site meets our threshold for a compliance flag. This product does not carry it");
    expect(text).not.toContain("Below our threshold");
  });
});

describe("the rest of the new fields", () => {
  it("names an industrial park plant and links the document behind it", () => {
    const plants = Object.values(factories).filter((f) => f.wastewater_destination);
    expect(plants).toHaveLength(9);
    const cspc = factories["2000021110"]!;
    expect(destinationText(cspc)).toMatch(/^Industrial park wastewater plant: Shijiazhuang Xingrong/);
    const html = render(WastewaterDestination, { factory: cspc });
    expect(words(html)).toContain("an industrial park or municipal wastewater plant");
    expect(html).toContain('href="https://xzspj.sjz.gov.cn/');
  });

  it("shows both steps of a two-step source chain", () => {
    const two = drugs.filter((d) => d.factories.some((f) => f.linkage_method === "DAILYMED_SPL_SOURCE_2HOP"));
    expect(two).toHaveLength(14);
    for (const d of two) {
      const e = spl[d.ndc]!;
      expect(e.source_chain).toHaveLength(2);
      const text = words(render(LabelDeclarations, { drug: d, evidence: e }));
      expect(text).toContain(`This label names ${e.source_chain![0]} as its source, and that product’s label names ${e.source_chain![1]}`);
      expect(text).not.toContain("one step only");
      expect(plainAnswer(d, evidenceMatrix(d, factories, { spl }), spl)).toContain("which names a source of its own");
    }
  });

  it("lists the two CC BY sources under their own licence", () => {
    for (const licensing of [meta.data_licensing, null]) {
      const row = (id: string) => licenseTerms(licensing).find((t) => t.id === id)!;
      expect(row("eea_eprtr")).toMatchObject({ license: "CC BY 4.0", url: "https://www.eea.europa.eu/en/legal-notice" });
      expect(row("kneis_2025")).toMatchObject({ license: "CC BY 4.0", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC12395333/" });
    }
  });
});

describe("Canada", () => {
  const page = (din: string) => words(render(CanadaDrugDetails, { drug: dins.find((d) => d.din === din)!, meta: canadaMeta }));

  it("gives company reporting for 247 DINs in a panel that names no factory", () => {
    const withContext = dins.filter((d) => d.corporate_context);
    expect([withContext.length, canadaMeta.counts.corporate_context_dins]).toEqual([247, 247]);
    const html = render(CanadaDrugDetails, { drug: dins.find((d) => d.din === "02292270")!, meta: canadaMeta });
    const text = words(html.split('aria-label="Corporate-level reporting"')[1]!.split("</section>")[0]!);
    expect(text).toContain(CORPORATE_TITLE);
    expect(text).toMatch(/Company Sandoz Reporting Partly public/);
    expect(text).not.toMatch(/\bFEI\b|Kundl|Austria|certified/);
    expect(html).toContain('href="/leaderboard"');
    expect(page("02292270")).toContain("Factory Not public in Canada");
    expect(page("02480522")).not.toContain(CORPORATE_TITLE);
  });

  it("holds five research values, none for an ingredient that WHO or AMRIA covers", () => {
    const literature = dins.filter((d) => d.literature_pnec);
    expect(literature.map((d) => d.literature_pnec!.ingredient).sort()).toEqual(["dalbavancin", "delafloxacin", "delafloxacin", "pyrazinamide", "rifabutin"]);
    for (const d of literature) {
      expect(d.pnec_keys).toEqual([]);
      expect(table.some((p) => p.generic_name.toLowerCase() === d.literature_pnec!.ingredient)).toBe(false);
    }
  });
});

describe("the research value block", () => {
  it("prints the method word for word and warns where the data is thin", () => {
    for (const d of dins.filter((x) => x.literature_pnec)) {
      const text = words(render(LiteratureTarget, { pnec: d.literature_pnec }));
      expect(text).toContain(LITERATURE_TITLE);
      expect(text).toContain("conversion factor 0.004 (equal to dividing by 250); does not use an assessment factor and is not directly comparable to WHO 2024 or AMRIA targets.");
      expect(text.includes("High uncertainty"), d.din).toBe(["rifabutin", "pyrazinamide"].includes(d.literature_pnec!.ingredient));
      expect(text).not.toMatch(/\bFEI\b|PNEC-MIC/);
    }
    expect(render(LiteratureTarget, { pnec: null })).toBe("");
  });

  it("is refused without its method, as is company reporting that could pass for a site record", () => {
    const [value, context] = [dins.find((d) => d.literature_pnec)!, dins.find((d) => d.corporate_context)!];
    expect(() => validateCanada("drugs", [{ ...value, literature_pnec: { ...value.literature_pnec!, method_note: "PNEC" } }])).toThrow(/literature_pnec/);
    expect(() => validateCanada("drugs", [{ ...context, corporate_context: { ...context.corporate_context!, note: "" } }])).toThrow(/corporate_context/);
    expect(() => validateCanada("drugs", [{ ...context, corporate_context: { ...context.corporate_context!, fei: "1" } }])).toThrow(/fei/);
  });
});
