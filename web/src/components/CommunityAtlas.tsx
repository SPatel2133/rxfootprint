"use client";

import { useRef } from "react";
import { ATLAS_GROUPS, countryCountOf, EVIDENCE_KIND_LABEL, groupOf, type AtlasKind, type AtlasRegion } from "@/lib/communities";
import { countryName, number, plural } from "@/lib/format";
import { projectWorld } from "@/lib/geo/projections";
import { WORLD, WORLD_BORDERS, WORLD_LAND } from "@/lib/geo/shapes";

const COLOR = { manufacturing: "#e0563a", mixed: "#f59e0b", cleanup: "#38bdf8", rivers: "#e8e2d6", records: "#a8a29e" } as const;
type Group = keyof typeof COLOR;

/** One shape and one color for each group, so neither has to carry the meaning alone. Drawn around 0,0. */
export function Mark({ group, on = false, paper = false }: { group: Group; on?: boolean; paper?: boolean }) {
  const fill = COLOR[group];
  // On coal a dark edge parts neighbors. On newsprint an ink edge holds the pale colors.
  const edge = paper ? "#141311" : on ? "#ffffff" : "#101113";
  const width = on ? 2 : 1;
  if (group === "rivers") return <circle r={on ? 6 : 4.5} fill={paper ? "none" : "#101113"} stroke={paper ? "#544f46" : on ? "#ffffff" : fill} strokeWidth={on ? 3 : 2} />;
  if (group === "cleanup" || group === "records") {
    const a = on ? 6.5 : 4.5;
    return <rect x={-a} y={-a} width={2 * a} height={2 * a} fill={fill} stroke={edge} strokeWidth={width} />;
  }
  return <circle r={on ? 7.5 : 5.5} fill={fill} stroke={edge} strokeWidth={width} />;
}

/** The marker on its own, for the legend and beside a name. */
export function KindMark({ kind, paper = true, className = "" }: { kind: AtlasKind; paper?: boolean; className?: string }) {
  return (
    <svg viewBox="-7 -7 14 14" className={`size-3.5 shrink-0 ${className}`} aria-hidden="true">
      <Mark group={groupOf(kind).id} paper={paper} />
    </svg>
  );
}

/** Markers grow against the map as it shrinks, so a phone still shows dots and not specks. */
const SCALE = "[--mark:2.3] sm:[--mark:1.4] lg:[--mark:1]";
const REACH = 14;

export function CommunityAtlas({ all, regions, current, partial, onSelect }: {
  /** Every loaded place, for the counts. */
  all: AtlasRegion[];
  /** The ones the filter leaves. */
  regions: AtlasRegion[];
  current: AtlasRegion;
  /** Says what is missing while a file is on its way or after it failed. */
  partial: string | null;
  onSelect: (id: string) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const plotted = regions.flatMap((r) => {
    const at = r.lat !== null && r.lng !== null ? projectWorld(r.lng, r.lat) : null;
    return at ? [{ r, at }] : [];
  });
  // The chosen marker is drawn last, so a neighbor never covers it.
  const drawn = [...plotted].sort((a, b) => Number(a.r.id === current.id) - Number(b.r.id === current.id));
  const unmapped = all.filter((r) => r.lat === null || r.lng === null);
  const records = all.filter((r) => r.kind === "regulatory_records").length;
  const studied = all.length - records;

  /** Where markers overlap, the press goes to the nearest one and not to the one on top. */
  const press = (e: React.MouseEvent, id: string) => {
    const box = svg.current?.getBoundingClientRect();
    if (!box || e.detail === 0) return onSelect(id); // no pointer behind it
    const x = ((e.clientX - box.left) * WORLD.width) / box.width;
    const y = ((e.clientY - box.top) * WORLD.height) / box.height;
    const far = ({ at }: { at: [number, number] }) => Math.hypot(at[0] - x, at[1] - y);
    onSelect(plotted.reduce((best, p) => (far(p) < far(best) ? p : best)).r.id);
  };

  return (
    <section aria-labelledby="atlas-title" data-atlas className="on-obsidian rounded-card border border-line">
      <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-1 border-b border-line px-4 py-3 sm:px-5">
        <h2 id="atlas-title" className="text-[22px] sm:text-[26px]">Global community atlas</h2>
        <p data-atlas-count className="font-mono text-[12.5px]">
          {plural(all.length, "documented place")} · {plural(countryCountOf(all), "country", "countries")}
        </p>
      </div>
      <svg ref={svg} viewBox={`0 0 ${WORLD.width} ${WORLD.height}`} className={`block h-auto w-full ${SCALE}`} role="group" aria-label="World map of the documented places. The list below holds the same places.">
        <path d={WORLD_LAND} fill="#34363c" />
        <path d={WORLD_BORDERS} fill="none" stroke="#101113" strokeWidth={0.6} />
        {drawn.map(({ r, at: [x, y] }) => {
          const on = r.id === current.id;
          return (
            <g
              key={r.id}
              role="button"
              tabIndex={0}
              data-place={r.id}
              aria-pressed={on}
              aria-label={`${r.name}, ${countryName(r.country)}. ${EVIDENCE_KIND_LABEL[r.kind]}`}
              onClick={(e) => press(e, r.id)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" && e.key !== " ") return;
                e.preventDefault();
                onSelect(r.id);
              }}
              style={{ transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(var(--mark))` }}
              className="group cursor-pointer outline-none"
            >
              <circle r={REACH} className="fill-transparent" />
              <circle r={11} fill="none" strokeWidth={2} className="stroke-transparent group-focus-visible:stroke-white" />
              <Mark group={groupOf(r.kind).id} on={on} />
            </g>
          );
        })}
      </svg>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-line px-4 py-2.5 text-sm sm:px-5">
        <p role="status" className="min-w-0">
          <span className="font-medium">{current.name}</span> <span className="text-ink-2 max-sm:block"><span className="max-sm:hidden">·&nbsp;</span>{EVIDENCE_KIND_LABEL[current.kind]}</span>
        </p>
        <a href={`#${current.id}`} className="act">Read this record</a>
      </div>
      <div className="grid gap-x-10 gap-y-3 border-t border-line px-4 py-3 text-[13px] leading-5 sm:px-5 lg:grid-cols-2">
        <ul aria-label="Legend" className="grid content-start gap-x-5 gap-y-1 sm:grid-cols-2">
          {ATLAS_GROUPS.map((g) => (
            <li key={g.id} className="flex items-start gap-2">
              <KindMark kind={g.kinds[0]!} paper={false} className="mt-[3px]" />
              {g.legend}
            </li>
          ))}
        </ul>
        <div className="space-y-1 text-ink-2">
          <p>
            <span className="text-ink">{partial ?? `${number(studied)} water-study or cleanup places, and ${plural(records, "US state permit and TRI summary", "US state permit and TRI summaries")}.`}</span>{" "}
            A marker shows an area, not a source of pollution.
          </p>
          {unmapped.map((r) => (
            <p key={r.id}>“{r.name}” has no pin, because the studies do not name the sampled plants.</p>
          ))}
        </div>
      </div>
    </section>
  );
}
