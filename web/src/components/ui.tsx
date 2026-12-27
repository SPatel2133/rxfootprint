import { ArrowUpRight, RotateCw } from "lucide-react";
import { useBuildMode } from "@/lib/data";
import { number, percent, safeUrl } from "@/lib/format";
import { flagsBesideBadge, LEVEL_INFO, recordStatus, SITE_FLAG, TIER_INFO, tierInfo } from "@/lib/tiers";
import { ROW_TIERS, rowTierLabel, type RowTier } from "@/lib/formulary";
import type { AttributionLevel, Drug, FactoryMap, Tier } from "@/lib/types";

const BADGE = "inline-flex items-center gap-1.5 rounded-card border px-2.5 py-0.5 text-[12.5px] leading-5 font-medium whitespace-nowrap";

export function TierBadge({ tier }: { tier: RowTier }) {
  const mode = useBuildMode();
  if (tier === "varies") {
    return <span className={`${BADGE} border-dashed border-line-strong bg-surface text-ink-2`}>{rowTierLabel(tier)}</span>;
  }
  const t = tierInfo(tier, mode);
  return (
    <span className={`${BADGE} ${t.badge}`}>
      <span className={`size-1.5 shrink-0 rounded-full ${t.dot}`} aria-hidden="true" />
      {t.label}
    </span>
  );
}

/** Site records that the badge above does not name. Neutral, because red is for EPA flags alone. */
export function SiteFlagNotes({ drug, factories }: { drug: Drug; factories: FactoryMap | null }) {
  return flagsBesideBadge(drug, factories).map((flag) => <span key={flag} data-site-flag={flag} className="mt-1 block text-[13px]">{SITE_FLAG[flag].label}</span>);
}

/** Honest record status pill for everyday (non-antibiotic) prescription drugs, with any site record it leaves unsaid. */
export function RecordStatusBadge({ drug, factories = null }: { drug: Drug; factories?: FactoryMap | null }) {
  const s = recordStatus(drug, factories);
  return (
    <span className="block">
      <span className={`${BADGE} ${s.badge}`}>
        <span className={`size-1.5 shrink-0 rounded-full ${s.dot}`} aria-hidden="true" />
        {s.short}
      </span>
      <SiteFlagNotes drug={drug} factories={factories} />
    </span>
  );
}

/** Qualifies a BSI badge when the site's certificate names other drugs. */
export function ScopeNote({ outside }: { outside: boolean }) {
  return outside ? <span className="mt-1 block text-[13px] text-ink-2">Certificate names other drugs, not this one</span> : null;
}

const LEVEL_STYLE: Record<AttributionLevel, string> = {
  facility_verified: "border-ink text-ink",
  company_disclosed: "border-line-strong text-ink-2",
  regional_hotspot_context: "border-dashed border-line-strong text-ink-2",
};

export function LevelTag({ level }: { level: AttributionLevel }) {
  return (
    <span className={`inline-block rounded-card border px-1.5 text-xs leading-5 ${LEVEL_STYLE[level]}`}>
      {LEVEL_INFO[level].label}: {LEVEL_INFO[level].short.toLowerCase()}
    </span>
  );
}

export function Source({ href, children }: { href: string | null | undefined; children: React.ReactNode }) {
  const url = safeUrl(href);
  if (!url) return <>{children}</>;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="link break-words">
      {children}
      <ArrowUpRight className="ml-0.5 inline size-3.5 align-[-2px]" aria-label="(opens in a new tab)" />
    </a>
  );
}

export function Fact({ term, children }: { term: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_1fr] gap-3 py-1.5 text-sm">
      <dt className="text-ink-2">{term}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

const fillOf = (t: RowTier) =>
  t === "varies"
    ? "bg-[repeating-linear-gradient(45deg,#9c9488_0_3px,#ede8dd_3px_6px)]"
    : TIER_INFO[t as Tier].fill;

/** Share of each tier as one stacked bar, with a legend that carries the numbers. */
export function TierBar({ counts, label }: { counts: Partial<Record<RowTier, number>>; label: string }) {
  const mode = useBuildMode();
  const parts = ROW_TIERS.map((t) => ({ t, n: counts[t] ?? 0 })).filter((p) => p.n > 0);
  const total = parts.reduce((s, p) => s + p.n, 0);
  if (total === 0) return null;
  return (
    <figure>
      <div className="flex h-2.5 gap-0.5" aria-hidden="true">
        {parts.map(({ t, n }) => (
          <div key={t} style={{ flexGrow: n }} className={`min-w-1 basis-0 first:rounded-l-sm last:rounded-r-sm ${fillOf(t)}`} />
        ))}
      </div>
      <figcaption className="sr-only">{label}</figcaption>
      <ul className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink-2">
        {parts.map(({ t, n }) => (
          <li key={t} className="flex items-center gap-1.5">
            <span className={`size-2.5 shrink-0 rounded-card ${fillOf(t)}`} aria-hidden="true" />
            {t === "varies" ? rowTierLabel(t) : tierInfo(t, mode).short}
            <span className="font-medium text-ink">{number(n)}</span>
            <span>({percent(n, total)})</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

/** The cause stays off the screen, where it would mean nothing to a reader. Support can find it on the element. */
export function LoadError({ what, message, onRetry }: { what: string; message: string; onRetry: () => void }) {
  return (
    <div role="alert" data-cause={message} className="card flex flex-col items-start gap-3 p-5">
      <p className="font-medium">Could not load {what}.</p>
      <p className="text-sm text-ink-2">Could not load the dataset. Check your connection and try again.</p>
      <button type="button" className="btn" onClick={onRetry}>
        <RotateCw className="size-4" aria-hidden="true" /> Try again
      </button>
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <span className={`block rounded-card bg-line/70 motion-safe:animate-pulse ${className}`} />;
}

export function SkeletonRows({ rows = 8, label }: { rows?: number; label: string }) {
  return (
    <div role="status" className="card divide-y divide-line">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="grid gap-3 px-4 py-4 sm:grid-cols-[1.2fr_2fr_1fr]">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ))}
    </div>
  );
}

export function PageIntro({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="on-obsidian mb-6 sm:mb-8">
      <div className="shell pt-8 pb-7 sm:pt-12 sm:pb-10">
        <h1 className="text-[32px] leading-[1.1] sm:text-[46px]">{title}</h1>
        <p className="mt-3 max-w-[68ch] text-ink-2 sm:text-base">{children}</p>
      </div>
    </div>
  );
}

export const CLINICAL_NOTE =
  "Never stop or switch a prescribed medicine on the basis of this page. Ask your clinician or pharmacist first.";
