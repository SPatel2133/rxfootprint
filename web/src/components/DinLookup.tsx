"use client";

import { ChevronRight, Search, X } from "lucide-react";
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { useCanadaDataset } from "@/lib/canada/data";
import { normalizeDin, RESTORED_DIN_NOTE } from "@/lib/canada/din";
import { brandName, canadaPnecs, formText, ingredientList, ownerName, routeText, strengthList } from "@/lib/canada/product";
import { CANADA_FILTERS, canadaIndex, codeExplanation, matchesCanadaFilter, searchCanada, suggestCanada, type CanadaFilter } from "@/lib/canada/search";
import type { CanadaDrugRecord } from "@/lib/canada/types";
import { dataOf, useDataset } from "@/lib/data";
import { leaveDrawerEntry, pushDrawerEntry, replaceUrl } from "@/lib/drawerHistory";
import { date, number, plural } from "@/lib/format";
import type { Pnec } from "@/lib/types";
import { CanadaDrugDrawer, CriticalBadge } from "./CanadaDrugDrawer";
import { LoadError, SkeletonRows } from "./ui";

const QUICK = ["Ceftriaxone 1 g", "02292270", "Clavulin", "Vancomycin 500 mg", "Pip-tazo 4.5 g"];
const PAGE = 25;
const COLUMNS = "md:grid-cols-[minmax(0,1.5fr)_minmax(0,1.1fr)_minmax(0,1fr)_150px_16px]";
const NONE: CanadaDrugRecord[] = [];

function Pnecs({ drug, table }: { drug: CanadaDrugRecord; table: Pnec[] | null }) {
  if (drug.pnec_keys.length === 0) return <span className="text-ink-2">Not listed</span>;
  const items = canadaPnecs(drug, table);
  const low = (values: (number | null)[]) => {
    const known = values.filter((v): v is number => v !== null);
    return known.length > 0 ? number(Math.min(...known)) : "none";
  };
  if (items.length === 0) return <span className="text-ink-2">Loading…</span>;
  return (
    <>
      <span className="text-ink-2 md:hidden">PNEC targets, ng/L</span>
      <span className="flex max-w-40 justify-between gap-3">
        <span className="text-ink-2">WHO lowest</span> {low(items.flatMap((p) => [p.who_pnec_res_ng_l, p.who_pnec_eco_ng_l]))}
      </span>
      <span className="flex max-w-40 justify-between gap-3">
        <span className="text-ink-2">AMRIA lowest</span> {low(items.flatMap((p) => [p.amria_pnec_mic_ng_l, p.amria_pnec_env_ng_l]))}
      </span>
    </>
  );
}

function DinRow({ drug: d, table, onOpen }: { drug: CanadaDrugRecord; table: Pnec[] | null; onOpen: () => void }) {
  return (
    <li>
      <button type="button" onClick={onOpen} className={`grid w-full items-start gap-x-4 gap-y-2.5 px-4 py-3.5 text-left hover:bg-canvas focus-visible:-outline-offset-2 md:items-center ${COLUMNS}`}>
        <span className="min-w-0 break-words">
          <span className="block font-semibold">{brandName(d)}</span>
          <span className="block text-sm text-ink-2">
            <span className="inline-block first-letter:uppercase">{ingredientList(d)}</span> {strengthList(d)}
          </span>
          <span className="block font-mono text-[13px] text-ink-2">DIN {d.din}</span>
        </span>
        <span className="min-w-0 text-sm">
          <span className="text-ink-2 md:sr-only">DIN owner: </span>
          {ownerName(d)}
        </span>
        <span className="min-w-0 text-sm">
          <span className="block first-letter:uppercase">{formText(d)}</span>
          <span className="block text-ink-2 first-letter:uppercase">{routeText(d)}</span>
          {d.critical_vulnerable && (
            <span className="mt-1 block">
              <CriticalBadge />
            </span>
          )}
        </span>
        <span className="text-[13px]">
          <Pnecs drug={d} table={table} />
        </span>
        <ChevronRight className="hidden size-4 text-ink-2 md:block" aria-hidden="true" />
      </button>
    </li>
  );
}

/** What each number is, and how to search without one. */
function NumberHelp({ onExample }: { onExample: (query: string) => void }) {
  const kinds: [string, string][] = [
    ["DIN", "Drug Identification Number. Eight digits, issued by Health Canada for one product, strength and form. Spreadsheets often drop its leading zeros, and we put them back: 2292270 finds 02292270."],
    ["NPN or DIN-HM", "Eight digits that start with 80, for natural health and homeopathic products. They are not in this index."],
    ["PIN", "Product Identification Number. A drug plan makes it up to process claims, and it often starts with 09. Health Canada does not issue it."],
  ];
  return (
    <div className="grid gap-x-10 gap-y-4 text-sm md:grid-cols-2">
      <dl className="space-y-2">
        {kinds.map(([term, text]) => (
          <div key={term}>
            <dt className="font-semibold">{term}</dt>
            <dd className="text-ink-2">{text}</dd>
          </div>
        ))}
      </dl>
      <div>
        <p className="font-semibold">Search by ingredient and strength</p>
        <p className="mt-1 text-ink-2">Type the ingredient or brand, then the strength, form or DIN owner if you know them. For example:</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {["cefazolin 1 g", "amoxicillin 500 mg capsule", "meropenem fresenius"].map((q) => (
            <button key={q} type="button" className="chip" onClick={() => onExample(q)}>
              {q}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const readAddress = () => {
  const p = new URLSearchParams(window.location.search);
  // Another tab is open, and a drawer inside a hidden one would lock the page.
  const panel = document.getElementById(window.location.hash.slice(1))?.closest("[role=tabpanel]");
  const elsewhere = Boolean(panel && !panel.querySelector("#din-lookup"));
  return { q: p.get("q") ?? "", filter: CANADA_FILTERS.find((f) => f.id === p.get("filter"))?.id ?? "all", din: elsewhere ? null : p.get("din") } as const;
};

export function DinLookup() {
  const { state, retry } = useCanadaDataset("drugs");
  const meta = dataOf(useCanadaDataset("meta").state);
  const table = dataOf(useDataset("pnec_table").state);
  const drugs = dataOf(state) ?? NONE;

  // The first render matches the prerendered page. The address is read right after it.
  const [started, setStarted] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<CanadaFilter>("all");
  const [openDin, setOpenDin] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const deferred = useDeferredValue(query);

  useEffect(() => {
    const read = () => {
      const a = readAddress();
      setQuery((q) => (q.trim() === a.q ? q : a.q));
      setFilter(a.filter);
      setOpenDin(a.din);
      setStarted(true);
    };
    read();
    const onPop = () => window.location.pathname === "/canada" && read();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const address = useCallback((din: string | null) => {
    const p = new URLSearchParams();
    if (deferred.trim()) p.set("q", deferred.trim());
    if (filter !== "all") p.set("filter", filter);
    if (din) p.set("din", din);
    return `/canada${p.size ? `?${p}` : ""}${window.location.hash}`;
  }, [deferred, filter]);

  useEffect(() => {
    if (!started) return;
    const url = address(openDin);
    if (url !== `/canada${window.location.search}${window.location.hash}`) replaceUrl(url);
  }, [started, address, openDin]);

  const index = useMemo(() => canadaIndex(drugs), [drugs]);
  const found = useMemo(() => searchCanada(index, deferred), [index, deferred]);
  const results = useMemo(() => found.drugs.filter((d) => matchesCanadaFilter(d, filter)), [found, filter]);
  const suggestions = useMemo(() => (state.status === "ready" && found.drugs.length === 0 ? suggestCanada(index, deferred) : []), [state.status, found, index, deferred]);
  const owners = useMemo(() => new Set(results.map(ownerName)).size, [results]);

  const reading = useMemo(() => (openDin ? normalizeDin(openDin, index.byDin) : null), [openDin, index]);
  const openDrug = reading?.kind === "din" ? (index.byDin.get(reading.din) ?? null) : null;
  const missing = state.status === "ready" && openDin && !openDrug ? openDin.slice(0, 40) : null;

  const search = (q: string) => {
    setQuery(q);
    setLimit(PAGE);
  };
  const open = (din: string) => {
    pushDrawerEntry(address(din));
    setOpenDin(din);
  };
  const close = () => void (leaveDrawerEntry() || setOpenDin(null));
  const restored = found.reading?.kind === "din" && found.reading.restoredLeadingZeros ? found.reading.din : null;
  const explanation = found.drugs.length === 0 ? codeExplanation(found.reading) : null;

  return (
    <section id="din-lookup" aria-label="DIN lookup" className="shell scroll-mt-28">
      <form role="search" className="relative" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor="din-q" className="sr-only">
          Search by DIN, brand, active ingredient, strength, form, route or DIN owner
        </label>
        <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-ink-2" aria-hidden="true" />
        <input
          id="din-q"
          type="text"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => search(e.target.value)}
          placeholder="DIN, brand, ingredient or DIN owner"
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
      <details className="mt-2">
        <summary className="inline-flex min-h-9 items-center text-sm font-medium underline decoration-zinc-400 underline-offset-[3px] hover:decoration-ink">DIN, NPN or PIN?</summary>
        <div className="mt-2 rounded-card border border-line bg-surface p-4">
          <NumberHelp onExample={search} />
        </div>
      </details>

      <div className="mt-5 min-h-[1000px]" data-results="">
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <div role="group" aria-label="Filter DINs" className="flex gap-2 py-0.5 sm:flex-wrap">
            {CANADA_FILTERS.map((f) => (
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
        <p role="status" aria-live="polite" className="sr-only">
          {state.status !== "ready" ? "" : results.length === 0 ? "No results" : plural(results.length, "result")}
        </p>

        {missing && (
          <div role="status" className="mt-5 flex items-start justify-between gap-4 rounded-card border border-line-strong bg-surface p-4">
            <div className="min-w-0 text-sm">
              <p className="text-base font-medium">
                Not in this index: <span className="font-mono text-sm break-all">{missing}</span>
              </p>
              <p className="mt-1 max-w-[70ch] text-ink-2">{codeExplanation(reading)}</p>
            </div>
            <button type="button" aria-label="Dismiss" className="btn size-9 min-h-9 shrink-0 px-0" onClick={() => setOpenDin(null)}>
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="mt-5">
          {state.status === "loading" && <SkeletonRows label="Loading the Canadian DIN index" />}
          {state.status === "error" && <LoadError what="the Canadian DIN index" message={state.message} onRetry={retry} />}
          {state.status === "ready" && results.length === 0 && (
            <div className="card p-6">
              <p className="font-medium">
                {query.trim() ? `Nothing matches “${query.trim()}”` : "Nothing matches"}
                {filter !== "all" && ` with the ${CANADA_FILTERS.find((f) => f.id === filter)!.label} filter on`}.
              </p>
              {explanation && <p className="mt-2 max-w-[70ch] text-sm">{explanation}</p>}
              {suggestions.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                  See
                  {suggestions.map((s) => (
                    <button key={s} type="button" className="chip" onClick={() => search(s)}>
                      {s}
                    </button>
                  ))}
                </div>
              )}
              <p className="mt-3 max-w-[70ch] text-sm text-ink-2">
                This index holds {number(drugs.length)} marketed human antibiotic DINs. A missing product may simply be another kind of drug.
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
                <NumberHelp onExample={search} />
              </div>
            </div>
          )}
          {results.length > 0 && (
            <>
              {restored && (
                <p className="mb-3 rounded-md border border-line bg-surface p-3 text-sm">
                  {RESTORED_DIN_NOTE}. Read as DIN <span className="font-mono">{restored}</span>.
                </p>
              )}
              <p className="mb-3">
                <strong className="font-semibold">{plural(results.length, "antibiotic DIN")}</strong> from {plural(owners, "DIN owner")}. Canada publishes the factory for none of them.
                {meta && <span className="text-ink-2"> Drug Product Database extract of {date(meta.dpd_extract_date)}.</span>}
              </p>
              <div className="card overflow-hidden">
                <div aria-hidden="true" className={`hidden gap-x-4 border-b border-line bg-canvas px-4 py-2 text-[13px] text-ink-2 md:grid ${COLUMNS}`}>
                  <span>Product</span>
                  <span>DIN owner</span>
                  <span>Form and route</span>
                  <span>PNEC targets, ng/L</span>
                  <span />
                </div>
                <ul className="divide-y divide-line">
                  {results.slice(0, limit).map((d) => (
                    <DinRow key={d.din} drug={d} table={table} onOpen={() => open(d.din)} />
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
      </div>
      <CanadaDrugDrawer drug={openDrug} onClose={close} />
    </section>
  );
}
