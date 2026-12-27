"use client";

import { Check, Copy, Download } from "lucide-react";
import { useMemo } from "react";
import { useDataset } from "@/lib/data";
import { canadaLetter, canadaScheduleCsv, type CanadaLetterOptions, type CanadaSupplier } from "@/lib/canada/letter";
import type { Lang } from "@/lib/canada/types";
import { download, slug } from "@/lib/download";
import { useCopy } from "@/lib/useCopy";
import { LoadError } from "./ui";

export function LanguageToggle({ lang, onChange, label }: { lang: Lang; onChange: (lang: Lang) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex overflow-hidden rounded-card border border-line-strong">
      {([["en", "English"], ["fr", "Français"]] as const).map(([id, text]) => (
        <button
          key={id}
          type="button"
          lang={id}
          aria-pressed={lang === id}
          onClick={() => onChange(id)}
          className="min-h-10 bg-surface px-3.5 text-sm font-medium text-ink-2 hover:text-ink focus-visible:-outline-offset-2 aria-pressed:bg-ink aria-pressed:text-surface"
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** Copy and download for any prepared text. */
export function TextActions({ text, filename, type, copyLabel, downloadLabel, disabled = false }: {
  text: string;
  filename: string;
  type: string;
  copyLabel: string;
  downloadLabel: string;
  disabled?: boolean;
}) {
  const { copied, copy } = useCopy(text);
  return (
    <>
      <button type="button" className="btn btn-primary" disabled={disabled} onClick={() => void copy()}>
        {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
        {copied ? "Copied" : copyLabel}
      </button>
      <button type="button" className="btn" disabled={disabled} onClick={() => download(filename, text, type)}>
        <Download className="size-4" aria-hidden="true" /> {downloadLabel}
      </button>
      <span role="status" className={copied === false ? "basis-full text-sm text-ink-2" : "sr-only"}>
        {copied === false ? "Your browser blocked copying. Use the download instead." : copied ? "Copied" : ""}
      </span>
    </>
  );
}

/** One DIN owner's letter, with its language toggle, copy and downloads. Used in the drawer and under an audit. */
export function CanadaLetter({ supplier, options, onLang, schedule = false, compact = false }: {
  supplier: CanadaSupplier;
  options: CanadaLetterOptions;
  onLang: (lang: Lang) => void;
  schedule?: boolean;
  compact?: boolean;
}) {
  const pnec = useDataset("pnec_table");
  const table = pnec.state.status === "ready" ? pnec.state.data : null;
  const letter = useMemo(() => (table ? canadaLetter(supplier, table, options) : ""), [supplier, table, options]);
  const { lang } = options;
  const file = `${slug(supplier.name)}-${lang}`;

  if (pnec.state.status === "error") return <LoadError what="the discharge targets, so no letter can be written" message={pnec.state.message} onRetry={pnec.retry} />;
  return (
    <div className="card min-w-0 self-start overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <LanguageToggle lang={lang} onChange={onLang} label="Letter language" />
        <TextActions text={letter} filename={`disclosure-request-${file}.txt`} type="text/plain" copyLabel="Copy letter" downloadLabel="Download .txt" disabled={!letter} />
        {schedule && (
          <button
            type="button"
            className="btn"
            disabled={!table}
            onClick={() => download(`product-schedule-${file}.csv`, `\uFEFF${canadaScheduleCsv(supplier, table, lang)}`, "text/csv")}
          >
            <Download className="size-4" aria-hidden="true" /> Product schedule (.csv)
          </button>
        )}
      </div>
      <pre
        tabIndex={0}
        lang={lang === "fr" ? "fr-CA" : "en-CA"}
        aria-label={`Letter to ${supplier.name}`}
        className={`overflow-y-auto font-sans text-sm leading-relaxed break-words whitespace-pre-wrap focus-visible:-outline-offset-2 ${compact ? "max-h-96 p-4" : "max-h-[65dvh] p-5 sm:p-8 lg:max-h-[720px]"}`}
      >
        {letter || "Loading discharge targets…"}
      </pre>
    </div>
  );
}
