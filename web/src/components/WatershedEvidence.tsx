import { Source } from "./ui";

export const WILKINSON_URL = "https://pmc.ncbi.nlm.nih.gov/articles/PMC8872717/";
export const LAMBERT_URL = "https://doi.org/10.1016/j.socscimed.2026.119292";

const FACTS: [string, string][] = [
  ["258 rivers", "in 104 countries, at 1,052 sampling sites"],
  ["25.7% of sites", "had at least one drug above a level considered safe for aquatic life, or of concern for resistance"],
  ["64 sites", "had ciprofloxacin above the resistance target the authors used"],
];

export function WatershedEvidence() {
  return (
    <section id="global-rivers" className="shell mt-16 scroll-mt-28">
      <h2 className="text-[26px] sm:text-3xl">Global rivers and the debate over PNEC-only thresholds</h2>
      <div className="mt-6 grid gap-x-12 gap-y-10 lg:grid-cols-2">
        <div>
          <h3 className="text-xl font-serif font-normal">Drugs turn up in rivers on every continent</h3>
          <dl className="mt-3 divide-y divide-line border-y border-line">
            {FACTS.map(([n, label]) => (
              <div key={n} className="grid gap-x-4 py-2.5 sm:grid-cols-[140px_minmax(0,1fr)]">
                <dt className="font-semibold">{n}</dt>
                <dd className="text-ink-2">{label}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-ink-2">
            Each site was sampled once. The study covers drugs from every source, including sewage and everyday use, so it does
            not say how much came from factories. From the open-access article text: carbamazepine was detected at 62% of sites,
            metformin at over half, fluoxetine at 0.1%, and sertraline was tested and never detected. Supplementary per-drug tables
            are not redistributed here.
          </p>
          <p className="mt-2 text-sm">
            <Source href={WILKINSON_URL}>Wilkinson et al. (2022), Pharmaceutical pollution of the world’s rivers, PNAS</Source>
          </p>
          <p className="mt-2 text-sm text-ink-2">
            Public hazard classifications for everyday APIs (link-outs only):{" "}
            <Source href="https://janusinfo.se/beslutsstod/lakemedelochmiljo/pharmaceuticalsandenvironment.4.7b57ecc216251fae47487d9a.html">Stockholm Region Janusinfo</Source>{" "}
            and <Source href="https://www.fass.se/">Sweden’s FASS</Source>. Neither covers manufacturing-phase risk.
          </p>
        </div>
        <div>
          <h3 className="text-xl font-serif font-normal">Is one number enough?</h3>
          <p className="mt-3">
            Not everyone agrees that it is. Lambert and colleagues followed India’s attempt to regulate antibiotic waste around
            one production site from 2020 to 2024. They conclude that numeric limits are poorly suited to controlling
            resistance, because the science behind them is unsettled and the choice of evidence reflects the interests of those
            who use it.
          </p>
          <p className="mt-3">
            <span className="font-medium">What that means here.</span>{" "}
            <span className="text-ink-2">
              We show PNECs because WHO, industry and buyers use them. A result below a PNEC does not prove there is no risk, and
              one above it does not prove harm. It also says nothing about resistant bacteria already in the water, or about who
              lives beside it.
            </span>
          </p>
          <p className="mt-2 text-sm">
            <Source href={LAMBERT_URL}>Lambert et al. (2026), Waste-ing antibiotics, Social Science &amp; Medicine 400, 119292</Source>
          </p>
        </div>
      </div>
    </section>
  );
}
