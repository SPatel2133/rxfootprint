"use client";

import { Check, ChevronDown, Circle, CircleCheck, CircleDashed, CircleX, Copy, Download, EyeOff, FileUp, Save, Trash2 } from "lucide-react";
import { memo, useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { download } from "@/lib/download";
import { isoDay, number, plural } from "@/lib/format";
import {
  DOMAINS, domainsFor, followUpRequest, isOverdue, MAX_REGISTER_BYTES, mergeRegister, missingEvidence, parseRegister, recordFor, REGISTER_STATUS_LABEL, REGISTER_STATUSES,
  RegisterError, registerCsv, registerJson, registerProgress, REQUEST_STATUS_LABEL, REQUEST_STATUSES, updateEntry,
  type DomainInfo, type FollowUpOptions, type Market, type RegisterEntry, type RegisterStatus, type RequestDetails, type RequestStatus, type SupplierRecord,
} from "@/lib/register";
import { emptyState, registerStores } from "@/lib/registerStore";
import { useCopy } from "@/lib/useCopy";

const STATUS_STYLE: Record<RegisterStatus, string> = {
  not_answered: "text-ink-2",
  refused: "text-rose-800",
  claimed_confidential: "text-amber-900",
  claimed_not_evidenced: "text-amber-900",
  evidenced: "font-medium text-ink",
};
const STATUS_ICON: Record<RegisterStatus, typeof Check> = { not_answered: Circle, refused: CircleX, claimed_confidential: EyeOff, claimed_not_evidenced: CircleDashed, evidenced: CircleCheck };

/** For the table, where the column already says what was asked. */
const SHORT_STATUS: Record<RegisterStatus, string> = { not_answered: "Open", refused: "Refused", claimed_confidential: "Confidential", claimed_not_evidenced: "Claimed", evidenced: "Evidenced" };

const progressText = ({ evidenced, total }: { evidenced: number; total: number }) => `${number(evidenced)} of ${number(total)} items evidenced`;

function ProgressBar({ evidenced, total }: { evidenced: number; total: number }) {
  return (
    <span className="block h-1.5 overflow-hidden rounded-card bg-line" aria-hidden="true">
      <span className="block h-full rounded-card bg-ink" style={{ width: `${total === 0 ? 0 : (evidenced / total) * 100}%` }} />
    </span>
  );
}

/** One evidence item: its status is always in reach, and the rest opens when there is something to record. */
function DomainEditor({ domain: d, entry: e, onChange }: { domain: DomainInfo; entry: RegisterEntry; onChange: (patch: Partial<RegisterEntry>) => void }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const missing = missingEvidence(d, e);
  const field = "field mt-1 font-normal";
  const Icon = STATUS_ICON[e.status];
  return (
    <li className="px-4 py-3" data-domain={d.key}>
      <div role="group" aria-label={d.label} className="grid items-center gap-x-3 gap-y-2 sm:grid-cols-[minmax(0,1fr)_200px_auto]">
        <div className="flex min-w-0 items-start gap-2">
          <Icon className={`mt-0.5 size-4 shrink-0 ${STATUS_STYLE[e.status]}`} aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-sm font-semibold">{d.label}</p>
            <p className="text-[13px] text-ink-2">
              {e.status === "evidenced" ? e.reference : missing.length > 0 ? `${plural(missing.length, "detail")} still to record` : "Complete. You can mark it evidenced."}
            </p>
          </div>
        </div>
        <div className="flex gap-2 sm:contents">
          <select
            aria-label={`${d.label} status`}
            className="field min-w-0 flex-1"
            value={e.status}
            onChange={(x) => {
              const status = x.target.value as RegisterStatus;
              if (status !== "not_answered" && status !== "evidenced") setOpen(true);
              onChange({ status });
            }}
          >
            {REGISTER_STATUSES.map((s) => (
              <option key={s} value={s} disabled={s === "evidenced" && missing.length > 0}>
                {REGISTER_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
          <button type="button" className="btn px-3" aria-expanded={open} aria-controls={id} aria-label={`Details for ${d.label}`} onClick={() => setOpen(!open)}>
            Details <ChevronDown className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
          </button>
        </div>
      </div>
      {open && (
        <div id={id} className="mt-3 grid gap-x-4 gap-y-3 rounded-card bg-canvas p-3 sm:ml-6 sm:grid-cols-2">
          <p className="text-[13px] text-ink-2 sm:col-span-2">{d.ask}</p>
          <label className="block text-sm font-medium">
            Evidence reference
            <input className={field} autoComplete="off" value={e.reference} placeholder="File name or document number" onChange={(x) => onChange({ reference: x.target.value })} />
          </label>
          <label className="block text-sm font-medium">
            Document date
            <input type="date" className={field} max={isoDay()} value={e.documentDate} onChange={(x) => onChange({ documentDate: x.target.value })} />
          </label>
          <fieldset className="sm:col-span-2">
            <legend className="text-sm font-medium">The document states</legend>
            <div className="mt-1 space-y-1">
              {d.points.map((p) => (
                <label key={p.key} className="flex min-h-7 items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1 size-4 shrink-0 accent-ink"
                    checked={e.confirmed.includes(p.key)}
                    onChange={(x) => onChange({ confirmed: x.target.checked ? [...e.confirmed, p.key] : e.confirmed.filter((k) => k !== p.key) })}
                  />
                  <span className="first-letter:uppercase">{p.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block text-sm font-medium">
            Reviewer note
            <textarea rows={2} className={`${field} resize-y py-2`} value={e.note} onChange={(x) => onChange({ note: x.target.value })} />
          </label>
          <label className="block text-sm font-medium">
            Next action
            <textarea rows={2} className={`${field} resize-y py-2`} value={e.nextAction} onChange={(x) => onChange({ nextAction: x.target.value })} />
          </label>
          {e.status !== "evidenced" && missing.length > 0 && (
            <p className="text-[13px] text-ink-2 sm:col-span-2">Before you can mark this evidenced: {missing.join("; ")}.</p>
          )}
        </div>
      )}
    </li>
  );
}

/** Where the request stands. Kept above the five items, because a refusal is about the whole letter. */
function RequestEditor({ record: r, replyBy, onChange }: { record: SupplierRecord; replyBy: string; onChange: (patch: Partial<RequestDetails>) => void }) {
  const field = "field mt-1 font-normal";
  const dated = (key: "sentDate" | "dueDate" | "contractExpiry", label: string) => (
    <label className="block text-sm font-medium">
      {label}
      <input type="date" className={field} value={r[key]} onChange={(e) => onChange({ [key]: e.target.value })} />
    </label>
  );
  return (
    <fieldset className="mt-4 rounded-card bg-canvas p-3" data-request={r.status}>
      <legend className="sr-only">Request to {r.name}</legend>
      <div className="grid gap-x-4 gap-y-3 sm:grid-cols-3">
        <label className="block text-sm font-medium">
          Request status
          <select
            className={field}
            value={r.status}
            onChange={(e) => {
              const status = e.target.value as RequestStatus;
              // A request that went out has a date. Today's is right far more often than none.
              onChange({ status, ...(status !== "not_contacted" && !r.sentDate ? { sentDate: isoDay() } : {}), ...(status === "sent" && !r.dueDate ? { dueDate: replyBy } : {}) });
            }}
          >
            {REQUEST_STATUSES.map((s) => (
              <option key={s} value={s}>
                {REQUEST_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        {dated("sentDate", "Date sent")}
        {dated("dueDate", "Reply due")}
        <label className="block text-sm font-medium sm:col-span-2">
          Contract reference
          <input className={field} autoComplete="off" value={r.contractRef} onChange={(e) => onChange({ contractRef: e.target.value })} />
        </label>
        {dated("contractExpiry", "Contract expiry")}
      </div>
      {isOverdue(r) && <p className="mt-2 text-sm font-medium text-amber-900">The reply is overdue. If nothing came, record “{REQUEST_STATUS_LABEL.no_response}”.</p>}
    </fieldset>
  );
}

/** Every supplier at a glance. Tab reaches the selected one, and the arrow keys move between them. */
const SupplierTable = memo(function SupplierTable({ records, selected, onPick }: { records: SupplierRecord[]; selected: string; onPick: (key: string) => void }) {
  const move = (e: React.KeyboardEvent<HTMLTableSectionElement>) => {
    const buttons = [...e.currentTarget.querySelectorAll("button")];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: buttons.length - 1 }[e.key];
    if (at < 0 || to === undefined) return;
    e.preventDefault();
    buttons[to]?.focus();
  };
  return (
    <div className="hidden max-h-72 overflow-y-auto border-t border-line md:block" role="region" aria-label="Register by supplier">
      <table className="w-full table-fixed text-sm">
        <thead className="sticky top-0 z-1 bg-canvas text-left text-[13px] text-ink-2">
          <tr>
            <th scope="col" className="w-[26%] px-4 py-2 font-normal">
              Supplier ({number(records.length)})
            </th>
            <th scope="col" className="w-[15%] px-2 py-2 font-normal">
              Request
            </th>
            {DOMAINS.map((d) => (
              <th key={d.key} scope="col" className="px-2 py-2 font-normal">
                {d.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line" onKeyDown={move}>
          {records.map((r) => {
            const active = r.key === selected;
            return (
              <tr key={r.key} className={active ? "bg-canvas" : ""}>
                <th scope="row" className="px-4 py-1.5 text-left font-normal">
                  <button
                    type="button"
                    tabIndex={active ? 0 : -1}
                    aria-current={active || undefined}
                    className={`link min-h-8 text-left break-words ${active ? "font-semibold" : ""}`}
                    onClick={() => onPick(r.key)}
                  >
                    {r.name}
                  </button>
                </th>
                <td className={`px-2 py-1.5 text-[13px] ${r.status === "refused" ? "text-rose-800" : r.status === "no_response" || isOverdue(r) ? "text-amber-900" : "text-ink-2"}`}>
                  {isOverdue(r) ? "Overdue" : REQUEST_STATUS_LABEL[r.status]}
                </td>
                {DOMAINS.map((d) => {
                  const { status } = r.entries[d.key];
                  const Icon = STATUS_ICON[status];
                  return (
                    <td key={d.key} className={`px-2 py-1.5 text-[13px] ${STATUS_STYLE[status]}`}>
                      <span className="flex items-center gap-1.5">
                        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                        {SHORT_STATUS[status]}
                      </span>
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
});

export interface RegisterSupplier {
  key: string;
  name: string;
  /** From the hospital's own list. */
  contractRef?: string;
  contractExpiry?: string;
}

export function RegisterPanel({ suppliers, selected, onSelect, followUp, market = "us" }: {
  suppliers: RegisterSupplier[];
  /** The supplier whose letter is on screen. */
  selected: string;
  onSelect: (key: string) => void;
  followUp: FollowUpOptions;
  /** Each market has its own register and its own place in storage. */
  market?: Market;
}) {
  const store = registerStores[market];
  const { register, saved, unreadable } = useSyncExternalStore(store.subscribe, store.read, emptyState);
  const domains = domainsFor(market);
  const [clearing, setClearing] = useState(false);
  // A supplier loaded from a file may not be in this audit, so it cannot be the letter's supplier.
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [open, setOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const records = useMemo(() => {
    const inAudit = new Set(suppliers.map((s) => s.key));
    return [
      ...suppliers.map((s) => ({ ...recordFor(register, s.key, s.name, s), name: s.name })),
      ...Object.values(register).filter((r) => !inAudit.has(r.key)),
    ];
  }, [suppliers, register]);
  const record = records.find((r) => r.key === (loadedKey ?? selected)) ?? records[0]!;
  const elsewhere = !suppliers.some((s) => s.key === record.key);
  const text = followUpRequest(record, { ...followUp, market, recipient: elsewhere ? undefined : followUp.recipient });
  const { copied, copy } = useCopy(text ?? "");

  useEffect(() => {
    if (saved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saved]);

  const pick = useCallback(
    (key: string) => {
      const inAudit = suppliers.some((s) => s.key === key);
      setLoadedKey(inAudit ? null : key);
      if (inAudit) onSelect(key);
    },
    [suppliers, onSelect],
  );

  const put = (next: SupplierRecord) => store.update({ ...register, [next.key]: next });
  const change = (d: DomainInfo, patch: Partial<RegisterEntry>) => put({ ...record, entries: { ...record.entries, [d.key]: updateEntry(d, record.entries[d.key], patch) } });

  async function load(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_REGISTER_BYTES) return setMessage({ text: `${file.name} is larger than 5 MB, so it is not a register from this page.`, error: true });
    try {
      const loaded = parseRegister(await file.text());
      store.update(mergeRegister(store.read().register, loaded));
      setMessage({ text: `Loaded ${plural(loaded.length, "supplier")} from ${file.name}.`, error: false });
    } catch (e) {
      setMessage({ text: e instanceof RegisterError ? e.message : `Could not read ${file.name}. Try again.`, error: true });
    }
  }

  // With hundreds of suppliers the table is the slow part, so typing does not wait for it.
  const tableRecords = useDeferredValue(records);
  const file = market === "us" ? "supplier-register" : "din-owner-register";
  const refusals = records.filter((r) => r.status === "refused" || r.status === "no_response").length;
  const overall = registerProgress(records);
  const own = registerProgress([record]);

  return (
    <details id={market === "us" ? "audit-register" : "din-register"} className={`card group mt-5 ${market === "us" ? "scroll-mt-10 md:scroll-mt-4" : "scroll-mt-28"}`} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="flex items-center justify-between gap-4 p-4 hover:bg-canvas">
        <span className="min-w-0">
          <span className="block font-semibold">{market === "us" ? "Supplier Follow-Up Register" : "DIN Owner Follow-Up Register"}</span>
          <span className="block text-sm text-ink-2">
            {progressText(overall)} across {plural(records.length, market === "us" ? "supplier" : "DIN owner")}
            {refusals > 0 && `. ${plural(refusals, "refusal or non-response", "refusals and non-responses")} on record`}
          </span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-ink-2 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>

      {/* Not rendered while closed, so typing in the letter form never redraws a long register. */}
      {open && (
        <>
          <div className="border-t border-line p-4">
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
              <button
                type="button"
                className="btn col-span-2"
                onClick={() => download(`${file}-${isoDay()}.csv`, `\uFEFF${registerCsv(records, undefined, market)}`, "text/csv")}
              >
                <Download className="size-4" aria-hidden="true" /> Export Register CSV
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => download(`${file}-${isoDay()}.json`, registerJson(records), "application/json")}
              >
                <Save className="size-4" aria-hidden="true" /> Export JSON
              </button>
              <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
                <FileUp className="size-4" aria-hidden="true" /> Import JSON
              </button>
              {clearing ? (
                <span role="group" aria-label="Clear the register?" className="col-span-2 flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium">Delete every record in this browser?</span>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      store.clear();
                      setClearing(false);
                      setLoadedKey(null);
                      setMessage({ text: "The register is empty.", error: false });
                    }}
                  >
                    Yes, clear it
                  </button>
                  <button type="button" className="btn" onClick={() => setClearing(false)}>
                    Keep it
                  </button>
                </span>
              ) : (
                <button type="button" className="btn col-span-2" disabled={Object.keys(register).length === 0 && !unreadable} onClick={() => setClearing(true)}>
                  <Trash2 className="size-4" aria-hidden="true" /> Clear register
                </button>
              )}
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                aria-label="Choose a saved register"
                onChange={(e) => {
                  void load(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              {!saved && <span className="col-span-2 text-sm font-medium text-amber-900">This browser is not keeping your changes. Export JSON before you close the tab.</span>}
            </div>
            <p className="mt-2 text-[13px] text-ink-2">
              Saved in this browser as you work, and never uploaded. Anyone who uses this browser profile can read it, so clear it on a shared computer. Export JSON to keep a copy or to move it.
              {unreadable && " An earlier register in this browser could not be read. Your next change replaces it."}
            </p>
            {message && (
              <p
                role={message.error ? "alert" : "status"}
                className={`mt-3 text-sm ${message.error ? "rounded-card border border-rose-200 bg-rose-50 px-3 py-2 text-rose-900" : "text-ink-2"}`}
              >
                {message.text}
              </p>
            )}
          </div>

          <SupplierTable records={tableRecords} selected={record.key} onPick={pick} />
          <label className="block border-t border-line p-4 text-sm font-medium md:hidden">
            Supplier in the register
            <select className="field mt-1 font-normal" value={record.key} onChange={(e) => pick(e.target.value)}>
              {records.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.name} ({registerProgress([r]).evidenced} of {DOMAINS.length})
                </option>
              ))}
            </select>
          </label>

          <div className="grid border-t border-line lg:grid-cols-[minmax(0,1fr)_400px]">
            <section aria-label={`Evidence from ${record.name}`} className="min-w-0">
              <div className="px-4 pt-4 pb-2">
                <h3 className="font-semibold break-words">{record.name}</h3>
                {elsewhere && <p className="text-sm text-ink-2">Loaded from a saved register. Not in this audit.</p>}
                <p role="status" className="mt-0.5 mb-2 text-sm text-ink-2">
                  {progressText(own)}
                </p>
                <ProgressBar {...own} />
                <RequestEditor record={record} replyBy={followUp.replyBy} onChange={(patch) => put({ ...record, ...patch })} />
              </div>
              <ul className="divide-y divide-line">
                {domains.map((d) => (
                  <DomainEditor key={`${record.key}-${d.key}`} domain={d} entry={record.entries[d.key]} onChange={(patch) => change(d, patch)} />
                ))}
              </ul>
              <p className="px-4 pt-1 pb-4 text-[13px] text-ink-2">You decide what each document shows. This page only checks that the record is complete.</p>
            </section>

            <section aria-label="Follow-up request" className="min-w-0 border-t border-line p-4 lg:border-t-0 lg:border-l">
              <div className="lg:sticky lg:top-24">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">Follow-up request</h3>
                  {text && (
                    <button type="button" className="btn btn-primary" onClick={() => void copy()}>
                      {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                      {copied ? "Copied" : "Copy Follow-Up"}
                    </button>
                  )}
                </div>
                <p role="status" className={copied === false ? "mt-2 text-sm text-ink-2" : "sr-only"}>
                  {copied === false ? "Your browser blocked copying. Select the text below instead." : copied ? "Follow-up request copied" : ""}
                </p>
                {text ? (
                  <>
                    <p className="mt-1 text-[13px] text-ink-2">Lists only open items. Your notes and next actions are left out.</p>
                    <pre
                      tabIndex={0}
                      aria-label={`Follow-up to ${record.name}`}
                      className="mt-3 max-h-[60dvh] overflow-y-auto rounded-card border border-line bg-canvas p-3 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap"
                    >
                      {text}
                    </pre>
                  </>
                ) : (
                  <p className="mt-1 text-sm text-ink-2">All five items are evidenced. There is nothing left to ask.</p>
                )}
              </div>
            </section>
          </div>
        </>
      )}
    </details>
  );
}
