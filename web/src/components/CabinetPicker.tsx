"use client";

import { Search, X } from "lucide-react";
import { useDeferredValue, useMemo, useRef, useState } from "react";
import { brandBreakdown, brandMatchRelation, brandMatchTag, brandSummary, drugBrandHint, ingredientText, matchedBrandQuery, NO_SWITCH_NOTE, ownBrandName, routeText, type BrandMatch } from "@/lib/brands";
import { displayStrength } from "@/lib/brandTerms";
import { CABINET_PRESETS, exampleListing, MAX_CABINET_ITEMS } from "@/lib/cabinet";
import { number, plural } from "@/lib/format";
import { indexesFor } from "@/lib/indexes";
import { ndcKeys } from "@/lib/ndc";
import { MANY_LABELERS, searchDrugs, suggestQueries, topLabelers } from "@/lib/search";
import { PHARMACY_NOTE, pharmacyIn } from "@/lib/searchHelp";
import { isLinked } from "@/lib/tiers";
import type { Drug, FactoryMap } from "@/lib/types";
import { SearchScope } from "./SearchScope";
import { SkeletonRows } from "./ui";

const PAGE = 6;

/** One bottle: what it is, whose name is on it, and what the search has to do with it. */
function Listing({ drug: d, brand }: { drug: Drug; brand: BrandMatch | null }) {
  const own = ownBrandName(d);
  const related = brand ? null : drugBrandHint(d);
  return (
    <span className="min-w-0 text-sm">
      <span className="block font-semibold first-letter:uppercase">{d.generic_name}</span>
      {own && <span className="block">Sold as {own}</span>}
      <span className="block">
        {[displayStrength(d.strength), d.dosage_form?.toLowerCase()].filter(Boolean).join(" ")}
        <span className="font-medium"> · {routeText(d.route)}</span>
      </span>
      <span className="block text-ink-2">{d.labeler} · <span className="font-mono text-[13px]">{d.ndc}</span></span>
      <span className="block text-[13px] text-ink-2">{d.factories.length > 0 ? plural(new Set(d.factories.map((f) => f.fei)).size, "linked site") : "No factory on record"}</span>
      {brand && <span data-brand-tag className="mt-1 inline-block rounded-card border border-line-strong px-1.5 text-[12.5px] leading-5">{brandMatchTag(d, brand)}</span>}
      {related && <span data-brand-hint className="block text-[13px] text-ink-2">{related}</span>}
    </span>
  );
}

export function CabinetPicker({ drugs, factories, complete, failed, chosen, onAdd }: {
  drugs: Drug[];
  factories: FactoryMap | null;
  /** Every product is here, so an empty list is an answer. */
  complete: boolean;
  failed: boolean;
  /** Product keys already in the cabinet. */
  chosen: string[];
  onAdd: (drug: Drug, how: { query: string; example: boolean }) => void;
}) {
  const [query, setQuery] = useState("");
  const [labeler, setLabeler] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const box = useRef<HTMLInputElement>(null);
  const asked = useDeferredValue(query).trim();

  const entries = useMemo(() => (asked && drugs.length > 0 ? indexesFor(drugs, factories).search : null), [asked, drugs, factories]);
  const hits = useMemo(() => (entries ? searchDrugs(entries, asked) : []), [entries, asked]);
  const brand = useMemo(() => matchedBrandQuery(asked), [asked]);
  const preset = CABINET_PRESETS.find((p) => p.query.toLowerCase() === asked.toLowerCase()) ?? null;
  const example = useMemo(() => (preset && complete ? exampleListing(hits, preset) : null), [preset, complete, hits]);
  const linkedHits = useMemo(() => (example ? hits.filter(isLinked).length : 0), [example, hits]);
  const bridge = useMemo(() => (brand && complete && hits.length > 0 ? brandSummary(brandBreakdown(hits, brand), brand) : null), [brand, complete, hits]);
  const labelers = useMemo(() => (new Set(hits.map((d) => d.labeler)).size > MANY_LABELERS ? topLabelers(hits) : []), [hits]);
  const results = labeler === null ? hits : hits.filter((d) => d.labeler === labeler);
  const nothing = complete && asked !== "" && hits.length === 0;
  const suggestions = useMemo(() => (nothing && entries ? suggestQueries(entries, asked) : []), [nothing, entries, asked]);
  /** For a brand that found nothing: its ingredient, where we list that, and whether we hold the brand at another strength. */
  const ingredient = brand && nothing && entries && searchDrugs(entries, ingredientText(brand)).length > 0 ? ingredientText(brand) : null;
  const heldBrand = Boolean(brand && nothing && entries && searchDrugs(entries, brand.key).some((d) => brandMatchRelation(d, brand) === "exact_brand"));
  const loading = asked !== "" && !complete && !failed;
  const full = chosen.length >= MAX_CABINET_ITEMS;

  const search = (q: string) => {
    setQuery(q);
    setLabeler(null);
    setLimit(PAGE);
  };
  const add = (d: Drug, isExample: boolean) => {
    onAdd(d, { query: asked, example: isExample });
    search("");
  };
  const addButton = (d: Drug, isExample: boolean) => {
    const has = chosen.includes(ndcKeys(d.ndc)[0] ?? d.ndc);
    return (
      <button type="button" disabled={full || has} onClick={() => add(d, isExample)} className={`btn shrink-0 ${isExample ? "btn-primary" : ""}`}>
        {has ? "In your cabinet" : isExample ? "Add example listing" : <>Add<span className="sr-only"> {d.generic_name}, {d.labeler}, {d.ndc}</span></>}
      </button>
    );
  };

  const spoken = !asked ? ""
    : loading ? (hits.length > 0 ? `${plural(hits.length, "result")} so far. Still loading everyday drugs…` : "Still loading everyday drugs…")
      : failed ? `This search is incomplete, because a file did not load.${hits.length > 0 ? ` ${plural(hits.length, "result")} among the products that did.` : ""}`
        : hits.length === 0 ? `No results for ${asked}`
          : `${plural(results.length, "result")}.${bridge ? ` ${bridge.lead} ${bridge.rest} ${bridge.otc ?? ""} ${NO_SWITCH_NOTE}` : ""}`;

  return (
    <div className="border-b border-line bg-surface">
      <div className="shell pt-4 pb-4">
        <form role="search" className="relative" onSubmit={(e) => e.preventDefault()}>
          <label htmlFor="q" className="sr-only">Find a medicine by brand, generic name, NDC or company</label>
          <Search className="pointer-events-none absolute top-1/2 left-0 size-5 -translate-y-1/2 text-ink-2" aria-hidden="true" />
          <input
            ref={box} id="q" type="text" autoComplete="off" spellCheck={false} value={query} onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && search("")}
            placeholder="Brand, generic name or NDC on your bottle"
            className="h-13 w-full rounded-none border-b-2 border-ink bg-transparent pr-12 pl-8 text-base text-ellipsis placeholder:text-ink-2 focus-visible:border-press focus-visible:bg-canvas focus-visible:outline-none sm:text-[17px]"
          />
          {query && (
            <button type="button" aria-label="Clear search" onClick={() => { search(""); box.current?.focus(); }} className="absolute top-1/2 right-2 grid size-9 -translate-y-1/2 place-items-center rounded-card text-ink-2 hover:text-ink">
              <X className="size-4" aria-hidden="true" />
            </button>
          )}
        </form>
        <SearchScope />
        <div className="mt-3 rounded-card bg-canvas p-3">
          <div role="group" aria-label="Quick add" className="-mx-3 flex gap-2 overflow-x-auto px-3 py-0.5 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
            {CABINET_PRESETS.map((p) => (
              <button key={p.id} type="button" className="chip shrink-0" aria-pressed={preset?.id === p.id} onClick={() => search(preset?.id === p.id ? "" : p.query)}>{p.label}</button>
            ))}
          </div>
        </div>
        <p role="status" data-picker-status className="sr-only">{spoken}</p>

        {asked && (
          <section aria-label="Matching products" data-picker className="mt-4 border-t border-line pt-4">
            {full && <p className="mb-3 text-sm font-medium">Your cabinet is full. Remove a product to add another.</p>}
            {preset && <p className="mb-3 text-sm text-ink-2">{preset.note}</p>}
            {brand && !complete && (
              <p data-brand-partial className="mb-3 text-sm">
                {failed ? `We cannot say how these products relate to ${brand.brand} until every file loads.` : "Loading the rest of the everyday catalog…"} <strong className="font-semibold">{NO_SWITCH_NOTE}</strong>
              </p>
            )}
            {bridge && (
              <div data-brand-bridge className="mb-3 rounded-card border border-line-strong bg-surface px-3 py-2 text-[13px] sm:px-4 sm:text-sm">
                <p><strong className="font-semibold">{bridge.lead}</strong> {bridge.rest} {bridge.otc}</p>
                <p className="mt-1 font-semibold">{NO_SWITCH_NOTE}</p>
              </div>
            )}
            {example && (
              <div data-example className="mb-3 flex flex-col items-start justify-between gap-3 rounded-card border border-ink bg-canvas p-3 sm:flex-row sm:items-center sm:p-4">
                <div className="min-w-0">
                  <p className="mb-2 text-sm font-medium">Example prescription listing. Pick your bottle’s company to match yours.</p>
                  <Listing drug={example} brand={brand} />
                  {example.medicaid_rx_2025 != null && <p className="mt-1 text-[13px] text-ink-2">The most prescribed plain listing here in 2025 US Medicaid data.</p>}
                  {!isLinked(example) && (
                    <p data-example-unlinked className="mt-1 max-w-[65ch] text-sm font-medium">
                      {linkedHits > 0
                        ? `ProPublica’s file links no factory to this listing. It does link ${number(linkedHits)} of these ${number(hits.length)} products. Pick your bottle’s company below.`
                        : "ProPublica’s file covers generics, and links no factory to this product."}
                    </p>
                  )}
                </div>
                {addButton(example, true)}
              </div>
            )}
            {labelers.length > 0 && (
              <div className="mb-3">
                <p id="labeler-prompt" className="text-sm font-medium">Which company is on your label?</p>
                <div role="group" aria-labelledby="labeler-prompt" className="mt-1 flex items-center gap-2 overflow-x-auto py-0.5 [scrollbar-width:none] sm:flex-wrap">
                  {labelers.map((l) => (
                    <button key={l.labeler} type="button" className="chip shrink-0" aria-pressed={labeler === l.labeler} onClick={() => { setLabeler(labeler === l.labeler ? null : l.labeler); setLimit(PAGE); }}>
                      {l.labeler} ({number(l.count)})
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-[13px] text-ink-2">Not here? Add its name to your search.</p>
              </div>
            )}
            {results.length > 0 && (
              <>
                <p className="mb-2 text-sm text-ink-2"><strong className="font-semibold text-ink">{plural(results.length, "product")}{!complete && " so far"}</strong>. Match your bottle’s strength, form and company.</p>
                <ul className="card divide-y divide-line">
                  {results.slice(0, limit).map((d) => (
                    <li key={d.ndc} className="flex items-center justify-between gap-3 px-3 py-3 sm:px-4">
                      <Listing drug={d} brand={brand} />
                      {addButton(d, false)}
                    </li>
                  ))}
                </ul>
                {results.length > limit && (
                  <div className="mt-3 flex items-center gap-3 text-sm text-ink-2">
                    <button type="button" className="btn" onClick={() => setLimit((n) => n + PAGE * 3)}>Show more</button>
                    Showing {number(limit)} of {number(results.length)}
                  </div>
                )}
              </>
            )}
            {loading && (
              <div data-still-loading className={results.length > 0 ? "mt-3" : ""}>
                <p className="text-sm font-medium">Still loading everyday drugs…</p>
                {results.length === 0 && <div className="mt-3"><SkeletonRows rows={3} label="Still loading everyday drugs" /></div>}
              </div>
            )}
            {failed && results.length === 0 && <p className="text-sm font-medium">This search is incomplete, because a file did not load. Use “Try again” below.</p>}
            {nothing && (
              <div data-no-match className="text-sm">
                <p className="font-medium">Nothing matches “{asked}”.</p>
                {pharmacyIn(asked) && <p className="mt-2 max-w-[65ch]">{PHARMACY_NOTE}</p>}
                {brand && (
                  <p data-brand-missing className="mt-2 max-w-[65ch]">
                    {brand.brand} is a brand name for {ingredientText(brand)}. {brand.otcCommon && !heldBrand ? `${brand.brand} is sold over the counter, which this index doesn’t cover.` : "No product here matches your whole search."}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2 empty:hidden">
                  {ingredient && <button type="button" className="btn" onClick={() => search(ingredient)}>Search prescription {ingredient} listings</button>}
                  {(!brand || heldBrand) && suggestions.map((s) => <button key={s.query} type="button" className="chip" onClick={() => search(s.query)}>{s.query}</button>)}
                </div>
                <p className="mt-3 max-w-[65ch] text-ink-2">The index holds {plural(drugs.length, "prescription product")}. A missing medicine may simply be outside it.</p>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
