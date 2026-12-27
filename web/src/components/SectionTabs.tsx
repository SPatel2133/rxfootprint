"use client";

import { useEffect, useRef, useState } from "react";
import { replaceUrl } from "@/lib/drawerHistory";

export interface SectionTab {
  id: string;
  label: string;
  /** Anchors inside the panel, for its own menu. The first one becomes the address when the tab is picked. */
  sections: readonly (readonly [id: string, label: string])[];
  content: React.ReactNode;
}

/**
 * Three panels in place of one very long page. All of them stay in the HTML, so
 * a link to any anchor still works: the tab that holds it opens first.
 */
export function SectionTabs({ tabs, label = "Hotspots and methods" }: { tabs: SectionTab[]; label?: string }) {
  const [active, setActive] = useState(tabs[0]!.id);
  const [target, setTarget] = useState<{ hash: string } | null>(null);
  const top = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const read = () => {
      const hash = decodeURIComponent(window.location.hash.slice(1));
      if (!hash) return;
      // A study region has no element until its data loads, so an unknown anchor belongs to the first tab.
      const panel = document.getElementById(hash)?.closest<HTMLElement>("[role=tabpanel]")?.dataset.tab;
      setActive(panel ?? tabs[0]!.id);
      setTarget({ hash });
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [tabs]);

  // Runs after the panel is on screen, which is when its anchors have a place to scroll to.
  useEffect(() => {
    if (target) document.getElementById(target.hash)?.scrollIntoView();
  }, [target]);

  const pick = (tab: SectionTab) => {
    setActive(tab.id);
    replaceUrl(`#${tab.sections[0]![0]}`);
    if (top.current && top.current.getBoundingClientRect().top < 0) top.current.scrollIntoView();
  };
  const move = (e: React.KeyboardEvent) => {
    const at = tabs.findIndex((t) => t.id === active);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length]!;
    pick(next);
    document.getElementById(`tab-${next.id}`)?.focus();
  };

  return (
    <>
      <div ref={top} />
      <div className="sticky top-[89px] z-20 -mt-6 mb-6 border-b border-line bg-surface sm:-mt-8 sm:top-14">
        <div role="tablist" aria-label={label} className="shell flex gap-1 sm:gap-6" onKeyDown={move}>
          {tabs.map((t) => (
            <button
              key={t.id}
              id={`tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={active === t.id}
              aria-controls={`panel-${t.id}`}
              tabIndex={active === t.id ? 0 : -1}
              onClick={() => pick(t)}
              className="min-h-12 flex-1 border-b-2 border-transparent px-1 text-sm leading-tight text-ink-2 hover:text-ink aria-selected:border-press aria-selected:font-semibold aria-selected:text-ink sm:flex-none"
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      {tabs.map((t) => (
        <div key={t.id} id={`panel-${t.id}`} data-tab={t.id} role="tabpanel" aria-labelledby={`tab-${t.id}`} hidden={active !== t.id}>
          {t.sections.length > 1 && <nav aria-label="On this page" className="shell">
            <ul className="flex flex-wrap gap-x-5 text-sm">
              {t.sections.map(([id, label]) => (
                <li key={id}>
                  <a href={`#${id}`} className="link inline-flex min-h-8 items-center">
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>}
          <div className="mt-4 [&>section:first-child]:mt-8">{t.content}</div>
        </div>
      ))}
    </>
  );
}
