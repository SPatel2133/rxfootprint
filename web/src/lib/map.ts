import { geoInterpolate } from "d3-geo";
import { brandOrder, relatedBrands, type BrandMatch } from "./brands";
import { siteRole } from "./evidence";
import { countryName, number, place, plural } from "./format";
import { wordTable } from "./lookup";
import { ndcKeys } from "./ndc";
import { buildSearch, searchDrugs, type SearchEntry } from "./search";
import { isLabelTextLink, TIERS } from "./tiers";
import type { Drug, Factory, FactoryMap, GeoPrecision, GeoSource, GeoSummary, SplMap, Tier } from "./types";

/** The bundled globe is drawn up to here. Beyond it the map needs street tiles. */
export const GLOBE_MAX_ZOOM = 5;
export const STREET_MAX_ZOOM = 15;
/** The only outside host /map may reach. next.config.ts allows no other. */
export const TILE_HOST = "https://tiles.openfreemap.org";
export const STREET_STYLE = `${TILE_HOST}/styles/positron`;

/** Shown while the page is prerendered and by the canvas, which cannot read CSS variables. Same values as globals.css. */
export const MAP_COLORS = {
  ocean: "#dce5ee", land: "#ffffff", coast: "#9aa7b6", border: "#e2e8f0", graticule: "#cfd8e3", ink: "#111827", hotspot: "#b45309", community: "#6b4a6e",
} as const;

/** Red is for EPA flags alone. */
export const TIER_COLOR: Record<Tier, string> = {
  bsi_certified: "#047857", company_disclosed: "#0369a1", undisclosed: "#64748b", hotspot_undisclosed: "#b45309", epa_flagged: "#e11d48",
};

/**
 * The colour of a site. A certificate counts here although Factory.tier leaves
 * it out: that field is about products, and most certificates name only a few.
 */
export const mapTier = (f: Factory): Tier =>
  f.tier === "epa_flagged" || f.epa_violation_flag
    ? "epa_flagged"
    : f.bsi_amr?.certified && !f.unconfirmed_address_match && !f.bsi_amr.unconfirmed_address_match ? "bsi_certified" : f.tier;

// ---------- where a site is, and how well we know it ----------

export interface Placed { lat: number; lng: number; precision: Exclude<GeoPrecision, "unlocated">; source: GeoSource }

/** Null for a site with no point, which is never drawn anywhere. Builds before version 9 hold no points at all. */
export const placedAt = (f: Factory): Placed | null =>
  f.geo_precision && f.geo_precision !== "unlocated" && f.geo_source && f.lat !== null && f.lng !== null
    ? { lat: f.lat, lng: f.lng, precision: f.geo_precision, source: f.geo_source }
    : null;

/** Drawn as a solid dot. The others are rings, because the point stands for an area. */
export const isExact = (f: Factory): boolean => f.geo_precision === "facility_reported" || f.geo_precision === "street";

export interface ZoomCaps {
  /** Where the camera goes by itself. */
  auto: number;
  /** The closest the camera may go by itself, for example when the reader asks for a closer look. */
  max: number;
}

export function zoomCaps(f: Factory): ZoomCaps | null {
  const at = placedAt(f);
  if (!at) return null;
  if (isExact(f)) return { auto: 14, max: STREET_MAX_ZOOM };
  return at.source === "geonames_postal" ? { auto: 9, max: 11 } : { auto: 9, max: 9 };
}

/** Radius of the disc around a ring: what 9 in 10 checked points of the same source stayed within. */
export function uncertaintyKm(f: Factory, geo: GeoSummary | null | undefined): number | null {
  const at = placedAt(f);
  return at?.precision === "postal_or_city" ? (geo?.source_error_km[at.source]?.p90 ?? null) : null;
}

const RAD = Math.PI / 180;
const EARTH_KM = 6371;

export const US_MARKET_POINT: readonly [number, number] = [-98.5, 39.8];

export function isForeignMarketSite(f: Pick<Factory, "country"> | undefined): boolean {
  const country = f?.country?.trim().toUpperCase().replaceAll(".", "").replace(/\s+/g, " ");
  if (!country || !/^[A-Z]{2}/.test(country)) return false;
  if (/^(?:UNKNOWN|UNK|NOT |COUNTRY NOT |UNSPECIFIED|NULL|NONE)/.test(country)) return false;
  if (country.length === 2 && (country === "ZZ" || countryName(country) === country)) return false;
  return !["US", "USA", "UNITED STATES", "UNITED STATES OF AMERICA", "PR", "PRI", "PUERTO RICO"].includes(country);
}

/** Split the great circle at the same latitude on both edges of the map. */
export function greatCircleArc(from: readonly [number, number], to: readonly [number, number], steps = 40): GeoJSON.Position[][] {
  if (!Number.isSafeInteger(steps) || steps < 1) return [];
  for (const [lng, lat] of [from, to]) {
    if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90) return [];
  }
  if (pointKey({ lng: from[0], lat: from[1] }) === pointKey({ lng: to[0], lat: to[1] })) return [];

  const at = geoInterpolate([...from], [...to]);
  const segments: GeoJSON.Position[][] = [];
  let line: GeoJSON.Position[] = [[...from]];
  let last = from[0];
  for (let i = 1; i <= steps; i++) {
    const [lng, lat] = i === steps ? to : at(i / steps);
    if (Math.abs(lng - last) > 180) {
      const edge = Math.sign(last) * 180;
      // Bisect in geodesic distance, since longitude can change rapidly near a pole.
      let lo = (i - 1) / steps;
      let hi = i / steps;
      for (let j = 0; j < 24; j++) {
        const mid = (lo + hi) / 2;
        if (at(mid)[0] * edge > 0) lo = mid;
        else hi = mid;
      }
      const crossing = at((lo + hi) / 2)[1];
      if (last !== edge) line.push([edge, crossing]);
      if (line.length > 1) segments.push(line);
      line = lng === -edge ? [] : [[-edge, crossing]];
    }
    line.push([lng, lat]);
    last = lng;
  }
  if (line.length > 1) segments.push(line);
  return segments;
}

/** A circle on the ground as a closed counterclockwise ring. Every point is on the circle, also around a pole, where the longitudes run through all of them. */
export function circleRing(lng: number, lat: number, km: number, steps = 64): [number, number][] {
  const d = km / EARTH_KM;
  const ring = Array.from({ length: steps }, (_, i): [number, number] => {
    const bearing = -(i / steps) * 2 * Math.PI;
    const y = Math.asin(Math.sin(lat * RAD) * Math.cos(d) + Math.cos(lat * RAD) * Math.sin(d) * Math.cos(bearing));
    // The usual formula has cos(lat) in both arguments, so at a pole both are zero and only rounding is left. Here it is divided out.
    const x = lng * RAD + Math.atan2(Math.sin(bearing) * Math.sin(d), Math.cos(lat * RAD) * Math.cos(d) - Math.sin(lat * RAD) * Math.sin(d) * Math.cos(bearing));
    return [x / RAD, y / RAD];
  });
  return [...ring, ring[0]!];
}

/**
 * The same circle as the outer ring of a GeoJSON polygon. Around a pole the
 * circle is one line across the whole width of a flat map and encloses nothing
 * there, so the ring goes on along the edge at 90 degrees and holds the cap.
 */
export function discRing(lng: number, lat: number, km: number, steps = 64): [number, number][] {
  const ring = circleRing(lng, lat, km, steps);
  let [last] = ring[0]!;
  // Without jumps from one side of the map to the other.
  const line = ring.map(([x, y]): [number, number] => [(last += ((((x - last) % 360) + 540) % 360) - 180), y]);
  const [first, end] = [line[0]!, line.at(-1)!];
  if (Math.abs(end[0] - first[0]) < 180) return ring;
  const pole = Math.sign(lat) * 90;
  return [...line, [end[0], pole], [first[0], pole], first];
}

export const PRECISIONS = ["exact", "area", "unlocated"] as const;
export type PrecisionGroup = (typeof PRECISIONS)[number];
export const PRECISION_LABEL: Record<PrecisionGroup, string> = { exact: "Facility or street", area: "Postal area or city", unlocated: "Unmapped" };
export const precisionGroup = (f: Factory): PrecisionGroup => (!placedAt(f) ? "unlocated" : isExact(f) ? "exact" : "area");

const SOURCE_NAME: Record<GeoSource, string> = {
  epa_echo: "US EPA ECHO", eea_eprtr: "EEA E-PRTR register", us_census: "US Census geocoder", geonames_postal: "GeoNames postal codes",
  geonames_city: "GeoNames cities", reviewed_site: "Reviewed by hand (OpenStreetMap, GeoNames)",
};
export const DISC_NOTE = "Observed sample discrepancy, not a containment guarantee";

export interface PrecisionText { badge: string; source: string | null; caveat: string }

/** What the point stands for, in words. For a site with no point, why it has none. */
export function precisionText(f: Factory): PrecisionText {
  const at = placedAt(f);
  if (!at) {
    return {
      badge: "Unmapped", source: null,
      caveat: f.address
        ? "FDA holds an address, but it did not resolve to one consistent place. We leave it off the map and do not guess a city or country centre."
        : `${f.registration_active === false ? "FDA’s current registration file no longer lists this site, so it gives" : "FDA’s registration file gives"} no address. We leave it off the map and do not guess a country centre.`,
    };
  }
  const source = SOURCE_NAME[at.source];
  if (at.precision === "facility_reported") return { badge: "Facility point", source, caveat: "Official registry facility location (may represent a campus)" };
  if (at.source === "us_census") return { badge: "Street level", source, caveat: "Street address range, not a rooftop" };
  if (at.precision === "street") return { badge: "Street level", source, caveat: "Reviewed street, address or campus point, not a rooftop" };
  if (at.source === "geonames_postal") return { badge: "Postal area", source, caveat: "The middle of the postal code’s places. The site is somewhere around it, not at it" };
  if (at.source === "geonames_city") return { badge: "City", source, caveat: "The city’s point. The site is somewhere in or near the city, not at it" };
  return { badge: "Village, estate or town", source, caveat: "The locality’s point. The plot itself is not identified" };
}

/** "706 of 995 sites placed · 306 to facility or street level · 289 unmapped" */
export const placedSummary = (g: GeoSummary): string[] => [
  `${number(g.mapped_count)} of ${number(g.total_factories)} sites placed`,
  `${number(g.by_precision.facility_reported + g.by_precision.street)} to facility or street level`,
  `${number(g.unlocated_count)} unmapped`,
];

export interface PrecisionSkew { text: string; short: string }

/** How much of the close placing is in one country, in words. Null when the sites give no such pattern. */
export function precisionSkew(factories: Factory[]): PrecisionSkew | null {
  const exact = factories.filter(isExactlyPlaced);
  const us = exact.filter((f) => f.country === "US").length;
  if (exact.length === 0 || us / exact.length < 0.75) return null;
  const india = exact.filter((f) => f.country === "IN").length;
  return {
    text: `${number(us)} of the ${number(exact.length)} close points are in the US, and ${india === 0 ? "none is" : `${number(india)} ${india === 1 ? "is" : "are"}`} in India. Most sites elsewhere stand at the middle of an area, not at a building.`,
    short: `${number(us)} in the US`,
  };
}
const isExactlyPlaced = (f: Factory) => placedAt(f) !== null && isExact(f);

/** For a site we can place only by its area. */
export const nearText = (f: Factory): string | null => (precisionGroup(f) === "area" ? `Somewhere near ${place(f)} — exact building not known` : null);

/** The same reason in one line, for a list. */
export const unmappedReason = (f: Factory): string =>
  f.address ? "Address did not resolve to one place" : f.registration_active === false ? "No address: not in FDA’s current file" : "No address in FDA’s file";

/** The counts that meta.json gives, worked out from the sites, for a build or a moment without them. It knows no errors, so no disc is drawn from it. */
export function geoFrom(factories: Factory[]): GeoSummary {
  const by_precision: GeoSummary["by_precision"] = { facility_reported: 0, street: 0, postal_or_city: 0, unlocated: 0 };
  const by_source: GeoSummary["by_source"] = {};
  for (const f of factories) {
    const at = placedAt(f);
    by_precision[at?.precision ?? "unlocated"]++;
    if (at) by_source[at.source] = (by_source[at.source] ?? 0) + 1;
  }
  return { total_factories: factories.length, mapped_count: factories.length - by_precision.unlocated, unlocated_count: by_precision.unlocated, by_precision, by_source, source_error_km: {} };
}

// ---------- sites that share a point ----------

/** One name for one place on the ground: 180 and -180 are the same meridian, 0 and -0 the same number, and at a pole every longitude is. */
const pointKey = ({ lat, lng }: Pick<Placed, "lat" | "lng">) => `${lat === 0 ? 0 : lat},${lng === 0 || Math.abs(lat) === 90 ? 0 : lng === -180 ? 180 : lng}`;

export function groupByPoint(factories: Iterable<Factory>): Map<string, Factory[]> {
  const groups = new Map<string, Factory[]>();
  for (const f of factories) {
    const at = placedAt(f);
    if (!at) continue;
    const list = groups.get(pointKey(at));
    if (list) list.push(f);
    else groups.set(pointKey(at), [f]);
  }
  return groups;
}

/**
 * The sites to draw: every one in full color, and one faded mark for a point
 * where no site is. Eight faded marks on one point would add up to a dark one.
 */
export function drawnSites(groups: Map<string, Factory[]>, shown: ReadonlySet<string>): Factory[] {
  return [...groups.values()].flatMap((here) => {
    const on = here.filter((f) => shown.has(f.fei));
    return on.length > 0 ? on : here.slice(0, 1);
  });
}

/** Names the point of a site, so a mark can be found by any site that stands on it. */
export const pointOf = (f: Factory | undefined): string | null => {
  const at = f && placedAt(f);
  return at ? pointKey(at) : null;
};

export const sharedWith = (f: Factory, groups: Map<string, Factory[]>): Factory[] => {
  const at = placedAt(f);
  return at ? (groups.get(pointKey(at)) ?? []) : [];
};

/** MapLibre returns a feature once per tile and per layer that draws it, so one site can come back several times. */
export const uniqueFeis = (features: { properties?: Record<string, unknown> | null }[]): string[] =>
  [...new Set(features.map((x) => x.properties?.fei).filter((x): x is string => typeof x === "string"))];

/** What a click found. One point stands for all its sites, also those that a filter has faded. */
export function pickFrom(feis: string[], factories: FactoryMap, groups: Map<string, Factory[]>): { feis: string[]; samePoint: boolean } {
  const points = new Map<string, Factory[]>();
  for (const fei of feis) {
    const f = factories[fei];
    const at = f && placedAt(f);
    if (at) points.set(pointKey(at), groups.get(pointKey(at)) ?? [f]);
  }
  return { feis: [...points.values()].flat().map((f) => f.fei), samePoint: points.size === 1 };
}

// ---------- search and filters ----------

export interface SiteMatch {
  /** Products of the search that link to the site. Zero when the site itself matched. */
  products: number;
  /** Set when no confirmed link ties any of those products to the site. */
  unconfirmed: "label_text" | "address" | null;
}

export interface SiteSearch { matches: Map<string, SiteMatch>; products: Drug[] }

const wordsOf = (text: string) => text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const COUNTRY_ALIASES = wordTable({ US: "usa america", GB: "uk britain england", AE: "uae", KR: "south korea", TR: "turkey", CZ: "czech republic" });
const siteWords = new WeakMap<Factory, string[]>();

function wordsAbout(f: Factory): string[] {
  let words = siteWords.get(f);
  if (!words) {
    words = wordsOf([f.fei, f.name, f.address, f.city, f.region, f.country, countryName(f.country), COUNTRY_ALIASES[f.country]].filter(Boolean).join(" "));
    siteWords.set(f, words);
  }
  return words;
}

const drugEntries = new WeakMap<Drug[], { entries: SearchEntry[]; byNdc: Map<string, Drug> }>();

/**
 * The index for drug names alone. The one on the home page also finds a product
 * by its labeler or by any linked site, so "Hyderabad" there would light up
 * every other site of a product that is also made in Hyderabad.
 */
function drugIndex(drugs: Drug[]) {
  let index = drugEntries.get(drugs);
  if (!index) {
    index = { entries: buildSearch(drugs.map((d) => ({ ...d, labeler: "", factories: [] }))), byNdc: new Map(drugs.map((d) => [d.ndc, d])) };
    drugEntries.set(drugs, index);
  }
  return index;
}

/** Sites whose own record matches, and sites linked to a product that does. Null when nothing was asked. */
export function searchSites(query: string, factories: Factory[], drugs: Drug[] | null): SiteSearch | null {
  const wanted = wordsOf(query);
  if (wanted.length === 0) return null;
  const matches = new Map<string, SiteMatch>();
  const isCode = /^[\d\s-]+$/.test(query.trim());
  for (const f of factories) {
    // Digits alone are an FEI or an NDC, never part of a street address.
    const words = wordsAbout(f);
    if (isCode ? f.fei.startsWith(wanted.join("")) && wanted.join("").length >= 4 : wanted.every((w) => words.some((x) => x.startsWith(w)))) matches.set(f.fei, { products: 0, unconfirmed: null });
  }
  if (!drugs) return { matches, products: [] };
  const { entries, byNdc } = drugIndex(drugs);
  const known = new Set(factories.map((f) => f.fei));
  const products = searchDrugs(entries, query).map((d) => byNdc.get(d.ndc)!);
  for (const d of products) {
    for (const link of d.factories) {
      if (!known.has(link.fei)) continue;
      const unconfirmed = isLabelTextLink(link) ? "label_text" : link.unconfirmed_address_match ? "address" : null;
      const m = matches.get(link.fei);
      if (m) matches.set(link.fei, { products: m.products + 1, unconfirmed: m.products === 0 ? unconfirmed : unconfirmed && m.unconfirmed });
      else matches.set(link.fei, { products: 1, unconfirmed });
    }
  }
  return { matches, products };
}

export const RECORDS_HELD = ["", "epa_echo", "tri_2025", "eprtr_archive", "regulatory_orders"] as const;
export type RecordsHeldFilter = (typeof RECORDS_HELD)[number];
export const RECORDS_HELD_LABEL: Record<RecordsHeldFilter, string> = {
  "": "Any record held",
  epa_echo: "EPA ECHO",
  tri_2025: "EPA TRI 2025",
  eprtr_archive: "EU E-PRTR",
  regulatory_orders: "Indian orders",
};

export function matchesRecordsHeld(f: Factory, record: RecordsHeldFilter): boolean {
  if (!record) return true;
  if (record === "epa_echo") return Boolean(f.epa_echo);
  if (record === "tri_2025") return Boolean(f.tri_2025);
  if (record === "eprtr_archive") return Boolean(f.eprtr_archive);
  return (f.regulatory_orders?.length ?? 0) > 0;
}

export interface SiteFilter { tiers: ReadonlySet<Tier>; precisions: ReadonlySet<PrecisionGroup> }
export const NO_FILTER: SiteFilter = { tiers: new Set(), precisions: new Set() };

/** The sites on screen in full colour, best answer first. Without a search that is what the map can show, then the rest. An empty set of tiers or precisions means all of them. */
export function filterSites(factories: Factory[], { tiers, precisions }: SiteFilter, search: SiteSearch | null): Factory[] {
  const rank = (f: Factory) => search?.matches.get(f.fei);
  return factories
    .filter((f) => (!search || search.matches.has(f.fei)) && (tiers.size === 0 || tiers.has(mapTier(f))) && (precisions.size === 0 || precisions.has(precisionGroup(f))))
    .sort((a, b) =>
      (search ? 0 : Number(!placedAt(a)) - Number(!placedAt(b))) || Number(Boolean(rank(a)?.unconfirmed)) - Number(Boolean(rank(b)?.unconfirmed)) || (rank(b)?.products ?? 0) - (rank(a)?.products ?? 0) ||
      b.antibiotic_ndc_count - a.antibiotic_ndc_count || b.ndc_count - a.ndc_count || (a.name ?? "").localeCompare(b.name ?? ""));
}

export const countTiers = (factories: Factory[]): { tier: Tier; count: number }[] =>
  TIERS.map((tier) => ({ tier, count: factories.filter((f) => mapTier(f) === tier).length }));

/** Products behind one site, by drug, those with the most products first. */
export interface SiteDrug {
  name: string;
  count: number;
  antibiotic: boolean;
  unconfirmed: SiteMatch["unconfirmed"];
  /** Related brand names that hold for every one of these products. One vial among the tablets leaves none. */
  brands: string[];
}

export function drugsAt(fei: string, drugs: Drug[]): SiteDrug[] {
  const found = new Map<string, SiteDrug>();
  for (const d of drugs) {
    const link = d.factories.find((f) => f.fei === fei);
    if (!link) continue;
    const name = d.generic_name.toLowerCase();
    const unconfirmed = isLabelTextLink(link) ? "label_text" : link.unconfirmed_address_match ? "address" : null;
    const seen = found.get(name);
    const brands = seen?.brands.length === 0 ? [] : relatedBrands(d);
    if (seen) Object.assign(seen, { count: seen.count + 1, unconfirmed: unconfirmed && seen.unconfirmed, brands: seen.brands.filter((b) => brands.includes(b)) });
    else found.set(name, { name, count: 1, antibiotic: d.is_antibiotic, unconfirmed, brands });
  }
  return [...found.values()].sort((a, b) => Number(b.antibiotic) - Number(a.antibiotic) || b.count - a.count || a.name.localeCompare(b.name));
}

export const UNCONFIRMED_LABEL = { label_text: "Unconfirmed label-text match", address: "Unconfirmed address match" } as const;

export interface SiteDrugsEntry { names: string[]; total: number }

const siteDrugsCache = new WeakMap<Drug[], Map<string, SiteDrugsEntry>>();

/** Generic drug names linked to every FEI, sorted antibiotics-first and by NDC count (matching drugsAt). */
export function siteDrugsIndex(drugs: Drug[]): Map<string, SiteDrugsEntry> {
  let cached = siteDrugsCache.get(drugs);
  if (cached) return cached;
  const raw = new Map<string, Map<string, { antibiotic: boolean; count: number }>>();
  for (const d of drugs) {
    const name = d.generic_name.toLowerCase();
    const seenFeis = new Set<string>();
    for (const link of d.factories) {
      if (seenFeis.has(link.fei)) continue;
      seenFeis.add(link.fei);
      let byDrug = raw.get(link.fei);
      if (!byDrug) {
        byDrug = new Map();
        raw.set(link.fei, byDrug);
      }
      const prev = byDrug.get(name);
      if (prev) {
        prev.count++;
        prev.antibiotic = prev.antibiotic || d.is_antibiotic;
      } else {
        byDrug.set(name, { antibiotic: d.is_antibiotic, count: 1 });
      }
    }
  }
  cached = new Map();
  for (const [fei, byDrug] of raw) {
    const names = [...byDrug.entries()]
      .sort((a, b) => Number(b[1].antibiotic) - Number(a[1].antibiotic) || b[1].count - a[1].count || a[0].localeCompare(b[0]))
      .map(([name]) => name);
    cached.set(fei, { names, total: names.length });
  }
  siteDrugsCache.set(drugs, cached);
  return cached;
}

/** One-line preview of the drugs linked to a factory. Keeps a stable line while search_index loads. */
export function siteDrugsLine(fei: string, index: Map<string, SiteDrugsEntry> | null, factory?: Factory, maxNames = 3): string {
  if (!index) {
    if (!factory) return "";
    return factory.antibiotic_ndc_count > 0 ? plural(factory.antibiotic_ndc_count, "linked antibiotic") : plural(factory.ndc_count, "linked product");
  }
  const entry = index.get(fei);
  if (!entry || entry.names.length === 0) {
    return factory && factory.ndc_count > 0 ? `${plural(factory.ndc_count, "product")} (not in searchable index)` : "No indexed products";
  }
  const shown = entry.names.slice(0, maxNames);
  const first = shown[0]!;
  shown[0] = first.charAt(0).toUpperCase() + first.slice(1);
  const rest = entry.total - shown.length;
  return `${shown.join(", ")}${rest > 0 ? ` (+${number(rest)})` : ""}`;
}

/** The single Drug being traced when a search narrows to exactly one bottle/NDC. */
export const focusedProduct = (search: SiteSearch | null): Drug | null =>
  search !== null && search.products.length === 1 ? (search.products[0] ?? null) : null;

export interface MatchedProduct { drug: Drug; siteCount: number; mappedCount: number }

/** Deduplicated matching products sorted for picking one exact bottle to trace on the globe. A search by brand puts that brand first. */
export function matchingProducts(search: SiteSearch | null, factories: FactoryMap | null, brand: BrandMatch | null = null): MatchedProduct[] {
  if (!search || search.products.length <= 1) return [];
  const order = new Map(brand ? search.products.map((d) => [d, brandOrder(d, brand)]) : []);
  return search.products
    .map((drug) => {
      const feis = [...new Set(drug.factories.map((l) => l.fei))];
      const mappedCount = factories ? feis.filter((fei) => factories[fei] && placedAt(factories[fei]) !== null).length : 0;
      return { drug, siteCount: feis.length, mappedCount };
    })
    .sort((a, b) =>
      (brand ? order.get(a.drug)! - order.get(b.drug)! : 0) ||
      Number(b.mappedCount > 0) - Number(a.mappedCount > 0) ||
      (b.drug.medicaid_rx_2025 ?? 0) - (a.drug.medicaid_rx_2025 ?? 0) ||
      b.siteCount - a.siteCount ||
      a.drug.ndc.localeCompare(b.drug.ndc),
    );
}

export interface SiteRoleBadge {
  label: string;
  kind: "api_and_fdf" | "api" | "fdf" | "unconfirmed" | "unspecified";
}

/** Drug-specific manufacturing role label for a single traced NDC and FEI. */
export function siteRoleBadge(drug: Drug, fei: string, splMap: SplMap | null): SiteRoleBadge | null {
  const link = drug.factories.find((l) => l.fei === fei);
  if (!link) return null;
  if (isLabelTextLink(link)) return { label: UNCONFIRMED_LABEL.label_text, kind: "unconfirmed" };
  if (link.unconfirmed_address_match) return { label: UNCONFIRMED_LABEL.address, kind: "unconfirmed" };
  const r = siteRole(drug, link, splMap);
  if (r.makesApi && r.makesFdf) return { label: "API & finished-dose maker", kind: "api_and_fdf" };
  if (r.makesApi) return { label: "API maker", kind: "api" };
  if (r.makesFdf) return { label: "Finished-dose maker", kind: "fdf" };
  return { label: "Linked site (role unspecified)", kind: "unspecified" };
}

/** Real indexed examples for one-click drug-to-factory tracing on /map. */
export const TRACE_EXAMPLES: readonly { label: string; short: string; query: string }[] = [
  { label: "Advil (ibuprofen)", short: "Advil", query: "advil" },
  { label: "Lipitor (atorvastatin)", short: "Lipitor", query: "lipitor" },
  { label: "Zoloft (sertraline)", short: "Zoloft", query: "zoloft" },
  { label: "Vancomycin 1 g", short: "Vancomycin", query: "63323-284" },
];

// ---------- links ----------

/** A link to several sites holds no more than this. */
export const MAX_MAP_FEIS = 60;

export function parseFeisParam(raw: string | null | undefined, factories?: FactoryMap | null): string[] {
  const feis = new Set<string>();
  for (const token of raw?.split(",") ?? []) {
    const fei = token.trim();
    // The index includes a legacy three-digit FEI. Only trust those with a matching record.
    if (!/^\d{4,15}$/.test(fei) && !(factories && /^\d{3}$/.test(fei))) continue;
    if (factories && !Object.hasOwn(factories, fei)) continue;
    feis.add(fei);
    if (feis.size === MAX_MAP_FEIS) break;
  }
  return [...feis];
}

/** A cabinet's sites, after a hash, because the list hints at the medicines. The second list names those that no confirmed link ties to the cabinet. */
export function feisHref(feis: readonly string[], unconfirmed: readonly string[] | null): string {
  const held = feis.slice(0, MAX_MAP_FEIS);
  return `/map#feis=${held.join(",")}${unconfirmed ? `&unconfirmed=${unconfirmed.filter((f) => held.includes(f)).join(",")}` : ""}`;
}

/** Reads ?feis= too, from links made before the list moved behind the hash. `unconfirmed` is null where the link does not say. */
export function parseFeisLink(search: string, hash: string): { feis: string; unconfirmed: string | null } | null {
  const p = new URLSearchParams(/^#feis=/.test(hash) ? hash.slice(1) : search);
  const feis = p.get("feis")?.trim();
  return feis ? { feis, unconfirmed: p.get("unconfirmed") } : null;
}

/**
 * A region's sites, in the same form as a cabinet's. `place` says that no
 * cabinet is behind them. The map names the region only if its own record
 * lists every site, so an edited link cannot tie a factory to it.
 */
export const regionTraceHref = (place: string, feis: readonly string[]): string => `${feisHref(feis, [])}&place=${place}`;

export function parseTracePlace(hash: string): string | null {
  const place = /^#feis=/.test(hash) ? new URLSearchParams(hash.slice(1)).get("place") : null;
  return place && /^[a-z0-9_]{1,60}$/.test(place) ? place : null;
}

export interface MapLink { fei: string | null; query: string; ndc: boolean }

/** Reads ?fei=, ?ndc= and ?drug=. After a hash the same words work, and the browser never sends those to our server. */
export function parseMapLink(search: string, hash = ""): MapLink {
  const p = new URLSearchParams(/^#(feis?|ndc|drug)=/.test(hash) ? hash.slice(1) : search);
  const text = (name: string) => p.get(name)?.trim().slice(0, 120) || null;
  const fei = text("fei");
  const ndc = text("ndc");
  return { fei: fei && /^\d{1,10}$/.test(fei) ? fei : null, query: ndc ?? text("drug") ?? "", ndc: ndc !== null };
}

export function mapHref({ fei, query }: { fei?: string | null; query?: string }, { quiet = false } = {}): string {
  const p = new URLSearchParams();
  if (query?.trim()) p.set(ndcKeys(query).length > 0 ? "ndc" : "drug", query.trim());
  if (fei) p.set("fei", fei);
  return p.size === 0 ? "/map" : `/map${quiet ? "#" : "?"}${p}`;
}

// ---------- camera ----------

export interface View { center: [number, number]; zoom: number }

/** Degrees between the middle and the farthest point still shown. Beyond it a globe hides the point behind its edge. */
const WIDEST = 62;
const TILE = 512;

/** Distance from the camera to the middle of the map, in heights of the map, at MapLibre's own field of view. */
const CAMERA = 1.5;

/** Zoom at which the globe fills `share` of the shorter side. Its scale follows latitude, and the camera is so near that the edge it sees is smaller than the globe. */
export function globeZoom(width: number, height: number, lat: number, share = 0.9): number {
  const edge = (Math.min(width, height) * share) / 2;
  const away = CAMERA * height;
  const radius = (edge * edge + edge * Math.hypot(edge, away)) / away;
  return Math.log2((2 * Math.PI * radius * Math.cos(lat * RAD)) / TILE);
}

export const globalView = (width: number, height: number): View => {
  const lat = 28;
  return { center: [38, lat], zoom: globeZoom(width, height, lat) };
};

/** Holds every given site, at a zoom no closer than the least certain of them allows. Null when none has a point. */
export function viewFor(factories: Factory[], width: number, height: number): View | null {
  const sites = factories.flatMap((f) => placedAt(f) ?? []);
  if (sites.length === 0) return null;
  const vectors = sites.map(({ lat, lng }) => [Math.cos(lat * RAD) * Math.cos(lng * RAD), Math.cos(lat * RAD) * Math.sin(lng * RAD), Math.sin(lat * RAD)] as const);
  const sum = vectors.reduce(([x, y, z], v) => [x + v[0], y + v[1], z + v[2]] as const, [0, 0, 0] as const);
  const length = Math.hypot(...sum);
  if (length < 1e-6) return globalView(width, height);
  const mid = sum.map((n) => n / length) as [number, number, number];
  const lat = Math.asin(mid[2]) / RAD;
  const lng = Math.atan2(mid[1], mid[0]) / RAD;
  const spread = Math.acos(Math.min(1, Math.max(-1, Math.min(...vectors.map((v) => v[0] * mid[0] + v[1] * mid[1] + v[2] * mid[2])))));
  const cap = Math.min(...factories.flatMap((f) => zoomCaps(f)?.auto ?? []));
  if (spread / RAD > WIDEST) return { center: [lng, Math.max(-60, Math.min(60, lat))], zoom: globeZoom(width, height, lat) };
  // The globe's radius in pixels at zoom z is TILE * 2^z / (2 pi cos lat).
  const zoom = spread < 1e-6 ? cap : Math.log2((0.38 * Math.min(width, height) * 2 * Math.PI * Math.cos(lat * RAD)) / (TILE * Math.sin(spread)));
  return { center: [lng, lat], zoom: Math.min(cap, zoom) };
}

/** A search moves the map no closer than this, so typing never asks another host for street tiles. Opening a site does. */
const SEARCH_ZOOM = 4.5;

export function searchView(factories: Factory[], width: number, height: number): View | null {
  const view = viewFor(factories, width, height);
  return view && { ...view, zoom: Math.min(view.zoom, SEARCH_ZOOM) };
}

export interface Hub {
  name: string;
  view: View;
  /** How far from the middle a site may be to count as near. About what the map shows on a desktop screen. */
  km: number;
  /** An address in the area. Sites with no point are found by it, so an area whose addresses did not resolve never looks empty of factories. */
  address: RegExp;
}

/** Shortcuts to places where many of the sites stand close together. */
export const HUBS: Hub[] = [
  { name: "Patancheru", view: { center: [78.24, 17.53], zoom: 9 }, km: 50, address: /patancheru|bollaram|sangareddy|medchal|hyderabad/i },
  { name: "Baddi", view: { center: [76.8, 30.98], zoom: 9 }, km: 50, address: /baddi|barotiwala|nalagarh|solan/i },
  { name: "Ahmedabad", view: { center: [72.5, 23.0], zoom: 8 }, km: 100, address: /ahmedabad|sanand|bavla|gandhinagar|mehsana/i },
  { name: "Jinan", view: { center: [117.1, 36.68], zoom: 8 }, km: 100, address: /jinan|zibo/i },
  { name: "Northern Italy", view: { center: [9.8, 45.4], zoom: 7 }, km: 150, address: /\b(milan|milano|lombard\w*|bergamo|brescia|varese|lodi|pavia|piacenza|parma|torino|novara|vicenza|verona|padova)\b.*italy/i },
  { name: "New Jersey", view: { center: [-74.5, 40.4], zoom: 8 }, km: 100, address: /new jersey/i },
  { name: "Puerto Rico", view: { center: [-66.4, 18.22], zoom: 8 }, km: 120, address: /puerto rico/i },
  { name: "Dhaka", view: { center: [90.42, 23.9], zoom: 9 }, km: 50, address: /dhaka|gazipur|narayanganj/i },
  // Jiangsu has a Taizhou too, 400 km away.
  { name: "Taizhou", view: { center: [121.35, 28.75], zoom: 8 }, km: 80, address: /linhai|(taizhou|jiaojiang|xianju)\b.*zhejiang/i },
  { name: "Shijiazhuang", view: { center: [114.55, 38.03], zoom: 8 }, km: 80, address: /shijiazhuang/i },
  { name: "Bengaluru", view: { center: [77.6, 12.98], zoom: 9 }, km: 50, address: /bengaluru|bangalore/i },
  { name: "Zagreb / Sava", view: { center: [15.85, 45.85], zoom: 9 }, km: 50, address: /zagreb|prigorje brdovecko/i },
];

/** Along the ground. */
export function kmBetween([lng1, lat1]: [number, number], [lng2, lat2]: [number, number]): number {
  const h = Math.sin(((lat2 - lat1) * RAD) / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lng2 - lng1) * RAD) / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const isNear = (f: Factory, hub: Hub): boolean => {
  const at = placedAt(f);
  return at ? kmBetween([at.lng, at.lat], hub.view.center) <= hub.km : hub.address.test(f.registered_address ?? "");
};

export interface RegionLabel {
  /** "beside" is to the right on two lines. */
  side: "right" | "beside" | "below" | "above";
  /** From the marker's middle. */
  left: number;
  width: number;
}

/** Radius of the marker, and from its middle to a label beside it. Same sizes as .map-region in globals.css. */
const REGION_MARK = 9;
const REGION_GAP = 15;
const LABEL_EDGE = 4;
/** From the marker's middle to the end of two lines below it. */
const LABEL_BLOCK = 45;

/**
 * Where the name of a study region goes, so that the frame never cuts it: beside
 * its marker on one line, else there on two, else below or above it and moved
 * inwards. `line` and `wrapped` are its widths on one line and on two. Null when
 * the marker itself is not wholly in the frame.
 */
export function regionLabel(x: number, y: number, line: number, wrapped: number, width: number, height: number): RegionLabel | null {
  if (x < REGION_MARK || x > width - REGION_MARK || y < REGION_MARK || y > height - REGION_MARK) return null;
  const room = width - LABEL_EDGE - x - REGION_GAP;
  if (line <= room) return { side: "right", left: REGION_GAP, width: line };
  if (wrapped <= room && y >= LABEL_BLOCK / 2 && y <= height - LABEL_BLOCK / 2) return { side: "beside", left: REGION_GAP, width: wrapped };
  const w = Math.min(wrapped, width - 2 * LABEL_EDGE);
  const left = Math.max(LABEL_EDGE, Math.min(width - LABEL_EDGE - w, x - w / 2)) - x;
  return { side: y + LABEL_BLOCK > height ? "above" : "below", left, width: w };
}

/** The studies give one marker per region and no boundary, so the outline is a plain distance and says so. */
export const BASIN_KM = 25;
