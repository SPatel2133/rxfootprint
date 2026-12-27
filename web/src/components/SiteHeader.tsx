"use client";

import { usePathname } from "next/navigation";
import { SiteLink } from "./SiteLink";

const ROUTES = [
  { href: "/", label: "Lookup" },
  { href: "/cabinet", label: "Cabinet" },
  { href: "/map", label: "Map" },
  { href: "/audit", label: "Audit" },
  { href: "/leaderboard", label: "Openness" },
  { href: "/hotspots", label: "Hotspots" },
  { href: "/canada", label: "Canada" },
];

export function SiteHeader() {
  const path = usePathname();
  return (
    <header className="sticky top-0 z-30 on-obsidian border-b border-line">
      <div className="shell flex flex-col sm:h-14 sm:flex-row sm:items-center sm:justify-between">
        <SiteLink href="/" className="flex h-12 items-center gap-2 self-start text-[13px] font-semibold tracking-[0.16em] uppercase sm:h-auto sm:self-auto">
          <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
            <g transform="rotate(-45 12 12)">
              <rect x="1.5" y="7" width="21" height="10" rx="5" fill="none" stroke="currentColor" strokeWidth="2" />
              <path d="M12 7h5.5a5 5 0 0 1 0 10H12z" fill="currentColor" />
            </g>
          </svg>
          RxFootprint
        </SiteLink>
        <nav aria-label="Main" className="-mx-2 flex sm:mx-0 sm:h-full sm:gap-2 md:gap-5 lg:gap-7">
          {ROUTES.map((r) => (
            <SiteLink
              key={r.href}
              href={r.href}
              aria-current={path === r.href ? "page" : undefined}
              className="flex h-10 min-w-8 grow items-center justify-center border-b-2 text-center leading-tight border-transparent text-[13px] max-[374px]:text-xs max-[359px]:text-[11px] max-[359px]:tracking-tight text-ink-2 hover:text-ink aria-[current=page]:border-press aria-[current=page]:font-medium aria-[current=page]:text-ink sm:h-full sm:grow-0 sm:px-1 sm:text-sm"
            >
              <span>{r.label}</span>
            </SiteLink>
          ))}
        </nav>
      </div>
    </header>
  );
}
