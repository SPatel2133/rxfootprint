import { isExact, mapTier, placedAt, TIER_COLOR } from "@/lib/map";
import type { Factory } from "@/lib/types";

/** The site as the map draws it: a dot, a ring for an area, or a broken ring where there is no point. */
export function SiteMark({ factory: f, plain = false }: { factory: Factory; plain?: boolean }) {
  return (
    <span
      aria-hidden="true" className="site-mark" data-mark={!placedAt(f) ? "unlocated" : isExact(f) ? "exact" : "area"}
      style={plain ? undefined : { color: TIER_COLOR[mapTier(f)] }}
    />
  );
}
