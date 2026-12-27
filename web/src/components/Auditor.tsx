"use client";

import { Check, ChevronDown, Copy, Download, FileUp, Lock, RotateCw } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DOCUMENTATION_NOTE, hasOrders, OPTIONS_NOT_COMPARED, type EquivalenceIndex } from "@/lib/alternatives";
import { buildExecutiveBrief } from "@/lib/brief";
import { CsvError } from "@/lib/csv";
import { isFdaOnly, type Mode } from "@/lib/buildMode";
import { dataOf, useBuildMode, useDataset, useFullCatalog } from "@/lib/data";
import { download } from "@/lib/download";
import { expiryAsOf, isFlagged } from "@/lib/evidence";
import { date, isoDay, number, percent, place, plural, siteName } from "@/lib/format";
import {
  auditFormulary, auditReportCsv, certifiedElsewhere, columnsInDoubt, formularyVolume, hasRegulatoryFlag, markIncomplete, metricVolume, mixedUnits, readFormulary, ROW_TIERS, rowTierLabel, summarise, supplyLabel, VOLUME_LABEL,
  type AuditRow, type AuditSummary, type FormularyVolume, type Metric, type RowTier,
} from "@/lib/formulary";
import type { ColumnMap } from "@/lib/formularyColumns";
import { indexesFor } from "@/lib/indexes";
import { letterCoverage, openQuestionSuppliers, type GroupBy } from "@/lib/letter";
import { leaveDrawerEntry, onDrawerEntry, pushDrawerEntry } from "@/lib/drawerHistory";
import { isLabelTextLink, LABEL_TEXT_TAG, outsideBsiScope, recordOf } from "@/lib/tiers";
import type { Drug, FactoryMap, Meta, SplMap } from "@/lib/types";
import { ColumnMapping, FilterChip, KpiTile } from "./ColumnMapping";
import { AlternativeList, DrugDrawer } from "./DrugDrawer";
import { EpaRecord } from "./EpaRecord";
import { ChangeChecks, EvidenceMatrix, ExpiryNotice, MixedNotice, MixedTag, OverlapNote, SharedApplicationBadge, SupplySafeguard } from "./Evidence";
import { LetterPanel, RenewalTag } from "./LetterPanel";
import { RegulatoryOrders, WastewaterDestination } from "./Orders";
import { Term } from "./Term";
import { CLINICAL_NOTE, LoadError, RecordStatusBadge, ScopeNote, TierBadge, TierBar } from "./ui";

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
  /** Counts the audits, so what the reader opened or closed for one list does not carry over to the next. */
  run: number;
}

const TILE_LABEL: Record<Metric, string> = {
  certified: "BSI AMR Certified",
  disclosed: "Company Disclosed",
  undisclosed: "Undisclosed",
  flagged: "EPA / regulatory flag",
  hotspot: "Hotspot-linked",
  option: "Equivalent with more public evidence",
};
const TILES = Object.keys(TILE_LABEL) as Metric[];

/** Which lines the list shows: all, those of one main status, the unmatched, or the ones a summary tile counts. */
export type LineFilter = RowTier | "all" | "none" | `tile:${Metric}`;

/** Counts a line as one, so the share-of-volume rules also say which lines a tile stands for and the two cannot disagree. */
const ONE_LINE: FormularyVolume = { basis: "units", of: () => 1, lines: 1, total: 1 };

export function filterLines(rows: AuditRow[], filter: LineFilter, factories: FactoryMap | null): AuditRow[] {
  if (filter === "all") return rows;
  if (filter === "none") return rows.filter((r) => r.tier === null);
  const tile = TILES.find((m) => filter === `tile:${m}`);
  return rows.filter((r) => (tile ? metricVolume([r], ONE_LINE, factories)[tile] > 0 : r.tier === filter));
}

const tileCounts = (s: AuditSummary, epaFlagged: number): Record<Metric, number> => ({
  certified: s.counts.bsi_certified,
  disclosed: s.counts.company_disclosed,
  undisclosed: s.counts.undisclosed + s.counts.hotspot_undisclosed,
  flagged: epaFlagged,
  hotspot: s.hotspot,
  option: s.withAlternative,
});

/** Lines first, then their share of matched lines, of all uploaded lines and of volume, each naming what it is a share of. */
export function Metrics({ s, epaFlagged, elsewhere = 0, buildMode, volume, volumeOf, filter = "all", onFilter }: {
  s: AuditSummary;
  /** Undisclosed lines whose linked site holds BSI certificates, for other products or stages. */
  elsewhere?: number;
  /** Matched lines with a US EPA flag or an Indian regulator's order at a linked site. */
  epaFlagged: number;
  buildMode?: Mode;
  volume?: FormularyVolume | null;
  volumeOf?: Record<Metric, number> | null;
  filter?: LineFilter;
  /** Makes each tile a button that shows its lines, or all of them again. */
  onFilter?: (f: LineFilter) => void;
}) {
  const fdaOnly = isFdaOnly(buildMode);
  const counts = tileCounts(s, epaFlagged);
  const notes: Record<Metric, string> = {
    certified: "linked to a certified site",
    disclosed: "parent company reports",
    undisclosed: elsewhere === 0 ? "no public disclosure found, and not in our reviewed BSI set" : `no public disclosure found. On ${plural(elsewhere, "line")}, a linked site holds reviewed BSI certificate(s) for other products or stages`,
    flagged: fdaOnly ? "a linked US site has public ECHO entries that meet our screening threshold" : "a linked site has public US EPA ECHO entries that meet our screening threshold, or an Indian regulator’s order",
    hotspot: `a linked site is in a hotspot region${s.hotspotPossible > 0 ? `. Possible for ${number(s.hotspotPossible)} more matched by name` : ""}`,
    option: "same drug, form, strength, route and code, under another FDA application",
  };
  const tile = (m: Metric) => (
    <KpiTile
      key={m}
      label={fdaOnly && m === "flagged" ? "EPA compliance flag" : TILE_LABEL[m]}
      count={counts[m]}
      of={s.matched}
      shares={[
        `${percent(counts[m], s.matched)} of matched lines${s.unmatched > 0 ? `, ${percent(counts[m], s.total)} of all ${number(s.total)} uploaded` : ""}`,
        ...(volume && volumeOf ? [`${percent(volumeOf[m], volume.total)} of ${VOLUME_LABEL[volume.basis]}`] : []),
      ]}
      note={notes[m]}
      pressed={filter === `tile:${m}`}
      onToggle={onFilter && (() => onFilter(filter === `tile:${m}` ? "all" : `tile:${m}`))}
    />
  );
  return (
    <div role="group" aria-label={onFilter ? "Summary. Press a figure to list its lines" : "Summary"} className="grid grid-cols-2 gap-px overflow-hidden rounded-card border border-line bg-line md:grid-cols-3">
      {fdaOnly ? (
        <>
          {tile("flagged")}
          {/* This build never loaded these sources. A 0 here would read as a finding. */}
          {["BSI AMR certification", "Company disclosure", "Hotspot region", "Equivalents with more public evidence"].map((label, i) => (
            <div key={label} className={`flex flex-col bg-surface p-4 ${i === 3 ? "col-span-2 md:col-span-1" : ""}`}>
              <span className="text-sm font-medium">{label}</span>
              <span className="mt-1 text-xl font-semibold text-ink-2">Not checked</span>
              <span className="mt-1 text-[13px] text-ink-2">source not in this build</span>
            </div>
          ))}
        </>
      ) : (
        TILES.map(tile)
      )}
    </div>
  );
}

const NO_CHANGE = "No change suggested; ask at renewal";

/** The words on screen. The CSV report keeps its own, so files from earlier audits still compare. */
export const supplyText = (r: AuditRow): string | null =>
  r.supply === "has_option" ? `${plural(r.alternatives.length, "equivalent")} with more public evidence` : r.supply === null || r.supply === "certified_site" ? supplyLabel(r) : NO_CHANGE;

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
      <li>{NO_CHANGE}.</li>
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

/** The three parts are many screens apart at any width. This stays under the header and jumps between them. */
function SectionSwitcher() {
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
    // With no supplier to write to there is no register. The letters section says why.
    const el = document.getElementById(id) ?? document.getElementById("audit-letters");
    if (el instanceof HTMLDetailsElement) el.open = true;
    // The register draws its content once open, and until then the page may be too short to scroll to it.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        el?.scrollIntoView({ block: "start" });
        el?.querySelector<HTMLElement>("h2, summary")?.focus({ preventScroll: true });
      }),
    );
  };
  return (
    <nav aria-label="Audit sections" className="sticky top-[89px] z-20 -mx-4 mt-6 border-y border-line bg-surface/95 px-4 py-1.5 backdrop-blur sm:top-14 sm:-mx-6 sm:px-6">
      <div className="grid grid-cols-3 gap-1 sm:max-w-md">
        {PARTS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-current={current === id || undefined}
            onClick={() => go(id)}
            className="min-h-10 rounded-md text-sm font-medium text-ink-2 hover:text-ink aria-[current=true]:bg-ink aria-[current=true]:text-white"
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
  // Text on a label ties nothing of a site's record to the product.
  const orderSites = (d?.factories ?? []).filter((f) => hasOrders(recordOf(f, factories)) || recordOf(f, factories)?.wastewater_destination);
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="grid w-full items-start gap-x-4 gap-y-2 px-4 py-3.5 text-left hover:bg-canvas focus-visible:-outline-offset-2 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_218px_140px_16px] md:items-center"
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
          {row.partialNote && <span data-partial className="block text-[13px] font-medium text-amber-900">{row.partialNote}</span>}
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
                    {isLabelTextLink(site) && <span className="block text-[13px] font-medium text-amber-900">{LABEL_TEXT_TAG}</span>}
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
          {d && !d.is_antibiotic ? (
            <RecordStatusBadge drug={d} factories={factories} />
          ) : row.tier ? (
            <TierBadge tier={row.tier} />
          ) : (
            <span className="text-sm text-ink-2">Not matched</span>
          )}
          {d && d.is_antibiotic && <ScopeNote outside={outsideBsiScope(d, factories)} />}
          {d && d.is_antibiotic && <MixedTag drug={d} />}
          {d && row.sharedLabelers && (
            <span className="mt-1.5 block">
              <SharedApplicationBadge drug={d} index={equivalents} />
            </span>
          )}
        </span>
        <span className="text-sm text-ink-2">{supplyText(row)}</span>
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
                  <h4 className="text-sm font-semibold">{row.alternatives.length === 1 ? "Equivalent" : "Equivalents"} with more public evidence</h4>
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
              The index covers US prescription antibiotics and everyday prescription generics (not OTC products), so a valid NDC can still be missing. This line is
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
  const catalog = useFullCatalog();
  const index = catalog.baseState;
  const factories = catalog.factoriesState;
  const metaData = useDataset("meta");
  const meta = dataOf(metaData.state);
  const { everydayError, everydayLoading } = catalog;
  const incomplete = everydayError !== null;
  // Half a catalog would report every everyday drug as unknown, so the audit waits for all of it.
  const drugs = everydayLoading ? null : catalog.drugs;
  const factoryMap = catalog.factories;
  const asOf = expiryAsOf(meta?.generated_at);

  const [text, setText] = useState("");
  const [input, setInput] = useState<Input | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [filter, setFilter] = useState<LineFilter>("all");
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<Drug | null>(null);
  const [groupBy, setGroupBy] = useState<GroupBy>("labeler");
  const fileRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLHeadingElement>(null);
  const linesRef = useRef<HTMLHeadingElement>(null);

  const read = useMemo(() => (input && drugs ? readFormulary(input.text, indexesFor(drugs), input.columns) : null), [input, drugs]);
  const rows = useMemo(() => {
    if (!read || !drugs) return null;
    const found = auditFormulary(read.lines, indexesFor(drugs, factoryMap));
    return incomplete ? markIncomplete(found) : found;
  }, [read, drugs, factoryMap, incomplete]);
  const summary = useMemo(() => (rows ? summarise(rows) : null), [rows]);
  const scopeSplit = useMemo(() => {
    if (!rows) return null;
    const antibiotic = rows.filter((r) => r.tier !== null && r.candidates.every((d) => d.is_antibiotic)).length;
    const other = rows.filter((r) => r.tier !== null && r.candidates.every((d) => !d.is_antibiotic)).length;
    return { antibiotic, other };
  }, [rows]);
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
  const shown = useMemo(() => filterLines(rows ?? [], filter, factoryMap), [rows, filter, factoryMap]);
  const byTile = summary && tileCounts(summary, epaFlagged);

  const showLines = (f: LineFilter) => {
    setFilter(f);
    setLimit(PAGE);
  };
  /** From a tile, the list may start below the screen. Bring it up, so the press visibly does something. */
  const showTile = (f: LineFilter) => {
    showLines(f);
    if (f !== "all" && (linesRef.current?.getBoundingClientRect().bottom ?? 0) > window.innerHeight - 120) requestAnimationFrame(() => linesRef.current?.scrollIntoView({ block: "start" }));
  };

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
    showLines("all");
    setInput((last) => ({ text: content, from, count, columns: null, run: (last?.run ?? 0) + 1 }));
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
          className={`mt-4 rounded-md border border-dashed p-1 ${dragging ? "border-ink bg-canvas" : "border-field"}`}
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
          <LoadError what="the drug index" message={index.state.message} onRetry={catalog.retryAll} />
        </div>
      )}
      {everydayError && (
        <div data-everyday-error className="mt-6">
          <LoadError what="the everyday drug catalog, so this audit covers only part of it. Names that found nothing are marked as not checked, and names that found something as partial. The P&T brief waits until it loads" message={everydayError.message} onRetry={everydayError.retry} />
        </div>
      )}
      {input && (index.state.status === "loading" || everydayLoading) && (
        <p role="status" className="mt-6 text-ink-2">
          Loading the drug index to check {plural(input.count, "line")}…
        </p>
      )}

      {rows && summary && input && read && (
        <>
          <SectionSwitcher />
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
                {summary.matched > 0 && <BriefActions brief={brief} disabled={incomplete || meta === null || factories.state.status === "loading" || companyData.state.status === "loading"} />}
              </div>
            </div>

            <ColumnMapping
              key={input.run}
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
                  onRetry={catalog.retryAll}
                />
              </div>
            )}

            {summary.matched === 0 ? (
              <div className="card mt-5 p-5">
                <p className="font-medium">{everydayError ? "None of these lines matched the part of the catalog that loaded. The rest was not checked." : "None of these lines matched the index."}</p>
                <p className="mt-1 max-w-[65ch] text-sm text-ink-2">
                  Check the column mapping above, if your file has more than one column. The index covers US prescription antibiotics and everyday prescription generics (not OTC products), so a valid NDC can still be missing.
                </p>
              </div>
            ) : (
              <>
                {scopeSplit && scopeSplit.other > 0 && (
                  <p role="status" className="mt-5 max-w-[80ch] rounded-md border border-line-strong bg-canvas p-3 text-sm text-ink">
                    <strong className="font-semibold">
                      {plural(scopeSplit.antibiotic, "antibiotic line")} · {plural(scopeSplit.other, "other prescription drug line")}.
                    </strong>{" "}
                    BSI certification, company antibiotic reporting, hotspot context, and more-documented options apply to antibiotics only. Everyday non-antibiotic drugs are shown without antibiotic tiers.
                  </p>
                )}
                {units.length > 0 && (
                  <p role="alert" className="mt-5 max-w-[80ch] rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                    <strong className="font-semibold">Your quantities use different units of measure: {units.join(", ")}.</strong> A carton and a vial cannot be added up, so we show no share of formulary volume. Convert the
                    column to one unit and run the audit again to see it.
                  </p>
                )}
                <div className="mt-5">
                  <Metrics s={summary} epaFlagged={epaFlagged} elsewhere={elsewhere} buildMode={meta?.build_mode} volume={volume} volumeOf={volumeOf} filter={filter} onFilter={showTile} />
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
                  <p className="mb-2 text-sm font-medium">Each line’s main status; lines can also carry flags</p>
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
              <h3 ref={linesRef} tabIndex={-1} className="scroll-mt-10 text-lg font-semibold outline-none md:scroll-mt-4">
                Line by line
              </h3>
              <FilterChip
                active={filter !== "all"}
                count={shown.length}
                onClear={() => {
                  showLines("all");
                  linesRef.current?.focus({ preventScroll: true }); // the button that had focus is about to go
                }}
              />
              <label className="flex max-w-full items-center gap-2 text-sm sm:ml-auto">
                Show
                <select
                  className="field w-auto min-w-0"
                  value={filter}
                  onChange={(e) => showLines(e.target.value as LineFilter)}
                >
                  <option value="all">All lines ({rows.length})</option>
                  <optgroup label="Main status">
                    {ROW_TIERS.filter((t) => summary.counts[t] > 0 || filter === t).map((t) => (
                      <option key={t} value={t}>
                        {rowTierLabel(t, meta?.build_mode)} ({summary.counts[t]})
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Summary figures">
                    {TILES.filter((m) => (byTile![m] > 0 && (!fdaOnly || m === "flagged")) || filter === `tile:${m}`).map((m) => (
                      <option key={m} value={`tile:${m}`}>
                        {TILE_LABEL[m]} ({byTile![m]})
                      </option>
                    ))}
                  </optgroup>
                  {summary.unmatched > 0 && <option value="none">Not matched ({summary.unmatched})</option>}
                </select>
              </label>
            </div>
            {shown.length === 0 && <p className="card mt-3 p-5 text-sm text-ink-2">No line fits this filter.</p>}
            <ul className={`card mt-3 divide-y divide-line overflow-hidden ${shown.length === 0 ? "hidden" : ""}`}>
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
              <p id="audit-letters" role="status" className="mt-14 scroll-mt-10 text-ink-2 md:scroll-mt-4">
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
