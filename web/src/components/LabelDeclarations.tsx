import { date } from "@/lib/format";
import {
  declarationName, isOtherApplication, isRepackLabel, labelSets, labelXml, LOT_NOTE, noDeclarationReason, noSourceReason, operationNames, sourceDeclarations,
} from "@/lib/spl";
import type { Drug, SplDeclaration, SplEvidence, SplLabelSet } from "@/lib/types";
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
              <li key={o} className="rounded border border-line-strong px-1.5 font-mono text-xs leading-5">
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
            The label names this as the product that was repacked. Anything below is declared on the source’s label, not on this one. We follow the link one step only.
          </p>
          {(e.source_discrepancy_note || e.source_traversal_status === "form_discrepancy") && (
            <p className="mb-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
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

export const LotNote = () => <p className="mt-3 text-sm text-ink-2">{LOT_NOTE}</p>;
