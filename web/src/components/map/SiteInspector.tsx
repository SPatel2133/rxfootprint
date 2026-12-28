"use client";

import { ArrowLeft, ChevronLeft, ChevronRight, LocateFixed } from "lucide-react";
import { useMemo } from "react";
import { EVIDENCE_KIND_LABEL, isPlaceStudy } from "@/lib/communities";
import { NO_SWITCH_NOTE } from "@/lib/brands";
import { number, date, place, plural, siteName, titleCase } from "@/lib/format";
import { DISC_NOTE, drugsAt, isExact, mapHref, mapTier, nearText, placedAt, precisionText, UNCONFIRMED_LABEL, uncertaintyKm, zoomCaps } from "@/lib/map";
import { certificatesOf } from "@/lib/evidence";
import { siteTierMeaning } from "@/lib/tiers";
import type { Community, Drug, Factory, FactoryLink, GeoSummary } from "@/lib/types";
import type { Mode } from "@/lib/buildMode";
import { useCopy } from "@/lib/useCopy";
import { EpaRecord } from "../EpaRecord";
import { CertificateScope } from "../Evidence";
import { RegulatoryOrders, WastewaterDestination } from "../Orders";
import { EprtrArchive, TriRecord } from "../SiteRecords";
import { Fact, LevelTag, Skeleton, Source, TierBadge } from "../ui";
import { SiteMark } from "./SiteMark";

const DRUGS_SHOWN = 8;

const Block = ({ children }: { children: React.ReactNode }) => <div className="mt-4 border-t border-line pt-4">{children}</div>;

/** Coordinates to the detail we can stand behind: a street to about 10 m, an area to about 1 km. */
const osmLink = (f: Factory) => {
  const at = placedAt(f)!;
  const zoom = isExact(f) ? 16 : 11;
  return `https://www.openstreetmap.org/${isExact(f) ? `?mlat=${at.lat}&mlon=${at.lng}` : ""}#map=${zoom}/${at.lat}/${at.lng}`;
};
/** By the registered address, not by our point, which for most sites is only an area. */
const googleLink = (f: Factory) => {
  const address = f.registered_address ?? [f.address, f.city, f.region, f.country].filter(Boolean).join(", ");
  return f.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}` : null;
};

export interface TracedDrugContext {
  drug: Drug;
  index: number;
  total: number;
  roleLabel: string | null;
  onPrev: () => void;
  onNext: () => void;
  onShowAll: () => void;
}

/** All that the records hold on one site. Nothing here is about a product, except the list of products itself. */
export function SiteInspector({ factory: f, sharing, geo, drugs, drugsFailed, asOf, buildMode, backLabel, onBack, onZoom, onShowSharing, tracedDrug = null, onTraceDrug, communities = [] }: {
  factory: Factory;
  /** Every site at the same point, this one included. */
  sharing: Factory[];
  geo: GeoSummary | null;
  /** Null while the index loads. */
  drugs: Drug[] | null;
  drugsFailed: boolean;
  asOf: string;
  buildMode: Mode;
  /** Names the list that the reader came from. */
  backLabel: string;
  onBack: () => void;
  /** Null for a site with no point, and where there is no map to zoom. */
  onZoom: ((zoom: number) => void) | null;
  onShowSharing: () => void;
  tracedDrug?: TracedDrugContext | null;
  onTraceDrug?: (drugName: string) => void;
  /** Every record of a place that lists this site. */
  communities?: Community[];
}) {
  const tier = mapTier(f);
  const places = communities.filter((c) => isPlaceStudy(c) && c.id !== f.hotspot_id);
  const stateRecords = communities.filter((c) => !isPlaceStudy(c));
  const where = precisionText(f);
  const caps = zoomCaps(f);
  const km = uncertaintyKm(f, geo);
  const sample = placedAt(f) && geo?.source_error_km[placedAt(f)!.source];
  const linked = useMemo(() => (drugs ? drugsAt(f.fei, drugs) : null), [drugs, f.fei]);
  const google = googleLink(f);
  const echo = f.epa_echo;
  const evidence = f.evidence.filter((e) => e.source_url !== echo?.source_url && !(certificatesOf(f).length > 0 && e.level === "facility_verified"));
  const { copied, copy } = useCopy(typeof window === "undefined" ? "" : window.location.origin + mapHref({ fei: f.fei }));
  return (
    <article aria-labelledby="site-name" data-site={f.fei} className="px-4 pt-2 pb-8">
      <div className="-mx-2 flex items-center justify-between">
        <button type="button" onClick={onBack} className="inline-flex min-h-9 items-center gap-1.5 rounded-card px-2 text-sm font-medium text-ink-2 hover:text-ink">
          <ArrowLeft className="size-4" aria-hidden="true" /> {backLabel}
        </button>
        <button type="button" onClick={() => void copy()} className="inline-flex min-h-9 items-center rounded-card px-2 text-sm font-medium text-ink-2 hover:text-ink">
          <span aria-live="polite">{copied === null ? "Copy link" : copied ? "Copied" : "Copy failed"}</span>
        </button>
      </div>
      {tracedDrug && (
        <div data-trace-stepper className="mt-2 rounded-card border border-line-strong bg-canvas px-3 py-2 text-[13px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 font-medium">
              Tracing <span className="inline-block first-letter:uppercase">{tracedDrug.drug.generic_name}</span> <span className="font-mono text-[12px] text-ink-2">({tracedDrug.drug.ndc})</span>
            </span>
            <span className="shrink-0 font-medium text-ink-2">
              Site {tracedDrug.index + 1} of {tracedDrug.total}
            </span>
          </div>
          {tracedDrug.roleLabel && (
            <p className="mt-1 text-[12.5px] text-ink-2">
              Role for this NDC: <span className="font-medium text-ink">{tracedDrug.roleLabel}</span>
            </p>
          )}
          <div className="mt-2 flex items-center gap-1.5">
            <button type="button" onClick={tracedDrug.onPrev} disabled={tracedDrug.total <= 1 || tracedDrug.index <= 0} className="btn min-h-8 gap-1 px-2 text-[12px]">
              <ChevronLeft className="size-3.5" aria-hidden="true" /> Prev
            </button>
            <button type="button" onClick={tracedDrug.onNext} disabled={tracedDrug.total <= 1 || tracedDrug.index >= tracedDrug.total - 1} className="btn min-h-8 gap-1 px-2 text-[12px]">
              Next <ChevronRight className="size-3.5" aria-hidden="true" />
            </button>
            <button type="button" onClick={tracedDrug.onShowAll} className="link ml-auto min-h-8 px-1 text-[12px] font-medium">
              All {tracedDrug.total}
            </button>
          </div>
        </div>
      )}
      <h2 id="site-name" tabIndex={-1} className="mt-2 text-[22px] leading-tight outline-none">{siteName(f)}</h2>
      <p className="text-sm text-ink-2">{place(f)}</p>
      <p className="mt-2.5">
        <TierBadge tier={tier} />
      </p>
      <p className="mt-2 text-sm text-ink-2">
        {tier === "bsi_certified" ? "BSI certified this site for the antibiotics its certificates name. They do not cover everything made here." : siteTierMeaning(tier, f, buildMode)}
      </p>

      <Block>
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <span style={{ color: "var(--color-ink-2)" }} className="contents"><SiteMark factory={f} plain /></span>
          {where.badge}
        </h3>
        {nearText(f) && <p className="mt-1 text-sm font-medium">{nearText(f)}.</p>}
        <p className="mt-1 text-sm">{where.caveat.replace(/\.$/, "")}.</p>
        {where.source && (
          <p className="mt-1 text-[13px] text-ink-2">
            Point from {where.source}.{" "}
            {km !== null && sample && (
              <>
                Rough guide from a small check: of {sample.n} points from this source, 9 in 10 lay within {km.toFixed(1)} km. The disc on the map shows that distance. {DISC_NOTE}.
              </>
            )}
          </p>
        )}
        <dl className="mt-2">
          <Fact term="Address">{f.registered_address ?? (f.address ? [f.address, f.city, f.region].filter(Boolean).join(", ") : <span className="text-ink-2">None in FDA’s current file</span>)}</Fact>
          <Fact term="FDA facility ID"><span className="font-mono text-[13px]">{f.fei}</span></Fact>
          <Fact term="Registration">
            {f.registration_active === false ? "Not in FDA’s current file" : f.registration_expiration_date ? `Active, expires ${date(f.registration_expiration_date)}` : "Active"}
            {(f.registered_operations?.length ?? 0) > 0 && (
              <span className="block text-[13px] text-ink-2">Registered for: {f.registered_operations!.map((o) => titleCase(o).replace(/\bApi\b/g, "API")).join(", ")}</span>
            )}
          </Fact>
          <WastewaterDestination factory={f} />
        </dl>
        {sharing.length > 1 && (
          <button type="button" onClick={onShowSharing} className="link mt-1 inline-flex min-h-8 items-center text-sm font-medium">
            {plural(sharing.length, "site")} share this location
          </button>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {caps && onZoom && (
            <button type="button" className="btn min-h-9 px-3" onClick={() => onZoom(caps.auto)}>
              <LocateFixed className="size-4" aria-hidden="true" /> Zoom to site
            </button>
          )}
          {caps && onZoom && caps.max > caps.auto && !isExact(f) && (
            <button type="button" className="link min-h-9" onClick={() => onZoom(caps.max)}>Closer</button>
          )}
          {placedAt(f) && <Source href={osmLink(f)}>OpenStreetMap</Source>}
          {google && <Source href={google}>Google Maps</Source>}
          {echo && <Source href={echo.source_url}>EPA ECHO</Source>}
        </div>
      </Block>

      <Block>
        <h3 className="text-sm font-semibold">Products linked to this site</h3>
        <p className="mt-1 text-sm text-ink-2">
          {plural(f.ndc_count, "product")} in the dataset, {number(f.antibiotic_ndc_count)} of them antibiotics.
        </p>
        {linked === null && !drugsFailed && (
          <div role="status" className="mt-2 space-y-2">
            <span className="sr-only">Loading the products</span>
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        )}
        {drugsFailed && <p className="mt-2 text-sm">The product list did not load. <a href={`/?q=${f.fei}`} className="link">Look the site up instead</a>.</p>}
        {linked && linked.length > 0 && (
          <>
            <ul className="mt-2 divide-y divide-line border-y border-line text-sm">
              {linked.slice(0, DRUGS_SHOWN).map((d) => (
                <li key={d.name} className="flex items-center gap-2 py-1.5">
                  <a href={`/?q=${encodeURIComponent(`${d.name} ${f.fei}`)}`} className="flex min-h-9 min-w-0 flex-1 items-baseline justify-between gap-2 rounded-card px-1 py-1 hover:bg-canvas">
                    <span className="min-w-0">
                      <span className="link block truncate first-letter:uppercase">{d.name}</span>
                      {d.brands.length > 0 && <span data-brand-hint className="block text-[12px] text-ink-2">Related brand name{d.brands.length > 1 ? "s" : ""}: {d.brands.join(", ")}</span>}
                      {d.unconfirmed && <span className="mt-0.5 block text-[12px] font-medium text-amber-900">{UNCONFIRMED_LABEL[d.unconfirmed]}</span>}
                    </span>
                    <span className="shrink-0 text-[12.5px] text-ink-2">{plural(d.count, "NDC")}</span>
                  </a>
                  {onTraceDrug && (
                    <button
                      type="button"
                      onClick={() => onTraceDrug(d.name)}
                      aria-label={`Trace ${d.name} on map`}
                      className="inline-flex min-h-8 shrink-0 items-center rounded-card border border-line bg-surface px-2.5 text-[12px] font-medium text-ink-2 transition-colors hover:border-ink hover:text-ink"
                    >
                      Trace
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {linked.slice(0, DRUGS_SHOWN).some((d) => d.brands.length > 0) && <p className="mt-1 text-[12.5px] text-ink-2">A related name does not mean that the brand is made here. {NO_SWITCH_NOTE}</p>}
            <a href={`/?q=${f.fei}`} className="link mt-1 inline-flex min-h-9 items-center text-sm font-medium">
              {linked.length > DRUGS_SHOWN ? `See all ${number(linked.length)} drugs in the lookup` : "Open in the drug lookup"}
            </a>
          </>
        )}
        {linked?.length === 0 && <p className="mt-1 text-sm text-ink-2">None of them is in the searchable US prescription index.</p>}
      </Block>

      <CertificateScope link={{ fei: f.fei } as FactoryLink} factory={f} asOf={asOf} />

      {evidence.length > 0 && (
        <Block>
          <h3 className="text-sm font-semibold">Evidence</h3>
          <ul className="mt-2 space-y-4">
            {evidence.map((e, i) => (
              <li key={i} className="text-sm">
                <LevelTag level={e.level} />
                <p className="mt-1 font-medium">{e.title}</p>
                <p className="mt-0.5 text-ink-2">{e.summary}</p>
                <p className="mt-1">
                  <Source href={e.source_url}>{e.source_name}</Source>
                  <span className="text-ink-2">, checked {date(e.retrieved_at)}</span>
                </p>
              </li>
            ))}
          </ul>
        </Block>
      )}
      {echo && (
        <Block>
          <EpaRecord echo={echo} flagged={tier === "epa_flagged"} checked={f.evidence.find((e) => e.source_url === echo.source_url)?.retrieved_at} />
        </Block>
      )}
      {f.tri_2025 && <Block><TriRecord tri={f.tri_2025} /></Block>}
      {(f.regulatory_orders?.length ?? 0) > 0 && <Block><RegulatoryOrders factory={f} /></Block>}
      {f.eprtr_archive && <Block><EprtrArchive archive={f.eprtr_archive} /></Block>}
      {(f.hotspot_id || places.length > 0 || stateRecords.length > 0) && (
        <Block>
          <div data-site-communities className="space-y-1.5 text-sm">
            {f.hotspot_id && (
              <p>
                <a href={`/hotspots#${f.hotspot_id}`} className="link">See the regional studies for this area</a>
              </p>
            )}
            {places.map((c) => (
              <p key={c.id}>
                <a href={`/hotspots#${c.id}`} className="link">{c.name}</a>{" "}
                <span className="text-ink-2">· {EVIDENCE_KIND_LABEL[c.evidence_kind]}. It describes the area, not this site.</span>
              </p>
            ))}
            {stateRecords.map((c) => (
              <p key={c.id} data-state-records className="text-[13px] text-ink-2">
                Also counted in <a href={`/hotspots#${c.id}`} className="link">{c.name}</a>, a summary of state permit and TRI records, not a water study.
              </p>
            ))}
          </div>
        </Block>
      )}
    </article>
  );
}
