"use client";

import { Check, Copy, Download } from "lucide-react";
import { useMemo, useState } from "react";
import { useDataset } from "@/lib/data";
import { download, slug } from "@/lib/download";
import { isoDay, number, plural } from "@/lib/format";
import {
  defaultRecipient, defaultRecipientMode, disclosureLetter, FDA_ONLY_NOTICE, letterOpenings, OPENING_LABEL, productCount, productScheduleCsv, RANKING_NOTE,
  RECIPIENT_MODES, REFERENCES, supplierExpiryWarnings, supplierLabel, technicalAnnex,
  type LetterOptions, type RecipientMode, type Supplier,
} from "@/lib/letter";
import type { VolumeBasis } from "@/lib/formulary";
import type { BuildMode } from "@/lib/types";
import { useCopy } from "@/lib/useCopy";
import { ExpiryBadge } from "./Evidence";
import { RegisterPanel } from "./RegisterPanel";
import { LoadError, Source } from "./ui";

type Shared = Pick<LetterOptions, "organization" | "contact" | "date" | "replyBy">;
/** What the reader changed for one supplier. Anything unset uses the default for that supplier. */
type Choice = { mode?: RecipientMode; recipient?: string };

const MODES = Object.keys(RECIPIENT_MODES) as RecipientMode[];

/** Rendered only after an audit has run in the browser, so reading today's date here is safe. */
export function LetterPanel({ suppliers, asOf, buildMode, basis = null }: {
  suppliers: Supplier[];
  asOf: string;
  buildMode?: BuildMode | null;
  /** What ranks the suppliers, where the list or the index gives a volume. */
  basis?: VolumeBasis | null;
}) {
  const pnec = useDataset("pnec_table");
  const [selected, setSelected] = useState<string | null>(null);
  const [options, setOptions] = useState<Shared>(() => ({ organization: "", contact: "", date: isoDay(), replyBy: isoDay(30) }));
  const [choices, setChoices] = useState<Record<string, Choice>>({});

  const supplier = suppliers.find((s) => s.key === selected) ?? suppliers[0];
  const table = pnec.state.status === "ready" ? pnec.state.data : null;

  const optionsFor = (s: Supplier): LetterOptions & { recipientMode: RecipientMode; recipient: string } => {
    const choice = choices[s.key] ?? {};
    const recipientMode = choice.mode ?? defaultRecipientMode(s);
    return { ...options, buildMode, recipientMode, recipient: choice.recipient ?? defaultRecipient(s, recipientMode) };
  };
  const current = supplier && optionsFor(supplier);
  const letter = useMemo(
    () => (supplier && table && current ? disclosureLetter(supplier, table, current) : ""),
    // `current` is rebuilt on every render from the last three.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [supplier, table, options, choices, buildMode],
  );
  const { copied, copy } = useCopy(letter);
  const fileName = supplier && current ? slug(current.recipient || supplier.name) : "";
  const expiring = useMemo(() => (supplier ? supplierExpiryWarnings(supplier, asOf) : []), [supplier, asOf]);
  const choicesList = useMemo(
    () =>
      suppliers.map((s) => (
        <option key={s.key} value={s.key}>
          {supplierLabel(s)} ({productCount(s)}) – {OPENING_LABEL[letterOpenings(s, buildMode)[0]!]}
        </option>
      )),
    [suppliers, buildMode],
  );
  const names = useMemo(() => suppliers.map((s) => ({ key: s.key, name: supplierLabel(s) })), [suppliers]);

  const set = (patch: Partial<Shared>) => setOptions((o) => ({ ...o, ...patch }));
  const choose = (patch: Choice) => supplier && setChoices((c) => ({ ...c, [supplier.key]: { ...c[supplier.key], ...patch } }));

  return (
    <section id="audit-letters" className="mt-14 scroll-mt-10 md:scroll-mt-4">
      <h2 className="text-2xl font-semibold">Ask suppliers for evidence</h2>
      <p className="mt-2 max-w-[70ch] text-ink-2">
        One request for each supplier with a question public records leave open. Each letter starts from what we found,{" "}
        {buildMode === "fda_only" ? "such as a label declaration or an EPA record." : "whether that is a certificate, company reporting, an EPA record or a gap in our reviewed sources."}{" "}
        It asks only for what is missing and protects continuity of supply. The full product list goes in a spreadsheet beside it.
      </p>
      {buildMode === "fda_only" && (
        <p className="mt-3 max-w-[70ch] rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">{FDA_ONLY_NOTICE}</p>
      )}

      {!supplier || !current ? (
        <div className="card mt-5 p-5">
          <p className="font-medium">No letters to write from this list.</p>
          <p className="mt-1 max-w-[65ch] text-sm text-ink-2">
            Letters need at least one line matched by NDC to a factory with an open evidence question. Lines matched by name
            alone are left out, because we do not know whom you buy from.
          </p>
        </div>
      ) : (
        <>
          {pnec.state.status === "error" ? (
            <div className="mt-5">
              <LoadError what="the PNEC limits" message={pnec.state.message} onRetry={pnec.retry} />
            </div>
          ) : (
            <div className="mt-5 grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
              <div className="min-w-0 space-y-4">
                <label className="block text-sm font-medium">
                  Supplier
                  <select className="field mt-1 font-normal" value={supplier.key} onChange={(e) => setSelected(e.target.value)}>
                    {choicesList}
                  </select>
                  <span className="mt-1 block text-[13px] font-normal text-ink-2">
                    {plural(suppliers.length, "supplier")} with open questions on this list. {RANKING_NOTE}
                    {basis === "medicaid" && " Volume is 2025 US Medicaid prescriptions, because your list gives no quantities."}
                  </span>
                </label>
                <fieldset>
                  <legend className="text-sm font-medium">Who receives it</legend>
                  <div className="mt-1.5 space-y-2">
                    {MODES.map((m) => (
                      <label key={m} className="flex items-start gap-2 text-sm">
                        <input
                          type="radio"
                          name="recipient-mode"
                          className="mt-1 size-4 shrink-0 accent-ink"
                          checked={current.recipientMode === m}
                          onChange={() => choose({ mode: m, recipient: undefined })}
                        />
                        <span>
                          {RECIPIENT_MODES[m].label}
                          {current.recipientMode === m && <span className="block text-[13px] text-ink-2">{RECIPIENT_MODES[m].help}</span>}
                        </span>
                      </label>
                    ))}
                  </div>
                  {supplier.repackager && current.recipientMode === "repackager" && choices[supplier.key]?.mode === undefined && (
                    <p className="mt-2 text-[13px] text-ink-2">Selected because the FDA label declares repacking or relabeling, and no manufacturing.</p>
                  )}
                </fieldset>
                <label className="block text-sm font-medium">
                  Recipient name
                  <input className="field mt-1 font-normal" autoComplete="off" value={current.recipient} onChange={(e) => choose({ recipient: e.target.value })} />
                </label>
                <label className="block text-sm font-medium">
                  Your organization
                  <input className="field mt-1 font-normal" autoComplete="organization" value={options.organization} onChange={(e) => set({ organization: e.target.value })} />
                </label>
                <label className="block text-sm font-medium">
                  Contact for replies
                  <input className="field mt-1 font-normal" autoComplete="off" value={options.contact} onChange={(e) => set({ contact: e.target.value })} />
                </label>
                <label className="block text-sm font-medium">
                  Reply by
                  <input
                    type="date"
                    className="field mt-1 font-normal"
                    value={options.replyBy}
                    min={options.date}
                    onChange={(e) => e.target.value && set({ replyBy: e.target.value })}
                  />
                </label>
                <p className="border-t border-line pt-4 text-[13px] text-ink-2">
                  The published <Source href={REFERENCES.mqas.url}>MQAS text</Source> sets no effluent criteria of its own. The
                  questions come from <Source href={REFERENCES.who.url}>WHO’s 2024 guidance</Source>, including its example
                  audit checklist, and the <Source href={REFERENCES.nordic.url}>Nordic tender criteria</Source>. The technical annex
                  gives every threshold and source. Read the letter before you send it.
                </p>
              </div>

              <div className="card min-w-0 self-start overflow-hidden">
                <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
                  <button type="button" className="btn btn-primary" disabled={!letter} onClick={() => void copy()}>
                    {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                    {copied ? "Copied" : "Copy letter"}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={!letter}
                    onClick={() => download(`evidence-request-${fileName}.txt`, letter, "text/plain")}
                  >
                    <Download className="size-4" aria-hidden="true" /> Download letter
                  </button>
                  {supplier.items.length > 1 && (
                    <button
                      type="button"
                      className="btn"
                      disabled={!table}
                      onClick={() => table && download(`product-schedule-${fileName}.csv`, `\uFEFF${productScheduleCsv(supplier, table, current)}`, "text/csv")}
                    >
                      <Download className="size-4" aria-hidden="true" /> Download product schedule (.csv)
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn"
                    disabled={!table}
                    onClick={() => table && download(`technical-annex-${fileName}.txt`, technicalAnnex(supplier, table, current), "text/plain")}
                  >
                    Technical annex
                  </button>
                  {suppliers.length > 1 && (
                    <button
                      type="button"
                      className="btn"
                      disabled={!table}
                      onClick={() =>
                        table &&
                        download(
                          `evidence-requests-${options.date}.txt`,
                          suppliers.map((s) => disclosureLetter(s, table, optionsFor(s))).join(`\n\n${"=".repeat(72)}\n\n\n`),
                          "text/plain",
                        )
                      }
                    >
                      Download all {number(suppliers.length)}
                    </button>
                  )}
                  <span role="status" className="text-sm text-ink-2">
                    {copied === false && "Your browser blocked copying. Use Download instead."}
                  </span>
                </div>
                {expiring.length > 0 && (
                  <div className="border-b border-line px-5 py-3 text-sm sm:px-8">
                    <p className="font-medium">This letter asks about certificate renewal</p>
                    <ul className="mt-1.5 space-y-1.5">
                      {expiring.map(({ certificate: c, site, status, label }) => (
                        <li key={`${c.number}-${site.fei}`} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          {c.number} <ExpiryBadge status={status} label={label} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <pre
                  tabIndex={0}
                  aria-label={`Letter to ${current.recipient || "an unnamed recipient"}`}
                  className="max-h-[65dvh] overflow-y-auto p-5 lg:max-h-[720px] font-sans text-sm leading-relaxed break-words whitespace-pre-wrap focus-visible:-outline-offset-2 sm:p-8"
                >
                  {letter || "Loading PNEC limits…"}
                </pre>
              </div>
            </div>
          )}
          <RegisterPanel suppliers={names} selected={supplier.key} onSelect={setSelected} followUp={{ ...options, recipient: current.recipient }} />
        </>
      )}
    </section>
  );
}
