"use client";

import type { ColumnMap, FormularyLayout } from "@/lib/formularyColumns";
import { plural } from "@/lib/format";

const FIELDS: { key: keyof ColumnMap; label: string }[] = [
  { key: "ndc", label: "NDC" },
  { key: "name", label: "Drug name" },
  { key: "units", label: "Annual units" },
];

const shorten = (s: string) => (s.length > 24 ? `${s.slice(0, 23)}…` : s);

/** Shows which column was read as what, and runs the audit again when the reader corrects one. */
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
  if (layout.labels.length < 2) return null;
  const notes = [
    layout.headerLine === null ? "No header row found." : layout.headerLine > 1 && `Header on row ${layout.headerLine}.`,
    layout.skippedRows > 0 && `${plural(layout.skippedRows, "title row")} above it left out.`,
  ].filter(Boolean).join(" ");
  return (
    <section aria-label="Column mapping" className={`mt-5 rounded-card border bg-surface p-4 ${inDoubt ? "border-amber-300" : "border-line"}`}>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="min-w-48 flex-1 text-sm">
          <p className="font-semibold">Column mapping</p>
          <p className="text-ink-2">
            {inDoubt && matched * 2 < total
              ? `Only ${matched} of ${plural(total, "line")} matched. Check that each column is what it should be.`
              : inDoubt
                ? "More than one column looks like an NDC. We used the one that matches the index best."
                : "How we read your file. Change a column to run the audit again."}{" "}
            {notes}
          </p>
        </div>
        {FIELDS.map(({ key, label }) => (
          <label key={key} className="block w-full text-sm font-medium sm:w-52">
            {label}
            <select
              className="field mt-1 font-normal"
              value={layout.columns[key] ?? ""}
              onChange={(e) => onChange({ ...layout.columns, [key]: e.target.value === "" ? null : Number(e.target.value) })}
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
        ))}
        {chosen && (
          <button type="button" className="btn" onClick={onReset}>
            Detect again
          </button>
        )}
      </div>
    </section>
  );
}
