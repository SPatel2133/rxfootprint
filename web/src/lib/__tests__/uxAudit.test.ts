import { readFileSync } from "node:fs";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import LeaderboardPage, { metadata } from "@/app/leaderboard/page";
import { filterLines, Metrics, supplyText, type LineFilter } from "@/components/Auditor";
import { CanadaMetrics, filterCanadaLines } from "@/components/CanadaAuditor";
import { ColumnMapping, columnSummary, FilterChip } from "@/components/ColumnMapping";
import { Leaderboard } from "@/components/Leaderboard";
import { letterStatus, unfilledBlanks } from "@/components/LetterPanel";
import { SiteHeader } from "@/components/SiteHeader";
import { auditCanada, summariseCanada } from "../canada/audit";
import { canadaIndex } from "../canada/search";
import { validateDataset, type DatasetName } from "../datasets";
import { auditFormulary, auditReportCsv, columnsInDoubt, formularyVolume, hasRegulatoryFlag, metricVolume, readFormulary, summarise, type Metric } from "../formulary";
import { indexesFor } from "../indexes";
import { disclosureLetter, openQuestionSuppliers } from "../letter";
import { din } from "./canadaFixtures";

const read = <K extends DatasetName>(n: K) => validateDataset(n, JSON.parse(readFileSync(`public/data/${n}.json`, "utf8")));

// Static rendering never loads a dataset. The company list needs its files to draw anything.
vi.mock("@/lib/data", async (original) => ({
  ...(await original<typeof import("@/lib/data")>()),
  useBuildMode: () => "full",
  useDataset: (name: DatasetName) => ({ state: { status: "ready", data: read(name), fallback: false }, retry: () => {} }),
}));

const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const render = (el: ReactElement) => renderToStaticMarkup(el);

const factories = read("factories");
const index = indexesFor(read("search_index"), factories);
const sample = readFormulary(readFileSync("public/data/sample_formulary.csv", "utf8"), index);
const rows = auditFormulary([...sample.lines, ...readFormulary("not a drug at all").lines], index);
const summary = summarise(rows);
const epaFlagged = rows.filter((r) => hasRegulatoryFlag(r, factories)).length;
const METRICS: Metric[] = ["certified", "disclosed", "undisclosed", "flagged", "hotspot", "option"];

describe("audit tiles", () => {
  const volume = formularyVolume(rows)!;
  const base = { s: summary, epaFlagged, volume, volumeOf: metricVolume(rows, volume, factories) };
  const tiles = (filter: LineFilter, onFilter: (f: LineFilter) => void) =>
    (Metrics({ ...base, filter, onFilter }).props as { children: ReactElement<{ label: string; count: number; onToggle: () => void }>[] }).children;

  it("list exactly the lines they count, for every tile", () => {
    const shown = tiles("all", () => {});
    expect(shown).toHaveLength(6);
    METRICS.forEach((m, i) => expect(filterLines(rows, `tile:${m}`, factories), m).toHaveLength(shown[i]!.props.count));
    for (const m of ["undisclosed", "flagged", "hotspot", "option"] as const) expect(filterLines(rows, `tile:${m}`, factories).length, m).toBeGreaterThan(0);
  });

  it("pick the right lines", () => {
    const pick = (f: LineFilter) => filterLines(rows, f, factories);
    expect(pick("tile:certified").every((r) => r.tier === "bsi_certified")).toBe(true);
    expect(pick("tile:disclosed").every((r) => r.tier === "company_disclosed")).toBe(true);
    // The tile adds two main statuses. The status alone is a filter of its own.
    expect(pick("tile:undisclosed")).toHaveLength(pick("undisclosed").length + pick("hotspot_undisclosed").length);
    expect(pick("tile:flagged").every((r) => hasRegulatoryFlag(r, factories))).toBe(true);
    expect(pick("tile:hotspot").every((r) => r.hotspot)).toBe(true);
    expect(pick("tile:option").every((r) => r.alternatives.length > 0)).toBe(true);
    expect(pick("none").map((r) => r.name)).toEqual(["not a drug at all"]);
    expect(pick("all")).toBe(rows);
  });

  it("switch on, and off again when pressed twice", () => {
    const asked: LineFilter[] = [];
    tiles("all", (f) => asked.push(f))[5]!.props.onToggle();
    tiles("tile:option", (f) => asked.push(f))[5]!.props.onToggle();
    expect(asked).toEqual(["tile:option", "all"]);
  });

  it("are buttons that lead with the count and say which one is on", () => {
    const html = render(createElement(Metrics, { ...base, filter: "tile:hotspot", onFilter: () => {} }));
    expect(html.match(/<button type="button" aria-pressed="(true|false)"/g)).toHaveLength(6);
    expect(html.match(/aria-pressed="true"[\s\S]*?<\/button>/g)?.map(text).join()).toContain("Hotspot-linked");
    const words = text(html);
    expect(words).toContain(`Equivalent with more public evidence${summary.withAlternative} of ${summary.matched} lines`);
    expect(words).toContain("% of matched lines");
    expect(words).toContain("% of formulary volume");
    expect(render(createElement(Metrics, base))).not.toContain("<button");
  });

  it("make no button of a source this build never loaded", () => {
    const html = render(createElement(Metrics, { ...base, buildMode: "fda_only", onFilter: () => {} }));
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html.match(/Not checked/g)).toHaveLength(4);
  });

  it("show a chip that clears the filter, only while one is on", () => {
    const chip = (active: boolean, count: number) => text(render(createElement(FilterChip, { active, count, onClear: () => {} })));
    expect(chip(true, 8)).toBe("Showing 8 lines · Clear filter ×");
    expect(chip(true, 1)).toBe("Showing 1 line · Clear filter ×");
    expect(chip(false, 8)).toBe("");
  });

  it("use plain words on screen and leave the report's wording alone", () => {
    const words = rows.map(supplyText);
    expect(words).toContain("No change suggested; ask at renewal");
    expect(words.some((w) => /^\d+ equivalents? with more public evidence$/.test(w ?? ""))).toBe(true);
    const csv = auditReportCsv(rows, factories, "");
    expect(csv).toContain("more_documented_option_count");
    expect(csv).toContain("Preserve supply — escalate evidence at contract renewal");
  });
});

describe("Canadian audit tiles", () => {
  const list = canadaIndex([
    din({ din: "02292270", critical_vulnerable: true, sole_din_owner_in_group: true }), din({ din: "02250276", sole_din_owner_in_group: false }),
    din({ din: "00015547", sole_din_owner_in_group: true, pnec_keys: [], ingredients: [] }),
  ]);
  const lines = auditCanada(["02292270", "02250276", "00015547", "99999999"].map((code, i) => ({ line: i + 1, code, name: null, units: 10 })), list);
  const s = summariseCanada(lines);

  it("list exactly the lines they count", () => {
    for (const [show, metric] of [["matched", s.matched], ["pnec", s.pnec], ["critical", s.critical], ["sole", s.soleOwner]] as const) {
      expect(filterCanadaLines(lines, show), show).toHaveLength(metric.lines);
    }
    expect(filterCanadaLines(lines, "critical").map((r) => r.code)).toEqual(["02292270"]);
    expect(filterCanadaLines(lines, "all")).toHaveLength(4);
  });

  it("lead with counts, and leave the figure that is zero for everybody plain", () => {
    const html = render(createElement(CanadaMetrics, { s, show: "sole", onShow: () => {} }));
    expect(html.match(/<button type="button" aria-pressed/g)).toHaveLength(4);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    const words = text(html);
    expect(words).toContain("Matched antibiotic DINs3 of 4 lines");
    expect(words).toContain("Sole DIN owner2 of 3 lines");
    expect(words).toContain("No change suggested; ask at renewal");
  });
});

describe("column mapping", () => {
  const draw = (layout: typeof sample.layout, inDoubt: boolean) =>
    render(createElement(ColumnMapping, { layout, inDoubt, matched: 25, total: 25, chosen: false, onChange: () => {}, onReset: () => {} }));
  const outer = (html: string) => /<details[^>]*>/.exec(html)![0];

  it("folds to one line when the reading is safe", () => {
    expect(columnsInDoubt(sample.layout, 25, 25)).toBe(false);
    const html = draw(sample.layout, false);
    expect(outer(html)).not.toContain("open");
    expect(text(/<summary[\s\S]*?<\/summary>/.exec(html)![0])).toBe("Read as NDC, drug name, annual units · Change");
  });

  it("names the contract columns it found, and no others", () => {
    const { layout } = readFormulary("ndc,annual_units,contract_number,contract_expiry\n0781-2613,5,G1,2027-01-01", index);
    expect(columnSummary(layout.columns)).toBe("NDC, annual units, contract number, contract expiry");
    expect(columnSummary({ ndc: null, name: null, units: null })).toBe("no known column");
  });

  it("opens by itself when the reading is in doubt", () => {
    const html = draw(sample.layout, true);
    expect(outer(html)).toContain("open");
    expect(html).toContain("More than one column looks like an NDC");
  });
});

describe("blanks in a letter", () => {
  it("counts each placeholder once, and nothing that only looks like one", () => {
    expect(unfilledBlanks("[Your Name]\n[Hospital / Health System]\n[Date], [Your Name]")).toEqual(["[Your Name]", "[Hospital / Health System]", "[Date]"]);
    expect(unfilledBlanks("[DRAFT. Confirm it. Then delete this note.] [1] [ ] [x] [USP] | | |")).toEqual([]);
    expect(unfilledBlanks("")).toEqual([]);
    expect(letterStatus("From: [Organization name]")).toBe("1 blank to fill");
  });

  it("reads the real letters, down to one that is ready", () => {
    const table = read("pnec_table");
    const suppliers = openQuestionSuppliers(rows, { factories, spl: null, companies: read("companies") }, "2026-12-26");
    expect(suppliers.length).toBeGreaterThan(5);
    const dates = { date: "2026-12-26", replyBy: "2027-01-25", recipient: "Sandoz" };
    for (const s of suppliers) {
      const status = (organization: string, contact: string, o: object = {}) => letterStatus(disclosureLetter(s, table, { ...dates, recipientMode: "contract_supplier", organization, contact, ...o }));
      expect(status("", "")).toBe("2 blanks to fill");
      expect(status("", "", { recipient: "" })).toBe("3 blanks to fill");
      expect(status("City Hospital", "")).toBe("1 blank to fill");
      expect(status("City Hospital", "Pharmacy")).toBe("Ready to send");
      expect(status("City Hospital", "Pharmacy", { recipientMode: "unconfirmed" })).toBe("Confirm the recipient, then delete the draft note");
    }
  });
});

describe("company openness", () => {
  it("is the name in the header, shortened where six links share a phone screen, at the old address", () => {
    const html = render(createElement(SiteHeader));
    expect(html.match(/>(Company openness|Openness)</g)).toEqual([">Openness<", ">Company openness<"]);
    expect(html).toContain('href="/leaderboard"');
    expect(text(html)).not.toContain("Leaderboard");
  });

  it("heads the page, with what it measures right below", () => {
    const html = text(render(createElement(LeaderboardPage)));
    expect(metadata.title).toBe("Company openness");
    expect(html).toMatch(/^Company openness on antibiotic wastewater\s*It measures openness, not pollution\./);
    expect(html).not.toMatch(/leaderboard/i);
  });

  it("puts search, filters and the companies before the Benchmark", () => {
    const html = render(createElement(Leaderboard));
    const at = ['aria-label="Find a company"', 'aria-label="Filter companies"', "<table", "in our reviewed BSI set.", "What the 2026 AMR Benchmark found"].map((s) => html.indexOf(s));
    expect(at[0]).toBeGreaterThan(0);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(html.lastIndexOf("</ul>")).toBeLessThan(at[4]!);
  });
});
