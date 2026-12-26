"use client";

import { ArrowRight, ChevronRight, Search, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { isFdaOnly } from "@/lib/buildMode";
import { dataOf, useBuildMode, useDataset } from "@/lib/data";
import { leaveDrawerEntry, pushDrawerEntry, replaceUrl } from "@/lib/drawerHistory";
import { number, place, plural, siteName } from "@/lib/format";
import { indexesFor } from "@/lib/indexes";
import { ndcKeys } from "@/lib/ndc";
import { FILTERS, filtersFor, matchesFilter, searchDrugs, suggestQueries, type Filter } from "@/lib/search";
import { pnecRow } from "@/lib/pnec";
import { outsideBsiScope } from "@/lib/tiers";
import type { Drug, FactoryMap, Tier } from "@/lib/types";
import { DrugDrawer } from "./DrugDrawer";
import { MixedTag } from "./Evidence";
import { FindingsStrip, WorkedExample } from "./Findings";
import { NdcHelp, NdcHelpToggle } from "./NdcHelp";
import { Term } from "./Term";
import { LoadError, ScopeNote, Skeleton, SkeletonRows, TierBadge, TierBar } from "./ui";

const QUICK = ["Amoxicillin 500 mg", "Augmentin", "Ciprofloxacin", "Ceftriaxone 1 g", "Metformin"];
const PAGE = 25;
const COLUMNS = "md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_16px_minmax(0,1.25fr)_auto_122px_16px]";
const NO_DRUGS: Drug[] = [];

export function PnecCell({ drug, notLoaded }: { drug: Drug; notLoaded: boolean }) {
  if (!drug.is_antibiotic) {
    return (
      <span className="hidden text-ink-2 md:inline" aria-label="Not an antibiotic">
        –
      </span>
    );
  }
  const p = pnecRow(drug);
  const lines = ([["WHO res", p.whoRes], ["WHO eco", p.whoEco], ["AMRIA", p.amria]] as const).filter(([, n]) => n !== null);
  return (
    <span className="block">
      <span className="text-ink-2 md:hidden">PNEC targets, ng/L</span>
      {lines.length === 0 && <span className="block text-ink-2">{notLoaded ? "Not in this build" : "Not listed"}</span>}
      {lines.map(([label, n]) => (
        <span key={label} className="flex max-w-40 justify-between gap-3">
          <span className="text-ink-2">{label}</span>
          <span className={n === p.strictest ? "font-semibold" : ""}>{number(n!)}</span>
        </span>
      ))}
      {p.note && <span className="block font-medium text-amber-900">{p.note}</span>}
    </span>
  );
}

function ResultRow({ drug: d, factories, fdaOnly, onOpen }: { drug: Drug; factories: FactoryMap | null; fdaOnly: boolean; onOpen: () => void }) {
  const site = d.factories[0];
  const more = d.factories.length - 1;
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className={`grid w-full items-start gap-x-4 gap-y-2.5 px-4 py-3.5 text-left hover:bg-canvas focus-visible:-outline-offset-2 md:items-center ${COLUMNS}`}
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
              <span className="text-ink-2 md:block">
                <span className="md:hidden">, </span>
                {place(site)}
                {more > 0 && `, and ${plural(more, "other site")}`}
              </span>
            </>
          ) : (
            <span className="text-ink-2">{d.site_link_status === "unlinked_fda_listed" ? "FDA-listed, no factory on record" : "No factory link found"}</span>
          )}
        </span>
        <span className="md:w-[218px]">
          <TierBadge tier={d.best_tier} />
          <ScopeNote outside={outsideBsiScope(d, factories)} />
          <MixedTag drug={d} />
        </span>
        <span className="text-[13px]">
          <PnecCell drug={d} notLoaded={fdaOnly} />
        </span>
        <ChevronRight className="hidden size-4 text-ink-2 md:block" aria-hidden="true" />
      </button>
    </li>
  );
}

const filterFrom = (p: { get(name: string): string | null }): Filter => FILTERS.find((f) => f.id === p.get("filter"))?.id ?? "all";

export function DrugLookup() {
  const params = useSearchParams();
  const { state, retry } = useDataset("search_index");
  const total = dataOf(useDataset("meta").state)?.counts.total_drugs;
  const mode = useBuildMode();
  const fdaOnly = isFdaOnly(mode);
  const filters = filtersFor(mode);
  const drugs = dataOf(state) ?? NO_DRUGS;
  const factoryData = useDataset("factories", state.status === "ready");
  const factories = dataOf(factoryData.state);

  const [query, setQuery] = useState(() => params.get("q") ?? "");
  const [chosenFilter, setFilter] = useState<Filter>(() => filterFrom(params));
  // A link can name a filter this build has no data for.
  const filter = filters.some((f) => f.id === chosenFilter) ? chosenFilter : "all";
  const [openNdc, setOpenNdc] = useState(() => params.get("ndc"));
  const [limit, setLimit] = useState(PAGE);
  const deferredQuery = useDeferredValue(query);

  const address = useCallback((ndc: string | null) => {
    const p = new URLSearchParams();
    if (deferredQuery.trim()) p.set("q", deferredQuery.trim());
    if (chosenFilter !== "all") p.set("filter", chosenFilter);
    if (ndc) p.set("ndc", ndc);
    return p.size ? `/?${p}` : "/";
  }, [deferredQuery, chosenFilter]);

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
      setQuery((q) => (q.trim() === (p.get("q") ?? "") ? q : (p.get("q") ?? "")));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const results = useMemo(() => {
    const ix = indexesFor(drugs, factories);
    return searchDrugs(ix.search, deferredQuery).filter((d) => matchesFilter(d, filter, (x) => ix.withAlternative.has(x.ndc)));
  }, [drugs, factories, deferredQuery, filter]);

  const suggestions = useMemo(() => (results.length === 0 ? suggestQueries(indexesFor(drugs).search, deferredQuery) : []), [results, drugs, deferredQuery]);
  const unlinked = useMemo(() => results.filter((d) => d.factories.length === 0).length, [results]);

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

  const missingNdc = state.status === "ready" && openNdc && !openDrug ? openNdc : null;

  const open = (ndc: string) => {
    // An option picked inside the drawer replaces the product, so one Back still closes it.
    if (openDrug) replaceUrl(address(ndc));
    else pushDrawerEntry(address(ndc));
    setOpenNdc(ndc);
  };
  const close = () => void (leaveDrawerEntry() || setOpenNdc(null));

  const search = (q: string) => {
    setQuery(q);
    setLimit(PAGE);
  };

  return (
    <>
      <div className="border-b border-line bg-surface">
        <div className="shell pt-5 pb-5">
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

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-sm text-ink-2">Try</span>
            {QUICK.map((q) => (
              <button key={q} type="button" className="chip" aria-pressed={query.trim().toLowerCase() === q.toLowerCase()} onClick={() => search(q)}>
                {q}
              </button>
            ))}
          </div>
          <NdcHelpToggle onExample={search} />
          {/* Out of the way once there is something to search for, or a phone would show no results. */}
          {!query.trim() && <FindingsStrip drugs={dataOf(state)} failed={state.status === "error"} />}
        </div>
      </div>

      <section aria-label="Results" className="shell min-h-[1100px] pt-5">
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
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
                {f.label}
              </button>
            ))}
          </div>
        </div>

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
                  : "The index holds the antibiotics we could trace and a set of common generics."}{" "}
                A missing product may simply be outside it. Check for dropped leading zeros, or search by drug name.
              </p>
            </div>
            <button type="button" aria-label="Dismiss" className="btn size-9 min-h-9 shrink-0 px-0" onClick={() => setOpenNdc(null)}>
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="mt-5">
          {state.status === "loading" && (
            <>
              {!query.trim() && filter === "all" && <Skeleton className="mb-6 min-h-[27rem] !rounded-card md:min-h-[13.5rem]" />}
              <SkeletonRows label="Loading the drug index" />
            </>
          )}
          {state.status === "error" && <LoadError what="the drug index" message={state.message} onRetry={retry} />}
          {state.status === "ready" && results.length === 0 && (
            <div className="card p-6">
              <p className="font-medium">
                {query.trim() ? `Nothing matches “${query.trim()}”` : "Nothing matches"}
                {filter !== "all" && ` with the ${FILTERS.find((f) => f.id === filter)?.label.toLowerCase()} filter on`}.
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
                {fdaOnly ? "antibiotics whose FDA label names a registered site" : "the antibiotics we could trace and a set of common generics"}. A missing drug may simply be outside it.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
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
              {!query.trim() && filter === "all" && <WorkedExample drugs={drugs} onOpen={open} />}
              <p className="mb-3">
                <strong className="font-semibold">{plural(results.length, "product")}</strong> from{" "}
                {plural(summary.labelers, "labeler")}, linked to {plural(summary.sites, "factory", "factories")} in{" "}
                {plural(summary.countries, "country", "countries")}.
                {!query.trim() && filter === "all" && !fdaOnly && total !== undefined && total > drugs.length && (
                  <span className="text-ink-2"> This search covers antibiotics and common generics out of {number(total)} traced products.</span>
                )}
              </p>
              {unlinked > 0 && (
                <p className="mb-3 text-sm text-ink-2">
                  {plural(unlinked, "product")} {unlinked === 1 ? "is" : "are"} listed by FDA with no factory on record. Any maker named on the label is shown as unverified.
                </p>
              )}
              {factoryData.state.status === "error" && (
                <div className="mb-4">
                  <LoadError what="the factory records, so BSI certificate scope is not checked" message={factoryData.state.message} onRetry={factoryData.retry} />
                </div>
              )}
              <TierBar counts={summary.counts} label="Products by accountability tier" />
              <p className="mt-3 text-[13px] text-ink-2">
                New to this? <Term id="api-fdf">API and FDF</Term>, <Term id="fei">FEI</Term>, <Term id="te-codes">Orange Book codes</Term>,{" "}
                <Term id="pnec">PNEC targets</Term>, <Term id="bsi-set">reviewed BSI set</Term>
              </p>
              <div className="card mt-3 overflow-hidden">
                <div aria-hidden="true" className={`hidden gap-x-4 border-b border-line bg-canvas px-4 py-2 text-[13px] text-ink-2 md:grid ${COLUMNS}`}>
                  <span>Drug</span>
                  <span>Bottle label</span>
                  <span />
                  <span>Linked factory</span>
                  <span className="w-[218px]">Accountability</span>
                  <span>PNEC targets, ng/L</span>
                  <span />
                </div>
                <ul className="divide-y divide-line">
                  {results.slice(0, limit).map((d) => (
                    <ResultRow key={d.ndc} drug={d} factories={factories} fdaOnly={fdaOnly} onOpen={() => open(d.ndc)} />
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
            </>
          )}
        </div>
      </section>

      <DrugDrawer drug={openDrug} drugs={drugs} onSelect={(d) => open(d.ndc)} onClose={close} />
    </>
  );
}
