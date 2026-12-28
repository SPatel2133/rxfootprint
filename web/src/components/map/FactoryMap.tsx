"use client";

import { Info, Maximize2, Search, X } from "lucide-react";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { brandBreakdown, brandMatchTag, brandSummary, drugBrandHint, ingredientText, matchedBrandQuery, NO_SWITCH_NOTE, ownBrandName, routeText } from "@/lib/brands";
import { displayStrength } from "@/lib/brandTerms";
import { CABINET_CATEGORIES, categoryOf } from "@/lib/categories";
import { communitiesByFei, isPlaceStudy, resolveTracePlace } from "@/lib/communities";
import { dataOf, useDataset, useFullCatalog } from "@/lib/data";
import { replaceUrl } from "@/lib/drawerHistory";
import { expiryAsOf } from "@/lib/evidence";
import { number, plural, siteName } from "@/lib/format";
import {
  countTiers, feisHref, filterSites, focusedProduct, geoFrom, groupByPoint, HUBS, isForeignMarketSite, isNear, mapHref, mapTier, MAX_MAP_FEIS, matchingProducts, matchesRecordsHeld, parseFeisLink, parseFeisParam, parseMapLink, parseTracePlace, placedAt, placedSummary, precisionGroup, precisionSkew, PRECISION_LABEL, PRECISIONS, RECORDS_HELD, RECORDS_HELD_LABEL, regionTraceHref, searchSites, searchView,
  sharedWith, siteDrugsIndex, siteDrugsLine, siteRoleBadge, TIER_COLOR, TRACE_EXAMPLES, viewFor, type PrecisionGroup, type PrecisionSkew, type RecordsHeldFilter, type SiteSearch, type View,
} from "@/lib/map";
import { UNCONFIRMED_TAG, unconfirmedNote } from "@/lib/cabinet";
import { renderMapTraceCard, UNCONFIRMED_UNKNOWN } from "@/lib/shareCard";
import { isUnconfirmedLink, tierInfo } from "@/lib/tiers";
import type { Drug, DrugCategory, Factory, GeoSummary, Tier } from "@/lib/types";
import { CopyLink, SaveCard } from "../ShareControls";
import { LoadError, RecordStatusBadge, Skeleton, TierBadge } from "../ui";
import type FlatMap from "./FlatMap";
import type GlobeMap from "./GlobeMap";
import type { Flight, StreetState, TracedPin } from "./GlobeMap";
import { ArcNote, Legend } from "./Legend";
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

/** The filters are wider than a phone, so the one that takes the focus comes into view. */
const intoView = (e: React.FocusEvent<HTMLElement>) => e.currentTarget.scrollIntoView({ inline: "nearest", block: "nearest" });

/** Strength, form and route of one bottle. The route is never left out, so a vial cannot pass for a tablet. */
const formLine = (d: Drug) => [[displayStrength(d.strength), d.dosage_form?.toLowerCase()].filter(Boolean).join(" "), routeText(d.route)].filter(Boolean).join(" · ");

/** What the search stands for, in one line. */
function productLine(search: SiteSearch): string | null {
  const [first] = search.products;
  if (!first) return null;
  if (search.products.length === 1) return `${[first.generic_name.toLowerCase(), displayStrength(first.strength), first.dosage_form?.toLowerCase(), `(${routeText(first.route)})`].filter(Boolean).join(" ")}, labeled by ${first.labeler} (${first.ndc})`;
  return `Sites linked to ${plural(search.products.length, "product")}, and sites whose own name or place matches.`;
}

const External = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="hover:underline">{children}</a>
);

export interface FactoryMapProps {
  initialGeo: GeoSummary | null;
  initialSkew?: PrecisionSkew | null;
}

const TRACE_BUTTON = "btn min-h-8 px-2.5 text-[12.5px]";

/** `sites` holds every site of the product or cabinet, mapped or not and whatever the filters hide, because the card counts them. */
function TraceActions({ drug, region = null, sites, unconfirmed, href }: {
  drug: Drug | null; region?: string | null; sites: Factory[]; unconfirmed: ReadonlySet<string> | null; href: string;
}) {
  const url = new URL(href, window.location.origin).href;
  return (
    <>
      <CopyLink url={url} className={TRACE_BUTTON}>Copy map link</CopyLink>
      {sites.length > 0 && (
        <SaveCard
          className={TRACE_BUTTON}
          filename={`rxfootprint-map-trace-${drug?.ndc ?? (region ? "region" : "medicine-cabinet")}.png`}
          draw={(canvas) => renderMapTraceCard(canvas, {
            query: drug ? `NDC ${drug.ndc}` : region ? "Region sites" : "Medicine cabinet",
            title: drug ? `${drug.generic_name.charAt(0).toUpperCase()}${drug.generic_name.slice(1)} · ${drug.labeler}` : region ?? "Factories linked to my medicine cabinet",
            factories: sites,
            unconfirmedFeis: unconfirmed,
          })}
        >
          Save trace card (PNG)
        </SaveCard>
      )}
    </>
  );
}

export function FactoryMap({ initialGeo, initialSkew = null }: FactoryMapProps) {
  const factories = useDataset("factories");
  const meta = useDataset("meta");
  const hotspots = useDataset("hotspots");
  // Context only: the map never waits for it.
  const communities = dataOf(useDataset("communities").state);
  const placesByFei = useMemo(() => communitiesByFei(communities), [communities]);
  const ringed = useMemo(() => communities?.filter(isPlaceStudy) ?? [], [communities]);
  const byFei = dataOf(factories.state);
  const sites = useMemo(() => (byFei ? Object.values(byFei) : NO_SITES), [byFei]);
  const groups = useMemo(() => groupByPoint(sites), [sites]);
  const buildMode = dataOf(meta.state)?.build_mode;
  const geo = useMemo(() => dataOf(meta.state)?.geo_summary ?? initialGeo ?? (sites.length > 0 ? geoFrom(sites) : null), [meta.state, initialGeo, sites]);

  const [query, setQuery] = useState("");
  const [cabinetLink, setCabinetLink] = useState<ReturnType<typeof parseFeisLink>>(null);
  /** Set where the link came from a region on /hotspots, and not from a cabinet. */
  const [tracePlace, setTracePlace] = useState<string | null>(null);
  const [tier, setTier] = useState<Tier | "">("");
  const [precision, setPrecision] = useState<PrecisionGroup | "">("");
  const [category, setCategory] = useState<"" | DrugCategory>("");
  const [recordHeld, setRecordHeld] = useState<RecordsHeldFilter>("");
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
  const [searchFocused, setSearchFocused] = useState(false);
  const [showAllProducts, setShowAllProducts] = useState(false);

  const canvas = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);

  // ---------- the address ----------
  useEffect(() => {
    const read = () => {
      const link = parseMapLink(window.location.search, window.location.hash);
      setCabinetLink(link.query ? null : parseFeisLink(window.location.search, window.location.hash));
      setTracePlace(parseTracePlace(window.location.hash));
      setQuery(link.query);
      setSelected(link.fei);
      setPick(null);
      setStarted(true);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const cabinet = useMemo(() => {
    if (!cabinetLink || !byFei) return null;
    const known = parseFeisParam(cabinetLink.feis, byFei);
    const requested = [...new Set([...known, ...parseFeisParam(cabinetLink.feis)])].slice(0, MAX_MAP_FEIS);
    const unconfirmed = cabinetLink.unconfirmed === null ? null : parseFeisParam(cabinetLink.unconfirmed, byFei).filter((fei) => known.includes(fei));
    return {
      unconfirmed: unconfirmed && new Set(unconfirmed),
      sites: known.map((fei) => byFei[fei]!),
      requested,
      total: requested.length,
      href: tracePlace ? regionTraceHref(tracePlace, requested) : feisHref(requested, unconfirmed),
    };
  }, [cabinetLink, tracePlace, byFei]);
  /** The region behind the link, if every site of the link is its own. */
  const traceRegion = useMemo(
    () => resolveTracePlace(tracePlace, cabinet?.requested ?? [], byFei, dataOf(hotspots.state), communities),
    [tracePlace, cabinet, hotspots.state, communities, byFei],
  );
  const deferredQuery = useDeferredValue(query);
  useEffect(() => {
    if (!started || deferredQuery !== query) return;
    const at = parseMapLink(window.location.search, window.location.hash);
    if (cabinetLink) {
      const href = cabinet && cabinet.href + (selected ? `&fei=${selected}` : "");
      if (href && window.location.pathname + window.location.search + window.location.hash !== href) replaceUrl(href);
      return;
    }
    if (!parseFeisLink(window.location.search, window.location.hash) && at.fei === selected && at.query === deferredQuery.trim()) return;
    replaceUrl(mapHref({ fei: selected, query: deferredQuery }, { quiet: true })); // after a hash, so a reload does not send it to us
  }, [started, selected, query, deferredQuery, cabinetLink, cabinet]);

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
  // Warm the full everyday + antibiotic catalog once factories load so ~940 of 995 sites show linked drugs.
  const catalog = useFullCatalog(byFei !== null || deferredQuery.trim() !== "" || selected !== null || category !== "");
  const index = catalog.baseState;
  const drugs = catalog.drugs;
  const { everydayError } = catalog;
  /** Every product is here, so a site with none on the list has none. */
  const complete = drugs !== null && !catalog.everydayLoading && !everydayError;
  const drugsIndex = useMemo(() => (drugs && complete ? siteDrugsIndex(drugs) : null), [drugs, complete]);
  const feisByCategory = useMemo(() => {
    if (!drugs || !complete) return null;
    const map = new Map<DrugCategory, Set<string>>();
    for (const d of drugs) {
      if (d.factories.length === 0) continue;
      const cat = categoryOf(d);
      let set = map.get(cat);
      if (!set) {
        set = new Set();
        map.set(cat, set);
      }
      for (const l of d.factories) set.add(l.fei);
    }
    return map;
  }, [drugs, complete]);
  const searching = deferredQuery.trim() !== "";
  const waiting = (searching || category !== "") && (index.state.status === "loading" || catalog.everydayLoading);
  const search = useMemo(() => (searching && !waiting && sites.length > 0 ? searchSites(deferredQuery, sites, drugs) : null), [searching, waiting, deferredQuery, sites, drugs]);
  const activeDrug = useMemo(() => focusedProduct(search), [search]);
  const nonAntibioticTrace = Boolean(activeDrug && !activeDrug.is_antibiotic);
  const brandMatch = useMemo(() => matchedBrandQuery(deferredQuery), [deferredQuery]);
  const matchedProducts = useMemo(() => matchingProducts(search, byFei, brandMatch), [search, byFei, brandMatch]);
  const brandLead = useMemo(() => (brandMatch && complete && search && search.products.length > 0 ? brandSummary(brandBreakdown(search.products, brandMatch), brandMatch).lead : null), [brandMatch, complete, search]);
  const spl = useDataset("spl_evidence", activeDrug !== null);
  const splMap = dataOf(spl.state);
  const matching = useMemo(() => {
    const base = filterSites(cabinet?.sites ?? sites, { tiers: tier ? new Set([tier]) : NONE, precisions: precision ? new Set([precision]) : NONE }, search);
    if (category && !feisByCategory) return NO_SITES; // which sites these are is in the products, and those are not here
    const catSet = category ? feisByCategory?.get(category) : null;
    return base.filter((f) => (!recordHeld || matchesRecordsHeld(f, recordHeld)) && (!category || !catSet || catSet.has(f.fei)));
  }, [sites, cabinet, tier, precision, recordHeld, category, feisByCategory, search]);
  const shown = useMemo(() => new Set(matching.map((f) => f.fei)), [matching]);
  const hub = HUBS.find((h) => h.name === hubName) ?? null;
  const listed = useMemo(() => (hub ? matching.filter((f) => isNear(f, hub)) : matching), [matching, hub]);
  const skew = useMemo(() => (sites.length > 0 ? precisionSkew(sites) : initialSkew), [sites, initialSkew]);
  const unmapped = listed.filter((f) => !placedAt(f)).length;
  const mappedListed = listed.length - unmapped;
  const hubEmpty = hub !== null && listed.length === unmapped;
  const site = (selected && byFei?.[selected]) || null;
  const missing = selected !== null && byFei !== null && !site;

  const traceRoleByFei = useMemo(() => {
    const m = new Map<string, ReturnType<typeof siteRoleBadge>>();
    if (!activeDrug) return m;
    for (const f of listed) m.set(f.fei, siteRoleBadge(activeDrug, f.fei, splMap));
    return m;
  }, [activeDrug, listed, splMap]);

  const tracedSites = useMemo<TracedPin[]>(() => {
    if (!activeDrug) return [];
    const pins: TracedPin[] = [];
    listed.forEach((f, idx) => {
      if (!placedAt(f)) return;
      const t = mapTier(f);
      const role = traceRoleByFei.get(f.fei);
      const shortLabel = f.city ? (f.country === "US" && f.region ? `${f.city}, ${f.region}` : f.city) : siteName(f);
      const color = nonAntibioticTrace ? (f.epa_violation_flag ? TIER_COLOR.epa_flagged : TIER_COLOR.undisclosed) : TIER_COLOR[t];
      const tag = nonAntibioticTrace
        ? (f.epa_violation_flag ? "EPA flag" : role?.kind === "api_and_fdf" ? "API & FDF" : role?.kind === "api" ? "API" : null)
        : t === "epa_flagged"
          ? "EPA flag"
          : t === "bsi_certified"
            ? "BSI certified"
            : role?.kind === "api_and_fdf"
              ? "API & FDF"
              : role?.kind === "api"
                ? "API"
                : t === "hotspot_undisclosed"
                  ? "Hotspot"
                  : null;
      pins.push({ fei: f.fei, index: idx + 1, shortLabel, tag, color });
    });
    return pins;
  }, [activeDrug, nonAntibioticTrace, listed, traceRoleByFei]);

  const arcFeis = useMemo(() => {
    if (!activeDrug && !cabinet) return NONE;
    // Search can also match a factory's own name or address without a product link.
    return new Set(listed.filter((f) =>
      (!activeDrug || search?.matches.get(f.fei)?.products) && placedAt(f) && isForeignMarketSite(f),
    ).map((f) => f.fei));
  }, [activeDrug, cabinet, listed, search]);
  const showArcs = renderer.kind === "globe" && arcFeis.size > 0;

  const tracedIndex = site && activeDrug ? listed.findIndex((f) => f.fei === site.fei) : -1;
  const tracedCountryCount = useMemo(() => (activeDrug ? new Set(listed.map((f) => f.country)).size : 0), [activeDrug, listed]);
  const apiStatus = useMemo(() => {
    if (!activeDrug) return null;
    if (activeDrug.api_site_declared === true) return "declared";
    if ([...traceRoleByFei.values()].some((r) => r?.kind === "api" || r?.kind === "api_and_fdf")) return "declared";
    if (spl.state.status === "loading") return "checking";
    return "unknown";
  }, [activeDrug, traceRoleByFei, spl.state.status]);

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
  useEffect(() => {
    if (cabinet && !elsewhere.current) fly(searchView(cabinet.sites, ...size()));
  }, [cabinet]);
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
    setCabinetLink(null);
    setQuery(q);
    setSelected(null);
    setPick(null);
    setHub(null);
    setShowAllProducts(false);
    setLimit(PAGE);
  };
  const showAllFactories = () => {
    type("");
    setTier("");
    setPrecision("");
    setCategory("");
    setRecordHeld("");
    fly(null);
    box.current?.focus({ preventScroll: true });
    setSearchFocused(false);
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
  const filtered = tier !== "" || precision !== "" || category !== "" || recordHeld !== "";
  const tierCounts = useMemo(() => countTiers(sites), [sites]);
  const count = (n: number) => (sites.length > 0 ? ` (${number(n)})` : "");
  const summary = !byFei
    ? factories.state.status === "error" ? "Could not load the sites" : "Loading the sites…"
    : waiting
      ? "Searching the products…"
      : index.state.status === "error" && (searching || category)
        ? `Incomplete: the drug index did not load.${listed.length > 0 && !category ? ` ${plural(listed.length, "site")} so far.` : ""}`
      : everydayError && (searching || category) ? `Incomplete: the everyday drug catalog did not load.${listed.length > 0 && !category ? ` ${plural(listed.length, "site")} so far.` : ""}`
      : `${plural(listed.length, "site")}${searching ? ` for “${deferredQuery.trim()}”` : ""}${hub ? ` near ${hub.name}` : ""}${unmapped > 0 && unmapped < listed.length ? `, ${number(unmapped)} unmapped` : ""}`;
  const lines = search && productLine(search);

  return (
    <div className="bg-surface">
      <div className="shell pt-1.5 pb-5 sm:pt-6">
        <div data-behind-map>
          <h1 className="text-[21px] sm:text-[34px]">The factories behind US generic drugs</h1>
          <p data-count className="mt-0.5 mb-2 min-h-10 text-[13px] leading-5 text-ink-2 sm:mb-4 sm:min-h-0 sm:text-[15px]">
            {geo ? placedSummary(geo).map((part, i) => <span key={part}>{i > 0 && " · "}<span className="sm:whitespace-nowrap">{part}{i === 1 && skew && <span className="sm:hidden"> ({skew.short})</span>}</span></span>) : "Loading the counts…"}
          </p>
          {skew && <p data-precision-note className="-mt-1 mb-2 hidden text-[13px] leading-5 text-ink-2 sm:-mt-3 sm:mb-3 sm:block">{skew.text}</p>}
        </div>

        <div className="map-explorer">
          <div
            data-behind-map className="relative [grid-area:search]"
            // Open while the focus is anywhere in here, so the Tab key can reach the suggestions.
            onFocus={() => setSearchFocused(true)}
            onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setSearchFocused(false)}
            onKeyDown={(e) => {
              if (e.key !== "Escape" || !searchFocused) return;
              box.current?.focus({ preventScroll: true }); // the suggestion that had it is about to go
              setSearchFocused(false);
            }}
          >
            <form role="search" className="relative" onSubmit={(e) => e.preventDefault()}>
              <label htmlFor="map-q" className="sr-only">Search the map by drug, brand, NDC, factory, facility ID, city or country</label>
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-2" aria-hidden="true" />
              <input
                ref={box} id="map-q" type="text" autoComplete="off" spellCheck={false} value={query} onChange={(e) => type(e.target.value)}
                placeholder="Drug, NDC, factory or country"
                className="h-11 w-full rounded-card border border-field bg-surface pr-10 pl-9 text-base hover:border-ink sm:text-[15px]"
              />
              {query && (
                <button type="button" onClick={() => type("")} aria-label="Clear search" className="absolute top-1/2 right-1 grid size-9 -translate-y-1/2 place-items-center rounded-card text-ink-2 hover:text-ink">
                  <X className="size-4" aria-hidden="true" />
                </button>
              )}
            </form>
            <div className="mt-1.5 hidden flex-nowrap items-center gap-1 lg:flex" aria-label="Quick drug traces">
              <span className="shrink-0 text-[11px] text-ink-2">Trace:</span>
              {TRACE_EXAMPLES.map((ex) => (
                <button
                  key={ex.query}
                  type="button"
                  onClick={() => type(ex.query)}
                  title={ex.label}
                  aria-pressed={query.trim().toLowerCase() === ex.query.toLowerCase()}
                  className="inline-flex min-h-6 shrink-0 items-center rounded-card border border-line bg-canvas px-1.5 text-[11px] font-medium whitespace-nowrap text-ink-2 transition-colors hover:border-ink hover:text-ink aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-surface"
                >
                  {ex.short}
                </button>
              ))}
            </div>
            {searchFocused && query.trim() === "" && (
              <div className="absolute inset-x-0 top-12 z-30 rounded-card border border-line-strong bg-surface p-2.5 lg:hidden">
                <p className="mb-1.5 text-[12px] font-medium text-ink-2">Trace a drug’s factories</p>
                <div className="flex flex-wrap gap-1.5">
                  {TRACE_EXAMPLES.map((ex) => (
                    <button
                      key={ex.query}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => {
                        type(ex.query);
                        if (e.detail === 0) box.current?.focus({ preventScroll: true }); // by keyboard. A tap must not bring the phone's keyboard up again.
                        setSearchFocused(false);
                      }}
                      className="chip min-h-8 px-2.5 text-[12.5px]"
                    >
                      {ex.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* On a phone the rail stands below the fold, so the note comes before the globe. */}
          {showArcs && <div data-behind-map className="mt-1.5 lg:hidden"><ArcNote className="text-[11px] leading-[1.35]" /></div>}

          <div className="mt-1.5 h-[372px] scroll-mt-24 [grid-area:map] lg:mt-0 lg:h-auto">
            <section
              ref={canvas} aria-label="Map" data-map-expanded={expanded || undefined}
              className={expanded ? "fixed inset-0 z-50 bg-map-backdrop" : "relative size-full overflow-hidden rounded-card border border-line bg-map-backdrop"}
            >
              {renderer.kind === "globe" && settled ? (
                <renderer.View
                  factories={byFei} sites={sites} geo={geo} hotspots={dataOf(hotspots.state) ?? []} communities={ringed} shown={shown} selected={selected ?? (pick?.samePoint ? pick.feis[0]! : null)} hovered={hovered}
                  flight={flight} retry={retry} cooperative={narrow && !expanded}
                  drugsIndex={drugsIndex} tracedSites={tracedSites} arcFeis={arcFeis} nonAntibioticTrace={nonAntibioticTrace}
                  onResetGlobe={() => { setHub(null); setSelected(null); setPick(null); fly(null); }}
                  onPick={onPick} onStreet={setStreet} onUnavailable={goFlat}
                />
              ) : renderer.kind === "flat" && byFei ? (
                <renderer.View factories={byFei} sites={sites} communities={ringed} shown={shown} selected={selected ?? (pick?.samePoint ? pick.feis[0]! : null)} onPick={onPick} />
              ) : (
                <div role="status" className="absolute inset-0 grid place-items-center">
                  <span className="sr-only">Loading the map</span>
                  <span className="aspect-square h-[90%] max-w-[90%] rounded-full border border-map-rim bg-map-ocean" />
                </div>
              )}

              <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex items-start justify-between gap-2 *:pointer-events-auto">
                {street === "failed" && renderer.kind === "globe" ? (
                  <p role="status" className="rounded-card border border-line bg-surface px-3 py-1.5 text-[13px] leading-5">
                    {STREET_DOWN}{" "}
                    <button type="button" className="link min-h-8 font-medium" onClick={() => setRetry((n) => n + 1)}>Try again</button>
                  </p>
                ) : renderer.kind === "flat" ? (
                  <p role="status" className="rounded-card border border-line bg-surface px-3 py-1.5 text-[13px] leading-5">
                    This browser cannot draw the globe, so this is a flat map. The search, filters and list all still work.
                  </p>
                ) : hubEmpty && byFei ? (
                  <p role="status" className="rounded-card border border-line bg-surface px-3 py-1.5 text-[13px] leading-5">
                    {unmapped > 0
                      ? `No site is drawn near ${hub.name}. ${plural(unmapped, "site has", "sites have")} an address there that did not resolve to one place. The list has ${unmapped === 1 ? "it" : "them"}.`
                      : `No ${searching || filtered ? "matching " : ""}site near ${hub.name}.`}
                  </p>
                ) : activeDrug && renderer.kind === "globe" ? (
                  <div data-trace-bar className="flex min-h-8 min-w-0 items-center gap-1.5 rounded-card border border-line-strong bg-surface px-3 py-1 text-[12.5px] leading-5 max-sm:gap-1 max-sm:py-0 max-sm:pr-2 max-sm:leading-4">
                    <span className="shrink-0 font-medium max-sm:hidden">Tracing</span>
                    <span data-trace-name title={activeDrug.generic_name} className="line-clamp-2 min-w-0 font-medium first-letter:uppercase sm:line-clamp-1">{activeDrug.generic_name}</span>
                    <span className="shrink-0 font-medium max-sm:hidden"><span className="font-mono text-[11.5px] text-ink-2">({activeDrug.ndc})</span> · {plural(listed.length, "site")}</span>
                    {mappedListed > 0 && (
                      <button type="button" onClick={() => fly(viewFor(listed, ...size()))} className="link shrink-0 px-1 font-medium">
                        Fit all
                      </button>
                    )}
                    <button type="button" aria-label="Clear trace" onClick={() => type("")} className="grid size-5 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-canvas hover:text-ink">
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ) : <span />}
                <button type="button" onClick={() => (expanded ? collapse() : setExpanded(true))} className={`btn min-h-9 shrink-0 gap-1.5 px-2.5 text-[13px] ${expanded ? "" : "lg:hidden"}`}>
                  {expanded ? <X className="size-4" aria-hidden="true" /> : <Maximize2 className="size-3.5" aria-hidden="true" />}
                  <span className={activeDrug && renderer.kind === "globe" ? "max-sm:sr-only" : ""}>{expanded ? "Close map" : "Expand map"}</span>
                </button>
              </div>

              {expanded && (site || pick) && (
                <div className="absolute inset-x-3 bottom-9 z-20 mr-12 rounded-card border border-line bg-surface p-3 text-sm">
                  <p className="font-semibold">{site ? siteName(site) : pickTitle}</p>
                  {site && <p className="mt-1.5"><TierBadge tier={mapTier(site)} /></p>}
                  <button type="button" className="link mt-1 inline-flex min-h-9 items-center font-medium" onClick={() => collapse(true)}>{site ? "Read the record" : "List the sites"}</button>
                </div>
              )}

              {!(expanded && (site || pick)) && (
                <details className="group absolute bottom-9 left-3 z-20 max-w-[calc(100%-84px)] rounded-card border border-line bg-surface lg:hidden">
                  <summary className="flex min-h-9 items-center gap-1.5 px-2.5 text-[13px] font-medium">
                    <Info className="size-3.5" aria-hidden="true" /> Legend
                  </summary>
                  <div className="max-h-[260px] overflow-y-auto border-t border-line px-3 py-2.5">{/* The full screen covers the note above the globe. */}<Legend buildMode={buildMode} stacked showArcs={showArcs && expanded} /></div>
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
            <div role="group" aria-label="Go to" className="-mx-4 flex shrink-0 flex-nowrap gap-1.5 overflow-x-auto px-4 py-0.5 [scrollbar-width:none] sm:mr-0 sm:-ml-1 sm:px-1 sm:py-1.5 lg:pb-1 lg:[scrollbar-width:thin]">
              {[null, ...HUBS.map((h) => h.name)].map((name) => (
                <button key={name ?? "Global"} type="button" onFocus={intoView} className="chip min-h-9 shrink-0 px-2.5 text-[13px]" aria-pressed={name === null ? hubName === null && !searching && selected === null : hubName === name} onClick={() => goHub(name)}>
                  {name ?? "Global"}
                </button>
              ))}
            </div>
            <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0">
              <select aria-label="Filter by what is on record" onFocus={intoView} className="field min-h-9 !w-auto min-w-[126px] max-w-[170px] shrink-0 pr-1 pl-2 text-[12.5px] sm:!w-full sm:max-w-none sm:min-w-0 lg:min-h-10 lg:text-[13px]" value={tier} onChange={(e) => { setTier(e.target.value as Tier | ""); setLimit(PAGE); }}>
                <option value="">Any record</option>
                {tierCounts.map((t) => <option key={t.tier} value={t.tier}>{tierInfo(t.tier, buildMode).short}{count(t.count)}</option>)}
              </select>
              <select aria-label="Filter by how closely the place is known" onFocus={intoView} className="field min-h-9 !w-auto min-w-[126px] max-w-[170px] shrink-0 pr-1 pl-2 text-[12.5px] sm:!w-full sm:max-w-none sm:min-w-0 lg:min-h-10 lg:text-[13px]" value={precision} onChange={(e) => { setPrecision(e.target.value as PrecisionGroup | ""); setLimit(PAGE); }}>
                <option value="">Any precision</option>
                {PRECISIONS.map((p) => <option key={p} value={p}>{PRECISION_LABEL[p]}{count(sites.filter((f) => precisionGroup(f) === p).length)}</option>)}
              </select>
              <select aria-label="Filter by medicine category" onFocus={intoView} className="field min-h-9 !w-auto min-w-[126px] max-w-[170px] shrink-0 pr-1 pl-2 text-[12.5px] sm:!w-full sm:max-w-none sm:min-w-0 lg:min-h-10 lg:text-[13px]" value={category} onChange={(e) => { setCategory(e.target.value as "" | DrugCategory); setLimit(PAGE); }}>
                <option value="">All categories</option>
                {CABINET_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}{feisByCategory ? count(feisByCategory.get(c.id)?.size ?? 0) : ""}</option>)}
              </select>
              <select aria-label="Filter by environmental records held" onFocus={intoView} className="field min-h-9 !w-auto min-w-[126px] max-w-[170px] shrink-0 pr-1 pl-2 text-[12.5px] sm:!w-full sm:max-w-none sm:min-w-0 lg:min-h-10 lg:text-[13px]" value={recordHeld} onChange={(e) => { setRecordHeld(e.target.value as RecordsHeldFilter); setLimit(PAGE); }}>
                {RECORDS_HELD.map((r) => <option key={r || "any"} value={r}>{RECORDS_HELD_LABEL[r]}{r ? count(sites.filter((f) => matchesRecordsHeld(f, r)).length) : ""}</option>)}
              </select>
            </div>

            <div data-panel="list" hidden={site !== null || pick !== null} className="relative mt-1 min-h-0 flex-1 overflow-y-auto rounded-card border border-line lg:mt-1.5">
              <div className="border-b border-line bg-canvas px-4 py-1 text-[13px] leading-5 lg:sticky lg:top-0 lg:z-10 lg:py-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p role="status" aria-live="polite" className="font-medium">{summary}</p>
                  {filtered && (
                    <button type="button" onClick={() => { setTier(""); setPrecision(""); setCategory(""); setRecordHeld(""); setLimit(PAGE); }} className="link text-[12px] font-medium">
                      Reset filters
                    </button>
                  )}
                </div>
                {lines && complete && !activeDrug && !brandLead && <p className="text-ink-2">{lines}</p>}
                {brandMatch && brandLead && (
                  <p data-brand-note className="text-ink-2">
                    {brandMatch.brand} is a brand name for {ingredientText(brandMatch)}. <span className="font-medium text-ink">{brandLead}</span> The sites link to products that contain it, whatever their name. {NO_SWITCH_NOTE}
                  </p>
                )}
                {hub && !hubEmpty && <p className="text-ink-2">Placed within {hub.km} km, or unmapped with an address there.</p>}
                {precision === "unlocated" && <p className="text-ink-2">These have no point, so none is on the map. We do not guess a city or country center.</p>}
              </div>
              {cabinet && (
                <section data-cabinet-trace aria-label={tracePlace ? "Region sites" : "Medicine cabinet"} className="border-b border-line bg-surface px-4 py-3 text-sm">
                  <p className="font-semibold">
                    {cabinet.total ? `Showing ${mappedListed} of ${cabinet.total} ${tracePlace ? (traceRegion ? `factories listed under ${traceRegion.name}` : "factories from this link") : "factories from your medicine cabinet"}` : `No valid factory IDs in this ${tracePlace ? "" : "medicine cabinet "}link.`}
                  </p>
                  <p className="mt-1 text-[12.5px] text-ink-2">
                    {[
                      unmapped > 0 && `${unmapped} unmapped`,
                      cabinet.total > cabinet.sites.length && `${cabinet.total - cabinet.sites.length} not in this dataset`,
                      cabinet.sites.length > listed.length && `${cabinet.sites.length - listed.length} filtered out`,
                    ].filter(Boolean).join(" · ")}
                  </p>
                  {traceRegion && (
                    <p data-trace-region className="mt-1 text-[12.5px]">
                      Being in the area is context, not a finding against a site. <a href={`/hotspots#${traceRegion.id}`} className="link font-medium">Read the regional record</a>
                    </p>
                  )}
                  {cabinet.sites.length > 0 && (cabinet.unconfirmed === null || cabinet.unconfirmed.size > 0) && (
                    <p data-trace-unconfirmed className="mt-1 text-[12.5px] font-medium text-amber-900">{cabinet.unconfirmed ? unconfirmedNote(cabinet.unconfirmed.size) : UNCONFIRMED_UNKNOWN}</p>
                  )}
                  {showArcs && <ArcNote className="mt-1.5 text-[12.5px] leading-[18px] max-lg:hidden" />}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button type="button" className="link min-h-8 text-[12.5px] font-medium" onClick={showAllFactories}>Show all factories</button>
                    {cabinet.total > 0 && <TraceActions key={cabinet.href} drug={null} region={tracePlace ? traceRegion?.name ?? "Linked factories" : null} sites={cabinet.sites} unconfirmed={cabinet.unconfirmed} href={cabinet.href} />}
                  </div>
                </section>
              )}
              {activeDrug && (
                <section data-drug-trace={activeDrug.ndc} aria-label="Active drug trace" className="border-b border-line bg-surface px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold first-letter:uppercase">
                        {activeDrug.generic_name}
                      </p>
                      {ownBrandName(activeDrug) && <p className="text-[12.5px] font-medium">Sold as {ownBrandName(activeDrug)}</p>}
                      <p className="text-[12.5px] text-ink-2">
                        {formLine(activeDrug)} · <span className="font-mono">{activeDrug.ndc}</span>
                      </p>
                      {drugBrandHint(activeDrug) && <p data-brand-hint className="text-[12.5px] text-ink-2">{drugBrandHint(activeDrug)} (this bottle is not sold under it)</p>}
                      <p className="mt-0.5 text-[12.5px] text-ink-2">Bottle label: {activeDrug.labeler}</p>
                    </div>
                    {activeDrug.is_antibiotic ? <TierBadge tier={activeDrug.best_tier} /> : <RecordStatusBadge drug={activeDrug} factories={byFei} />}
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-ink-2">
                    <span>{mappedListed} of {listed.length} mapped{tracedCountryCount > 0 ? ` · ${plural(tracedCountryCount, "country", "countries")}` : ""}</span>
                    <span className={`rounded-card border px-2 py-0.5 text-[11.5px] font-medium ${apiStatus === "declared" ? "border-indigo-200 bg-indigo-50 text-indigo-900" : "border-line bg-canvas text-ink"}`}>
                      {apiStatus === "declared" ? "API site declared" : apiStatus === "checking" ? "Checking API declarations…" : !activeDrug.is_antibiotic && activeDrug.spl_status === "not_fetched" ? "Label not checked yet" : activeDrug.spl_status === "not_fetched" ? "Ingredient maker not named (label not checked yet)" : "Ingredient maker: checked, not named"}
                    </span>
                  </div>
                  {showArcs && <ArcNote className="mt-2 text-[12.5px] leading-[18px] max-lg:hidden" />}
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    {renderer.kind === "globe" && mappedListed > 0 && (
                      <button type="button" onClick={() => fly(viewFor(listed, ...size()))} className="btn min-h-8 px-2.5 text-[12.5px]">
                        Fit all sites
                      </button>
                    )}
                    <a href={`/?ndc=${encodeURIComponent(activeDrug.ndc)}`} className="link inline-flex min-h-8 items-center text-[12.5px] font-medium">
                      Full drug record →
                    </a>
                    <TraceActions key={activeDrug.ndc} drug={activeDrug} sites={activeDrug.factories.flatMap((l) => byFei?.[l.fei] ?? [])}
                      unconfirmed={new Set(activeDrug.factories.filter(isUnconfirmedLink).map((l) => l.fei))} href={mapHref({ query: activeDrug.ndc })}
                    />
                  </div>
                </section>
              )}
              {!activeDrug && matchedProducts.length > 1 && (
                <section data-product-picker aria-label="Matching drug bottles" className="border-b border-line bg-surface px-4 py-2.5 text-[13px]">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium">Trace a specific bottle ({number(matchedProducts.length)} matching{complete ? "" : " so far"})</p>
                    {matchedProducts.length > 3 && (
                      <button type="button" onClick={() => setShowAllProducts((v) => !v)} className="link text-[12px] font-medium">
                        {showAllProducts ? "Show fewer" : "Show more"}
                      </button>
                    )}
                  </div>
                  <ul className="mt-1.5 divide-y divide-line rounded-card border border-line">
                    {matchedProducts.slice(0, showAllProducts ? 12 : 3).map(({ drug: d, siteCount }) => (
                      <li key={d.ndc}>
                        <button
                          type="button"
                          onClick={() => type(d.ndc)}
                          className="flex w-full items-baseline justify-between gap-2 px-2.5 py-1.5 text-left transition-colors hover:bg-canvas"
                        >
                          <span className="min-w-0">
                            <span className="block truncate font-medium first-letter:uppercase">
                              {d.generic_name}
                            </span>
                            <span className="block text-[12px] text-ink">{formLine(d)}</span>
                            {brandMatch
                              ? <span className="block text-[12px] text-ink-2">{brandMatchTag(d, brandMatch)}</span>
                              : ownBrandName(d)
                                ? <span className="block text-[12px] text-ink-2">Sold as {ownBrandName(d)}</span>
                                : drugBrandHint(d) && <span data-brand-hint className="block text-[12px] text-ink-2">{drugBrandHint(d)}</span>}
                            <span className="block truncate text-[12px] text-ink-2">
                              {d.labeler} · <span className="font-mono">{d.ndc}</span>
                            </span>
                          </span>
                          <span className="shrink-0 text-[12px] text-ink-2">{plural(siteCount, "site")}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {showAllProducts && matchedProducts.length > 12 && (
                    <a href={`/?q=${encodeURIComponent(deferredQuery.trim())}`} className="link mt-1 inline-flex min-h-8 items-center text-[12.5px] font-medium">See all in drug lookup →</a>
                  )}
                </section>
              )}
              {missing && <p role="status" className="border-b border-line px-4 py-3 text-sm">No site here has the FDA facility ID {selected}.</p>}
              {everydayError && (
                <div data-everyday-error className="p-3"><LoadError what="the everyday drug catalog, so a drug or a category here finds only part of its sites" message={everydayError.message} onRetry={everydayError.retry} /></div>
              )}
              {(searching || category !== "") && index.state.status === "error" && (
                <div className="p-3"><LoadError what={category !== "" ? "the drug index, so this category cannot be checked" : "the products, so only sites are searched"} message={index.state.message} onRetry={catalog.retryAll} /></div>
              )}
              {factories.state.status === "error" ? (
                <div className="p-3"><LoadError what="the factory records" message={factories.state.message} onRetry={catalog.retryAll} /></div>
              ) : !byFei ? (
                <div className="space-y-5 p-4">{Array.from({ length: 8 }, (_, i) => <div key={i} className="space-y-2"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-3.5 w-1/2" /></div>)}</div>
              ) : listed.length === 0 && !waiting && (everydayError || (index.state.status === "error" && (searching || category !== "")) || cabinet) ? null : listed.length === 0 && !waiting ? (
                <div className="px-4 py-4 text-sm">
                  <p>
                    {search && search.products.length > 0 && search.matches.size === 0
                      ? `We hold ${plural(search.products.length, "matching product")}, but no record links ${search.products.length === 1 ? "it" : "any of them"} to a factory.`
                      : "No site matches. Try a drug, an NDC, a company, a city or a country."}
                  </p>
                  <button type="button" className="btn mt-3" onClick={() => { type(""); setTier(""); setPrecision(""); setCategory(""); setRecordHeld(""); }}>Clear search and filters</button>
                </div>
              ) : (
                <ul className="divide-y divide-line">
                  {listed.slice(0, limit).map((f, idx) => (
                    <SiteRow
                      key={f.fei}
                      factory={f}
                      match={search?.matches.get(f.fei)}
                      buildMode={buildMode}
                      drugsLine={activeDrug ? null : siteDrugsLine(f.fei, drugsIndex, f, 3)}
                      traceIndex={activeDrug ? idx + 1 : null}
                      roleBadge={activeDrug ? (traceRoleByFei.get(f.fei) ?? null) : cabinet?.unconfirmed?.has(f.fei) ? { label: UNCONFIRMED_TAG, kind: "unconfirmed" } : null}
                      nonAntibioticTrace={nonAntibioticTrace}
                      onSelect={select}
                      onHover={setHovered}
                    />
                  ))}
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
                    <h2 role="status" className="pt-1 font-sans font-semibold tracking-normal">{pickTitle}</h2>
                    <button type="button" aria-label="Close" className="-mr-2 grid size-8 shrink-0 place-items-center rounded-card text-ink-2 hover:text-ink" onClick={() => setPick(null)}><X className="size-4" aria-hidden="true" /></button>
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
                  {picked.map((f) => (
                    <SiteRow
                      key={f.fei}
                      factory={f}
                      match={search?.matches.get(f.fei)}
                      buildMode={buildMode}
                      drugsLine={siteDrugsLine(f.fei, drugsIndex, f, 3)}
                      onSelect={select}
                      onHover={setHovered}
                    />
                  ))}
                </ul>
              </section>
            )}

            {site && (
              <div data-panel="site" className="mt-2 min-h-0 flex-1 overflow-y-auto rounded-card border border-line">
                <SiteInspector
                  key={site.fei} factory={site} communities={placesByFei.get(site.fei)} sharing={sharedWith(site, groups)} geo={geo} drugs={complete ? drugs : null} drugsFailed={index.state.status === "error" || everydayError !== null} asOf={expiryAsOf(dataOf(meta.state)?.generated_at)} buildMode={buildMode}
                  backLabel={pick ? `Back to ${plural(picked.length, "site")}` : "All sites"} onBack={back}
                  onZoom={renderer.kind === "globe" ? (zoom) => { const at = placedAt(site)!; fly({ center: [at.lng, at.lat], zoom }); } : null}
                  onShowSharing={() => { setPick({ feis: sharedWith(site, groups).map((f) => f.fei), samePoint: true }); setSelected(null); }}
                  tracedDrug={activeDrug && tracedIndex >= 0 ? {
                    drug: activeDrug,
                    index: tracedIndex,
                    total: listed.length,
                    roleLabel: traceRoleByFei.get(site.fei)?.label ?? null,
                    onPrev: () => tracedIndex > 0 && select(listed[tracedIndex - 1]!.fei),
                    onNext: () => tracedIndex < listed.length - 1 && select(listed[tracedIndex + 1]!.fei),
                    onShowAll: () => {
                      setSelected(null);
                      setPick(null);
                      if (renderer.kind === "globe" && mappedListed > 0) fly(viewFor(listed, ...size()));
                    },
                  } : null}
                  onTraceDrug={(drugName) => type(drugName)}
                />
              </div>
            )}
          </div>
        </div>

        {/* The trace panel has its own arc note, but a site or picker panel takes its place. */}
        <div className="mt-3 hidden lg:block"><Legend buildMode={buildMode} showArcs={showArcs && (site !== null || pick !== null)} /></div>
      </div>
    </div>
  );
}
