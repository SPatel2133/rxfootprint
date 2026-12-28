"use client";

import { ChevronRight, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { NO_SWITCH_NOTE } from "@/lib/brands";
import { API_STATUS_LABEL, cabinetPath, cabinetTweetText, exampleNote, GAP_CAVEAT, NOT_ADVICE, UNCONFIRMED_TAG, unconfirmedNote, type CabinetItemSummary, type CabinetSummary as Summary } from "@/lib/cabinet";
import type { LinkedPlace } from "@/lib/communities";
import { countryName, number, plural } from "@/lib/format";
import { feisHref, MAX_MAP_FEIS } from "@/lib/map";
import { CARD_HEIGHT, CARD_WIDTH, canvasToDataUrl, drawCard, renderCabinetCard } from "@/lib/shareCard";
import { SITE_FLAG } from "@/lib/tiers";
import type { Drug } from "@/lib/types";
import { KindMark } from "./CommunityAtlas";
import { Bar, makerSegments } from "./EverydayGapChart";
import { CopyLink, PostToX, SaveCard, ShareCard } from "./ShareControls";
import { SiteLink } from "./SiteLink";
import { Skeleton } from "./ui";

const UNKNOWN = "Country unknown";

function Stat({ value, label, note }: { value: string; label: string; note: string }) {
  return (
    <div className="border-t-2 border-ink bg-canvas p-3 sm:p-4">
      <dt className="text-[13px] leading-5 font-medium">{label}</dt>
      <dd className="mt-1 font-serif text-[28px] leading-tight tracking-[-0.02em] sm:text-[34px]">{value}</dd>
      <dd className="mt-1 text-[13px] leading-5 text-ink-2">{note}</dd>
    </div>
  );
}

function Stats({ summary: s }: { summary: Summary }) {
  const countries = s.countries.filter((c) => c.country !== UNKNOWN).length;
  return (
    <dl data-cabinet-stats className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat value={`${s.linkedItems} of ${s.totalItems}`} label="Linked to a factory" note={`${s.unlinkedItems} with no factory on record`} />
      <Stat value={number(countries)} label={countries === 1 ? "Country" : "Countries"} note={`${plural(s.uniqueFeis.length, "linked site")}${countries < s.countries.length ? ", some with no country listed" : ""}`} />
      <Stat value={`${s.siteRecordsComplete ? "" : "At least "}${s.siteRecordsCount} of ${s.totalItems}`} label="Site-level EPA, TRI or E-PRTR record" note="Products with a record for a whole linked site, not for the drug" />
      <Stat value={number(s.drugSpecificWastewaterCount)} label="Drug-specific factory wastewater results" note="None found in the sources we checked" />
    </dl>
  );
}

const STATUS_STYLE: Record<CabinetItemSummary["apiStatus"], string> = {
  named: "border-indigo-200 bg-indigo-50 text-indigo-900",
  checkedNotNamed: "border-line-strong bg-canvas text-ink",
  notCheckedYet: "border-dashed border-line-strong bg-surface text-ink",
  unlinked: "border-dashed border-line-strong bg-surface text-ink",
};

function Item({ item, drug, onOpen, onRemove }: { item: CabinetItemSummary; drug: Drug; onOpen: () => void; onRemove: () => void }) {
  return (
    <li className="flex items-start gap-1 pr-2">
      <button type="button" data-ndc={item.ndc} onClick={onOpen} className="flex min-w-0 grow items-start justify-between gap-2 p-3 text-left text-sm hover:bg-canvas focus-visible:-outline-offset-2 sm:p-4">
        <span className="min-w-0">
          <span className="block font-semibold break-words">{item.title}</span>
          <span className="block break-words text-ink-2">{item.subtitle}</span>
          <span className="block font-mono text-[13px] text-ink-2">{item.ndc}</span>
          {item.example && <span data-example-item className="block text-[13px] font-medium text-amber-900">Example listing. Match it to your bottle.</span>}
          {item.brandNote && <span className="block text-[13px]">{item.brandNote}</span>}
          <span className="mt-1.5 flex flex-wrap gap-1.5 text-[12.5px] leading-5">
            <span data-api-status={item.apiStatus} className={`rounded-card border px-2 ${STATUS_STYLE[item.apiStatus]}`}>
              {item.apiStatus !== "unlinked" && "Ingredient maker: "}{API_STATUS_LABEL[item.apiStatus]}
            </span>
            {item.countryList.map((c) => <span key={c} className="rounded-card border border-line bg-canvas px-1.5">{c}</span>)}
            {item.unconfirmedOnly && <span data-unconfirmed className="rounded-card border border-amber-300 bg-amber-50 px-1.5 text-amber-950">{UNCONFIRMED_TAG}</span>}
            {item.flags.map((flag) => (
              <span key={flag} data-site-flag={flag} className={`rounded-card border px-1.5 ${flag === "epa_screening" ? "border-rose-200 bg-rose-50 text-rose-800" : "border-line-strong bg-surface"}`}>{SITE_FLAG[flag].label}</span>
            ))}
          </span>
        </span>
        <ChevronRight className="mt-0.5 size-4 shrink-0 text-ink-2" aria-hidden="true" />
      </button>
      <button type="button" aria-label={`Remove ${item.title}, ${drug.labeler}`} title="Remove" onClick={onRemove} className="btn mt-2.5 size-10 shrink-0 px-0">
        <X className="size-4" aria-hidden="true" />
      </button>
    </li>
  );
}

function Charts({ summary: s }: { summary: Summary }) {
  const makers = makerSegments(s.api);
  const most = Math.max(1, ...s.countries.map((c) => c.siteCount));
  return (
    <div className="space-y-6">
      <section aria-labelledby="makers-title" data-maker-bar>
        <h3 id="makers-title" className="font-semibold">Who made the active ingredient</h3>
        {s.linkedItems > 0 ? (
          <>
            <p className="mt-1 text-[13px] text-ink-2">Among {plural(s.linkedItems, "factory-linked product")}.{s.unlinkedItems > 0 && ` ${plural(s.unlinkedItems, "product")} with no factory link ${s.unlinkedItems === 1 ? "is" : "are"} left out.`}</p>
            <Bar base={s.linkedItems} segments={makers} />
            <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
              {makers.map((m) => (
                <li key={m.label} className="flex items-baseline gap-2">
                  <span aria-hidden="true" className={`size-2.5 shrink-0 border border-ink ${m.fill}`} />
                  <span>{m.label}: <span className="font-medium">{m.count}</span></span>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-[13px] text-ink-2">“Not checked yet” means we have not read that product’s FDA label. It may name a maker.</p>
          </>
        ) : <p className="mt-1 text-sm">No product here links to a factory, so there is no maker to look for.</p>}
      </section>
      {s.countries.length > 0 && (
        <section aria-labelledby="countries-title" data-country-bars>
          <h3 id="countries-title" className="font-semibold">Linked sites by country</h3>
          <ul className="mt-2 space-y-2.5 text-sm">
            {s.countries.map((c) => (
              <li key={c.country}>
                <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-medium">{c.country}</span>
                  <span className="text-[13px] text-ink-2">{plural(c.siteCount, "site")} · {plural(c.drugCount, "product")}</span>
                </span>
                <Bar base={most} segments={[{ label: c.country, count: c.siteCount, fill: "bg-ink-2" }]} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Places that list one of the cabinet's confirmed factories. Exported for tests. */
export function CabinetCommunities({ places }: { places: LinkedPlace[] }) {
  return (
    <section aria-labelledby="communities-title" data-cabinet-communities className="border-t-2 border-ink pt-4">
      <h3 id="communities-title" className="font-serif text-[22px] leading-tight tracking-[-0.02em]">Communities &amp; water studies near your cabinet’s factories</h3>
      <p className="mt-2 text-sm">Regional water studies and EPA cleanups describe an area, not emissions from any single factory listed on your bottle.</p>
      <ul className="mt-3 divide-y divide-line border-y border-line text-sm">
        {places.map((p) => (
          <li key={p.id} data-place={p.id} className="flex items-start gap-2.5 py-2.5">
            <KindMark kind={p.kind} className="mt-1" />
            <span className="min-w-0">
              <SiteLink href={`/hotspots#${p.id}`} className="link font-medium break-words">{p.name}</SiteLink>
              <span className="block text-ink-2">{p.region}, {countryName(p.country)}</span>
              <span className="block text-[13px] text-ink-2">{p.evidenceLabel} · {plural(p.matchedFeis.length, "linked factory", "linked factories")} in this area</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const FILENAME = "rxfootprint-medicine-cabinet.png";

function Share({ summary, shared }: { summary: Summary; shared: boolean }) {
  const draw = useCallback((canvas: HTMLCanvasElement) => renderCabinetCard(canvas, { summary }), [summary]);
  const [preview, setPreview] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    let current = true;
    drawCard(draw).then((canvas) => {
      if (!current) return;
      setPreview(canvasToDataUrl(canvas));
      setBroken(false);
    }).catch(() => current && setBroken(true));
    return () => { current = false; };
  }, [draw]);
  const url = window.location.origin + cabinetPath(summary.perItem);
  const text = cabinetTweetText(summary, url);
  const feis = summary.uniqueFeis;
  return (
    <section aria-labelledby="share-title" data-cabinet-share className="card on-obsidian p-4">
      <h3 id="share-title" className="font-semibold">{shared ? "Share this cabinet" : "Share your cabinet"}</h3>
      <div className="mt-3 aspect-video overflow-hidden rounded-card border border-line-strong bg-canvas">
        {preview && !broken ? (
          <img src={preview} width={CARD_WIDTH} height={CARD_HEIGHT} alt="Preview of your shareable medicine cabinet card" className="block size-full" />
        ) : broken ? <p className="p-4 text-sm">This browser could not draw the card. The link still works.</p> : <Skeleton className="size-full !rounded-none" />}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <SaveCard draw={draw} filename={FILENAME} className="btn btn-signal">Download X card (PNG)</SaveCard>
        <ShareCard draw={draw} filename={FILENAME} text={text} />
        <CopyLink url={url}>Copy share link</CopyLink>
        <PostToX text={text} />
        {feis.length > 0 && (
          <SiteLink href={feisHref(feis, summary.unconfirmedFeis)} className="btn">Trace on 3D globe →</SiteLink>
        )}
      </div>
      {feis.length > MAX_MAP_FEIS && <p className="mt-2 text-[13px] text-ink-2">The globe link holds the first {MAX_MAP_FEIS} of {feis.length} linked sites.</p>}
      <p className="mt-3 text-[13px] text-ink-2">The card and the link list these medicines. Anyone who gets them can read the list. Our server never sees it, because the list stands after # in the link.</p>
    </section>
  );
}

export function CabinetSummary({ summary, places = [], shared, drugs, complete, failed, empty, onOpen, onRemove }: {
  summary: Summary;
  /** Studied places near the confirmed factories. Empty while those files load. */
  places?: LinkedPlace[];
  /** The products of `summary.perItem`, in the same order. */
  drugs: Drug[];
  /** The list came from a link, and the reader has not changed it. */
  shared: boolean;
  /** Every file is here. Counts and cards wait for it, because half a cabinet is not a finding. */
  complete: boolean;
  failed: boolean;
  empty: boolean;
  onOpen: (d: Drug) => void;
  onRemove: (ndc: string) => void;
}) {
  const ready = complete && drugs.length > 0;
  return (
    <>
      {empty && (
        <div data-cabinet-empty className="mt-3 rounded-card border border-dashed border-line-strong bg-surface p-5">
          <p className="font-medium">Nothing here yet.</p>
          <p className="mt-1 max-w-[65ch] text-sm text-ink-2">Choose a medicine above, or search for the one on your label. This page then counts its linked factories, countries and public records, and draws a card you can share.</p>
        </div>
      )}
      {ready && <Stats summary={summary} />}
      {ready && summary.unconfirmedItems + summary.exampleCount > 0 && (
        <p data-cabinet-limits className="mt-3 text-sm font-medium">
          {summary.unconfirmedItems > 0 && `${unconfirmedNote(summary.unconfirmedItems)} `}
          {summary.exampleCount > 0 && exampleNote(summary.exampleCount)}
        </p>
      )}
      {!empty && !complete && !failed && <Skeleton className="mt-4 h-56 !rounded-card lg:h-32" />}
      <div data-caveat className="mt-4 max-w-[80ch] text-sm">
        <p className="font-medium">{GAP_CAVEAT}</p>
        <p className="mt-1">{NOT_ADVICE} {NO_SWITCH_NOTE}</p>
      </div>
      {drugs.length > 0 && (
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_420px] lg:grid-rows-[auto_1fr]">
          <section aria-labelledby="items-title" className="min-w-0">
            <h3 id="items-title" className="mb-2 font-semibold">Products</h3>
            <ul data-cabinet-items className="card divide-y divide-line">
              {summary.perItem.map((item, i) => (
                <Item key={item.ndc} item={item} drug={drugs[i]!} onOpen={() => onOpen(drugs[i]!)} onRemove={() => onRemove(item.ndc)} />
              ))}
            </ul>
          </section>
          {ready && <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1"><Share summary={summary} shared={shared} /></div>}
          {ready && <div className="min-w-0 space-y-8"><Charts summary={summary} />{places.length > 0 && <CabinetCommunities places={places} />}</div>}
        </div>
      )}
    </>
  );
}
