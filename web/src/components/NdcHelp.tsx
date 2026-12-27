"use client";

import { useRef } from "react";

const EXAMPLES = ["amoxicillin 500 mg capsule", "Augmentin", "ceftriaxone 1 g"];

const KINDS: [string, string][] = [
  ["Linked to a factory", "FDA data ties the product to at least one registered site. Open it to see the evidence for each site. Where only the label’s text names the maker, the match is marked as unconfirmed."],
  ["FDA-listed, no factory on record", "FDA lists the product, but no source ties it to a site. Where its label names a maker in the text, we show that name as unverified. Another label under the same FDA application can give a lead, which is not a link."],
  ["Not found", "The product is outside this index. That says nothing about its maker."],
];

/** For a reader who holds a bottle, with or without a code on it. */
export function NdcHelp({ onExample }: { onExample: (query: string) => void }) {
  return (
    <div className="grid gap-x-10 gap-y-4 text-sm md:grid-cols-2">
      <div>
        <h3 className="font-semibold">Look for the NDC and the company</h3>
        <p className="mt-1 text-ink-2">
          The NDC is a number with dashes, such as <span className="font-mono text-[13px]">0781-1852-20</span>, often near the barcode or after “NDC”. The company often follows “Mfg by”, “Mfr” or
          “Dist by”. Many pharmacy bottles leave the NDC out, and a pharmacist can read it to you from the stock bottle.
        </p>
        <h3 className="mt-3 font-semibold">Search by name, strength and form</h3>
        <p className="mt-1 text-ink-2">With no NDC, type the generic or brand name, then the strength and form if you know them. For example:</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {EXAMPLES.map((q) => (
            <button key={q} type="button" className="chip" onClick={() => onExample(q)}>
              {q}
            </button>
          ))}
        </div>
        <p className="mt-3 text-ink-2">
          Then pick the company on your bottle. Several companies sell the same drug from different factories, so a name alone gives candidates, not your bottle’s factory.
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
  const ref = useRef<HTMLDetailsElement>(null);
  return (
    <details ref={ref} className="mt-1">
      <summary className="inline-flex min-h-9 items-center text-sm font-medium underline decoration-line-strong underline-offset-[3px] hover:decoration-ink">Where do I find this on my bottle?</summary>
      <div className="mt-2 rounded-card border border-line bg-canvas p-4">
        <NdcHelp
          onExample={(q) => {
            // Left open, the help would push the results it just asked for off the screen.
            if (ref.current) ref.current.open = false;
            onExample(q);
          }}
        />
      </div>
    </details>
  );
}
