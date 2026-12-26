"use client";

import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { GLOSSARY, glossaryAnchor } from "@/lib/glossary";
import { Source } from "./ui";

export function Glossary() {
  const [query, setQuery] = useState("");
  const [current, setCurrent] = useState<string | null>(null);

  // Next.js changes the address without a page load, so :target alone would miss links from other pages.
  useEffect(() => {
    const read = () => {
      const hash = window.location.hash.slice(1);
      if (!GLOSSARY.some((e) => glossaryAnchor(e.id) === hash)) return setCurrent(null);
      setQuery(""); // the entry must be on the page before it can be scrolled to
      setCurrent(hash);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  useEffect(() => {
    if (current) document.getElementById(current)?.scrollIntoView();
  }, [current]);

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = GLOSSARY.filter((e) => words.every((w) => `${e.term} ${e.full ?? ""} ${e.definition} ${e.here}`.toLowerCase().includes(w)));
  return (
    <section id="glossary" className="shell mt-16 scroll-mt-28">
      <h2 className="text-[26px] font-semibold sm:text-3xl">Glossary</h2>
      <p className="mt-3 max-w-[70ch] text-ink-2 sm:text-base">
        The regulatory and resistance terms used on this site, and how each one can mislead. Underlined labels on other pages
        link here.
      </p>
      <div className="relative mt-5 max-w-80">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-2" aria-hidden="true" />
        <input className="field pl-9" type="text" aria-label="Find a term" placeholder="Find a term" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <p role="status" className={shown.length === 0 ? "mt-4 text-sm text-ink-2" : "sr-only"}>
        {shown.length === 0 ? "No term matches. Try a shorter word." : words.length > 0 ? `${shown.length} of ${GLOSSARY.length} terms` : ""}
      </p>
      <dl className="mt-4 divide-y divide-line border-y border-line">
        {shown.map((e) => {
          const anchor = glossaryAnchor(e.id);
          return (
            <div
              key={e.id}
              id={anchor}
              className={`grid scroll-mt-28 gap-x-8 gap-y-1.5 py-5 md:grid-cols-[260px_minmax(0,1fr)] ${current === anchor ? "-mx-4 bg-surface px-4 outline-2 outline-ink" : ""}`}
            >
              <dt>
                <a href={`#${anchor}`} className="inline-flex min-h-8 items-center font-semibold hover:underline">
                  {e.term}
                </a>
                {e.full && <span className="mt-0.5 block text-sm text-ink-2">{e.full}</span>}
              </dt>
              <dd className="max-w-[72ch] space-y-1.5">
                <p>{e.definition}</p>
                <p className="text-ink-2">
                  <span className="font-medium text-ink">On this site: </span>
                  {e.here}
                </p>
                {e.source && (
                  <p className="text-sm">
                    <Source href={e.source.url}>{e.source.label}</Source>
                  </p>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
