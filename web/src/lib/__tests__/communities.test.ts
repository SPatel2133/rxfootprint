import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CabinetCommunities, CabinetSummary } from "@/components/CabinetSummary";
import { CommunityAtlas } from "@/components/CommunityAtlas";
import { SitePanel } from "@/components/DrugDrawer";
import { PlaceDossier, StudyContext } from "@/components/HotspotExplorer";
import { summarizeCabinet } from "../cabinet";
import {
  ATLAS_GROUPS, communitiesByFei, countryCountOf, EVIDENCE_KIND_LABEL, EVIDENCE_KIND_NOTE, EVIDENCE_KIND_SHORT, groupOf, inFilter, isPlaceStudy, linkedPlacesForFeis, regionFeis, resolveTracePlace, unifyAtlasRegions, type AtlasRegion,
} from "../communities";
import { validateDataset } from "../datasets";
import { MAX_MAP_FEIS, parseFeisLink, parseTracePlace, regionTraceHref } from "../map";
import type { Community, FactoryMap, Hotspot } from "../types";
import { drug, site } from "./fixtures";

const read = (n: string): unknown => JSON.parse(readFileSync(`public/data/${n}.json`, "utf8"));
const communities = validateDataset("communities", read("communities"));
const hotspots = validateDataset("hotspots", read("hotspots"));
const factories = validateDataset("factories", read("factories"));
const regions = unifyAtlasRegions(hotspots, communities);
const words = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const dossier = (r: AtlasRegion) => renderToStaticMarkup(createElement(PlaceDossier, { r }));
const regionOf = (id: string) => regions.find((r) => r.id === id)!;

const place = (o: Partial<Community>): Community => ({
  id: "a", name: "A", region: "R", country: "US", lat: null, lng: null, coord_basis: null, evidence_kind: "mixed_watershed", feis: [],
  factory_count: 0, ndc_count: 0, antibiotic_ndc_count: 0, key_contaminants: [], summary: "S", studies: [], ...o,
});
const hotspot = { id: "h", name: "H", region: "R", country: "IN", lat: 1, lng: 1, summary: "", key_contaminants: [], studies: [] } satisfies Hotspot;
const sites = (o: Record<string, string | null>) => Object.fromEntries(Object.entries(o).map(([fei, hotspot_id]) => [fei, { fei, hotspot_id }])) as unknown as FactoryMap;

describe("the published records", () => {
  it("load, and join the three hotspots without changing them", () => {
    expect(communities).toHaveLength(32);
    expect(regions).toHaveLength(35);
    expect(countryCountOf(regions)).toBe(15);
    expect(regions.slice(0, 3).map((r) => [r.id, r.kind])).toEqual(["patancheru_bollaram", "baddi_himachal", "pearl_river_delta"].map((id) => [id, "antibiotic_hotspot"]));
    expect(new Set(regions.map((r) => r.id)).size).toBe(35);
  });
  it("name only factories that exist, and none for a river survey or the unnamed plants", () => {
    for (const c of communities) {
      expect(c.feis.filter((fei) => !Object.hasOwn(factories, fei)), c.id).toEqual([]);
      expect(c.feis.length, c.id).toBe(c.factory_count);
      if (c.evidence_kind === "mixed_river_burden" || c.id === "us_pharma_wwtps") expect(c.feis, c.id).toEqual([]);
    }
  });
  it("match the counts in meta.json", () => {
    const { counts } = validateDataset("meta", read("meta"));
    expect(counts.communities_count).toBe(communities.length);
    expect(counts.communities_with_factories).toBe(communities.filter((c) => c.feis.length > 0).length);
  });
});

describe("unifyAtlasRegions", () => {
  it("takes missing files, and keeps one record for each ID", () => {
    expect(unifyAtlasRegions(null, undefined)).toEqual([]);
    expect(unifyAtlasRegions([hotspot], null)).toEqual([{ ...hotspot, kind: "antibiotic_hotspot" }]);
    expect(unifyAtlasRegions(null, [place({})])[0]).toMatchObject({ id: "a", kind: "mixed_watershed" });
    expect(unifyAtlasRegions([hotspot], [place({ id: "h" }), place({}), place({ name: "again" })]).map((r) => [r.id, r.name])).toEqual([["h", "H"], ["a", "A"]]);
  });
  it("puts every kind in exactly one filter", () => {
    for (const kind of Object.keys(EVIDENCE_KIND_LABEL)) expect(ATLAS_GROUPS.filter((g) => (g.kinds as readonly string[]).includes(kind)), kind).toHaveLength(1);
    const counted = ATLAS_GROUPS.map((g) => regions.filter((r) => inFilter(r, g.id)).length);
    expect(counted.reduce((a, b) => a + b)).toBe(regions.length);
    expect(counted).toEqual([8, 9, 3, 8, 7]);
  });
});

describe("communitiesByFei", () => {
  it("indexes each record once per factory", () => {
    const index = communitiesByFei([place({ feis: ["1", "2", "2"] }), place({ id: "b", feis: ["2"], evidence_kind: "regulatory_records" })]);
    expect([...index].map(([fei, list]) => [fei, list.map((c) => c.id)])).toEqual([["1", ["a"]], ["2", ["a", "b"]]]);
    expect(communitiesByFei(null).size + communitiesByFei(undefined).size + communitiesByFei([]).size).toBe(0);
  });
  it("never ties a river survey to a factory", () => {
    expect(communitiesByFei([place({ feis: ["1"], evidence_kind: "mixed_river_burden" })]).size).toBe(0);
  });
});

describe("linkedPlacesForFeis", () => {
  const list = [place({ feis: ["1", "2"] }), place({ id: "s", feis: ["1", "3"], evidence_kind: "regulatory_records" })];
  const map = sites({ 1: "h", 2: null, 3: null, 4: "gone" });
  const ids = (feis: string[], out?: Set<string>) => {
    const p = linkedPlacesForFeis(feis, map, [hotspot], list, out);
    return [p.communities.map((x) => [x.id, x.matchedFeis]), p.regulatoryHubs.map((x) => [x.id, x.matchedFeis])];
  };
  it("lists each place once, with the factories that matched", () => {
    expect(ids(["2", "1", "1"])).toEqual([[["h", ["1"]], ["a", ["2", "1"]]], [["s", ["1"]]]]);
    expect(linkedPlacesForFeis(["2"], map, null, list).communities[0]).toEqual({ id: "a", name: "A", region: "R", country: "US", kind: "mixed_watershed", evidenceLabel: EVIDENCE_KIND_LABEL.mixed_watershed, matchedFeis: ["2"], summary: "S" });
  });
  it("skips a site that no confirmed link ties to the product", () => {
    expect(ids(["1", "2"], new Set(["1"]))).toEqual([[["a", ["2"]]], []]);
    expect(ids(["1"], new Set(["1"]))).toEqual([[], []]);
  });
  it("keeps permit summaries out of the communities", () => {
    expect(ids(["3"])).toEqual([[], [["s", ["3"]]]]);
    const all = linkedPlacesForFeis(Object.keys(factories), factories, hotspots, communities);
    expect(all.communities.some((p) => p.kind === "regulatory_records" || p.kind === "mixed_river_burden")).toBe(false);
    expect(all.regulatoryHubs).toHaveLength(7);
  });
  it("works before the files arrive", () => {
    expect(linkedPlacesForFeis(["1", "4", "constructor"], null, null, null)).toEqual({ communities: [], regulatoryHubs: [] });
    expect(ids(["4", "constructor"])).toEqual([[], []]);
  });
});

describe("resolveTracePlace", () => {
  const list = [place({ feis: ["1", "2", "9"] }), place({ id: "river", feis: ["1"], evidence_kind: "mixed_river_burden" })];
  const map = sites({ 1: "h", 2: null, 3: "h" });
  const named = (id: string | null, ...feis: string[]) => resolveTracePlace(id, feis, map, [hotspot], list)?.id ?? null;
  it("names a region that lists every factory in the link", () => {
    expect([named("a", "1"), named("a", "2", "1"), named("h", "1", "3")]).toEqual(["a", "a", "h"]);
    for (const r of regions) {
      const own = regionFeis(r, factories);
      expect(resolveTracePlace(r.id, own, factories, hotspots, communities)?.id ?? null, r.id).toBe(own.length ? r.id : null);
    }
  });
  it("names none once the link holds a factory that is not its own, or not in the file", () => {
    expect([named("a", "1", "3"), named("a", "3", "1"), named("h", "1", "2"), named("a", "1", "9"), named("a", "constructor")]).toEqual([null, null, null, null, null]);
  });
  it("names none for no factory, an unknown region, a river survey or a file still on its way", () => {
    expect([named("a"), named(null, "1"), named("", "1"), named("gone", "1"), named("constructor", "1"), named("river", "1")]).toEqual([null, null, null, null, null, null]);
    expect(resolveTracePlace("a", ["1"], null, [hotspot], list)).toBeNull();
    expect(resolveTracePlace("a", ["1"], map, null, null)).toBeNull();
  });
});

describe("the words for each kind", () => {
  it("never call a permit summary a community or a water study, nor a solvent a drug residue", () => {
    const records = [EVIDENCE_KIND_LABEL, EVIDENCE_KIND_SHORT, EVIDENCE_KIND_NOTE].map((m) => m.regulatory_records).join(" ") + groupOf("regulatory_records").label + groupOf("regulatory_records").legend;
    expect(records).not.toMatch(/communit|affected|pollut/i);
    expect(EVIDENCE_KIND_NOTE.regulatory_records).toMatch(/not a water study.*does not measure drug residues.*not proof of harm to neighbors/);
    expect(EVIDENCE_KIND_LABEL.regulatory_cleanup).toBe("EPA solvent cleanup");
    expect(EVIDENCE_KIND_NOTE.regulatory_cleanup).toMatch(/industrial solvents, not drug residues\. Check each record for site history and current status/);
    expect(EVIDENCE_KIND_NOTE.regulatory_cleanup).not.toMatch(/predat|current operators/);
    expect(EVIDENCE_KIND_NOTE.mixed_river_burden).toContain("Not linked to any factory in this dataset");
    for (const kind of ["antibiotic_hotspot", "manufacturing_watershed", "manufacturing_effluent", "mixed_watershed"] as const) expect(EVIDENCE_KIND_NOTE[kind], kind).toMatch(/cannot be attributed to one|no result can be attributed to one/);
  });
});

describe("the dossier", () => {
  it("shows every place with its scope, its marker's basis and how each study was read", () => {
    for (const r of regions) {
      const html = dossier(r);
      const text = words(html);
      expect(html, r.id).toContain(`<article id="${r.id}"`);
      expect(text, r.id).toContain(EVIDENCE_KIND_NOTE[r.kind]);
      expect(text, r.id).toContain(r.lat === null ? "No area marker" : r.kind === "antibiotic_hotspot" ? "Area marker: approximate center" : `Area marker: ${r.coord_basis}`);
      expect(html.match(/data-basis=/g)?.length ?? 0, r.id).toBe(r.kind === "antibiotic_hotspot" ? 0 : r.studies.length);
    }
  });
  it("gives a river survey its rank and totals in µg/L, and no factory", () => {
    const html = dossier(regionOf("pk_lahore"));
    const text = words(html);
    for (const part of ["#1", "of 137 areas surveyed", "70.8 µg/L", "189 µg/L", "Paracetamol, 73,300 ng/L"]) expect(text).toContain(part);
    expect(html).not.toMatch(/PNEC|data-region-trace|FDA-registered/);
  });
  it("gives a permit summary its record counts and no study", () => {
    const text = words(dossier(regionOf("us_nj")));
    expect(text).toMatch(/46 .*FDA-registered factories|FDA-registered factories 46/);
    for (const n of ["24", "15"]) expect(text).toContain(n);
    expect(text).not.toMatch(/Published studies|ng\/L|affected communit/i);
  });
});

describe("study conditions", () => {
  it("keeps a sum of drugs apart from any target", () => {
    const [s] = communities.find((c) => c.id === "bd_barisal")!.studies;
    const text = words(renderToStaticMarkup(createElement(StudyContext, { s: s! })));
    expect(text).toContain("All detected drugs added up, mean of the sites 6.95 µg/L");
    expect(text).toContain("All detected drugs added up, highest site 44.9 µg/L");
    expect(text).toContain("WHO 2024 PNEC_res, for Metronidazole alone 130 ng/L");
    expect(text).not.toMatch(/times|higher than|exceed/);
  });
});

it("draws the atlas as plain SVG, with one marker for each place that has a point", () => {
  const html = renderToStaticMarkup(createElement(CommunityAtlas, { all: regions, regions, current: regions[0]!, partial: null, onSelect: () => {} }));
  expect(html.match(/role="button"/g)).toHaveLength(34);
  expect(html).not.toContain('data-place="us_pharma_wwtps"');
  const text = words(html);
  expect(text).toContain("35 documented places · 15 countries");
  expect(text).toContain("28 water-study or cleanup places, and 7 US state permit and TRI summaries.");
  expect(text).toContain("has no pin, because the studies do not name the sampled plants");
  for (const f of ["CommunityAtlas", "HotspotExplorer"]) expect(readFileSync(`src/components/${f}.tsx`, "utf8")).not.toMatch(/maplibre/i);
});

describe("links from a factory and a cabinet", () => {
  const sava = communities.find((c) => c.id === "sava_zapresic")!;
  const nj = communities.find((c) => c.id === "us_nj")!;
  const link = site({ fei: sava.feis[0]!, tier: "undisclosed" });
  const panel = (o: object, list = [sava, nj]) => renderToStaticMarkup(createElement(SitePanel, {
    link: { ...link, ...o }, factory: factories[link.fei]!, loading: false, source: undefined, outsideScope: false, role: "", startOpen: true, asOf: "2026-12-27", company: null, buildMode: "full", communities: list,
  }));
  it("shows the studied places of a confirmed site, and no permit summary", () => {
    expect(panel({})).toContain('href="/hotspots#sava_zapresic"');
    expect(panel({})).not.toContain("us_nj");
    for (const o of [{ unconfirmed_address_match: true }, { prose_match_unconfirmed: true }]) expect(panel(o), JSON.stringify(o)).not.toContain("/hotspots#");
    expect(panel({ hotspot_id: "sava_zapresic" }).match(/hotspots#sava_zapresic/g)).toHaveLength(1);
  });
  it("adds a section to a cabinet only where a place matches", () => {
    const d = drug({ ndc: "1111-1111", best_tier: "undisclosed", factories: [link] });
    const summary = summarizeCabinet([d], factories, {});
    const places = linkedPlacesForFeis(summary.uniqueFeis, factories, hotspots, communities, new Set(summary.unconfirmedFeis)).communities;
    expect(places.map((p) => p.id)).toEqual(["sava_zapresic"]);
    // The complete page draws a card, which needs a browser. Until the files are here there must be no section.
    const props = { summary, drugs: [d], shared: false, complete: false, failed: false, empty: false, onOpen: () => {}, onRemove: () => {} };
    expect(renderToStaticMarkup(createElement(CabinetSummary, { ...props, places }))).not.toContain("data-cabinet-communities");
    const html = renderToStaticMarkup(createElement(CabinetCommunities, { places }));
    expect(html).toContain('href="/hotspots#sava_zapresic"');
    for (const part of ["Communities & water studies near your cabinet’s factories", "Water near drug manufacturing · 1 linked factory", "describe an area, not emissions from any single factory listed on your bottle."]) expect(words(html)).toContain(part);
  });
  it("opens the globe on a region's own sites, and says that no cabinet is behind them", () => {
    const href = regionTraceHref(sava.id, sava.feis);
    expect(parseFeisLink("", href.slice(4))).toEqual({ feis: sava.feis.join(","), unconfirmed: "" });
    expect(parseTracePlace(href.slice(4))).toBe("sava_zapresic");
    expect(parseTracePlace("#feis=1234&place=<b>")).toBeNull();
    expect(parseTracePlace("#feis=1234&unconfirmed=")).toBeNull();
    for (const r of regions) expect(regionFeis(r, factories).length, r.id).toBeLessThanOrEqual(MAX_MAP_FEIS);
  });
  it("lists the hotspot sites that the region itself counts", () => {
    for (const h of hotspots) expect(regionFeis(regionOf(h.id), factories).length, h.id).toBe(h.factory_count ?? 0);
    expect(communities.filter(isPlaceStudy)).toHaveLength(25);
  });
});
