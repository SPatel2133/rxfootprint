const EXAMPLES = ["amoxicillin 500 mg capsule", "Augmentin", "ceftriaxone 1 g"];

const KINDS: [string, string][] = [
  ["Linked to a factory", "FDA data ties the product to at least one registered site. Open it to see the evidence for each site."],
  ["FDA-listed, no factory on record", "FDA lists the product, but no source ties it to a site. Where its label names a maker in the text, we show that name as unverified."],
  ["Not found", "The product is outside this index. That says nothing about its maker."],
];

/** For a reader who holds a bottle with no code on it. */
export function NdcHelp({ onExample }: { onExample: (query: string) => void }) {
  return (
    <div className="grid gap-x-10 gap-y-4 text-sm md:grid-cols-2">
      <div>
        <h3 className="font-semibold">Search by name, strength and form</h3>
        <p className="mt-1 text-ink-2">Type the generic or brand name, then the strength and form if you know them. For example:</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {EXAMPLES.map((q) => (
            <button key={q} type="button" className="chip" onClick={() => onExample(q)}>
              {q}
            </button>
          ))}
        </div>
        <p className="mt-3 text-ink-2">
          Then match the company on your bottle, often after “Mfg by” or “Dist by”. Several companies sell the same drug from different factories, so a name alone gives
          candidates, not your bottle’s factory. A pharmacist can read you the NDC from the stock bottle.
        </p>
      </div>
      <div>
        <h3 className="font-semibold">What a result can tell you</h3>
        <dl className="mt-1 space-y-2">
          {KINDS.map(([term, text]) => (
            <div key={term}>
              <dt className="font-medium">{term}</dt>
              <dd className="text-ink-2">{text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

export function NdcHelpToggle({ onExample }: { onExample: (query: string) => void }) {
  return (
    <details className="mt-2">
      <summary className="inline-flex min-h-9 items-center text-sm font-medium underline decoration-zinc-400 underline-offset-[3px] hover:decoration-ink">Bottle doesn’t list an NDC?</summary>
      <div className="mt-2 rounded-card border border-line bg-canvas p-4">
        <NdcHelp onExample={onExample} />
      </div>
    </details>
  );
}
