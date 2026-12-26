"use client";

import { Check, Copy, Download } from "lucide-react";
import { useMemo, useState } from "react";
import { useDataset } from "@/lib/data";
import { download, slug } from "@/lib/download";
import { date, isoDay, number, plural } from "@/lib/format";
import {
  defaultRecipient, defaultRecipientMode, disclosureLetter, FDA_ONLY_NOTICE, GROUP_LABEL, letterOpenings, nextRenewal, OPENING_LABEL, productCount, productScheduleCsv, RANKING_NOTE,
  RECIPIENT_MODES, REFERENCES, supplierExpiryWarnings, supplierLabel, technicalAnnex,
  type GroupBy, type LetterCoverage, type LetterOptions, type RecipientMode, type Supplier,
} from "@/lib/letter";
import { renewalStatus, RENEWAL_TAG } from "@/lib/contract";
import type { VolumeBasis } from "@/lib/formulary";
import type { BuildMode } from "@/lib/types";
import { useCopy } from "@/lib/useCopy";
import { ExpiryBadge } from "./Evidence";
import { RegisterPanel } from "./RegisterPanel";
import { LoadError, Source } from "./ui";

type Shared = Pick<LetterOptions, "organization" | "contact" | "date" | "replyBy">;
/** What the reader changed for one supplier. Anything unset uses the default for that supplier. */
type Choice = { mode?: RecipientMode; recipient?: string };

/** Only for a contract that ends soon or has ended. */
export function RenewalTag({ expiry, asOf }: { expiry: string | null | undefined; asOf: string }) {
  const status = renewalStatus(expiry, asOf);
  if (status !== "renewal_window" && status !== "expired") return null;
  return (
    <span className={`inline-block rounded border px-2 py-0.5 text-[13px] leading-5 font-medium ${status === "expired" ? "border-rose-300 bg-rose-50 text-rose-900" : "border-amber-300 bg-amber-50 text-amber-950"}`}>
      {status === "expired" ? "Contract expired" : RENEWAL_TAG}
    </span>
  );
}

const MODES = Object.keys(RECIPIENT_MODES) as RecipientMode[];

const GROUPS = Object.keys(GROUP_LABEL) as GroupBy[];
const GROUP_HELP: Record<GroupBy, string> = {
  labeler: "One letter for each firm named on the label, the one you buy from. It covers products with no factory on record too.",
  factory: "One letter for each maker behind the linked sites. For buyers who write to manufacturers directly.",
};

/** How many audited lines the letters reach, and what became of the rest. */
export function CoverageNote({ c, groupBy }: { c: LetterCoverage; groupBy: GroupBy }) {
  const rest = [
    c.unlinked > 0 && `${plural(c.unlinked, "line has", "lines have")} no linked factory, so only the ${GROUP_LABEL.labeler.toLowerCase()} view writes about ${c.unlinked === 1 ? "it" : "them"}`,
    c.settled > 0 && `${plural(c.settled, "line has", "lines have")} no open question`,
    c.unidentified > 0 && `${plural(c.unidentified, "line has", "lines have")} no NDC match, so nobody to write to`,
  ].filter(Boolean);
  return (
    <p data-coverage={`${c.covered}/${c.total}`} className={`mt-3 max-w-[80ch] text-sm ${c.unlinked > 0 && groupBy === "factory" ? "rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-950" : "text-ink-2"}`}>
      <strong className="font-semibold text-ink">
        Letters cover {number(c.covered)} of {plural(c.total, "audited line")}.
      </strong>{" "}
      {rest.length > 0 && `${rest.join(". ")}.`}
    </p>
  );
}

/** Rendered only after an audit has run in the browser, so reading today's date here is safe. */
export function LetterPanel({ suppliers, asOf, buildMode, basis = null, groupBy = "labeler", onGroupBy, coverage = null, mixedUnits = false }: {
  suppliers: Supplier[];
  asOf: string;
  buildMode?: BuildMode | null;
  /** What ranks the suppliers, where the list or the index gives a volume. */
  basis?: VolumeBasis | null;
  groupBy?: GroupBy;
  onGroupBy?: (g: GroupBy) => void;
  coverage?: LetterCoverage | null;
  /** The quantities are in different units, so they rank nothing. */
  mixedUnits?: boolean;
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
          {supplierLabel(s)} ({productCount(s)}) – {nextRenewal(s, asOf) ? RENEWAL_TAG : OPENING_LABEL[letterOpenings(s, buildMode)[0]!]}
        </option>
      )),
    [suppliers, buildMode, asOf],
  );
  const names = useMemo(
    () =>
      suppliers.map((s) => {
        const numbers = [...new Set((s.contracts ?? []).flatMap((c) => c.number ?? []))];
        const ends = (s.contracts ?? []).flatMap((c) => c.expiry ?? []).sort();
        return { key: s.key, name: supplierLabel(s), contractRef: numbers.join(", "), contractExpiry: ends[0] ?? "" };
      }),
    [suppliers],
  );
  const contracts = supplier?.contracts ?? [];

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

      {onGroupBy && (
        <fieldset className="mt-5">
          <legend className="sr-only">Group letters by</legend>
          <div className="flex flex-wrap items-center gap-3">
            <span aria-hidden="true" className="text-sm font-medium">
              Group by
            </span>
            <span className="inline-flex overflow-hidden rounded-md border border-line-strong">
              {GROUPS.map((g) => (
                <button
                  key={g}
                  type="button"
                  aria-pressed={groupBy === g}
                  onClick={() => onGroupBy(g)}
                  className="min-h-10 bg-surface px-3.5 text-sm font-medium text-ink-2 hover:text-ink focus-visible:-outline-offset-2 aria-pressed:bg-ink aria-pressed:text-white"
                >
                  {GROUP_LABEL[g]}
                </button>
              ))}
            </span>
            <span className="text-[13px] text-ink-2">{GROUP_HELP[groupBy]}</span>
          </div>
        </fieldset>
      )}
      {coverage && <CoverageNote c={coverage} groupBy={groupBy} />}

      {!supplier || !current ? (
        <div className="card mt-5 p-5">
          <p className="font-medium">No letters to write from this list.</p>
          <p className="mt-1 max-w-[65ch] text-sm text-ink-2">
            Letters need at least one line matched by NDC with an open evidence question. Lines matched by name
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
                    {mixedUnits && " Your quantities use different units of measure, so volume does not count here."}
                  </span>
                </label>
                {contracts.length > 0 && (
                  <ul aria-label="Contracts with this supplier" className="space-y-1.5 text-sm">
                    {contracts.map((c) => (
                      <li key={`${c.number}|${c.expiry}`} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-medium">{c.number ?? "Contract"}</span>
                        {c.expiry && <span className="text-ink-2">ends {date(c.expiry)}</span>}
                        <RenewalTag expiry={c.expiry} asOf={asOf} />
                      </li>
                    ))}
                  </ul>
                )}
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
