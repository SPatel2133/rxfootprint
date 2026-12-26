"use client";

import { ArrowRight, Check, CircleDashed, CircleHelp } from "lucide-react";
import { useMemo } from "react";
import { isFdaOnly } from "@/lib/buildMode";
import { dataOf, useDataset } from "@/lib/data";
import { accountabilityFindings, sharePct, unlinkedText, type Findings } from "@/lib/findings";
import { number, place, plural, siteName } from "@/lib/format";
import type { Drug, EvidenceStatus, Meta } from "@/lib/types";

export type HeroCounts = Pick<Findings, "apiUnknown" | "linked" | "unlinked" | "leads" | "labelText">;

/**
 * The page's one figure. It is a share of the antibiotics linked to a factory,
 * and says so, because the unlinked ones were never traced and prove nothing
 * either way. The build's own count shows first, then the loaded index's, so the
 * claim always matches the list below it.
 */
export function HeroFinding({ initial }: { initial: HeroCounts | null }) {
  const drugs = dataOf(useDataset("search_index").state);
  const live = useMemo(() => drugs && accountabilityFindings(drugs), [drugs]);
  const f = live ?? initial;
  if (!f || f.linked === 0) return <p className="text-lg">Public records rarely say, and we show you what they do.</p>;
  return (
    <>
      <p className="text-lg sm:text-xl">
        For <strong className="font-semibold">{sharePct(f.apiUnknown, f.linked)}</strong> of the products we traced to a factory, we found no public record.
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
  const linked = useMemo(() => (drugs ? accountabilityFindings(drugs).linked : null), [drugs]);
  if (!tiles) return null; // the results panel above reports load failures
  return (
    <section aria-labelledby="findings" className="mt-8 border-t border-line pt-5">
      <h2 id="findings" className="text-base font-semibold">
        Of {plural(linked ?? 0, "antibiotic product")} linked to a factory:
      </h2>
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
  const status = (k: "fdf_identity" | "api_identity" | "certificate_scope") => d.evidence_summary?.[k] ?? "unresolved";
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

export function WorkedExample({ drugs, onOpen }: { drugs: Drug[]; onOpen: (ndc: string) => void }) {
  const drug = EXAMPLES.map((ndc) => drugs.find((d) => d.ndc === ndc)).find((d) => d !== undefined);
  if (!drug) return null;
  return (
    <button
      type="button"
      onClick={() => onOpen(drug.ndc)}
      className="mb-6 block min-h-[27rem] w-full rounded-card border border-ink bg-surface p-4 text-left hover:bg-canvas sm:p-5 md:min-h-[13.5rem]"
    >
      <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="text-base font-semibold">
          Worked example: {drug.generic_name} {drug.strength}
        </span>
        <span className="font-mono text-[13px] text-ink-2">NDC {drug.ndc}</span>
      </span>
      <span className="mt-1 block text-sm text-ink-2">What the public record says at each step, and where it stops.</span>
      <span className="mt-4 grid gap-x-5 gap-y-3 md:grid-cols-4">
        {exampleSteps(drug).map(({ step, status, text }) => {
          const Icon = ICON[status];
          return (
            <span key={step} className={`block border-l-2 pl-3 md:border-t-2 md:border-l-0 md:pt-2 md:pl-0 ${status === "unresolved" ? "border-dashed border-line-strong" : "border-ink"}`}>
              <span className="flex items-center gap-1.5 text-sm font-semibold">
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                {step}
              </span>
              <span className={`mt-0.5 block text-sm ${status === "unresolved" ? "text-ink-2" : ""}`}>{text}</span>
            </span>
          );
        })}
      </span>
      <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium underline decoration-zinc-400 underline-offset-[3px]">
        See the full evidence <ArrowRight className="size-4" aria-hidden="true" />
      </span>
    </button>
  );
}
