import type { Mode } from "@/lib/buildMode";
import { place, plural, siteName } from "@/lib/format";
import { mapTier, placedAt, precisionText, UNCONFIRMED_LABEL, unmappedReason, type SiteMatch } from "@/lib/map";
import { tierInfo } from "@/lib/tiers";
import type { Factory } from "@/lib/types";
import { SiteMark } from "./SiteMark";

/** One site in a list. The words repeat what the mark says in color and shape. */
export function SiteRow({ factory: f, match, buildMode, onSelect, onHover }: {
  factory: Factory;
  match?: SiteMatch;
  buildMode: Mode;
  onSelect: (fei: string) => void;
  onHover: (fei: string | null) => void;
}) {
  return (
    <li>
      <button
        type="button" data-row={f.fei} onClick={() => onSelect(f.fei)}
        onPointerEnter={() => onHover(f.fei)} onPointerLeave={() => onHover(null)} onFocus={() => onHover(f.fei)} onBlur={() => onHover(null)}
        className="flex w-full items-start gap-2.5 px-4 py-2.5 text-left text-sm leading-5 hover:bg-canvas focus-visible:-outline-offset-2"
      >
        <span className="mt-1 flex"><SiteMark factory={f} /></span>
        <span className="min-w-0">
          <span className="block font-medium break-words">{siteName(f)}</span>
          <span className="block text-ink-2">{place(f)}</span>
          <span className="block text-[13px] text-ink-2">
            {tierInfo(mapTier(f), buildMode).short} · {placedAt(f) ? precisionText(f).badge : "Unmapped"}
            {match && match.products > 0 && ` · ${plural(match.products, "matching product")}`}
          </span>
          {!placedAt(f) && <span className="block text-[13px] text-ink-2">{unmappedReason(f)}</span>}
          {match?.unconfirmed && <span className="block text-[13px] font-medium text-amber-900">{UNCONFIRMED_LABEL[match.unconfirmed]}</span>}
        </span>
      </button>
    </li>
  );
}
