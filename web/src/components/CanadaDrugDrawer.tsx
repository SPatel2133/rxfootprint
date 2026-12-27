"use client";

import Link from "next/link";
import { ShieldAlert, TriangleAlert, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useCanadaDataset } from "@/lib/canada/data";
import { ownerOf, REQUEST_REFERENCES } from "@/lib/canada/letter";
import { isSoleOwner, NOT_LISTED_LABEL, SOLE_OWNER_LABEL, SOLE_OWNER_NOTE } from "@/lib/canada/owners";
import {
  brandName, canadaPnecs, CRITICAL_NOTE, formText, ingredientList, ingredientName, OWNER_NOTE, ownerAddress, ownerName, routeText, strengthList, strengthOf, TRANSPARENCY_HEADLINE, withoutPnec,
} from "@/lib/canada/product";
import type { CanadaDrugRecord, CanadaMeta, CorporateContext, Lang, LiteraturePnec } from "@/lib/canada/types";
import { dataOf, useDataset } from "@/lib/data";
import { date, isoDay, number, titleCase } from "@/lib/format";
import { useDrawerFocus } from "@/lib/useDrawerFocus";
import { CHANNEL_INFO } from "@/lib/leaderboard";
import { CanadaLetter } from "./CanadaLetter";
import { PnecSection } from "./Evidence";
import { Term } from "./Term";
import { CLINICAL_NOTE, Fact, LoadError, Skeleton, Source } from "./ui";

export function CriticalBadge() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-card border border-amber-300 bg-amber-50 px-2 py-0.5 text-[13px] leading-5 font-medium text-amber-950">
      <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
      Critical / Vulnerable list
    </span>
  );
}

export function SoleOwnerBadge() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-card border border-amber-300 bg-amber-50 px-2 py-0.5 text-[13px] leading-5 font-medium text-amber-950">
      <ShieldAlert className="size-3.5 shrink-0" aria-hidden="true" />
      {SOLE_OWNER_LABEL}
    </span>
  );
}

/** Both facts together. "Not on the list" alone reads as "safe to disrupt", which nobody has said. */
export function SupplyStatusBadges({ drug: d }: { drug: CanadaDrugRecord }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {d.critical_vulnerable ? <CriticalBadge /> : <span className="text-[13px] text-ink-2">{NOT_LISTED_LABEL}</span>}
      {isSoleOwner(d) && <SoleOwnerBadge />}
    </span>
  );
}

/** The same words for every DIN, because the gap is in the public system and says nothing about one supplier. */
export function DisclosureBanner() {
  return (
    <section aria-label="What Canada publishes" className="rounded-card border border-ink bg-canvas p-4 text-sm">
      <p className="text-lg leading-snug font-semibold">{TRANSPARENCY_HEADLINE}</p>
      <p className="mt-2">
        This is true of every DIN from every company. It is a gap in the Canadian system, not a failing of this supplier.
      </p>
      <p className="mt-2 text-ink-2">
        Health Canada’s confidential product file holds the factory names, and so do the <Source href={REQUEST_REFERENCES.del.en}>foreign building annexes</Source> of Drug
        Establishment Licences. Health Canada does not publish them for a DIN. Its public database and Product Monographs identify only the DIN owner, the firm that holds
        the authorization or imports the drug.
      </p>
      <p className="mt-1.5 text-[13px] text-ink-2">
        To ask for that file by name: <Source href={REQUEST_REFERENCES.cpid.en}>CPID sections 2.3.S.2.1 &amp; 2.3.P.3.1</Source>, for the active ingredient (API) and the finished dose.
      </p>
    </section>
  );
}

export const CORPORATE_TITLE = "Corporate-level reporting (does not identify this DIN’s factory)";

/** What the owner's group reports as a company. Dashed and apart from the Health Canada record, because it is not evidence for the DIN. */
export function CorporateReporting({ context: c }: { context: CorporateContext | null | undefined }) {
  if (!c) return null;
  const channel = CHANNEL_INFO[c.reporting_channel];
  return (
    <section aria-label="Corporate-level reporting" className="rounded-card border border-dashed border-line-strong p-4 text-sm">
      <h3 className="font-semibold">{CORPORATE_TITLE}</h3>
      <dl className="mt-2">
        <Fact term="Company">{c.company_name}</Fact>
        <Fact term="Reporting">
          <span className="font-medium">{channel.label}</span>
          <span className="block text-ink-2">{channel.meaning}</span>
        </Fact>
      </dl>
      <p className="mt-2 text-ink-2">We matched the DIN owner’s name to this company. {c.note}</p>
      <p className="mt-1">
        <Link href="/leaderboard" className="link inline-flex min-h-8 items-center font-medium">
          Compare how open companies are
        </Link>
      </p>
    </section>
  );
}

export const LITERATURE_TITLE = "Research value, not a WHO or AMRIA target";

/** A published value for an ingredient neither framework lists. It never enters the framework tables or the scale above them. */
export function LiteratureTarget({ pnec: p }: { pnec: LiteraturePnec | null | undefined }) {
  if (!p) return null;
  return (
    <section aria-label="Research value" className="mt-4 rounded-card border border-dashed border-line-strong p-4 text-sm">
      <h4 className="font-semibold">{LITERATURE_TITLE}</h4>
      <p className="mt-1 text-base font-semibold">
        <span className="inline-block first-letter:uppercase">{p.ingredient}</span>: {number(p.pnec_res_ng_l)} ng/L <span className="font-normal text-ink-2">for resistance</span>
      </p>
      {p.uncertainty === "high" ? (
        <p className="mt-2 rounded-card border border-amber-300 bg-amber-50 p-2.5 font-medium text-amber-950">{p.uncertainty_note}</p>
      ) : (
        <p className="mt-1 text-ink-2">{p.uncertainty_note}</p>
      )}
      <p className="mt-2">{p.method_note}</p>
      <p className="mt-1 text-ink-2">
        <Source href={p.source_url}>{p.source}</Source>, CC BY 4.0. A target from published data, not a measurement from any factory.
      </p>
    </section>
  );
}

/** Kept apart from the dialog, so a test can render it. */
export function CanadaDrugDetails({ drug: d, meta }: { drug: CanadaDrugRecord; meta: CanadaMeta | null }) {
  const pnec = useDataset("pnec_table");
  const [lang, setLang] = useState<Lang>("en");
  const supplier = useMemo(() => ownerOf(d), [d]);
  const options = useMemo(() => ({ lang, organization: "", contact: "", date: isoDay(), replyBy: isoDay(30) }), [lang]);
  const targets = canadaPnecs(d, dataOf(pnec.state));
  const missing = withoutPnec(d);

  return (
    <div className="space-y-8 px-4 py-6 sm:px-6">
      <DisclosureBanner />

      {d.critical_vulnerable && (
        <section aria-label="Continuity of supply" className="rounded-card border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="flex items-center gap-2 font-semibold">
            <TriangleAlert className="size-4 shrink-0" aria-hidden="true" /> Critical and Vulnerable Drug List
          </p>
          <p className="mt-1">{CRITICAL_NOTE}</p>
          <p className="mt-1">
            Health Canada lists ingredients and routes, not DINs. We matched this one by both.
            {meta && (
              <>
                {" "}
                <Source href={meta.critical_list_source_url}>List checked {date(meta.critical_list_checked_at)}</Source>.
              </>
            )}
          </p>
        </section>
      )}

      {isSoleOwner(d) && (
        <section aria-label="Sole DIN owner" className="rounded-card border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="flex items-center gap-2 font-semibold">
            <ShieldAlert className="size-4 shrink-0" aria-hidden="true" /> {SOLE_OWNER_LABEL}
          </p>
          <p className="mt-1">{SOLE_OWNER_NOTE}</p>
        </section>
      )}

      <section aria-label="Health Canada record">
        <h3 className="text-xl font-serif font-normal">Health Canada record</h3>
        <dl className="mt-2 border-t border-line pt-2">
          <Fact term="DIN">
            <span className="font-mono text-[13px]">{d.din}</span>
          </Fact>
          <Fact term="Brand name">{brandName(d)}</Fact>
          <Fact term="DIN owner">
            <span className="font-medium">{ownerName(d)}</span>
            {ownerAddress(d) && <span className="block">{ownerAddress(d)}</span>}
            <span className="block text-[13px] text-ink-2">{OWNER_NOTE}.</span>
          </Fact>
          <Fact term={d.ingredients.length === 1 ? "Active ingredient" : "Active ingredients"}>
            <ul>
              {d.ingredients.map((i, n) => (
                <li key={n}>
                  <span className="inline-block first-letter:uppercase">{ingredientName(i.name)}</span> {strengthOf(i)}
                </li>
              ))}
            </ul>
          </Fact>
          <Fact term="Dosage form">{titleCase(d.dosage_form) || "Not listed"}</Fact>
          <Fact term="Route">{titleCase(d.route) || "Not listed"}</Fact>
          <Fact term="ATC code">{d.atc_code ? `${d.atc_code}${d.atc_name ? `, ${d.atc_name.toLowerCase()}` : ""}${d.is_systemic_j01 ? " (systemic antibacterial)" : ""}` : "Not listed"}</Fact>
          <Fact term="Schedule">{d.schedule || "Not listed"}</Fact>
          <Fact term="Critical and Vulnerable">
            <SupplyStatusBadges drug={d} />
            {!d.critical_vulnerable && <span className="mt-0.5 block text-[13px] text-ink-2">That is not a finding that supply is secure.</span>}
          </Fact>
          <Fact term="Factory">Not public in Canada</Fact>
          <Fact term="Source">
            <Source href={d.dpd_url}>Health Canada Drug Product Database, DIN {d.din}</Source>
            {meta && <span className="block text-[13px] text-ink-2">Extract of {date(meta.dpd_extract_date)}</span>}
          </Fact>
        </dl>
      </section>

      <section>
        <h3 className="mb-3 text-xl font-serif font-normal">
          Discharge targets (<Term id="pnec">PNEC</Term>)
        </h3>
        {pnec.state.status === "loading" && <Skeleton className="h-40 w-full" />}
        {pnec.state.status === "error" && <LoadError what="the discharge targets" message={pnec.state.message} onRetry={pnec.retry} />}
        {pnec.state.status === "ready" && (
          <>
            {targets.length > 0 && <PnecSection items={targets} table={dataOf(pnec.state)} />}
            {missing.length > 0 && (
              <p className="mt-3 text-sm text-ink-2">
                No WHO 2024 or AMRIA 2026 target for {missing.join(", ")} in our table.
              </p>
            )}
            <LiteratureTarget pnec={d.literature_pnec} />
          </>
        )}
      </section>

      <CorporateReporting context={d.corporate_context} />

      <section>
        <h3 className="text-xl font-serif font-normal">Ask the DIN owner</h3>
        <p className="mt-1 mb-3 text-sm text-ink-2">
          A request to {ownerName(d)} for the sites, licence entries and effluent evidence behind this DIN. Fill in the bracketed parts before you send it.
        </p>
        <CanadaLetter supplier={supplier} options={options} onLang={setLang} compact />
        <p className="mt-4 rounded-card border border-line bg-canvas p-3 text-sm">{CLINICAL_NOTE}</p>
      </section>
    </div>
  );
}

export function CanadaDrugDrawer({ drug, onClose }: { drug: CanadaDrugRecord | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const meta = dataOf(useCanadaDataset("meta").state);

  const title = useRef<HTMLHeadingElement>(null);
  useDrawerFocus(ref, title, drug, drug && `[data-din="${CSS.escape(drug.din)}"]`, "#din-q");

  return (
    <dialog
      ref={ref}
      className="drawer"
      aria-label={drug ? `${brandName(drug)}, DIN ${drug.din}` : undefined}
      // This event also follows a close that came from the page itself, and can arrive after the drawer has opened again.
      onClose={() => drug && !ref.current?.open && onClose()}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
    >
      {drug && (
        <div className="min-h-full">
          <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-line bg-surface px-4 py-4 sm:px-6">
            <div className="min-w-0">
              <h2 ref={title} id="din-drawer-title" tabIndex={-1} className="text-[26px] break-words outline-none">{brandName(drug)}</h2>
              <p className="mt-0.5 text-sm text-ink-2">
                <span className="inline-block first-letter:uppercase">{ingredientList(drug)}</span> {strengthList(drug)}, {formText(drug)}, {routeText(drug)}
              </p>
            </div>
            <button type="button" aria-label="Close" className="btn size-10 shrink-0 px-0" onClick={() => ref.current?.close()}>
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          <CanadaDrugDetails key={drug.din} drug={drug} meta={meta} />
        </div>
      )}
    </dialog>
  );
}
