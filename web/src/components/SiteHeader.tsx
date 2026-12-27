"use client";

import { usePathname } from "next/navigation";
import { SiteLink } from "./SiteLink";

const ROUTES = [
  { href: "/", label: "Drug lookup", short: "Lookup" },
  { href: "/map", label: "Factory map", short: "Map" },
  { href: "/audit", label: "Formulary audit", short: "Audit" },
  { href: "/leaderboard", label: "Company openness", short: "Openness" },
  { href: "/hotspots", label: "Hotspots and methods", short: "Hotspots" },
  { href: "/canada", label: "Canada", short: "Canada" },
];

export function SiteHeader() {
  const path = usePathname();
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur-sm">
      <div className="shell flex flex-col sm:h-14 sm:flex-row sm:items-center sm:justify-between">
        <SiteLink href="/" className="flex h-12 items-center gap-2 self-start text-[17px] font-semibold tracking-tight sm:h-auto sm:self-auto">
          <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
            <g transform="rotate(-45 12 12)">
              <rect x="1.5" y="7" width="21" height="10" rx="5" fill="none" stroke="currentColor" strokeWidth="2" />
              <path d="M12 7h5.5a5 5 0 0 1 0 10H12z" fill="currentColor" />
            </g>
          </svg>
          RxFootprint
        </SiteLink>
        <nav aria-label="Main" className="-mx-1 flex justify-between sm:mx-0 sm:h-full sm:justify-start sm:gap-5 lg:gap-6">
          {ROUTES.map((r) => (
            <SiteLink
              key={r.href}
              href={r.href}
              aria-current={path === r.href ? "page" : undefined}
              className="flex h-10 items-center border-b-2 text-center leading-tight border-transparent px-1 text-sm max-[359px]:px-0.5 max-[359px]:text-xs text-ink-2 hover:text-ink aria-[current=page]:border-ink aria-[current=page]:font-medium aria-[current=page]:text-ink sm:h-full"
            >
              <span className="lg:hidden">{r.short}</span>
              <span className="hidden lg:inline">{r.label}</span>
            </SiteLink>
          ))}
        </nav>
      </div>
    </header>
  );
}
