import { Check, CircleDashed, CircleHelp, Flag } from "lucide-react";
import { CERTIFIED_SITE, PRESERVE_SUPPLY, supplyReason, type SupplyStatus } from "@/lib/alternatives";
import { certificatesOf, certificateStandard, evidenceMatrix, mixedEvidence, STAGE_LABEL, STATUS_LABEL } from "@/lib/evidence";
import { AMRIA_PNEC_URL, ingredientPnecs, ngl, pnecNotes, strictest, WHO_GUIDANCE_URL } from "@/lib/pnec";
import type { Drug, EvidenceStatus, Factory, FactoryLink, FactoryMap, Pnec } from "@/lib/types";
import { Source } from "./ui";

const STATUS_STYLE: Record<EvidenceStatus, { icon: typeof Check; style: string }> = {
  documented: { icon: Check, style: "text-ink" },
  partially_documented: { icon: CircleDashed, style: "text-ink" },
  unresolved: { icon: CircleHelp, style: "text-ink-2" },
  compliance_flag: { icon: Flag, style: "text-rose-800" },
};

export function EvidenceMatrix({ drug, factories }: { drug: Drug; factories: FactoryMap | null }) {
  return (
    <div>
      <dl className="card divide-y divide-line">
        {evidenceMatrix(drug, factories).map(({ key, label, status, detail }) => {
          const { icon: Icon, style } = STATUS_STYLE[status];
          return (
            <div key={key} className="grid gap-x-4 gap-y-0.5 px-4 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_172px]">
              <dt className="font-medium">{label}</dt>
              <dd className={`flex items-center gap-1.5 font-medium ${style}`}>
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                {STATUS_LABEL[status]}
              </dd>
              <dd className="text-ink-2 sm:col-span-2">{detail}</dd>
            </div>
          );
        })}
      </dl>
      <p className="mt-2 text-[13px] text-ink-2">
        Adapted from the example audit checklist in <Source href={WHO_GUIDANCE_URL}>WHO 2024, Annex 6, Table A6.1</Source>.
        It shows what public records say about this product. It is not an audit.
      </p>
    </div>
  );
}

/** Short form for list rows. */
export function MixedTag({ drug }: { drug: Drug }) {
  if (mixedEvidence(drug).length === 0) return null;
  return <span className="mt-1 block text-[13px] font-medium text-amber-900">Mixed / Conflicting site evidence</span>;
}

export function MixedNotice({ drug }: { drug: Drug }) {
  const reasons = mixedEvidence(drug);
  if (reasons.length === 0) return null;
  return (
    <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="font-semibold">Mixed / Conflicting site evidence</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      {drug.factories.length > 1 && <p className="mt-1.5">The headline badge shows only the best documented site. The label does not say which site made a given bottle.</p>}
    </div>
  );
}

export function PnecTargets({ drug, table }: { drug: Drug; table: Pnec[] | null }) {
  const items = ingredientPnecs(drug, table);
  if (items.length === 0) return <p className="text-sm text-ink-2">We have no WHO or AMR Industry Alliance target for this antibiotic.</p>;
  return (
    <div className="space-y-3">
      {items.map((p) => {
        const min = strictest(p);
        if (min === null) {
          return (
            <p key={p.ingredient} className="text-sm text-ink-2">
              Neither WHO nor the AMR Industry Alliance lists a target for {p.ingredient}.
            </p>
          );
        }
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

/** What each BSI certificate at a site covers, and what it is not. */
export function CertificateScope({ link, factory }: { link: FactoryLink; factory: Factory | null }) {
  const certificates = certificatesOf(factory);
  if (certificates.length === 0) {
    return link.bsi_scope_detail ? <p className="mt-3 text-sm">{link.bsi_scope_detail}</p> : null;
  }
  return (
    <div className="mt-4 border-t border-line pt-3">
      <h5 className="text-sm font-semibold">{certificates.length === 1 ? "BSI certificate scope" : "BSI certificate scopes"}</h5>
      <ul className="mt-2 space-y-3 text-sm">
        {certificates.map((c) => (
          <li key={c.number}>
            <p className="font-medium">
              <Source href={c.source_url}>{c.number}</Source>
            </p>
            <p>{c.scope}</p>
            {c.certified_products_note && <p className="text-ink-2">{c.certified_products_note}</p>}
            <p className="text-ink-2">Stage covered: {c.certified_stage ? STAGE_LABEL[c.certified_stage] : "not recorded"}</p>
            {c.address_ambiguity_note && <p className="mt-1 font-medium text-amber-900">{c.address_ambiguity_note}</p>}
            <p className="mt-1 font-medium">{certificateStandard(c)}.</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SupplySafeguard({ drug, status }: { drug: Drug; status: SupplyStatus }) {
  const reason = supplyReason(drug, status);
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
      <p className="font-semibold">{PRESERVE_SUPPLY}</p>
      <p className="mt-1 text-ink-2">{reason}</p>
      <p className="mt-2 text-ink-2">
        Do not drop or restrict this product over missing wastewater evidence. Ask for the evidence at contract renewal, or
        through your group purchasing organization, such as Vizient or Premier.{" "}
        <Source href={WHO_GUIDANCE_URL}>WHO 2024, Section 6</Source> tells buyers to weigh whether new criteria could
        disturb supply or raise prices.
      </p>
    </div>
  );
}
