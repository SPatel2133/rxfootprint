import { CalendarClock, Check, ChevronDown, CircleDashed, CircleHelp, CircleSlash, ClipboardCheck, Flag, Layers } from "lucide-react";
import {
  CERTIFIED_SITE, changeChecks, optionsOverlap, OVERLAP_NOTICE, overlapSummary, sharedApplicationText, supplyReason,
  type Alternative, type EquivalenceIndex, type SupplyStatus,
} from "@/lib/alternatives";
import { isFdaOnly, type Mode } from "@/lib/buildMode";
import { useBuildMode } from "@/lib/data";
import {
  certificateForms, certificateLifecycle, certificatesFor, certificatesOf, certificateStandard, evidenceMatrix, expiryLabel, expiryWarnings, governingTarget, logPosition, mixedEvidence, mixedLabel,
  PLAIN_EVIDENCE_LABEL, PNEC_SCALE, pnecScale, pageStatusLabel, STAGE_LABEL, targetMeaning, type PnecScale,
} from "@/lib/evidence";
import { EVERYDAY_OVERSIGHT_NOTE } from "@/lib/everydayContext";
import { date, number, plural, siteName } from "@/lib/format";
import { AMRIA_PNEC_URL, frameworksDiverge, ingredientPnecs, ngl, pnecNotes, strictest, WHO_GUIDANCE_URL } from "@/lib/pnec";
import type { BsiCertificate, Drug, EvidenceStatus, Factory, FactoryLink, FactoryMap, IngredientPnec, LifecycleStatus, Meta, Pnec, SplMap } from "@/lib/types";
import { SiteLink } from "./SiteLink";
import { Source } from "./ui";

const STATUS_STYLE: Record<EvidenceStatus, { icon: typeof Check; style: string }> = {
  documented: { icon: Check, style: "text-ink" },
  partially_documented: { icon: CircleDashed, style: "text-ink" },
  unresolved: { icon: CircleHelp, style: "text-ink-2" },
  compliance_flag: { icon: Flag, style: "text-rose-800" },
};

export function EvidenceMatrix({ drug, factories, spl, buildMode }: { drug: Drug; factories: FactoryMap | null; spl?: SplMap | null; buildMode?: Mode }) {
  const rows = evidenceMatrix(drug, factories, { spl, buildMode });
  const applicable = rows.filter((r) => !r.notApplicable);
  const notApplicable = rows.filter((r) => r.notApplicable);
  return (
    <div>
      <dl className="card divide-y divide-line">
        {applicable.map((row) => {
          const { key, status, detail, unchecked, notFetched } = row;
          const { icon: Icon, style } = unchecked
            ? { icon: CircleSlash, style: "text-ink-2" }
            : notFetched && status === "unresolved"
              ? { icon: CircleHelp, style: "text-ink-2" }
              : STATUS_STYLE[status];
          return (
            <div key={key} className="grid gap-x-4 gap-y-0.5 px-4 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_172px]">
              <dt className="font-medium">{PLAIN_EVIDENCE_LABEL[key]}</dt>
              <dd className={`flex items-center gap-1.5 font-medium ${style}`}>
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                {pageStatusLabel(row)}
              </dd>
              <dd className="text-ink-2 sm:col-span-2">{detail}</dd>
            </div>
          );
        })}
        {notApplicable.length > 0 && (
          <div className="grid gap-x-4 gap-y-0.5 bg-canvas/60 px-4 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_172px]">
            <dt className="font-medium text-ink-2">Antibiotic-only standards (BSI certification, AMR Benchmark)</dt>
            <dd className="flex items-center gap-1.5 font-medium text-ink-2">
              <CircleSlash className="size-4 shrink-0" aria-hidden="true" />
              Does not apply
            </dd>
            <dd className="text-ink-2 sm:col-span-2">{EVERYDAY_OVERSIGHT_NOTE}</dd>
          </div>
        )}
      </dl>
      <p className="mt-2 text-[13px] text-ink-2">
        {drug.is_antibiotic ? (
          <>
            Adapted from the example audit checklist in <Source href={WHO_GUIDANCE_URL}>WHO 2024, Annex 6, Table A6.1</Source>.
            It shows what public records say about this product. It is not an audit.
          </>
        ) : (
          "Shows what public records say about this everyday prescription product across the 3 applicable questions. It is not an audit."
        )}
      </p>
    </div>
  );
}

/** Short form for list rows: how many sites, and what sets them apart. */
export function MixedTag({ drug }: { drug: Drug }) {
  const label = mixedLabel(drug, useBuildMode());
  return label && <span className="mt-1 block text-[13px] font-medium text-amber-900">{label}</span>;
}

export function MixedNotice({ drug }: { drug: Drug }) {
  const mode = useBuildMode();
  const reasons = mixedEvidence(drug, mode);
  if (reasons.length === 0) return null;
  return (
    <div className="rounded-card border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="font-semibold">{mixedLabel(drug, mode)}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      {drug.factories.length > 1 && <p className="mt-1.5">The headline badge shows only the best documented site. The label does not say which site made a given bottle.</p>}
    </div>
  );
}

export function PnecTargets({ drug, table, buildMode }: { drug: Drug; table: Pnec[] | null; buildMode?: Mode }) {
  if (isFdaOnly(buildMode)) {
    return (
      <p className="text-sm text-ink-2">
        This FDA-only build does not load discharge targets, so none is shown. <Source href={WHO_GUIDANCE_URL}>WHO Annex 1</Source> and{" "}
        <Source href={AMRIA_PNEC_URL}>AMRIA Table 1</Source> publish them.
      </p>
    );
  }
  const items = ingredientPnecs(drug, table);
  if (items.length === 0) return <p className="text-sm text-ink-2">We have no WHO or AMR Industry Alliance target for this antibiotic.</p>;
  return <PnecSection items={items} table={table} />;
}

const share = (at: number) => `${(at * 100).toFixed(1)}%`;

/** Where one target sits among all of them. Drawn in ink alone, because a low target is not a bad mark and a high one is not a good one. */
function PnecStrip({ name, value, scale }: { name: string; value: number; scale: PnecScale }) {
  const at = logPosition(value, scale);
  return (
    <figure className="mt-3">
      <div
        role="img"
        aria-label={`On a log scale of the ${scale.count} antibiotics in our table, from ${ngl(scale.min)} to ${ngl(scale.max)}, the target for ${name} is ${ngl(value)}. The median is ${ngl(scale.median)}.`}
        className="relative h-6"
      >
        <span className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-card bg-line" />
        <span className="absolute top-1/2 h-3 w-px -translate-y-1/2 bg-ink-2" style={{ left: share(logPosition(scale.median, scale)) }} />
        <span className="absolute top-1/2 size-3.5 -translate-1/2 rounded-full border-2 border-surface bg-ink" style={{ left: share(at) }} />
      </div>
      <figcaption className="text-[13px] text-ink-2">
        <span className="flex justify-between gap-3" aria-hidden="true">
          <span>{ngl(scale.min)}</span>
          <span>{ngl(scale.max)}</span>
        </span>
        The dot is {name}. The scale is logarithmic and holds the strictest target of each of {scale.count} antibiotics. The line marks the median, {ngl(scale.median)}.
      </figcaption>
    </figure>
  );
}

/** The target in one plain sentence first, then its place among the others. The two frameworks wait behind a toggle. */
export function PnecSection({ items, table }: { items: IngredientPnec[]; table: Pnec[] | null }) {
  const scale = table ? pnecScale(table) : PNEC_SCALE;
  const targets = items.flatMap((p) => {
    const target = governingTarget(p);
    return target ? [{ name: p.ingredient, ...target }] : [];
  });
  const unlisted = items.filter((p) => strictest(p) === null).map((p) => p.ingredient);
  return (
    <div className="space-y-4 text-sm">
      {targets.map(({ name, value, endpoint }) => (
        <div key={name}>
          <p className="text-base font-semibold">
            Target level in water: {number(value)} ng/L.
            {items.length > 1 && <span className="font-normal text-ink-2"> For {name}</span>}
          </p>
          <p className="mt-1">{targetMeaning(endpoint)}</p>
          <PnecStrip name={name} value={value} scale={scale} />
        </div>
      ))}
      {unlisted.length > 0 && <p className="text-ink-2">Neither WHO nor the AMR Industry Alliance lists a target for {unlisted.join(", ")}.</p>}
      {targets.length > 0 && (
        <>
          <p className="text-[13px] text-ink-2">
            1 ng/L is about one drop in 20 Olympic swimming pools, if a drop is 0.05 mL and each pool holds 2.5 million litres.
          </p>
          <details className="group">
            <summary className="inline-flex min-h-9 items-center gap-1.5 font-medium underline decoration-line-strong underline-offset-[3px] hover:decoration-ink">
              Compare frameworks
              <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            {items.some(frameworksDiverge) && <p className="mb-2 text-ink-2">WHO and the AMR Industry Alliance publish different values here. The target above is the strictest.</p>}
            <div className="mt-1">
              <PnecTables items={items.filter((p) => strictest(p) !== null)} />
            </div>
          </details>
        </>
      )}
    </div>
  );
}

/** Both frameworks side by side, one table per ingredient. */
function PnecTables({ items }: { items: IngredientPnec[] }) {
  return (
    <div className="space-y-3">
      {items.map((p) => {
        const min = strictest(p);
        const cell = (n: number | null) => (
          <td className={`px-3 py-2 text-right whitespace-nowrap ${n === null ? "text-ink-2" : n === min ? "font-semibold" : ""}`}>{ngl(n)}</td>
        );
        const notes = pnecNotes(p);
        return (
          <div key={p.ingredient} className="card overflow-hidden text-sm">
            <table className="w-full">
              <caption className="border-b border-line px-3 py-2 text-left font-medium first-letter:uppercase">{p.ingredient}</caption>
              <thead className="bg-canvas text-[13px] text-ink-2">
                <tr>
                  <th className="px-3 py-1.5 text-left font-normal">Framework</th>
                  <th className="px-3 py-1.5 text-right font-normal">Resistance</th>
                  <th className="px-3 py-1.5 text-right font-normal">Ecology</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                <tr>
                  <th scope="row" className="px-3 py-2 text-left font-normal">
                    WHO 2024 <span className="block text-[13px] text-ink-2">PNEC_res, PNEC_eco</span>
                  </th>
                  {cell(p.who_pnec_res_ng_l)}
                  {cell(p.who_pnec_eco_ng_l)}
                </tr>
                <tr>
                  <th scope="row" className="px-3 py-2 text-left font-normal">
                    AMRIA 2026 <span className="block text-[13px] text-ink-2">PNEC-MIC, PNEC-ENV</span>
                  </th>
                  {cell(p.amria_pnec_mic_ng_l)}
                  {cell(p.amria_pnec_env_ng_l)}
                </tr>
              </tbody>
            </table>
            {notes.length > 0 && (
              <ul className="space-y-0.5 border-t border-amber-300 bg-amber-50 px-3 py-2 text-amber-950">
                {notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
      <p className="text-[13px] text-ink-2">
        Predicted no-effect concentrations in water. Bold marks the strictest. These are targets, not measurements from any
        factory. <Source href={WHO_GUIDANCE_URL}>WHO Annex 1</Source>, <Source href={AMRIA_PNEC_URL}>AMRIA Table 1</Source>.
      </p>
    </div>
  );
}

export function ExpiryBadge({ status, label }: { status: LifecycleStatus; label: string }) {
  const style = status === "expired" ? "border-rose-300 bg-rose-50 text-rose-900" : "border-amber-300 bg-amber-50 text-amber-950";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-card border px-2 py-0.5 text-[13px] leading-5 font-medium ${style}`}>
      <CalendarClock className="size-3.5 shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}

/** Certificates behind this product that have expired or soon will. `asOf` is an ISO date. */
export function ExpiryNotice({ drug, factories, asOf }: { drug: Drug; factories: FactoryMap | null; asOf: string }) {
  const warnings = expiryWarnings(drug, factories, asOf);
  if (warnings.length === 0) return null;
  return (
    <ul aria-label="Certificates that need a renewal check" className="space-y-2.5 text-sm">
      {warnings.map(({ certificate: c, site, status, label, coversDrug }) => (
        <li key={`${c.number}-${site.fei}`}>
          <ExpiryBadge status={status} label={label} />
          <p className="mt-1 text-ink-2">
            BSI certificate <span className="font-medium text-ink">{c.number}</span> at {siteName(site)}.
            {!coversDrug && " It names other drugs, not this one."}
          </p>
        </li>
      ))}
    </ul>
  );
}

function CertificateList({ items, asOf }: { items: BsiCertificate[]; asOf: string }) {
  return (
    <ul className="mt-2 space-y-3 text-sm">
      {items.map((c) => {
        const label = expiryLabel(c, asOf);
        const lifecycle = certificateLifecycle(c, asOf);
        return (
          <li key={c.number}>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 font-medium">
              <Source href={c.source_url}>{c.number}</Source>
              {label && <ExpiryBadge status={lifecycle!.status} label={label} />}
            </p>
            <p>{c.scope}</p>
            {c.certified_products_note && <p className="text-ink-2">{c.certified_products_note}</p>}
            <p className="text-ink-2">Stage covered: {c.certified_stage ? STAGE_LABEL[c.certified_stage] : "not recorded"}</p>
            {c.stage_note && <p className="text-ink-2">{c.stage_note}</p>}
            {certificateForms(c) && <p className="text-ink-2">Dosage form scope: {certificateForms(c)}</p>}
            {(c.effective_date || c.valid_until) && (
              <p className="text-ink-2">
                {[c.effective_date && `Effective ${date(c.effective_date)}`, c.valid_until && `valid until ${date(c.valid_until)}`].filter(Boolean).join(", ")}
                {lifecycle?.status === "expiring_soon" && lifecycle.days !== null && ` (${plural(lifecycle.days, "day")} left)`}
              </p>
            )}
            {c.address_ambiguity_note && <p className="mt-1 font-medium text-amber-900">{c.address_ambiguity_note}</p>}
            <p className="mt-1 font-medium">{certificateStandard(c)}.</p>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * What each BSI certificate at a site covers, and what it is not. With a product,
 * the certificates that name its drug come first and the rest wait behind a
 * toggle, so that a site with sixteen does not bury the one that matters.
 */
export function CertificateScope({ drug, link, factory, asOf }: { drug?: Drug; link: FactoryLink; factory: Factory | null; asOf: string }) {
  const { naming, other } = drug ? certificatesFor(drug, factory) : { naming: certificatesOf(factory), other: [] };
  if (naming.length + other.length === 0) {
    return link.bsi_scope_detail ? <p className="mt-3 text-sm">{link.bsi_scope_detail}</p> : null;
  }
  const one = naming.length === 1;
  const renewals = other.filter((c) => expiryLabel(c, asOf)).length;
  return (
    <div className="mt-4 border-t border-line pt-3">
      <h5 className="text-sm font-semibold">
        {naming.length === 0 ? "BSI certificates" : `BSI certificate${one ? "" : "s"} ${drug ? (one ? "that names this drug" : "that name this drug") : "at this site"}`}
      </h5>
      {naming.length > 0 ? <CertificateList items={naming} asOf={asOf} /> : <p className="mt-1 text-sm">No certificate at this site names this drug.</p>}
      {other.length > 0 && (
        <details className="group mt-2 text-sm">
          <summary className="inline-flex min-h-9 items-center gap-1.5 text-left font-medium underline decoration-line-strong underline-offset-[3px] hover:decoration-ink">
            Show {plural(other.length, "other certificate")} at this site
            <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <p className="text-ink-2">
            {other.length === 1 ? "It names" : "They name"} other drugs, not this one.
            {renewals > 0 && ` ${renewals} of them ${renewals === 1 ? "needs" : "need"} a renewal check.`}
          </p>
          <CertificateList items={other} asOf={asOf} />
        </details>
      )}
    </div>
  );
}

/** Counts behind a set of options, and a notice when they all rest on one application or one site. */
export function OverlapNote({ items }: { items: Alternative[] }) {
  if (items.length === 0) return null;
  const overlap = optionsOverlap(items);
  return (
    <div className="mb-3 text-sm">
      <p className="font-medium">{overlapSummary(overlap)}.</p>
      {overlap.concentrated && <p className="mt-2 rounded-card border border-line-strong bg-canvas p-3">{OVERLAP_NOTICE}</p>}
    </div>
  );
}

/** Several labels on one application look like a choice of suppliers in a shortage, and are not. */
export function SharedApplicationBadge({ drug, index }: { drug: Drug; index: EquivalenceIndex | null }) {
  const text = sharedApplicationText(drug, index);
  if (text === null) return null;
  return (
    <span className="inline-flex items-start gap-1.5 rounded-card border border-amber-300 bg-amber-50 px-2 py-0.5 text-[13px] leading-5 font-medium text-amber-950">
      <Layers className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      {text}
    </span>
  );
}

const SUPPLY_NOTE =
  "An empty list of more-documented options does not establish sole sourcing. Verify availability, shortages and continuity of supply before procurement changes (WHO §6).";
const CLINICAL_NOTICE = "Consult a clinician or pharmacist before switching or stopping medication. Check route, release and FDA equivalence.";

/** What to check before any change. It belongs beside every list of options, and where there are none too. */
export function ChangeChecks({ drug, meta }: { drug: Drug; meta: Pick<Meta, "supply_note" | "clinical_notice"> | null }) {
  return (
    <section aria-label="Check before any change" className="rounded-card border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="flex items-center gap-2 font-semibold">
        <ClipboardCheck className="size-4 shrink-0" aria-hidden="true" /> Check before any change
      </p>
      <ul className="mt-1.5 list-disc space-y-1 pl-5">
        {changeChecks(drug).map((c) => (
          <li key={c}>{c}</li>
        ))}
        <li>{meta?.supply_note?.trim() || SUPPLY_NOTE}</li>
        <li>{meta?.clinical_notice?.trim() || CLINICAL_NOTICE}</li>
      </ul>
      <p className="mt-1.5">
        <Source href="https://www.accessdata.fda.gov/scripts/drugshortages/">FDA drug shortages</Source>,{" "}
        <Source href="https://www.ashp.org/drug-shortages/current-shortages">ASHP drug shortages</Source>
      </p>
    </section>
  );
}

/** The page's words for PRESERVE_SUPPLY, which letters, reports and the brief keep. */
export const NO_CHANGE = "No change suggested; ask at renewal";

export function SupplySafeguard({ drug, status, index = null }: { drug: Drug; status: SupplyStatus; index?: EquivalenceIndex | null }) {
  const reason = supplyReason(drug, status, useBuildMode(), index);
  if (reason === null) return null;
  if (status === "certified_site") {
    return (
      <div className="card p-4 text-sm">
        <p className="font-semibold">{CERTIFIED_SITE}</p>
        <p className="mt-1 text-ink-2">{reason}</p>
      </div>
    );
  }
  return (
    <div className="card border-l-4 border-l-ink p-4 text-sm">
      <p className="font-semibold">{NO_CHANGE}</p>
      <p className="mt-1 text-ink-2">{reason}</p>
      <p className="mt-2 text-ink-2">
        Do not drop or restrict this product over missing wastewater evidence. Ask for the evidence at contract renewal, or
        through your group purchasing organization. Reuse of this data has{" "}
        <SiteLink href="/hotspots#reuse" className="link">
          licensing terms
        </SiteLink>
        , and some sources allow noncommercial use only.{" "}
        <Source href={WHO_GUIDANCE_URL}>WHO 2024, Section 6</Source> tells buyers to weigh whether new criteria could
        disturb supply or raise prices.
      </p>
    </div>
  );
}
