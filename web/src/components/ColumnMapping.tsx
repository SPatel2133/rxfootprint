"use client";

import { Check, ChevronDown, ListFilter } from "lucide-react";
import { useState } from "react";
import { CONTRACT_COLUMNS, CONTRACT_LABEL } from "@/lib/contract";
import type { ColumnMap, FormularyLayout } from "@/lib/formularyColumns";
import { number, plural } from "@/lib/format";

const FIELDS: { key: keyof ColumnMap; label: string }[] = [
  { key: "ndc", label: "NDC" },
  { key: "name", label: "Drug name" },
  { key: "units", label: "Annual units" },
];

const CONTRACT_FIELDS: typeof FIELDS = CONTRACT_COLUMNS.map((key) => ({ key, label: CONTRACT_LABEL[key] }));

const shorten = (s: string) => (s.length > 24 ? `${s.slice(0, 23)}…` : s);

/** "NDC, drug name, annual units": what the file was read as, contract columns included. */
export const columnSummary = (columns: ColumnMap): string =>
  [...FIELDS, ...CONTRACT_FIELDS]
    .filter(({ key }) => columns[key] != null)
    .map(({ key, label }) => (key === "ndc" ? label : label.toLowerCase()))
    .join(", ") || "no known column";

/** Shows which column was read as what, in one line unless that is in doubt, and runs the audit again when the reader corrects one. */
export function ColumnMapping({ layout, inDoubt, matched, total, chosen, onChange, onReset }: {
  layout: FormularyLayout;
  /** Few lines matched, or more than one column could hold the NDCs. */
  inDoubt: boolean;
  matched: number;
  total: number;
  chosen: boolean;
  onChange: (columns: ColumnMap) => void;
  onReset: () => void;
}) {
  /** Null until the reader opens or closes it. A correction keeps it open, so it does not fold away while they work. */
  const [picked, setPicked] = useState<boolean | null>(null);
  const open = picked ?? inDoubt;
  if (layout.labels.length < 2) return null;
  const notes = [
    layout.headerLine === null ? "No header row found." : layout.headerLine > 1 && `Header on row ${layout.headerLine}.`,
    layout.skippedRows > 0 && `${plural(layout.skippedRows, "title row")} above it left out.`,
  ].filter(Boolean).join(" ");
  const found = CONTRACT_FIELDS.filter(({ key }) => layout.columns[key] != null);
  const picker = ({ key, label }: (typeof FIELDS)[number]) => (
    <label key={key} className="block w-full text-sm font-medium sm:w-52">
      {label}
      <select
        className="field mt-1 font-normal"
        value={layout.columns[key] ?? ""}
        onChange={(e) => {
          setPicked(true);
          onChange({ ...layout.columns, [key]: e.target.value === "" ? null : Number(e.target.value) });
        }}
      >
        <option value="">Not in this file</option>
        {layout.labels.map((l, i) => (
          <option key={i} value={i}>
            {shorten(l)}
            {layout.samples[i] && ` (${shorten(layout.samples[i])})`}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section aria-label="Column mapping" className={`mt-5 rounded-card border bg-surface ${inDoubt ? "border-amber-300" : "border-line"}`}>
      <details open={open} onToggle={(e) => e.currentTarget.open !== open && setPicked(e.currentTarget.open)}>
        <summary className="min-h-10 rounded-card px-4 py-2 text-sm hover:bg-canvas">
          <span className="text-ink-2">Read as </span>
          <span className="font-medium">{columnSummary(layout.columns)}</span>
          <span className="text-ink-2"> · </span>
          <span className="font-medium underline decoration-line-strong underline-offset-[3px]">Change</span>
        </summary>
        <div className="border-t border-line p-4">
          <p className="mb-3 max-w-[80ch] text-sm text-ink-2">
            {inDoubt && matched * 2 < total
              ? `Only ${matched} of ${plural(total, "line")} matched. Check that each column is what it should be.`
              : inDoubt
                ? "More than one column looks like an NDC. We used the one that matches the index best."
                : "How we read your file. Change a column to run the audit again."}{" "}
            {notes}
          </p>
          <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
            {FIELDS.map(picker)}
            {chosen && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setPicked(null);
                  onReset();
                }}
              >
                Detect again
              </button>
            )}
          </div>
          <details className="group mt-3 border-t border-line pt-2" open={found.length > 0}>
            <summary className="flex min-h-8 items-center gap-1.5 text-sm font-medium">
              <ChevronDown className="size-4 text-ink-2 transition-transform group-open:rotate-180" aria-hidden="true" />
              {found.length > 0 ? `Contract columns (${found.length} of ${CONTRACT_FIELDS.length} found)` : "Contract columns (optional, none found)"}
            </summary>
            <p className="mt-1 text-[13px] text-ink-2">They flag contracts that end soon and put those suppliers first. Like the rest of your list, they stay in this browser.</p>
            <div className="mt-2 flex flex-wrap items-end gap-x-4 gap-y-3">{CONTRACT_FIELDS.map(picker)}</div>
          </details>
        </div>
      </details>
    </section>
  );
}

/** One summary figure, for both audits. The count leads and the shares follow. With `onToggle` it is a button that filters the lines below. */
export function KpiTile({ label, count, of, shares, note, pressed = false, onToggle, className = "" }: {
  label: string;
  count: number;
  /** How many lines the count is out of. */
  of: number;
  shares: string[];
  note: string;
  pressed?: boolean;
  onToggle?: () => void;
  className?: string;
}) {
  const body = (
    <>
      <span className="flex w-full items-start justify-between gap-2 text-sm font-medium">
        {label}
        {onToggle && (pressed ? <Check className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> : count > 0 && <ListFilter className="mt-0.5 size-4 shrink-0 text-ink-2" aria-hidden="true" />)}
      </span>
      <span className="mt-1 block text-xl font-bold tracking-tight sm:text-2xl">
        {number(count)} of {plural(of, "line")}
      </span>
      {shares.map((s) => (
        <span key={s} className="block text-[13px] text-ink-2">
          {s}
        </span>
      ))}
      <span className="mt-1.5 block text-[13px] text-ink-2">{note}</span>
    </>
  );
  const box = `flex flex-col items-start p-4 text-left ${className}`;
  if (!onToggle) return <div className={`${box} bg-surface`}>{body}</div>;
  return (
    <button
      type="button"
      aria-pressed={pressed}
      disabled={count === 0 && !pressed}
      onClick={onToggle}
      className={`${box} bg-surface transition-colors enabled:hover:bg-canvas focus-visible:-outline-offset-4 aria-pressed:bg-canvas aria-pressed:inset-ring-2 aria-pressed:inset-ring-ink`}
    >
      {body}
    </button>
  );
}

/** Says that the list below is filtered, and undoes it. The status element stays in the page, so a screen reader hears the change. */
export function FilterChip({ active, count, onClear }: { active: boolean; count: number; onClear: () => void }) {
  return (
    <span role="status">
      {active && (
        <span className="inline-flex min-h-9 items-center rounded-full border border-ink bg-surface pl-3 text-sm whitespace-pre">
          Showing {plural(count, "line")}
          <span aria-hidden="true"> · </span>
          <button type="button" onClick={onClear} className="min-h-9 rounded-full pr-3 font-medium hover:underline">
            Clear filter <span aria-hidden="true">×</span>
          </button>
        </span>
      )}
    </span>
  );
}
