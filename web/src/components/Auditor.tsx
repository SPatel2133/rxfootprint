"use client";

import { Check, ChevronDown, Copy, Download, FileUp, Lock, RotateCw } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DOCUMENTATION_NOTE, hasOrders, OPTIONS_NOT_COMPARED, optionsLabel, PRESERVE_SUPPLY, type EquivalenceIndex } from "@/lib/alternatives";
import { buildExecutiveBrief } from "@/lib/brief";
import { CsvError } from "@/lib/csv";
import { isFdaOnly, type Mode } from "@/lib/buildMode";
import { dataOf, useBuildMode, useDataset } from "@/lib/data";
import { download } from "@/lib/download";
import { expiryAsOf, isFlagged } from "@/lib/evidence";
import { date, isoDay, number, percent, place, plural, siteName } from "@/lib/format";
import {
  auditFormulary, auditReportCsv, certifiedElsewhere, columnsInDoubt, formularyVolume, hasRegulatoryFlag, metricVolume, mixedUnits, readFormulary, ROW_TIERS, rowTierLabel, summarise, supplyLabel, VOLUME_LABEL,
  type AuditRow, type AuditSummary, type FormularyVolume, type Metric, type RowTier,
} from "@/lib/formulary";
import type { ColumnMap } from "@/lib/formularyColumns";
import { indexesFor } from "@/lib/indexes";
import { letterCoverage, openQuestionSuppliers, type GroupBy } from "@/lib/letter";
import { leaveDrawerEntry, onDrawerEntry, pushDrawerEntry } from "@/lib/drawerHistory";
import { outsideBsiScope } from "@/lib/tiers";
import type { Drug, FactoryMap, Meta, SplMap } from "@/lib/types";
import { ColumnMapping } from "./ColumnMapping";
import { AlternativeList, DrugDrawer } from "./DrugDrawer";
import { EpaRecord } from "./EpaRecord";
import { ChangeChecks, EvidenceMatrix, ExpiryNotice, MixedNotice, MixedTag, OverlapNote, SharedApplicationBadge, SupplySafeguard } from "./Evidence";
import { LetterPanel, RenewalTag } from "./LetterPanel";
import { RegulatoryOrders, WastewaterDestination } from "./Orders";
import { Term } from "./Term";
import { CLINICAL_NOTE, LoadError, ScopeNote, TierBadge, TierBar } from "./ui";

const MAX_BYTES = 5_000_000;
const MAX_LINES = 20_000;
const PAGE = 50;

const EXAMPLE = "0781-1852\n70710-1457\nciprofloxacin 500 mg tablet";

interface Input {
  text: string;
  from: string;
  /** Rows found before the index loads, for the waiting message. */
  count: number;
  /** Set once the reader corrects a column. */
  columns: ColumnMap | null;
}

/** Share of matched lines, with the share of all uploaded lines and of volume beside it, each naming what it is a share of. */
export function Metrics({ s, epaFlagged, elsewhere = 0, buildMode, volume, volumeOf }: {
  s: AuditSummary;
  /** Undisclosed lines whose linked site holds BSI certificates, for other products or stages. */
  elsewhere?: number;
  /** Matched lines with a US EPA flag or an Indian regulator's order at a linked site. */
  epaFlagged: number;
  buildMode?: Mode;
  volume?: FormularyVolume | null;
  volumeOf?: Record<Metric, number> | null;
}) {
  const undisclosed = s.counts.undisclosed + s.counts.hotspot_undisclosed;
  const absent = "source not in this build";
  /** Null where the build never loaded the source. A 0% there would read as a finding. */
  const items: [string, number | null, string, Metric?][] = isFdaOnly(buildMode) ? [
    ["EPA compliance flag", epaFlagged, "a linked US site has public ECHO entries that meet our screening threshold", "flagged"],
    ["BSI AMR certification", null, absent],
    ["Company disclosure", null, absent],
    ["Hotspot region", null, absent],
    ["More-documented options", null, absent],
  ] : [
    ["BSI AMR Certified", s.counts.bsi_certified, "linked to a certified site", "certified"],
    ["Company Disclosed", s.counts.company_disclosed, "parent company reports", "disclosed"],
    ["Undisclosed", undisclosed, elsewhere === 0 ? "no public disclosure found, and not in our reviewed BSI set" : `no public disclosure found. On ${plural(elsewhere, "line")}, a linked site holds reviewed BSI certificate(s) for other products or stages`, "undisclosed"],
    ["EPA / regulatory flag", epaFlagged, "a linked site has public US EPA ECHO entries that meet our screening threshold, or an Indian regulator’s order", "flagged"],
    ["Hotspot-linked", s.hotspot, `a linked site is in a hotspot region${s.hotspotPossible > 0 ? `. Possible for ${number(s.hotspotPossible)} more matched by name` : ""}`, "hotspot"],
    ["More-documented AB/AP-rated option", s.withAlternative, "same drug, form, strength, route and code, under another FDA application", "option"],
  ];
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-card border border-line bg-line md:grid-cols-3">
      {items.map(([label, n, note, metric], i) => (
        <div key={label} className={`flex flex-col bg-surface p-4 ${items.length % 2 === 1 && i === items.length - 1 ? "col-span-2 md:col-span-1" : ""}`}>
          <dt className="text-sm font-medium">{label}</dt>
          <dd className={n === null ? "mt-1 text-xl font-semibold text-ink-2" : "mt-1"}>
            {n === null ? "Not checked" : (
              <>
                <span className="text-3xl font-semibold tracking-tight">{percent(n, s.matched)}</span> <span className="text-sm">of matched lines</span>
              </>
            )}
          </dd>
          {n !== null && volume && volumeOf && metric && (
            <dd className="text-sm">
              <span className="font-semibold">{percent(volumeOf[metric], volume.total)}</span> of {VOLUME_LABEL[volume.basis]}
            </dd>
          )}
          <dd className="mt-1 text-[13px] text-ink-2">
            {n !== null && `${number(n)} of ${number(s.matched)}${s.unmatched > 0 ? ` matched (${percent(n, s.total)} of all ${number(s.total)} uploaded)` : ` ${s.matched === 1 ? "line" : "lines"}`}, `}
            {note}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Lines with no option, split by why. A comparison that found nothing is not the same as no comparison. */
export function NoOptionNote({ s }: { s: AuditSummary }) {
  if (s.preserveSupply === 0) return null;
  return (
    <ul className="space-y-1.5">
      {s.noBetterOption > 0 && (
        <li>
          <span className="font-medium text-ink">Comparable, no more-documented option: {plural(s.noBetterOption, "line")}.</span> We compared AB- and AP-rated equivalents under other FDA applications and found none better documented.
        </li>
      )}
      {s.notComparable > 0 && (
        <li>
          <span className="font-medium text-ink">Not comparable (missing TE / unlinked): {plural(s.notComparable, "line")}.</span> The FDA record gives no equivalence rating, or one other than the AB and AP codes we compare, so we make no claim.
        </li>
      )}
      <li>{PRESERVE_SUPPLY}.</li>
    </ul>
  );
}

export const COMPANIES_WARNING = "Company disclosure summaries could not be loaded — letters omit corporate reporting context";

/** The letters still read well without the company file, so nothing in them would show that it is missing. */
export function CompaniesWarning({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  if (!failed) return null;
  return (
    <div role="alert" className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-card border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
      <p className="max-w-[70ch]">
        <strong className="font-semibold">{COMPANIES_WARNING}.</strong> Check your connection and load them before you send a letter.
      </p>
      <button type="button" className="btn" onClick={onRetry}>
        <RotateCw className="size-4" aria-hidden="true" /> Try again
      </button>
    </div>
  );
}

const PARTS = [
  { id: "audit-results", label: "Results" },
  { id: "audit-letters", label: "Letters" },
  { id: "audit-register", label: "Register" },
] as const;

/** On a phone the three parts are many screens apart. This stays under the header and jumps between them. */
function MobileSwitcher() {
  const [current, setCurrent] = useState<string>(PARTS[0].id);
  useEffect(() => {
    const read = () => {
      const passed = PARTS.filter(({ id }) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) < window.innerHeight / 2);
      setCurrent(passed.at(-1)?.id ?? PARTS[0].id);
    };
    read();
    window.addEventListener("scroll", read, { passive: true });
    return () => window.removeEventListener("scroll", read);
  }, []);
  const go = (id: string) => {
    const el = document.getElementById(id);
    if (el instanceof HTMLDetailsElement) el.open = true;
    // The register draws its content once open, and until then the page may be too short to scroll to it.
    requestAnimationFrame(() => requestAnimationFrame(() => el?.scrollIntoView({ block: "start" })));
  };
  return (
    <nav aria-label="Audit sections" className="sticky top-[89px] z-20 -mx-4 mt-6 border-y border-line bg-surface px-4 py-1.5 md:hidden">
      <div className="grid grid-cols-3 gap-1">
        {PARTS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-current={current === id || undefined}
            onClick={() => go(id)}
            className="min-h-10 rounded-md text-sm font-medium text-ink-2 aria-[current=true]:bg-ink aria-[current=true]:text-white"
          >
            {label}
          </button>
        ))}
      </div>
    </nav>
  );
}

/** Memoized: a list can show thousands of these, and most state on the page does not concern them. */
const AuditLine = memo(function AuditLine({ row, factories, spl, meta, equivalents, asOf, onOpen }: {
  row: AuditRow;
  meta: Meta | null;
  equivalents: EquivalenceIndex;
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
  const orderSites = (d?.factories ?? []).filter((f) => hasOrders(factories?.[f.fei]) || factories?.[f.fei]?.wastewater_destination);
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
            {row.units !== null && `, ${number(row.units)} ${row.unitOfMeasure ? `(${row.unitOfMeasure}) ` : ""}units a year`}
            {row.badUnits !== undefined && `, quantity “${row.badUnits}” ignored (not a positive whole number)`}
          </span>
          {row.ndc && (d || row.name) && <span className="block font-mono text-[13px] text-ink-2">{row.ndc}</span>}
          {row.ndcNormalizedNote && d && (
            <span className="block text-[13px] text-ink-2">
              {row.ndcNormalizedNote}. Read as <span className="font-mono">{d.ndc}</span>
            </span>
          )}
          {(row.contractNumber || row.awardTier || row.contractExpiry || row.badExpiry) && (
            <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-2">
              {[row.contractNumber && `Contract ${row.contractNumber}`, row.awardTier && `tier ${row.awardTier.replace(/^tier\s*/i, "")}`, row.contractExpiry && `ends ${date(row.contractExpiry)}`,
                row.badExpiry && `expiry “${row.badExpiry}” not readable`].filter(Boolean).join(", ")}
              <RenewalTag expiry={row.contractExpiry} asOf={asOf} />
            </span>
          )}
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
          {d && row.sharedLabelers && (
            <span className="mt-1.5 block">
              <SharedApplicationBadge drug={d} index={equivalents} />
            </span>
          )}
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
              {orderSites.map((s) => (
                <div key={s.fei} className="card p-4">
                  <RegulatoryOrders factory={factories![s.fei]} title={`Indian regulator’s orders: ${siteName(s)}`} />
                  {!hasOrders(factories![s.fei]) && <p className="text-sm font-semibold">{siteName(s)}</p>}
                  <dl className="mt-2">
                    <WastewaterDestination factory={factories![s.fei]} />
                  </dl>
                </div>
              ))}
              {row.alternatives.length > 0 ? (
                <div>
                  <h4 className="text-sm font-semibold">{optionsLabel(d)}</h4>
                  <p className="mt-1 mb-2 text-sm text-ink-2">
                    Same drug, form, strength, route and equivalence code, under a different FDA application, linked only to more fully documented sites. {DOCUMENTATION_NOTE}
                  </p>
                  <OverlapNote items={row.alternatives} />
                  <AlternativeList items={row.alternatives} factories={factories} onSelect={onOpen} />
                  <p className="mt-3 text-sm text-ink-2">{CLINICAL_NOTE}</p>
                </div>
              ) : (
                row.supply && <SupplySafeguard drug={d} status={row.supply} index={equivalents} />
              )}
              <ChangeChecks drug={d} meta={meta} />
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
  const [groupBy, setGroupBy] = useState<GroupBy>("labeler");
  const fileRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLHeadingElement>(null);

  const read = useMemo(() => (input && drugs ? readFormulary(input.text, indexesFor(drugs), input.columns) : null), [input, drugs]);
  const rows = useMemo(() => (read && drugs ? auditFormulary(read.lines, indexesFor(drugs, factoryMap)) : null), [read, drugs, factoryMap]);
  const summary = useMemo(() => (rows ? summarise(rows) : null), [rows]);
  const epaFlagged = useMemo(() => (rows ?? []).filter((r) => hasRegulatoryFlag(r, factoryMap)).length, [rows, factoryMap]);
  const elsewhere = useMemo(() => (rows ?? []).filter((r) => certifiedElsewhere(r, factoryMap)).length, [rows, factoryMap]);
  const units = useMemo(() => (rows ? mixedUnits(rows) : []), [rows]);
  const volume = useMemo(() => (rows ? formularyVolume(rows) : null), [rows]);
  const volumeOf = useMemo(() => (rows && volume ? metricVolume(rows, volume, factoryMap) : null), [rows, volume, factoryMap]);
  const fdaOnly = isFdaOnly(meta?.build_mode);
  const labels = useDataset("spl_evidence", rows !== null);
  const spl = dataOf(labels.state);
  const companyData = useDataset("companies", rows !== null);
  const companies = dataOf(companyData.state);
  // A letter states what we found, so it waits for the records that say so, and for the build mode that says which sources were searched. Labels and company notes only add detail, so an error there does not block it.
  const lettersReady = meta !== null && factoryMap !== null && labels.state.status !== "loading" && companyData.state.status !== "loading";
  const suppliers = useMemo(
    () => (rows && lettersReady ? openQuestionSuppliers(rows, { factories: factoryMap, spl, companies }, asOf, groupBy) : []),
    [rows, lettersReady, factoryMap, spl, companies, asOf, groupBy],
  );
  const coverage = useMemo(() => (rows ? letterCoverage(rows, suppliers) : null), [rows, suppliers]);
  const pnecTable = dataOf(useDataset("pnec_table", rows !== null).state);
  const brief = useMemo(
    () =>
      rows && summary
        ? buildExecutiveBrief({ rows, summary, pnecTable, preparedOn: isoDay(), dataGeneratedAt: meta?.generated_at, buildMode: meta?.build_mode, companies }, factoryMap)
        : "",
    [rows, summary, pnecTable, meta, factoryMap, companies],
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
    let count: number;
    try {
      count = readFormulary(content).lines.length;
    } catch (e) {
      if (!(e instanceof CsvError)) throw e;
      setInput(null); // results from an earlier list must not sit under this error
      return setProblem(`${e.message} Nothing was audited, so no line is skipped by mistake.`);
    }
    if (count === 0) return setProblem("That list has no rows with an NDC or drug name. Add at least one and run it again.");
    if (count > MAX_LINES) return setProblem(`That list has ${number(count)} rows. Split it into files of ${number(MAX_LINES)} or fewer.`);
    setProblem(null);
    setTier("all");
    setLimit(PAGE);
    setInput({ text: content, from, count, columns: null });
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
      setProblem("Could not load the sample formulary. Check your connection and try again.");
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
          <code className="font-mono">annual_units</code>. Any order, and other headings work too. NDCs identify the factory; a name alone cannot.
          Optional contract columns: <code className="font-mono">contract_number</code>, <code className="font-mono">award_tier</code>, <code className="font-mono">contract_expiry</code>,{" "}
          <code className="font-mono">unit_price</code>, <code className="font-mono">unit_of_measure</code>.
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
          Loading the drug index to check {plural(input.count, "line")}…
        </p>
      )}

      {rows && summary && input && read && (
        <>
          <MobileSwitcher />
          <section id="audit-results" className="mt-10 scroll-mt-10 md:scroll-mt-4">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 ref={resultsRef} tabIndex={-1} className="scroll-mt-10 text-2xl md:scroll-mt-4 font-semibold outline-none">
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
                {summary.matched > 0 && <BriefActions brief={brief} disabled={meta === null || factories.state.status === "loading" || companyData.state.status === "loading"} />}
              </div>
            </div>

            <ColumnMapping
              layout={read.layout}
              inDoubt={columnsInDoubt(read.layout, summary.matched, summary.total)}
              matched={summary.matched}
              total={summary.total}
              chosen={input.columns !== null}
              onChange={(columns) => setInput({ ...input, columns })}
              onReset={() => setInput({ ...input, columns: null })}
            />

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
                  Check the column mapping above, if your file has more than one column. The index covers antibiotics and a set of
                  common generics, so a valid NDC can still be missing.
                </p>
              </div>
            ) : (
              <>
                {units.length > 0 && (
                  <p role="alert" className="mt-5 max-w-[80ch] rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                    <strong className="font-semibold">Your quantities use different units of measure: {units.join(", ")}.</strong> A carton and a vial cannot be added up, so we show no share of formulary volume. Convert the
                    column to one unit and run the audit again to see it.
                  </p>
                )}
                <div className="mt-5">
                  <Metrics s={summary} epaFlagged={epaFlagged} elsewhere={elsewhere} buildMode={meta?.build_mode} volume={volume} volumeOf={volumeOf} />
                </div>
                <div className="mt-4 max-w-[80ch] space-y-1.5 text-sm text-ink-2">
                  <p>{fdaOnly ? OPTIONS_NOT_COMPARED : DOCUMENTATION_NOTE}</p>
                  {volume && (
                    <p>
                      {volume.basis === "units"
                        ? `Formulary volume is the annual units in your list, ${number(volume.total)} in all${volume.lines < summary.matched ? `. ${plural(summary.matched - volume.lines, "matched line")} without a quantity ${summary.matched - volume.lines === 1 ? "is" : "are"} left out of it` : ""}.`
                        : `Your list gives no quantities, so volume here is 2025 US Medicaid outpatient prescriptions for the ${plural(volume.lines, "line")} that have them. It shows national use, not yours.`}
                    </p>
                  )}
                  {!fdaOnly && <NoOptionNote s={summary} />}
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
                  Terms used below: <Term id="api-fdf">API and FDF</Term>, <Term id="te-codes">AB and AP ratings</Term>, <Term id="pnec">PNEC</Term>,{" "}
                  <Term id="bsi-set">reviewed BSI set</Term>.
                </p>
                <div className="mt-6">
                  <p className="mb-2 text-sm font-medium">Each matched line once, by its headline tier (% of matched lines)</p>
                  <TierBar counts={summary.counts} label="Formulary lines by accountability tier" />
                  {!fdaOnly && summary.counts.undisclosed > 0 && summary.counts.hotspot_undisclosed > 0 && (
                    <p className="mt-2 text-[13px] text-ink-2">
                      The Undisclosed figure above adds two of these tiers: {number(summary.counts.undisclosed)} undisclosed and {number(summary.counts.hotspot_undisclosed)} undisclosed in a
                      hotspot region.
                    </p>
                  )}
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
                <AuditLine key={r.line} row={r} factories={factoryMap} spl={spl} meta={meta} equivalents={indexesFor(drugs!, factoryMap).equivalents} asOf={asOf} onOpen={openDrug} />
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
          <CompaniesWarning failed={companyData.state.status === "error"} onRetry={companyData.retry} />
          {lettersReady ? (
            <LetterPanel suppliers={suppliers} asOf={asOf} buildMode={meta.build_mode} basis={volume?.basis ?? null} groupBy={groupBy} onGroupBy={setGroupBy} coverage={coverage} mixedUnits={units.length > 0} />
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
