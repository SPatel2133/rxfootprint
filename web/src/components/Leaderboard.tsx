"use client";

import { ArrowDown, ArrowUp, ChevronDown, Search } from "lucide-react";
import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import { isFdaOnly } from "@/lib/buildMode";
import { dataOf, useBuildMode, useDataset, type DataState } from "@/lib/data";
import { countryName, date, number, place, plural, siteName } from "@/lib/format";
import {
  bsiHeadline, channelOf, COMPANY_FILTERS, companyCell, companyCertificates, companyGroups, companyRegistrations, discloses, disclosureLabel, formatGap, isBenchmarked, isRegistered, publicNote, reviewBasis, registrationText, siteRegistrations, sortCompanies, worldwideLabel,
  type CompanyFilter, type SortKey,
} from "@/lib/leaderboard";
import { PARENT_ONLY_TAG, parentOnlyText, tierRank } from "@/lib/tiers";
import type { BenchmarkContext, Company, Factory, FactoryMap, ReportingChannel } from "@/lib/types";
import { Term } from "./Term";
import { LoadError, SkeletonRows, Source, TierBadge } from "./ui";

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: "disclosure", label: "Reporting channel" },
  { key: "bsi_certified_factories", label: "Verified BSI certificates" },
  { key: "antibiotic_ndcs", label: "Antibiotic NDCs" },
  { key: "total_ndcs", label: "Total NDCs" },
  { key: "hotspot_factories", label: "Hotspot sites" },
];

/** Columns that hold words rather than numbers. */
const isText = (key: SortKey) => key === "disclosure" || key === "bsi_certified_factories";

/** FDA registrations lapse and old links stay, so a site count alone overstates what a company runs today. */
function RegisteredSites({ c, sites, failed }: { c: Company; sites: Factory[] | null; failed: boolean }) {
  const counts = companyRegistrations(c) ?? (sites && siteRegistrations(sites));
  return (
    <span className="block min-h-5 text-[13px] text-ink-2">
      {counts ? registrationText(counts) : failed ? "Site registrations did not load" : "Checking FDA registrations…"}
    </span>
  );
}

/** US-linked sites first, then what the company holds anywhere, so a zero is never the whole story. */
export function BsiCell({ c }: { c: Company }) {
  const worldwide = worldwideLabel(c);
  return (
    <>
      <span className="block">
        <span className={c.bsi_certified_factories > 0 ? "font-semibold" : ""}>{companyCell(c, "bsi_certified_factories")}</span>
        <span className="text-ink-2"> US-linked sites</span>
      </span>
      {worldwide && <span className="block text-[13px] text-ink-2">{worldwide}</span>}
    </>
  );
}

const CHANNEL_STYLE: Record<ReportingChannel, string> = {
  public: "border-ink bg-ink text-surface",
  partial_public: "border-ink text-ink",
  benchmark_only: "border-dashed border-ink text-ink",
  historical_only: "border-dashed border-line-strong text-ink-2",
  general_esg_only: "border-line-strong text-ink-2",
  none_found: "border-line-strong text-ink-2",
};

/** Who can read the company's results, and what the Benchmark made of them. */
export function ChannelCell({ c }: { c: Company }) {
  const channel = channelOf(c);
  return (
    <>
      <span title={channel?.meaning} className={`inline-block rounded-card border px-1.5 text-[13px] leading-5 font-medium whitespace-nowrap ${CHANNEL_STYLE[c.reporting_channel ?? "none_found"]}`}>
        {channel?.label ?? disclosureLabel(c)}
      </span>
      {channel && (
        <span className="mt-0.5 block text-[13px] text-ink-2">
          {discloses(c) ? `Benchmark: ${disclosureLabel(c).toLowerCase()} disclosure` : `${c.reporting_channel === "general_esg_only" ? "No antibiotic limits. " : ""}${reviewBasis(c)}`}
        </span>
      )}
    </>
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
    <section aria-label="2026 AMR Benchmark context" className="card mt-10 p-4 text-sm sm:p-5">
      <h2 className="text-[22px]">What the 2026 AMR Benchmark found</h2>
      <p className="mt-1 text-ink-2">
        {b.assessed_companies} large companies assessed. The list above is a different group that overlaps with it.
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

/** Two kinds of review sit in one list, so the page says which is which, and what the newer one found. */
export function ReviewGroups({ companies }: { companies: Company[] }) {
  const g = companyGroups(companies);
  if (g.ownReports === 0) return null;
  const years = [...new Set(g.earlier.map((e) => e.year))];
  return (
    <section aria-label="How these companies were reviewed" className="mt-4 grid gap-x-8 gap-y-2 border-l-2 border-ink pl-4 text-sm md:grid-cols-2">
      <p>
        <strong className="font-semibold">{g.benchmarked} of {plural(g.total, "company", "companies")}</strong> were reviewed against the AMR Benchmark.
        {g.earlier.length > 0 && ` For ${g.earlier.map((e) => e.name).join(" and ")} that rests on its ${years.join(" and ")} edition, not the 2026 one.`}
      </p>
      <p>
        <strong className="font-semibold">{g.ownReportsWithResults} of the other {number(g.ownReports)}</strong> publish results against antibiotic limits (PNEC) in what we read of their own reports. The Benchmark
        did not inform those entries, and other results may exist.
      </p>
    </section>
  );
}

/** What a company's own report says, for those outside the Benchmark review. */
function OwnReport({ c }: { c: Company }) {
  return (
    <>
      <h3 className="font-semibold">Its own reporting</h3>
      {c.report_title ? (
        <p className="mt-1">
          <Source href={c.report_url}>{c.report_title}</Source>
          {c.report_year && !c.report_title.includes(c.report_year) && <span className="text-ink-2">, {c.report_year}</span>}
        </p>
      ) : (
        <p className="mt-1 text-ink-2">We found no sustainability or environmental report by this company.</p>
      )}
      {c.verification_quote && (
        <blockquote className="mt-2 border-l-2 border-line-strong pl-3">
          “{c.verification_quote.text.replace(/\.$/, "")}” <Source href={c.verification_quote.source_url}>Source</Source>
        </blockquote>
      )}
      <p className="mt-2 text-[13px] text-ink-2">This company is outside our AMR Benchmark review, so nothing here is a Benchmark assessment.</p>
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
  const summary = publicNote(c.amr_benchmark_summary);
  const note = publicNote(c.public_disclosure_note);
  return (
    <div className="grid gap-6 bg-canvas p-4 text-sm sm:p-5 md:grid-cols-2">
      <div>
        {isBenchmarked(c) ? (
          <>
            <h3 className="font-semibold">AMR Benchmark</h3>
            <p className="mt-1 text-ink-2">{summary ?? "No assessment found."}</p>
            {c.amr_benchmark_url && (
              <p className="mt-1">
                <Source href={c.amr_benchmark_url}>Read the assessment</Source>
              </p>
            )}
          </>
        ) : (
          <OwnReport c={c} />
        )}
        {channel && (
          <div className="mt-4">
            <h3 className="font-semibold">Where it reports: {channel.label.toLowerCase().replace("esg", "ESG").replace("benchmark", "Benchmark")}</h3>
            <p className="mt-1 text-ink-2">{channel.meaning}</p>
            {note && note !== summary && <p className="mt-1 text-ink-2">{note}</p>}
          </div>
        )}
        {c.facility_coverage_note && (
          <div className="mt-4 rounded-card border border-amber-300 bg-amber-50 p-3 text-amber-950">
            <h3 className="font-semibold">Which sites this covers</h3>
            <p className="mt-0.5">{c.facility_coverage_note}</p>
          </div>
        )}
        <div className="mt-4">
          <h3 className="font-semibold">BSI certificates</h3>
          {!held && c.bsi_company_sites_note && <p className="mt-1">{c.bsi_company_sites_note}</p>}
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
        {sites && sites.length > 0 && (
          <div className="mt-4">
            <h3 className="font-semibold">FDA registration today</h3>
            <p className="mt-1">{registrationText(companyRegistrations(c) ?? siteRegistrations(sites))}.</p>
            <p className="mt-1 text-ink-2">
              Links go back years, so the list includes sites that are closed, sold or no longer registered. An unregistered site is a historical link, not a current supplier.
            </p>
          </div>
        )}
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5">
          {c.parent_company && c.parent_company !== c.name && (
            <>
              <dt className="text-ink-2">Parent company</dt>
              <dd>{c.parent_company}</dd>
            </>
          )}
          {typeof c.zld_claimed === "boolean" && (
            <>
              <dt className="text-ink-2">Claims zero liquid discharge (ZLD)</dt>
              <dd>{c.zld_claimed ? "Yes, in its own words. A claim is not evidence that an antibiotic limit is met" : "No such claim found"}</dd>
            </>
          )}
          <dt className="text-ink-2">AMR Industry Alliance</dt>
          <dd>{c.amria_member ? "Listed member" : "Not listed"}</dd>
          {c.disclosure_gap_pct !== undefined && (
            <>
              <dt className="text-ink-2">US antibiotic links outside our BSI set</dt>
              <dd>{formatGap(c.disclosure_gap_pct)}</dd>
            </>
          )}
          {c.public_quantitative_reporting !== undefined && (
            <>
              <dt className="text-ink-2">Publishes results against antibiotic limits</dt>
              <dd>{c.public_quantitative_reporting ? "Yes" : c.reporting_channel === "benchmark_only" ? "No. Reported to the Benchmark in confidence" : "None found"}</dd>
            </>
          )}
          <dt className="text-ink-2">WHO prequalified products</dt>
          <dd>{number(c.who_pqp_products)}</dd>
          <dt className="text-ink-2">Sites whose public EPA ECHO entries meet our threshold</dt>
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
                  {f.parent_disclosure_unconfirmed && (
                    <span className="block text-[13px]">
                      <span className="font-medium">{PARENT_ONLY_TAG}.</span> {parentOnlyText(c.name)}
                    </span>
                  )}
                  {isRegistered(f) === false && <span className="block text-[13px] font-medium">Not currently FDA-registered. Historical link only</span>}
                  {isRegistered(f) === true && f.registration_expiration_date && <span className="block text-[13px] text-ink-2">FDA registration runs to {date(f.registration_expiration_date)}</span>}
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
  const [show, setShow] = useState<CompanyFilter>("all");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "disclosure", desc: true });
  const [open, setOpen] = useState<string | null>(null);
  const factories = useDataset("factories", state.status === "ready");
  const factoryMap = dataOf(factories.state);
  const meta = useDataset("meta").state;
  const benchmark = dataOf(meta)?.benchmark_2026_context;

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

  // An empty list means one thing in an FDA-only build and another elsewhere, so that case waits for the build mode.
  if (state.status === "loading" || (state.status === "ready" && state.data.length === 0 && meta.status === "loading")) {
    return (
      <div className="shell min-h-[1100px]">
        <SkeletonRows label="Loading companies" rows={14} />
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
  const test = COMPANY_FILTERS.find((s) => s.id === show)!.test;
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
            : "No companies are in this dataset."}
        </p>
      </div>
    );
  }

  return (
    <div className="shell">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative lg:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-ink-2" aria-hidden="true" />
          <input className="field pl-9" type="text" aria-label="Find a company" placeholder="Find a company" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div role="group" aria-label="Filter companies" className="flex flex-wrap gap-2">
          {COMPANY_FILTERS.map((s) => (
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

      <ReviewGroups companies={companies} />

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
                  {COLUMNS.map((c) => {
                    const active = sort.key === c.key;
                    const Arrow = active && !sort.desc ? ArrowUp : ArrowDown;
                    return (
                      <th key={c.key} scope="col" aria-sort={active ? (sort.desc ? "descending" : "ascending") : "none"} className={`px-3 py-1 font-normal ${isText(c.key) ? "" : "text-right"}`}>
                        <button type="button" onClick={() => sortBy(c.key)} className={`inline-flex min-h-8 items-center gap-1 hover:text-ink ${active ? "font-semibold text-ink" : ""}`}>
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
                          <RegisteredSites c={c} sites={siteProps(c.slug).sites} failed={factories.state.status === "error"} />
                        </th>
                        {COLUMNS.map((k) => (
                          <td key={k.key} className={`px-3 py-3 ${isText(k.key) ? "" : "text-right"}`}>
                            {k.key === "disclosure" ? (
                              <ChannelCell c={c} />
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
                            className="grid size-8 place-items-center rounded-card"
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
                          <td colSpan={COLUMNS.length + 2} className="p-0">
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
                          {countryName(c.hq_country)}
                        </span>
                        <RegisteredSites c={c} sites={siteProps(c.slug).sites} failed={factories.state.status === "error"} />
                        <span className="mt-1.5 block">
                          <ChannelCell c={c} />
                        </span>
                      </span>
                      <ChevronDown className={`mt-1 size-4 shrink-0 text-ink-2 transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden="true" />
                    </span>
                    <span className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                      <span className="col-span-2">
                        <span className="block text-ink-2">Verified BSI certificates</span>
                        <BsiCell c={c} />
                      </span>
                      {(["antibiotic_ndcs", "hotspot_factories"] as const).map((key) => (
                        <span key={key} className="flex justify-between gap-2">
                          <span className="text-ink-2">{COLUMNS.find((k) => k.key === key)!.label}</span>
                          <span className="font-medium whitespace-nowrap">{companyCell(c, key)}</span>
                        </span>
                      ))}
                    </span>
                  </button>
                  {expanded && <Dossier c={c} {...siteProps(c.slug)} />}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p className="mt-8 text-lg font-medium">{headline.lead}</p>
      <p className="mt-1 max-w-[80ch] text-ink-2">
        {headline.rest} <Term id="bsi-set">What the reviewed set means</Term>
      </p>
      <p className="mt-4 max-w-[75ch] text-sm text-ink-2">
        This list covers companies we reviewed by hand, not every maker. It starts with companies that publish their results, then those that
        report to the Benchmark alone, then those with an old assessment, then those with general environmental reports only, then the rest. Within each group, verified BSI certificates at US-linked sites come first, then
        certificates held worldwide, then the name. The order describes openness, not emissions. Site counts include factories
        that make no antibiotics and historical links. The line under each name says how many sites FDA registers today.
      </p>
      {benchmark && <BenchmarkCallout b={benchmark} />}
    </div>
  );
}
