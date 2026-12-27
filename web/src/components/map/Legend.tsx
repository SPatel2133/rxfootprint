import type { Mode } from "@/lib/buildMode";
import { BASIN_KM, DISC_NOTE, TIER_COLOR } from "@/lib/map";
import { tierInfo, TIERS } from "@/lib/tiers";

export const GAP_NOTE = "Undisclosed is a gap in the record, not proof of pollution.";
export const TILE_NOTE = "Street map tiles load from OpenFreeMap when zoomed in; searches stay in your browser.";

const Mark = ({ kind, color = "#52525b" }: { kind: "exact" | "area" | "unlocated"; color?: string }) => <span className="site-mark mt-1" data-mark={kind} style={{ color }} />;
const Entry = ({ mark, children }: { mark: React.ReactNode; children: React.ReactNode }) => (
  <li className="flex items-start gap-2">
    <span aria-hidden="true" className="contents">{mark}</span>
    <span>{children}</span>
  </li>
);

export function Legend({ buildMode, stacked = false }: { buildMode: Mode; stacked?: boolean }) {
  const list = stacked ? "mt-1 grid gap-y-0.5" : "flex flex-wrap gap-x-5";
  return (
    <div className={`text-[13px] leading-5 ${stacked ? "space-y-3" : "grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 rounded-card border border-line bg-canvas/80 px-4 py-2.5"}`}>
      <div className={stacked ? "" : "contents"}>
        <h2 className="text-[13px] leading-5 font-semibold">On record</h2>
        <ul className={list}>
          {TIERS.map((t) => <Entry key={t} mark={<Mark kind="exact" color={TIER_COLOR[t]} />}>{tierInfo(t, buildMode).short}</Entry>)}
          <li className="font-medium">{GAP_NOTE}</li>
        </ul>
      </div>
      <div className={stacked ? "" : "contents"}>
        <h2 className="text-[13px] leading-5 font-semibold">Position</h2>
        <ul className={list}>
          <Entry mark={<Mark kind="exact" />}>Facility or street level</Entry>
          <Entry mark={<Mark kind="area" />}>Middle of a postal area or city, not the site</Entry>
          <Entry mark={<span className="mt-1 size-3 shrink-0 rounded-full border border-slate-400 bg-slate-500/15" />}>
            <span title={DISC_NOTE}>9 in 10 checked points lay this near</span>
          </Entry>
          <Entry mark={<span className="mt-1 size-3 shrink-0 rounded-full border-[1.5px] border-teal-700" />}>EPA TRI 2025 filer (site-wide)</Entry>
          <Entry mark={<span className="mt-1 size-3 shrink-0 rounded-full border-[1.5px] border-dashed border-map-hotspot" />}>Study region, {BASIN_KM} km around its marker</Entry>
        </ul>
      </div>
      <p className="col-span-full text-ink-2">{TILE_NOTE}</p>
    </div>
  );
}
