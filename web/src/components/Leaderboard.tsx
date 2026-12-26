"use client";

import { ArrowDown, ArrowUp, ChevronDown, Search } from "lucide-react";
import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import { isFdaOnly } from "@/lib/buildMode";
import { dataOf, useBuildMode, useDataset, type DataState } from "@/lib/data";
import { countryName, number, place, plural, siteName } from "@/lib/format";
import { bsiHeadline, channelOf, companyCell, companyCertificates, discloses, disclosureLabel, formatGap, sortCompanies, worldwideLabel, type SortKey } from "@/lib/leaderboard";
import { tierRank } from "@/lib/tiers";
import type { BenchmarkContext, Company, Factory, FactoryMap } from "@/lib/types";
import { Term } from "./Term";
import { LoadError, SkeletonRows, Source, TierBadge } from "./ui";

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: "total_ndcs", label: "Total NDCs" },
  { key: "antibiotic_ndcs", label: "Antibiotic NDCs" },
  { key: "bsi_certified_factories", label: "BSI sites, US-linked" },
  { key: "hotspot_factories", label: "Hotspot sites" },
  { key: "disclosure_gap_pct", label: "Gap in reviewed BSI set" },
];

type Show = "all" | "disclosing" | "silent" | "hotspot";
const SHOW: { id: Show; label: string; test: (c: Company) => boolean }[] = [
  { id: "all", label: "All", test: () => true },
  { id: "disclosing", label: "Discloses at company level", test: (c) => discloses(c) },
  { id: "silent", label: "No verified AMR disclosure", test: (c) => !discloses(c) },
  { id: "hotspot", label: "Has hotspot sites", test: (c) => c.hotspot_factories > 0 },
];

/** US-linked sites first, then what the company holds anywhere, so a zero is never the whole story. */
export function BsiCell({ c }: { c: Company }) {
  const worldwide = worldwideLabel(c);
  return (
    <>
      <span className="block">{companyCell(c, "bsi_certified_factories")}</span>
      {worldwide && <span className="block text-[13px] text-ink-2">{worldwide}</span>}
    </>
  );
}

/** No bar without a value: an empty or full bar would read as 0% or 100%. */
export function GapCell({ pct }: { pct: number | null }) {
  return (
    <span className="ml-auto block w-24">
      <span className={pct === null ? "block text-ink-2" : "mb-1 block font-semibold"}>{formatGap(pct)}</span>
      {pct !== null && <GapBar pct={pct} />}
    </span>
  );
}

function GapBar({ pct }: { pct: number }) {
  return (
    <span className="block h-1.5 w-full rounded-sm bg-emerald-600" aria-hidden="true">
      <span className="block h-full rounded-sm bg-zinc-400" style={{ width: `${pct}%` }} />
    </span>
  );
}

export function BenchmarkCallout({ b }: { b: BenchmarkContext }) {
  const of = (n: number) => `${n} of ${b.assessed_companies}`;
  const facts = [
    [of(b.report_inhouse_details), "report details for their own sites"],
    [of(b.report_100pct_inhouse), "report 100% compliance at their own sites"],
    [of(b.report_supplier_details), "report details for suppliers"],
    [of(b.report_100pct_own_and_supplier), `report 100% for own sites and suppliers${b.full_coverage_companies?.length ? ` (${b.full_coverage_companies.join(", ")})` : ""}`],
    [of(b.report_who_stringent_prerelease), "report WHO Stringent compliance before release"],
  ];
  return (
    <section aria-label="2026 AMR Benchmark context" className="card mb-6 p-4 text-sm sm:p-5">
      <h2 className="text-base font-semibold">What the 2026 AMR Benchmark found</h2>
      <p className="mt-1 text-ink-2">
        {b.assessed_companies} large companies assessed. The list below is a different group that overlaps with it.
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-5">
        {facts.map(([n, label]) => (
          <div key={label} className="flex flex-col">
            <dt className="order-2 text-[13px] text-ink-2">{label}</dt>
            <dd className="font-semibold">{n}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 max-w-[85ch] text-ink-2">
        Every company that reports compliance measures it in receiving water, after dilution. That is an established method:
        the industry standard uses it, and so does WHO’s Good level. WHO’s Stringent level also tests effluent before
        release. Some results were given to the Benchmark in confidence, so we show them separately from public disclosure.{" "}
        <Source href={b.source_url}>Read the report</Source>
      </p>
    </section>
  );
}

function Disclosure({ c }: { c: Company }) {
  const channel = channelOf(c);
  return (
    <>
      <span className={discloses(c) ? "text-sky-800" : "text-ink-2"}>{disclosureLabel(c)}</span>
      {channel && channel.label !== disclosureLabel(c) && <span className="block text-[13px] text-ink-2">{channel.label}</span>}
    </>
  );
}

interface SitesProps {
  /** Null until the factory records load. */
  sites: Factory[] | null;
  factories: DataState<FactoryMap>;
  onRetry: () => void;
}

export function Dossier({ c, sites, factories, onRetry }: { c: Company } & SitesProps) {
  const channel = channelOf(c);
  const held = companyCertificates(c);
  return (
    <div className="grid gap-6 bg-canvas p-4 text-sm sm:p-5 md:grid-cols-2">
      <div>
        <h3 className="font-semibold">AMR Benchmark</h3>
        <p className="mt-1 text-ink-2">{c.amr_benchmark_summary ?? "No assessment found."}</p>
        {c.amr_benchmark_url && (
          <p className="mt-1">
            <Source href={c.amr_benchmark_url}>Read the assessment</Source>
          </p>
        )}
        {channel && (
          <div className="mt-4">
            <h3 className="font-semibold">Where it reports: {channel.label.toLowerCase()}</h3>
            <p className="mt-1 text-ink-2">{channel.meaning}</p>
            {c.public_disclosure_note && c.public_disclosure_note !== c.amr_benchmark_summary && <p className="mt-1 text-ink-2">{c.public_disclosure_note}</p>}
          </div>
        )}
        <div className="mt-4">
          <h3 className="font-semibold">BSI certificates</h3>
          {held && (
            <p className="mt-1">
              {held.note ?? (held.count === 0
                ? "We found no BSI certificate for this company in BSI’s directory."
                : `BSI’s directory lists ${held.count === null ? "certificates" : plural(held.count, "certificate")} for this company worldwide.`)}{" "}
              {c.bsi_company_source?.source_url && <Source href={c.bsi_company_source.source_url}>{c.bsi_company_source.source_name ?? "BSI directory"}</Source>}
            </p>
          )}
          <p className="mt-1 text-ink-2">
            {c.bsi_certified_factories > 0
              ? `${plural(c.bsi_certified_factories, "US-linked site")} of this company ${c.bsi_certified_factories === 1 ? "is" : "are"} in our reviewed BSI set.`
              : "No US-linked site of this company is in our reviewed BSI set. That set is not a complete list."}
          </p>
        </div>
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5">
          <dt className="text-ink-2">AMR Industry Alliance</dt>
          <dd>{c.amria_member ? "Listed member" : "Not listed"}</dd>
          <dt className="text-ink-2">WHO prequalified products</dt>
          <dd>{number(c.who_pqp_products)}</dd>
          <dt className="text-ink-2">Sites with an EPA compliance flag</dt>
          <dd>{number(c.epa_flagged_factories)}</dd>
        </dl>
        {c.sample_antibiotics.length > 0 && (
          <>
            <h3 className="mt-5 font-semibold">Antibiotics it makes</h3>
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
              {c.sample_antibiotics.map((a) => (
                <li key={a}>
                  <Link className="link" href={`/?q=${encodeURIComponent(a)}`}>
                    {a}
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div>
        <h3 className="font-semibold">Linked sites</h3>
        {factories.status === "error" ? (
          <div className="mt-2">
            <LoadError what="the linked sites" message={factories.message} onRetry={onRetry} />
          </div>
        ) : sites === null ? (
          <p className="mt-1 text-ink-2">Loading sites…</p>
        ) : sites.length === 0 ? (
          <p className="mt-1 text-ink-2">No site records found.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {sites.map((f) => (
              <li key={f.fei} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-2">
                <span className="min-w-0">
                  <span className="block font-medium">{siteName(f)}</span>
                  <span className="block text-ink-2">
                    {place(f)}, {plural(f.ndc_count, "product")}
                  </span>
                </span>
                <TierBadge tier={f.tier} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function Leaderboard() {
  const { state, retry } = useDataset("companies");
  const fdaOnly = isFdaOnly(useBuildMode());
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "disclosure_gap_pct", desc: true });
  const [open, setOpen] = useState<string | null>(null);
  const factories = useDataset("factories", state.status === "ready");
  const factoryMap = dataOf(factories.state);
  const benchmark = dataOf(useDataset("meta").state)?.benchmark_2026_context;

  const sitesBySlug = useMemo(() => {
    if (!factoryMap) return null;
    const map = new Map<string, Factory[]>();
    for (const f of Object.values(factoryMap)) {
      if (!f.company_slug) continue;
      map.set(f.company_slug, [...(map.get(f.company_slug) ?? []), f]);
    }
    for (const list of map.values()) list.sort((a, b) => tierRank(a.tier) - tierRank(b.tier) || b.ndc_count - a.ndc_count);
    return map;
  }, [factoryMap]);

  if (state.status === "loading") {
    return (
      <div className="shell">
        <SkeletonRows label="Loading companies" />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div className="shell">
        <LoadError what="the company list" message={state.message} onRetry={retry} />
      </div>
    );
  }

  const companies = state.data;
  const test = SHOW.find((s) => s.id === show)!.test;
  const rows = sortCompanies(
    companies.filter((c) => c.name.toLowerCase().includes(query.trim().toLowerCase()) && test(c)),
    sort.key,
    sort.desc,
  );
  const headline = bsiHeadline(companies);
  const sortBy = (key: SortKey) => setSort((s) => ({ key, desc: s.key === key ? !s.desc : true }));
  const toggle = (slug: string) => setOpen((o) => (o === slug ? null : slug));
  const siteProps = (slug: string): SitesProps => ({
    sites: sitesBySlug && (sitesBySlug.get(slug) ?? []),
    factories: factories.state,
    onRetry: factories.retry,
  });

  if (companies.length === 0) {
    return (
      <div className="shell">
        <p className="card p-5">
          {fdaOnly
            ? "This FDA-only build does not load BSI certificates, the AMR Benchmark or company disclosures, so it compares no companies. That is not a finding about any of them."
            : "No companies in the dataset yet. Run the pipeline to rank them."}
        </p>
      </div>
    );
  }

  return (
    <div className="shell">
      {benchmark && <BenchmarkCallout b={benchmark} />}
      <p className="text-lg font-medium">{headline.lead}</p>
      <p className="mt-1 max-w-[80ch] text-ink-2">
        {headline.rest} <Term id="bsi-set">What the reviewed set means</Term>
      </p>

      <div className="mt-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative lg:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-2" aria-hidden="true" />
          <input className="field pl-9" type="text" aria-label="Find a company" placeholder="Find a company" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div role="group" aria-label="Filter companies" className="flex flex-wrap gap-2">
          {SHOW.map((s) => (
            <button key={s.id} type="button" className="chip" aria-pressed={show === s.id} onClick={() => setShow(s.id)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <label className="mt-4 flex items-center gap-2 text-sm md:hidden">
        Sort by
        <select className="field w-auto" value={sort.key} onChange={(e) => setSort({ key: e.target.value as SortKey, desc: true })}>
          {COLUMNS.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
      </label>

      {rows.length === 0 ? (
        <div className="card mt-4 flex flex-col items-start gap-3 p-5">
          <p className="font-medium">No company matches.</p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setQuery("");
              setShow("all");
            }}
          >
            Clear search and filters
          </button>
        </div>
      ) : (
        <>
          <div className="card mt-4 hidden overflow-hidden md:block">
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-canvas text-left text-[13px] text-ink-2">
                <tr>
                  <th scope="col" className="px-4 py-2 font-normal">
                    Company
                  </th>
                  <th scope="col" className="px-3 py-2 font-normal">
                    AMR disclosure
                  </th>
                  {COLUMNS.map((c) => {
                    const active = sort.key === c.key;
                    const Arrow = active && !sort.desc ? ArrowUp : ArrowDown;
                    return (
                      <th key={c.key} scope="col" aria-sort={active ? (sort.desc ? "descending" : "ascending") : "none"} className="px-3 py-2 text-right font-normal">
                        <button type="button" onClick={() => sortBy(c.key)} className={`inline-flex items-center gap-1 hover:text-ink ${active ? "font-semibold text-ink" : ""}`}>
                          {c.label}
                          <Arrow className={`size-3.5 ${active ? "" : "opacity-30"}`} aria-hidden="true" />
                        </button>
                      </th>
                    );
                  })}
                  <th className="w-10">
                    <span className="sr-only">Details</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((c) => {
                  const expanded = open === c.slug;
                  return (
                    <Fragment key={c.slug}>
                      <tr className="cursor-pointer hover:bg-canvas" onClick={() => toggle(c.slug)}>
                        <th scope="row" className="px-4 py-3 text-left font-normal">
                          <span className="block font-semibold">{c.name}</span>
                          <span className="block text-ink-2">{countryName(c.hq_country)}</span>
                        </th>
                        <td className="px-3 py-3">
                          <Disclosure c={c} />
                        </td>
                        {COLUMNS.map((k) => (
                          <td key={k.key} className="px-3 py-3 text-right">
                            {k.key === "disclosure_gap_pct" ? (
                              <GapCell pct={c.disclosure_gap_pct} />
                            ) : k.key === "bsi_certified_factories" ? (
                              <BsiCell c={c} />
                            ) : (
                              companyCell(c, k.key)
                            )}
                          </td>
                        ))}
                        <td className="pr-3">
                          <button
                            type="button"
                            aria-expanded={expanded}
                            aria-label={`Details for ${c.name}`}
                            className="grid size-8 place-items-center rounded"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggle(c.slug);
                            }}
                          >
                            <ChevronDown className={`size-4 text-ink-2 transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                      {expanded && (
                        <tr>
                          <td colSpan={COLUMNS.length + 3} className="p-0">
                            <Dossier c={c} {...siteProps(c.slug)} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className="card mt-4 divide-y divide-line overflow-hidden md:hidden">
            {rows.map((c) => {
              const expanded = open === c.slug;
              return (
                <li key={c.slug}>
                  <button type="button" aria-expanded={expanded} onClick={() => toggle(c.slug)} className="block w-full p-4 text-left focus-visible:-outline-offset-2">
                    <span className="flex items-start justify-between gap-3">
                      <span>
                        <span className="block font-semibold">{c.name}</span>
                        <span className="block text-sm text-ink-2">
                          {countryName(c.hq_country)}. AMR disclosure: {disclosureLabel(c).toLowerCase()}
                          {channelOf(c) && `. Reporting: ${channelOf(c)!.label.toLowerCase()}`}
                        </span>
                      </span>
                      <ChevronDown className={`mt-1 size-4 shrink-0 text-ink-2 transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden="true" />
                    </span>
                    <span className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                      {COLUMNS.map((k) => (
                        <span key={k.key} className="flex justify-between gap-2">
                          <span className="text-ink-2">{k.label}</span>
                          <span className="font-medium whitespace-nowrap">{companyCell(c, k.key)}</span>
                        </span>
                      ))}
                      {worldwideLabel(c) && <span className="col-span-2 text-ink-2">BSI: {worldwideLabel(c)!.toLowerCase()}</span>}
                    </span>
                  </button>
                  {expanded && <Dossier c={c} {...siteProps(c.slug)} />}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p className="mt-4 max-w-[75ch] text-sm text-ink-2">
        This list covers companies we reviewed by hand, not every maker. The gap covers only
        antibiotic NDCs in the US index and the factories linked to them: it is the share of those product and factory
        pairs that no certificate in our reviewed BSI set covers. Certificates a company holds at other sites do not lower it. N/A means the index links no antibiotic NDC to the company. The site
        counts include factories that make no antibiotics.
      </p>
    </div>
  );
}
