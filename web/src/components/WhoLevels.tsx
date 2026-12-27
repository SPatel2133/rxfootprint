import { WHO_GUIDANCE_URL } from "@/lib/pnec";
import { Term } from "./Term";
import { Source } from "./ui";

const Res = () => <>PNEC<sub>res</sub></>;
const Eco = () => <>PNEC<sub>eco</sub></>;

interface Rule {
  rule: React.ReactNode;
  id: string;
  note?: string;
  good: React.ReactNode;
  /** Left out where WHO sets one rule for both levels. */
  stringent?: React.ReactNode;
}

/** WHO 2024, Tables 2 to 5, Section 3.1.4 and Annex 5. EC is the concentration in undiluted effluent. */
const RULES: Rule[] = [
  {
    id: "formulation", rule: "Formulation", note: "How EC is estimated",
    good: "Mass balance or chemical analysis.",
    stringent: "Chemical analysis. Mass balance can only add to it.",
  },
  {
    id: "synthesis", rule: "Chemical synthesis", note: "How EC is estimated",
    good: "Mass balance that assumes a 100% efficient reaction, or shows transparent data on the real figure. Or chemical analysis.",
    stringent: "Chemical analysis. Mass balance can only add to it.",
  },
  {
    id: "fermentation", rule: "Fermentation", note: "How EC is estimated",
    good: "Chemical analysis. The plant must also use tertiary or advanced treatment known to reduce bacteria.",
  },
  {
    id: "land", rule: "Discharge to land", note: "Including reuse in horticulture",
    good: <>Chemical analysis of the liquid, against the same <Res /> and <Eco /> as water. WHO defines its dilution factors for water bodies only.</>,
  },
  {
    id: "resistance", rule: <>Resistance selection, <Res /></>, note: "Liquid effluent to inland water",
    good: <>EC ÷ 10 is below <Res />, after dilution.</>,
    stringent: <>EC is below <Res /> before any dilution.</>,
  },
  {
    id: "ecotoxicity", rule: <>Ecotoxicity, <Eco /></>, note: "Liquid effluent to inland water",
    good: <>EC ÷ 10 is below <Eco />.</>,
    stringent: <>EC ÷ 10 is below <Eco />, with EC from chemical analysis.</>,
  },
  {
    id: "municipal", rule: "Municipal treatment plant", note: "If effluent is sent to one",
    good: "A further tenfold dilution may be counted.",
    stringent: "Both tests must be met before the effluent is sent there.",
  },
  {
    id: "loq", rule: <Term id="loq">Analytical LOQ</Term>, note: "In undiluted effluent",
    good: <>If chemical analysis is used, no more than 10 times <Res /> and 10 times <Eco />.</>,
    stringent: <>Below <Res />, and no more than 10 times <Eco />.</>,
  },
  {
    id: "solid", rule: "Solid waste", note: "Provisional targets",
    good: "Incineration or secure landfill. Anything else needs validated treatment that removes at least 99% of the API for fermentation waste, or 80% for other waste.",
  },
  {
    id: "zld", rule: <Term id="zld">Zero liquid discharge (ZLD)</Term>,
    good: "All liquid waste is contained until all of the antibiotic is removed. The solid residue follows the solid waste rule.",
  },
];

const ROW = "grid gap-x-6 gap-y-2 px-4 py-3.5 md:grid-cols-[220px_minmax(0,1fr)_minmax(0,1fr)]";

/** Laid out with ARIA table roles, because the cells stack on a phone and a stacked <table> loses its meaning. */
export function WhoLevels() {
  return (
    <>
      <h3 id="who-levels" className="mt-10 scroll-mt-28 text-xl font-serif font-normal">
        WHO’s Good and Stringent levels
      </h3>
      <p className="mt-2 max-w-[75ch]">
        WHO’s 2024 guidance sets two levels for liquid effluent. The main difference is where resistance is judged: Good allows
        for dilution in the river, and Stringent does not. For solid waste and ZLD there is one rule. EC is the antibiotic’s
        concentration in the effluent.
      </p>
      <div role="table" aria-labelledby="who-levels" className="card mt-4 divide-y divide-line overflow-hidden">
        <div role="row" className={`${ROW} hidden bg-canvas !py-2 text-[13px] text-ink-2 md:grid`}>
          <span role="columnheader">Rule</span>
          <span role="columnheader">Good</span>
          <span role="columnheader">Stringent</span>
        </div>
        {RULES.map((r) => (
          <div key={r.id} role="row" className={ROW}>
            <div role="rowheader">
              <span className="font-semibold">{r.rule}</span>
              {r.note && <span className="block text-[13px] text-ink-2">{r.note}</span>}
            </div>
            <div role="cell" aria-colspan={r.stringent ? undefined : 2} className={r.stringent ? "" : "md:col-span-2"}>
              <span className={`block text-[13px] font-medium text-ink-2 ${r.stringent ? "md:hidden" : ""}`}>{r.stringent ? "Good" : "Both levels"}</span>
              {r.good}
            </div>
            {r.stringent && (
              <div role="cell">
                <span className="block text-[13px] font-medium text-ink-2 md:hidden">Stringent</span>
                {r.stringent}
              </div>
            )}
          </div>
        ))}
      </div>
      <p className="mt-3 max-w-[80ch] text-sm text-ink-2">
        Source: <Source href={WHO_GUIDANCE_URL}>WHO 2024</Source>, Tables 2 to 5, Section 3.1.4 and Annex 5. The divisor of 10 is
        for inland water. WHO uses 100 for the sea. A finished product meets a level only if every site from API manufacture to
        primary packaging does. BSI certification uses the AMR Industry Alliance standard and proves neither level.
      </p>
    </>
  );
}
