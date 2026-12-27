"use client";

import { MapPin } from "lucide-react";
import { place, plural, siteName } from "@/lib/format";
import { projectWorld } from "@/lib/geo/projections";
import { WORLD, WORLD_BORDERS, WORLD_LAND } from "@/lib/geo/shapes";
import { isExact, mapTier, placedAt, precisionText, TIER_COLOR } from "@/lib/map";
import { isLabelTextLink, LABEL_TEXT_TAG } from "@/lib/tiers";
import type { Drug, Factory, FactoryMap } from "@/lib/types";
import { MapLink } from "./SiteLink";
import { Skeleton } from "./ui";

const MAX_PILLS = 6;
const ASPECT = 2.4;
const MIN_VIEW_W = 260;

interface PlottedSite {
  fei: string;
  index: number;
  factory: Factory;
  x: number;
  y: number;
  color: string;
  exact: boolean;
  lat: number;
  lng: number;
}

/** Adaptive local SVG viewBox: crops tightly around single-region drugs and shows the full world for multi-continent drugs. */
export function miniMapViewBox(plotted: Pick<PlottedSite, "x" | "y" | "lat" | "lng">[]): string {
  if (plotted.length === 0) return `0 0 ${WORLD.width} ${WORLD.height}`;
  const lngs = plotted.map((p) => p.lng);
  const lats = plotted.map((p) => p.lat);
  const lngSpan = Math.max(...lngs) - Math.min(...lngs);
  const latSpan = Math.max(...lats) - Math.min(...lats);
  if (lngSpan >= 150 || latSpan >= 70) return `0 0 ${WORLD.width} ${WORLD.height}`;
  const xs = plotted.map((p) => p.x);
  const ys = plotted.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  let w = Math.max(MIN_VIEW_W, (maxX - minX) * 1.9 + 80, ((maxY - minY) * 1.9 + 60) * ASPECT);
  w = Math.min(WORLD.width, w);
  let h = w / ASPECT;
  if (h > WORLD.height) {
    h = WORLD.height;
    w = Math.min(WORLD.width, h * ASPECT);
  }
  const x = Math.max(0, Math.min(WORLD.width - w, cx - w / 2));
  const y = Math.max(0, Math.min(WORLD.height - h, cy - h / 2));
  return `${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`;
}

/** Inline pure-SVG drug-to-factory preview card. Zero MapLibre, safe under strict CSP on / and /audit. */
export function DrugMiniMap({ drug, factories, loading }: {
  drug: Drug;
  factories: FactoryMap | null;
  loading: boolean;
}) {
  if (drug.factories.length === 0) return null;
  if (loading || !factories) {
    return (
      <section aria-label="Linked factory locations" className="rounded-card border border-line bg-surface p-3.5">
        <Skeleton className="h-[140px] w-full !rounded-md" />
        <Skeleton className="mt-3 h-4 w-48" />
      </section>
    );
  }

  const uniqueLinks = [...new Map(drug.factories.map((l) => [l.fei, l])).values()];
  const plotted: PlottedSite[] = [];
  const entries = uniqueLinks.map((link, idx) => {
    const f = factories[link.fei];
    const at = f && placedAt(f);
    const pt = at ? projectWorld(at.lng, at.lat) : null;
    const isText = isLabelTextLink(link);
    const entry = {
      link,
      factory: f ?? null,
      index: idx + 1,
      mapped: Boolean(f && at && pt),
      label: f ? siteName(f) : siteName(link),
      where: f ? place(f) : place(link),
      precision: f ? (at ? precisionText(f).badge : "Unmapped") : "Unmapped",
      isText,
    };
    if (f && at && pt) {
      plotted.push({
        fei: f.fei,
        index: idx + 1,
        factory: f,
        x: pt[0],
        y: pt[1],
        color: TIER_COLOR[mapTier(f)],
        exact: isExact(f),
        lat: at.lat,
        lng: at.lng,
      });
    }
    return entry;
  });

  const total = entries.length;
  const mapped = plotted.length;
  if (mapped === 0) {
    return (
      <section aria-label="Linked factory locations" data-mini-map="empty" className="rounded-card border border-line bg-canvas p-3.5 text-sm">
        <p className="font-semibold">Linked factory locations</p>
        <p className="mt-1 text-ink-2">
          None of this product’s {plural(total, "linked site")} has a resolved map position yet. We never guess a city or country centre.
        </p>
      </section>
    );
  }

  const vb = miniMapViewBox(plotted);
  const vbWidth = Number(vb.split(" ")[2]);
  const scale = vbWidth / WORLD.width;
  const dotR = (plotted.length > 1 ? 10 : 7.5) * Math.max(0.45, Math.sqrt(scale));
  const strokeW = Math.max(0.3, 0.55 * scale);
  const fontSize = (plotted.length > 1 ? 9.5 : 8) * Math.max(0.45, Math.sqrt(scale));
  const shownPills = entries.slice(0, MAX_PILLS);
  const hiddenCount = entries.length - shownPills.length;

  return (
    <section aria-label="Linked factory locations" data-mini-map="ready" className="overflow-hidden rounded-card border border-line bg-surface shadow-[0_1px_2px_rgb(17_24_39/0.04)]">
      <div className="bg-map-ocean">
        <svg viewBox={vb} className="block aspect-[2.4/1] w-full" role="img" aria-label={`Map showing ${mapped} of ${total} linked factories for ${drug.generic_name}`}>
          <path d={WORLD_LAND} fill="#ffffff" stroke="#9aa7b6" strokeWidth={strokeW} />
          <path d={WORLD_BORDERS} fill="none" stroke="#e2e8f0" strokeWidth={strokeW * 1.1} />
          {plotted.map((p) => (
            <g key={p.fei}>
              <circle
                data-mini-fei={p.fei}
                cx={p.x.toFixed(1)}
                cy={p.y.toFixed(1)}
                r={dotR.toFixed(1)}
                fill={p.exact ? p.color : "#ffffff"}
                stroke={p.exact ? "#ffffff" : p.color}
                strokeWidth={(p.exact ? dotR * 0.22 : dotR * 0.32).toFixed(2)}
              />
              {plotted.length > 1 && (
                <text
                  x={p.x.toFixed(1)}
                  y={p.y.toFixed(1)}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill={p.exact ? "#ffffff" : "#111827"}
                  fontSize={fontSize.toFixed(1)}
                  fontWeight={700}
                >
                  {p.index}
                </text>
              )}
            </g>
          ))}
        </svg>
      </div>
      <div className="border-t border-line px-3.5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-semibold">Linked factory locations</p>
            <p className="text-[13px] text-ink-2">
              {mapped === total ? `${plural(mapped, "linked site")} on map` : `${mapped} of ${total} linked sites mapped`}
            </p>
          </div>
          <MapLink ndc={drug.ndc} className="btn btn-primary min-h-9 px-3 text-[13px]">
            <MapPin className="size-3.5" aria-hidden="true" /> View sites on map
          </MapLink>
        </div>
        <ul className="mt-2.5 flex flex-wrap gap-1.5">
          {shownPills.map((item) => {
            const inner = (
              <>
                <span className="inline-grid size-4 shrink-0 place-items-center rounded-full text-[10px] font-bold text-white" style={{ background: item.mapped && item.factory ? TIER_COLOR[mapTier(item.factory)] : "#71717a" }}>
                  {item.index}
                </span>
                <span className="min-w-0 truncate">{item.where || item.label}</span>
                {item.isText ? (
                  <span className="shrink-0 text-[11px] font-medium text-amber-900">{LABEL_TEXT_TAG}</span>
                ) : (
                  <span className="shrink-0 text-[11px] text-ink-2">· {item.precision}</span>
                )}
              </>
            );
            return (
              <li key={item.link.fei} className="max-w-full">
                {item.mapped ? (
                  <MapLink fei={item.link.fei} ndc={drug.ndc} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-canvas px-2 py-1 text-[12px] leading-4 hover:border-line-strong">
                    {inner}
                  </MapLink>
                ) : (
                  <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-dashed border-line-strong bg-canvas px-2 py-1 text-[12px] leading-4 text-ink-2">
                    {inner}
                  </span>
                )}
              </li>
            );
          })}
          {hiddenCount > 0 && (
            <li className="inline-flex items-center px-1.5 py-1 text-[12px] text-ink-2">+{hiddenCount} more</li>
          )}
        </ul>
      </div>
    </section>
  );
}
