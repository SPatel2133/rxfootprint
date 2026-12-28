import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DrugMiniMap, miniMapViewBox } from "@/components/DrugMiniMap";
import FlatMap from "@/components/map/FlatMap";
import { FactoryMap, STREET_DOWN } from "@/components/map/FactoryMap";
import { GAP_NOTE, Legend, TILE_NOTE } from "@/components/map/Legend";
import { SiteInspector } from "@/components/map/SiteInspector";
import { SiteRow } from "@/components/map/SiteRow";
import { MapLink } from "@/components/SiteLink";
import { WORLD } from "../geo/shapes";
import { validateDataset } from "../datasets";
import { decodeEveryday, validateEverydayPayload } from "../everyday";
import {
  circleRing, countTiers, discRing, drawnSites, drugsAt, feisHref, filterSites, focusedProduct, geoFrom, globalView, globeZoom, greatCircleArc, groupByPoint, HUBS, isExact, isForeignMarketSite, isNear, kmBetween, mapHref, mapTier, matchingProducts, NO_FILTER, parseFeisLink, parseFeisParam, parseMapLink, pickFrom, placedAt,
  placedSummary, pointOf, precisionGroup, precisionText, regionLabel, searchSites, searchView, sharedWith, siteDrugsIndex, siteDrugsLine, siteRoleBadge, TIER_COLOR, TRACE_EXAMPLES, uncertaintyKm, uniqueFeis, unmappedReason, US_MARKET_POINT, viewFor, zoomCaps, nearText, precisionSkew,
} from "../map";
import { TIERS } from "../tiers";
import type { Factory, GeoPrecision, GeoSource } from "../types";
import { drug, site } from "./fixtures";

const read = (n: string): unknown => JSON.parse(readFileSync(`public/data/${n}.json`, "utf8"));
const factories = validateDataset("factories", read("factories"));
const meta = validateDataset("meta", read("meta"));
const drugs = validateDataset("search_index", read("search_index"));
const catalog = [...drugs, ...decodeEveryday(validateEverydayPayload(read("everyday")), factories)];
const sites = Object.values(factories);
const geo = meta.geo_summary!;
const from = (source: GeoSource) => sites.filter((f) => f.geo_source === source);
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");

const factory = (o: Partial<Factory> & { fei: string }): Factory => ({
  ...sites[0]!, name: `Site ${o.fei}`, tier: "undisclosed", address: "1 Road", city: "Town", region: null, registered_address: null, country: "IN", bsi_amr: null, epa_violation_flag: false, evidence: [], ndc_count: 1,
  antibiotic_ndc_count: 0, lat: 10, lng: 20, geo_precision: "postal_or_city", geo_source: "geonames_postal", ...o,
});

describe("how close the map may go by itself", () => {
  const caps = (source: GeoSource) => [...new Set(from(source).filter((f) => !(source === "reviewed_site" && isExact(f))).map((f) => JSON.stringify(zoomCaps(f))))].map((s) => JSON.parse(s));
  it("reaches the street for a facility or street point only", () => {
    for (const s of ["epa_echo", "eea_eprtr", "us_census"] as const) expect(caps(s), s).toEqual([{ auto: 14, max: 15 }]);
    expect(from("reviewed_site").filter(isExact).every((f) => zoomCaps(f)!.auto === 14)).toBe(true);
  });
  it("stops at 9 for a city or locality, and at 11 for a postal area", () => {
    expect(caps("geonames_city")).toEqual([{ auto: 9, max: 9 }]);
    expect(caps("reviewed_site")).toEqual([{ auto: 9, max: 9 }]);
    expect(caps("geonames_postal")).toEqual([{ auto: 9, max: 11 }]);
  });
  it("goes nowhere for a site with no point", () => {
    const f = factory({ fei: "1", lat: null, lng: null, geo_precision: "unlocated", geo_source: null });
    expect([zoomCaps(f), viewFor([f], 776, 660), pointOf(f)]).toEqual([null, null, null]);
  });
  it("lets the least certain of several sites decide, and keeps a search away from street tiles", () => {
    const street = factory({ fei: "1", geo_precision: "street", geo_source: "us_census" });
    expect(viewFor([street], 776, 660)!.zoom).toBe(14);
    expect(viewFor([street, factory({ fei: "2" })], 776, 660)!.zoom).toBe(9);
    expect(searchView([street], 776, 660)!.zoom).toBeLessThan(4.75);
  });
  it("shows the whole globe inside its frame", () => {
    for (const [w, h] of [[776, 660], [358, 372], [390, 844], [900, 400]] as const) {
      const { zoom, center } = globalView(w, h);
      const r = (512 * 2 ** zoom) / (2 * Math.PI * Math.cos((center[1] * Math.PI) / 180));
      const d = 1.5 * h;
      expect((2 * d * r) / Math.sqrt(d * d + 2 * d * r)).toBeCloseTo(0.9 * Math.min(w, h), 5);
      expect(globeZoom(w, h, 28)).toBe(zoom);
    }
  });
});

describe("the disc of uncertainty", () => {
  it("takes its radius from meta.json, by source, for area points alone", () => {
    for (const s of ["geonames_postal", "geonames_city"] as const) for (const f of from(s)) expect(uncertaintyKm(f, geo)).toBe(geo.source_error_km[s]!.p90);
    for (const f of from("reviewed_site")) expect(uncertaintyKm(f, geo)).toBe(isExact(f) ? null : geo.source_error_km.reviewed_site!.p90);
    for (const s of ["epa_echo", "eea_eprtr", "us_census"] as const) expect(from(s).every((f) => uncertaintyKm(f, geo) === null)).toBe(true);
    expect(uncertaintyKm(from("geonames_city")[0]!, { ...geo, source_error_km: { geonames_city: { n: 3, median: 1, p90: 42 } } })).toBe(42);
    expect(uncertaintyKm(from("geonames_city")[0]!, null)).toBeNull();
  });
  it("is a counterclockwise circle of that size on the ground", () => {
    for (const lat of [0, 23, -45, 62]) {
      const ring = circleRing(77, lat, 7.48);
      expect(ring[0]).toEqual(ring.at(-1));
      for (const p of ring) expect(kmBetween(p, [77, lat])).toBeCloseTo(7.48, 6);
      expect(ring.slice(1).reduce((a, [x, y], i) => a + ring[i]![0] * y - x * ring[i]![1], 0)).toBeGreaterThan(0);
    }
  });
});

describe("the ends of the map", () => {
  it("holds the pole in a disc around it, as a cap across the whole width of a flat map", () => {
    for (const lat of [90, 89.95, -90, -89.95]) {
      const ring = discRing(20, lat, 10);
      expect(ring[0]).toEqual(ring.at(-1));
      const width = Math.max(...ring.map(([x]) => x)) - Math.min(...ring.map(([x]) => x));
      expect(width).toBeCloseTo(360, 6);
      expect(ring.filter(([, y]) => y === Math.sign(lat) * 90)).toHaveLength(2);
    }
    expect(discRing(78, 17, 10)).toEqual(circleRing(78, 17, 10));
  });
  it("counts 180 and -180 as one meridian, and a pole as one place", () => {
    const at = (lat: number, lng: number) => pointOf(factory({ fei: "1", lat, lng }));
    expect(at(5, -180)).toBe(at(5, 180));
    expect(at(-0, -0)).toBe(at(0, 0));
    expect(at(90, 40)).toBe(at(90, -7));
    expect(at(5, -179.99)).not.toBe(at(5, 179.99));
  });
  it("keeps the name of a study region inside the frame", () => {
    expect(regionLabel(400, 300, 200, 126, 776, 660)).toEqual({ side: "right", left: 15, width: 200 });
    expect(regionLabel(245, 420, 200, 126, 390, 844)).toEqual({ side: "beside", left: 15, width: 126 });
    expect(regionLabel(300, 420, 200, 126, 390, 844)).toEqual({ side: "below", left: -63, width: 126 });
    expect(regionLabel(380, 830, 200, 126, 390, 844)).toEqual({ side: "above", left: -120, width: 126 });
    expect(regionLabel(395, 420, 200, 126, 390, 844)).toBeNull();
  });
});

describe("foreign sites linked to the US market", () => {
  it("excludes domestic and unknown countries", () => {
    expect(isForeignMarketSite(undefined)).toBe(false);
    for (const country of ["US", "USA", "United States", "U.S.", "Puerto Rico", "PR", "unknown", "Country not listed", "ZZ", "XX", "", " "]) {
      expect(isForeignMarketSite({ country }), country).toBe(false);
    }
    for (const country of ["IN", "India", " it ", "Italy"]) expect(isForeignMarketSite({ country })).toBe(true);
  });
  it("follows a great circle from India, with exact endpoints and equal distances", () => {
    const start = [78.4, 17.4] as const;
    const segments = greatCircleArc(start, US_MARKET_POINT);
    expect(segments).toHaveLength(1);
    const line = segments[0]!;
    expect(line).toHaveLength(41);
    expect(line[0]).toEqual(start);
    expect(line.at(-1)).toEqual(US_MARKET_POINT);
    const step = kmBetween([...start], [...US_MARKET_POINT]) / 40;
    line.slice(1).forEach(([x, y], i) => {
      const [prevX, prevY] = line[i]!;
      expect(kmBetween([prevX!, prevY!], [x!, y!])).toBeCloseTo(step, 6);
    });
  });
  it("splits China to US and back at matching points on the antimeridian", () => {
    const china = [117, 36.7] as const;
    for (const [from, to] of [[china, US_MARKET_POINT], [US_MARKET_POINT, china]] as const) {
      const parts = greatCircleArc(from, to);
      expect(parts).toHaveLength(2);
      expect(parts[0]![0]).toEqual(from);
      expect(parts[1]!.at(-1)).toEqual(to);
      const [edge, lat] = parts[0]!.at(-1)!;
      expect(Math.abs(edge!)).toBe(180);
      expect(parts[1]![0]).toEqual([-edge!, lat]);
      for (const line of parts) {
        expect(line.length).toBeGreaterThanOrEqual(2);
        line.slice(1).forEach(([x], i) => expect(Math.abs(x! - line[i]![0]!)).toBeLessThanOrEqual(180));
      }
    }
  });
  it("omits invalid and zero-length arcs", () => {
    for (const point of [US_MARKET_POINT, [NaN, 0], [0, Infinity], [-181, 45], [5, 91]] as const) {
      expect(greatCircleArc(point, US_MARKET_POINT)).toEqual([]);
      expect(greatCircleArc(US_MARKET_POINT, point)).toEqual([]);
    }
    expect(greatCircleArc([180, 20], [-180, 20])).toEqual([]);
    expect(greatCircleArc([0, 0], US_MARKET_POINT, 0)).toEqual([]);
  });
  it("explains dashed lines only when arcs are drawn", () => {
    const note = "Dashed arcs join linked sites outside the US to a point in the US. A site may make the dose, the ingredient, or have no stated role. They are not shipping routes.";
    for (const stacked of [true, false]) {
      const legend = (showArcs: boolean) => text(renderToStaticMarkup(createElement(Legend, { buildMode: "full", stacked, showArcs })));
      expect(legend(true)).toContain(note);
      expect(legend(false)).not.toContain(note);
    }
  });
});

describe("sites that share a point", () => {
  const groups = groupByPoint(sites);
  it("holds every placed site once and no other", () => {
    expect([...groups.values()].flat()).toHaveLength(geo.mapped_count);
    expect([...groups.values()].flat().every(placedAt)).toBe(true);
  });
  it("offers all of them for one click, however often a tile repeats one", () => {
    const largest = [...groups.values()].sort((a, b) => b.length - a.length)[0]!;
    expect(largest.length).toBeGreaterThan(3);
    const { fei } = largest[1]!;
    expect(uniqueFeis([{ properties: { fei } }, { properties: { fei } }, { properties: null }, {}])).toEqual([fei]);
    expect(pickFrom([fei], factories, groups)).toEqual({ feis: largest.map((f) => f.fei), samePoint: true });
    expect(sharedWith(largest[0]!, groups)).toEqual(largest);
  });
  it("tells one shared point from two that are merely close", () => {
    const [a, b] = [...groups.values()].filter((g) => g.length === 1).map((g) => g[0]!);
    expect(pickFrom([a!.fei, b!.fei], factories, groups)).toEqual({ feis: [a!.fei, b!.fei], samePoint: false });
  });
  it("draws one faded mark for a point, and none beside a site in full color", () => {
    const [a, b, c] = ["1", "2", "3"].map((fei) => factory({ fei }));
    const here = groupByPoint([a!, b!, c!]);
    expect(drawnSites(here, new Set())).toEqual([a]);
    expect(drawnSites(here, new Set(["2", "3"]))).toEqual([b, c]);
  });
});

describe("search and filters", () => {
  const [a, b, c, d] = [
    factory({ fei: "3001", name: "ALPHA LABS", city: "Hyderabad", tier: "company_disclosed" }), factory({ fei: "3002", name: "BETA", tier: "epa_flagged", geo_precision: "street", geo_source: "us_census", country: "US" }),
    factory({ fei: "3003", name: "GAMMA", lat: null, lng: null, geo_precision: "unlocated", geo_source: null }), factory({ fei: "3004", name: "DELTA" }),
  ] as [Factory, Factory, Factory, Factory];
  const all = [a, b, c, d];
  const list = [
    drug({ ndc: "0001-0001", best_tier: "company_disclosed", labeler: "Hyderabad Generics", factories: [site({ fei: "3001", tier: "company_disclosed" }), site({ fei: "3003", tier: "undisclosed", linkage_method: "SPL_PROSE_UNIQUE_FEI" })] }),
    drug({ ndc: "0002-0002", best_tier: "undisclosed", generic_name: "ciprofloxacin", factories: [site({ fei: "3002", tier: "epa_flagged" }), site({ fei: "3004", tier: "undisclosed", unconfirmed_address_match: true })] }),
  ];
  const feis = (q: string) => [...searchSites(q, all, list)!.matches.keys()].sort();
  it("finds sites by drug, brand, NDC, name, place, country and facility ID", () => {
    expect(feis("amoxicillin")).toEqual(["3001", "3003"]);
    expect(feis("Cipro")).toEqual(["3002", "3004"]);
    expect(feis("0002-0002")).toEqual(["3002", "3004"]);
    expect(feis("alpha")).toEqual(["3001"]);
    expect(feis("united states")).toEqual(["3002"]);
    expect(feis("3004")).toEqual(["3004"]);
  });
  it("does not light up a site for the address of a product's labeler", () => {
    expect(feis("hyderabad")).toEqual(["3001"]);
  });
  it("keeps weak links marked as unconfirmed, and lists them last", () => {
    const s = searchSites("ciprofloxacin", all, list)!;
    expect(s.matches.get("3004")).toEqual({ products: 1, unconfirmed: "address" });
    expect(searchSites("amoxicillin", all, list)!.matches.get("3003")!.unconfirmed).toBe("label_text");
    expect(filterSites(all, NO_FILTER, s).map((f) => f.fei)).toEqual(["3002", "3004"]);
    const row = renderToStaticMarkup(createElement(SiteRow, { factory: c, match: { products: 1, unconfirmed: "label_text" }, buildMode: "full", onSelect: () => {}, onHover: () => {} }));
    expect(text(row)).toContain("Unconfirmed label-text match");
    expect(text(row)).toContain(unmappedReason(c));
  });
  it("filters by record and by precision, alone and with a search", () => {
    const run = (tiers: Factory["tier"][], precisions: ("exact" | "area" | "unlocated")[], q = "") => filterSites(all, { tiers: new Set(tiers), precisions: new Set(precisions) }, searchSites(q, all, list)).map((f) => f.fei).sort();
    expect(run(["epa_flagged"], [])).toEqual(["3002"]);
    expect(run([], ["area"])).toEqual(["3001", "3004"]);
    expect(run([], ["unlocated"], "amoxicillin")).toEqual(["3003"]);
    expect(run(["bsi_certified"], [])).toEqual([]);
    expect(searchSites("  ", all, list)).toBeNull();
  });
  it("counts every site once by record and by precision", () => {
    expect(countTiers(sites).reduce((n, t) => n + t.count, 0)).toBe(sites.length);
    for (const [group, n] of [["exact", geo.by_precision.facility_reported + geo.by_precision.street], ["area", geo.by_precision.postal_or_city], ["unlocated", geo.unlocated_count]] as const) {
      expect(sites.filter((f) => precisionGroup(f) === group)).toHaveLength(n);
    }
  });
  it("ties the drugs of the real index to a site as the drawer does", () => {
    const d = drugs.find((x) => x.factories.length > 0 && factories[x.factories[0]!.fei])!;
    expect(drugsAt(d.factories[0]!.fei, drugs).some((x) => x.name === d.generic_name.toLowerCase())).toBe(true);
  });
});

describe("counts and shortcuts", () => {
  it("prints the counts of meta.json, which the sites themselves confirm", () => {
    const { by_precision: p } = geo;
    expect(placedSummary(geo)).toEqual([`${geo.mapped_count} of ${geo.total_factories} sites placed`, `${p.facility_reported + p.street} to facility or street level`, `${geo.unlocated_count} unmapped`]);
    expect(geoFrom(sites)).toMatchObject({ total_factories: geo.total_factories, mapped_count: geo.mapped_count, unlocated_count: geo.unlocated_count, by_precision: p, by_source: geo.by_source });
  });
  it("lists sites for every shortcut, and never hides that an area's addresses did not resolve", () => {
    expect(HUBS.map((h) => h.name)).toEqual(["Patancheru", "Baddi", "Ahmedabad", "Jinan", "Northern Italy", "New Jersey", "Puerto Rico", "Dhaka", "Taizhou", "Shijiazhuang", "Bengaluru", "Zagreb / Sava"]);
    for (const h of HUBS) {
      expect(sites.filter((f) => isNear(f, h)).length, h.name).toBeGreaterThan(2);
      expect(h.view.zoom).toBeLessThanOrEqual(9);
    }
    const f = factory({ fei: "1", lat: null, lng: null, geo_precision: "unlocated", geo_source: null, registered_address: "Sanand, Ahmedabad, Gujarat" });
    expect(HUBS.filter((h) => isNear(f, h)).map((h) => h.name)).toEqual(["Ahmedabad"]);
  });
});

describe("links to the map", () => {
  it("reads distinct, valid cabinet FEIs in order and filters by the available index", () => {
    for (const raw of [null, undefined, "", " , ", "abc,000x,123,12 34,+1234,1e04,1234567890123456"]) {
      expect(parseFeisParam(raw)).toEqual([]);
    }
    const raw = "4321, 1234,4321,0001,2345.5,1234";
    expect(parseFeisParam(raw)).toEqual(["4321", "1234", "0001"]);
    expect(parseFeisParam(raw, { "1234": factory({ fei: "1234" }) })).toEqual(["1234"]);
    for (const { fei } of sites) expect(parseFeisParam(fei, factories)).toEqual([fei]);
  });
  it("caps a cabinet at 60 distinct valid IDs", () => {
    const ids = Array.from({ length: 65 }, (_, i) => String(1000 + i));
    expect(parseFeisParam(["bad", "1000", ...ids].join(","))).toEqual(ids.slice(0, 60));
  });
  it("reads a site, a product and a drug", () => {
    expect(parseMapLink("?fei=3002808087")).toEqual({ fei: "3002808087", query: "", ndc: false });
    expect(parseMapLink("?ndc=0781-2613")).toEqual({ fei: null, query: "0781-2613", ndc: true });
    expect(parseMapLink("?drug=amoxicillin%20500")).toEqual({ fei: null, query: "amoxicillin 500", ndc: false });
    expect(parseMapLink("", "#ndc=0781-2613&fei=3002808087")).toEqual({ fei: "3002808087", query: "0781-2613", ndc: true });
    expect(parseMapLink("?fei=<script>&drug=")).toEqual({ fei: null, query: "", ndc: false });
    expect(parseMapLink("?fei=12345678901").fei).toBeNull();
  });
  it("keeps a cabinet's sites behind the hash, with those that are unconfirmed", () => {
    const href = feisHref(["3002808087", "3011255967"], ["3011255967", "1"]);
    expect(href).toBe("/map#feis=3002808087,3011255967&unconfirmed=3011255967");
    expect(parseFeisLink("", href.slice(4))).toEqual({ feis: "3002808087,3011255967", unconfirmed: "3011255967" });
    expect(parseFeisLink("", feisHref(["3002808087"], []).slice(4))).toEqual({ feis: "3002808087", unconfirmed: "" });
    // An older link does not say which are unconfirmed, and that is not the same as none.
    expect(parseFeisLink("?feis=3002808087", "#fei=3002808087")).toEqual({ feis: "3002808087", unconfirmed: null });
    expect(feisHref(["3002808087"], null)).toBe("/map#feis=3002808087");
    expect(parseFeisLink("?feis=", "")).toBeNull();
    expect(parseMapLink("", `${href.slice(4)}&fei=3002808087`)).toEqual({ fei: "3002808087", query: "", ndc: false });
  });
  it("can name every site, also the few with a short facility ID", () => {
    for (const f of sites) expect(parseMapLink(new URL(mapHref({ fei: f.fei }), "https://x.test").search).fei).toBe(f.fei);
  });
  it("comes back as it went out, and keeps a typed search after the hash", () => {
    for (const state of [{ fei: null, query: "co-trimoxazole & more" }, { fei: "3002808087", query: "0781-2613" }]) {
      const quiet = mapHref(state, { quiet: true });
      expect(quiet).toMatch(/^\/map#/);
      expect(parseMapLink("", quiet.slice(4))).toMatchObject(state);
      expect(parseMapLink(mapHref(state).slice(4))).toMatchObject(state);
    }
    expect(mapHref({})).toBe("/map");
  });
  it("uses plain links into and out of the page", () => {
    expect(renderToStaticMarkup(createElement(MapLink, { ndc: "0781-2613" }, "View sites on map"))).toBe('<a href="/map?ndc=0781-2613">View sites on map</a>');
    for (const f of readdirSync("src/components/map")) expect(readFileSync(`src/components/map/${f}`, "utf8"), f).not.toMatch(/next\/(link|navigation)/);
    for (const f of readdirSync("src", { recursive: true, encoding: "utf8" }).filter((x) => /\.tsx?$/.test(x) && !x.includes("__tests__"))) {
      const source = readFileSync(`src/${f}`, "utf8");
      expect(source, f).not.toMatch(/<Link[^>]*href="\/map/);
      if (f !== "components/map/GlobeMap.tsx") expect(source, f).not.toMatch(/from "maplibre-gl|import\("maplibre-gl/);
    }
  });
});

/** Every file that a page loads, from its entry on. */
function filesBehind(entry: string, seen = new Set<string>()): Set<string> {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  for (const [, from] of readFileSync(entry, "utf8").matchAll(/(?:from|import)\s*\(?\s*"((?:@|\.{1,2})\/[^"]+)"/g)) {
    const base = from!.startsWith("@/") ? `src/${from!.slice(2)}` : join(dirname(entry), from!);
    const file = [base, `${base}.ts`, `${base}.tsx`].find((f) => /\.tsx?$/.test(f) && existsSync(f));
    if (file) filesBehind(file, seen);
  }
  return seen;
}

it("puts no next/link on the map page, other than the one in SiteLink that steps aside there", () => {
  const files = ["src/app/map/page.tsx", "src/app/layout.tsx", "src/app/error.tsx", "src/app/not-found.tsx"].flatMap((f) => [...filesBehind(f)]);
  expect(files).toContain("src/components/map/GlobeMap.tsx");
  expect(files).toContain("src/components/SiteHeader.tsx");
  expect([...new Set(files.filter((f) => /next\/link|useRouter/.test(readFileSync(f, "utf8"))))]).toEqual(["src/components/SiteLink.tsx"]);
});

describe("what validateDataset accepts as a point", () => {
  const load = (o: object) => () => validateDataset("factories", { "1": { fei: "1", tier: "undisclosed", ndc_count: 1, antibiotic_ndc_count: 0, evidence: [], ...o } });
  const placed = { lat: 17.5, lng: 78.2, geo_precision: "postal_or_city", geo_source: "geonames_city" };
  it("takes a build before version 9, with no point", () => {
    expect(load({})).not.toThrow();
    expect(load({ lat: null, lng: null })).not.toThrow();
    expect(load({ lat: 17.5, lng: 78.2 })).toThrow('"geo_precision"');
  });
  it("refuses a point on an unlocated site", () => {
    const none = { lat: null, lng: null, geo_precision: "unlocated", geo_source: null };
    expect(load(none)).not.toThrow();
    expect(load({ ...none, lat: 20.6 })).toThrow('"lat"');
    expect(load({ ...none, lng: 79 })).toThrow('"lng"');
    expect(load({ ...none, geo_source: "geonames_city" })).toThrow('"geo_source"');
  });
  it("refuses a point that is no number or not on the globe", () => {
    expect(load(placed)).not.toThrow();
    for (const lat of [Number.NaN, Infinity, 90.1, -91, null, "17.5"]) expect(load({ ...placed, lat }), String(lat)).toThrow('"lat"');
    for (const lng of [Number.NaN, 180.5, -181, null]) expect(load({ ...placed, lng }), String(lng)).toThrow('"lng"');
  });
  it("refuses a source that cannot give the precision it claims", () => {
    const allowed: Record<Exclude<GeoPrecision, "unlocated">, GeoSource[]> = {
      facility_reported: ["epa_echo", "eea_eprtr"], street: ["us_census", "reviewed_site"], postal_or_city: ["geonames_postal", "geonames_city", "reviewed_site"],
    };
    for (const [geo_precision, good] of Object.entries(allowed)) {
      for (const geo_source of ["epa_echo", "eea_eprtr", "us_census", "geonames_postal", "geonames_city", "reviewed_site"] as const) {
        const run = expect(load({ ...placed, geo_precision, geo_source }), `${geo_precision} ${geo_source}`);
        if (good.includes(geo_source)) run.not.toThrow();
        else run.toThrow('"geo_source"');
      }
    }
    expect(load({ ...placed, geo_precision: "rooftop" })).toThrow('"geo_precision"');
  });
  it("refuses counts that do not add up", () => {
    expect(() => validateDataset("meta", { ...meta, geo_summary: { ...geo, mapped_count: geo.mapped_count + 1 } })).toThrow('"geo_summary"');
  });
});

describe("what a reader sees", () => {
  it("keeps red for EPA flags", () => {
    for (const t of TIERS) expect(TIER_COLOR[t] === "#e11d48").toBe(t === "epa_flagged");
    for (const f of sites) expect(mapTier(f) === "epa_flagged").toBe(f.tier === "epa_flagged" || f.epa_violation_flag === true);
  });
  it("keeps white numbers readable on every badge (WCAG 2.2 AA, 4.5:1)", () => {
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    expect(Object.keys(TIER_COLOR).sort()).toEqual([...TIERS].sort());
    for (const t of TIERS) expect((luminance("#ffffff") + 0.05) / (luminance(TIER_COLOR[t]) + 0.05), `${t} ${TIER_COLOR[t]}`).toBeGreaterThanOrEqual(4.5);
  });
  it("says what each point stands for", () => {
    expect(precisionText(from("us_census")[0]!).caveat).toBe("Street address range, not a rooftop");
    for (const f of sites.filter((x) => !placedAt(x))) expect(precisionText(f)).toMatchObject({ badge: "Unmapped", source: null });
  });
  it("carries the counts, the gap note and the tile note in the prerendered page", () => {
    const html = text(renderToStaticMarkup(createElement(FactoryMap, { initialGeo: geo })));
    for (const part of [...placedSummary(geo), GAP_NOTE, TILE_NOTE]) expect(html).toContain(part);
    expect(text(renderToStaticMarkup(createElement(Legend, { buildMode: "full", stacked: true })))).toMatch(/not proof of pollution, and not proof of clean operations/);
    expect(STREET_DOWN).toBe("Street map unavailable — globe and site positions still work.");
  });
  it("draws dots, rings and faded marks on the flat map, and never an unlocated site", () => {
    const shown = new Set([from("us_census")[0]!.fei, from("geonames_city")[0]!.fei]);
    const html = renderToStaticMarkup(createElement(FlatMap, { factories, sites, shown, selected: null, onPick: () => {} }));
    const marks = [...html.matchAll(/<circle data-fei="(\d+)"[^>]*opacity="([\d.]+)"[^>]*?fill="([^"]+)"/g)].map(([, fei, opacity, fill]) => ({ fei: fei!, opacity, fill }));
    expect(marks.length).toBe(drawnSites(groupByPoint(sites), shown).length);
    for (const m of marks) {
      expect(placedAt(factories[m.fei]!)).not.toBeNull();
      expect(m.opacity).toBe(shown.has(m.fei) ? "1" : "0.15");
      expect(m.fill === "#fff").toBe(!isExact(factories[m.fei]!));
    }
  });
  it("leads from a site to its drugs with plain links", () => {
    const f = factories[drugs.find((d) => factories[d.factories[0]?.fei ?? ""]?.geo_source === "geonames_postal")!.factories[0]!.fei]!;
    const html = renderToStaticMarkup(createElement(SiteInspector, {
      factory: f, sharing: [f], geo, drugs, drugsFailed: false, asOf: "2026-12-26", buildMode: "full", backLabel: "All sites", onBack: () => {}, onZoom: () => {}, onShowSharing: () => {},
    }));
    expect(html).toContain(`href="/?q=${f.fei}"`);
    expect(text(html)).toContain(`9 in 10 lay within ${geo.source_error_km.geonames_postal!.p90.toFixed(1)} km`);
    expect(text(html)).toContain("Observed sample discrepancy, not a containment guarantee");
  });
});

describe("drug-to-factory linkage helpers and mini-map", () => {
  it("indexes linked drug names antibiotics-first and truncates cleanly", () => {
    const idx = siteDrugsIndex(drugs);
    const van = drugs.find((d) => d.ndc === "63323-284")!;
    const cef = drugs.find((d) => d.ndc === "67184-1007")!;
    expect(van).toBeDefined();
    expect(cef).toBeDefined();
    for (const ex of TRACE_EXAMPLES) {
      const found = searchSites(ex.query, sites, catalog)!;
      expect(found.products.length, ex.query).toBeGreaterThan(0);
      expect([...found.matches.keys()].some((fei) => placedAt(factories[fei]!)), ex.query).toBe(true);
      expect(ex.label.startsWith(ex.short), ex.label).toBe(true);
    }
    const sampleFei = cef.factories[0]!.fei;
    const entry = idx.get(sampleFei)!;
    expect(entry.names).toEqual(drugsAt(sampleFei, drugs).map((d) => d.name));
    expect(siteDrugsLine(sampleFei, idx, factories[sampleFei], 2)).toContain(entry.names[0]!.slice(1));
    if (entry.total > 2) expect(siteDrugsLine(sampleFei, idx, factories[sampleFei], 2)).toContain(`(+${entry.total - 2})`);
    expect(siteDrugsLine(sampleFei, null, factories[sampleFei])).toMatch(/linked (antibiotic|product)/);
    expect(siteDrugsLine("9999999999", idx, factory({ fei: "9999999999", ndc_count: 3 }))).toContain("not in searchable index");
    expect(siteDrugsLine("9999999999", idx, factory({ fei: "9999999999", ndc_count: 0 }))).toBe("No indexed products");
  });

  it("isolates a focused product, sorts matching bottles, and classifies drug-specific roles", () => {
    const single = searchSites("63323-284", sites, drugs)!;
    const van = focusedProduct(single)!;
    expect(van.ndc).toBe("63323-284");
    expect(matchingProducts(single, factories)).toEqual([]);

    const multi = searchSites("amoxicillin", sites, drugs)!;
    expect(focusedProduct(multi)).toBeNull();
    const list = matchingProducts(multi, factories);
    expect(list.length).toBeGreaterThan(1);
    for (const item of list) {
      expect(item.siteCount).toBe(new Set(item.drug.factories.map((l) => l.fei)).size);
      expect(item.mappedCount).toBeLessThanOrEqual(item.siteCount);
    }

    const base = drug({ ndc: "1111-1111", best_tier: "undisclosed", factories: [
      site({ fei: "1", tier: "undisclosed", linkage_method: "SPL_PROSE_UNIQUE_FEI" }),
      site({ fei: "2", tier: "undisclosed", unconfirmed_address_match: true }),
      site({ fei: "3", tier: "undisclosed", api_mfr: true, product_role_declaration: "api_only_declared" }),
      site({ fei: "4", tier: "undisclosed", api_mfr: false, product_role_declaration: "unspecified" }),
    ] });
    expect(siteRoleBadge(base, "1", null)).toEqual({ label: "Unconfirmed label-text match", kind: "unconfirmed" });
    expect(siteRoleBadge(base, "2", null)).toEqual({ label: "Unconfirmed address match", kind: "unconfirmed" });
    expect(siteRoleBadge(base, "3", null)).toEqual({ label: "API maker", kind: "api" });
    expect(siteRoleBadge(base, "4", null)).toEqual({ label: "Linked site (role unspecified)", kind: "unspecified" });
    expect(siteRoleBadge(base, "missing", null)).toBeNull();
  });

  it("renders DrugMiniMap with adaptive framing, zero unlocated pins, and zero MapLibre", () => {
    const van = drugs.find((d) => d.ndc === "63323-284")!;
    const cef = drugs.find((d) => d.ndc === "67184-1007")!;
    const vanHtml = renderToStaticMarkup(createElement(DrugMiniMap, { drug: van, factories, loading: false }));
    const cefHtml = renderToStaticMarkup(createElement(DrugMiniMap, { drug: cef, factories, loading: false }));

    const vanVb = /viewBox="([^"]+)"/.exec(vanHtml)![1]!;
    const cefVb = /viewBox="([^"]+)"/.exec(cefHtml)![1]!;
    expect(vanVb).toBe(`0 0 ${WORLD.width} ${WORLD.height}`);
    expect(Number(cefVb.split(" ")[2])).toBeLessThan(WORLD.width);
    expect(vanHtml).toContain("View sites on map");
    expect(vanHtml).toContain('href="/map?ndc=63323-284"');
    // Unlocated Melrose Park site (1450022) must never be drawn as a circle.
    expect(vanHtml).not.toContain('data-mini-fei="1450022"');
    expect(vanHtml).toContain('data-mini-fei="3001833549"');
    expect(miniMapViewBox([])).toBe(`0 0 ${WORLD.width} ${WORLD.height}`);

    const drawerSrc = readFileSync("src/components/DrugMiniMap.tsx", "utf8");
    expect(drawerSrc).not.toMatch(/maplibre-gl|next\/(link|navigation)/);
  });

  it("renders SiteInspector with a drug trace stepper and per-drug Trace button", () => {
    const van = drugs.find((d) => d.ndc === "63323-284")!;
    const f = factories["3001833549"]!;
    const html = renderToStaticMarkup(createElement(SiteInspector, {
      factory: f, sharing: [f], geo, drugs, drugsFailed: false, asOf: "2026-12-26", buildMode: "full", backLabel: "All sites",
      onBack: () => {}, onZoom: () => {}, onShowSharing: () => {},
      tracedDrug: { drug: van, index: 1, total: 5, roleLabel: "Finished-dose maker", onPrev: () => {}, onNext: () => {}, onShowAll: () => {} },
      onTraceDrug: () => {},
    }));
    expect(text(html)).toContain("Site 2 of 5");
    expect(text(html)).toContain("Role for this NDC: Finished-dose maker");
    expect(html).toContain('data-trace-stepper="true"');
    expect(html).toContain("Trace vancomycin hydrochloride on map");
  });
});

describe("what a point does and does not say", () => {
  it("says where the close points are, from the data", () => {
    const close = sites.filter((f) => placedAt(f) && isExact(f));
    const us = close.filter((f) => f.country === "US").length;
    expect([us, close.length, close.filter((f) => f.country === "IN").length]).toEqual([279, 306, 0]);
    expect(precisionSkew(sites)!.short).toBe("279 in the US");
    expect(precisionSkew(sites)!.text).toBe("279 of the 306 close points are in the US, and none is in India. Most sites elsewhere stand at the middle of an area, not at a building.");
    expect(precisionSkew([])).toBeNull();
  });

  it("never gives an area point as an address", () => {
    const area = factory({ fei: "1", city: "HYDERABAD" });
    expect(nearText(area)).toBe("Somewhere near Hyderabad, India — exact building not known");
    expect(nearText(factory({ fei: "2", geo_precision: "street", geo_source: "us_census" }))).toBeNull();
    expect(nearText(factory({ fei: "3", lat: null, lng: null, geo_precision: "unlocated", geo_source: null }))).toBeNull();
    expect(text(renderToStaticMarkup(createElement(SiteRow, { factory: area, buildMode: "full", onSelect: () => {}, onHover: () => {} })))).toContain("Somewhere near Hyderabad, India — exact building not known");
  });

  it("gives a site's drug a related brand name only where it holds for all of its products there", () => {
    const tablet = { generic_name: "atorvastatin calcium", is_antibiotic: false, dosage_form: "TABLET, FILM COATED", route: "ORAL", strength: "10 mg", ob_group_id: "ATORVASTATIN CALCIUM|TABLET;ORAL|EQ 10MG BASE|AB", factories: [site({ fei: "1", tier: "undisclosed" })] };
    const one = drug({ ndc: "1-1", best_tier: "undisclosed", ...tablet });
    expect(drugsAt("1", [one])[0]!.brands).toEqual(["Lipitor"]);
    expect(drugsAt("1", [one, drug({ ndc: "1-2", best_tier: "undisclosed", ...tablet, route: null })])[0]!.brands).toEqual([]);
  });
});

describe("the bundled land", () => {
  const world = JSON.parse(readFileSync("public/geo/world-50m.json", "utf8")) as GeoJSON.FeatureCollection<GeoJSON.MultiPolygon | GeoJSON.MultiLineString>;
  const land = world.features.filter((f) => f.geometry.type === "MultiPolygon").flatMap((f) => (f.geometry as GeoJSON.MultiPolygon).coordinates);
  const area = (r: GeoJSON.Position[]) => r.slice(1).reduce((s, [x, y], i) => s + (r[i]![0]! * y! - x! * r[i]![1]!) / 2, 0);
  it("winds outer rings counterclockwise and holes clockwise, as RFC 7946 asks", () => {
    expect(land.length).toBeGreaterThan(500);
    for (const [outer, ...holes] of land) {
      expect(area(outer!)).toBeGreaterThan(0);
      for (const h of holes) expect(area(h)).toBeLessThan(0);
      for (const r of [outer!, ...holes]) expect(r[0]).toEqual(r.at(-1));
    }
  });
  it("has no ring around the North Pole and none across the antimeridian", () => {
    for (const r of land.flat()) {
      expect(Math.max(...r.map((p) => p[1]!))).toBeLessThan(84);
      for (let i = 1; i < r.length; i++) if (r[i]![1]! > -89) expect(Math.abs(r[i]![0]! - r[i - 1]![0]!)).toBeLessThan(180);
    }
  });
});
