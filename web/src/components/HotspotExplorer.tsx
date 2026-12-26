"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { dataOf, useBuildMode, useDataset } from "@/lib/data";
import { countryName, number, plural, siteName } from "@/lib/format";
import { projectIndia, projectWorld } from "@/lib/geo/projections";
import { INDIA, INDIA_OUTLINE, INDIA_REGION_LAND, WORLD, WORLD_BORDERS, WORLD_LAND } from "@/lib/geo/shapes";
import { isFdaOnly } from "@/lib/buildMode";
import { concentration, ngl } from "@/lib/pnec";
import type { Hotspot, Study } from "@/lib/types";
import { LoadError, Skeleton, Source, TierBadge } from "./ui";

const shortName = (h: Hotspot) => h.name.replace(/(,|\s+(Industrial|Pharmaceutical)).*$/i, "");
const inIndia = (h: Hotspot) => projectIndia(h.lng, h.lat) !== null;

/** For orientation only. The dots are too close together to tap, so the list below them does the choosing. */
function WorldMap({ hotspots, selected }: { hotspots: Hotspot[]; selected: string }) {
  const tl = projectWorld(66, 36);
  const br = projectWorld(96, 7);
  return (
    <svg viewBox={`0 0 ${WORLD.width} ${WORLD.height}`} className="h-auto w-full" role="img" aria-label={`World map marking ${plural(hotspots.length, "hotspot")}`}>
      <path d={WORLD_LAND} className="fill-zinc-200" />
      <path d={WORLD_BORDERS} className="fill-none stroke-white" strokeWidth={0.6} />
      {tl && br && <rect x={tl[0]} y={tl[1]} width={br[0] - tl[0]} height={br[1] - tl[1]} className="fill-none stroke-ink" strokeWidth={1} />}
      {hotspots.map((h) => {
        const p = projectWorld(h.lng, h.lat);
        return (
          p && (
            <circle
              key={h.id}
              cx={p[0]}
              cy={p[1]}
              r={selected === h.id ? 7 : 5}
              className={`stroke-white ${selected === h.id ? "fill-ink" : "fill-amber-600"}`}
              strokeWidth={1.5}
            />
          )
        );
      })}
    </svg>
  );
}

/** The world map again, cropped around one region. Coarse, so it shows where the region is and nothing finer. */
function LocatorMap({ hotspot: h }: { hotspot: Hotspot }) {
  const p = projectWorld(h.lng, h.lat);
  if (!p) return null;
  const size = 150;
  const x = Math.min(Math.max(p[0] - size / 2, 0), WORLD.width - size);
  const y = Math.min(Math.max(p[1] - size / 2, 0), WORLD.height - size);
  return (
    <svg viewBox={`${x} ${y} ${size} ${size}`} className="h-auto w-full" role="img" aria-label={`Map showing ${h.name}, ${countryName(h.country)}`}>
      <path d={WORLD_LAND} className="fill-zinc-200" />
      <path d={WORLD_BORDERS} className="fill-none stroke-white" strokeWidth={0.5} />
      <circle cx={p[0]} cy={p[1]} r={3} strokeWidth={0.7} className="fill-ink stroke-white" />
      <text
        x={p[0]}
        y={p[1] + 9}
        textAnchor="middle"
        className="fill-ink text-[4.8px] font-semibold [paint-order:stroke]"
        stroke="#ffffff"
        strokeWidth={1.4}
        strokeLinejoin="round"
      >
        {shortName(h)}
      </text>
    </svg>
  );
}

function RegionMap({ hotspots, selected, onSelect }: { hotspots: Hotspot[]; selected: string; onSelect: (id: string) => void }) {
  return (
    <svg viewBox={`0 0 ${INDIA.width} ${INDIA.height}`} className="h-auto w-full" role="group" aria-label="Map of India with selectable hotspots">
      <path d={INDIA_REGION_LAND} className="fill-zinc-100" />
      <path d={INDIA_OUTLINE} className="fill-zinc-200 stroke-white" strokeWidth={1} />
      {hotspots.map((h) => {
        const p = projectIndia(h.lng, h.lat);
        if (!p) return null;
        const on = selected === h.id;
        const [x, y] = p;
        // Labels point away from the middle, so neighbours at the same latitude do not collide.
        const west = x < INDIA.width / 2;
        return (
          <g
            key={h.id}
            role="button"
            tabIndex={0}
            aria-pressed={on}
            aria-label={h.name}
            onClick={() => onSelect(h.id)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              onSelect(h.id);
            }}
            className="group cursor-pointer outline-none"
          >
            <circle cx={x} cy={y} r={22} className="fill-transparent" />
            <circle cx={x} cy={y} r={on ? 9 : 7} strokeWidth={2} className={`stroke-white group-focus-visible:stroke-ink ${on ? "fill-ink" : "fill-amber-600"}`} />
            <text
              x={west ? x - 14 : x + 14}
              y={y + 5}
              textAnchor={west ? "end" : "start"}
              className={`fill-ink text-[14px] [paint-order:stroke] ${on ? "font-semibold" : ""}`}
              stroke="#f4f4f5"
              strokeWidth={4}
              strokeLinejoin="round"
            >
              {h.name.split(/[\s–-]/)[0]}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** Nothing here compares the measurement with a target as a ratio, or ties it to a factory. */
export function StudyContext({ s }: { s: Study }) {
  const facts: [string, string | null][] = [
    ["Sampling year", s.sampling_year ? String(s.sampling_year) : s.matrix ? "Not stated" : null],
    ["What was sampled", s.matrix ?? null],
    ["Location", s.location ?? null],
    [s.measured_api ? `${s.measured_api}, highest reported` : "Measured", s.measured_ng_l != null ? concentration(s.measured_ng_l) : s.matrix ? "No concentration measured" : null],
    ["WHO 2024 PNEC_res", s.who_pnec_res_ng_l != null ? ngl(s.who_pnec_res_ng_l) : null],
    ["WHO 2024 PNEC_eco", s.who_pnec_eco_ng_l != null ? ngl(s.who_pnec_eco_ng_l) : null],
    ["AMRIA 2026 PNEC-MIC", s.amria_pnec_mic_ng_l != null ? ngl(s.amria_pnec_mic_ng_l) : null],
    ["AMRIA 2026 PNEC-ENV", s.amria_pnec_env_ng_l != null ? ngl(s.amria_pnec_env_ng_l) : null],
  ];
  const known = facts.filter(([, v]) => v !== null);
  if (known.length === 0) return null;
  return (
    <dl className="mt-2 grid gap-x-6 gap-y-2 rounded-md border border-line bg-canvas p-3 sm:grid-cols-2">
      {known.map(([term, value]) => (
        <div key={term}>
          <dt className="text-[13px] text-ink-2">{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function HotspotDetail({ h }: { h: Hotspot }) {
  const factories = useDataset("factories");
  const factoryMap = dataOf(factories.state);
  const sites = useMemo(
    () =>
      Object.values(factoryMap ?? {})
        .filter((f) => f.hotspot_id === h.id)
        .sort((a, b) => b.ndc_count - a.ndc_count),
    [factoryMap, h.id],
  );
  return (
    <article id={h.id} className="card p-5 sm:p-6">
      <h2 className="text-xl font-semibold">{h.name}</h2>
      <p className="text-ink-2">
        {h.region}, {countryName(h.country)}
      </p>
      <p className="mt-3 max-w-[70ch]">{h.summary}</p>
      {!h.factory_count && !h.ndc_count ? (
        <p className="mt-5 border-y border-line py-4 text-sm">
          <span className="font-medium">No US product in this dataset is linked to a factory here.</span>{" "}
          <span className="text-ink-2">The region is included for its published water studies. It may still supply ingredients that no public record names.</span>
        </p>
      ) : (
      <dl className="mt-5 grid gap-4 border-y border-line py-4 sm:grid-cols-3">
        {(
          [
            ["US products linked here", h.ndc_count],
            ["of them antibiotics", h.antibiotic_ndc_count],
            ["FDA-registered factories", h.factory_count],
          ] as const
        ).map(([label, n]) => (
          <div key={label} className="flex flex-col-reverse">
            <dt className="text-sm text-ink-2">{label}</dt>
            <dd className="text-2xl font-semibold">{number(n ?? 0)}</dd>
          </div>
        ))}
      </dl>
      )}
      <p className="mt-4 text-sm">
        <span className="text-ink-2">Examined or detected in regional studies: </span>
        {h.key_contaminants.join(", ")}
      </p>

      <h3 className="mt-6 font-semibold">Published studies</h3>
      <p className="mt-1 max-w-[75ch] text-sm text-ink-2">
        Each measurement describes the place and water sampled that year. These areas have many manufacturers and other
        sources, so no result can be assigned to one factory. PNEC values are reference targets, not legal limits.
      </p>
      <ul className="mt-3 space-y-6">
        {h.studies.map((s, i) => (
          <li key={i} className="max-w-[75ch] text-sm">
            <p>
              <Source href={s.url}>{s.citation}</Source>
            </p>
            <p className="mt-0.5">{s.finding}</p>
            <StudyContext s={s} />
          </li>
        ))}
      </ul>

      {factories.state.status === "error" && (
        <div className="mt-6">
          <LoadError what="the factories in this region" message={factories.state.message} onRetry={factories.retry} />
        </div>
      )}
      {sites.length > 0 && (
        <details className="group mt-6 border-t border-line pt-4">
          <summary className="inline-flex min-h-8 items-center text-sm font-medium underline decoration-zinc-400 underline-offset-[3px]">
            Factories we place in this region ({sites.length})
          </summary>
          <p className="mt-2 text-sm text-ink-2">
            Placed by registered address. Being here is context, not a finding against the factory.
          </p>
          <ul className="mt-3 divide-y divide-line border-y border-line text-sm">
            {sites.map((f) => (
              <li key={f.fei} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  {/* Search holds every traced antibiotic but not every drug, so other sites could lead to an empty page. */}
                  {f.antibiotic_ndc_count > 0 ? (
                    <Link className="link font-medium" href={`/?q=${f.fei}`}>
                      {siteName(f)}
                    </Link>
                  ) : (
                    <span className="font-medium">{siteName(f)}</span>
                  )}
                  <span className="block text-ink-2">{plural(f.ndc_count, "US product")}</span>
                </span>
                <TierBadge tier={f.tier} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}

export function HotspotExplorer() {
  const { state, retry } = useDataset("hotspots");
  const [selected, setSelected] = useState<string | null>(null);
  const hotspots = dataOf(state);
  const fdaOnly = isFdaOnly(useBuildMode());

  // Deep links from the factory drawer, e.g. /hotspots#patancheru_bollaram.
  useEffect(() => {
    const read = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (hotspots?.some((h) => h.id === id)) setSelected(id);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [hotspots]);

  // The regions load after the page and push the sections below them down, so a link to one of those needs a second look.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (hotspots && id && !hotspots.some((h) => h.id === id)) document.getElementById(id)?.scrollIntoView();
  }, [hotspots]);

  if (state.status === "error") {
    return (
      <div className="shell">
        <LoadError what="the hotspot studies" message={state.message} onRetry={retry} />
      </div>
    );
  }
  if (state.status === "loading") {
    return (
      <div role="status" className="shell grid gap-5 lg:grid-cols-[420px_minmax(0,1fr)]">
        <span className="sr-only">Loading hotspots</span>
        <Skeleton className="h-[560px]" />
        <Skeleton className="h-[1100px]" />
      </div>
    );
  }
  const current = state.data.find((h) => h.id === selected) ?? state.data[0];
  if (!current) {
    return (
      <div className="shell">
        <p className="card p-5">
          {fdaOnly
            ? "This FDA-only build does not load the regional studies, so it lists no study regions. That is not a finding about any place."
            : "No hotspots in the dataset yet."}
        </p>
      </div>
    );
  }

  return (
    <div className="shell grid items-start gap-5 lg:grid-cols-[420px_minmax(0,1fr)]">
      <div className="card overflow-hidden lg:sticky lg:top-20">
        <div className="border-b border-line p-3">
          <WorldMap hotspots={state.data} selected={current.id} />
        </div>
        {inIndia(current) ? <RegionMap hotspots={state.data} selected={current.id} onSelect={setSelected} /> : <LocatorMap hotspot={current} />}
        <div role="group" aria-label="Choose a hotspot" className="border-t border-line">
          {state.data.map((h) => (
            <button
              key={h.id}
              type="button"
              aria-pressed={h.id === current.id}
              onClick={() => setSelected(h.id)}
              className="flex w-full items-baseline justify-between gap-3 border-b border-line px-4 py-2.5 text-left text-sm last:border-b-0 hover:bg-canvas focus-visible:-outline-offset-2 aria-pressed:bg-canvas aria-pressed:font-semibold"
            >
              <span>{shortName(h)}</span>
              <span className="shrink-0 font-normal text-ink-2">{h.ndc_count ? plural(h.ndc_count, "US product") : "Studies only"}</span>
            </button>
          ))}
        </div>
        <p className="border-t border-line px-4 py-2 text-xs text-ink-2">
          Markers are approximate area centers. Boundaries from Natural Earth, for orientation only.
        </p>
      </div>
      <HotspotDetail h={current} />
    </div>
  );
}
