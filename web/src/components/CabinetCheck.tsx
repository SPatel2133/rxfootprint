"use client";

import { X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cabinetPath, MAX_CABINET_ITEMS, readCabinetLink, serializeCabinetParam, storeCabinet, storedCabinet, summarizeCabinet, withProduct, type CabinetEntry } from "@/lib/cabinet";
import { linkedPlacesForFeis } from "@/lib/communities";
import { dataOf, useDataset, useFullCatalog } from "@/lib/data";
import { leaveDrawerEntry, onDrawerEntry, pushDrawerEntry, replaceUrl } from "@/lib/drawerHistory";
import { plural } from "@/lib/format";
import { indexesFor } from "@/lib/indexes";
import { ndcKeys } from "@/lib/ndc";
import type { Drug } from "@/lib/types";
import { CabinetPicker } from "./CabinetPicker";
import { CabinetSummary } from "./CabinetSummary";
import { DrugDrawer } from "./DrugDrawer";
import { LoadError, SkeletonRows } from "./ui";

const NO_DRUGS: Drug[] = [];
const keyOf = (ndc: string) => ndcKeys(ndc)[0] ?? ndc;
/** What the address lists, or else what this tab remembers. `url` is where that list belongs. */
function readAddress() {
  const remembered = storedCabinet();
  const { pathname, search, hash } = window.location;
  const old = new URLSearchParams(search).get("items"); // links made before the list moved behind the hash
  const listed = new URLSearchParams(hash.slice(1)).get("items") ?? old ?? remembered ?? "";
  return { remembered, listed, url: pathname + (listed && `#items=${listed}`), moved: old !== null || (listed !== "" && !hash) };
}

/**
 * The part of the address after the hash holds the cabinet, and a browser never
 * sends that part to a server. This tab also remembers the cabinet it built, so
 * the menu and "Add to cabinet" lead back to it. A list that differs from the
 * remembered one came from somebody's link.
 */
export function CabinetCheck() {
  const address = useSearchParams();
  const [param, setParam] = useState("");
  const [own, setOwn] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const { entries, unrecognized, overflow } = useMemo(() => readCabinetLink(param), [param]);
  const items = useMemo(() => entries.map((e) => e.ndc), [entries]);
  const shared = entries.length > 0 && serializeCabinetParam(entries) !== own;
  /** What the reader typed to find each product. It stays on this screen, and is never part of the link. */
  const [queries, setQueries] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Drug | null>(null);
  const [said, setSaid] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);

  const { baseState, everydayState, factoriesState, drugs, factories } = useFullCatalog();
  const files = [
    { what: "the drug index", ...baseState },
    { what: "the everyday drug catalog", ...everydayState },
    { what: "the factory records", ...factoriesState },
  ];
  const failed = files.filter((f) => f.state.status === "error");
  /** Every product and site is here. Until then a product that is missing may still come, and a count may still change. */
  const complete = files.every((f) => f.state.status === "ready");

  // Read before the first paint, so a shared list never flashes as an empty cabinet. Next.js changes
  // the address without a hashchange event, but then it hands out a new `address`.
  useLayoutEffect(() => {
    const read = () => {
      const { remembered, listed } = readAddress();
      setOwn((known) => remembered ?? known);
      setParam(listed);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [address]);
  useEffect(() => {
    const { url, moved } = readAddress();
    if (moved) replaceUrl(url);
  }, [address]);
  useEffect(() => {
    const onPop = () => !onDrawerEntry() && setOpen(null);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const byNdc = useMemo(() => (drugs && items.length > 0 ? indexesFor(drugs, factories).byNdc : null), [drugs, factories, items]);
  const chosen = useMemo(() => [...new Set(items.flatMap((ndc) => byNdc?.get(keyOf(ndc)) ?? []))], [items, byNdc]);
  const absent = items.filter((ndc) => !byNdc?.has(keyOf(ndc)));
  const summary = useMemo(() => {
    const examples = new Set(entries.filter((e) => e.example).map((e) => byNdc?.get(keyOf(e.ndc))?.ndc ?? e.ndc));
    return summarizeCabinet(chosen, factories, { queries, examples });
  }, [chosen, factories, queries, entries, byNdc]);

  // Context only. The counts, the charts and the card never wait for these two files, and an error in them stays quiet.
  const hotspots = dataOf(useDataset("hotspots").state);
  const communities = dataOf(useDataset("communities").state);
  const places = useMemo(
    () => (complete ? linkedPlacesForFeis(summary.uniqueFeis, factories, hotspots, communities, new Set(summary.unconfirmedFeis)).communities : []),
    [complete, summary, factories, hotspots, communities],
  );

  // Read from the address itself, so two quick presses never work from the same old list.
  const write = (change: (entries: CabinetEntry[]) => CabinetEntry[]) => {
    const next = change(readCabinetLink(readAddress().listed).entries);
    storeCabinet(next);
    replaceUrl(cabinetPath(next));
    setParam(serializeCabinetParam(next));
    setOwn(serializeCabinetParam(next));
  };
  // The control that was pressed is gone afterwards, so the focus goes to the cabinet it changed.
  const showCabinet = () => requestAnimationFrame(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "nearest" });
  });
  const add = (d: Drug, { query = "", example = false } = {}) => {
    setQueries((all) => ({ ...all, [d.ndc]: query }));
    write((all) => (example ? [...all, { ndc: d.ndc, example }] : withProduct(all, d.ndc)));
    setSaid(`Added ${d.generic_name}, ${d.labeler}.`);
    showCabinet();
  };
  const remove = (ndc: string) => {
    write((all) => all.filter((x) => keyOf(x.ndc) !== keyOf(ndc)));
    setSaid(`Removed ${ndc}.`);
    showCabinet();
  };
  const clear = () => {
    write(() => []);
    setSaid("Removed every product.");
    showCabinet();
  };
  const startOwn = () => {
    write(() => []);
    setSaid("This is now your own cabinet. It is empty.");
    document.getElementById("q")?.focus();
  };
  const openDrug = (d: Drug) => {
    if (!onDrawerEntry()) pushDrawerEntry();
    setOpen(d);
  };

  return (
    <>
      <CabinetPicker
        drugs={drugs ?? NO_DRUGS}
        factories={factories}
        complete={complete}
        failed={failed.length > 0}
        chosen={items.map(keyOf)}
        onAdd={add}
      />
      <div className="shell min-h-[700px] pt-6">
        <p role="status" className="sr-only">{said}</p>
        {failed.length > 0 && (
          <div data-everyday-error className="mb-6">
            {/* One press asks again for every file that failed. */}
            <LoadError what={failed.map((f) => f.what).join(" or ")} message={failed.map((f) => f.state.status === "error" && f.state.message).join("; ")} onRetry={() => failed.forEach((f) => f.retry())} />
            <p className="mt-2 text-sm">The search and your cabinet are incomplete until this loads. A medicine that is missing here may be in the part that did not load.</p>
          </div>
        )}
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 ref={heading} tabIndex={-1} className="text-[26px] outline-none">
            {shared ? "Shared medicine cabinet" : "Your cabinet"} <span className="font-sans text-[15px] tracking-normal text-ink-2">{items.length} of {MAX_CABINET_ITEMS} products</span>
          </h2>
          {items.length > 0 && !shared && <button type="button" className="link min-h-8 text-sm font-medium" onClick={clear}>Remove all</button>}
        </div>
        {shared && (
          <div data-shared-cabinet className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-card border border-ink bg-surface p-4">
            <p className="max-w-[60ch] text-sm">This list came from a link. If you add or remove a product, it becomes your cabinet in this tab.</p>
            <button type="button" className="btn btn-primary" onClick={startOwn}>Check your own medicines</button>
          </div>
        )}
        {unrecognized + overflow > 0 && dismissed !== param && (
          <div role="status" data-unusable className="mt-3 flex items-start justify-between gap-3 rounded-card border border-line-strong bg-surface px-4 py-2 text-sm">
            <p className="py-1.5">
              {unrecognized > 0 && "Ignored unrecognized product code(s) in the link. "}
              {overflow > 0 && `Left out ${plural(overflow, "product")}, because a cabinet holds up to ${MAX_CABINET_ITEMS}.`}
            </p>
            <button type="button" aria-label="Dismiss" className="btn size-9 min-h-9 shrink-0 px-0" onClick={() => setDismissed(param)}>
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}
        {absent.length > 0 && (complete || failed.length > 0) && (
          <ul data-absent className="mt-3 divide-y divide-line rounded-card border border-line-strong bg-surface">
            {absent.map((ndc) => (
              <li key={ndc} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                <span>
                  <span className="font-mono">{ndc}</span>: {complete ? "not in this index. It may be over the counter, or outside the products we cover." : "not checked, because a file did not load."}
                </span>
                <button type="button" aria-label={`Remove ${ndc}`} className="btn min-h-9 px-3" onClick={() => remove(ndc)}>Remove</button>
              </li>
            ))}
          </ul>
        )}
        {absent.length > 0 && !complete && failed.length === 0 && (
          <div data-still-loading className="mt-3">
            <p className="mb-3 text-sm font-medium">Still loading everyday drugs…</p>
            <SkeletonRows rows={absent.length} label="Loading the products in this cabinet" />
          </div>
        )}
        <CabinetSummary
          summary={summary}
          places={places}
          shared={shared}
          drugs={chosen}
          complete={complete}
          failed={failed.length > 0}
          empty={items.length === 0}
          onOpen={openDrug}
          onRemove={remove}
        />
      </div>
      <DrugDrawer
        drug={open} drugs={drugs ?? NO_DRUGS} onSelect={openDrug} onClose={() => void (leaveDrawerEntry() || setOpen(null))}
        cabinet={{ holds: (ndc) => items.some((x) => keyOf(x) === keyOf(ndc)), full: items.length >= MAX_CABINET_ITEMS, add }}
      />
    </>
  );
}
