import { ChevronDown } from "lucide-react";
import { date, number, place, plural, siteName } from "@/lib/format";
import type { AndaLeads, EprtrAmount, EprtrArchive as Archive, FactoryMap } from "@/lib/types";
import { Fact, Source } from "./ui";

export const EPRTR_TITLE = "EEA E-PRTR historical archive (2007–2019)";
const METHOD: Record<string, string> = { M: "measured", C: "calculated", E: "estimated" };
const kg = (n: number) => `${n.toLocaleString("en-US", { maximumSignificantDigits: n < 100 ? 3 : 21, maximumFractionDigits: 1 })} kg`;

function Amounts({ title, rows, none }: { title: string; rows: EprtrAmount[]; none: string }) {
  if (rows.length === 0) {
    return (
      <Fact term={title}>
        <span className="text-ink-2">{none}</span>
      </Fact>
    );
  }
  return (
    <Fact term={title}>
      <ul className="space-y-0.5">
        {rows.map((r) => (
          <li key={`${r.pollutant}-${r.year}`}>
            {r.pollutant.replace(/\s*\(/, " (")}: <span className="font-medium whitespace-nowrap">{kg(r.quantity_kg)}</span>{" "}
            <span className="text-ink-2">
              in {r.year}
              {r.method && METHOD[r.method] && `, ${METHOD[r.method]}`}
            </span>
          </li>
        ))}
      </ul>
    </Fact>
  );
}

/** Old EU register figures for one site. The caveat comes first, because a kilogram figure beside an antibiotic invites the wrong reading. */
export function EprtrArchive({ archive: a }: { archive: Archive | null | undefined }) {
  if (!a) return null;
  const none = "Nothing above the register’s reporting threshold. That is not a zero.";
  return (
    <section aria-label={EPRTR_TITLE}>
      <h5 className="text-sm font-semibold">{EPRTR_TITLE}</h5>
      <p className="mt-1 text-sm font-medium">{a.caveat}</p>
      <dl className="mt-1">
        <Amounts title="Released to water" rows={a.water_releases} none={none} />
        <Amounts title="Sent off site in wastewater" rows={a.wastewater_transfers} none={none} />
        <Fact term="Years on file">
          {a.first_reporting_year} to {a.latest_reporting_year}
          <span className="block text-[13px] text-ink-2">Each figure is the latest one reported for that pollutant.</span>
        </Fact>
        <Fact term="Register name">{a.facility_name}</Fact>
      </dl>
      {a.site_note && <p className="mt-1 text-sm">{a.site_note}</p>}
      <p className="mt-1 text-sm">
        <Source href={a.archive_url}>Archived EEA data file</Source>
        {a.portal_url && (
          <>
            , <Source href={a.portal_url}>EEA portal page for this facility</Source>
          </>
        )}
        {a.retrieved_at && <span className="text-ink-2">, checked {date(a.retrieved_at)}</span>}
      </p>
    </section>
  );
}

export const LEAD_TITLE = "Same-application lead — not a direct NDC site link";
export const MULTI_SITE_WARNING = "This application names more than one finished-dose site, so this product’s site is unknown.";

/** Where another label under the same FDA application says it is made. Shown only where nothing links the product itself. */
export function AndaLead({ leads, factories, reliability }: {
  leads: AndaLeads | null | undefined;
  factories: FactoryMap | null;
  /** How often such leads were wrong in the build's own test. */
  reliability?: string | null;
}) {
  if (!leads || leads.feis.length === 0) return null;
  return (
    <section aria-label="Same-application lead" className="mt-3 rounded-card border border-dashed border-line-strong p-4 text-sm">
      <h4 className="font-semibold">{LEAD_TITLE}</h4>
      <p className="mt-1">
        Another labeler’s product under the same FDA application ({leads.application_number}) declares {leads.feis.length === 1 ? "this finished-dose site" : "these finished-dose sites"}:
      </p>
      <ul className="mt-1.5 space-y-1">
        {leads.feis.map((fei) => {
          const f = factories?.[fei];
          return (
            <li key={fei}>
              <span className="font-medium">{f ? siteName(f) : "FDA-registered facility"}</span>
              {f && `, ${place(f)}`} <span className="font-mono text-xs text-ink-2">FEI {fei}</span>
            </li>
          );
        })}
      </ul>
      {leads.multi_site && <p className="mt-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 font-medium text-amber-950">{MULTI_SITE_WARNING}</p>}
      <p className="mt-2 text-ink-2">Use it to ask the labeler a better question. We attach no certificate, tier, EPA record or order from it, and it counts in no total.</p>
      <details className="group mt-1">
        <summary className="inline-flex min-h-9 items-center gap-1.5 font-medium underline decoration-zinc-400 underline-offset-[3px] hover:decoration-ink">
          Where the lead comes from
          <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <p>
          {plural(leads.donor_ndcs.length, "product")} under this application {leads.donor_ndcs.length === 1 ? "names" : "name"} the {leads.feis.length === 1 ? "site" : `${number(leads.feis.length)} sites`} on the label:{" "}
          <span className="font-mono text-xs">{leads.donor_ndcs.join(", ")}</span>
        </p>
        {reliability && <p className="mt-1 text-ink-2">{reliability}</p>}
      </details>
    </section>
  );
}
