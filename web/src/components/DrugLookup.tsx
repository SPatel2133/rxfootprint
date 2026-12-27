"use client";

import { ArrowRight, BookOpen, ChevronRight, ClipboardList, Compass, Globe, MapPin, Search, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { isFdaOnly } from "@/lib/buildMode";
import { canadianDinIn } from "@/lib/canada/din";
import { CABINET_CATEGORIES, categoryOf, isCategoryId } from "@/lib/categories";
import { dataOf, useBuildMode, useDataset, useFullCatalog } from "@/lib/data";
import { leaveDrawerEntry, pushDrawerEntry, replaceUrl } from "@/lib/drawerHistory";
import { number, place, plural, siteName } from "@/lib/format";
import { indexesFor } from "@/lib/indexes";
import { ndcKeys } from "@/lib/ndc";
import { FILTERS, filtersFor, matchesFilter, searchDrugs, suggestQueries, type Filter } from "@/lib/search";
import { unlinkedText } from "@/lib/findings";
import { isLabelTextLink, LABEL_TEXT_TAG, outsideBsiScope } from "@/lib/tiers";
import type { Drug, DrugCategory, EverydaySummary, FactoryMap, Tier } from "@/lib/types";
import { DrugDrawer } from "./DrugDrawer";
import { EverydayGapChart } from "./EverydayGapChart";
import { MixedTag } from "./Evidence";
import { FindingsStrip, WorkedExample } from "./Findings";
import { NdcHelp, NdcHelpToggle } from "./NdcHelp";
import { SiteLink } from "./SiteLink";
import { Term } from "./Term";
import { LoadError, RecordStatusBadge, ScopeNote, Skeleton, SkeletonRows, TierBadge, TierBar } from "./ui";

const QUICK = ["Ibuprofen", "Metformin", "Atorvastatin", "Sertraline", "Amoxicillin 500 mg", "Augmentin"];
const PAGE = 25;
const COLUMNS = "md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_16px_minmax(0,1.25fr)_auto_16px]";
/** With more labelers than this, a name and a strength do not say which bottle the reader holds. */
const MANY_LABELERS = 5;
const LABELER_CHIPS = 8;
const NO_DRUGS: Drug[] = [];

/** What each filter is called on this page. Exports keep the terms in FILTERS. */
const filterLabel = (f: { id: Filter; label: string }) => (f.id === "alternative" ? "Equivalent with more public evidence" : f.label);

/** Companies behind a list of products, those with the most products first. */
export function topLabelers(drugs: Drug[], max = LABELER_CHIPS): { labeler: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const d of drugs) counts.set(d.labeler, (counts.get(d.labeler) ?? 0) + 1);
  return [...counts].map(([labeler, count]) => ({ labeler, count })).sort((a, b) => b.count - a.count || a.labeler.localeCompare(b.labeler)).slice(0, max);
}

/** No discharge target here: beside a factory's name it reads as a measurement from that factory. The drawer explains it. */
export function ResultRow({ drug: d, factories, onOpen }: { drug: Drug; factories: FactoryMap | null; onOpen: () => void }) {
  const site = d.factories[0];
  const more = d.factories.length - 1;
  const placedCount = factories ? d.factories.filter((l) => {
    const f = factories[l.fei];
    return f?.lat != null && f.geo_precision !== undefined && f.geo_precision !== "unlocated";
  }).length : 0;
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={`grid w-full items-start gap-x-4 gap-y-2.5 px-4 py-3.5 text-left transition-colors duration-100 hover:bg-canvas focus-visible:-outline-offset-2 md:items-center ${COLUMNS}`}
      >
        <span className="min-w-0">
          <span className="block font-semibold first-letter:uppercase">{d.generic_name}</span>
          <span className="block text-sm text-ink-2">
            {[d.strength, d.dosage_form?.toLowerCase()].filter(Boolean).join(" ")}
          </span>
          <span className="block font-mono text-[13px] text-ink-2">{d.ndc}</span>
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
              {isLabelTextLink(site) && <span className="block text-[13px] font-medium text-amber-900">{LABEL_TEXT_TAG}</span>}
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

/** Named by what the reader came to do, never by who they are. */
const TASKS = [
  { href: "/map", label: "Explore factory map", icon: Globe, featured: true },
  { href: "/audit", label: "Check a hospital list", icon: ClipboardList, featured: false },
  { href: "/canada", label: "Look up a Canadian drug (DIN)", icon: Compass, featured: false },
  { href: "/hotspots#methodology", label: "How we know", icon: BookOpen, featured: false },
];

const filterFrom = (p: { get(name: string): string | null }): Filter => FILTERS.find((f) => f.id === p.get("filter"))?.id ?? "all";
const catFrom = (p: { get(name: string): string | null }): "all" | DrugCategory => {
  const c = p.get("cat");
  return isCategoryId(c) ? c : "all";
};

export function DrugLookup({ initialEveryday = null }: { initialEveryday?: EverydaySummary | null } = {}) {
  const params = useSearchParams();
  const { baseState, factoriesState, drugs: loadedDrugs, factories, everydayLoading } = useFullCatalog();
  const state = baseState.state;
  const retry = baseState.retry;
  const meta = dataOf(useDataset("meta").state);
  const total = meta?.counts.total_drugs;
  const everydaySummary = meta?.everyday_summary ?? initialEveryday ?? null;
  const mode = useBuildMode();
  const fdaOnly = isFdaOnly(mode);
  const filters = filtersFor(mode);
  const drugs = loadedDrugs ?? NO_DRUGS;
  const baseDrugs = dataOf(state) ?? NO_DRUGS;

  const [query, setQuery] = useState(() => params.get("q") ?? "");
  const [chosenFilter, setFilter] = useState<Filter>(() => filterFrom(params));
  const [category, setCategory] = useState<"all" | DrugCategory>(() => catFrom(params));
  // A link can name a filter this build has no data for.
  const filter = filters.some((f) => f.id === chosenFilter) ? chosenFilter : "all";
  const [openNdc, setOpenNdc] = useState(() => params.get("ndc"));
  const [limit, setLimit] = useState(PAGE);
  const [pickedLabeler, setLabeler] = useState<string | null>(null);
  const searching = query.trim().length > 0;
  const deferredQuery = useDeferredValue(query);

  const address = useCallback((ndc: string | null) => {
    const p = new URLSearchParams();
    if (deferredQuery.trim()) p.set("q", deferredQuery.trim());
    if (category !== "all") p.set("cat", category);
    if (chosenFilter !== "all") p.set("filter", chosenFilter);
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
      setCategory(catFrom(p));
      setQuery((q) => (q.trim() === (p.get("q") ?? "") ? q : (p.get("q") ?? "")));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const hits = useMemo(() => searchDrugs(indexesFor(drugs, factories).search, deferredQuery), [drugs, factories, deferredQuery]);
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

  const suggestions = useMemo(() => (results.length === 0 ? suggestQueries(indexesFor(drugs).search, deferredQuery) : []), [results, drugs, deferredQuery]);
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
  const missingNdc = state.status === "ready" && !everydayLoading && openNdc && !openDrug ? openNdc : null;

  const open = (ndc: string) => {
    // An option picked inside the drawer replaces the product, so one Back still closes it.
    if (openDrug) replaceUrl(address(ndc));
    else pushDrawerEntry(address(ndc));
    setOpenNdc(ndc);
  };
  const close = () => void (leaveDrawerEntry() || setOpenNdc(null));

  const search = (q: string) => {
    setQuery(q);
    setLabeler(null);
    setLimit(PAGE);
  };

  return (
    // The heading above reads data-searching, and shrinks on a phone so the first result stays on the screen.
    <div data-searching={searching || undefined}>
      <div className="border-b border-line bg-surface">
        <div className={`shell ${searching ? "pt-3 pb-1 sm:pt-5 sm:pb-3" : "pt-5 pb-5"}`}>
          <form role="search" className="relative" onSubmit={(e) => e.preventDefault()}>
            <label htmlFor="q" className="sr-only">
              Search by drug name, brand, strength, form, NDC, labeler or factory
            </label>
            <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-ink-2" aria-hidden="true" />
            <input
              id="q"
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder="Drug, brand, NDC or labeler"
              className="h-13 w-full rounded-lg border border-line-strong bg-surface pr-12 pl-12 text-base hover:border-ink-2"
            />
            {query && (
              <button type="button" onClick={() => search("")} aria-label="Clear search" className="absolute top-1/2 right-2 grid size-9 -translate-y-1/2 place-items-center rounded text-ink-2 hover:text-ink">
                <X className="size-4" aria-hidden="true" />
              </button>
            )}
          </form>

          {!searching && (
            <>
              <nav aria-label="Other tasks" className="mt-2.5">
                <ul className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  {TASKS.map((t) => {
                    const Icon = t.icon;
                    return (
                      <li key={t.href}>
                        <SiteLink
                          href={t.href}
                          className={t.featured
                            ? "inline-flex min-h-9 items-center gap-1.5 rounded-full border border-ink bg-ink px-3 text-white transition-colors hover:bg-zinc-700"
                            : "inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line bg-canvas px-3 text-ink transition-colors hover:border-line-strong hover:bg-surface"}
                        >
                          <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                          {t.label}
                        </SiteLink>
                      </li>
                    );
                  })}
                </ul>
              </nav>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-sm text-ink-2">Try</span>
                {QUICK.map((q) => (
                  <button key={q} type="button" className="chip" onClick={() => search(q)}>
                    {q}
                  </button>
                ))}
              </div>
            </>
          )}
          <NdcHelpToggle onExample={search} />
        </div>
      </div>

      <section aria-label="Results" className={`shell min-h-[1100px] ${searching ? "pt-3 sm:pt-5" : "pt-5"}`}>
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <div role="group" aria-label="Medicine cabinet category" className="flex gap-1.5 py-0.5 sm:flex-wrap">
            <button
              type="button"
              className="chip px-2.5 text-[13px]"
              aria-pressed={category === "all"}
              onClick={() => {
                setCategory("all");
                setLimit(PAGE);
              }}
            >
              All drugs
            </button>
            {CABINET_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                className="chip px-2.5 text-[13px]"
                aria-pressed={category === c.id}
                onClick={() => {
                  setCategory(category === c.id ? "all" : c.id);
                  setLimit(PAGE);
                }}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>

        <div className="-mx-4 mt-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <div role="group" aria-label="Filter results" className="flex gap-2 py-0.5 sm:flex-wrap">
            {filters.map((f) => (
              <button
                key={f.id}
                type="button"
                className="chip"
                aria-pressed={filter === f.id}
                onClick={() => {
                  setFilter(f.id);
                  setLimit(PAGE);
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
          {state.status !== "ready" ? "" : results.length === 0 ? `No results${deferredQuery.trim() ? ` for ${deferredQuery.trim()}` : ""}` : plural(results.length, "result")}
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

        <div className={searching ? "mt-3" : "mt-5"}>
          {!searching && filter === "all" && (
            <EverydayGapChart summary={everydaySummary} category={category} />
          )}
          {state.status === "loading" && (
            <>
              {!searching && filter === "all" && !everydaySummary && <Skeleton className="mb-6 min-h-[24rem] !rounded-card sm:min-h-[21.5rem]" />}
              <SkeletonRows label="Loading the drug index" />
            </>
          )}
          {state.status === "error" && <LoadError what="the drug index" message={state.message} onRetry={retry} />}
          {state.status === "ready" && results.length === 0 && !everydayLoading && (
            <div className="card p-6">
              <p className="font-medium">
                {query.trim() ? `Nothing matches “${query.trim()}”` : "Nothing matches"}
                {filter !== "all" && ` with the “${filterText}” filter on`}.
              </p>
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
              {!searching && filter === "all" && category === "all" && <WorkedExample drugs={drugs} onOpen={open} />}
              {/* One line on a phone, where the first result has to share the screen with the search box. */}
              <p className="mb-2 text-[13px] text-ink-2 sm:text-[15px]">
                <strong className="font-semibold text-ink">{plural(results.length, "product")}</strong> · {plural(summary.labelers, "labeler")}
                {/* The split takes a second line on a phone, so it waits until no search is under way. */}
                {unlinked.length > 0 && ` · ${unlinkedText(unlinked.length, searching ? 0 : unlinked.filter((d) => d.anda_leads).length)}`}
                {everydayLoading && " · loading full everyday catalog…"}
              </p>
              {factoriesState.state.status === "error" && (
                <div className="mb-4">
                  <LoadError what="the factory records, so BSI certificate scope is not checked" message={factoriesState.state.message} onRetry={factoriesState.retry} />
                </div>
              )}
              <div className="card overflow-hidden">
                <div aria-hidden="true" className={`hidden gap-x-4 border-b border-line bg-canvas px-4 py-2 text-[13px] text-ink-2 md:grid ${COLUMNS}`}>
                  <span>Drug</span>
                  <span>Bottle label</span>
                  <span />
                  <span>Linked factory</span>
                  <span className="w-[236px]">Accountability</span>
                  <span />
                </div>
                <ul className="divide-y divide-line">
                  {results.slice(0, limit).map((d) => (
                    <ResultRow key={d.ndc} drug={d} factories={factories} onOpen={() => open(d.ndc)} />
                  ))}
                </ul>
              </div>
              {results.length > limit && (
                <div className="mt-4 flex items-center gap-3">
                  <button type="button" className="btn" onClick={() => setLimit((n) => n + PAGE * 2)}>
                    Show more
                  </button>
                  <span className="text-sm text-ink-2">
                    Showing {limit} of {number(results.length)}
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
      </section>

      <DrugDrawer drug={openDrug} drugs={drugs} onSelect={(d) => open(d.ndc)} onClose={close} />
    </div>
  );
}
