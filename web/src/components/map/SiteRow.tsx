import type { Mode } from "@/lib/buildMode";
import { place, plural, siteName } from "@/lib/format";
import { mapTier, nearText, placedAt, precisionText, TIER_COLOR, UNCONFIRMED_LABEL, unmappedReason, type SiteMatch, type SiteRoleBadge } from "@/lib/map";
import { tierInfo } from "@/lib/tiers";
import type { Factory } from "@/lib/types";
import { SiteMark } from "./SiteMark";

/** One site in a list. The words repeat what the mark says in color and shape. */
export function SiteRow({ factory: f, match, buildMode, drugsLine = null, traceIndex = null, roleBadge = null, nonAntibioticTrace = false, onSelect, onHover }: {
  factory: Factory;
  match?: SiteMatch;
  buildMode: Mode;
  drugsLine?: string | null;
  traceIndex?: number | null;
  roleBadge?: SiteRoleBadge | null;
  nonAntibioticTrace?: boolean;
  onSelect: (fei: string) => void;
  onHover: (fei: string | null) => void;
}) {
  const tier = mapTier(f);
  const placed = placedAt(f) !== null;
  const dotColor = nonAntibioticTrace ? (f.epa_violation_flag ? TIER_COLOR.epa_flagged : TIER_COLOR.undisclosed) : TIER_COLOR[tier];
  const statusText = nonAntibioticTrace ? (f.epa_violation_flag ? "EPA compliance flag" : "Linked site") : tierInfo(tier, buildMode).short;
  return (
    <li>
      <button
        type="button" data-row={f.fei} onClick={() => onSelect(f.fei)}
        onPointerEnter={() => onHover(f.fei)} onPointerLeave={() => onHover(null)} onFocus={() => onHover(f.fei)} onBlur={() => onHover(null)}
        className="flex w-full items-start gap-2 px-4 py-1.5 text-left text-sm leading-[18px] transition-colors duration-100 hover:bg-canvas focus-visible:-outline-offset-2 lg:gap-2.5 lg:py-2.5 lg:leading-5"
      >
        <span className="mt-0.5 flex shrink-0">
          {traceIndex !== null ? (
            <span
              className="grid size-5 place-items-center rounded-full text-[11px] font-bold leading-none text-white"
              style={{ background: placed ? dotColor : "var(--color-field)" }}
              aria-hidden="true"
            >
              {traceIndex}
            </span>
          ) : (
            <span className="mt-0.5 flex"><SiteMark factory={f} /></span>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium break-words">{siteName(f)}</span>
          <span className={`block text-ink-2 ${nearText(f) ? "text-[12.5px] leading-4 lg:text-[13px] lg:leading-[18px]" : ""}`}>{nearText(f) ?? place(f)}</span>
          <span className="block text-[12.5px] leading-4 text-ink-2 lg:text-[13px] lg:leading-5">
            {statusText}
            {!nearText(f) && ` · ${placed ? precisionText(f).badge : "Unmapped"}`}
            {!roleBadge && match && match.products > 0 && ` · ${plural(match.products, "matching product")}`}
          </span>
          {roleBadge ? (
            <span className={`block text-[12.5px] font-medium ${roleBadge.kind === "unconfirmed" ? "text-amber-900" : roleBadge.kind === "api_and_fdf" || roleBadge.kind === "api" || roleBadge.kind === "fdf" ? "text-ink" : "text-ink-2"}`}>
              {roleBadge.label}
            </span>
          ) : drugsLine ? (
            <span className="block h-4 truncate text-[12px] leading-4 text-ink-2 lg:h-5 lg:text-[12.5px] lg:leading-5" title={drugsLine}>
              {drugsLine}
            </span>
          ) : null}
          {!placed && <span className="block text-[12.5px] text-ink-2">{unmappedReason(f)}</span>}
          {!roleBadge && match?.unconfirmed && <span className="block text-[12.5px] font-medium text-amber-900">{UNCONFIRMED_LABEL[match.unconfirmed]}</span>}
        </span>
      </button>
    </li>
  );
}
