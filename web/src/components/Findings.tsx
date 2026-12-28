"use client";

import { useMemo } from "react";
import { isFdaOnly } from "@/lib/buildMode";
import { dataOf, useDataset } from "@/lib/data";
import { accountabilityFindings, sharePct, unlinkedText, type Findings, type LabelCounts } from "@/lib/findings";
import { date, number, plural } from "@/lib/format";
import type { Drug, EverydaySummary, Meta } from "@/lib/types";
import { SiteLink } from "./SiteLink";

export type HeroCounts = Pick<Findings, "apiUnknown" | "linked" | "unlinked" | "leads" | "labelText"> & {
  everyday?: EverydaySummary | null;
  /** Percent of US Medicaid prescriptions that the factory-linked products cover. Counted at build, because the data file gives only the share of all products together. */
  linkedRxPct?: number | null;
  /** When the data was built. */
  asOf?: string | null;
  labels?: LabelCounts | null;
  /** Records in communities.json, counted at build, so the link does not change once meta.json loads. */
  communities?: number | null;
};

/** The regions in hotspots.json, which meta.json does not count with the other places. */
const HOTSPOT_REGIONS = 3;

function placesLink(count: number | null | undefined, fdaOnly: boolean): string {
  if (count == null) return "Affected communities";
  return count > 0 && !fdaOnly ? `Water studies & hubs (${number(count + HOTSPOT_REGIONS)} places)` : "Methods & regional studies";
}

const FIGURE = "font-bold text-ink underline decoration-press decoration-2 underline-offset-4";

/**
 * The page's headline figure: one number, one sentence, and the counting rules a
 * click away. Factory-linked products and listings with no factory are never added
 * up without saying so. Older builds have only the antibiotic count.
 */
export function HeroFinding({ initial }: { initial: HeroCounts | null }) {
  const drugs = dataOf(useDataset("search_index").state);
  const meta = dataOf(useDataset("meta").state);
  const live = useMemo(() => drugs && accountabilityFindings(drugs), [drugs]);
  const f = live ?? initial;
  const ev = meta?.everyday_summary ?? initial?.everyday ?? null;
  const asOf = meta?.generated_at ?? initial?.asOf ?? null;
  if (ev && ev.linked_products > 0) {
    const antibiotics = ev.categories.antibiotics?.unlinked ?? 0;
    return (
      <div data-hero-finding>
        <p>
          <span className="block text-base leading-tight">For </span>
          <strong className="mt-1 inline-block border-b-2 border-press pb-1.5 font-serif text-[52px] leading-none font-normal tracking-[-0.025em] sm:text-[60px]">{ev.non_antibiotic_api_unknown_pct.toFixed(1)}%</strong>{" "}
          <span className="mt-3 block max-w-[62ch] text-[15px] leading-normal">
            of everyday US prescription generics we could link to a factory, ProPublica’s file names no maker for the active ingredient, the chemical that makes a medicine work. We have not read any of their FDA labels yet. A label may still name one.
          </span>
        </p>
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
          <SiteLink href="/cabinet" className="act">Check your medicine cabinet</SiteLink>
          <SiteLink href="/map" className="act">Explore the 3D factory globe</SiteLink>
          <SiteLink href="/hotspots" className="act">{placesLink(meta ? meta.counts.communities_count : initial?.communities, isFdaOnly(meta?.build_mode))}</SiteLink>
        </div>
        <details className="mt-2 text-[13px] text-ink-2">
          <summary className="inline-flex min-h-8 items-center font-medium text-ink underline decoration-line-strong underline-offset-[3px] hover:decoration-ink">How we counted this</summary>
          <ul className="mt-1 max-w-[80ch] list-disc space-y-1 pl-5">
            <li>{number(ev.non_antibiotic_api_unknown_count)} of {number(ev.non_antibiotic_linked_count)} factory-linked non-antibiotic generics name no active-ingredient maker in ProPublica’s FDA-derived file. A label we have not read may still name one.</li>
            <li>{number(ev.linked_products)} products here link to a factory. Together they reach {number(ev.factories_covered)} of {number(ev.total_factories)} factories.</li>
            <li>{number(ev.unlinked_products)} more listings have no factory on record: {number(antibiotics)} antibiotics and {number(ev.unlinked_products - antibiotics)} of the most-prescribed other products.</li>
            <li>
              {initial?.linkedRxPct != null
                ? `The factory-linked products cover ${initial.linkedRxPct.toFixed(1)}% of 2025 US Medicaid outpatient prescriptions. With the unlinked listings, everything you can search here covers ${ev.medicaid_rx_share_pct}%.`
                : `Linked and unlinked together, these ${number(ev.total_products)} products cover ${ev.medicaid_rx_share_pct}% of 2025 US Medicaid outpatient prescriptions. The share that links to a factory is lower.`}
            </li>
            {ev.otc_excluded_count > 0 && <li>Not covered: {number(ev.otc_excluded_count)} FDA over-the-counter listings, which are outside this prescription source.</li>}
            <li>Sources: ProPublica Rx Inspector, FDA NDC Directory, DailyMed and CMS Medicaid 2025{asOf && `. Data built ${date(asOf)}`}.</li>
          </ul>
        </details>
      </div>
    );
  }
  if (!f || f.linked === 0) return <p className="text-lg">Public records rarely say, and we show you what they do.</p>;
  return (
    <>
      <p className="text-lg sm:text-xl">
        For <strong className={FIGURE}>{sharePct(f.apiUnknown, f.linked)}</strong> of the products we traced to a factory, we found no public record.
      </p>
      <p className="mt-1.5 text-[13px] text-ink-2">
        That is {number(f.apiUnknown)} of {number(f.linked)} US antibiotic products linked to a factory.
        {f.labelText > 0 && ` For ${number(f.labelText)} of those, the only link is unconfirmed label text.`}
        {f.unlinked > 0 && ` Not counted: ${unlinkedText(f.unlinked, f.leads)}.`}
      </p>
    </>
  );
}

/** What the index shows about accountability. Shares are of antibiotics linked to a factory, unless the label says otherwise. */
export function findingTiles(drugs: Drug[], meta: Meta | null): [string, string][] {
  const f = accountabilityFindings(drugs);
  const share = (n: number) => sharePct(n, f.linked);
  const medicaid = meta?.medicaid_summary;
  return [
    [share(f.doseSiteUnknown), "have no finished-dose site declared on an FDA label we read"],
    ...(isFdaOnly(meta?.build_mode) ? [] : [
      [share(f.noReporting), "have no public wastewater reporting by a company behind a linked site"] as [string, string],
      [share(f.certified), "have a BSI certificate that covers the product and stage"] as [string, string],
    ]),
    medicaid
      ? [`${medicaid.api_documented_rx_share_pct}%`, `of ${medicaid.year} US Medicaid antibiotic prescriptions were for a product with a named API maker`]
      : [number(f.flagged), `link to a site with ${isFdaOnly(meta?.build_mode) ? "a US EPA compliance flag" : "a compliance record on file"}`],
  ];
}

/** The figures behind the headline. They sit below the results, so the page opens on one number and a search box. */
export function FindingsStrip({ drugs }: { drugs: Drug[] | null }) {
  const meta = dataOf(useDataset("meta").state);
  const tiles = useMemo(() => (drugs ? findingTiles(drugs, meta) : null), [drugs, meta]);
  const f = useMemo(() => (drugs ? accountabilityFindings(drugs) : null), [drugs]);
  if (!tiles || !f) return null; // the results panel above reports load failures
  return (
    <section aria-labelledby="findings" className="mt-10 border-t-2 border-ink pt-5">
      <h2 id="findings" className="text-[22px]">
        Antibiotics only — of {plural(f.linked, "antibiotic product")} linked to a factory:
      </h2>
      {f.labelText > 0 || f.unlinked > 0 ? (
        <p className="mt-1 text-[13px] text-ink-2">
          {f.labelText > 0 && `For ${number(f.labelText)}, the only link is unconfirmed label text. `}
          {f.unlinked > 0 && `Not counted: ${unlinkedText(f.unlinked, f.leads)}.`}
        </p>
      ) : null}
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
        {tiles.map(([value, label]) => (
          <div key={label} className="flex flex-col-reverse justify-end">
            <dt className="text-[13px] text-ink-2">{label}</dt>
            <dd className="font-serif text-[28px] leading-tight tracking-[-0.02em]">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
