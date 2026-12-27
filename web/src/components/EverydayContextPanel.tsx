import {
  EFPIA_GUIDANCE_URL, EU_SURFACE_WATER_CAVEAT, EU_WATCHLIST_2025_URL, EU_WATER_2026_URL,
  everydayContextFor, JANUSINFO_QUOTE, RIVER_CAVEAT, WILKINSON_ARTICLE_URL,
} from "@/lib/everydayContext";
import { Source } from "./ui";

const RIVER_BADGE = {
  found: { label: "Tested and found", cls: "border-amber-300 bg-amber-50 text-amber-950" },
  not_detected: { label: "Tested, not found", cls: "border-slate-300 bg-slate-100 text-slate-700" },
  not_tested: { label: "Not tested in this study", cls: "border-line-strong bg-canvas text-ink-2" },
} as const;

export function EverydayContextPanel({ genericName }: { genericName: string }) {
  const ctx = everydayContextFor(genericName);
  const badge = RIVER_BADGE[ctx.river.status];
  return (
    <section aria-label="Environmental and policy context" className="space-y-3">
      <h3 className="text-xl font-serif font-normal">Found in rivers &amp; policy context</h3>
      <div className="card space-y-3 p-4 text-sm">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">Global river survey (Wilkinson et al. 2022)</p>
            <span className={`inline-flex items-center rounded-card border px-2.5 py-0.5 text-[12px] font-medium ${badge.cls}`}>
              {badge.label}
            </span>
          </div>
          <p className="mt-1 text-ink-2">{ctx.river.detail}</p>
          <p className="mt-1 text-[13px] text-ink-2">
            {RIVER_CAVEAT}{" "}
            <Source href={WILKINSON_ARTICLE_URL}>PNAS article (PMC8872717, CC BY 4.0)</Source>
          </p>
        </div>

        {ctx.euStandards.length > 0 && (
          <div className="border-t border-line pt-3">
            <p className="font-semibold">EU surface-water standard</p>
            <ul className="mt-1 space-y-1">
              {ctx.euStandards.map((s) => (
                <li key={s.ingredient}>
                  <span className="font-medium first-letter:uppercase inline-block">{s.ingredient}</span>: {s.valueUgL} µg/L.{" "}
                  <span className="text-ink-2">{s.statusNote}</span>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-[13px] text-ink-2">
              {EU_SURFACE_WATER_CAVEAT} <Source href={EU_WATER_2026_URL}>Directive (EU) 2026/805</Source>
            </p>
          </div>
        )}

        {ctx.watchList.length > 0 && (
          <div className="border-t border-line pt-3">
            <p className="font-semibold">EU surface-water watch list</p>
            <ul className="mt-1 space-y-1 text-ink-2">
              {ctx.watchList.map((w) => (
                <li key={w.ingredient}>{w.note}</li>
              ))}
            </ul>
            <p className="mt-1 text-[13px]">
              <Source href={EU_WATCHLIST_2025_URL}>Implementing Decision (EU) 2025/439</Source>
            </p>
          </div>
        )}

        <div className="border-t border-line pt-3">
          <p className="font-semibold">Manufacturing-phase risk &amp; voluntary guidance</p>
          <p className="mt-1 text-ink-2">
            Stockholm Region’s <Source href={ctx.janusinfoUrl}>Janusinfo A–Z list</Source> states:{" "}
            <q className="italic text-ink">{JANUSINFO_QUOTE}</q>
          </p>
          <p className="mt-1 text-[13px] text-ink-2">
            Industry publishes voluntary <Source href={EFPIA_GUIDANCE_URL}>EFPIA technical guidance</Source> covering most active ingredients, which is not independent certification.
          </p>
        </div>
      </div>
    </section>
  );
}
