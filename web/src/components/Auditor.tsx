"use client";

import { Check, ChevronDown, Copy, Download, FileUp, Lock } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DOCUMENTATION_NOTE, OPTIONS_LABEL, OPTIONS_NOT_COMPARED, PRESERVE_SUPPLY } from "@/lib/alternatives";
import { buildExecutiveBrief } from "@/lib/brief";
import { CsvError } from "@/lib/csv";
import { isFdaOnly, type Mode } from "@/lib/buildMode";
import { dataOf, useBuildMode, useDataset } from "@/lib/data";
import { download } from "@/lib/download";
import { expiryAsOf, isFlagged } from "@/lib/evidence";
import { isoDay, number, percent, place, plural, siteName } from "@/lib/format";
import {
  auditFormulary, auditReportCsv, parseFormulary, ROW_TIERS, rowTierLabel, summarise, supplyLabel,
  type AuditRow, type AuditSummary, type FormularyLine, type RowTier,
} from "@/lib/formulary";
import { indexesFor } from "@/lib/indexes";
import { openQuestionSuppliers } from "@/lib/letter";
import { leaveDrawerEntry, onDrawerEntry, pushDrawerEntry } from "@/lib/drawerHistory";
import { hasEpaFlag, outsideBsiScope } from "@/lib/tiers";
import type { Drug, FactoryMap, SplMap } from "@/lib/types";
import { AlternativeList, DrugDrawer } from "./DrugDrawer";
import { EpaRecord } from "./EpaRecord";
import { EvidenceMatrix, ExpiryNotice, MixedNotice, MixedTag, OverlapNote, SupplySafeguard } from "./Evidence";
import { LetterPanel } from "./LetterPanel";
import { Term } from "./Term";
import { CLINICAL_NOTE, LoadError, ScopeNote, TierBadge, TierBar } from "./ui";

const MAX_BYTES = 5_000_000;
const MAX_LINES = 20_000;
const PAGE = 50;

const EXAMPLE = "0781-1852\n70710-1457\nciprofloxacin 500 mg tablet";

interface Input {
  lines: FormularyLine[];
  from: string;
}

export function Metrics({ s, epaFlagged, buildMode }: { s: AuditSummary; epaFlagged: number; buildMode?: Mode }) {
  const undisclosed = s.counts.undisclosed + s.counts.hotspot_undisclosed;
  const absent = "source not in this build";
  /** Null where the build never loaded the source. A 0% there would read as a finding. */
  const items: [string, number | null, string][] = isFdaOnly(buildMode) ? [
    ["EPA compliance flag", epaFlagged, "a linked US site is flagged"],
    ["BSI AMR certification", null, absent],
    ["Company disclosure", null, absent],
    ["Hotspot region", null, absent],
    ["More-documented options", null, absent],
  ] : [
    ["BSI AMR Certified", s.counts.bsi_certified, "linked to a certified site"],
    ["Company Disclosed", s.counts.company_disclosed, "parent company reports"],
    ["Undisclosed", undisclosed, "no public disclosure found, and not in our reviewed BSI set"],
    ["Hotspot-linked", s.hotspot, `a linked site is in a hotspot region${s.hotspotPossible > 0 ? `. Possible for ${number(s.hotspotPossible)} more matched by name` : ""}`],
    ["More-documented AB-rated option", s.withAlternative, "same drug, form, strength, route and code"],
  ];
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-card border border-line bg-line md:grid-cols-5">
      {items.map(([label, n, note], i) => (
        <div key={label} className={`flex flex-col bg-surface p-4 ${i === 4 ? "col-span-2 md:col-span-1" : ""}`}>
          <dt className="text-sm font-medium">{label}</dt>
          <dd className={n === null ? "mt-1 text-xl font-semibold text-ink-2" : "mt-1 text-3xl font-semibold tracking-tight"}>{n === null ? "Not checked" : percent(n, s.matched)}</dd>
          <dd className="mt-1 text-[13px] text-ink-2">
            {n !== null && `${number(n)} of ${plural(s.matched, "line")}, `}
            {note}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Memoized: a list can show thousands of these, and most state on the page does not concern them. */
const AuditLine = memo(function AuditLine({ row, factories, spl, asOf, onOpen }: {
  row: AuditRow;
  factories: FactoryMap | null;
  spl: SplMap | null;
  asOf: string;
  onOpen: (d: Drug) => void;
}) {
  const [open, setOpen] = useState(false);
  const d = row.drug;
  const site = d?.factories[0];
  const buildMode = useBuildMode();
  const id = `line-${row.line}`;
  const epaSites = (d?.factories ?? []).flatMap((f) => {
    const record = factories?.[f.fei];
    return isFlagged(f) && record?.epa_echo ? [{ site: f, record, echo: record.epa_echo }] : [];
  });
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="grid w-full items-start gap-x-4 gap-y-2 px-4 py-3.5 text-left hover:bg-canvas focus-visible:-outline-offset-2 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_218px_120px_16px] md:items-center"
      >
        <span className="min-w-0">
          <span className="block font-semibold first-letter:uppercase">{d?.generic_name ?? row.name ?? row.ndc}</span>
          <span className="block text-sm text-ink-2">
            {d && `${[d.strength, d.dosage_form?.toLowerCase()].filter(Boolean).join(" ")}, `}
            line {row.line}
            {row.units !== null && `, ${number(row.units)} units a year`}
            {row.badUnits !== undefined && `, quantity “${row.badUnits}” ignored (not a positive whole number)`}
          </span>
          {row.ndc && (d || row.name) && <span className="block font-mono text-[13px] text-ink-2">{row.ndc}</span>}
        </span>
        <span className="min-w-0 text-sm">
          {d ? (
            <>
              <span className="block">
                <span className="text-ink-2">Label: </span>
                {d.labeler}
              </span>
              <span className="block">
                <span className="text-ink-2">Linked site: </span>
                {site ? (
                  <>
                    <span className="font-medium">{siteName(site)}</span>, {place(site)}
                    {d.factories.length > 1 && <span className="text-ink-2">, and {plural(d.factories.length - 1, "other site")}</span>}
                  </>
                ) : (
                  "no factory link found"
                )}
              </span>
            </>
          ) : row.match === "name" ? (
            <span className="text-ink-2">
              Name only. {plural(row.candidates.length, "possible product")}, so the factory is unknown.
            </span>
          ) : (
            <span className="text-ink-2">{row.reason}</span>
          )}
        </span>
        <span>
          {row.tier ? <TierBadge tier={row.tier} /> : <span className="text-sm text-ink-2">Not matched</span>}
          {d && <ScopeNote outside={outsideBsiScope(d, factories)} />}
          {d && <MixedTag drug={d} />}
        </span>
        <span className="text-sm text-ink-2">{supplyLabel(row)}</span>
        <ChevronDown className={`hidden size-4 text-ink-2 transition-transform md:block ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open && (
        <div id={id} className="border-t border-line bg-canvas px-4 py-4">
          {d ? (
            <div className="max-w-3xl space-y-5">
              <ExpiryNotice drug={d} factories={factories} asOf={asOf} />
              <MixedNotice drug={d} />
              <div>
                <h4 className="mb-2 text-sm font-semibold">Evidence audit matrix</h4>
                <EvidenceMatrix drug={d} factories={factories} spl={spl} buildMode={buildMode} />
              </div>
              {epaSites.map(({ site: s, record, echo }) => (
                <div key={s.fei} className="card p-4">
                  <EpaRecord
                    title={`US EPA record: ${siteName(s)}`}
                    echo={echo}
                    flagged
                    checked={record.evidence.find((e) => e.source_url === echo.source_url)?.retrieved_at}
                  />
                </div>
              ))}
              {row.alternatives.length > 0 ? (
                <div>
                  <h4 className="text-sm font-semibold">{OPTIONS_LABEL}</h4>
                  <p className="mt-1 mb-2 text-sm text-ink-2">
                    Same drug, form, strength, route and equivalence code, linked only to more fully documented sites. {DOCUMENTATION_NOTE}
                  </p>
                  <OverlapNote items={row.alternatives} />
                  <AlternativeList items={row.alternatives} factories={factories} onSelect={onOpen} />
                  <p className="mt-3 text-sm text-ink-2">{CLINICAL_NOTE}</p>
                </div>
              ) : (
                row.supply && <SupplySafeguard drug={d} status={row.supply} />
              )}
              <button type="button" className="btn" onClick={() => onOpen(d)}>
                Factory and evidence
              </button>
            </div>
          ) : row.match === "name" ? (
            <div>
              <TierBar
                label="Tiers of the possible products"
                counts={row.candidates.reduce<Partial<Record<RowTier, number>>>((c, x) => ({ ...c, [x.best_tier]: (c[x.best_tier] ?? 0) + 1 }), {})}
              />
              <p className="mt-3 text-sm text-ink-2">Add the NDC from the package or invoice to identify the maker of this line.</p>
            </div>
          ) : (
            <p className="text-sm text-ink-2">
              The index covers antibiotics and a set of common generics, so a valid NDC can still be missing. This line is
              left out of the percentages.
            </p>
          )}
        </div>
      )}
    </li>
  );
});

function BriefActions({ brief, disabled }: { brief: string; disabled: boolean }) {
  // Remembers which text was copied, so a new audit clears the message by itself.
  const [result, setResult] = useState<{ brief: string; ok: boolean } | null>(null);
  const copied = result?.brief === brief ? result.ok : null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(brief);
      setResult({ brief, ok: true });
    } catch {
      setResult({ brief, ok: false });
    }
  }

  return (
    <>
      <button type="button" className="btn" disabled={disabled} onClick={() => void copy()}>
        {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
        {copied ? "Copied" : "Copy P&T brief"}
      </button>
      <button
        type="button"
        className="btn"
        aria-label="Download P&T brief (Markdown, .md)"
        disabled={disabled}
        onClick={() => download(`rxfootprint-pt-brief-${isoDay()}.md`, brief, "text/markdown")}
      >
        <Download className="size-4" aria-hidden="true" /> .md
      </button>
      <span role="status" className={copied === false ? "basis-full text-sm text-ink-2" : "sr-only"}>
        {copied === false ? "Your browser blocked copying. Use .md to download the brief instead." : copied ? "P&T brief copied" : ""}
      </span>
    </>
  );
}

export function Auditor() {
  const index = useDataset("search_index");
  const factories = useDataset("factories");
  const metaData = useDataset("meta");
  const meta = dataOf(metaData.state);
  const drugs = dataOf(index.state);
  const factoryMap = dataOf(factories.state);
  const asOf = expiryAsOf(meta?.generated_at);

  const [text, setText] = useState("");
  const [input, setInput] = useState<Input | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [tier, setTier] = useState<RowTier | "all" | "none">("all");
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<Drug | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLHeadingElement>(null);

  const rows = useMemo(() => (input && drugs ? auditFormulary(input.lines, indexesFor(drugs)) : null), [input, drugs]);
  const summary = useMemo(() => (rows ? summarise(rows) : null), [rows]);
  const epaFlagged = useMemo(() => (rows ?? []).filter((r) => r.tier !== null && r.candidates.every(hasEpaFlag)).length, [rows]);
  const fdaOnly = isFdaOnly(meta?.build_mode);
  const labels = useDataset("spl_evidence", rows !== null);
  const spl = dataOf(labels.state);
  const companyData = useDataset("companies", rows !== null);
  const companies = dataOf(companyData.state);
  // A letter states what we found, so it waits for the records that say so, and for the build mode that says which sources were searched. Labels and company notes only add detail, so an error there does not block it.
  const lettersReady = meta !== null && factoryMap !== null && labels.state.status !== "loading" && companyData.state.status !== "loading";
  const suppliers = useMemo(
    () => (rows && lettersReady ? openQuestionSuppliers(rows, { factories: factoryMap, spl, companies }, asOf) : []),
    [rows, lettersReady, factoryMap, spl, companies, asOf],
  );
  const pnecTable = dataOf(useDataset("pnec_table", rows !== null).state);
  const brief = useMemo(
    () =>
      rows && summary
        ? buildExecutiveBrief({ rows, summary, pnecTable, preparedOn: isoDay(), dataGeneratedAt: meta?.generated_at, buildMode: meta?.build_mode }, factoryMap)
        : "",
    [rows, summary, pnecTable, meta, factoryMap],
  );
  const shown = useMemo(
    () => (rows ?? []).filter((r) => tier === "all" || (tier === "none" ? r.tier === null : r.tier === tier)),
    [rows, tier],
  );

  // Leaving this page drops the list, so Back must close the drawer first. The drug never goes into the address.
  const openDrug = useCallback((d: Drug) => {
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
    let lines: FormularyLine[];
    try {
      lines = parseFormulary(content);
    } catch (e) {
      if (!(e instanceof CsvError)) throw e;
      setInput(null); // results from an earlier list must not sit under this error
      return setProblem(`${e.message} Nothing was audited, so no line is skipped by mistake.`);
    }
    if (lines.length === 0) return setProblem("That list has no rows with an NDC or drug name. Add at least one and run it again.");
    if (lines.length > MAX_LINES) return setProblem(`That list has ${number(lines.length)} rows. Split it into files of ${number(MAX_LINES)} or fewer.`);
    setProblem(null);
    setTier("all");
    setLimit(PAGE);
    setInput({ lines, from });
    requestAnimationFrame(() => {
      resultsRef.current?.focus({ preventScroll: true });
      resultsRef.current?.scrollIntoView({ block: "start" });
    });
  }

  async function readFile(file: File | undefined) {
    if (!file) return;
    if (/\.(xlsx?|pdf|docx?)$/i.test(file.name)) return setProblem(`${file.name} is not a CSV. Export it as CSV first, then add it here.`);
    if (file.size > MAX_BYTES) return setProblem(`${file.name} is larger than 5 MB. Keep only the NDC, name and units columns, or split the file.`);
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
      const res = await fetch("/data/sample_formulary.csv");
      if (!res.ok) throw new Error();
      const content = await res.text();
      setText(content);
      run(content, "the sample hospital formulary");
    } catch {
      setProblem("Could not load the sample formulary. Run the data pipeline, then try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="shell">
      <section aria-label="Your formulary" className="card p-4 sm:p-6">
        <p className="flex items-start gap-2 text-sm">
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            <strong className="font-semibold">Runs locally in your browser.</strong> No hospital formulary data leaves your device.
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
          <label htmlFor="list" className="block px-3 pt-2 text-sm font-medium">
            Drop a CSV here, or paste NDCs or drug names, one per line
          </label>
          <textarea
            id="list"
            rows={6}
            spellCheck={false}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={EXAMPLE}
            aria-describedby="list-help"
            className="block w-full resize-y bg-transparent px-3 py-2 font-mono text-base outline-none sm:text-[13px]"
          />
        </div>
        <p id="list-help" className="mt-2 text-[13px] text-ink-2">
          CSV columns: <code className="font-mono">ndc</code>, <code className="font-mono">drug_name</code>,{" "}
          <code className="font-mono">annual_units</code>. Any order. NDCs identify the factory; a name alone cannot.
        </p>
        {problem && (
          <p role="alert" className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900">
            {problem}
          </p>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" disabled={!text.trim()} onClick={() => run(text, "your list")}>
            Run audit
          </button>
          <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
            <FileUp className="size-4" aria-hidden="true" /> Choose CSV
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => void loadSample()}>
            Load Sample Hospital Formulary
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.tsv,.txt,text/csv,text/plain"
            className="hidden"
            aria-label="Choose a CSV file"
            onChange={(e) => {
              void readFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      </section>

      {index.state.status === "error" && (
        <div className="mt-6">
          <LoadError what="the drug index" message={index.state.message} onRetry={index.retry} />
        </div>
      )}
      {input && index.state.status === "loading" && (
        <p role="status" className="mt-6 text-ink-2">
          Loading the drug index to check {plural(input.lines.length, "line")}…
        </p>
      )}

      {rows && summary && input && (
        <>
          <section className="mt-10">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 ref={resultsRef} tabIndex={-1} className="scroll-mt-28 text-2xl font-semibold outline-none">
                  Audit results
                </h2>
                <p className="mt-1 text-ink-2">
                  Matched {number(summary.matched)} of {plural(summary.total, "line")} from {input.from}.
                  {summary.nameOnly > 0 && ` ${plural(summary.nameOnly, "line")} matched by name only.`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={meta === null || factories.state.status === "loading" || labels.state.status === "loading"}
                  onClick={() =>
                    download(
                      `rxfootprint-audit-${isoDay()}.csv`,
                      `\uFEFF${auditReportCsv(rows, factoryMap, meta?.generated_at ?? "", spl, meta?.build_mode)}`,
                      "text/csv",
                    )
                  }
                >
                  <Download className="size-4" aria-hidden="true" /> Download audit report (CSV)
                </button>
                {summary.matched > 0 && <BriefActions brief={brief} disabled={meta === null || factories.state.status === "loading"} />}
              </div>
            </div>

            {factories.state.status === "error" && (
              <div className="mt-5">
                <LoadError
                  what="the factory records, so BSI certificate scope is not checked and no supplier letters can be written"
                  message={factories.state.message}
                  onRetry={factories.retry}
                />
              </div>
            )}

            {summary.matched === 0 ? (
              <div className="card mt-5 p-5">
                <p className="font-medium">None of these lines matched the index.</p>
                <p className="mt-1 max-w-[65ch] text-sm text-ink-2">
                  Check that NDCs kept their leading zeros, which spreadsheets often drop. The index covers antibiotics and
                  a set of common generics.
                </p>
              </div>
            ) : (
              <>
                <div className="mt-5">
                  <Metrics s={summary} epaFlagged={epaFlagged} buildMode={meta?.build_mode} />
                </div>
                <div className="mt-4 max-w-[80ch] space-y-1.5 text-sm text-ink-2">
                  <p>{fdaOnly ? OPTIONS_NOT_COMPARED : DOCUMENTATION_NOTE}</p>
                  {summary.preserveSupply > 0 && !fdaOnly && (
                    <p>
                      <span className="font-medium text-ink">
                        {plural(summary.preserveSupply, "line")} {summary.preserveSupply === 1 ? "has" : "have"} no more-documented option.
                      </span>{" "}
                      {PRESERVE_SUPPLY}.
                    </p>
                  )}
                  {summary.mixedEvidence > 0 && (
                    <p>
                      <span className="font-medium text-ink">
                        {plural(summary.mixedEvidence, "line")} {summary.mixedEvidence === 1 ? "has" : "have"} mixed or conflicting site evidence.
                      </span>{" "}
                      The percentages above use the best documented site, so open these lines to see the rest.
                    </p>
                  )}
                </div>
                <p className="mt-4 text-sm text-ink-2">
                  Terms used below: <Term id="api-fdf">API and FDF</Term>, <Term id="te-codes">AB rating</Term>, <Term id="pnec">PNEC</Term>,{" "}
                  <Term id="bsi-set">reviewed BSI set</Term>.
                </p>
                <div className="mt-6">
                  <TierBar counts={summary.counts} label="Formulary lines by accountability tier" />
                </div>
              </>
            )}

            <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-lg font-semibold">Line by line</h3>
              <label className="flex items-center gap-2 text-sm">
                Show
                <select
                  className="field w-auto"
                  value={tier}
                  onChange={(e) => {
                    setTier(e.target.value as typeof tier);
                    setLimit(PAGE);
                  }}
                >
                  <option value="all">All lines ({rows.length})</option>
                  {ROW_TIERS.filter((t) => summary.counts[t] > 0).map((t) => (
                    <option key={t} value={t}>
                      {rowTierLabel(t, meta?.build_mode)} ({summary.counts[t]})
                    </option>
                  ))}
                  {summary.unmatched > 0 && <option value="none">Not matched ({summary.unmatched})</option>}
                </select>
              </label>
            </div>
            <ul className="card mt-3 divide-y divide-line overflow-hidden">
              {shown.slice(0, limit).map((r) => (
                <AuditLine key={r.line} row={r} factories={factoryMap} spl={spl} asOf={asOf} onOpen={openDrug} />
              ))}
            </ul>
            {shown.length > limit && (
              <button type="button" className="btn mt-4" onClick={() => setLimit((n) => n + PAGE * 2)}>
                Show more ({number(shown.length - limit)} left)
              </button>
            )}
          </section>

          {labels.state.status === "error" && (
            <div className="mt-8">
              <LoadError what="the FDA label declarations, so the evidence matrix, report and letters leave them out" message={labels.state.message} onRetry={labels.retry} />
            </div>
          )}
          {metaData.state.status === "error" && (
            <div className="mt-8">
              <LoadError what="the build details, which say what was searched, so no report, brief or supplier letter can be written" message={metaData.state.message} onRetry={metaData.retry} />
            </div>
          )}
          {lettersReady ? (
            <LetterPanel suppliers={suppliers} asOf={asOf} buildMode={meta.build_mode} />
          ) : (
            factories.state.status !== "error" && metaData.state.status !== "error" && (
              <p role="status" className="mt-14 text-ink-2">
                Preparing supplier letters…
              </p>
            )
          )}
        </>
      )}

      <DrugDrawer drug={open} drugs={drugs ?? []} onSelect={openDrug} onClose={closeDrug} />
    </div>
  );
}
