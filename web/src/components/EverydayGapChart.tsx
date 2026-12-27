"use client";

import { CATEGORY_LABELS } from "@/lib/categories";
import { number } from "@/lib/format";
import { sharePct } from "@/lib/findings";
import type { CategoryGapStats, DrugCategory, EverydaySummary } from "@/lib/types";

interface BarRow {
  id: string;
  label: string;
  count: number | null;
  detail: string;
  fillClass: string;
  empty?: boolean;
}

const OTC_NOTE_CATEGORIES = new Set<"all" | DrugCategory>(["all", "pain", "stomach", "breathing"]);

/**
 * Five horizontal bars sharing one denominator for the selected Medicine Cabinet category.
 * Deliberately NOT a funnel because these public records are not strictly nested subsets.
 */
export function EverydayGapChart({
  summary,
  category,
}: {
  summary: EverydaySummary | null;
  category: "all" | DrugCategory;
}) {
  if (!summary) return null;
  const bucket: CategoryGapStats | undefined = summary.categories[category];
  if (!bucket || bucket.total === 0) return null;

  const total = bucket.total;
  const label = CATEGORY_LABELS[category];
  const pct = (n: number) => `${((n / total) * 100).toFixed(1)}%`;

  const rows: BarRow[] = [
    {
      id: "tracked",
      label: "Prescription products tracked",
      count: total,
      detail: `${number(total)} FDA prescription listings`,
      fillClass: "bg-ink",
    },
    {
      id: "linked",
      label: "Linked to a registered factory",
      count: bucket.linked,
      detail: `${number(bucket.linked)} (${sharePct(bucket.linked, total)})`,
      fillClass: "bg-slate-600",
    },
    {
      id: "env",
      label: "Site has EPA ECHO, TRI 2025, or EU E-PRTR record",
      count: bucket.epa_or_eprtr,
      detail: `${number(bucket.epa_or_eprtr)} (${sharePct(bucket.epa_or_eprtr, total)})${bucket.tri_2025 > 0 ? ` · ${number(bucket.tri_2025)} with TRI 2025` : ""}`,
      fillClass: "bg-sky-700",
    },
    {
      id: "api",
      label: "Active-ingredient (API) maker named",
      count: bucket.api_named,
      detail: `${number(bucket.api_named)} (${sharePct(bucket.api_named, total)})${
        bucket.label_read < total ? ` · ${number(total - bucket.label_read)} labels not yet read` : ""
      }`,
      fillClass: "bg-emerald-700",
    },
    {
      id: "discharge",
      label: "Drug-specific manufacturing wastewater results",
      count: null,
      detail: "None held in public records",
      fillClass: "",
      empty: true,
    },
  ];

  const showOtcNote = OTC_NOTE_CATEGORIES.has(category) && bucket.otc_excluded > 0;

  return (
    <section
      aria-labelledby="gap-chart-title"
      data-gap-chart={category}
      className="mb-6 rounded-card border border-line-strong bg-surface p-4 shadow-[0_1px_2px_rgb(17_24_39/0.04)] sm:p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="gap-chart-title" className="text-base font-semibold">
          What public records show for {category === "all" ? "everyday US prescription drugs" : label.toLowerCase()}
        </h2>
        <span className="text-[13px] text-ink-2">
          Denominator: {number(total)} prescription {total === 1 ? "product" : "products"}
        </span>
      </div>
      <p className="mt-1 max-w-[74ch] text-[13px] text-ink-2">
        Each bar uses the same denominator. Missing bars are gaps in the public record, not proof of pollution.
      </p>

      <dl className="mt-4 space-y-3">
        {rows.map((r) => (
          <div key={r.id}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
              <dt className="font-medium text-ink">{r.label}</dt>
              <dd className={`text-[13px] tabular-nums ${r.empty ? "text-ink-2" : "font-medium text-ink"}`}>{r.detail}</dd>
            </div>
            {r.empty ? (
              <div
                aria-hidden="true"
                className="mt-1 h-2.5 w-full rounded-sm border border-dashed border-line-strong bg-canvas"
              />
            ) : (
              <div aria-hidden="true" className="mt-1 h-2.5 w-full overflow-hidden rounded-sm bg-slate-100">
                <div
                  className={`h-full rounded-sm transition-[width] duration-300 ${r.fillClass}`}
                  style={{ width: r.count && r.count > 0 ? `max(3px, ${pct(r.count)})` : "0%" }}
                />
              </div>
            )}
          </div>
        ))}
      </dl>

      {showOtcNote && (
        <p className="mt-3 rounded-md border border-dashed border-line-strong bg-canvas px-3 py-2 text-[13px] text-ink-2">
          Over-the-counter products ({number(bucket.otc_excluded)} active FDA OTC {category === "all" ? "listings" : `${label.toLowerCase()} listings`}) are outside ProPublica’s prescription factory file and are not counted as undisclosed.
        </p>
      )}

      <p className="mt-3 border-t border-line pt-2 text-[12.5px] text-ink-2">
        Sources: FDA NDC Directory, ProPublica Rx Inspector, DailyMed SPL labels (antibiotics read; most other drugs not yet read), US EPA ECHO &amp; TRI 2025 (site-wide chemical estimates, not drug-specific wastewater results), and EEA E-PRTR (2007–2019 archive).
      </p>
    </section>
  );
}
