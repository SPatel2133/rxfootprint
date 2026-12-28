"use client";

import { Globe } from "lucide-react";
import {
  Map as MapLibreMap, Marker, setWorkerUrl,
  type ExpressionSpecification, type GeoJSONSource, type LayerSpecification, type MapMouseEvent, type SourceSpecification, type StyleSpecification,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";
import { place, plural, siteName } from "@/lib/format";
import {
  BASIN_KM, discRing, drawnSites, globalView, GLOBE_MAX_ZOOM, greatCircleArc, groupByPoint, isExact, isForeignMarketSite, MAP_COLORS, mapTier, pickFrom, placedAt, pointOf, precisionText, regionLabel, siteDrugsLine, STREET_MAX_ZOOM, STREET_STYLE, TIER_COLOR, TILE_HOST, uncertaintyKm,
  uniqueFeis, US_MARKET_POINT, type SiteDrugsEntry, type View,
} from "@/lib/map";
import { tierRank } from "@/lib/tiers";
import type { Community, Factory, FactoryMap, GeoSummary, Hotspot } from "@/lib/types";

/** "off" until the reader zooms in, then "ready" or "failed". */
export type StreetState = "off" | "loading" | "ready" | "failed";
/** A new object starts a new flight. A null view means the whole globe. */
export interface Flight { view: View | null }

export interface TracedPin {
  fei: string;
  index: number;
  shortLabel: string;
  tag: string | null;
  color: string;
}

export interface GlobeMapProps {
  factories: FactoryMap;
  sites: Factory[];
  geo: GeoSummary | null;
  hotspots: Hotspot[];
  /** Other studied places. Drawn apart from the hotspots, and never tied to a site. */
  communities?: Community[];
  /** Sites in full colour. The others fade. */
  shown: ReadonlySet<string>;
  selected: string | null;
  hovered: string | null;
  flight: Flight | null;
  /** Counts up when the reader asks to try the street map again. */
  retry: number;
  /** Leaves one finger and the wheel to the page. */
  cooperative: boolean;
  /** Linked drug names per FEI for hover tooltips. */
  drugsIndex?: Map<string, SiteDrugsEntry> | null;
  /** Mapped factories when tracing one specific drug product. */
  tracedSites?: TracedPin[];
  /** A cabinet can highlight sites without numbered drug pins. */
  arcFeis?: ReadonlySet<string>;
  /** When true, hides antibiotic-only BSI/company/hotspot colors during an everyday drug trace. */
  nonAntibioticTrace?: boolean;
  onResetGlobe?: () => void;
  onPick: (pick: { feis: string[]; samePoint: boolean }) => void;
  onStreet: (state: StreetState) => void;
  /** WebGL2 could not start after all. */
  onUnavailable: () => void;
}

type Json = GeoJSON.FeatureCollection;
const EMPTY: Json = { type: "FeatureCollection", features: [] };
const collection = (features: GeoJSON.Feature[]): Json => ({ type: "FeatureCollection", features });
const disc = (lng: number, lat: number, km: number, properties: object): GeoJSON.Feature => ({
  type: "Feature", properties, geometry: { type: "Polygon", coordinates: [discRing(lng, lat, km)] },
});

function supplyArcs(feis: ReadonlySet<string>, factories: FactoryMap): Json {
  const features: GeoJSON.Feature[] = [];
  for (const fei of feis) {
    const f = factories[fei];
    const at = f && placedAt(f);
    if (!at || !isForeignMarketSite(f)) continue;
    const coordinates = greatCircleArc([at.lng, at.lat], US_MARKET_POINT);
    if (coordinates.length) features.push({ type: "Feature", properties: { fei }, geometry: { type: "MultiLineString", coordinates } });
  }
  if (!features.length) return EMPTY;
  features.push({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [...US_MARKET_POINT] } });
  return collection(features);
}

/** Street tiles start here, a little before the globe's own limit is reached. */
const STREET_FROM = GLOBE_MAX_ZOOM - 0.25;
const STREET_SOURCE = "street";
const STREET_TIMEOUT = 8000;
/** Failed tiles in a row, with none in between that loaded, before the street map counts as down. */
const MAX_TILE_ERRORS = 6;

/** The ones a reader needs to find their way before the street map brings its own. */
const COUNTRIES: [string, number, number][] = [
  ["United States", -101, 41.5], ["Canada", -108, 59], ["Mexico", -103, 25], ["Brazil", -52, -9], ["Argentina", -65, -36], ["Russia", 96, 63], ["China", 96, 36], ["India", 79.5, 24.5], ["Australia", 134, -25],
  ["Saudi Arabia", 45, 24], ["South Africa", 24, -30], ["Algeria", 2.5, 28],
];

const byZoom = (...stops: [number, number | ExpressionSpecification][]) => ["interpolate", ["linear"], ["zoom"], ...stops.flat()] as unknown as ExpressionSpecification;
/** A point that stands for several sites is a little larger. */
const radius = (extra = 0) => {
  const at = (r: number): ExpressionSpecification => ["+", r + extra, ["case", [">", ["get", "n"], 1], 1.5, 0]];
  return byZoom([1, at(3.2)], [5, at(5)], [9, at(7)], [14, at(9)]);
};
const RING = 2;
const FADED: ExpressionSpecification = ["case", ["get", "on"], 1, 0.14];
const AREA: ExpressionSpecification = ["==", ["get", "exact"], false];
const EXACT: ExpressionSpecification = ["==", ["get", "exact"], true];
const TRACED: ExpressionSpecification = ["==", ["get", "traced"], true];
const standingAt = (point: string | null): ExpressionSpecification => ["==", ["get", "at"], point ?? ""];
const NOBODY = standingAt(null);
const kind = (...names: string[]) => ["in", ["get", "kind"], ["literal", names]] as ExpressionSpecification;
const FADES_OUT = byZoom([GLOBE_MAX_ZOOM, 1], [GLOBE_MAX_ZOOM + 1, 0]);

const localStyle = (): StyleSpecification => ({
  version: 8,
  projection: { type: "globe" },
  sources: {
    world: { type: "geojson", data: "/geo/world-50m.json", maxzoom: 6 },
    basins: { type: "geojson", data: EMPTY },
    communities: { type: "geojson", data: EMPTY },
    discs: { type: "geojson", data: EMPTY },
    arcs: { type: "geojson", data: EMPTY },
    sites: { type: "geojson", data: EMPTY, maxzoom: 12 },
  },
  layers: [
    { id: "ocean", type: "background", paint: { "background-color": MAP_COLORS.ocean } },
    { id: "graticule", type: "line", source: "world", filter: kind("graticule"), paint: { "line-color": MAP_COLORS.graticule, "line-width": 0.75 } },
    { id: "land", type: "fill", source: "world", filter: kind("land", "land_cut"), paint: { "fill-color": MAP_COLORS.land } },
    { id: "borders", type: "line", source: "world", filter: kind("border"), paint: { "line-color": MAP_COLORS.border, "line-width": byZoom([1, 0.8], [5, 1.4]) } },
    // Land cut at the antimeridian brings its own coast, so the cut does not show as a line.
    { id: "coast", type: "line", source: "world", filter: kind("land", "coast"), paint: { "line-color": MAP_COLORS.coast, "line-width": byZoom([1, 0.5], [5, 0.9]) } },
    // Street layers go in here.
    { id: "basins", type: "line", source: "basins", minzoom: 5, paint: { "line-color": MAP_COLORS.hotspot, "line-width": 1.25, "line-dasharray": [4, 3], "line-opacity": 0.8 } },
    // Wider than any site mark and hollow, so a pin inside it stays readable. It takes no clicks.
    { id: "community-markers", type: "circle", source: "communities", paint: {
      "circle-radius": byZoom([1, 6.5], [5, 11], [9, 18]), "circle-color": MAP_COLORS.community, "circle-opacity": 0.08, "circle-stroke-width": 1.5, "circle-stroke-color": MAP_COLORS.community, "circle-stroke-opacity": 0.75,
    } },
    { id: "discs", type: "fill", source: "discs", minzoom: 8, paint: { "fill-color": ["get", "color"], "fill-opacity": 0.05 } },
    { id: "disc-edges", type: "line", source: "discs", minzoom: 8, paint: { "line-color": ["get", "color"], "line-width": 1, "line-opacity": 0.3 } },
    { id: "supply-arcs", type: "line", source: "arcs", filter: ["==", "$type", "LineString"], paint: {
      "line-color": "#b4341c", "line-width": 1.7, "line-dasharray": [2, 2], "line-opacity": 0.85,
    } },
    { id: "us-market-dot", type: "circle", source: "arcs", filter: ["==", "$type", "Point"], paint: {
      "circle-radius": 4, "circle-color": "#ffffff", "circle-stroke-color": "#141311", "circle-stroke-width": 2, "circle-stroke-opacity": 0.85,
    } },
    { id: "traced-halo", type: "circle", source: "sites", filter: TRACED, paint: { "circle-radius": radius(6), "circle-color": ["get", "color"], "circle-opacity": 0.16, "circle-stroke-width": 1.5, "circle-stroke-color": ["get", "color"], "circle-stroke-opacity": 0.45 } },
    { id: "tri-ring", type: "circle", source: "sites", filter: ["all", ["==", ["get", "tri"], true], ["==", ["get", "on"], true]], paint: { "circle-radius": radius(3.5), "circle-opacity": 0, "circle-stroke-width": 1.5, "circle-stroke-color": "#0f766e", "circle-stroke-opacity": 0.9 } },
    { id: "halos", type: "circle", source: "sites", filter: AREA, layout: { "circle-sort-key": ["get", "order"] }, paint: { "circle-radius": radius(1.5), "circle-color": "#ffffff", "circle-opacity": FADED } },
    { id: "rings", type: "circle", source: "sites", filter: AREA, layout: { "circle-sort-key": ["get", "order"] }, paint: {
      "circle-radius": radius(-RING), "circle-color": "#ffffff", "circle-opacity": FADED, "circle-stroke-width": RING, "circle-stroke-color": ["get", "color"], "circle-stroke-opacity": FADED,
    } },
    { id: "dots", type: "circle", source: "sites", filter: EXACT, layout: { "circle-sort-key": ["get", "order"] }, paint: {
      "circle-radius": radius(), "circle-color": ["get", "color"], "circle-opacity": FADED, "circle-stroke-width": 1.5, "circle-stroke-color": "#ffffff", "circle-stroke-opacity": FADED,
    } },
    { id: "hovered", type: "circle", source: "sites", filter: NOBODY, paint: { "circle-radius": radius(3), "circle-opacity": 0, "circle-stroke-width": 1.5, "circle-stroke-color": MAP_COLORS.ink } },
    { id: "selected", type: "circle", source: "sites", filter: NOBODY, paint: { "circle-radius": radius(3.5), "circle-opacity": 0, "circle-stroke-width": 2.5, "circle-stroke-color": MAP_COLORS.ink } },
  ],
});
const MARKS = ["dots", "rings"];
const FIRST_OVERLAY = "basins";

interface Street { layers: LayerSpecification[]; source: SourceSpecification; glyphs: string; sprite: string | null }

/** Reads OpenFreeMap's own light style. Any address outside their host is refused here as well as by the page's policy. */
async function fetchStreet(signal: AbortSignal): Promise<Street> {
  const read = async (url: string) => {
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`${url} returned ${res.status}`);
    return res.json() as Promise<Record<string, unknown>>;
  };
  const style = (await read(STREET_STYLE)) as unknown as StyleSpecification;
  const [name, vector] = Object.entries(style.sources).find(([, s]) => s.type === "vector") ?? [];
  if (!vector || vector.type !== "vector" || !vector.url) throw new Error("The street style has no vector source");
  const ours = (url: unknown): url is string => typeof url === "string" && url.startsWith(`${TILE_HOST}/`);
  if (!ours(vector.url)) throw new Error("The street style names another host");
  const { tiles, minzoom, maxzoom } = (await read(vector.url)) as { tiles?: string[]; minzoom?: number; maxzoom?: number };
  const sprite = typeof style.sprite === "string" ? style.sprite : null;
  if (!tiles?.length || ![...tiles, style.glyphs, ...(sprite ? [sprite] : [])].every(ours)) throw new Error("The street style names another host");
  const layers = style.layers.flatMap((l): LayerSpecification[] => {
    if (l.type !== "background" && !("source" in l && l.source === name)) return []; // the shaded relief
    const layer = { ...l, id: `street-${l.id}`, minzoom: Math.max(GLOBE_MAX_ZOOM, l.minzoom ?? 0), ...("source" in l ? { source: STREET_SOURCE } : {}) } as LayerSpecification;
    // The ground and the water keep the globe's colours, so crossing zoom 5 changes the detail and nothing else.
    if (layer.type === "background") layer.paint = { "background-color": "#fbfcfd", "background-opacity": 0 };
    if (l.id === "water" && layer.type === "fill") layer.paint = { ...layer.paint, "fill-color": MAP_COLORS.ocean };
    return [layer];
  });
  return { layers, source: { type: "vector", tiles, minzoom: minzoom ?? 0, maxzoom: maxzoom ?? 14 }, glyphs: style.glyphs as string, sprite };
}

const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The text breaks between the given parts first. */
function label(className: string, ...parts: string[]): HTMLElement {
  const el = document.createElement("div");
  el.className = className;
  el.setAttribute("aria-hidden", "true"); // the list beside the map carries the same names
  const span = document.createElement("span");
  span.append(...parts.flatMap((text, i) => {
    const part = document.createElement("span");
    part.textContent = text;
    return i > 0 ? [" ", part] : [part];
  }));
  el.append(span);
  return el;
}

/** Everything drawn by MapLibre, behind one effect. React only hands over what should be on screen. */
export default function GlobeMap(props: GlobeMapProps) {
  const frame = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const rim = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const api = useRef<{ sync: () => void; marks: () => void; trace: () => void; fly: (f: Flight) => void; retry: () => void; cooperate: () => void; zoomBy: (n: number) => void } | null>(null);

  useEffect(() => {
    const el = box.current!;
    const state = frame.current!.dataset;
    let gone = false;
    let map: MapLibreMap;
    const start = latest.current.flight?.view ?? globalView(el.clientWidth, el.clientHeight);
    try {
      setWorkerUrl("/maplibre-gl-csp-worker.js");
      map = new MapLibreMap({
        container: el, style: localStyle(), center: start.center, zoom: Math.min(start.zoom, latest.current.flight?.view ? GLOBE_MAX_ZOOM - 1 : GLOBE_MAX_ZOOM), minZoom: 0.4, maxZoom: GLOBE_MAX_ZOOM,
        maxPitch: 0, dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: false, cooperativeGestures: latest.current.cooperative, fadeDuration: calm() ? 0 : 200,
        locale: { "Map.Title": "Map of factories. Arrow keys move it, plus and minus zoom. The list of sites holds the same information." },
      });
    } catch {
      latest.current.onUnavailable();
      return;
    }
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();

    // ---------- street tiles ----------
    let street: Promise<boolean> | null = null;
    let streetState: StreetState = "off";
    let tilesSeen = false;
    let tileErrors = 0;
    const loaded = new Promise<void>((resolve) => void map.once("load", () => resolve()));
    const say = (s: StreetState) => {
      streetState = state.street = s;
      latest.current.onStreet(s);
    };
    const groundFades = (on: boolean) => {
      map.setPaintProperty("coast", "line-opacity", on ? FADES_OUT : 1);
      map.setPaintProperty("borders", "line-opacity", on ? FADES_OUT : 1);
    };
    const failStreet = () => {
      if (gone || streetState === "failed") return;
      for (const l of map.getStyle().layers) if (l.id.startsWith("street-")) map.removeLayer(l.id);
      if (map.getSource(STREET_SOURCE)) map.removeSource(STREET_SOURCE);
      groundFades(false);
      const cap = () => !gone && streetState === "failed" && map.setMaxZoom(GLOBE_MAX_ZOOM);
      say("failed");
      map.stop();
      if (map.getZoom() <= GLOBE_MAX_ZOOM || calm()) cap();
      else {
        map.once("moveend", cap);
        map.easeTo({ zoom: GLOBE_MAX_ZOOM, duration: 500 });
      }
    };
    /** Resolves once the globe's limit is lifted, or to false when it has to stay. Asked for once until it fails and the reader tries again. */
    const loadStreet = (): Promise<boolean> => {
      street ??= (async () => {
        say("loading");
        try {
          const [found] = await Promise.all([fetchStreet(AbortSignal.timeout(STREET_TIMEOUT)), loaded]);
          if (gone) return false;
          tilesSeen = false;
          tileErrors = 0;
          map.setGlyphs(found.glyphs);
          if (found.sprite) map.setSprite(found.sprite);
          map.addSource(STREET_SOURCE, found.source);
          for (const l of found.layers) map.addLayer(l, FIRST_OVERLAY);
          map.setMaxZoom(STREET_MAX_ZOOM);
          say("ready");
          return true;
        } catch {
          failStreet();
          return false;
        }
      })();
      return street;
    };
    map.on("sourcedata", (e) => {
      if (e.sourceId !== STREET_SOURCE || !(e as { tile?: unknown }).tile || !map.getLayer("street-background")) return;
      tileErrors = 0;
      if (tilesSeen) return;
      // The bundled land stays until there is something to put in its place.
      tilesSeen = true;
      map.setPaintProperty("street-background", "background-opacity", byZoom([GLOBE_MAX_ZOOM, 0], [GLOBE_MAX_ZOOM + 0.8, 1]));
      groundFades(true);
    });
    // Without a listener MapLibre writes every error to the console. Only tiles matter here: a missing font or icon costs a label.
    map.on("error", (e) => {
      if ((e as { sourceId?: string }).sourceId !== STREET_SOURCE || streetState !== "ready") return;
      tileErrors++;
      if (!tilesSeen || tileErrors >= MAX_TILE_ERRORS) failStreet();
    });

    // ---------- what is drawn ----------
    const regions: { element: HTMLElement; name: HTMLElement; at: [number, number]; line: number; wrapped: number }[] = [];
    const placeRegions = () => {
      for (const r of regions) {
        if (r.line === 0) {
          r.element.dataset.side = "right";
          r.name.style.width = "";
          const across = (el: Element) => Math.ceil(el.getBoundingClientRect().width);
          r.line = across(r.name); // stays 0 while the globe is too far away to name regions
          if (r.line === 0) continue;
          r.wrapped = Math.max(...[...r.name.children].map(across));
        }
        const { x, y } = map.project(r.at);
        const to = regionLabel(x, y, r.line, r.wrapped, el.clientWidth, el.clientHeight);
        r.element.dataset.side = to?.side ?? "none";
        if (to) Object.assign(r.name.style, { left: `${to.left + r.element.offsetWidth / 2}px`, width: `${to.width}px` });
      }
    };
    const source = (id: string) => map.getSource(id) as GeoJSONSource;
    const sync = () => {
      const { sites, factories, shown, geo, hotspots, communities = [], tracedSites = [], arcFeis, nonAntibioticTrace = false } = latest.current;
      const groups = groupByPoint(sites);
      const discs = new Map<string, GeoJSON.Feature>();
      const tracedSet = new Set(tracedSites.map((t) => t.fei));
      const arcs = supplyArcs(arcFeis ?? tracedSet, factories);
      source("arcs").setData(arcs);
      state.arcs = String(arcs.features.filter((f) => f.geometry.type === "MultiLineString").length);
      const dimming = tracedSet.size > 0 ? 0.12 : 0.15;
      if (map.getLayer("dots")) map.setPaintProperty("dots", "circle-opacity", ["case", ["get", "on"], 1, dimming]);
      if (map.getLayer("rings")) {
        map.setPaintProperty("rings", "circle-opacity", ["case", ["get", "on"], 1, dimming]);
        map.setPaintProperty("rings", "circle-stroke-opacity", ["case", ["get", "on"], 1, dimming]);
      }
      if (map.getLayer("halos")) map.setPaintProperty("halos", "circle-opacity", ["case", ["get", "on"], 1, dimming]);
      source("sites").setData(collection(drawnSites(groups, shown).flatMap((f) => {
        const at = placedAt(f);
        const point = pointOf(f);
        if (!at || !point) return [];
        const tier = mapTier(f);
        const on = shown.has(f.fei);
        const traced = tracedSet.has(f.fei);
        const color = nonAntibioticTrace && on ? (f.epa_violation_flag ? TIER_COLOR.epa_flagged : TIER_COLOR.undisclosed) : TIER_COLOR[tier];
        const km = uncertaintyKm(f, geo);
        // Sites that share a point share its disc, so it is drawn once and not darker for each.
        if (km !== null && on) discs.set(point, disc(at.lng, at.lat, km, { color }));
        return [{
          type: "Feature" as const, geometry: { type: "Point" as const, coordinates: [at.lng, at.lat] },
          properties: { fei: f.fei, at: point, color, exact: isExact(f), on, traced, tri: Boolean(f.tri_2025), n: groups.get(point)!.length, order: (traced ? 30 : 0) + (on ? 10 : 0) + (tier === "undisclosed" ? 0 : 1 + tierRank(tier)) },
        }];
      })));
      source("discs").setData(collection([...discs.values()]));
      // AMR hotspot regions are antibiotic-only context and are hidden during everyday drug traces.
      source("basins").setData(collection(nonAntibioticTrace ? [] : hotspots.map((h) => disc(h.lng, h.lat, BASIN_KM, {}))));
      // Hidden with them: beside the sites of one medicine, a ring would read as a finding about it.
      const places = nonAntibioticTrace ? [] : communities.flatMap((c): GeoJSON.Feature[] =>
        c.lat === null || c.lng === null ? [] : [{ type: "Feature", properties: { id: c.id }, geometry: { type: "Point", coordinates: [c.lng, c.lat] } }]);
      source("communities").setData(collection(places));
      state.communities = String(places.length);
      for (const r of regions) r.element.style.display = nonAntibioticTrace ? "none" : "";
      if (!nonAntibioticTrace) placeRegions();
    };
    const marks = () => {
      const { factories, selected, hovered } = latest.current;
      map.setFilter("selected", standingAt(pointOf(factories[selected ?? ""])));
      map.setFilter("hovered", standingAt(pointOf(factories[hovered ?? ""])));
    };

    // ---------- camera ----------
    let flightNo = 0;
    const fly = async ({ view }: Flight) => {
      const mine = ++flightNo;
      const { center, zoom } = view ?? globalView(el.clientWidth, el.clientHeight);
      const allowed = zoom <= GLOBE_MAX_ZOOM || (await loadStreet());
      if (gone || mine !== flightNo) return;
      const to = { center, zoom: allowed ? zoom : GLOBE_MAX_ZOOM };
      if (calm()) map.jumpTo(to);
      else map.flyTo({ ...to, duration: 1600 });
    };
    const drawRim = () => {
      // Edge of a sphere of radius r seen from a camera at distance d from its near side.
      const r = (512 * 2 ** map.getZoom()) / (2 * Math.PI * Math.cos((Math.min(85, Math.abs(map.getCenter().lat)) * Math.PI) / 180));
      const d = el.clientHeight / 2 / Math.tan((map.getVerticalFieldOfView() * Math.PI) / 360);
      const edge = (d * r) / Math.sqrt(d * d + 2 * d * r);
      const style = rim.current!.style;
      style.display = edge > Math.hypot(el.clientWidth, el.clientHeight) ? "none" : "";
      style.width = style.height = `${2 * edge}px`;
    };
    const settle = () => {
      state.zoom = map.getZoom().toFixed(2);
      state.lat = map.getCenter().lat.toFixed(3);
      state.lng = map.getCenter().lng.toFixed(3);
    };
    map.on("move", drawRim);
    map.on("resize", drawRim);
    map.on("move", () => (state.near = String(map.getZoom() >= 3.2)));
    map.on("movestart", () => (state.moving = "true"));
    map.on("moveend", () => (state.moving = "false"));
    map.on("moveend", settle);
    map.on("zoom", () => {
      if (map.getZoom() >= STREET_FROM && streetState === "off") void loadStreet();
    });

    // ---------- pointer ----------
    const under = (e: MapMouseEvent, reach: number) => {
      const { x, y } = e.point;
      return uniqueFeis(map.queryRenderedFeatures([[x - reach, y - reach], [x + reach, y + reach]], { layers: MARKS }));
    };
    const fine = window.matchMedia("(pointer: fine)").matches;
    map.on("click", (e) => {
      const { factories, sites, onPick } = latest.current;
      // An exact hit first. The wider net is for fingers.
      const feis = [under(e, 1), under(e, fine ? 4 : 14)].find((f) => f.length > 0);
      if (feis) onPick(pickFrom(feis, factories, groupByPoint(sites)));
    });
    map.on("mousemove", (e) => {
      const { factories, sites } = latest.current;
      const found = under(e, 1);
      map.getCanvas().style.cursor = found.length > 0 ? "pointer" : "";
      const t = tip.current!;
      t.hidden = found.length === 0;
      if (found.length === 0) return;
      const pick = pickFrom(found, factories, groupByPoint(sites));
      const f = factories[pick.feis[0]!]!;
      const drugsP = t.children[2] as HTMLElement;
      t.children[0]!.textContent = pick.feis.length > 1 ? (pick.samePoint ? `${plural(pick.feis.length, "site")} share this location` : `${plural(pick.feis.length, "site")} close together`) : siteName(f);
      if (pick.feis.length > 1) {
        t.children[1]!.textContent = pick.samePoint ? `${place(f)} · Click to inspect sites & linked drugs` : "Zoom in, or click to list them";
        drugsP.hidden = true;
        drugsP.textContent = "";
      } else {
        t.children[1]!.textContent = `${place(f)} · ${precisionText(f).badge}`;
        const line = siteDrugsLine(f.fei, latest.current.drugsIndex ?? null, f, 3);
        drugsP.hidden = !line;
        drugsP.textContent = line ? `Linked to: ${line}` : "";
      }
      const wide = t.offsetWidth;
      const right = e.point.x > el.clientWidth - 260;
      t.style.transform = `translate(${Math.max(8, Math.min(el.clientWidth - wide - 8, e.point.x + (right ? -12 - wide : 12)))}px, ${Math.min(el.clientHeight - t.offsetHeight - 8, Math.max(8, e.point.y + 12))}px)`;
    });
    map.on("mouseout", () => (tip.current!.hidden = true));
    map.on("movestart", () => (tip.current!.hidden = true));

    for (const h of latest.current.hotspots) {
      const short = h.name.replace(/(,|\s+(Industrial|Pharmaceutical)).*$/i, "");
      const element = label("map-region", short, "study region");
      new Marker({ element, opacityWhenCovered: "0" }).setLngLat([h.lng, h.lat]).addTo(map);
      regions.push({ element, name: element.firstElementChild as HTMLElement, at: [h.lng, h.lat], line: 0, wrapped: 0 });
    }
    map.on("move", placeRegions);
    map.on("resize", placeRegions);
    void document.fonts.ready.then(() => {
      if (gone) return;
      for (const r of regions) r.line = 0;
      placeRegions();
    });
    for (const [name, lng, lat] of COUNTRIES) new Marker({ element: label("map-country", name), opacityWhenCovered: "0" }).setLngLat([lng, lat]).addTo(map);

    // ---------- drug-trace numbered callouts ----------
    let traceMarkers: { marker: Marker; element: HTMLButtonElement; at: [number, number] }[] = [];
    const clearTraceMarkers = () => {
      for (const m of traceMarkers) m.marker.remove();
      traceMarkers = [];
    };
    const placeTracedPins = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      const topSafe = 46;
      const bottomSafe = 54;
      const rightSafe = 56;
      const placedBoxes: { left: number; right: number; top: number; bottom: number }[] = [];
      for (const m of traceMarkers) {
        m.element.style.visibility = "hidden";
        const pt = map.project(m.at);
        if (pt.x < 12 || pt.x > w - 12 || pt.y < topSafe || pt.y > h - bottomSafe) continue;
        // Measure intrinsic pill size without modifying layout flow.
        const pw = m.element.offsetWidth || 120;
        const ph = m.element.offsetHeight || 26;
        // Try centered above, right, left, then below the dot inside the safe frame.
        const candidates = [
          { dx: 0, dy: -ph - 10 },
          { dx: pw / 2 + 12, dy: -ph / 2 },
          { dx: -pw / 2 - 12, dy: -ph / 2 },
          { dx: 0, dy: 14 },
        ];
        const fits = candidates.find(({ dx, dy }) => {
          const left = pt.x + dx - pw / 2;
          const right = left + pw;
          const top = pt.y + dy;
          const bottom = top + ph;
          if (left < 8 || right > w - rightSafe || top < topSafe || bottom > h - bottomSafe) return false;
          return !placedBoxes.some((b) => !(right + 6 < b.left || left - 6 > b.right || bottom + 4 < b.top || top - 4 > b.bottom));
        });
        if (!fits) continue;
        const left = pt.x + fits.dx - pw / 2;
        const top = pt.y + fits.dy;
        m.marker.setOffset([fits.dx, fits.dy + ph / 2]);
        m.element.style.visibility = "visible";
        placedBoxes.push({ left, right: left + pw, top, bottom: top + ph });
      }
    };
    const renderTraceMarkers = () => {
      clearTraceMarkers();
      const { tracedSites = [], factories, sites, onPick } = latest.current;
      if (tracedSites.length === 0) return;
      const byPoint = new Map<string, { items: TracedPin[]; at: [number, number] }>();
      for (const t of tracedSites.slice(0, 10)) {
        const f = factories[t.fei];
        const at = f && placedAt(f);
        const key = pointOf(f);
        if (!f || !at || !key) continue;
        const bucket = byPoint.get(key);
        if (bucket) bucket.items.push(t);
        else byPoint.set(key, { items: [t], at: [at.lng, at.lat] });
      }
      const allGroups = groupByPoint(sites);
      for (const { items, at } of byPoint.values()) {
        const first = items[0]!;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "map-trace-pin";
        button.setAttribute("aria-label", items.length > 1 ? `Sites ${items.map((i) => i.index).join(", ")}: ${first.shortLabel}` : `Site ${first.index}: ${first.shortLabel}`);
        const badge = document.createElement("span");
        badge.className = "map-trace-num";
        badge.style.background = first.color;
        badge.textContent = items.length > 1 ? `${items[0]!.index}–${items.at(-1)!.index}` : String(first.index);
        const textSpan = document.createElement("span");
        textSpan.className = "map-trace-label";
        textSpan.textContent = first.shortLabel;
        button.append(badge, textSpan);
        if (items.length === 1 && first.tag) {
          const tagSpan = document.createElement("span");
          tagSpan.className = "map-trace-tag";
          tagSpan.textContent = first.tag;
          button.append(tagSpan);
        }
        button.addEventListener("click", (ev) => {
          ev.stopPropagation();
          onPick(items.length > 1 ? pickFrom(items.map((i) => i.fei), factories, allGroups) : { feis: [first.fei], samePoint: true });
        });
        const marker = new Marker({ element: button, opacityWhenCovered: "0", anchor: "center" }).setLngLat(at).addTo(map);
        traceMarkers.push({ marker, element: button, at });
      }
      requestAnimationFrame(placeTracedPins);
    };
    map.on("move", placeTracedPins);
    map.on("resize", placeTracedPins);

    drawRim();
    settle();
    state.near = String(map.getZoom() >= 3.2);
    placeRegions();
    let drawn = false;
    api.current = {
      sync: () => void (drawn && sync()), marks: () => void (drawn && marks()), trace: () => void (drawn && renderTraceMarkers()), fly: (f) => void fly(f),
      retry: () => {
        street = null;
        streetState = "off";
        void loadStreet().then((ok) => ok && !gone && map.easeTo({ zoom: GLOBE_MAX_ZOOM + 0.5 }));
      },
      cooperate: () => void (latest.current.cooperative ? map.cooperativeGestures.enable() : map.cooperativeGestures.disable()),
      zoomBy: (n) => {
        const want = map.getZoom() + n;
        const go = () => !gone && map.easeTo({ zoom: want, duration: calm() ? 0 : 300 });
        if (want > GLOBE_MAX_ZOOM && streetState !== "ready") void loadStreet().then(go);
        else go();
      },
    };
    void loaded.then(() => {
      if (gone) return;
      drawn = true;
      sync();
      marks();
      renderTraceMarkers();
      map.once("idle", () => (state.ready = "true"));
      const { flight } = latest.current;
      if (flight?.view) void fly(flight);
    });
    return () => {
      gone = true;
      clearTraceMarkers();
      api.current = null;
      map.remove();
    };
  }, []);

  const { sites, shown, geo, hotspots, communities, selected, hovered, flight, retry, cooperative, tracedSites, arcFeis, nonAntibioticTrace } = props;
  useEffect(() => api.current?.sync(), [sites, shown, geo, hotspots, communities, tracedSites, arcFeis, nonAntibioticTrace]);
  useEffect(() => api.current?.trace(), [tracedSites]);
  useEffect(() => api.current?.marks(), [selected, hovered]);
  const flown = useRef(flight);
  useEffect(() => {
    if (flight && flight !== flown.current) api.current?.fly(flight);
    flown.current = flight;
  }, [flight]);
  useEffect(() => {
    if (retry > 0) api.current?.retry();
  }, [retry]);
  useEffect(() => api.current?.cooperate(), [cooperative]);

  return (
    <div ref={frame} data-map="globe" className="absolute inset-0 overflow-hidden">
      {/* Sized by width and height: MapLibre's stylesheet sets position: relative on this element, and inset would then give it no height. */}
      <div ref={box} className="size-full" />
      <div ref={rim} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-map-rim" />
      <div ref={tip} hidden aria-hidden="true" className="pointer-events-none absolute top-0 left-0 z-10 max-w-72 rounded-card border border-line bg-surface px-2.5 py-1.5 text-[13px] leading-snug">
        <p className="font-medium" />
        <p className="text-ink-2" />
        <p hidden className="mt-0.5 text-[12px] text-ink-2" />
      </div>
      <div className="absolute right-3 bottom-9 flex flex-col overflow-hidden rounded-card border border-line bg-surface">
        {([["Zoom in", 1, "+"], ["Zoom out", -1, "−"]] as const).map(([name, by, sign]) => (
          <button key={name} type="button" aria-label={name} onClick={() => api.current?.zoomBy(by)} className="grid size-9 place-items-center text-xl leading-none text-ink-2 not-first:border-t not-first:border-line hover:bg-canvas hover:text-ink">
            <span aria-hidden="true">{sign}</span>
          </button>
        ))}
        <button type="button" aria-label="Reset globe view" title="Reset globe view" onClick={() => (latest.current.onResetGlobe ? latest.current.onResetGlobe() : api.current?.fly({ view: null }))} className="grid size-9 place-items-center border-t border-line text-ink-2 hover:bg-canvas hover:text-ink">
          <Globe className="size-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
