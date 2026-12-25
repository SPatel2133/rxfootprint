"use client";

import { Check, ChevronDown, Copy, Download, FileUp } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { download } from "@/lib/download";
import { isoDay, number, plural } from "@/lib/format";
import {
  DOMAINS, followUpRequest, MAX_REGISTER_BYTES, mergeRegister, missingEvidence, parseRegister, recordFor, REGISTER_STATUS_LABEL, REGISTER_STATUSES,
  RegisterError, registerCsv, registerJson, updateEntry,
  type DomainInfo, type FollowUpOptions, type Register, type RegisterEntry, type RegisterStatus,
} from "@/lib/register";
import { useCopy } from "@/lib/useCopy";

/** Kept in memory for the tab, so a new audit or a visit to another page does not clear it. Never stored or sent. */
let current: { register: Register; unsaved: boolean } = { register: {}, unsaved: false };
const listeners = new Set<() => void>();
const setStore = (next: typeof current) => {
  current = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const read = () => current;

const STATUS_STYLE: Record<RegisterStatus, string> = {
  not_answered: "text-ink-2",
  claimed_not_evidenced: "text-amber-900",
  evidenced: "font-medium text-ink",
};

function DomainEditor({ domain: d, entry: e, onChange }: { domain: DomainInfo; entry: RegisterEntry; onChange: (patch: Partial<RegisterEntry>) => void }) {
  const missing = missingEvidence(d, e);
  const field = "field mt-1 font-normal";
  return (
    <fieldset className="border-t border-line px-4 py-5">
      <legend className="float-left mb-3 w-full text-sm font-semibold">
        {d.label} <span className="font-normal text-ink-2">– {d.ask}</span>
      </legend>
      <div className="clear-both grid gap-x-4 gap-y-3 sm:grid-cols-2">
        <label className="block text-sm font-medium">
          Status
          <select className={field} value={e.status} onChange={(x) => onChange({ status: x.target.value as RegisterStatus })}>
            {REGISTER_STATUSES.map((s) => (
              <option key={s} value={s} disabled={s === "evidenced" && missing.length > 0}>
                {REGISTER_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium">
          Document date
          <input type="date" className={field} max={isoDay()} value={e.documentDate} onChange={(x) => onChange({ documentDate: x.target.value })} />
        </label>
        <label className="block text-sm font-medium sm:col-span-2">
          Evidence reference
          <input className={field} autoComplete="off" value={e.reference} placeholder="File name or document number" onChange={(x) => onChange({ reference: x.target.value })} />
        </label>
        <div className="sm:col-span-2">
          <p className="text-sm font-medium">The document states</p>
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
        </div>
        <label className="block text-sm font-medium">
          Reviewer note
          <textarea rows={2} className={`${field} resize-y py-2`} value={e.note} onChange={(x) => onChange({ note: x.target.value })} />
        </label>
        <label className="block text-sm font-medium">
          Next action
          <textarea rows={2} className={`${field} resize-y py-2`} value={e.nextAction} onChange={(x) => onChange({ nextAction: x.target.value })} />
        </label>
      </div>
      {e.status !== "evidenced" && (
        <p className="mt-3 text-[13px] text-ink-2">
          {missing.length > 0 ? `Before you can mark this evidenced: ${missing.join("; ")}.` : "Nothing is missing. You can mark this evidenced."}
        </p>
      )}
    </fieldset>
  );
}

export function RegisterPanel({ suppliers, selected, onSelect, followUp }: {
  suppliers: { key: string; name: string }[];
  /** The supplier whose letter is on screen. */
  selected: string;
  onSelect: (key: string) => void;
  followUp: FollowUpOptions;
}) {
  const { register, unsaved } = useSyncExternalStore(subscribe, read, read);
  // A supplier loaded from a file may not be in this audit, so it cannot be the letter's supplier.
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const records = useMemo(() => {
    const inAudit = new Set(suppliers.map((s) => s.key));
    return [
      ...suppliers.map((s) => ({ ...recordFor(register, s.key, s.name), name: s.name })),
      ...Object.values(register).filter((r) => !inAudit.has(r.key)),
    ];
  }, [suppliers, register]);
  const record = records.find((r) => r.key === (loadedKey ?? selected)) ?? records[0]!;
  const elsewhere = !suppliers.some((s) => s.key === record.key);
  const text = followUpRequest(record, { ...followUp, recipient: elsewhere ? undefined : followUp.recipient });
  const { copied, copy } = useCopy(text ?? "");

  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  const pick = (key: string) => {
    if (suppliers.some((s) => s.key === key)) {
      setLoadedKey(null);
      onSelect(key);
    } else setLoadedKey(key);
  };

  const change = (d: DomainInfo, patch: Partial<RegisterEntry>) =>
    setStore({
      register: { ...register, [record.key]: { ...record, entries: { ...record.entries, [d.key]: updateEntry(d, record.entries[d.key], patch) } } },
      unsaved: true,
    });

  async function load(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_REGISTER_BYTES) return setMessage({ text: `${file.name} is larger than 5 MB, so it is not a register from this page.`, error: true });
    try {
      const loaded = parseRegister(await file.text());
      setStore({ register: mergeRegister(read().register, loaded), unsaved: read().unsaved });
      setMessage({ text: `Loaded ${plural(loaded.length, "supplier")} from ${file.name}.`, error: false });
    } catch (e) {
      setMessage({ text: e instanceof RegisterError ? e.message : `Could not read ${file.name}. Try again.`, error: true });
    }
  }

  return (
    <details className="card group mt-5">
      <summary className="flex items-center justify-between gap-4 p-4 hover:bg-canvas">
        <span>
          <span className="block font-semibold">Supplier Follow-Up Register</span>
          <span className="block text-sm text-ink-2">Log what each supplier sends back, and write the follow-up for what is still open.</span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-ink-2 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>

      <div className="border-t border-line p-4">
        <p className="max-w-[75ch] text-sm text-ink-2">
          The register stays in this tab and is never uploaded. Save the file before you close the tab, keep it in your own
          document system, and load it here next time. You decide what each document shows. This page only checks that the
          record is complete.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              download(`supplier-register-${isoDay()}.json`, registerJson(records), "application/json");
              setStore({ register, unsaved: false });
            }}
          >
            <Download className="size-4" aria-hidden="true" /> Save register (JSON)
          </button>
          <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
            <FileUp className="size-4" aria-hidden="true" /> Load saved register
          </button>
          <button type="button" className="btn" onClick={() => download(`supplier-register-${isoDay()}.csv`, `\uFEFF${registerCsv(records)}`, "text/csv")}>
            <Download className="size-4" aria-hidden="true" /> Export register (CSV)
          </button>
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
          {unsaved && <span className="text-sm font-medium text-amber-900">Changes not saved to a file</span>}
        </div>
        {message && (
          <p
            role={message.error ? "alert" : "status"}
            className={`mt-3 text-sm ${message.error ? "rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-rose-900" : "text-ink-2"}`}
          >
            {message.text}
          </p>
        )}
      </div>

      <div className="max-h-80 overflow-auto border-t border-line" tabIndex={0} role="region" aria-label="Register by supplier">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="sticky top-0 bg-canvas text-left text-[13px] text-ink-2">
            <tr>
              <th className="px-4 py-2 font-normal">Supplier ({number(records.length)})</th>
              {DOMAINS.map((d) => (
                <th key={d.key} className="px-3 py-2 font-normal">
                  {d.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {records.map((r) => (
              <tr key={r.key} className={r.key === record.key ? "bg-canvas" : ""}>
                <th scope="row" className="px-4 py-2 text-left font-normal">
                  <button type="button" className={`link text-left ${r.key === record.key ? "font-semibold" : ""}`} aria-pressed={r.key === record.key} onClick={() => pick(r.key)}>
                    {r.name}
                  </button>
                </th>
                {DOMAINS.map((d) => (
                  <td key={d.key} className={`px-3 py-2 text-[13px] ${STATUS_STYLE[r.entries[d.key].status]}`}>
                    {REGISTER_STATUS_LABEL[r.entries[d.key].status]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="border-t border-line px-4 pt-5 pb-4">
        <h3 className="font-semibold">{record.name}</h3>
        {elsewhere && <p className="mt-0.5 text-sm text-ink-2">Loaded from a saved register. Not in this audit.</p>}
      </div>
      {DOMAINS.map((d) => (
        <DomainEditor key={`${record.key}-${d.key}`} domain={d} entry={record.entries[d.key]} onChange={(patch) => change(d, patch)} />
      ))}

      <div className="border-t border-line p-4">
        <h4 className="font-semibold">Follow-up request</h4>
        {text ? (
          <>
            <p className="mt-0.5 mb-3 text-sm text-ink-2">Lists only the items still open. Your reviewer notes and next actions are left out.</p>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn" onClick={() => void copy()}>
                {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                {copied ? "Copied" : "Copy follow-up request"}
              </button>
              <span role="status" className={copied === false ? "text-sm text-ink-2" : "sr-only"}>
                {copied === false ? "Your browser blocked copying. Select the text below instead." : copied ? "Follow-up request copied" : ""}
              </span>
            </div>
            <pre tabIndex={0} aria-label={`Follow-up to ${record.name}`} className="mt-3 max-h-80 overflow-y-auto rounded-md border border-line bg-canvas p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap">
              {text}
            </pre>
          </>
        ) : (
          <p className="mt-0.5 text-sm text-ink-2">All five items are evidenced. There is nothing left to ask.</p>
        )}
      </div>
    </details>
  );
}
