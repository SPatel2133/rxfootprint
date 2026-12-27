import { countryName, date } from "@/lib/format";
import {
  declarationName, isOtherApplication, isRepackLabel, labelSets, labelXml, LOT_NOTE, noDeclarationReason, noSourceReason, operationNames, sourceChain, sourceDeclarations,
} from "@/lib/spl";
import type { Drug, LabelProseMaker, ProseSiteMatch, SplDeclaration, SplEvidence, SplLabelSet } from "@/lib/types";
import { Fact, Source } from "./ui";

function Declarations({ items }: { items: SplDeclaration[] }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((d, i) => (
        <li key={`${d.fei}-${i}`} className="py-2.5 text-sm first:pt-0 last:pb-0">
          <p className="font-medium">{declarationName(d)}</p>
          {(d.fei || d.duns) && (
            <p className="font-mono text-xs text-ink-2">{[d.fei && `FEI ${d.fei}`, d.duns && `DUNS ${d.duns}`].filter(Boolean).join(" · ")}</p>
          )}
          <ul aria-label="Declared operations" className="mt-1.5 flex flex-wrap gap-1.5">
            {operationNames(d).map((o) => (
              <li key={o} className="rounded-card border border-line-strong px-1.5 font-mono text-xs leading-5">
                {o}
              </li>
            ))}
            {operationNames(d).length === 0 && <li className="text-ink-2">No operation stated</li>}
          </ul>
        </li>
      ))}
    </ul>
  );
}

function LabelSet({ set, ndc, counted }: { set: SplLabelSet; ndc: string; counted: boolean }) {
  const packages = set.package_ndcs ?? [];
  return (
    <div className="p-4">
      {!counted && (
        <p className="mb-3 text-sm">
          <span className="font-medium">Not counted for this product.</span> This label is filed under a different FDA application{set.application && ` (${set.application})`}.
        </p>
      )}
      {set.declarations.length > 0 ? (
        <Declarations items={set.declarations} />
      ) : (
        <p className="text-sm text-ink-2">This label declares no establishment operation for NDC {ndc}.</p>
      )}
      <dl className="mt-3 border-t border-line pt-2">
        {set.set_id && (
          <Fact term="Label SETID">
            <span className="font-mono text-xs break-all">{set.set_id}</span>
          </Fact>
        )}
        {set.spl_version != null && <Fact term="SPL version">{set.spl_version}</Fact>}
        {set.effective_date && <Fact term="Effective">{date(set.effective_date)}</Fact>}
        {packages.length > 0 && (
          <Fact term="Packages">
            <span className="font-mono text-xs">{packages.join(", ")}</span>
          </Fact>
        )}
        {set.application && <Fact term="FDA application">{set.application}</Fact>}
        <Fact term="Source">
          <Source href={labelXml(set)}>DailyMed label XML</Source>
          {set.retrieved_at && <span className="text-ink-2">, retrieved {date(set.retrieved_at)}</span>}
        </Fact>
      </dl>
    </div>
  );
}

/** What the current FDA label declares for one product. Kept apart from historical links and site registrations. */
export function LabelDeclarations({ drug, evidence: e }: { drug: Drug; evidence: SplEvidence | null }) {
  if (!e) return <p className="text-sm text-ink-2">{noDeclarationReason(drug.spl_status)}</p>;
  const sets = labelSets(e);
  const source = sourceDeclarations(e);
  const chain = sourceChain(e);
  return (
    <div className="card divide-y divide-line">
      <div className="px-4 py-3">
        <p className="text-sm font-semibold">Declared on FDA label (DailyMed SPL)</p>
        {sets.length > 1 && (
          <p className="mt-0.5 text-sm text-ink-2">
            This NDC has {sets.length} current labels, for different packages. Check the package NDC before you apply any declaration.
          </p>
        )}
        {isRepackLabel(e) && <p className="mt-0.5 text-sm">The label declares repacking or relabeling. It names no manufacturing site.</p>}
      </div>
      {sets.map((s) => (
        <LabelSet key={s.set_id} set={s} ndc={e.ndc} counted={!isOtherApplication(e, s)} />
      ))}
      {e.source_ndc && (
        <div className="p-4">
          <p className="text-sm font-semibold">
            Source product <span className="font-mono text-[13px] font-medium">{e.source_ndc}</span>
          </p>
          <p className="mt-0.5 mb-3 text-[13px] text-ink-2">
            {chain.length > 1
              ? `This label names ${chain[0]} as its source, and that product’s label names ${chain.slice(1).join(", then ")}. Every step has the same FDA application, ingredients, strength, route and form.`
              : "The label names this as the product it was sourced from."}{" "}
            {e.repack_operation_declared === false && "This label declares no repacking of its own. "}
            Anything below is declared on the source’s label, not on this one. We follow at most two steps.
          </p>
          {(e.source_discrepancy_note || e.source_traversal_status === "form_discrepancy") && (
            <p className="mb-3 rounded-card border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              <span className="font-semibold">The two labels differ.</span>{" "}
              {e.source_discrepancy_note ?? "They give different dosage forms. Ask the labeler to confirm the source."}
            </p>
          )}
          {source.length > 0 ? <Declarations items={source} /> : <p className="text-sm text-ink-2">{noSourceReason(e)}</p>}
        </div>
      )}
    </div>
  );
}

const PROSE_ROLE: Record<LabelProseMaker["role"], string> = { manufactured_by: "Manufactured by", manufactured_for: "Manufactured for", distributed_by: "Distributed by" };

/** A name printed in the label's text. It carries no facility ID, so it stays apart from every declaration and link. */
export function LabelProse({ maker: m, match }: { maker: LabelProseMaker; match?: ProseSiteMatch | null }) {
  return (
    <div className="mt-3 rounded-card border border-dashed border-line-strong p-4 text-sm">
      <p className="font-semibold">Label prose (unverified site link)</p>
      <p className="mt-1">
        {/* The quoted text often opens with its own "Manufactured by" or "Mfd. for". */}
        {!/^\W*(?:manufactured|mfg|mfd|made|dist|marketed|packaged)/i.test(m.text) && <span className="text-ink-2">{PROSE_ROLE[m.role] ?? "Named on the label"}: </span>}
        {m.text}
      </p>
      <p className="mt-1 text-[13px] text-ink-2">
        {[m.country_mentioned && `Country mentioned: ${countryName(m.country_mentioned)}.`, m.section && `Section: ${m.section}.`].filter(Boolean).join(" ")} The text gives a name, not a
        facility ID, so we do not attach any site record to it.
      </p>
      {match && (
        <p className="mt-2 border-t border-line pt-2">
          {match.via_source_ndc && (
            <>
              The label of source product <span className="font-mono text-[13px]">{match.via_source_ndc}</span> reads “{match.statement}”.{" "}
            </>
          )}
          The printed maker and place match one FDA-registered factory, which we list below as an unconfirmed link.
          {match.match_basis && <span className="block text-[13px] text-ink-2">Matched on: {match.match_basis}.</span>}
        </p>
      )}
    </div>
  );
}

export const LotNote = () => <p className="mt-3 text-sm text-ink-2">{LOT_NOTE}</p>;
