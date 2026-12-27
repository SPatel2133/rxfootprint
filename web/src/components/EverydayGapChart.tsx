"use client";

import { CATEGORY_LABELS } from "@/lib/categories";
import { sharePct, type LabelCounts } from "@/lib/findings";
import { number, plural } from "@/lib/format";
import type { CategoryGapStats, DrugCategory, EverydaySummary } from "@/lib/types";

interface Segment {
  label: string;
  count: number;
  fill: string;
}

export interface GapBars {
  /** What every percentage in the chart is a share of. */
  base: number;
  baseText: string;
  linked: number;
  records: number;
  tri: number;
  api: { named: number; checkedNotNamed: number; notCheckedYet: number };
}

/**
 * The numbers behind the bars. Only for antibiotics does the catalog hold every
 * active US prescription listing, linked or not, so only there is the share that
 * links to a factory a finding. For the rest the catalog was built from the linked
 * file, and the bars measure the linked products alone.
 */
export function gapBars(summary: EverydaySummary, category: "all" | DrugCategory, labels: LabelCounts | null): GapBars | null {
  const b = summary.categories[category];
  if (!b || b.total === 0) return null;
  const complete = category === "antibiotics";
  const base = complete ? b.total : b.linked;
  if (base === 0) return null;
  const named = complete ? (labels?.named ?? b.api_named) : b.api_named;
  let notCheckedYet: number;
  if (b.label_read === 0) notCheckedYet = base - named; // no label read, so nothing here was checked and found blank
  else if (complete) notCheckedYet = labels?.unread ?? b.total - b.label_read;
  else {
    const ab: CategoryGapStats | undefined = summary.categories.antibiotics;
    notCheckedYet = ab ? b.linked - ab.linked - (b.api_named - ab.api_named) + (labels?.unreadLinked ?? ab.total - ab.label_read) : b.total - b.label_read;
  }
  notCheckedYet = Math.min(base - named, Math.max(0, notCheckedYet));
  return {
    base,
    baseText: complete ? `${number(base)} active US prescription antibiotic listings` : `${number(base)} factory-linked prescription ${base === 1 ? "product" : "products"}`,
    linked: b.linked,
    records: b.epa_or_eprtr,
    tri: b.tri_2025,
    api: { named, checkedNotNamed: base - named - notCheckedYet, notCheckedYet },
  };
}

/** The three answers to "who made the active ingredient". An unread label is never counted as one that names nobody. */
export const makerSegments = (api: GapBars["api"]): Segment[] => [
  { label: "Named", count: api.named, fill: "bg-press" },
  { label: "Checked, not named", count: api.checkedNotNamed, fill: "bg-ink" },
  { label: "Not checked yet", count: api.notCheckedYet, fill: "bg-[#e5dfd2]" },
];

export function Bar({ segments, base }: { segments: Segment[]; base: number }) {
  return (
    <div aria-hidden="true" className="mt-1.5 flex h-2.5 w-full border border-ink bg-surface">
      {segments.filter((s) => s.count > 0).map((s) => (
        <div key={s.label} className={`h-full motion-safe:transition-[width] motion-safe:duration-300 ${s.fill}`} style={{ width: `max(2px, ${((s.count / base) * 100).toFixed(1)}%)` }} />
      ))}
    </div>
  );
}

/** What is on record for one Medicine Cabinet category. Every bar has one denominator, which the chart names. Not a funnel: the records are not subsets of each other. */
export function EverydayGapChart({ summary, category, labels = null }: {
  summary: EverydaySummary | null;
  category: "all" | DrugCategory;
  /** Counted from the antibiotic index, which holds what the summary leaves out. */
  labels?: LabelCounts | null;
}) {
  const bars = summary && gapBars(summary, category, labels);
  if (!summary || !bars) return null;
  const bucket = summary.categories[category];
  const complete = category === "antibiotics";
  const label = CATEGORY_LABELS[category];
  const share = (n: number) => `${number(n)} (${sharePct(n, bars.base)})`;
  const api = makerSegments(bars.api);

  return (
    <section
      aria-labelledby="gap-chart-title"
      data-gap-chart={category}
      className="mt-7 border-t border-line pt-6"
    >
      <h2 id="gap-chart-title" className="text-[22px] leading-tight">
        What’s on record for {category === "all" ? "the prescription products we track" : label.toLowerCase()}
      </h2>
      <p className="mt-1 text-[13px] text-ink-2">
        Every percentage is a share of <strong className="font-semibold text-ink">{bars.baseText}</strong>. An empty bar proves neither pollution nor clean operations.
      </p>

      <dl className="mt-3 divide-y divide-line border-y border-line text-[13px]">
        <div data-api-bar className="py-2.5">
          <dt className="font-medium">Who made the active ingredient</dt>
          <Bar base={bars.base} segments={api} />
          <dd className="mt-1.5">
            <ul className="flex flex-wrap gap-x-4 tabular-nums">
              {api.map((s) => (
                <li key={s.label} className="flex items-baseline gap-2">
                  <span aria-hidden="true" className={`size-2 shrink-0 border border-ink ${s.fill}`} />
                  <span>{s.label}: <span className="font-medium">{share(s.count)}</span></span>
                </li>
              ))}
            </ul>
          </dd>
        </div>
        <div className="py-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <dt className="font-medium">Linked to a registered factory</dt>
            <dd className="tabular-nums">{complete ? share(bars.linked) : `${number(bars.linked)} products, the full bar`}</dd>
          </div>
          <Bar base={bars.base} segments={[{ label: "Linked", count: bars.linked, fill: "bg-ink-2" }]} />
        </div>
        <div className="py-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <dt className="font-medium">A linked site has an EPA ECHO, TRI 2025 or EU E-PRTR record</dt>
            <dd className="tabular-nums">
              {share(bars.records)}
              {bars.tri > 0 && ` · ${number(bars.tri)} with TRI 2025`}
            </dd>
          </div>
          <Bar base={bars.base} segments={[{ label: "Records", count: bars.records, fill: "bg-ink-2" }]} />
        </div>
        <div className="py-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <dt className="font-medium">Wastewater results for this drug from the factory</dt>
            <dd>None found in the sources we checked</dd>
          </div>
          <Bar base={1} segments={[]} />
        </div>
      </dl>

      <div data-gap-outside className="mt-2.5 text-[13px] text-ink-2">
        {!complete && (
          <p>
            <strong className="font-medium text-ink">Outside these bars:</strong> {plural(bucket.unlinked, "prescription listing")} with no factory on record
            {bucket.otc_excluded > 0 && `, and ${plural(bucket.otc_excluded, "over-the-counter listing")}. Over-the-counter products are not covered by the factory file, and are not counted as undisclosed`}.
          </p>
        )}
        <details className={complete ? "" : "mt-1"}>
          <summary className="inline-flex min-h-8 items-center font-medium text-ink underline decoration-line-strong underline-offset-[3px] hover:decoration-ink">How this catalog was chosen, and sources</summary>
          <p className="mt-1">
            {complete
              ? "All active US prescription antibiotic listings are here, linked or not, so the linked share is a real one."
              : `This is not the share of all US prescriptions that link to a factory. We started from ProPublica’s file of generics it had already linked, then added every unlinked antibiotic and a capped list of the most-prescribed other products with no link (${number(summary.unlinked_products)} listings in all). A share across that mix would only show how we picked the products.`}
          </p>
          <p className="mt-1">
            “Not checked yet” means nobody has read that product’s DailyMed label for this site. Sources: FDA NDC Directory, ProPublica Rx Inspector, DailyMed labels, US EPA ECHO and TRI 2025 (site-wide chemical estimates, not results for a drug), and the EEA E-PRTR archive (2007–2019).
          </p>
        </details>
      </div>
    </section>
  );
}
