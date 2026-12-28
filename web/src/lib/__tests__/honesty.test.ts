import { readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EverydayGapChart, gapBars } from "@/components/EverydayGapChart";
import { HeroFinding } from "@/components/Findings";
import { LevelTag } from "@/components/ui";
import { API_STATUS_LABEL, CABINET_PRESETS, cabinetTweetText, drugTweetText, exampleListing, GAP_CAVEAT, NOT_ADVICE, summarizeCabinet, xIntentUrl } from "../cabinet";
import { CATEGORY_LABELS } from "../categories";
import { validateDataset } from "../datasets";
import { decodeEveryday, validateEverydayPayload } from "../everyday";
import { evidenceMatrix, evidenceVerdict, plainAnswer, SAFETY_LINE } from "../evidence";
import { antibioticLabels, linkedMedicaidShare } from "../findings";
import { pageMetadata } from "../metadata";
import { buildSearch, searchDrugs } from "../search";
import { conditionCategory, PHARMACY_NOTE, pharmacyIn } from "../searchHelp";
import { GAP_MEANING, isLinked, LEVEL_INFO, recordStatus, siteFlags, TIER_INFO } from "../tiers";
import type { DrugCategory } from "../types";

const read = (n: string): unknown => JSON.parse(readFileSync(`public/data/${n}.json`, "utf8"));
const factories = validateDataset("factories", read("factories"));
const base = validateDataset("search_index", read("search_index"));
const everyday = decodeEveryday(validateEverydayPayload(read("everyday")), factories);
const catalog = [...base, ...everyday];
const summary = validateDataset("meta", read("meta")).everyday_summary!;
const labels = antibioticLabels(base);
const words = (html: string) => html.replace(/<\/(li|p|div|dt|dd|h2|summary)>/g, " ").replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const chart = (category: "all" | DrugCategory) => words(renderToStaticMarkup(createElement(EverydayGapChart, { summary, category, labels })));
const isNamed = (d: (typeof catalog)[number]) => Boolean(d.api_site_declared || d.evidence_summary?.api_identity === "documented");

describe("the accountability chart", () => {
  it("measures linked products, and never offers our own selection as a finding", () => {
    for (const category of Object.keys(CATEGORY_LABELS) as ("all" | DrugCategory)[]) {
      const b = summary.categories[category];
      const bars = gapBars(summary, category, labels)!;
      expect(bars.base, category).toBe(category === "antibiotics" ? b.total : b.linked);
      const { named, checkedNotNamed, notCheckedYet } = bars.api;
      expect(named + checkedNotNamed + notCheckedYet, category).toBe(bars.base);
      const text = chart(category);
      if (category === "antibiotics") expect(text).toContain("3,829 (85.6%)");
      else {
        expect(text, category).toContain(`registered factory ${b.linked.toLocaleString("en-US")} products, the full bar`);
        expect(text, category).toContain("This is not the share of all US prescriptions that link to a factory");
        expect(text, category).toContain(`${b.unlinked.toLocaleString("en-US")} prescription listing`);
      }
      expect(text, category).toContain("None found in the sources we checked");
      expect(text, category).toContain("proves neither pollution nor clean operations");
      expect(text, category).not.toMatch(/gaps in the public record|96\.6%/);
    }
    expect(chart("all")).toContain("share of 35,390 factory-linked prescription products");
    expect(chart("all")).toContain("1,242 prescription listings with no factory on record, and 56,670 over-the-counter listings");
  });

  it("splits the maker bar the way the data does, label by label", () => {
    const count = (rows: typeof catalog) => ({
      named: rows.filter(isNamed).length,
      checkedNotNamed: rows.filter((d) => !isNamed(d) && d.spl_status !== "not_fetched").length,
      notCheckedYet: rows.filter((d) => !isNamed(d) && d.spl_status === "not_fetched").length,
    });
    const linked = catalog.filter(isLinked);
    expect(gapBars(summary, "all", labels)!.api).toEqual(count(linked));
    expect(gapBars(summary, "antibiotics", labels)!.api).toEqual(count(base.filter((d) => d.is_antibiotic)));
    expect(gapBars(summary, "pain", labels)!.api).toEqual(count(linked.filter((d) => !d.is_antibiotic && d.category === "pain")));
    // No everyday label has been read, so none of them was checked and found blank.
    expect(gapBars(summary, "heart", labels)!.api.checkedNotNamed).toBe(0);
    expect(chart("heart")).toContain("Checked, not named: 0 (0%)");
  });
});

describe("the headline", () => {
  const html = renderToStaticMarkup(createElement(HeroFinding, { initial: { apiUnknown: 1, linked: 2, unlinked: 0, leads: 0, labelText: 0, everyday: summary, linkedRxPct: linkedMedicaidShare(catalog, summary.medicaid_rx_all_us_total), asOf: "2026-12-25" } }));
  it("is one figure and one plain sentence, with the counting rules behind it", () => {
    const [front, rules] = html.split("<details");
    expect(words(front!)).toMatch(/^For 97\.6% of everyday US prescription generics we could link to a factory, .+ the chemical that makes a medicine work\. We have not read any of their FDA labels yet\. A label may still name one\./);
    // The sentence is true only while this count is zero.
    expect(everyday.filter((d) => isLinked(d) && d.spl_status !== "not_fetched")).toHaveLength(0);
    expect(words(front!)).not.toMatch(/Medicaid|87\.5|36,632/);
    expect(words(rules!)).toContain("35,390 products here link to a factory");
    expect(words(rules!)).toContain("1,242 more listings have no factory on record: 642 antibiotics and 600 of the most-prescribed other products");
    expect(words(rules!)).toContain("The factory-linked products cover 68.9% of 2025 US Medicaid outpatient prescriptions. With the unlinked listings, everything you can search here covers 87.5%.");
    expect(html).toContain("Dec 25, 2026");
  });
  it("tells the truth about the Medicaid share: the linked products cover less", () => {
    const rx = (rows: typeof catalog) => rows.reduce((s, d) => s + (d.medicaid_rx_2025 ?? 0), 0);
    expect(((100 * rx(catalog)) / summary.medicaid_rx_all_us_total).toFixed(1)).toBe("87.5");
    expect((100 * rx(catalog.filter(isLinked))) / summary.medicaid_rx_all_us_total).toBeLessThan(70);
  });
});

describe("missing data", () => {
  it("is said to prove neither of the two things", () => {
    for (const t of [SAFETY_LINE, GAP_MEANING, TIER_INFO.undisclosed.meaning]) {
      expect(t).toMatch(/not (?:proof|evidence) of pollution/);
      expect(t).toMatch(/not (?:proof|evidence) of clean operations/);
    }
  });

  it("is not told as a finished search when nobody has read the label", () => {
    const d = everyday.find((x) => x.factories.length === 0 && /ozempic/i.test(x.brand_name ?? ""))!;
    const text = plainAnswer(d, evidenceMatrix(d, factories), null);
    expect(text).toContain("not linked to a factory in ProPublica’s generic-drug file");
    expect(text).toContain("we have not read its DailyMed FDA label");
    expect(text).not.toMatch(/No public record we found/);
    expect(evidenceVerdict(d, evidenceMatrix(d, factories), null).points[0]).toBe("Not linked in ProPublica’s generic factory file; FDA label not yet read");
  });

  it("does not wear the green of a certificate", () => {
    const named = recordStatus(everyday.find((d) => d.api_site_declared && siteFlags(d).length === 0)!);
    expect(named.short).toBe("Ingredient maker named");
    expect(named.badge + named.dot).not.toMatch(/emerald|green/);
    expect(named.meaning).toContain("We found no independent wastewater certification");
    expect(TIER_INFO.bsi_certified.badge).toMatch(/emerald/);
    expect(recordStatus(everyday.find((d) => d.factories.length > 0 && !d.api_site_declared && siteFlags(d).length === 0)!).short).toBe("Ingredient maker not named");
    expect(readFileSync("src/components/EverydayContextPanel.tsx", "utf8")).not.toMatch(/emerald/);
  });
});

it("says in view what a record is about: this site, its parent or its surroundings", () => {
  for (const [level, said] of [["facility_verified", "this site"], ["company_disclosed", "parent company, not this site alone"], ["regional_hotspot_context", "surrounding area, not this site"]] as const) {
    const html = renderToStaticMarkup(createElement(LevelTag, { level }));
    expect(words(html)).toBe(`${LEVEL_INFO[level].label}: ${said}`);
    expect(html).not.toContain("title=");
  }
});

describe("a search that is not a drug name", () => {
  it("knows a pharmacy from a maker", () => {
    for (const [q, name] of [["CVS", "CVS"], ["walgreens pharmacy", "Walgreens"], ["Rite Aid", "Rite Aid"], ["Express Scripts", "Express Scripts"], ["target", "Target"]] as const) expect(pharmacyIn(q), q).toBe(name);
    for (const q of ["", "teva", "cvs amoxicillin", "constructor", "__proto__"]) expect(pharmacyIn(q), q).toBeNull();
    expect(PHARMACY_NOTE).toContain("not the manufacturer");
  });
  it("leads from a condition to a category", () => {
    for (const [q, c] of [["blood pressure", "heart"], ["High blood pressure medicine", "heart"], ["hypertension", "heart"], ["pain", "pain"], ["fever", "pain"], ["cholesterol", "cholesterol"], ["diabetes", "diabetes"], ["depression", "mental_health"], ["anxiety", "mental_health"], ["heartburn", "stomach"], ["acid reflux", "stomach"], ["asthma", "breathing"], ["allergy", "breathing"], ["thyroid", "hormones"], ["seizure", "nerve"], ["infection", "antibiotics"]] as const) expect(conditionCategory(q), q).toBe(c);
    for (const q of ["", "lisinopril", "pain killer x", "toString", "__proto__"]) expect(conditionCategory(q), q).toBeNull();
  });
});

describe("what a reader shares", () => {
  const url = "https://rxfootprint.vercel.app/cabinet#items=" + Array(12).fill("12345-1234").join(",");
  /** X counts a link as 23, and at most every character outside ASCII as 2. */
  const weight = (text: string) => 23 + [...text.slice(0, -url.length)].reduce((n, c) => n + (c.codePointAt(0)! < 128 ? 1 : 2), 0);
  const unread = catalog.filter((d) => isLinked(d) && !isNamed(d) && d.spl_status === "not_fetched");

  it("never calls an unread label undisclosed", () => {
    expect(API_STATUS_LABEL.notCheckedYet).toBe("Not checked yet");
    expect(Object.values(API_STATUS_LABEL).join()).not.toMatch(/undisclosed/i);
    const cabinet = summarizeCabinet(unread.slice(0, 12), factories);
    expect(cabinet.api).toMatchObject({ named: 0, checkedNotNamed: 0, notCheckedYet: 12 });
    expect(cabinetTweetText(cabinet, url)).toContain("12 not checked yet");
    expect(drugTweetText(unread[0]!, factories, url)).toContain("FDA label not checked yet");
    for (const f of ["src/components/CabinetCheck.tsx", "src/components/CabinetPicker.tsx", "src/components/CabinetSummary.tsx", "src/components/ShareControls.tsx", "src/lib/cabinet.ts", "src/lib/shareCard.ts"]) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(/undisclosed/i);
    }
  });

  it("fits every product's post on X, with the caveat, one link and no word of switching", () => {
    const posts = [...catalog.map((d) => drugTweetText(d, factories, url)), ...[0, 1, 12].map((n) => cabinetTweetText(summarizeCabinet(catalog.slice(0, n), factories), url))];
    const bad = posts.filter((t) => weight(t) > 280 || t.split("http").length !== 2 || !t.includes("Gaps prove neither pollution nor clean operations. Don't stop or switch a medicine over this. http")
      || /\b(alternatives?|equivalents?|interchangeable|same as|generic for|instead of|safer|switch to|undisclosed)\b/i.test(t));
    expect(bad).toEqual([]);
    expect([...new URL(xIntentUrl(posts[0]!)).searchParams]).toEqual([["text", posts[0]]]);
    expect(GAP_CAVEAT).toContain("neither pollution nor clean operations");
    expect(NOT_ADVICE).toMatch(/^Not medical advice/);
  });

  it("offers an example that is one plain listing of the preset's own ingredient", () => {
    const index = buildSearch(catalog);
    for (const preset of CABINET_PRESETS) {
      const d = exampleListing(searchDrugs(index, preset.query), preset)!;
      expect(d.generic_name.toLowerCase(), preset.label).toMatch(new RegExp(`^${preset.generic}(?!.*(,|;| and ))`));
    }
    const ozempic = CABINET_PRESETS.find((p) => p.id === "ozempic")!;
    expect(exampleListing(searchDrugs(index, "Ozempic"), ozempic)!.brand_name).toMatch(/ozempic/i);
    expect(exampleListing([], ozempic)).toBeNull();
  });

  it("previews every shared page with a large card and a 1200 by 630 PNG", () => {
    for (const name of ["home", "cabinet", "map", "audit"]) {
      const image = `/og/${name}.png`;
      const meta = pageMetadata(`/${name}`, name, "", { image, imageAlt: "Alt" });
      expect(meta.twitter).toMatchObject({ card: "summary_large_image", images: [image] });
      expect(meta.openGraph?.images).toEqual([{ url: image, width: 1200, height: 630, type: "image/png", alt: "Alt" }]);
      const png = readFileSync(`public${image}`);
      expect([png.toString("latin1", 1, 4), png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual(["PNG", 1200, 630]);
    }
  });
});

describe("studied places", () => {
  const places = validateDataset("communities", read("communities"));
  const isTarget = (k: string) => /pnec/.test(k);

  it("never tells a permit summary as an affected community or a measurement", () => {
    const records = places.filter((c) => c.evidence_kind === "regulatory_records");
    expect(records).toHaveLength(7);
    for (const c of records) {
      expect(`${c.name} ${c.summary}`, c.id).not.toMatch(/affected|communit/i);
      expect(c.summary, c.id).toContain("do not measure drug residues");
      expect([c.studies, c.key_contaminants], c.id).toEqual([[], []]);
    }
  });

  it("gives a target only to one measured antibiotic, and never to a total or another medicine", () => {
    const antibiotics = new Set(validateDataset("pnec_table", read("pnec_table")).map((p) => p.generic_name.toLowerCase()));
    let compared = 0;
    for (const c of places) {
      expect(Object.keys(c).filter(isTarget), c.id).toEqual([]);
      for (const s of c.studies.filter((x) => Object.keys(x).some(isTarget))) {
        compared++;
        expect(antibiotics.has(s.measured_api!.toLowerCase()), `${c.id} ${s.measured_api}`).toBe(true);
        expect(s.measured_ng_l, c.id).toBeGreaterThan(0);
      }
    }
    expect(compared).toBe(10);
  });

  it("offers the home page link with the number of places, and no number in a build without them", () => {
    const hero = (communities: number | null) => words(renderToStaticMarkup(createElement(HeroFinding, { initial: { apiUnknown: 1, linked: 2, unlinked: 0, leads: 0, labelText: 0, everyday: summary, communities } })));
    expect(hero(places.length)).toContain(`Water studies & hubs (${places.length + (read("hotspots") as unknown[]).length} places)`);
    expect(hero(0)).toContain("Methods & regional studies");
    expect(hero(null)).toContain("Affected communities");
    for (const n of [0, null]) expect(hero(n)).not.toMatch(/\d+ places/);
  });

  it("keeps the old lime out of every page", () => {
    for (const dir of ["src/app", "src/components"]) {
      for (const f of readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((x) => /\.(tsx?|css)$/.test(x))) expect(readFileSync(`${dir}/${f}`, "utf8"), f).not.toMatch(/e4f222|f5ff78/i);
    }
  });
});
