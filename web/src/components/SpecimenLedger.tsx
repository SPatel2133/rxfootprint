"use client";

import Link from "next/link";
import { cabinetPath, MAX_CABINET_ITEMS, parseCabinetParam, storeCabinet, storedCabinet, withProduct } from "@/lib/cabinet";
import type { Specimen } from "@/lib/specimens";
import { MapLink } from "./SiteLink";

/** Adds to the cabinet this tab holds, as the drawer does. The list stays behind the hash, so no server sees it. */
function AddToCabinet({ ndc }: { ndc: string }) {
  const held = parseCabinetParam(storedCabinet());
  const next = withProduct(held, ndc);
  if (next.length > MAX_CABINET_ITEMS) return <Link href={cabinetPath(held)} prefetch={false} className="act">Open your cabinet</Link>;
  return <Link href={cabinetPath(next)} prefetch={false} className="act" onClick={() => storeCabinet(next)}>+ Add to cabinet</Link>;
}

/** The pressable links under the search box. They change the globe and the ledger, and never the search. */
export function SpecimenLinks({ specimens, active, onPick }: { specimens: Specimen[]; active: string | null; onPick?: (id: string) => void }) {
  if (specimens.length === 0) return null;
  return (
    <div role="group" aria-label="Show an example on the globe" className="mt-2 flex flex-wrap gap-x-4">
      {specimens.map((s) => (
        <button
          key={s.id} type="button" data-specimen-trigger={s.id} aria-pressed={s.id === active} onClick={() => onPick?.(s.id)}
          className="group/link inline-flex min-h-8 items-center text-sm text-ink-2 hover:text-ink aria-pressed:text-ink"
        >
          <span className="border-b border-line-strong pb-px group-hover/link:border-ink group-aria-pressed/link:border-press">{s.trigger}</span>
        </button>
      ))}
    </div>
  );
}

/** One listing, read off its record in four lines. The words come from lib/specimens. */
export function SpecimenLedger({ specimen: s, example, canOpen, onOpen, onSearch }: {
  specimen: Specimen;
  /** The listing whose drawer shows both a record and a gap. */
  example: Specimen | null;
  /** False while the file that holds the listing is on its way. */
  canOpen?: (ndc: string) => boolean;
  onOpen?: (ndc: string) => void;
  onSearch?: (query: string) => void;
}) {
  const open = (ndc: string) => ({ type: "button" as const, disabled: !canOpen?.(ndc), onClick: () => onOpen?.(ndc) });
  const act = "act disabled:cursor-progress";
  return (
    <article id="specimen" aria-labelledby="specimen-title" data-specimen={s.id}>
      <p className="kicker">Specimen ledger</p>
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-4 border-b-2 border-ink pb-2">
        <h2 id="specimen-title" className="text-[26px] leading-tight sm:text-[34px]">{s.title}</h2>
        <span className="font-mono text-[13px] text-ink-2">{s.ndc ? `NDC ${s.ndc}` : "No listing"}</span>
      </div>
      <p className="border-b border-line py-2 text-[13px] text-ink-2">{s.meta}</p>
      {s.caveat && <p data-specimen-caveat className="border-b border-line py-2 font-serif text-[15px] leading-snug text-ink italic">{s.caveat}</p>}
      <dl>
        {s.rows.map(({ label, value, note }, i) => (
          <div key={label} className="grid grid-cols-[24px_104px_minmax(0,1fr)] gap-x-2 border-b border-line py-2.5 lg:py-4 sm:grid-cols-[32px_160px_minmax(0,1fr)]">
            <span aria-hidden="true" className="kicker leading-[22px]">{`0${i + 1}`}</span>
            <dt className="kicker leading-[22px]">{label}</dt>
            <dd className="min-w-0 break-words">
              <span className="block leading-[22px] font-semibold">{value}</span>
              <span className="block text-[13px] leading-5 text-ink-2">{note}</span>
            </dd>
          </div>
        ))}
      </dl>
      {s.siteNotes.length > 0 && (
        <div data-specimen-site-notes className="mt-3 border-l-2 border-ink pl-3 text-[13px] leading-5">
          <p className="font-semibold">Separate site records</p>
          {s.siteNotes.map((note) => <p key={note}>{note}</p>)}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1">
        {s.ndc && <button {...open(s.ndc)} className={act}>Open full evidence</button>}
        {s.search && <button type="button" className={act} onClick={() => onSearch?.(s.search!.query)}>{s.search.label}</button>}
        {s.ndc && <AddToCabinet ndc={s.ndc} />}
        {s.ndc && s.mapped > 0 && <MapLink ndc={s.ndc} className="act">Trace on 3D globe</MapLink>}
      </div>
      {example?.ndc && (
        <p className="mt-4 border-t border-line pt-3 text-[13px] text-ink-2">
          New here?{" "}
          <button {...open(example.ndc)} className="link inline-flex min-h-8 items-center font-medium text-ink disabled:cursor-progress">Worked example: {example.title}</button>{" "}shows what the public record says at each step, and where it stops.
        </p>
      )}
    </article>
  );
}
