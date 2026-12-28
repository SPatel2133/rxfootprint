"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { isFdaOnly } from "@/lib/buildMode";
import {
  ATLAS_GROUPS, EVIDENCE_KIND_LABEL, EVIDENCE_KIND_NOTE, EVIDENCE_KIND_SHORT, groupOf, inFilter, regionFeis, unifyAtlasRegions, WILKINSON_AREAS, type AtlasFilter, type AtlasRegion,
} from "@/lib/communities";
import { dataOf, useBuildMode, useDataset } from "@/lib/data";
import { replaceUrl } from "@/lib/drawerHistory";
import { countryName, number, plural, siteName } from "@/lib/format";
import { projectIndia } from "@/lib/geo/projections";
import { INDIA, INDIA_OUTLINE, INDIA_REGION_LAND } from "@/lib/geo/shapes";
import { MAX_MAP_FEIS, placedAt, regionTraceHref } from "@/lib/map";
import { concentration, ngl } from "@/lib/pnec";
import type { CommunityStudy, Study } from "@/lib/types";
import { CommunityAtlas, KindMark, Mark } from "./CommunityAtlas";
import { SiteLink } from "./SiteLink";
import { LoadError, Skeleton, Source, TierBadge } from "./ui";

/** A total across many drugs. It is never set beside a target, so it has a unit of its own. */
const microgram = (ngPerLitre: number) => `${number(ngPerLitre / 1000)} µg/L`;
const shortName = (r: AtlasRegion) => (r.kind === "antibiotic_hotspot" ? r.name.replace(/(,|\s+(Industrial|Pharmaceutical)).*$/i, "") : r.name);

/** What a place has, in a few words beside its name. */
function countLabel(r: AtlasRegion): string {
  if (r.kind === "regulatory_records") return "Permit records";
  if (r.kind === "mixed_river_burden") return r.wilkinson_rank ? `#${r.wilkinson_rank}/${WILKINSON_AREAS}` : "River survey";
  return r.ndc_count ? plural(r.ndc_count, "US product") : "Studies only";
}

function RegionMap({ regions, selected, onSelect }: { regions: AtlasRegion[]; selected: string; onSelect: (id: string) => void }) {
  return (
    <svg viewBox={`0 0 ${INDIA.width} ${INDIA.height}`} className="mx-auto h-[240px] w-full" role="group" aria-label="Map of India with selectable places">
      <path d={INDIA_REGION_LAND} className="fill-canvas" />
      <path d={INDIA_OUTLINE} className="fill-line stroke-white" strokeWidth={1} />
      {regions.map((h) => {
        const p = h.lat !== null && h.lng !== null ? projectIndia(h.lng, h.lat) : null;
        if (!p) return null;
        const on = selected === h.id;
        const [x, y] = p;
        // Labels point away from the middle, so neighbours at the same latitude do not collide, unless the edge would cut them.
        const west = x > INDIA.width / 3 && x < INDIA.width / 2;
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
            <circle cx={x} cy={y} r={30} className="fill-transparent" />
            <circle cx={x} cy={y} r={20} fill="none" strokeWidth={3} className="stroke-transparent group-focus-visible:stroke-ink" />
            <g transform={`translate(${x} ${y}) scale(1.7)`}>
              <Mark group={groupOf(h.kind).id} on={on} paper />
            </g>
            <text
              x={west ? x - 18 : x + 18}
              y={y + 7}
              textAnchor={west ? "end" : "start"}
              className={`fill-ink text-[22px] [paint-order:stroke] ${on ? "font-semibold" : ""}`}
              stroke="#ede8dd"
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

/** Nothing here compares the measurement with a target as a ratio, or ties it to a factory. A sum of drugs has no target at all. */
export function StudyContext({ s }: { s: Study & Partial<CommunityStudy> }) {
  const summed = s.cumulative_mean_ng_l != null || s.cumulative_max_ng_l != null;
  // Beside a sum of many drugs, a target has to say which one of them it is for.
  const target = (name: string) => (summed && s.measured_api ? `${name}, for ${s.measured_api} alone` : name);
  const facts: [string, string | null][] = [
    ["Sampling year", s.sampling_year ? String(s.sampling_year) : s.matrix ? "Not stated" : null],
    ["What was sampled", s.matrix ?? null],
    ["Location", s.location ?? null],
    [s.measured_api ? `${s.measured_api}, highest reported` : "Measured", s.measured_ng_l != null ? concentration(s.measured_ng_l) : s.matrix ? "No concentration measured" : null],
    ["All detected drugs added up, mean of the sites", s.cumulative_mean_ng_l != null ? microgram(s.cumulative_mean_ng_l) : null],
    ["All detected drugs added up, highest site", s.cumulative_max_ng_l != null ? microgram(s.cumulative_max_ng_l) : null],
    [target("WHO 2024 PNEC_res"), s.who_pnec_res_ng_l != null ? ngl(s.who_pnec_res_ng_l) : null],
    [target("WHO 2024 PNEC_eco"), s.who_pnec_eco_ng_l != null ? ngl(s.who_pnec_eco_ng_l) : null],
    [target("AMRIA 2026 PNEC-MIC"), s.amria_pnec_mic_ng_l != null ? ngl(s.amria_pnec_mic_ng_l) : null],
    [target("AMRIA 2026 PNEC-ENV"), s.amria_pnec_env_ng_l != null ? ngl(s.amria_pnec_env_ng_l) : null],
  ];
  const known = facts.filter(([, v]) => v !== null);
  if (known.length === 0) return null;
  return (
    <dl className="mt-2 grid gap-x-6 gap-y-2 rounded-card border border-line bg-canvas p-3 sm:grid-cols-2">
      {known.map(([term, value]) => (
        <div key={term}>
          <dt className="text-[13px] text-ink-2">{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const BASIS: Record<CommunityStudy["basis_reviewed"], string> = { full_text: "Full text reviewed", abstract: "Abstract reviewed" };

function StudyItem({ s }: { s: Study & Partial<CommunityStudy> }) {
  const ids = [s.pmid && `PMID ${s.pmid}`, s.pmcid].filter(Boolean).join(" · ");
  return (
    <li className="max-w-[75ch] text-sm">
      <p>
        <Source href={s.url}>{s.citation}</Source>
      </p>
      {s.basis_reviewed && (
        <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-2">
          <span data-basis={s.basis_reviewed} className="rounded-card border border-line-strong px-1.5 text-xs leading-5">{BASIS[s.basis_reviewed]}</span>
          {ids && <span className="font-mono text-xs">{ids}</span>}
          {s.data_url && <Source href={s.data_url}>Data release</Source>}
        </p>
      )}
      <p className="mt-0.5">{s.finding}</p>
      <StudyContext s={s} />
    </li>
  );
}

function Stats({ items }: { items: (readonly [label: string, value: string])[] }) {
  return (
    <dl data-place-stats className={`mt-5 grid gap-4 border-y border-line py-4 ${items.length > 3 ? "grid-cols-2 sm:grid-cols-4" : "sm:grid-cols-3"}`}>
      {items.map(([label, value]) => (
        <div key={label} className="flex flex-col-reverse justify-end">
          <dt className="text-sm text-ink-2">{label}</dt>
          <dd className="text-2xl font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The figures that suit the kind of evidence. A river survey gets no factory count, and a permit summary no measurement. */
function PlaceStats({ r }: { r: AtlasRegion }) {
  if (r.kind === "mixed_river_burden") {
    const top = r.studies.find((s) => s.measured_api && s.measured_ng_l != null);
    return (
      <>
        <Stats
          items={[
            ...(r.wilkinson_rank ? [[`of ${WILKINSON_AREAS} areas surveyed, by mean total`, `#${r.wilkinson_rank}`] as const] : []),
            ...(r.cumulative_mean_ng_l != null ? [["all detected drugs added up, mean of the sites", microgram(r.cumulative_mean_ng_l)] as const] : []),
            ...(r.cumulative_max_ng_l != null ? [["all detected drugs added up, highest site", microgram(r.cumulative_max_ng_l)] as const] : []),
          ]}
        />
        <p className="mt-3 text-sm">
          {top && <>Highest single drug: <span className="font-medium">{top.measured_api}, {ngl(top.measured_ng_l)}</span>. </>}
          <span className="text-ink-2">No discharge target exists for a total of many drugs, so we compare it with none.</span>
        </p>
      </>
    );
  }
  if (r.kind === "regulatory_records") {
    return (
      <Stats
        items={[
          ["FDA-registered factories", number(r.factory_count)],
          ["matched to an EPA ECHO record", number(r.epa_echo_count ?? 0)],
          ["with an EPA compliance flag", number(r.epa_flagged_count ?? 0)],
          ["with a TRI 2025 report", number(r.tri_2025_count ?? 0)],
        ]}
      />
    );
  }
  if (!r.factory_count && !r.ndc_count) {
    return (
      <p className="mt-5 border-y border-line py-4 text-sm">
        <span className="font-medium">No US product in this dataset is linked to a factory here.</span>{" "}
        <span className="text-ink-2">The place is included for its published water studies. It may still supply ingredients that no public record names.</span>
      </p>
    );
  }
  return (
    <Stats
      items={[
        ["US products linked here", number(r.ndc_count ?? 0)],
        ["of them antibiotics", number(r.antibiotic_ndc_count ?? 0)],
        ["FDA-registered factories", number(r.factory_count ?? 0)],
      ]}
    />
  );
}

/** Exported for tests, which read every record as the page shows it. */
export function PlaceDossier({ r }: { r: AtlasRegion }) {
  const factories = useDataset("factories");
  const factoryMap = dataOf(factories.state);
  const feis = useMemo(() => regionFeis(r, factoryMap), [r, factoryMap]);
  const sites = useMemo(() => feis.flatMap((fei) => factoryMap?.[fei] ?? []).sort((a, b) => b.ndc_count - a.ndc_count), [feis, factoryMap]);
  const placed = sites.filter((f) => placedAt(f)).length;
  const basis = r.kind !== "antibiotic_hotspot" ? r.coord_basis : null;
  const cleanup = r.kind === "regulatory_cleanup";
  const targets = r.studies.some((s) => [s.who_pnec_res_ng_l, s.who_pnec_eco_ng_l, s.amria_pnec_mic_ng_l, s.amria_pnec_env_ng_l].some((n) => n != null));
  return (
    <article id={r.id} data-kind={r.kind} className="card min-w-0 scroll-mt-6 p-5 sm:scroll-mt-0 sm:p-6">
      <p className="flex items-center gap-2">
        <KindMark kind={r.kind} />
        <span className="kicker text-ink">{EVIDENCE_KIND_LABEL[r.kind]}</span>
      </p>
      <h2 className="mt-2 text-[28px] break-words sm:text-[34px]">{r.name}</h2>
      <p className="mt-1 text-ink-2">
        {r.region}, {countryName(r.country)}
      </p>
      <p data-scope-note className="mt-4 max-w-[75ch] border-l-2 border-ink bg-canvas px-4 py-3 text-sm font-medium">{EVIDENCE_KIND_NOTE[r.kind]}</p>
      <p className="mt-4 max-w-[70ch]">{r.summary}</p>
      <PlaceStats r={r} />
      {r.key_contaminants.length > 0 && (
        <p className="mt-4 text-sm">
          <span className="text-ink-2">{cleanup ? "Solvents and other chemicals named in the records: " : "Examined or detected in regional studies: "}</span>
          {r.key_contaminants.join(", ")}
        </p>
      )}
      <p data-coord-basis className="mt-2 text-[13px] text-ink-2">
        {r.lat === null || r.lng === null ? "No area marker: the studies do not name the sampled plants." : `Area marker: ${basis ?? "approximate center of the region"}.`}
      </p>

      {r.studies.length > 0 && (
        <>
          <h3 className="mt-6 font-semibold">{cleanup ? "Agency records and studies" : "Published studies"}</h3>
          <p className="mt-1 max-w-[75ch] text-sm text-ink-2">
            {cleanup
              ? "These describe soil and groundwater at past or present industrial sites. They do not measure medicines."
              : "Each measurement describes the place and water sampled that year. These areas have many possible sources, so no result can be assigned to one factory."}
            {targets && " PNEC values are reference targets for one antibiotic each, not legal limits."}
          </p>
          <ul className="mt-3 space-y-6">
            {r.studies.map((s, i) => <StudyItem key={i} s={s} />)}
          </ul>
        </>
      )}

      {factories.state.status === "error" && r.kind !== "mixed_river_burden" && (
        <div className="mt-6">
          <LoadError what="the factories in this region" message={factories.state.message} onRetry={factories.retry} />
        </div>
      )}
      {sites.length > 0 && (
        <div className="mt-6 border-t border-line pt-4">
          {placed > 0 ? (
            <SiteLink data-region-trace href={regionTraceHref(r.id, sites.map((f) => f.fei))} className="btn">Trace linked sites on 3D globe →</SiteLink>
          ) : (
            <p className="text-sm text-ink-2">{sites.length === 1 ? "The linked site has" : "None of the linked sites has"} {sites.length === 1 ? "no" : "a"} known map point, so the globe cannot show {sites.length === 1 ? "it" : "them"}.</p>
          )}
          {placed > 0 && placed < sites.length && <p className="mt-2 text-[13px] text-ink-2">{number(placed)} of {number(sites.length)} have a known map point.</p>}
          {sites.length > MAX_MAP_FEIS && <p className="mt-2 text-[13px] text-ink-2">The globe link holds the first {MAX_MAP_FEIS}.</p>}
          <details className="group mt-3">
            <summary className="inline-flex min-h-8 items-center text-sm font-medium underline decoration-line-strong underline-offset-[3px]">
              Factories we place in this region ({sites.length})
            </summary>
            <p className="mt-2 text-sm text-ink-2">
              Placed by registered address. Being here is context, not a finding against the factory.
            </p>
            <ul className="mt-3 divide-y divide-line border-y border-line text-sm">
              {sites.map((f) => (
                <li key={f.fei} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="min-w-0">
                    {/* Search holds every traced antibiotic but not every drug, so other sites could lead to an empty page. */}
                    {f.antibiotic_ndc_count > 0 ? (
                      <Link className="link font-medium" href={`/?q=${f.fei}`}>
                        {siteName(f)}
                      </Link>
                    ) : (
                      <span className="font-medium">{siteName(f)}</span>
                    )}
                    <span className="block text-ink-2">
                      {plural(f.ndc_count, "US product")} · <SiteLink href={`/map?fei=${f.fei}`} className="link" aria-label={`${siteName(f)}, site record on the map page`}>{placedAt(f) ? "On the map" : "Site record"}</SiteLink>
                    </span>
                  </span>
                  <TierBadge tier={f.tier} />
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}
    </article>
  );
}

const hashId = (): string => {
  const raw = window.location.hash.slice(1);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
};

const FILTERS: { id: AtlasFilter; label: string }[] = [{ id: "all", label: "All" }, ...ATLAS_GROUPS];

export function HotspotExplorer() {
  const hotspots = useDataset("hotspots");
  const communities = useDataset("communities");
  const factories = useDataset("factories").state.status; // the record grows by its list of sites
  const [selected, setSelected] = useState<string | null>(null);
  const [filter, setFilter] = useState<AtlasFilter>("all");
  const [jump, setJump] = useState<{ id: string } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const fdaOnly = isFdaOnly(useBuildMode());
  const regions = useMemo(() => unifyAtlasRegions(dataOf(hotspots.state), dataOf(communities.state)), [hotspots.state, communities.state]);

  /** The reader has moved the page, so a file that arrives late must not move it back. */
  const moved = useRef(false);
  useEffect(() => {
    const mark = () => void (moved.current = true);
    const events = ["wheel", "touchmove", "keydown", "pointerdown"] as const;
    for (const e of events) window.addEventListener(e, mark, { passive: true });
    return () => events.forEach((e) => window.removeEventListener(e, mark));
  }, []);

  // Deep links from a factory, a cabinet or another site, e.g. /hotspots#pk_lahore. The filter must not hide what a link names.
  const followed = useRef<string | null>(null);
  useEffect(() => {
    const follow = () => {
      const id = hashId();
      const region = regions.find((r) => r.id === id);
      if (!region) return;
      followed.current = id;
      setSelected(id);
      setFilter((f) => (inFilter(region, f) ? f : "all"));
      setJump({ id });
    };
    const id = hashId();
    if (followed.current !== id && !moved.current) follow();
    else if (followed.current === null && selected === null) {
      // The place came after the reader had moved: choose it, and leave the page where it is.
      if (regions.some((r) => r.id === id)) setSelected(id);
    }
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
    // `selected` is read once, as the files arrive.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regions]);
  useEffect(() => {
    if (jump) document.getElementById(jump.id)?.scrollIntoView();
  }, [jump]);

  // The places load after the page and push the sections below them down, so a link to one of those needs a second look.
  useEffect(() => {
    const id = hashId();
    if (regions.length > 0 && id && !moved.current && !regions.some((r) => r.id === id)) document.getElementById(id)?.scrollIntoView();
  }, [regions, factories]);

  const shown = regions.filter((r) => inFilter(r, filter));
  const current = shown.find((r) => r.id === selected) ?? shown[0] ?? regions[0];
  const currentId = current?.id;
  // Keeps the chosen name in view inside its own list, without moving the page.
  useEffect(() => {
    const box = list.current;
    const row = box?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (!box || !row) return;
    if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight;
  }, [currentId, filter, regions]);

  const errors = [
    { what: "the antibiotic study regions", ...hotspots },
    { what: "the other studied places and permit records", ...communities },
  ].flatMap(({ what, state, retry }) => (state.status === "error" ? [<LoadError key={what} what={what} message={state.message} onRetry={retry} />] : []));
  const loading = hotspots.state.status === "loading" || communities.state.status === "loading";

  if (!current) {
    if (loading) {
      return (
        <div role="status" className="shell space-y-5">
          <span className="sr-only">Loading the documented places</span>
          <Skeleton className="h-[480px] lg:h-[760px]" />
          <div className="grid gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
            <Skeleton className="h-[480px]" />
            <Skeleton className="h-[1100px]" />
          </div>
        </div>
      );
    }
    return (
      <div className="shell space-y-3">
        {errors.length > 0 ? errors : (
          <p className="card p-5">
            {fdaOnly
              ? "This FDA-only build does not load the regional studies, so it lists no study regions, cleanup records or permit hubs. That is not a finding about any place."
              : "No documented places in the dataset yet."}
          </p>
        )}
      </div>
    );
  }

  const choose = (id: string) => {
    setSelected(id);
    replaceUrl(`#${id}`); // so the address can be shared, and a reload shows the same place
  };
  const pick = (next: AtlasFilter) => {
    setFilter(next);
    const left = regions.filter((r) => inFilter(r, next));
    if (left.length > 0 && !left.some((r) => r.id === current.id)) choose(left[0]!.id);
  };
  /** On a phone the record stands below the list, out of sight. */
  const chooseInList = (id: string) => {
    choose(id);
    if (window.matchMedia("(width < 64rem)").matches) setJump({ id });
  };
  const partial = loading ? "Loading the other places…" : errors.length > 0 ? "Incomplete: some places did not load." : null;

  return (
    <div className="shell space-y-5">
      <CommunityAtlas all={regions} regions={shown} current={current} partial={partial} onSelect={choose} />
      {errors}
      <div role="group" aria-label="Filter by kind of evidence" className="flex flex-wrap gap-1.5">
        {FILTERS.map((f) => {
          const n = regions.filter((r) => inFilter(r, f.id)).length;
          return (
            <button
              key={f.id}
              type="button"
              data-filter={f.id}
              aria-pressed={filter === f.id}
              disabled={n === 0}
              onClick={() => pick(f.id)}
              className="chip min-h-10 gap-2 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {f.label} <span className="font-mono text-[12.5px]">{n}</span>
            </button>
          );
        })}
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
        <div className="card min-w-0 overflow-hidden lg:sticky lg:top-32">
          <div ref={list} role="group" aria-label="Choose a place" className="relative max-h-[420px] divide-y divide-line overflow-y-auto lg:max-h-[min(420px,calc(100dvh-420px))] lg:min-h-[240px]">
            {shown.map((r) => (
              <button
                key={r.id}
                type="button"
                aria-pressed={r.id === current.id}
                onClick={() => chooseInList(r.id)}
                className="flex min-h-10 w-full items-start gap-2.5 px-4 py-2 text-left text-sm hover:bg-canvas focus-visible:-outline-offset-2 aria-pressed:bg-canvas aria-pressed:font-semibold"
              >
                <span className="min-w-0 flex-1">{shortName(r)}</span>
                <KindMark kind={r.kind} className="order-first mt-1" />
                <span className="shrink-0 text-right font-normal text-ink-2">
                  {countLabel(r)}
                  <span className="block text-xs">{EVIDENCE_KIND_SHORT[r.kind]}</span>
                </span>
              </button>
            ))}
            {loading && <div className="space-y-4 p-4">{Array.from({ length: 7 }, (_, i) => <Skeleton key={i} className="h-5" />)}</div>}
          </div>
          {current.country === "IN" && (
            <div className="border-t border-line">
              <RegionMap regions={shown.filter((r) => r.country === "IN")} selected={current.id} onSelect={choose} />
            </div>
          )}
          <p className="border-t border-line px-4 py-2 text-xs text-ink-2">
            Markers are approximate area centers. Boundaries from Natural Earth, for orientation only.
          </p>
        </div>
        <PlaceDossier r={current} />
      </div>
    </div>
  );
}
