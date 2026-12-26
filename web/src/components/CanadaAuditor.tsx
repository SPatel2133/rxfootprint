"use client";

import { ChevronDown, Download, FileUp, Lock } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  auditCanada, canadaBrief, canadaReportCsv, columnsInDoubt, INTERCHANGE_NOTE, readCanadaFormulary, summariseCanada,
  type CanadaColumns, type CanadaLayout, type CanadaMetric, type CanadaRow, type CanadaSummary,
} from "@/lib/canada/audit";
import { useCanadaDataset } from "@/lib/canada/data";
import { dinOwners, type CanadaSupplier } from "@/lib/canada/letter";
import { isSoleOwner, SOLE_OWNER_NOTE } from "@/lib/canada/owners";
import { brandName, CRITICAL_NOTE, formText, hasPnec, ingredientList, OWNER_NOTE, ownerAddress, ownerName, strengthList } from "@/lib/canada/product";
import { canadaIndex } from "@/lib/canada/search";
import type { CanadaDrugRecord, Lang } from "@/lib/canada/types";
import { CsvError } from "@/lib/csv";
import { dataOf, useDataset } from "@/lib/data";
import { download } from "@/lib/download";
import { leaveDrawerEntry, onDrawerEntry, pushDrawerEntry } from "@/lib/drawerHistory";
import { isoDay, number, percent, plural } from "@/lib/format";
import { CanadaDrugDrawer, SupplyStatusBadges } from "./CanadaDrugDrawer";
import { CanadaLetter, TextActions } from "./CanadaLetter";
import { FilterChip, KpiTile } from "./ColumnMapping";
import { RegisterPanel } from "./RegisterPanel";
import { LoadError } from "./ui";

const MAX_BYTES = 5_000_000;
const MAX_LINES = 20_000;
const PAGE = 50;
const EXAMPLE = "02292270\n2402084\ncefazolin 1 g vial";

interface Input {
  text: string;
  from: string;
  count: number;
  /** Set once the reader corrects a column. */
  columns: CanadaColumns | null;
}

type Show = "all" | "matched" | "pnec" | "critical" | "sole" | "name" | "none";

const SHOWS: Record<Show, (r: CanadaRow) => boolean> = {
  all: () => true,
  matched: (r) => r.drug !== null,
  pnec: (r) => r.drug !== null && hasPnec(r.drug),
  critical: (r) => r.drug !== null && r.drug.critical_vulnerable,
  sole: (r) => r.drug !== null && isSoleOwner(r.drug),
  name: (r) => r.match === "name",
  none: (r) => r.match === "none",
};

export const filterCanadaLines = (rows: CanadaRow[], show: Show): CanadaRow[] => rows.filter(SHOWS[show]);

/** These figures and no more. Canada publishes nothing that would let one product be called better documented than another. */
export function CanadaMetrics({ s, show = "all", onShow }: {
  s: CanadaSummary;
  show?: Show;
  /** Makes each figure a button that shows its lines, or all of them again. The one that is zero for everybody stays plain. */
  onShow?: (show: Show) => void;
}) {
  const share = (m: CanadaMetric): string[] => [
    `${percent(m.lines, s.matched.lines)} of matched lines`,
    ...(s.matched.units && m.units !== null ? [`${percent(m.units, s.matched.units)} of matched volume`] : []),
  ];
  const tile = (id: Show, m: CanadaMetric, label: string, note: string, shares = share(m), of = s.matched.lines, className = "") => (
    <KpiTile key={id} label={label} count={m.lines} of={of} shares={shares} note={note} pressed={show === id} onToggle={onShow && (() => onShow(show === id ? "all" : id))} className={className} />
  );
  return (
    <div role="group" aria-label={onShow ? "Summary. Press a figure to list its lines" : "Summary"} className="grid grid-cols-2 gap-px overflow-hidden rounded-card border border-line bg-line lg:grid-cols-5">
      {tile("matched", s.matched, "Matched antibiotic DINs", `${plural(s.uniqueDins, "distinct DIN")} from ${plural(s.owners, "DIN owner")}`, [
        `${percent(s.matched.lines, s.total)} of all lines`,
        ...(s.totalUnits && s.matched.units !== null ? [`${percent(s.matched.units, s.totalUnits)} of formulary volume`] : []),
      ], s.total)}
      <KpiTile label="Publicly named manufacturing sites" count={0} of={s.matched.lines} shares={["0% of matched lines"]} note="Not public in Canada, for any DIN from any company" />
      {tile("pnec", s.pnec, "WHO or AMRIA PNEC target", "A discharge target is published for an ingredient")}
      {tile("critical", s.critical, "Critical and Vulnerable Drug List", "On Health Canada’s list. Protect their supply")}
      {tile("sole", s.soleOwner, "Sole DIN owner", "Products with a sole DIN owner, listed or not. No change suggested; ask at renewal", undefined, undefined, "col-span-2 lg:col-span-1")}
    </div>
  );
}

const FIELDS: { key: keyof CanadaColumns; label: string }[] = [
  { key: "din", label: "DIN" },
  { key: "name", label: "Drug name" },
  { key: "units", label: "Annual units" },
];
const shorten = (s: string) => (s.length > 24 ? `${s.slice(0, 23)}…` : s);

function DinColumnMapping({ layout, matched, total, chosen, onChange, onReset }: {
  layout: CanadaLayout;
  matched: number;
  total: number;
  chosen: boolean;
  onChange: (columns: CanadaColumns) => void;
  onReset: () => void;
}) {
  if (layout.labels.length < 2) return null;
  const inDoubt = columnsInDoubt(layout, matched, total);
  return (
    <section aria-label="Column mapping" className={`mt-5 rounded-card border bg-surface p-4 ${inDoubt ? "border-amber-300" : "border-line"}`}>
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="min-w-48 flex-1 text-sm">
          <p className="font-semibold">Column mapping</p>
          <p className="text-ink-2">
            {matched * 2 < total
              ? `Only ${number(matched)} of ${plural(total, "line")} matched by DIN. Check that each column is what it should be.`
              : inDoubt
                ? "More than one column looks like a DIN. We used the one that matches the index best."
                : "How we read your file. Change a column to run the audit again."}{" "}
            {layout.headerLine === null ? "No header row found." : layout.headerLine > 1 && `Header on row ${layout.headerLine}.`}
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

const KIND_LABEL = { din: "DIN not matched", npn: "NPN, not a DIN", pin: "PIN, not a DIN", invalid: "Not a DIN" } as const;

const CanadaAuditLine = memo(function CanadaAuditLine({ row: r, onOpen }: { row: CanadaRow; onOpen: (d: CanadaDrugRecord) => void }) {
  const [open, setOpen] = useState(false);
  const d = r.drug;
  const id = `din-line-${r.line}`;
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="grid w-full items-start gap-x-4 gap-y-2 px-4 py-3.5 text-left hover:bg-canvas focus-visible:-outline-offset-2 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_210px_16px] md:items-center"
      >
        <span className="min-w-0 break-words">
          <span className="block font-semibold">{d ? brandName(d) : (r.name ?? r.code)}</span>
          <span className="block text-sm text-ink-2">
            {d && `${ingredientList(d)} ${strengthList(d)}, `}
            line {r.line}
            {r.units !== null && `, ${number(r.units)} units a year`}
            {r.badUnits !== undefined && `, quantity “${r.badUnits}” ignored (not a positive whole number)`}
          </span>
          {r.code && <span className="block font-mono text-[13px] text-ink-2">{r.code}</span>}
          {r.notes.map((n) => (
            <span key={n} className="block text-[13px] text-ink-2">
              {n}. {d && <>Read as DIN <span className="font-mono">{d.din}</span></>}
            </span>
          ))}
        </span>
        <span className="min-w-0 text-sm">
          {d ? (
            <>
              <span className="block">
                <span className="text-ink-2">DIN owner: </span>
                {ownerName(d)}
              </span>
              <span className="block text-ink-2">Factory: not public in Canada</span>
            </>
          ) : r.match === "name" ? (
            <span className="text-ink-2">Name only. {plural(r.candidates.length, "possible DIN")}, so the product is unknown.</span>
          ) : (
            <span className="text-ink-2">{r.reason}</span>
          )}
        </span>
        <span className="text-sm">
          {d && <SupplyStatusBadges drug={d} />}
          {d && <span className="mt-1 block text-[13px] text-ink-2">{hasPnec(d) ? "PNEC target published" : "No PNEC target"}</span>}
          {!d && <span className="text-ink-2">{r.match === "name" ? "Needs a DIN" : KIND_LABEL[r.reading?.kind ?? "din"]}</span>}
        </span>
        <ChevronDown className={`hidden size-4 text-ink-2 transition-transform md:block ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && (
        <div id={id} className="border-t border-line bg-canvas px-4 py-4 text-sm">
          {d ? (
            <div className="max-w-3xl space-y-2">
              <p>
                {formText(d).replace(/^./, (c) => c.toUpperCase())}. DIN owner: {ownerName(d)}
                {ownerAddress(d) && `, ${ownerAddress(d)}`}. <span className="text-ink-2">{OWNER_NOTE}.</span>
              </p>
              {d.critical_vulnerable && <p className="text-amber-950">{CRITICAL_NOTE}</p>}
              {isSoleOwner(d) && <p className="text-amber-950">{SOLE_OWNER_NOTE}</p>}
              <button type="button" className="btn" onClick={() => onOpen(d)}>
                Record, targets and letter
              </button>
            </div>
          ) : r.match === "name" ? (
            <div className="space-y-2">
              <p className="text-ink-2">Add the DIN from the label or invoice to identify the product. Until then this line is left out of the figures. Possible DINs:</p>
              <ul className="space-y-0.5">
                {r.candidates.slice(0, 8).map((c) => (
                  <li key={c.din}>
                    <span className="font-mono text-[13px]">{c.din}</span> {brandName(c)}, {strengthList(c)}, {ownerName(c)}
                  </li>
                ))}
              </ul>
              {r.candidates.length > 8 && <p className="text-ink-2">And {number(r.candidates.length - 8)} more.</p>}
            </div>
          ) : (
            <p className="max-w-[70ch] text-ink-2">
              The index covers marketed human antibiotics only, so a valid DIN for another drug lands here too. This line is left out of the figures.
            </p>
          )}
        </div>
      )}
    </li>
  );
});

function OwnerLetters({ suppliers, hasUnits }: { suppliers: CanadaSupplier[]; hasUnits: boolean }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [options, setOptions] = useState(() => ({ lang: "en" as Lang, organization: "", contact: "", date: isoDay(), replyBy: isoDay(30) }));
  const supplier = suppliers.find((s) => s.key === selected) ?? suppliers[0]!;
  const set = (patch: Partial<typeof options>) => setOptions((o) => ({ ...o, ...patch }));
  const owners = useMemo(() => suppliers.map((s) => ({ key: s.key, name: s.name })), [suppliers]);
  return (
    <section id="din-letters" className="mt-14 scroll-mt-28">
      <h2 className="text-2xl font-semibold">Ask each DIN owner for the sites</h2>
      <p className="mt-2 max-w-[70ch] text-ink-2">
        One request for each DIN owner, in English or French. It asks for the CPID sites, the licence annex entries, the effluent evidence and any confidentiality claim, and it protects
        continuity of supply.
      </p>
      <div className="mt-5 grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <label className="block text-sm font-medium">
            DIN owner
            <select className="field mt-1 font-normal" value={supplier.key} onChange={(e) => setSelected(e.target.value)}>
              {suppliers.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.name} ({plural(s.items.length, "DIN")}
                  {s.units !== null && `, ${number(s.units)} units`})
                </option>
              ))}
            </select>
            <span className="mt-1 block text-[13px] font-normal text-ink-2">
              {plural(suppliers.length, "DIN owner")}, in order of {hasUnits ? "your annual units, then " : ""}number of DINs. The order says nothing about how open a company is.
            </span>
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
            <input type="date" className="field mt-1 font-normal" value={options.replyBy} min={options.date} onChange={(e) => e.target.value && set({ replyBy: e.target.value })} />
          </label>
          <p className="border-t border-line pt-4 text-[13px] text-ink-2">
            Read the letter before you send it. The DIN owner may not be the firm you hold a contract with. The product schedule lists every DIN with blank columns for the answers, and it
            carries your annual units.
          </p>
        </div>
        <CanadaLetter supplier={supplier} options={options} onLang={(lang) => set({ lang })} schedule />
      </div>
      <RegisterPanel market="canada" suppliers={owners} selected={supplier.key} onSelect={setSelected} followUp={{ ...options, recipient: supplier.name }} />
    </section>
  );
}

export function CanadaAuditor() {
  const data = useCanadaDataset("drugs");
  const metaData = useCanadaDataset("meta");
  const meta = dataOf(metaData.state);
  const drugs = dataOf(data.state);
  const pnec = useDataset("pnec_table");
  const table = dataOf(pnec.state);

  const [text, setText] = useState("");
  const [input, setInput] = useState<Input | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [show, setShow] = useState<Show>("all");
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<CanadaDrugRecord | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLHeadingElement>(null);
  const linesRef = useRef<HTMLHeadingElement>(null);

  const read = useMemo(() => (input && drugs ? readCanadaFormulary(input.text, canadaIndex(drugs).byDin, input.columns) : null), [input, drugs]);
  const rows = useMemo(() => (read && drugs ? auditCanada(read.lines, canadaIndex(drugs)) : null), [read, drugs]);
  const summary = useMemo(() => (rows ? summariseCanada(rows) : null), [rows]);
  const suppliers = useMemo(() => (rows ? dinOwners(rows) : []), [rows]);
  const brief = useMemo(() => (rows && summary ? canadaBrief({ rows, summary, table, meta, preparedOn: isoDay() }) : ""), [rows, summary, table, meta]);
  const shown = useMemo(() => filterCanadaLines(rows ?? [], show), [rows, show]);

  const showLines = (next: Show) => {
    setShow(next);
    setLimit(PAGE);
  };
  /** From a tile, the list may start below the screen. Bring it up, so the press visibly does something. */
  const showTile = (next: Show) => {
    showLines(next);
    if (next !== "all" && (linesRef.current?.getBoundingClientRect().bottom ?? 0) > window.innerHeight - 120) requestAnimationFrame(() => linesRef.current?.scrollIntoView({ block: "start" }));
  };

  // Back closes the drawer and keeps the list. The product never goes into the address.
  const openDrug = useCallback((d: CanadaDrugRecord) => {
    if (!onDrawerEntry()) pushDrawerEntry();
    setOpen(d);
  }, []);
  const closeDrug = useCallback(() => void (leaveDrawerEntry() || setOpen(null)), []);
  useEffect(() => {
    const onPop = () => !onDrawerEntry() && setOpen(null);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function run(content: string, from: string) {
    let count: number;
    try {
      count = readCanadaFormulary(content).lines.length;
    } catch (e) {
      if (!(e instanceof CsvError)) throw e;
      setInput(null); // results from an earlier list must not sit under this error
      return setProblem(`${e.message} Nothing was audited, so no line is skipped by mistake.`);
    }
    if (count === 0) return setProblem("That list has no rows with a DIN or drug name. Add at least one and run it again.");
    if (count > MAX_LINES) return setProblem(`That list has ${number(count)} rows. Split it into files of ${number(MAX_LINES)} or fewer.`);
    setProblem(null);
    showLines("all");
    setInput({ text: content, from, count, columns: null });
    requestAnimationFrame(() => {
      resultsRef.current?.focus({ preventScroll: true });
      resultsRef.current?.scrollIntoView({ block: "start" });
    });
  }

  async function readFile(file: File | undefined) {
    if (!file) return;
    if (/\.(xlsx?|pdf|docx?)$/i.test(file.name)) return setProblem(`${file.name} is not a CSV. Export it as CSV first, then add it here.`);
    if (file.size > MAX_BYTES) return setProblem(`${file.name} is larger than 5 MB. Keep only the DIN, name and units columns, or split the file.`);
    try {
      const content = await file.text();
      setText(content);
      run(content, file.name);
    } catch {
      setProblem(`Could not read ${file.name}. Check that the file still exists and try again.`);
    }
  }

  async function loadSample() {
    setBusy(true);
    try {
      const res = await fetch("/data/canada/sample_formulary.csv");
      if (!res.ok) throw new Error();
      const content = await res.text();
      setText(content);
      run(content, "the sample Canadian hospital formulary");
    } catch {
      setProblem("Could not load the sample formulary. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const filters = summary && ([
    ["all", "All lines", summary.total], ["matched", "Matched by DIN", summary.matched.lines], ["pnec", "WHO or AMRIA PNEC target", summary.pnec.lines],
    ["critical", "Critical and Vulnerable Drug List", summary.critical.lines], ["sole", "Sole DIN owner", summary.soleOwner.lines],
    ["name", "Name only", summary.nameOnly], ["none", "Not matched", summary.unmatched],
  ] as const);

  return (
    <section id="din-audit" aria-label="DIN formulary audit" className="shell scroll-mt-28">
      <div className="card p-4 sm:p-6">
        <p className="flex items-start gap-2 text-sm">
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            <strong className="font-semibold">Runs 100% in your browser.</strong> No hospital formulary data leaves your device.
          </span>
        </p>
        <div
          className={`mt-4 rounded-md border border-dashed p-1 ${dragging ? "border-ink bg-canvas" : "border-line-strong"}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void readFile(e.dataTransfer.files[0]);
          }}
        >
          <label htmlFor="din-list" className="block px-3 pt-2 text-sm font-medium">
            Drop a CSV or TSV here, or paste DINs or drug names, one per line
          </label>
          <textarea
            id="din-list"
            rows={6}
            spellCheck={false}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={EXAMPLE}
            aria-describedby="din-list-help"
            className="block w-full resize-y bg-transparent px-3 py-2 font-mono text-base outline-none sm:text-[13px]"
          />
        </div>
        <p id="din-list-help" className="mt-2 text-[13px] text-ink-2">
          Columns: <code className="font-mono">din</code>, <code className="font-mono">drug_name</code>, <code className="font-mono">annual_units</code>. Any order, and English or French headings
          work. Leading zeros that Excel dropped are put back. NPNs and PINs are set apart.
        </p>
        {problem && (
          <p role="alert" className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900">
            {problem}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" disabled={!text.trim()} onClick={() => run(text, "your list")}>
            Run DIN audit
          </button>
          <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
            <FileUp className="size-4" aria-hidden="true" /> Choose CSV
          </button>
          <button type="button" className="btn whitespace-normal" disabled={busy} onClick={() => void loadSample()}>
            Load sample Canadian hospital formulary
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.tsv,.txt,text/csv,text/plain"
            className="hidden"
            aria-label="Choose a Canadian CSV file"
            onChange={(e) => {
              void readFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {data.state.status === "error" && (
        <div className="mt-6">
          <LoadError what="the Canadian DIN index" message={data.state.message} onRetry={data.retry} />
        </div>
      )}
      {input && data.state.status === "loading" && (
        <p role="status" className="mt-6 text-ink-2">
          Loading the DIN index to check {plural(input.count, "line")}…
        </p>
      )}

      {rows && summary && filters && input && read && (
        <>
          <div id="din-results" className="mt-10">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 ref={resultsRef} tabIndex={-1} className="scroll-mt-32 text-2xl font-semibold outline-none">
                  DIN audit results
                </h2>
                <p className="mt-1 text-ink-2">
                  Matched {number(summary.matched.lines)} of {plural(summary.total, "line")} from {input.from}.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn"
                  disabled={!table || metaData.state.status === "loading"}
                  onClick={() => download(`rxfootprint-canada-audit-${isoDay()}.csv`, `\uFEFF${canadaReportCsv(rows, table, meta)}`, "text/csv")}
                >
                  <Download className="size-4" aria-hidden="true" /> Download audit report (.csv)
                </button>
                {summary.matched.lines > 0 && (
                  <TextActions
                    text={brief}
                    filename={`rxfootprint-canada-pt-brief-${isoDay()}.md`}
                    type="text/markdown"
                    copyLabel="Copy P&T brief"
                    downloadLabel="P&T brief (.md)"
                    disabled={!table || metaData.state.status === "loading"}
                  />
                )}
              </div>
            </div>

            <DinColumnMapping
              layout={read.layout}
              matched={summary.matched.lines}
              total={summary.total}
              chosen={input.columns !== null}
              onChange={(columns) => setInput({ ...input, columns })}
              onReset={() => setInput({ ...input, columns: null })}
            />
            {pnec.state.status === "error" && (
              <div className="mt-5">
                <LoadError what="the discharge targets, so no report, brief or letter can be written" message={pnec.state.message} onRetry={pnec.retry} />
              </div>
            )}

            <div className="mt-5">
              {summary.matched.lines > 0 ? (
                <CanadaMetrics s={summary} show={show} onShow={showTile} />
              ) : (
                <div className="card p-5">
                  <p className="font-medium">None of these lines matched a DIN in the index.</p>
                  <p className="mt-1 max-w-[65ch] text-sm text-ink-2">
                    Check the column mapping, if your file has more than one column. The index covers marketed human antibiotics only.
                  </p>
                </div>
              )}
            </div>
            <ul className="mt-4 max-w-[80ch] space-y-1.5 text-sm text-ink-2">
              {summary.restored > 0 && (
                <li>
                  <span className="font-medium text-ink">Restored leading zeros on {plural(summary.restored, "DIN")}</span> that a spreadsheet had stripped. Each one was checked against the index.
                </li>
              )}
              {summary.npn + summary.pin > 0 && (
                <li>
                  <span className="font-medium text-ink">Set apart {[summary.npn > 0 && plural(summary.npn, "NPN"), summary.pin > 0 && plural(summary.pin, "PIN")].filter(Boolean).join(" and ")}.</span>{" "}
                  They are real product numbers of another kind, not mistyped DINs.
                </li>
              )}
              {summary.nameMismatch > 0 && (
                <li className="text-amber-950">
                  <span className="font-medium">On {plural(summary.nameMismatch, "line")} the name and the DIN disagree.</span> Check the DIN before you use these figures.
                </li>
              )}
              {summary.nameOnly > 0 && <li>{plural(summary.nameOnly, "line")} gave a name and no DIN. A name fits several DINs, so the figures leave {summary.nameOnly === 1 ? "it" : "them"} out.</li>}
              <li>{INTERCHANGE_NOTE} Nothing here says that one product can replace another.</li>
            </ul>

            <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
              <h3 ref={linesRef} tabIndex={-1} className="scroll-mt-10 text-lg font-semibold outline-none">
                Line by line
              </h3>
              <FilterChip
                active={show !== "all"}
                count={shown.length}
                onClear={() => {
                  showLines("all");
                  linesRef.current?.focus({ preventScroll: true }); // the button that had focus is about to go
                }}
              />
              <label className="flex max-w-full items-center gap-2 text-sm sm:ml-auto">
                Show
                <select
                  className="field w-auto max-w-64"
                  value={show}
                  onChange={(e) => showLines(e.target.value as Show)}
                >
                  {filters.filter(([id, , n]) => id === "all" || n > 0 || id === show).map(([id, label, n]) => (
                    <option key={id} value={id}>
                      {label} ({n})
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {shown.length === 0 && <p className="card mt-3 p-5 text-sm text-ink-2">No line fits this filter.</p>}
            <ul className={`card mt-3 divide-y divide-line overflow-hidden ${shown.length === 0 ? "hidden" : ""}`}>
              {shown.slice(0, limit).map((r) => (
                <CanadaAuditLine key={r.line} row={r} onOpen={openDrug} />
              ))}
            </ul>
            {shown.length > limit && (
              <button type="button" className="btn mt-4" onClick={() => setLimit((n) => n + PAGE * 2)}>
                Show more ({number(shown.length - limit)} left)
              </button>
            )}
          </div>
          {suppliers.length > 0 && <OwnerLetters suppliers={suppliers} hasUnits={summary.matched.units !== null} />}
        </>
      )}
      <CanadaDrugDrawer drug={open} onClose={closeDrug} />
    </section>
  );
}
