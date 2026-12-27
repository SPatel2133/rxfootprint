import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CABINET_PRESETS, MAX_CABINET_ITEMS, cabinetPath, cabinetTweetText, drugTweetText, exampleNote,
  parseCabinetParam, readCabinetLink, serializeCabinetParam, storeCabinet, storedCabinet, summarizeCabinet, unconfirmedNote, withProduct, xIntentUrl,
} from "../cabinet";
import { parseCsv } from "../csv";
import { validateDataset } from "../datasets";
import { decodeEveryday, validateEverydayPayload } from "../everyday";
import { auditFormulary, auditReportCsv, parseFormulary } from "../formulary";
import { indexesFor } from "../indexes";
import { pageMetadata, HOME_TITLE } from "../metadata";
import { apiStatus, flagsBesideBadge, makerStatus, recordStatus, SITE_FLAG, siteFlags } from "../tiers";
import type { Drug, FactoryLink } from "../types";

const read = (name: string): unknown => JSON.parse(readFileSync(`public/data/${name}.json`, "utf8"));
const sites = validateDataset("factories", read("factories"));
const drugs = [...validateDataset("search_index", read("search_index")), ...decodeEveryday(validateEverydayPayload(read("everyday")), sites)];
const link = (fei: string, country = "US"): FactoryLink => ({
  fei, name: "Example factory", country, city: null, region: null, linkage_method: "FEI", tier: "undisclosed",
});
const product = (ndc: string, overrides: Partial<Drug> = {}): Drug => ({
  ndc, generic_name: "atorvastatin calcium", brand_or_product_name: null, labeler: "Example",
  dosage_form: "TABLET", route: "ORAL", strength: "80 mg", is_antibiotic: false,
  pnec_ng_l: null, te_code: null, anda: null, best_tier: "undisclosed", factories: [link("a")],
  ...overrides,
});

const own = (...ndcs: string[]) => ndcs.map((ndc) => ({ ndc, example: false }));

describe("cabinet links", () => {
  it("keeps only exact product NDCs, in selection order, with no label or package data", () => {
    expect(parseCabinetParam(null)).toEqual([]);
    expect(parseCabinetParam(undefined)).toEqual([]);
    const raw = " 0169-4130,12345-1111,0169-4130,foo,12345-001,1234-123,12345-123-01,012341234,<script>,,12345-001&x=1";
    expect(parseCabinetParam(raw)).toEqual(own("0169-4130", "12345-1111", "12345-001"));
    expect(serializeCabinetParam(own("0169-4130", "0169-4130", "bad", "12345-001"))).toBe("0169-4130,12345-001");
    for (const d of drugs) if (parseCabinetParam(d.ndc)[0]?.ndc !== d.ndc) throw new Error(d.ndc);
  });

  it("caps selections after deduplication and provides all the requested searches", () => {
    const keys = drugs.slice(0, 15).map((d) => d.ndc);
    expect(MAX_CABINET_ITEMS).toBe(12);
    expect(parseCabinetParam([keys[0], ...keys].join(","))).toEqual(own(...keys.slice(0, 12)));
    expect(serializeCabinetParam(own(...keys))).toBe(keys.slice(0, 12).join(","));
    expect(CABINET_PRESETS.map((p) => p.label)).toEqual(["Lipitor", "Metformin", "Lisinopril", "Zoloft", "Ozempic", "Ibuprofen", "Amoxicillin", "Levothyroxine", "Omeprazole", "Gabapentin", "Amlodipine", "Albuterol"]);
    expect(CABINET_PRESETS.find((p) => p.id === "ibuprofen")?.note).toContain("OTC");
  });

  it("marks an example with a tilde, and still reads the older links without one", () => {
    const entries = [{ ndc: "60505-2579", example: true }, { ndc: "23155-759", example: false }];
    expect(serializeCabinetParam(entries)).toBe("~60505-2579,23155-759");
    expect(parseCabinetParam("~60505-2579,23155-759")).toEqual(entries);
    expect(parseCabinetParam("60505-2579,23155-759")).toEqual(own("60505-2579", "23155-759"));
    expect(readCabinetLink("~~60505-2579,~,60505-2579~")).toEqual({ entries: [], unrecognized: 3, overflow: 0 });
    expect(new URLSearchParams(cabinetPath(entries).split("#")[1]).get("items")).toBe("~60505-2579,23155-759");
  });

  it("says what it left out", () => {
    expect(readCabinetLink("junk")).toEqual({ entries: [], unrecognized: 1, overflow: 0 });
    expect(readCabinetLink(" 0169-4130 ,, 0169-4130,")).toEqual({ entries: own("0169-4130"), unrecognized: 0, overflow: 0 });
    expect(readCabinetLink(drugs.slice(0, 14).map((d) => d.ndc).join(","))).toMatchObject({ unrecognized: 0, overflow: 2 });
  });

  it("puts the products behind the hash, where no server sees them", () => {
    expect(cabinetPath(own("0169-4130"))).toBe("/cabinet#items=0169-4130");
    expect(cabinetPath([])).toBe("/cabinet");
    for (const f of ["components/CabinetCheck.tsx", "components/CabinetSummary.tsx", "components/DrugDrawer.tsx", "components/Auditor.tsx", "lib/cabinet.ts"]) {
      expect(readFileSync(`src/${f}`, "utf8"), f).not.toContain("?items=");
    }
  });

  it("adds to the list, and lets a matched bottle replace its example", () => {
    const held = [{ ndc: "60505-2579", example: true }];
    expect(withProduct(held, "23155-759")).toEqual([...held, { ndc: "23155-759", example: false }]);
    expect(withProduct(held, "60505-2579")).toEqual(own("60505-2579"));
  });
});

describe("the cabinet this tab remembers", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("comes back as it was stored, and goes when it is emptied", () => {
    const kept = new Map<string, string>();
    vi.stubGlobal("sessionStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) });
    storeCabinet([{ ndc: "60505-2579", example: true }, ...own("23155-759")]);
    expect([...kept]).toEqual([["rxfootprint:cabinet", "~60505-2579,23155-759"]]);
    expect(storedCabinet()).toBe("~60505-2579,23155-759");
    storeCabinet([]);
    expect(storedCabinet()).toBeNull();
  });
  it("survives a browser that refuses storage", () => {
    const refuse = () => { throw new Error("SecurityError"); };
    vi.stubGlobal("sessionStorage", { getItem: refuse, setItem: refuse, removeItem: refuse });
    expect(() => storeCabinet(own("23155-759"))).not.toThrow();
    expect(storedCabinet()).toBeNull();
  });
});

describe("product and site denominators", () => {
  it("counts a shared FEI once and each product once per country, including missing countries", () => {
    const a = product("1111-1234", { factories: [link("us"), link("other"), link("us"), link("in", "IN")] });
    const b = product("2222-1234", { factories: [link("other"), link("none", "")], is_antibiotic: true });
    const result = summarizeCabinet([a, a, b], null, { queries: { [a.ndc]: "Lipitor" }, examples: new Set([b.ndc]) });
    expect(result).toMatchObject({
      totalItems: 2, linkedItems: 2, unlinkedItems: 0, uniqueFeis: ["us", "other", "in", "none"],
      exampleCount: 1, unconfirmedItems: 0, unconfirmedFeis: [], siteRecordsComplete: false, drugSpecificWastewaterCount: 0,
      countries: [
        { country: "United States", siteCount: 2, drugCount: 2 },
        { country: "Country unknown", siteCount: 1, drugCount: 1 },
        { country: "India", siteCount: 1, drugCount: 1 },
      ],
    });
    expect(result.perItem[0]).toMatchObject({ title: "Atorvastatin calcium", subtitle: "80 mg · tablet · oral · Example", siteCount: 3, countryList: ["United States", "India"] });
    expect(result.perItem[0]!.brandNote).toContain("not sold as Lipitor");
  });

  it("keeps unread labels separate from checked labels, named records and unlinked listings", () => {
    const result = summarizeCabinet([
      product("1111-1111", { api_site_declared: true, spl_status: "not_fetched" }),
      product("1111-1112", { evidence_summary: { api_identity: "documented" } }),
      product("1111-1113", { factories: [{ ...link("b"), api_mfr: true }] }),
      product("1111-1114", { spl_status: "no_operations" }),
      product("1111-1115", { spl_status: "not_fetched" }),
      product("1111-1116"),
      product("1111-1117", { factories: [], api_site_declared: true }),
    ], null);
    expect(result.api).toEqual({ named: 3, checkedNotNamed: 1, notCheckedYet: 2, unlinked: 1 });
    expect(result.perItem.map((i) => i.apiStatus)).toEqual(["named", "named", "named", "checkedNotNamed", "notCheckedYet", "notCheckedYet", "unlinked"]);
  });

  it.each(["epa_echo", "tri_2025", "eprtr_archive"] as const)("counts %s by linked product and excludes weak matches", (key) => {
    const site = Object.values(sites).find((s) => s[key])!;
    const f = { ...link(site.fei), epa_violation_flag: true };
    const result = summarizeCabinet([
      product("1111-1234", { factories: [f, f] }),
      product("1111-1235", { factories: [f] }),
      product("1111-1236", { factories: [{ ...f, prose_match_unconfirmed: true }] }),
      product("1111-1237", { factories: [{ ...f, unconfirmed_address_match: true }] }),
    ], sites);
    expect(result.siteRecordsCount).toBe(2);
    expect(result.perItem.map((row) => row.flags)).toEqual([["epa_screening"], ["epa_screening"], [], []]);
    expect(result.perItem.map((row) => row.unconfirmedOnly)).toEqual([false, false, true, true]);
    expect(result).toMatchObject({ unconfirmedItems: 2, unconfirmedFeis: [] });
    expect(summarizeCabinet([product("1111-1238", { factories: [{ ...f, unconfirmed_address_match: true }, link("b")] })], sites)).toMatchObject({ unconfirmedItems: 0, unconfirmedFeis: [site.fei] });
  });

  it("keeps an Indian order apart from an EPA flag, on every product that has one", () => {
    const ibuprofen = drugs.find((d) => d.ndc === "59651-362")!;
    expect(siteFlags(ibuprofen, sites)).toEqual(["indian_order"]);
    expect(flagsBesideBadge(ibuprofen, sites)).toEqual(["indian_order"]);
    expect(SITE_FLAG.indian_order.label).toBe("Indian pollution-board order at a linked site");
    expect(SITE_FLAG.epa_screening.note).toBe("Linked site meets our EPA screening threshold (not an EPA designation).");
    expect(SITE_FLAG.indian_order.note).toBe("Indian pollution-board order on file for a linked site (not a wastewater measurement).");
    // The answer is the same before the factory file arrives.
    expect(drugs.filter((d) => siteFlags(d, sites).join() !== siteFlags(d).join()).map((d) => d.ndc)).toEqual([]);
    expect(drugs.filter((d) => siteFlags(d, sites).includes("indian_order")).length).toBeGreaterThan(1000);
    // An order belongs to its site, and not to another site of the same product.
    expect(siteFlags({ ...ibuprofen, factories: [link("a")] }, {})).toEqual([]);
  });

  it("names an order in the audit CSV for the site that has it, and never in a tier column", () => {
    const mixed = drugs.find((d) => d.ndc === "0615-8015")!;
    const ordered = mixed.factories.filter((f) => sites[f.fei]?.regulatory_orders?.length).map((f) => f.fei);
    expect(ordered).toEqual(["3007373532"]);
    expect(mixed.factories.length).toBeGreaterThan(1);
    const index = indexesFor(drugs, sites);
    const [head, ...rows] = parseCsv(auditReportCsv(auditFormulary(parseFormulary("0615-8015\n59651-362", index), index), sites, ""));
    for (const row of rows) {
      const cell = (name: string) => row[head!.indexOf(name)];
      expect(`${cell("accountability_tier")} ${cell("all_site_tiers")}`).not.toMatch(/order/i);
      expect(cell("regulatory_orders")).toMatch(/^FEI \d+: /);
    }
    expect([...rows[0]![head!.indexOf("regulatory_orders")]!.matchAll(/FEI (\d+):/g)].map((m) => m[1])).toEqual(ordered);
    expect(drugs.filter((d) => !d.is_antibiotic && /order/i.test(recordStatus(d, sites).label))).toEqual([]);
  });

  it("answers who made the ingredient apart from the factory link", () => {
    const read = product("1111-1111", { factories: [], spl_status: "no_operations" });
    expect([apiStatus(read), makerStatus(read)]).toEqual(["unlinked", "checkedNotNamed"]);
    expect(makerStatus(product("1111-1112", { factories: [] }))).toBe("notCheckedYet");
    expect(drugTweetText(read, null, "https://x.test/")).toContain("No factory on record. FDA label checked, no active ingredient maker named.");
  });

  it("reconciles the full catalog with the published totals", () => {
    const counts = { named: 0, checkedNotNamed: 0, notCheckedYet: 0, unlinked: 0 };
    for (let i = 0; i < drugs.length; i += MAX_CABINET_ITEMS) {
      const { api } = summarizeCabinet(drugs.slice(i, i + MAX_CABINET_ITEMS), sites);
      for (const key of Object.keys(counts) as (keyof typeof counts)[]) counts[key] += api[key];
    }
    const summary = validateDataset("meta", read("meta")).everyday_summary!;
    expect(counts.named).toBe(summary.categories.all.api_named);
    expect(counts.unlinked).toBe(summary.unlinked_products);
    expect(counts.notCheckedYet).toBe(drugs.filter((d) => d.factories.length && !d.api_site_declared && d.evidence_summary?.api_identity !== "documented" && d.spl_status === "not_fetched").length);
    expect(counts.checkedNotNamed + counts.notCheckedYet).toBe(summary.linked_api_unknown_count);
  });
});

describe("sharing", () => {
  const url = "https://rxfootprint.vercel.app/cabinet#items=" + "~12345-1234,".repeat(12);
  const check = (tweet: string) => {
    expect(tweet.endsWith(url)).toBe(true);
    const weight = [...tweet.slice(0, -url.length)].reduce((n, c) => n + (c.charCodeAt(0) < 128 ? 1 : 2), 0);
    expect(weight + 23).toBeLessThanOrEqual(280);
    expect(tweet).toContain("Gaps prove neither pollution nor clean operations. Don't stop or switch a medicine over this. http");
  };
  it("protects both the source caveat and the link when names are long or double-weighted", () => {
    for (const generic_name of ["metformin", "界".repeat(52), "x".repeat(800)]) {
      const tweet = drugTweetText(product("12345-1234", { generic_name }), null, url);
      check(tweet);
      expect(tweet).toContain("FDA label not checked yet");
    }
    const items = drugs.slice(0, 12).map((d) => product(d.ndc, { spl_status: "no_operations" }));
    const tweet = cabinetTweetText(summarizeCabinet(items, null), url);
    check(tweet);
    expect(tweet).toContain("12 checked, not named");
    expect(tweet).not.toContain("not checked yet");
  });
  it("leads with two countries at most, then the exact counts", () => {
    const abroad = product("1111-1111", { factories: [link("1", "IN"), link("2", "IN"), link("3", "JO"), link("4", "CN"), link("5", "")] });
    const weak = product("1111-1112", { factories: [{ ...link("6", "IN"), unconfirmed_address_match: true }] });
    const none = product("1111-1113", { factories: [] });
    const summary = summarizeCabinet([abroad, weak, none], null);
    const tweet = cabinetTweetText(summary, url);
    check(tweet);
    expect(tweet).toMatch(/^Factories linked to this medicine cabinet: India, China \+1 more\. 2 of 3 products linked \(1 unconfirmed\)\. Ingredient maker: 2 not checked yet\. /);
    const examples = cabinetTweetText(summarizeCabinet([abroad, weak, none], null, { examples: new Set(["1111-1111", "1111-1113"]) }), url);
    check(examples);
    expect(examples).toContain("Includes 2 example listings, not matched to a bottle.");
    expect(examples).toMatch(/^Linked factories: India/);
    const empty = cabinetTweetText(summarizeCabinet([none], null), url);
    check(empty);
    expect(empty).toMatch(/^No factory on record for this medicine cabinet\. 0 of 1 product linked\./);
  });
  it("says what an unlinked product lacks", () => {
    const tweet = drugTweetText(product("1111-1113", { factories: [] }), null, url);
    check(tweet);
    expect(tweet).toContain("No factory on record. FDA label not checked yet.");
    expect(drugTweetText(product("1111-1111"), null, url)).toContain("ProPublica's file names no active ingredient maker. FDA label not checked yet.");
  });
  it("counts in plain words", () => {
    expect([1, 3].map(unconfirmedNote)).toEqual(["1 of these links is unconfirmed.", "3 of these links are unconfirmed."]);
    expect([1, 3].map(exampleNote)).toEqual(["Includes 1 example listing, not matched to a bottle.", "Includes 3 example listings, not matched to a bottle."]);
  });
  it("escapes the text, and never adds a second link", () => {
    const message = "a + b &url=evil#one\n@x";
    const intent = new URL(xIntentUrl(message));
    expect(intent.origin + intent.pathname).toBe("https://twitter.com/intent/tweet");
    expect([...intent.searchParams]).toEqual([["text", message]]);
  });
  it("uses large cards with overridable images and accessible defaults", () => {
    expect(pageMetadata("/", null, "Home").openGraph?.images).toEqual([{ url: "/og/home.png", width: 1200, height: 630, type: "image/png", alt: HOME_TITLE }]);
    const meta = pageMetadata("/map", "Map", "Places", { image: "/og/map.png", imageAlt: "Site counts" });
    expect(meta.twitter).toMatchObject({ card: "summary_large_image", images: ["/og/map.png"] });
    expect(meta.openGraph?.images).toMatchObject([{ alt: "Site counts", url: "/og/map.png" }]);
  });
});
