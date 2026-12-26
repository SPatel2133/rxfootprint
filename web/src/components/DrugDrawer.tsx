"use client";

import { ArrowRight, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { DOCUMENTATION_NOTE, findAlternatives, OPTIONS_LABEL, supplyStatus, type Alternative } from "@/lib/alternatives";
import { dataOf, useDataset } from "@/lib/data";
import { declaresApi, expiryAsOf, isFlagged, operationsOf } from "@/lib/evidence";
import { date, number, place, plural, siteName, titleCase } from "@/lib/format";
import { indexesFor } from "@/lib/indexes";
import { splFor } from "@/lib/spl";
import { outsideBsiScope, TIER_INFO } from "@/lib/tiers";
import type { Drug, Factory, FactoryLink, FactoryMap, Source as DataSource } from "@/lib/types";
import { CertificateScope, EvidenceMatrix, ExpiryNotice, MixedNotice, OverlapNote, PnecTargets, SupplySafeguard } from "./Evidence";
import { EpaRecord } from "./EpaRecord";
import { LabelDeclarations, LotNote } from "./LabelDeclarations";
import { CLINICAL_NOTE, Fact, LevelTag, LoadError, ScopeNote, Skeleton, Source, TierBadge } from "./ui";

const LINKAGE: Record<string, string> = {
  SPL_DUNS_FEI:
    "The drug's FDA label lists the establishment by its DUNS number, and that number maps to this FDA facility ID.",
  ADDRESS_MATCH:
    "The maker's name and address on the FDA label were matched to a registered facility. This is less certain than an ID match.",
  WHO_PQP: "Matched through the WHO Prequalification listing.",
  EPA_ADDRESS_MATCH: "Matched to an EPA facility record by address.",
};

function SitePanel({
  link,
  factory,
  loading,
  source,
  outsideScope,
  apiDeclared,
  asOf,
}: {
  /** ISO date that certificate expiry is judged on. */
  asOf: string;
  /** Some linked site, not necessarily this one, is declared as the API maker. */
  apiDeclared: boolean;
  outsideScope: boolean;
  link: FactoryLink;
  factory: Factory | null;
  loading: boolean;
  source: DataSource | undefined;
}) {
  const echo = factory?.epa_echo;
  // The EPA entry gets its own block below, split by program.
  const epaEvidence = echo && factory.evidence.find((e) => e.source_url === echo.source_url);
  const evidence = factory?.evidence.filter((e) => e !== epaEvidence) ?? [];
  const operations = operationsOf(link, factory);
  return (
    <li className="card">
      <div className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div>
            <h4 className="font-semibold">{siteName(link)}</h4>
            <p className="text-sm text-ink-2">{place(link)}</p>
          </div>
          <TierBadge tier={link.tier} />
        </div>
        <p className="mt-3 text-sm text-ink-2">{TIER_INFO[link.tier].meaning}</p>
        {outsideScope && link.tier === "bsi_certified" && (
          <p className="mt-2 text-sm font-medium">The certificates we found for this site do not name this drug.</p>
        )}

        <dl className="mt-3 border-t border-line pt-2">
          {factory?.address && <Fact term="Address">{[factory.address, factory.city, factory.region].filter((x) => x !== null).map(titleCase).join(", ")}</Fact>}
          <Fact term="FDA facility ID">
            <span className="font-mono text-[13px]">{link.fei}</span>
          </Fact>
          <Fact term="Role for this NDC">
            {declaresApi(link) ? (
              <>
                <span className="font-medium">Active ingredient (API) maker,</span> as declared in historical FDA label data.
              </>
            ) : (
              <>
                <span className="font-medium">Not specified.</span> This record links the site to the product but not to an operation.
                {!apiDeclared && " The site that made the active ingredient is unresolved."}
              </>
            )}
          </Fact>
          {operations && (
            <Fact term="Site registration (DECRS)">
              {operations.length > 0 ? operations.map((o) => titleCase(o).replace(/\bApi\b/g, "API")).join(", ") : "None listed in FDA’s current registration file"}
              <span className="mt-0.5 block text-[13px] text-ink-2">
                Site capabilities registered with FDA — does not establish which operations this site performed for this
                specific NDC.
              </span>
            </Fact>
          )}
          {factory && (
            <Fact term="Also linked to">
              {plural(factory.ndc_count, "product")} in the dataset, {number(factory.antibiotic_ndc_count)} of them antibiotics
            </Fact>
          )}
          <Fact term="How we linked it">
            {LINKAGE[link.linkage_method] ?? "See the methods page."}{" "}
            <span className="font-mono text-xs text-ink-2">{link.linkage_method}</span>
            {source && (
              <span className="mt-1 block">
                <Source href={source.url}>{source.name}</Source>
                <span className="text-ink-2">, retrieved {date(source.retrieved_at)}</span>
              </span>
            )}
          </Fact>
        </dl>
        <CertificateScope link={link} factory={factory} asOf={asOf} />
      </div>

      <div className="border-t border-line p-4">
        <h5 className="text-sm font-semibold">Evidence</h5>
        {loading ? (
          <div role="status" className="mt-3 space-y-2">
            <span className="sr-only">Loading evidence</span>
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-full" />
          </div>
        ) : evidence.length > 0 ? (
          <ul className="mt-3 space-y-4">
            {evidence.map((e, i) => (
              <li key={i} className="text-sm">
                <LevelTag level={e.level} />
                <p className="mt-1.5 font-medium">{e.title}</p>
                <p className="mt-0.5 text-ink-2">{e.summary}</p>
                <p className="mt-1">
                  <Source href={e.source_url}>{e.source_name}</Source>
                  <span className="text-ink-2">, checked {date(e.retrieved_at)}</span>
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-ink-2">
            We found no public certification{echo ? " or disclosure" : ", disclosure or enforcement record"} for this site.
            That is a gap in the record, not proof of pollution.
          </p>
        )}
        {echo && (
          <div className="mt-4 border-t border-line pt-3">
            <EpaRecord echo={echo} flagged={isFlagged(link)} checked={epaEvidence?.retrieved_at} />
          </div>
        )}
        {link.hotspot_id && (
          <p className="mt-3 text-sm">
            <Link href={`/hotspots#${link.hotspot_id}`} className="link">
              See the regional studies for this area
            </Link>
          </p>
        )}
      </div>
    </li>
  );
}

export function AlternativeList({ items, factories, onSelect }: {
  items: Alternative[];
  factories: FactoryMap | null;
  onSelect: (d: Drug) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 5);
  return (
    <>
      <ul className="card divide-y divide-line">
        {shown.map(({ drug: d, allSites }) => (
          <li key={d.ndc}>
            <button type="button" onClick={() => onSelect(d)} className="block w-full p-3 text-left text-sm hover:bg-canvas">
              <span className="flex flex-wrap items-start justify-between gap-2">
                <span>
                  <span className="font-medium">{d.labeler}</span>
                  <span className="ml-2 font-mono text-[13px] text-ink-2">{d.ndc}</span>
                </span>
                <span>
                  <TierBadge tier={d.best_tier} />
                  <ScopeNote outside={outsideBsiScope(d, factories)} />
                </span>
              </span>
              <span className="mt-1 block text-ink-2">
                Linked to {[...new Set(d.factories.filter((f) => f.tier === d.best_tier).map((f) => `${siteName(f)}, ${place(f)}`))].join("; ")}
                {!allSites && ". Other linked sites are company disclosed"}
              </span>
              <span className="mt-1 block text-ink-2">
                Orange Book {d.te_code}, same code as this product
              </span>
            </button>
          </li>
        ))}
      </ul>
      {items.length > shown.length && (
        <button type="button" className="btn mt-3" onClick={() => setAll(true)}>
          Show all {items.length}
        </button>
      )}
    </>
  );
}

export function DrugDrawer({ drug, drugs, onSelect, onClose }: {
  drug: Drug | null;
  drugs: Drug[];
  onSelect: (d: Drug) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const factories = useDataset("factories", drug !== null);
  const pnec = dataOf(useDataset("pnec_table", drug?.is_antibiotic === true).state);
  const meta = dataOf(useDataset("meta").state);
  const spl = useDataset("spl_evidence", drug !== null);
  const label = drug && splFor(dataOf(spl.state), drug.ndc);
  const asOf = expiryAsOf(meta?.generated_at);
  const linkSource = meta?.sources.find((s) => s.id === "propublica_rx_inspector");
  const { alternatives, supply } = useMemo(() => {
    const { equivalents } = indexesFor(drugs);
    return drug
      ? { alternatives: findAlternatives(drug, equivalents), supply: supplyStatus(drug, equivalents) }
      : { alternatives: [], supply: "not_comparable" as const };
  }, [drug, drugs]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (drug && !el.open) el.showModal();
    if (!drug && el.open) el.close();
    if (drug) el.scrollTop = 0;
  }, [drug]);

  return (
    <dialog
      ref={ref}
      className="drawer"
      aria-labelledby="drawer-title"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
    >
      {drug && (
        <div className="min-h-full">
          <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-line bg-surface px-4 py-4 sm:px-6">
            <div className="min-w-0">
              <h2 id="drawer-title" className="text-xl font-semibold first-letter:uppercase">
                {drug.generic_name}
              </h2>
              <p className="mt-0.5 text-sm text-ink-2">
                {[drug.strength, drug.dosage_form?.toLowerCase()].filter(Boolean).join(" ")}
              </p>
            </div>
            <button type="button" aria-label="Close" className="btn size-10 shrink-0 px-0" onClick={() => ref.current?.close()}>
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-8 px-4 py-6 sm:px-6">
            <section aria-label="Label and maker">
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                <div>
                  <p className="text-sm text-ink-2">The bottle says</p>
                  <p className="font-semibold">{drug.labeler}</p>
                </div>
                <ArrowRight className="size-5 text-ink-2" aria-hidden="true" />
                <div>
                  <p className="text-sm text-ink-2">FDA data links it to</p>
                  <p className="font-semibold">
                    {drug.factories[0] ? siteName(drug.factories[0]) : "No factory link found"}
                    {drug.factories.length > 1 && (
                      <span className="font-normal text-ink-2"> and {plural(drug.factories.length - 1, "other site")}</span>
                    )}
                  </p>
                  {drug.factories[0] && <p className="text-sm text-ink-2">{place(drug.factories[0])}</p>}
                </div>
              </div>
              <dl className="mt-4 border-t border-line pt-2">
                <Fact term="NDC">
                  <span className="font-mono text-[13px]">{drug.ndc}</span>
                </Fact>
                {drug.route && <Fact term="Route">{titleCase(drug.route)}</Fact>}
                {drug.brand_or_product_name && <Fact term="Product name">{drug.brand_or_product_name}</Fact>}
                {drug.anda && <Fact term="FDA application">{drug.anda}</Fact>}
                <Fact term="Orange Book code">{drug.te_code ?? (drug.orange_book_discontinued ? "None. Listed as discontinued" : "None found")}</Fact>
              </dl>
              <div className="mt-4 space-y-4 empty:hidden">
                <ExpiryNotice drug={drug} factories={dataOf(factories.state)} asOf={asOf} />
                <MixedNotice drug={drug} />
              </div>
            </section>

            <section>
              <h3 className="mb-3 text-lg font-semibold">Evidence audit matrix</h3>
              <EvidenceMatrix drug={drug} factories={dataOf(factories.state)} spl={dataOf(spl.state)} />
            </section>

            <section>
              <h3 className="text-lg font-semibold">Label declarations</h3>
              <p className="mt-1 mb-3 text-sm text-ink-2">
                Operations that the FDA label on DailyMed declares for this product. They are separate from the linked sites below.
              </p>
              {spl.state.status === "error" ? (
                <LoadError what="the label declarations" message={spl.state.message} onRetry={spl.retry} />
              ) : spl.state.status === "loading" ? (
                <div role="status">
                  <span className="sr-only">Loading label declarations</span>
                  <Skeleton className="h-24 w-full" />
                </div>
              ) : (
                <LabelDeclarations drug={drug} evidence={label} />
              )}
              <LotNote />
            </section>

            {drug.is_antibiotic && (
              <section>
                <h3 className="mb-3 text-lg font-semibold">Discharge targets (PNEC)</h3>
                <PnecTargets drug={drug} table={pnec} />
              </section>
            )}

            <section>
              <h3 className="text-lg font-semibold">
                {drug.factories.length === 1 ? "Linked factory" : `Linked factories (${drug.factories.length})`}
              </h3>
              <p className="mt-1 text-sm text-ink-2">
                Historical links between this product and FDA-registered sites, compiled by ProPublica. Certificates, company
                reporting and EPA records attach to these sites.
              </p>
              {factories.state.status === "error" && (
                <div className="mt-3">
                  <LoadError what="the factory evidence" message={factories.state.message} onRetry={factories.retry} />
                </div>
              )}
              {drug.factories.length === 0 ? (
                <p className="mt-2 text-sm text-ink-2">FDA label data does not connect this product to a registered facility.</p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {drug.factories.map((f) => (
                    <SitePanel
                      key={f.fei}
                      link={f}
                      factory={dataOf(factories.state)?.[f.fei] ?? null}
                      loading={factories.state.status === "loading"}
                      source={linkSource}
                      asOf={asOf}
                      apiDeclared={drug.factories.some(declaresApi)}
                      outsideScope={outsideBsiScope(drug, dataOf(factories.state))}
                    />
                  ))}
                </ul>
              )}
            </section>

            <section>
              <h3 className="text-lg font-semibold">{OPTIONS_LABEL}</h3>
              <p className="mt-1 mb-3 text-sm text-ink-2">{DOCUMENTATION_NOTE}</p>
              {alternatives.length > 0 ? (
                <>
                  <p className="mb-3 text-sm text-ink-2">
                    Same drug, form, strength, route and FDA equivalence code, linked only to more fully documented sites. A
                    certificate may not cover every product from a site.
                  </p>
                  <OverlapNote items={alternatives} />
                  <AlternativeList key={drug.ndc} items={alternatives} factories={dataOf(factories.state)} onSelect={onSelect} />
                </>
              ) : (
                <SupplySafeguard drug={drug} status={supply} />
              )}
              <p className="mt-4 rounded-md border border-line bg-canvas p-3 text-sm">{CLINICAL_NOTE}</p>
            </section>
          </div>
        </div>
      )}
    </dialog>
  );
}
