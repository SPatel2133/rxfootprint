"use client";

import { ArrowRight, ChevronRight, MapPin, Search, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { brandBreakdown, brandMatchRelation, brandMatchTag, brandSummary, drugBrandHint, ingredientText, matchedBrandQuery, NO_SWITCH_NOTE, ownBrandName, routeText, type BrandMatch } from "@/lib/brands";
import { displayStrength } from "@/lib/brandTerms";
import { isFdaOnly } from "@/lib/buildMode";
import { canadianDinIn } from "@/lib/canada/din";
import { CABINET_CATEGORIES, categoryOf, CATEGORY_LABELS, isCategoryId } from "@/lib/categories";
import { dataOf, useBuildMode, useDataset, useFullCatalog } from "@/lib/data";
import { leaveDrawerEntry, pushDrawerEntry, replaceUrl } from "@/lib/drawerHistory";
import { number, place, plural, siteName } from "@/lib/format";
import { indexesFor } from "@/lib/indexes";
import { ndcKeys } from "@/lib/ndc";
import { FILTERS, filtersFor, MANY_LABELERS, matchesFilter, searchDrugs, suggestQueries, topLabelers, type Filter } from "@/lib/search";
import { antibioticLabels, unlinkedText } from "@/lib/findings";
import { conditionCategory, PHARMACY_NOTE, pharmacyIn } from "@/lib/searchHelp";
import { buildSpecimens, sitePoints, type Specimen } from "@/lib/specimens";
import { isLabelTextLink, LABEL_TEXT_TAG, outsideBsiScope } from "@/lib/tiers";
import type { Drug, DrugCategory, FactoryMap, Tier } from "@/lib/types";
import { DrugDrawer } from "./DrugDrawer";
import { EverydayGapChart } from "./EverydayGapChart";
import { MixedTag } from "./Evidence";
import { FindingsStrip, HeroFinding, type HeroCounts } from "./Findings";
import { HeroGlobe } from "./HeroGlobe";
import { HomePlate, PaperBand } from "./HomePlate";
import { NdcHelp, NdcHelpToggle } from "./NdcHelp";
import { SearchScope } from "./SearchScope";
import { SpecimenLedger, SpecimenLinks } from "./SpecimenLedger";
import { Term } from "./Term";
import { LoadError, RecordStatusBadge, ScopeNote, SiteFlagNotes, Skeleton, SkeletonRows, TierBadge, TierBar } from "./ui";

const PAGE = 25;
const COLUMNS = "md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_16px_minmax(0,1.25fr)_auto_16px]";
const NO_DRUGS: Drug[] = [];
const NOT_LOADED = "The everyday drug catalog did not load, so this search is incomplete.";

/** Filters that ask about certificates, company reports or study regions. Those exist for antibiotics alone, so elsewhere they could only come back empty. */
const ANY_DRUG_FILTERS = new Set<Filter>(["all", "epa"]);
const filterFits = (f: Filter, category: "all" | DrugCategory) => category === "all" || category === "antibiotics" || ANY_DRUG_FILTERS.has(f);

/** What each filter is called on this page. Exports keep the terms in FILTERS. */
const filterLabel = (f: { id: Filter; label: string }) => (f.id === "alternative" ? "Equivalent with more public evidence" : f.label);

/** No discharge target here: beside a factory's name it reads as a measurement from that factory. The drawer explains it. */
export function ResultRow({ drug: d, factories, onOpen, brandMatch = null }: { drug: Drug; factories: FactoryMap | null; onOpen: () => void; brandMatch?: BrandMatch | null }) {
  const site = d.factories[0];
  const more = d.factories.length - 1;
  const placedCount = factories ? d.factories.filter((l) => {
    const f = factories[l.fei];
    return f?.lat != null && f.geo_precision !== undefined && f.geo_precision !== "unlocated";
  }).length : 0;
  // The plural speaks for every site in the row, so all of them must rest on an address.
  const addressOnly = more > 0 && d.factories.every((f) => f.unconfirmed_address_match && !isLabelTextLink(f));
  const own = ownBrandName(d);
  const related = brandMatch ? null : drugBrandHint(d);
  return (
    <li>
      <button
        type="button"
        data-ndc={d.ndc}
        onClick={onOpen}
        className={`grid w-full items-start gap-x-4 gap-y-2.5 px-4 py-3.5 text-left transition-colors duration-100 hover:bg-canvas focus-visible:-outline-offset-2 md:items-center ${COLUMNS}`}
      >
        <span className="min-w-0">
          <span className="block font-semibold first-letter:uppercase">{d.generic_name}</span>
          {own && !brandMatch && <span className="block text-sm">Sold as {own}</span>}
          <span className="block text-sm text-ink-2">
            {[displayStrength(d.strength), d.dosage_form?.toLowerCase()].filter(Boolean).join(" ")}
            <span className="font-medium text-ink"> · {routeText(d.route)}</span>
          </span>
          <span className="block font-mono text-[13px] text-ink-2">{d.ndc}</span>
          {related && <span data-brand-hint className="block text-[13px] text-ink-2">{related}</span>}
          {brandMatch && <span data-brand-tag className="mt-1 inline-block rounded-card border border-line-strong px-1.5 text-[12.5px] leading-5 text-ink">{brandMatchTag(d, brandMatch)}</span>}
        </span>
        <span className="min-w-0 text-sm">
          <span className="text-ink-2 md:sr-only">Label: </span>
          {d.labeler}
        </span>
        <ArrowRight className="hidden size-4 text-ink-2 md:block" aria-hidden="true" />
        <span className="min-w-0 text-sm">
          <span className="text-ink-2 md:sr-only">Linked site: </span>
          {site ? (
            <>
              <span className="font-medium">{siteName(site)}</span>
              <span className="flex items-center gap-1 text-ink-2">
                {placedCount > 0 && <MapPin className="size-3.5 shrink-0 text-ink-2" aria-hidden="true" />}
                <span className="truncate">
                  <span className="md:hidden">{placedCount > 0 ? "" : ", "}</span>
                  {place(site)}
                  {more > 0 && `, and ${plural(more, "other site")}`}
                </span>
              </span>
              {isLabelTextLink(site) ? <span className="block text-[13px] font-medium text-amber-900">{LABEL_TEXT_TAG}</span>
                : site.unconfirmed_address_match && <span data-unconfirmed-address className="block text-[13px] font-medium text-amber-900">Unconfirmed address {addressOnly ? "matches" : "match"}</span>}
            </>
          ) : (
            <span className="text-ink-2">
              {d.site_link_status === "unlinked_fda_listed" ? "FDA-listed, no factory on record" : "No factory link found"}
              {d.anda_leads && <span className="block text-[13px]">Same-application lead only</span>}
            </span>
          )}
        </span>
        <span className="md:w-[236px]">
          {d.is_antibiotic ? (
            <>
              <TierBadge tier={d.best_tier} />
              <ScopeNote outside={outsideBsiScope(d, factories)} />
              <MixedTag drug={d} />
              <SiteFlagNotes drug={d} factories={factories} />
            </>
          ) : (
            <RecordStatusBadge drug={d} factories={factories} />
          )}
        </span>
        <ChevronRight className="hidden size-4 text-ink-2 md:block" aria-hidden="true" />
      </button>
    </li>
  );
}

const filterFrom = (p: { get(name: string): string | null }): Filter => FILTERS.find((f) => f.id === p.get("filter"))?.id ?? "all";
const catFrom = (p: { get(name: string): string | null }): "all" | DrugCategory => {
  const c = p.get("cat");
  return isCategoryId(c) ? c : "all";
};

const NO_SPECIMENS: Specimen[] = [];
const NO_SITES: [number, number][] = [];
const NO_PINS: Specimen["pins"] = [];
const NO_VIEW = { lat: 32, lon: 22 };

export function DrugLookup({ initialCounts = null, initialSpecimens = NO_SPECIMENS, initialSites = NO_SITES }: {
  /** Counted when the site was built, for the time before the files are here. */
  initialCounts?: HeroCounts | null;
  initialSpecimens?: Specimen[];
  /** Every mapped site as [lon, lat]. */
  initialSites?: [number, number][];
} = {}) {
  const params = useSearchParams();
  const { baseState, factoriesState, retryAll, drugs: loadedDrugs, factories, everydayLoading, everydayError } = useFullCatalog();
  const state = baseState.state;
  const meta = dataOf(useDataset("meta").state);
  const total = meta?.counts.total_drugs;
  const everydaySummary = meta?.everyday_summary ?? initialCounts?.everyday ?? null;
  const mode = useBuildMode();
  const fdaOnly = isFdaOnly(mode);
  const drugs = loadedDrugs ?? NO_DRUGS;
  const baseDrugs = dataOf(state) ?? NO_DRUGS;

  const [query, setQuery] = useState(() => params.get("q") ?? "");
  const [chosenFilter, setFilter] = useState<Filter>(() => filterFrom(params));
  const [category, setCategoryOnly] = useState<"all" | DrugCategory>(() => catFrom(params));
  const filters = filtersFor(mode).filter((f) => filterFits(f.id, category));
  // A link can name a filter this build has no data for.
  const filter = filters.some((f) => f.id === chosenFilter) ? chosenFilter : "all";
  const [openNdc, setOpenNdc] = useState(() => params.get("ndc"));
  const [limit, setLimit] = useState(PAGE);
  /** Where the focus goes once "Show more" has added its rows. */
  const firstNew = useRef<number | null>(null);
  const [showedMore, setShowedMore] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const [pickedLabeler, setLabeler] = useState<string | null>(null);
  const searching = query.trim().length > 0;
  const deferredQuery = useDeferredValue(query);

  const setCategory = (c: "all" | DrugCategory) => {
    setCategoryOnly(c);
    if (!filterFits(chosenFilter, c)) setFilter("all");
    setLimit(PAGE);
    setShowedMore(false);
  };

  const address = useCallback((ndc: string | null) => {
    const p = new URLSearchParams();
    if (deferredQuery.trim()) p.set("q", deferredQuery.trim());
    if (category !== "all") p.set("cat", category);
    if (chosenFilter !== "all" && filterFits(chosenFilter, category)) p.set("filter", chosenFilter);
    if (ndc) p.set("ndc", ndc);
    return p.size ? `/?${p}` : "/";
  }, [deferredQuery, category, chosenFilter]);

  useEffect(() => {
    const url = address(openNdc);
    if (url !== `/${window.location.search}`) replaceUrl(url);
  }, [address, openNdc]);

  // Back closes an open drawer, and Forward opens it again.
  useEffect(() => {
    const onPop = () => {
      if (window.location.pathname !== "/") return; // on the way to another page
      const p = new URLSearchParams(window.location.search);
      setOpenNdc(p.get("ndc"));
      setFilter(filterFrom(p));
      setCategoryOnly(catFrom(p));
      setQuery((q) => (q.trim() === (p.get("q") ?? "") ? q : (p.get("q") ?? "")));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const hits = useMemo(() => {
    const all = searchDrugs(indexesFor(drugs, factories).search, deferredQuery);
    // Nothing asked yet: open on the drugs people take most, not on whatever comes first in the alphabet.
    return deferredQuery.trim() ? all : [...all].sort((a, b) => (b.medicaid_rx_2025 ?? 0) - (a.medicaid_rx_2025 ?? 0));
  }, [drugs, factories, deferredQuery]);
  const found = useMemo(() => {
    const { withAlternative } = indexesFor(drugs, factories);
    return hits.filter((d) =>
      (category === "all" || categoryOf(d) === category) && matchesFilter(d, filter, (x) => withAlternative.has(x.ndc)),
    );
  }, [drugs, factories, hits, category, filter]);
  // A company picked for one search means nothing in the next, unless that one finds it too.
  const labeler = pickedLabeler !== null && deferredQuery.trim() && found.some((d) => d.labeler === pickedLabeler) ? pickedLabeler : null;
  const results = useMemo(() => (labeler === null ? found : found.filter((d) => d.labeler === labeler)), [found, labeler]);
  const askLabeler = useMemo(() => deferredQuery.trim().length > 0 && new Set(found.map((d) => d.labeler)).size > MANY_LABELERS, [found, deferredQuery]);
  const labelers = useMemo(() => (askLabeler ? topLabelers(found) : []), [askLabeler, found]);
  // Judged before any filter, so a filter that empties the list never sends a US product to Canada.
  const din = state.status === "ready" && hits.length === 0 ? canadianDinIn(deferredQuery) : null;

  /** Most products arrive in a second file. Until it is here, an empty list is not an answer. */
  const stillLoading = state.status === "ready" && everydayLoading && results.length === 0;
  /** The products are all here, so a count and an empty list mean what they say. */
  const complete = !everydayLoading && !everydayError;
  const brandMatch = useMemo(() => matchedBrandQuery(deferredQuery), [deferredQuery]);
  /** What a brand search that found nothing can offer: the ingredient, where we hold it. Never the brand, unless we hold that too. */
  const brandHelp = useMemo(() => {
    if (!brandMatch || !complete || hits.length > 0) return null;
    const all = indexesFor(drugs).search;
    const ingredient = ingredientText(brandMatch);
    return { held: searchDrugs(all, brandMatch.key).some((d) => brandMatchRelation(d, brandMatch) === "exact_brand"), ingredient: searchDrugs(all, ingredient).length > 0 ? ingredient : null };
  }, [brandMatch, complete, hits, drugs]);
  const suggestions = useMemo(
    () => (results.length === 0 && complete && (!brandHelp || brandHelp.held) ? suggestQueries(indexesFor(drugs).search, deferredQuery) : []),
    [results, complete, brandHelp, drugs, deferredQuery],
  );
  const bridge = useMemo(() => (brandMatch && complete && results.length > 0 ? brandSummary(brandBreakdown(results, brandMatch), brandMatch) : null), [brandMatch, complete, results]);
  const pharmacy = complete && hits.length === 0 ? pharmacyIn(deferredQuery) : null;
  const condition = conditionCategory(deferredQuery);
  const labels = useMemo(() => (baseDrugs.length > 0 ? antibioticLabels(baseDrugs) : initialCounts?.labels ?? null), [baseDrugs, initialCounts]);
  // A build that could not read its files picks the examples once they load.
  const specimens = useMemo(() => (initialSpecimens.length === 0 && complete && drugs.length > 0 && factories ? buildSpecimens(drugs, factories) : initialSpecimens), [initialSpecimens, complete, drugs, factories]);
  const sites = useMemo(() => (initialSites.length === 0 && factories ? sitePoints(factories) : initialSites), [initialSites, factories]);
  const [pickedSpecimen, setSpecimen] = useState<string | null>(null);
  const specimen = specimens.find((s) => s.id === pickedSpecimen) ?? specimens[0] ?? null;
  const canOpen = (ndc: string) => drugs.length > 0 && indexesFor(drugs, factories).byNdc.has(ndcKeys(ndc)[0] ?? ndc);
  const unlinked = useMemo(() => results.filter((d) => d.factories.length === 0), [results]);
  const byText = useMemo(() => results.filter((d) => d.factories.some(isLabelTextLink)).length, [results]);

  const summary = useMemo(() => {
    const counts: Partial<Record<Tier, number>> = {};
    const labelers = new Set<string>();
    const sites = new Set<string>();
    const countries = new Set<string>();
    for (const d of results) {
      counts[d.best_tier] = (counts[d.best_tier] ?? 0) + 1;
      labelers.add(d.labeler);
      for (const f of d.factories) {
        sites.add(f.fei);
        countries.add(f.country);
      }
    }
    return { counts, labelers: labelers.size, sites: sites.size, countries: countries.size };
  }, [results]);

  const openDrug = useMemo(
    () => (openNdc ? (indexesFor(drugs).byNdc.get(ndcKeys(openNdc)[0] ?? openNdc) ?? null) : null),
    [drugs, openNdc],
  );

  const filterText = filterLabel(FILTERS.find((f) => f.id === filter)!);
  const missingNdc = state.status === "ready" && !everydayLoading && !everydayError && openNdc && !openDrug ? openNdc : null;

  const open = (ndc: string) => {
    // An option picked inside the drawer replaces the product, so one Back still closes it.
    if (openDrug) replaceUrl(address(ndc));
    else pushDrawerEntry(address(ndc));
    setOpenNdc(ndc);
  };
  const close = () => void (leaveDrawerEntry() || setOpenNdc(null));

  const search = (q: string) => {
    setQuery(q);
    setShowedMore(false);
    setLabeler(null);
    setLimit(PAGE);
  };

  const showMore = () => {
    firstNew.current = limit;
    setLimit((n) => n + PAGE * 2);
    setShowedMore(true);
  };
  useEffect(() => {
    if (firstNew.current === null) return;
    list.current?.querySelectorAll<HTMLElement>(":scope > li > button")[firstNew.current]?.focus();
    firstNew.current = null;
  }, [limit]);

  const shownCount = Math.min(limit, results.length);
  const spoken = state.status !== "ready" ? ""
    : stillLoading ? "Still loading everyday drugs…"
      : everydayError ? `${NOT_LOADED}${results.length > 0 ? ` ${plural(results.length, "result")} among the products that did load.` : ""}`
      : results.length === 0 ? `No results${deferredQuery.trim() ? ` for ${deferredQuery.trim()}` : ""}`
        : showedMore ? `Showing ${number(shownCount)} of ${plural(results.length, "product")}`
          : everydayLoading && deferredQuery.trim() ? `${plural(results.length, "result")} so far. Loading the rest of the everyday catalog…`
          : [plural(results.length, "result"), bridge && `. ${bridge.lead} ${bridge.rest} ${bridge.otc ?? ""} ${NO_SWITCH_NOTE}`].filter(Boolean).join("");

  return (
    // The plate reads data-searching, and shrinks so that the first result stays on the screen.
    <div data-searching={searching || undefined}>
      <HomePlate
        globe={(
          <HeroGlobe
            sites={sites} pins={specimen?.pins ?? NO_PINS} view={specimen?.view ?? NO_VIEW}
            label={`Globe with FDA-registered sites at ${plural(sites.length, "mapped place")}.${specimen ? ` ${specimen.pins.length > 0 ? `Marked for ${specimen.title}: ${specimen.pins.map((p) => p.label.toLowerCase()).join(", ")}.` : `${specimen.title} has no linked site to mark.`}` : ""}`}
          />
        )}
      >
        <form role="search" className={`relative ${searching ? "mt-1" : "mt-4"}`} onSubmit={(e) => e.preventDefault()}>
          <label htmlFor="q" className="sr-only">
            Search by drug name, brand, strength, form, NDC, labeler or factory
          </label>
          <Search className="pointer-events-none absolute top-1/2 left-0 size-5 -translate-y-1/2 text-ink-2" aria-hidden="true" />
          <input
            id="q"
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => search(e.target.value)}
            placeholder="Brand or generic name, NDC, or labeler"
            className="h-13 w-full rounded-none border-b-2 border-ink bg-transparent pr-12 pl-8 text-base text-ellipsis placeholder:text-ink-2 focus-visible:border-press focus-visible:bg-canvas focus-visible:outline-none sm:text-[17px]"
          />
          {query && (
            <button type="button" onClick={() => search("")} aria-label="Clear search" className="absolute top-1/2 right-1 grid size-9 -translate-y-1/2 place-items-center rounded-card text-ink-2 hover:text-ink">
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </form>
        {!searching && <SearchScope />}
        <NdcHelpToggle onExample={search} />
        {!searching && (
          <>
            <SpecimenLinks specimens={specimens} active={specimen?.id ?? null} onPick={setSpecimen} />
            <p aria-live="polite" className="sr-only">{pickedSpecimen && specimen ? `The ledger below shows ${specimen.title}` : ""}</p>
          </>
        )}
      </HomePlate>

      <section aria-label="Results" className="border-t-2 border-ink bg-surface">
        {!searching && (
          <PaperBand
            specimen={specimen ? <SpecimenLedger specimen={specimen} example={specimens.find((s) => s.id === "ceftriaxone") ?? null} canOpen={canOpen} onOpen={open} onSearch={search} /> : <Skeleton className="h-[480px]" />}
            record={<><HeroFinding initial={initialCounts} /><EverydayGapChart summary={everydaySummary} category={category} labels={labels} /></>}
          />
        )}
        <div className="shell min-h-[1100px]">
          <div className={searching ? "pt-3 sm:pt-5" : "border-t-2 border-ink pt-5"}>
            <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
              <div role="group" aria-label="Medicine cabinet category" className="flex gap-1.5 py-0.5 sm:flex-wrap">
                <button
                  type="button"
                  className="chip px-2.5 text-[13px]"
                  aria-pressed={category === "all"}
                  onClick={() => setCategory("all")}
                >
                  All drugs
                </button>
                {CABINET_CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="chip px-2.5 text-[13px]"
                    aria-pressed={category === c.id}
                    onClick={() => setCategory(category === c.id ? "all" : c.id)}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="-mx-4 mt-1 overflow-x-auto px-4 sm:mx-0 sm:px-0">
              <div role="group" aria-label="Filter results" className="flex items-center gap-1.5 py-0.5 sm:flex-wrap">
                <span aria-hidden="true" className="mr-0.5 text-[13px] text-ink-2">Show</span>
                {filters.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className="chip px-2.5 text-[13px]"
                    aria-pressed={filter === f.id}
                    onClick={() => {
                      setFilter(f.id);
                      setLimit(PAGE);
                      setShowedMore(false);
                    }}
                  >
                    {filterLabel(f)}
                  </button>
                ))}
              </div>
            </div>

            {(askLabeler || labeler !== null) && (
              <div className="mt-3">
                <p id="labeler-prompt" className="text-sm font-medium">
                  Which company is on your label?
                </p>
                <div className="-mx-4 mt-1 overflow-x-auto px-4 sm:mx-0 sm:px-0">
                  <div role="group" aria-labelledby="labeler-prompt" className="flex items-center gap-2 py-0.5 sm:flex-wrap">
                    {labeler !== null && (
                      <button type="button" className="chip gap-1.5" onClick={() => setLabeler(null)}>
                        <X className="size-3.5" aria-hidden="true" /> All companies
                      </button>
                    )}
                    {(labeler === null || labelers.some((l) => l.labeler === labeler) ? labelers : [{ labeler, count: results.length }, ...labelers]).map((l) => (
                      <button
                        key={l.labeler}
                        type="button"
                        className="chip"
                        aria-pressed={labeler === l.labeler}
                        onClick={() => {
                          setLabeler(labeler === l.labeler ? null : l.labeler);
                          setLimit(PAGE);
                        }}
                      >
                        {l.labeler} ({number(l.count)})
                      </button>
                    ))}
                    <span className="text-[13px] whitespace-nowrap text-ink-2">Not here? Add its name to your search.</span>
                  </div>
                </div>
              </div>
            )}

            {/* Always in the page, so a screen reader hears each change and not only the first. */}
            <p role="status" aria-live="polite" className="sr-only">
              {spoken}
            </p>

            {missingNdc && (
              <div role="status" className="mt-5 flex items-start justify-between gap-4 rounded-card border border-line-strong bg-surface p-4">
                <div className="min-w-0">
                  <p className="font-medium">
                    NDC not in this index: <span className="font-mono text-sm break-all">{missingNdc.slice(0, 40)}</span>
                  </p>
                  <p className="mt-1 max-w-[70ch] text-sm text-ink-2">
                    {fdaOnly
                      ? "This build holds antibiotics whose FDA label names a registered site."
                      : "The index holds US prescription antibiotics and everyday prescription generics (over-the-counter products are outside our prescription factory source)."}{" "}
                    A missing product may simply be outside it. Check for dropped leading zeros, or search by drug name.
                  </p>
                </div>
                <button type="button" aria-label="Dismiss" className="btn size-9 min-h-9 shrink-0 px-0" onClick={() => setOpenNdc(null)}>
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
            )}

            {din && (
              <p role="status" className="mt-4 rounded-card border border-line-strong bg-surface p-4">
                <span className="font-medium">This looks like a Canadian DIN.</span>{" "}
                <Link href={`/canada?q=${din}`} className="link inline-flex min-h-8 items-center font-medium">
                  Search Canada →
                </Link>
              </p>
            )}

            {condition && (
              <p className="mt-3 rounded-card border border-line-strong bg-surface p-3 text-sm">
                This search looks for drug and company names.{" "}
                <button type="button" data-condition={condition} className="link inline-flex min-h-8 items-center font-medium" onClick={() => { search(""); setCategory(condition); }}>
                  Browse {CATEGORY_LABELS[condition]} medicines →
                </button>
              </p>
            )}

            <div className={searching ? "mt-3" : "mt-6"}>
              {state.status === "loading" && <SkeletonRows label="Loading the drug index" />}
              {state.status === "error" && <LoadError what="the drug index" message={state.message} onRetry={retryAll} />}
              {state.status === "ready" && everydayError && (
                <div data-everyday-error className="mb-4">
                  <LoadError what="the everyday drug catalog, so this search covers only part of it. A drug that is missing here may be in the rest" message={everydayError.message} onRetry={everydayError.retry} />
                </div>
              )}
              {stillLoading && (
                <div data-still-loading>
                  <p className="mb-3 text-sm font-medium">Still loading everyday drugs… No match among the products loaded so far.</p>
                  <SkeletonRows rows={4} label="Still loading everyday drugs" />
                </div>
              )}
              {state.status === "ready" && results.length === 0 && complete && (
                <div className="card p-6">
                  <p className="font-medium">
                    {query.trim() ? `Nothing matches “${query.trim()}”` : "Nothing matches"}
                    {filter !== "all" && ` with the “${filterText}” filter on`}.
                  </p>
                  {pharmacy && <p data-pharmacy className="mt-2 max-w-[65ch] text-sm font-medium">{PHARMACY_NOTE}</p>}
                  {brandMatch && brandHelp && (
                    <div data-brand-missing className="mt-2 max-w-[65ch] text-sm">
                      <p>
                        {brandMatch.brand} is a brand name for {ingredientText(brandMatch)}. {brandMatch.otcCommon && !brandHelp.held ? `${brandMatch.brand} is sold over the counter, which this index doesn’t cover.` : "No product here matches your whole search."}
                      </p>
                      {brandHelp.ingredient && !brandHelp.held && (
                        <button type="button" className="btn mt-3" onClick={() => search(brandHelp.ingredient!)}>
                          Search prescription {brandHelp.ingredient} listings
                        </button>
                      )}
                    </div>
                  )}
                  {suggestions.length > 0 && (
                    <div className="mt-3">
                      <p className="text-sm">
                        {suggestions[0]!.reason === "spelling" ? "Did you mean" : suggestions[0]!.reason === "strength" ? "We have it, but not at that strength. See" : "We have it, but not in that form. See"}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {suggestions.map((s) => (
                          <button key={s.query} type="button" className="chip" onClick={() => search(s.query)}>
                            {s.query}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <p className="mt-3 max-w-[65ch] text-sm text-ink-2">
                    This search holds {plural(drugs.length, "product")}:{" "}
                    {fdaOnly ? "antibiotics whose FDA label names a registered site" : "US prescription antibiotics and everyday prescription generics (over-the-counter products are outside our prescription factory source)"}. A missing drug may simply be outside it.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {category !== "all" && (
                      <button type="button" className="btn" onClick={() => setCategory("all")}>
                        All categories
                      </button>
                    )}
                    {filter !== "all" && (
                      <button type="button" className="btn" onClick={() => setFilter("all")}>
                        Remove filter
                      </button>
                    )}
                    {query && (
                      <button type="button" className="btn" onClick={() => search("")}>
                        Clear search
                      </button>
                    )}
                  </div>
                  <div className="mt-5 border-t border-line pt-4">
                    <NdcHelp onExample={search} />
                  </div>
                </div>
              )}
              {results.length > 0 && (
                <>
                  {brandMatch && !complete && (
                    <div data-brand-partial className="mb-3 rounded-card border border-dashed border-line-strong bg-surface px-3 py-2 text-[13px] sm:px-4 sm:text-sm">
                      <p>{everydayError ? `We cannot say how these products relate to ${brandMatch.brand} until the everyday drug catalog loads.` : "Loading the rest of the everyday catalog…"}</p>
                      <p className="mt-1 font-semibold">{NO_SWITCH_NOTE}</p>
                    </div>
                  )}
                  {bridge && (
                    <div data-brand-bridge className="mb-3 rounded-card border border-line-strong bg-surface px-3 py-2 text-[13px] sm:px-4 sm:py-2.5 sm:text-sm">
                      <p>
                        <strong className="font-semibold">{bridge.lead}</strong> {bridge.rest} {bridge.otc}
                      </p>
                      <p className="mt-1 font-semibold">{NO_SWITCH_NOTE}</p>
                    </div>
                  )}
                  {/* One line on a phone, where the first result has to share the screen with the search box. */}
                  <p className="mb-2 text-[13px] text-ink-2 sm:text-[15px]">
                    <strong className="font-semibold text-ink">{plural(results.length, "product")}</strong> · {plural(summary.labelers, "labeler")}
                    {/* The split takes a second line on a phone, so it waits until no search is under way. */}
                    {unlinked.length > 0 && ` · ${unlinkedText(unlinked.length, searching ? 0 : unlinked.filter((d) => d.anda_leads).length)}`}
                    {everydayLoading && " · loading full everyday catalog…"}
                    {searching && results.length > 1 && summary.labelers > 1 && <span className="block sm:text-sm">These are possible matches. Match your bottle’s strength, form, and company to narrow it down.</span>}
                  </p>
                  {factoriesState.state.status === "error" && !everydayError && (
                    <div className="mb-4">
                      <LoadError what="the factory records, so BSI certificate scope is not checked" message={factoriesState.state.message} onRetry={retryAll} />
                    </div>
                  )}
                  <div className="card overflow-hidden">
                    <div aria-hidden="true" className={`hidden gap-x-4 kicker border-b border-line bg-canvas px-4 py-2 md:grid ${COLUMNS}`}>
                      <span>Drug</span>
                      <span>Bottle label</span>
                      <span />
                      <span>Linked factory</span>
                      <span className="w-[236px]">What’s on record</span>
                      <span />
                    </div>
                    <ul ref={list} className="divide-y divide-line">
                      {results.slice(0, limit).map((d) => (
                        <ResultRow key={d.ndc} drug={d} factories={factories} brandMatch={brandMatch} onOpen={() => open(d.ndc)} />
                      ))}
                    </ul>
                  </div>
                  {results.length > limit && (
                    <div className="mt-4 flex items-center gap-3">
                      <button type="button" className="btn" onClick={showMore}>
                        Show more
                      </button>
                      <span className="text-sm text-ink-2">
                        Showing {number(shownCount)} of {number(results.length)}
                      </span>
                    </div>
                  )}
                  <div className="mt-6">
                    <TierBar counts={summary.counts} label="Products by accountability tier" />
                    <p className="mt-3 text-[13px] text-ink-2">
                      These products link to {plural(summary.sites, "factory", "factories")} in {plural(summary.countries, "country", "countries")}.
                      {byText > 0 && ` For ${plural(byText, "product")}, the only link is a maker and place printed on a label. No facility ID confirms it, and none of that site’s records reach the product.`}
                      {unlinked.length > 0 && " Where FDA lists a product with no factory on record, any maker named on its label is shown as unverified."}
                      {!searching && filter === "all" && !fdaOnly && total !== undefined && total > drugs.length && ` This search covers antibiotics and common generics out of ${number(total)} traced products.`}
                    </p>
                    <p className="mt-2 text-[13px] text-ink-2">
                      New to this? <Term id="api-fdf">API and FDF</Term>, <Term id="fei">FEI</Term>, <Term id="te-codes">Orange Book codes</Term>,{" "}
                      <Term id="pnec">PNEC targets</Term>, <Term id="bsi-set">reviewed BSI set</Term>
                    </p>
                  </div>
                </>
              )}
              {!searching && filter === "all" && <FindingsStrip drugs={baseDrugs} />}
            </div>
          </div>
        </div>
      </section>

      <DrugDrawer drug={openDrug} drugs={drugs} onSelect={(d) => open(d.ndc)} onClose={close} />
    </div>
  );
}
