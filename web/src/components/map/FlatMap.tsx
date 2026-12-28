"use client";

import { projectWorld } from "@/lib/geo/projections";
import { WORLD, WORLD_BORDERS, WORLD_LAND } from "@/lib/geo/shapes";
import { drawnSites, groupByPoint, isExact, MAP_COLORS, mapTier, pickFrom, placedAt, TIER_COLOR } from "@/lib/map";
import type { Community, Factory, FactoryMap } from "@/lib/types";

/** Stands in for the globe where a browser has no WebGL2. Every site is in the list beside it too. */
export default function FlatMap({ factories, sites, communities = [], shown, selected, onPick }: {
  factories: FactoryMap;
  sites: Factory[];
  /** Places to ring. Permit summaries and river surveys with no point are left out by the caller. */
  communities?: Community[];
  shown: ReadonlySet<string>;
  selected: string | null;
  onPick: (pick: { feis: string[]; samePoint: boolean }) => void;
}) {
  const groups = groupByPoint(sites);
  const drawn = drawnSites(groups, shown);
  // The chosen site is always drawn, also where another stands for its point.
  const chosen = selected !== null && !drawn.some((f) => f.fei === selected) ? sites.filter((f) => f.fei === selected && placedAt(f)) : [];
  const placed = [...drawn, ...chosen].sort((a, b) => Number(a.fei === selected) - Number(b.fei === selected) || Number(shown.has(a.fei)) - Number(shown.has(b.fei)));
  return (
    <div data-map="flat" className="absolute inset-0 grid place-items-center overflow-hidden bg-map-backdrop p-3 sm:p-6">
      <svg viewBox={`0 0 ${WORLD.width} ${WORLD.height}`} className="h-auto max-h-full w-full" role="img" aria-label="World map of the sites. The list holds the same information.">
        <path d={WORLD_LAND} fill="#fff" className="stroke-map-coast" strokeWidth={0.4} />
        <path d={WORLD_BORDERS} fill="none" stroke="#e2e8f0" strokeWidth={0.6} />
        {communities.map((c) => {
          const p = c.lat !== null && c.lng !== null ? projectWorld(c.lng, c.lat) : null;
          return p && <ellipse key={c.id} data-community={c.id} cx={p[0].toFixed(1)} cy={p[1].toFixed(1)} rx={7} ry={7} fill="none" stroke={MAP_COLORS.community} strokeWidth={1.4} className="pointer-events-none" />;
        })}
        {placed.map((f) => {
          const at = placedAt(f)!;
          const p = projectWorld(at.lng, at.lat);
          const color = TIER_COLOR[mapTier(f)];
          return p && (
            <circle
              key={f.fei} data-fei={f.fei} cx={p[0].toFixed(1)} cy={p[1].toFixed(1)} r={f.fei === selected ? 6 : 3.2} opacity={shown.has(f.fei) || f.fei === selected ? 1 : 0.15}
              fill={isExact(f) ? color : "#fff"} stroke={f.fei === selected ? "#141311" : isExact(f) ? "#fff" : color} strokeWidth={f.fei === selected ? 2 : isExact(f) ? 0.8 : 1.4}
              className="cursor-pointer" onClick={() => onPick(pickFrom([f.fei], factories, groups))}
            />
          );
        })}
      </svg>
    </div>
  );
}
