"use client";

import { ArrowRight, Check, CircleDashed, CircleHelp } from "lucide-react";
import { useMemo } from "react";
import { isFdaOnly } from "@/lib/buildMode";
import { dataOf, useDataset } from "@/lib/data";
import { accountabilityFindings, sharePct, unlinkedText, type Findings, type LabelCounts } from "@/lib/findings";
import { drugBrandHint, ownBrandName, routeText } from "@/lib/brands";
import { displayStrength } from "@/lib/brandTerms";
import { date, number, place, plural, siteName } from "@/lib/format";
import { isLinked, makerStatus, siteFlags } from "@/lib/tiers";
import type { Drug, EvidenceStatus, EverydaySummary, Meta } from "@/lib/types";
import { SiteLink } from "./SiteLink";
import { Skeleton } from "./ui";

export type HeroCounts = Pick<Findings, "apiUnknown" | "linked" | "unlinked" | "leads" | "labelText"> & {
  everyday?: EverydaySummary | null;
  /** Percent of US Medicaid prescriptions that the factory-linked products cover. Counted at build, because the data file gives only the share of all products together. */
  linkedRxPct?: number | null;
  /** When the data was built. */
  asOf?: string | null;
  labels?: LabelCounts | null;
};

const FIGURE = "font-bold text-ink underline decoration-ink decoration-2 underline-offset-4";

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
      <div data-hero-finding className="on-obsidian rounded-card p-5">
        <div className="grid gap-x-12 gap-y-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <p className="sm:flex sm:items-end sm:gap-6">
            <span className="block shrink-0">
              <span className="mb-1 block text-base leading-tight font-medium">For </span>
              <strong className="inline-block border-b-4 border-signal pb-1.5 text-[44px] leading-none font-medium tracking-tight sm:text-[56px]">{ev.non_antibiotic_api_unknown_pct.toFixed(1)}%</strong>
            </span>{" "}
            <span className="mt-2.5 block max-w-[62ch] text-base sm:mt-0 sm:text-[17px] sm:leading-[1.5]">
              of everyday US prescription generics we could link to a factory, ProPublica’s file names no maker for the active ingredient, the chemical that makes a medicine work. We have not read any of their FDA labels yet. A label may still name one.
            </span>
          </p>
          <div className="flex flex-col gap-2 sm:flex-row lg:flex-col">
            <SiteLink href="/cabinet" className="btn btn-signal">
              Check your medicine cabinet <ArrowRight className="size-4" aria-hidden="true" />
            </SiteLink>
            <SiteLink href="/map" className="btn">
              Explore the 3D factory globe <ArrowRight className="size-4" aria-hidden="true" />
            </SiteLink>
          </div>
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
    <section aria-labelledby="findings" className="mt-8 border-t border-line pt-5">
      <h2 id="findings" className="text-base font-semibold">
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
            <dd className="text-xl font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Products whose record shows both sides: something on file, and a gap. The first one in the index is used. */
const EXAMPLES = ["67184-1007", "50090-1648"];

const ICON: Record<EvidenceStatus, typeof Check> = { documented: Check, partially_documented: CircleDashed, unresolved: CircleHelp, compliance_flag: CircleDashed };

export function exampleSteps(d: Drug): { step: string; status: EvidenceStatus; text: string }[] {
  const status = (k: "fdf_identity" | "api_identity" | "certificate_scope"): EvidenceStatus => {
    const raw = d.evidence_summary?.[k];
    return raw && raw !== "not_applicable" ? raw : "unresolved";
  };
  const sites = [...new Set(d.factories.map((f) => place(f)))].join("; ");
  const certified = d.factories.filter((f) => f.tier === "bsi_certified");
  const [fdf, api, certificate] = [status("fdf_identity"), status("api_identity"), status("certificate_scope")];
  return [
    { step: "Bottle label", status: "documented", text: d.labeler },
    {
      step: "Finished dose", status: fdf,
      text: fdf === "unresolved" ? `Linked to ${plural(d.factories.length, "site")}, with no role stated` : fdf === "documented" ? `The label declares ${plural(d.factories.length, "site")} in ${sites}` : `Named on the source product’s label: ${sites}`,
    },
    {
      step: "Certificate", status: certificate,
      text: certified.length > 0 ? `BSI certificate at ${certified.length} of ${plural(d.factories.length, "linked site")}: ${siteName(certified[0]!)}` : "No certificate found for this product",
    },
    { step: "Active ingredient", status: api, text: api === "documented" ? "A public record names the maker" : "No public record names the maker" },
  ];
}

const exampleDrug = (drugs: Drug[]) => EXAMPLES.map((ndc) => drugs.find((d) => d.ndc === ndc)).find((d) => d !== undefined);

/** No green for a documented step, because green is for BSI certificates alone. The icon and the edge tell the answers apart. */
const ICON_TONE: Record<EvidenceStatus, string> = { documented: "text-ink", partially_documented: "text-ink", unresolved: "text-ink-2", compliance_flag: "text-rose-800" };

export function WorkedExample({ drugs, onOpen }: { drugs: Drug[]; onOpen: (ndc: string) => void }) {
  const drug = exampleDrug(drugs);
  if (!drug) return null;
  const stepAccent = (status: EvidenceStatus) =>
    status === "documented"
      ? "border-ink"
      : status === "partially_documented"
        ? "border-dashed border-ink"
        : status === "compliance_flag"
          ? "border-rose-500"
          : "border-dashed border-line-strong";
  return (
    <button
      type="button"
      onClick={() => onOpen(drug.ndc)}
      className="mb-6 block min-h-[27rem] w-full overflow-hidden rounded-card border border-line bg-surface text-left transition-colors hover:border-ink md:min-h-[13.5rem]"
    >
      <span className="block border-b border-line bg-canvas px-4 py-3 sm:px-5">
        <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <span className="text-base font-semibold">
            Worked example: {drug.generic_name} {displayStrength(drug.strength)}
          </span>
          <span className="font-mono text-[13px] text-ink-2">NDC {drug.ndc}</span>
        </span>
        <span className="mt-0.5 block text-sm text-ink-2">What the public record says at each step, and where it stops.</span>
      </span>
      <span className="block p-4 sm:p-5">
        <span className="grid gap-x-5 gap-y-3 md:grid-cols-4">
          {exampleSteps(drug).map(({ step, status, text }) => {
            const Icon = ICON[status];
            return (
              <span key={step} className={`block border-l-2 pl-3 md:border-t-2 md:border-l-0 md:pt-2 md:pl-0 ${stepAccent(status)}`}>
                <span className="flex items-center gap-1.5 text-sm font-semibold">
                  <Icon className={`size-4 shrink-0 ${ICON_TONE[status]}`} aria-hidden="true" />
                  {step}
                </span>
                <span className={`mt-0.5 block text-sm ${status === "unresolved" ? "text-ink-2" : ""}`}>{text}</span>
              </span>
            );
          })}
        </span>
        <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium underline decoration-line-strong underline-offset-[3px]">
          See the full evidence <ArrowRight className="size-4" aria-hidden="true" />
        </span>
      </span>
    </button>
  );
}

const byPrescriptions = (a: Drug, b: Drug) => (b.medicaid_rx_2025 ?? 0) - (a.medicaid_rx_2025 ?? 0);

/** Three listings from the loaded catalog. Null where it holds none. The generic has no EPA flag or Indian order at a linked site, because the card has no row for one and must not leave it out. */
export function pickSpotlights(drugs: Drug[]) {
  const most = (test: (d: Drug) => boolean): Drug | null => drugs.filter(test).sort(byPrescriptions)[0] ?? null;
  return {
    brand: most((d) => d.factories.length === 0 && ownBrandName(d) === "Ozempic"),
    generic: most((d) => isLinked(d) && siteFlags(d).length === 0 && /^atorvastatin( calcium)?$/i.test(d.generic_name) && ownBrandName(d) === null),
    antibiotic: exampleDrug(drugs) ?? null,
  };
}

type SpotlightFact = { step: string; status: EvidenceStatus; text: string };

/** "Not checked yet" and "not named" are different answers, so an unread label never reads as a blank one. */
function everydayFacts(d: Drug): SpotlightFact[] {
  const [site] = d.factories;
  const more = d.factories.length - 1;
  const maker = makerStatus(d);
  return [
    { step: "Bottle label", status: "documented", text: d.labeler },
    site
      ? { step: "Linked factory", status: "partially_documented", text: `${siteName(site)}, ${place(site)}${more > 0 ? `, and ${plural(more, "other site")}` : ""}` }
      : { step: "Linked factory", status: "unresolved", text: "No factory on record" },
    {
      step: "Active ingredient", status: maker === "named" ? "documented" : "unresolved",
      text: maker === "named" ? "A public record names the maker" : maker === "checkedNotNamed" ? "Label checked, maker not named" : site ? "Maker not named in ProPublica’s file. FDA label not checked yet" : "FDA label not yet read",
    },
  ];
}

function SpotlightCard({ drug: d, kind, name, detail, facts, note, onOpen }: { drug: Drug; kind: string; name: string; detail: string; facts: SpotlightFact[]; note?: string; onOpen: (ndc: string) => void }) {
  return (
    <button
      type="button"
      data-ndc={d.ndc}
      onClick={() => onOpen(d.ndc)}
      className="group/spot flex flex-col rounded-[8px] border border-line bg-surface p-4 text-left transition-colors hover:border-ink sm:p-5"
    >
      <span className="kicker">{kind}</span>
      <span className="mt-0.5 text-lg leading-snug font-semibold first-letter:uppercase">{name}</span>
      <span className="text-[13px] text-ink-2">{detail}</span>
      <span className="mt-3 block divide-y divide-line border-y border-line">
        {facts.map(({ step, status, text }) => {
          const Icon = ICON[status];
          return (
            <span key={step} className="flex gap-2 py-2 text-sm">
              <Icon className={`mt-0.5 size-4 shrink-0 ${ICON_TONE[status]}`} aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-[13px] leading-5 text-ink-2">{step}: </span>
                <span className="block leading-snug font-medium break-words">{text}</span>
              </span>
            </span>
          );
        })}
      </span>
      {note && <span className="mt-3 block text-[13px] text-ink-2">{note}</span>}
      <span className="mt-auto inline-flex pt-4 items-center gap-1.5 text-sm font-medium underline decoration-line-strong underline-offset-[3px] group-hover/spot:decoration-ink">
        See the full evidence <ArrowRight className="size-4" aria-hidden="true" />
      </span>
    </button>
  );
}

const strengthAndRoute = (d: Drug) => [displayStrength(d.strength), d.dosage_form?.toLowerCase(), routeText(d.route)].filter(Boolean).join(" · ");
const prescriptions = (d: Drug) => (d.medicaid_rx_2025 ? `US Medicaid paid for ${number(d.medicaid_rx_2025)} prescriptions of this listing in 2025. ` : "");

/**
 * Three real listings that stop at different points in the public record. The
 * everyday two arrive with the second data file. Without them, the antibiotic
 * stands alone as the worked example.
 */
export function Spotlights({ drugs, loading, onOpen }: { drugs: Drug[]; loading: boolean; onOpen: (ndc: string) => void }) {
  const { brand, generic, antibiotic } = useMemo(() => pickSpotlights(drugs), [drugs]);
  if (!loading && !(brand && generic && antibiotic)) return <WorkedExample drugs={drugs} onOpen={onOpen} />;
  const waiting = <Skeleton className="min-h-[26rem] !rounded-[8px]" />;
  return (
    <section aria-labelledby="spotlights" data-spotlights className="mb-8 rounded-card bg-canvas p-4 sm:p-5">
      <h2 id="spotlights" className="text-lg font-semibold">
        Three products in this index.<span className="text-ink-2"> Where the public record on each one stops.</span>
      </h2>
      <div className="mt-3 grid gap-3 md:grid-cols-3 lg:gap-4">
        {brand ? (
          <SpotlightCard
            drug={brand} kind="A brand name people search for" name={ownBrandName(brand)!} detail={`${brand.generic_name} · ${strengthAndRoute(brand)}`} facts={everydayFacts(brand)} onOpen={onOpen}
            note={`${prescriptions(brand)}ProPublica’s file covers generics, and links no factory to this product.`}
          />
        ) : waiting}
        {generic ? (
          <SpotlightCard
            drug={generic} kind="An everyday generic" name={generic.generic_name} detail={strengthAndRoute(generic)} facts={everydayFacts(generic)} onOpen={onOpen}
            note={`${prescriptions(generic)}${drugBrandHint(generic) ?? ""}`}
          />
        ) : waiting}
        {antibiotic ? (
          <SpotlightCard
            drug={antibiotic} kind="Worked example: an antibiotic" name={antibiotic.generic_name} detail={strengthAndRoute(antibiotic)} facts={exampleSteps(antibiotic)} onOpen={onOpen}
          />
        ) : waiting}
      </div>
    </section>
  );
}
