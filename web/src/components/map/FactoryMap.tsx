"use client";

import { Info, Maximize2, Search, X } from "lucide-react";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { dataOf, useDataset } from "@/lib/data";
import { replaceUrl } from "@/lib/drawerHistory";
import { expiryAsOf } from "@/lib/evidence";
import { number, plural, siteName } from "@/lib/format";
import {
  countTiers, filterSites, geoFrom, groupByPoint, HUBS, isNear, mapHref, mapTier, parseMapLink, placedAt, placedSummary, precisionGroup, PRECISION_LABEL, PRECISIONS, searchSites, searchView,
  sharedWith, viewFor, type PrecisionGroup, type SiteSearch, type View,
} from "@/lib/map";
import { tierInfo } from "@/lib/tiers";
import type { Factory, GeoSummary, Tier } from "@/lib/types";
import { LoadError, Skeleton, TierBadge } from "../ui";
import type FlatMap from "./FlatMap";
import type GlobeMap from "./GlobeMap";
import type { Flight, StreetState } from "./GlobeMap";
import { Legend } from "./Legend";
import { SiteInspector } from "./SiteInspector";
import { SiteRow } from "./SiteRow";

type Pick = { feis: string[]; samePoint: boolean };
type PropsOf<T> = T extends (props: infer P) => unknown ? ComponentType<P> : never;
/** MapLibre is a large file, so it loads after the page and only where it can run. */
type Renderer = { kind: "loading" } | { kind: "globe"; View: PropsOf<typeof GlobeMap> } | { kind: "flat"; View: PropsOf<typeof FlatMap> };

const PAGE = 40;
const NO_SITES: Factory[] = [];
const NONE: ReadonlySet<never> = new Set();
/** Typing settles for this long before the map moves. */
const SEARCH_PAUSE = 450;
export const STREET_DOWN = "Street map unavailable — globe and site positions still work.";

function canDrawGlobe(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext(); // browsers allow only a few at a time
    return gl !== null;
  } catch {
    return false;
  }
}

/** What the search stands for, in one line. */
function productLine(search: SiteSearch): string | null {
  const [first] = search.products;
  if (!first) return null;
  if (search.products.length === 1) return `${[first.generic_name.toLowerCase(), first.strength, first.dosage_form?.toLowerCase()].filter(Boolean).join(" ")}, labeled by ${first.labeler} (${first.ndc})`;
  return `Sites linked to ${plural(search.products.length, "product")}, and sites whose own name or place matches.`;
}

const External = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="hover:underline">{children}</a>
);

export function FactoryMap({ initialGeo }: { initialGeo: GeoSummary | null }) {
  const factories = useDataset("factories");
  const meta = useDataset("meta");
  const hotspots = useDataset("hotspots");
  const byFei = dataOf(factories.state);
  const sites = useMemo(() => (byFei ? Object.values(byFei) : NO_SITES), [byFei]);
  const groups = useMemo(() => groupByPoint(sites), [sites]);
  const buildMode = dataOf(meta.state)?.build_mode;
  const geo = useMemo(() => dataOf(meta.state)?.geo_summary ?? initialGeo ?? (sites.length > 0 ? geoFrom(sites) : null), [meta.state, initialGeo, sites]);

  const [query, setQuery] = useState("");
  const [tier, setTier] = useState<Tier | "">("");
  const [precision, setPrecision] = useState<PrecisionGroup | "">("");
  const [hubName, setHub] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [selected, setSelected] = useState<string | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  /** The address has been read. Until then it must not be written. */
  const [started, setStarted] = useState(false);

  const [renderer, setRenderer] = useState<Renderer>({ kind: "loading" });
  const [flight, setFlight] = useState<Flight | null>(null);
  const [street, setStreet] = useState<StreetState>("off");
  const [retry, setRetry] = useState(0);
  const [narrow, setNarrow] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const canvas = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);

  // ---------- the address ----------
  useEffect(() => {
    const read = () => {
      const link = parseMapLink(window.location.search, window.location.hash);
      setQuery(link.query);
      setSelected(link.fei);
      setPick(null);
      setStarted(true);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const deferredQuery = useDeferredValue(query);
  useEffect(() => {
    if (!started) return;
    const at = parseMapLink(window.location.search, window.location.hash);
    if (at.fei === selected && at.query === deferredQuery.trim()) return;
    replaceUrl(mapHref({ fei: selected, query: deferredQuery }, { quiet: true })); // after a hash, so a reload does not send it to us
  }, [started, selected, deferredQuery]);

  // ---------- the map ----------
  const goFlat = useCallback(() => {
    void import("./FlatMap").then((m) => setRenderer({ kind: "flat", View: m.default }));
  }, []);
  useEffect(() => {
    if (!canDrawGlobe()) return goFlat();
    void import("./GlobeMap").then((m) => setRenderer({ kind: "globe", View: m.default }), goFlat);
  }, [goFlat]);
  useEffect(() => {
    const media = window.matchMedia("(width < 64rem), (pointer: coarse)");
    const update = () => setNarrow(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const size = () => [canvas.current!.clientWidth, canvas.current!.clientHeight] as const;
  const fly = (view: View | null) => setFlight({ view });

  // ---------- search, filters and what they leave ----------
  // Only for these, because the product index is by far the largest file.
  const index = useDataset("search_index", deferredQuery.trim() !== "" || selected !== null);
  const drugs = dataOf(index.state);
  const searching = deferredQuery.trim() !== "";
  const waiting = searching && index.state.status === "loading";
  const search = useMemo(() => (searching && !waiting && sites.length > 0 ? searchSites(deferredQuery, sites, drugs) : null), [searching, waiting, deferredQuery, sites, drugs]);
  const matching = useMemo(
    () => filterSites(sites, { tiers: tier ? new Set([tier]) : NONE, precisions: precision ? new Set([precision]) : NONE }, search),
    [sites, tier, precision, search],
  );
  const shown = useMemo(() => new Set(matching.map((f) => f.fei)), [matching]);
  const hub = HUBS.find((h) => h.name === hubName) ?? null;
  const listed = useMemo(() => (hub ? matching.filter((f) => isNear(f, hub)) : matching), [matching, hub]);
  const unmapped = listed.filter((f) => !placedAt(f)).length;
  const hubEmpty = hub !== null && listed.length === unmapped;
  const site = (selected && byFei?.[selected]) || null;
  const missing = selected !== null && byFei !== null && !site;

  // A link to a site goes there once the site is known.
  const linked = useRef(false);
  useEffect(() => {
    if (!started || !byFei || linked.current) return;
    linked.current = true;
    if (site) fly(viewFor([site], ...size()));
  }, [started, byFei, site]);
  // A search moves the map, unless the reader has gone somewhere in the meantime.
  const elsewhere = useRef(false);
  elsewhere.current = selected !== null || hubName !== null;
  const moved = useRef(false);
  useEffect(() => {
    if (!search && !moved.current) return;
    const t = setTimeout(() => {
      if (elsewhere.current) return;
      const view = search && searchView(sites.filter((f) => search.matches.has(f.fei)), ...size());
      if (search && !view) return; // nothing to go to
      moved.current = search !== null;
      fly(view);
    }, SEARCH_PAUSE);
    return () => clearTimeout(t);
  }, [search, sites]);

  const type = (q: string) => {
    setQuery(q);
    setSelected(null);
    setPick(null);
    setHub(null);
    setLimit(PAGE);
  };
  const goHub = (name: string | null) => {
    setHub(name);
    setSelected(null);
    setPick(null);
    setLimit(PAGE);
    fly(HUBS.find((h) => h.name === name)?.view ?? null);
  };

  // ---------- one site, or several at one place ----------
  const phone = () => window.matchMedia("(width < 64rem)").matches;
  const select = (fei: string) => {
    setSelected(fei);
    setHovered(null);
    const f = byFei?.[fei];
    const view = f && viewFor([f], ...size());
    if (view) fly(view);
    if (phone()) canvas.current!.scrollIntoView({ block: "start" }); // the map and the top of the record together
    requestAnimationFrame(() => document.getElementById("site-name")?.focus({ preventScroll: true }));
  };
  const onPick = (p: Pick) => {
    setPick(p.feis.length > 1 ? p : null);
    setSelected(p.feis.length > 1 ? null : p.feis[0]!);
    setHovered(null);
  };
  const back = () => {
    const from = selected;
    setSelected(null);
    requestAnimationFrame(() => rail.current?.querySelector<HTMLElement>(`[data-panel]:not([hidden]) [data-row="${from}"]`)?.focus({ preventScroll: phone() }));
  };
  const picked = pick && byFei ? pick.feis.flatMap((fei) => byFei[fei] ?? []) : [];
  const pickTitle = pick && (pick.samePoint ? `${plural(picked.length, "site")} share this location` : `${plural(picked.length, "site")} close together`);

  // ---------- the map over the whole screen, on a phone ----------
  const collapse = (toRecord = false) => {
    setExpanded(false);
    if (toRecord) requestAnimationFrame(() => rail.current?.scrollIntoView({ block: "start" }));
  };
  useEffect(() => {
    if (!expanded) return;
    // Nothing behind the map may take the focus.
    const behind = [...document.querySelectorAll<HTMLElement>("body > header, body > footer, [data-behind-map]")];
    for (const el of behind) el.inert = true;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setExpanded(false);
    document.addEventListener("keydown", onKey);
    return () => {
      for (const el of behind) el.inert = false;
      document.removeEventListener("keydown", onKey);
    };
  }, [expanded]);

  const settled = byFei !== null && meta.state.status !== "loading" && hotspots.state.status !== "loading";
  const filtered = tier !== "" || precision !== "";
  const tierCounts = useMemo(() => countTiers(sites), [sites]);
  const count = (n: number) => (sites.length > 0 ? ` (${number(n)})` : "");
  const summary = !byFei
    ? "Loading the sites…"
    : waiting
      ? "Searching the products…"
      : `${plural(listed.length, "site")}${searching ? ` for “${deferredQuery.trim()}”` : ""}${hub ? ` near ${hub.name}` : ""}${unmapped > 0 && unmapped < listed.length ? `, ${number(unmapped)} unmapped` : ""}`;
  const lines = search && productLine(search);

  return (
    <div className="bg-surface">
      <div className="shell pt-2.5 pb-5 sm:pt-6">
        <div data-behind-map>
          <h1 className="text-[19px] font-semibold sm:text-[28px]">The factories behind US generic drugs</h1>
          <p data-count className="mt-0.5 mb-2 min-h-10 text-[13px] leading-5 text-ink-2 sm:mb-4 sm:min-h-0 sm:text-[15px]">
            {geo ? placedSummary(geo).map((part, i) => <span key={part}>{i > 0 && " · "}<span className="whitespace-nowrap">{part}</span></span>) : "Loading the counts…"}
          </p>
        </div>

        <div className="map-explorer">
          <div data-behind-map className="[grid-area:search]">
            <form role="search" className="relative" onSubmit={(e) => e.preventDefault()}>
              <label htmlFor="map-q" className="sr-only">Search the map by drug, brand, NDC, factory, facility ID, city or country</label>
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-2" aria-hidden="true" />
              <input
                id="map-q" type="text" autoComplete="off" spellCheck={false} value={query} onChange={(e) => type(e.target.value)} placeholder="Drug, NDC, factory or country"
                className="h-11 w-full rounded-md border border-line-strong bg-surface pr-10 pl-9 text-base hover:border-ink-2 sm:text-[15px]"
              />
              {query && (
                <button type="button" onClick={() => type("")} aria-label="Clear search" className="absolute top-1/2 right-1 grid size-9 -translate-y-1/2 place-items-center rounded text-ink-2 hover:text-ink">
                  <X className="size-4" aria-hidden="true" />
                </button>
              )}
            </form>
          </div>

          <div className="mt-2 h-[372px] scroll-mt-24 [grid-area:map] lg:mt-0 lg:h-auto">
            <section
              ref={canvas} aria-label="Map" data-map-expanded={expanded || undefined}
              className={expanded ? "fixed inset-0 z-50 bg-map-backdrop" : "relative size-full overflow-hidden rounded-card border border-line bg-map-backdrop"}
            >
              {renderer.kind === "globe" && settled ? (
                <renderer.View
                  factories={byFei} sites={sites} geo={geo} hotspots={dataOf(hotspots.state) ?? []} shown={shown} selected={selected ?? (pick?.samePoint ? pick.feis[0]! : null)} hovered={hovered}
                  flight={flight} retry={retry} cooperative={narrow && !expanded} onPick={onPick} onStreet={setStreet} onUnavailable={goFlat}
                />
              ) : renderer.kind === "flat" && byFei ? (
                <renderer.View factories={byFei} sites={sites} shown={shown} selected={selected ?? (pick?.samePoint ? pick.feis[0]! : null)} onPick={onPick} />
              ) : (
                <div role="status" className="absolute inset-0 grid place-items-center">
                  <span className="sr-only">Loading the map</span>
                  <span className="aspect-square h-[90%] max-w-[90%] rounded-full border border-map-rim bg-map-ocean" />
                </div>
              )}

              <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex items-start justify-between gap-2 *:pointer-events-auto">
                {street === "failed" && renderer.kind === "globe" ? (
                  <p role="status" className="rounded-md border border-line bg-surface px-3 py-1.5 text-[13px] leading-5 shadow-sm">
                    {STREET_DOWN}{" "}
                    <button type="button" className="link min-h-8 font-medium" onClick={() => setRetry((n) => n + 1)}>Try again</button>
                  </p>
                ) : renderer.kind === "flat" ? (
                  <p role="status" className="rounded-md border border-line bg-surface px-3 py-1.5 text-[13px] leading-5 shadow-sm">
                    This browser cannot draw the globe, so this is a flat map. The search, filters and list all still work.
                  </p>
                ) : hubEmpty && byFei ? (
                  <p role="status" className="rounded-md border border-line bg-surface px-3 py-1.5 text-[13px] leading-5 shadow-sm">
                    {unmapped > 0
                      ? `No site is drawn near ${hub.name}. ${plural(unmapped, "site has", "sites have")} an address there that did not resolve to one place. The list has ${unmapped === 1 ? "it" : "them"}.`
                      : `No ${searching || filtered ? "matching " : ""}site near ${hub.name}.`}
                  </p>
                ) : <span />}
                <button type="button" onClick={() => (expanded ? collapse() : setExpanded(true))} className={`btn min-h-9 shrink-0 gap-1.5 px-2.5 text-[13px] shadow-sm ${expanded ? "" : "lg:hidden"}`}>
                  {expanded ? <X className="size-4" aria-hidden="true" /> : <Maximize2 className="size-3.5" aria-hidden="true" />}
                  {expanded ? "Close map" : "Expand map"}
                </button>
              </div>

              {expanded && (site || pick) && (
                <div className="absolute inset-x-3 bottom-9 z-20 mr-12 rounded-card border border-line bg-surface p-3 text-sm shadow-sm">
                  <p className="font-semibold">{site ? siteName(site) : pickTitle}</p>
                  {site && <p className="mt-1.5"><TierBadge tier={mapTier(site)} /></p>}
                  <button type="button" className="link mt-1 inline-flex min-h-9 items-center font-medium" onClick={() => collapse(true)}>{site ? "Read the record" : "List the sites"}</button>
                </div>
              )}

              {!(expanded && (site || pick)) && (
                <details className="group absolute bottom-9 left-3 z-20 max-w-[calc(100%-84px)] rounded-md border border-line bg-surface shadow-sm lg:hidden">
                  <summary className="flex min-h-9 items-center gap-1.5 px-2.5 text-[13px] font-medium">
                    <Info className="size-3.5" aria-hidden="true" /> Legend
                  </summary>
                  <div className="max-h-[260px] overflow-y-auto border-t border-line px-3 py-2.5"><Legend buildMode={buildMode} stacked /></div>
                </details>
              )}

              <p className="absolute right-0 bottom-0 z-10 rounded-tl bg-surface/85 px-2 py-0.5 text-[11px] leading-4 text-ink-2">
                {street === "ready"
                  ? <><External href="https://openfreemap.org/">OpenFreeMap</External> <External href="https://www.openmaptiles.org/">© OpenMapTiles</External> Data from <External href="https://www.openstreetmap.org/copyright">OpenStreetMap</External></>
                  : <>Land from <External href="https://www.naturalearthdata.com/">Natural Earth</External></>}
              </p>
            </section>
          </div>

          <div ref={rail} data-behind-map className="flex min-h-0 scroll-mt-24 flex-col [grid-area:rail]">
            <div role="group" aria-label="Go to" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 py-1.5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
              {[null, ...HUBS.map((h) => h.name)].map((name) => (
                <button key={name ?? "Global"} type="button" className="chip min-h-8 px-2.5 text-[13px]" aria-pressed={name === null ? hubName === null && !searching && selected === null : hubName === name} onClick={() => goHub(name)}>
                  {name ?? "Global"}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select aria-label="Filter by what is on record" className="field pr-1 pl-2 text-[13px]" value={tier} onChange={(e) => { setTier(e.target.value as Tier | ""); setLimit(PAGE); }}>
                <option value="">Any record</option>
                {tierCounts.map((t) => <option key={t.tier} value={t.tier}>{tierInfo(t.tier, buildMode).short}{count(t.count)}</option>)}
              </select>
              <select aria-label="Filter by how closely the place is known" className="field pr-1 pl-2 text-[13px]" value={precision} onChange={(e) => { setPrecision(e.target.value as PrecisionGroup | ""); setLimit(PAGE); }}>
                <option value="">Any precision</option>
                {PRECISIONS.map((p) => <option key={p} value={p}>{PRECISION_LABEL[p]}{count(sites.filter((f) => precisionGroup(f) === p).length)}</option>)}
              </select>
            </div>

            <div data-panel="list" hidden={site !== null || pick !== null} className="relative mt-1.5 min-h-0 flex-1 overflow-y-auto rounded-card border border-line">
              <div className="border-b border-line bg-canvas px-4 py-1.5 text-[13px] leading-5 lg:sticky lg:top-0">
                <p role="status" aria-live="polite" className="font-medium">{summary}</p>
                {lines && <p className="text-ink-2">{lines}</p>}
                {hub && !hubEmpty && <p className="text-ink-2">Placed within {hub.km} km, or unmapped with an address there.</p>}
                {precision === "unlocated" && <p className="text-ink-2">These have no point, so none is on the map. We do not guess a city or country center.</p>}
              </div>
              {missing && <p role="status" className="border-b border-line px-4 py-3 text-sm">No site here has the FDA facility ID {selected}.</p>}
              {searching && index.state.status === "error" && (
                <div className="p-3"><LoadError what="the products, so only sites are searched" message={index.state.message} onRetry={index.retry} /></div>
              )}
              {factories.state.status === "error" ? (
                <div className="p-3"><LoadError what="the factory records" message={factories.state.message} onRetry={factories.retry} /></div>
              ) : !byFei ? (
                <div className="space-y-5 p-4">{Array.from({ length: 8 }, (_, i) => <div key={i} className="space-y-2"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-3.5 w-1/2" /></div>)}</div>
              ) : listed.length === 0 && !waiting ? (
                <div className="px-4 py-4 text-sm">
                  <p>
                    {search && search.products.length > 0 && search.matches.size === 0
                      ? `We hold ${plural(search.products.length, "matching product")}, but no record links ${search.products.length === 1 ? "it" : "any of them"} to a factory.`
                      : "No site matches. Try a drug, an NDC, a company, a city or a country."}
                  </p>
                  <button type="button" className="btn mt-3" onClick={() => { type(""); setTier(""); setPrecision(""); }}>Clear search and filters</button>
                </div>
              ) : (
                <ul className="divide-y divide-line">
                  {listed.slice(0, limit).map((f) => <SiteRow key={f.fei} factory={f} match={search?.matches.get(f.fei)} buildMode={buildMode} onSelect={select} onHover={setHovered} />)}
                </ul>
              )}
              {listed.length > limit && (
                <div className="flex items-center gap-3 border-t border-line px-4 py-3 text-[13px] text-ink-2">
                  <button type="button" className="btn min-h-9 px-3" onClick={() => setLimit((n) => n + PAGE * 2)}>Show more</button>
                  {number(limit)} of {number(listed.length)}
                </div>
              )}
            </div>

            {pick && !site && (
              <section data-panel="picker" aria-label={pickTitle!} className="mt-2 min-h-0 flex-1 overflow-y-auto rounded-card border border-line">
                <div className="border-b border-line bg-canvas px-4 py-2 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <h2 role="status" className="pt-1 font-semibold">{pickTitle}</h2>
                    <button type="button" aria-label="Close" className="-mr-2 grid size-8 shrink-0 place-items-center rounded text-ink-2 hover:text-ink" onClick={() => setPick(null)}><X className="size-4" aria-hidden="true" /></button>
                  </div>
                  <p className="text-[13px] text-ink-2">
                    {!pick.samePoint
                      ? "They stand apart when the map is closer."
                      : picked.some((f) => precisionGroup(f) === "area")
                        ? "The records place them all at the middle of the same postal area or town. That does not mean one building."
                        : "The records give them all the same point."}
                  </p>
                  {!pick.samePoint && renderer.kind === "globe" && (
                    <button type="button" className="link mt-0.5 inline-flex min-h-8 items-center text-[13px] font-medium" onClick={() => fly(viewFor(picked, ...size()))}>Zoom to them</button>
                  )}
                </div>
                <ul className="divide-y divide-line">
                  {picked.map((f) => <SiteRow key={f.fei} factory={f} match={search?.matches.get(f.fei)} buildMode={buildMode} onSelect={select} onHover={setHovered} />)}
                </ul>
              </section>
            )}

            {site && (
              <div data-panel="site" className="mt-2 min-h-0 flex-1 overflow-y-auto rounded-card border border-line">
                <SiteInspector
                  key={site.fei} factory={site} sharing={sharedWith(site, groups)} geo={geo} drugs={drugs} drugsFailed={index.state.status === "error"} asOf={expiryAsOf(dataOf(meta.state)?.generated_at)} buildMode={buildMode}
                  backLabel={pick ? `Back to ${plural(picked.length, "site")}` : "All sites"} onBack={back}
                  onZoom={renderer.kind === "globe" ? (zoom) => { const at = placedAt(site)!; fly({ center: [at.lng, at.lat], zoom }); } : null}
                  onShowSharing={() => { setPick({ feis: sharedWith(site, groups).map((f) => f.fei), samePoint: true }); setSelected(null); }}
                />
              </div>
            )}
          </div>
        </div>

        <div className="mt-3 hidden lg:block"><Legend buildMode={buildMode} /></div>
      </div>
    </div>
  );
}
