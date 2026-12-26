import Link from "next/link";
import { REQUEST_REFERENCES } from "@/lib/canada/letter";
import type { CanadaMeta } from "@/lib/canada/types";
import { date, number } from "@/lib/format";
import { Source } from "./ui";

/** Each linked source was read before it was cited, on 25 December 2026. */
export const CANADA_SOURCES = {
  dhpid: "https://www.canada.ca/en/health-canada/services/inspecting-monitoring-drug-health-products/drug-health-product-inspections.html",
  dpd: "https://www.canada.ca/en/health-canada/services/drugs-health-products/drug-products/drug-product-database.html",
  fdaEnvironment: "https://www.canada.ca/en/health-canada/services/drugs-health-products/legislation-guidelines/environmental-risk-management-amendments-food-drugs-act.html",
  directive: "https://eur-lex.europa.eu/eli/dir/2026/2649/oj/eng",
  dailymed: "https://dailymed.nlm.nih.gov/dailymed/",
  kleywegt: "https://doi.org/10.1016/j.scitotenv.2018.07.240",
  miao: "https://doi.org/10.1021/es030653q",
  vaudreuil: "https://doi.org/10.1016/j.scitotenv.2023.168680",
  mcmaster:
    "https://www.mcmasterforum.org/docs/default-source/product-documents/rapid-responses/rapid-synthesis-of-environmental-antimicrobial-resistance-(amr)-knowledge-and-surveillance-in-canada.pdf?sfvrsn=55203084_3",
  /** Archived: the live page was gone when we checked. */
  npri: "https://web.archive.org/web/20200414142905/https://www.canada.ca/en/environment-climate-change/services/national-pollutant-release-inventory/public-consultations/proposals-changes/proposed-substances-deletions-2016.html",
  npriList: "https://www.canada.ca/en/environment-climate-change/services/national-pollutant-release-inventory/substances-list/threshold.html",
  carss: "https://health-infobase.canada.ca/carss/amu-community-sector.html",
} as const;

const JURISDICTIONS = ["Canada", "United States", "European Union"] as const;

/** `usGap` comes from the US index at build time, so this page and the home page always give the same figure. */
function rowsFor(usGap: string | null): { topic: string; cells: [React.ReactNode, React.ReactNode, React.ReactNode] }[] {
  return [
    {
      topic: "Who holds the product",
      cells: [
        <>Public. The <Source href={CANADA_SOURCES.dpd}>Drug Product Database</Source> and Product Monographs name the DIN owner.</>,
        <>Public. The label names the labeler, and <Source href={CANADA_SOURCES.dailymed}>DailyMed</Source> carries it.</>,
        "Public. The product information names the marketing authorisation holder.",
      ],
    },
    {
      topic: "Finished-dose factory",
      cells: [
        <>Not public. It is in <Source href={REQUEST_REFERENCES.cpid.en}>CPID section 2.3.P.3.1</Source>, which Health Canada holds.</>,
        "Partly public. Many DailyMed labels (SPL) list establishments and what they do.",
        "Partly public. The leaflet names the site that releases the batch, which may not be where the dose was made.",
      ],
    },
    {
      topic: "API factory",
      cells: [
        "Not public. It is in CPID section 2.3.S.2.1.",
        usGap ? `Mostly missing. ${usGap}` : "Mostly missing. An SPL label may name the API maker, and few do.",
        "Not public for a given product.",
      ],
    },
    {
      topic: "Foreign buildings on a licence",
      cells: [
        <>Importers must list them in the <Source href={REQUEST_REFERENCES.del.en}>annexes of a Drug Establishment Licence</Source> (DEL). Hospitals cannot see the annexes. Health Canada’s <Source href={CANADA_SOURCES.dhpid}>Drug and Health Product Inspections Database</Source>, which covers inspections and licensed establishments and not the factory for a DIN, was temporarily offline as of 18 December 2026.</>,
        "Foreign sites must register with FDA. Registration alone does not tie a site to a product.",
        "The EudraGMDP database lists GMP certificates by site, not by product.",
      ],
    },
    {
      topic: "Manufacturing pollution in drug law",
      cells: [
        <>The <Source href={CANADA_SOURCES.fdaEnvironment}>Food and Drugs Act was amended on 13 June 2023</Source> so the Minister can assess and manage environmental risks. It names no antibiotic discharge limit.</>,
        "No antibiotic discharge limit for drug factories in federal rules that we found.",
        <><Source href={CANADA_SOURCES.directive}>Directive (EU) 2026/2649</Source> makes the environmental risk assessment of an antimicrobial cover resistance selection from the entire manufacturing supply chain, inside and outside the Union. Member states must apply it from 24 December 2028.</>,
      ],
    },
  ];
}

export function TransparencyTable({ usGap }: { usGap: string | null }) {
  return (
    <section id="transparency" className="shell mt-16 scroll-mt-28">
      <h2 className="text-[26px] font-semibold sm:text-3xl">What a hospital can see: Canada, the US and the EU</h2>
      <p className="mt-3 max-w-[70ch] text-ink-2 sm:text-base">
        No system tells a buyer everything. Canada collects the factory names and keeps them. The US publishes some. The EU will soon assess the supply chain, though it does not promise to publish the sites.
      </p>
      {/* ARIA table roles, because the cells stack on a phone and a stacked <table> loses its meaning. */}
      <div role="table" aria-label="Public information on who makes a medicine" className="card mt-6 divide-y divide-line overflow-hidden text-sm">
        <div role="row" className="hidden gap-x-6 bg-canvas px-4 py-2.5 font-medium md:grid md:grid-cols-[150px_repeat(3,minmax(0,1fr))]">
          <span role="columnheader">Question</span>
          {JURISDICTIONS.map((j) => (
            <span key={j} role="columnheader">
              {j}
            </span>
          ))}
        </div>
        {rowsFor(usGap).map(({ topic, cells }) => (
          <div key={topic} role="row" className="grid gap-x-6 gap-y-3 px-4 py-4 md:grid-cols-[150px_repeat(3,minmax(0,1fr))]">
            <span role="rowheader" className="font-semibold">
              {topic}
            </span>
            {cells.map((c, i) => (
              <span key={JURISDICTIONS[i]} role="cell">
                <span className="block text-[13px] font-medium text-ink-2 md:hidden">{JURISDICTIONS[i]}</span>
                {c}
              </span>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

function Category({ letter, title, children }: { letter: string; title: string; children: React.ReactNode }) {
  return (
    <article className="grid gap-x-8 gap-y-3 py-6 md:grid-cols-[260px_minmax(0,1fr)]">
      <h3 className="text-lg font-semibold">
        <span className="block text-sm font-medium text-ink-2">Category {letter}</span>
        {title}
      </h3>
      <div className="max-w-[72ch] space-y-3">{children}</div>
    </article>
  );
}

export function CanadianWaterEvidence({ meta }: { meta: CanadaMeta | null }) {
  const status = meta?.transparency_status;
  return (
    <section id="water-evidence" className="shell mt-16 scroll-mt-28">
      <h2 className="text-[26px] font-semibold sm:text-3xl">Canadian water evidence, in three separate parts</h2>
      <p className="mt-3 max-w-[70ch] text-ink-2 sm:text-base">
        Antibiotics reach water from patients, from domestic plants and from factories abroad. Each has its own evidence. A finding in one part says nothing about the others, and none of it ties a DIN to
        a pollution source.
      </p>
      <div className="mt-4 divide-y divide-line border-y border-line">
        <Category letter="A" title="Municipal wastewater, from people who take medicines">
          <p>
            <strong className="font-semibold">Eight treatment plants in five Canadian cities.</strong> Treated effluent often held ciprofloxacin, clarithromycin, sulfamethoxazole and other antibiotics,
            at no more than 1 µg/L. The authors link the pattern to prescribing. <Source href={CANADA_SOURCES.miao}>Miao et al. (2004)</Source>
          </p>
          <p>
            <strong className="font-semibold">Montreal and the St. Lawrence River.</strong> From 2017 to 2021, researchers sampled a 700 km stretch for pharmaceuticals of many kinds. Levels were clearly higher
            downstream of Montreal, whose single plant was not designed to remove drugs. <Source href={CANADA_SOURCES.vaudreuil}>Vaudreuil et al. (2023)</Source>
          </p>
          {status && status.carss_2024_retail_rx > 0 && (
            <p>
              <strong className="font-semibold">Use behind it.</strong> Retail pharmacies dispensed {number(status.carss_2024_retail_rx / 1_000_000)} million antimicrobial prescriptions in Canada in 2024.{" "}
              <Source href={CANADA_SOURCES.carss}>Canadian Antimicrobial Resistance Surveillance System</Source>
            </p>
          )}
        </Category>
        <Category letter="B" title="Domestic manufacturing, to the sewer">
          <p>
            <strong className="font-semibold">Five drug plants in Ontario, which the study does not name.</strong> It reports active ingredients that the plants sent directly to the sewer. The highest reported penicillin
            concentration was 14,300 ng/L. <Source href={CANADA_SOURCES.kleywegt}>Kleywegt et al. (2019)</Source>
          </p>
          <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
            <strong className="font-semibold">Do not divide this figure by a PNEC.</strong> It is a maximum in a sewer, before municipal treatment and before dilution. A PNEC describes the water that receives the
            effluent. The ratio of the two would not be a risk figure.
          </p>
          <p className="text-ink-2">We do not guess which plants took part, and no DIN on this page is linked to the study.</p>
        </Category>
        <Category letter="C" title="Factories abroad, where many antibiotics are made">
          <p>
            Studies found antibiotics in water near manufacturing hubs in India, China and elsewhere. They describe regions, not the source of a Canadian product, because Canada does not publish that link.{" "}
            <Link href="/hotspots#regions" className="link">
              See the study regions
            </Link>
            .
          </p>
        </Category>
      </div>

      <h3 className="mt-10 text-lg font-semibold">Who is watching in Canada</h3>
      <dl className="mt-3 grid gap-x-10 gap-y-5 md:grid-cols-2">
        <div>
          <dt className="font-medium">McMaster Health Forum synthesis, February 2025</dt>
          <dd className="mt-1 text-ink-2">
            It calls drug manufacturing a key point source of antimicrobial resistance pollution, says oversight “remains limited in Canada and globally”, and describes residue monitoring as under-researched here. It points to
            WHO’s 2024 guidance as a framework. <Source href={CANADA_SOURCES.mcmaster}>Read the synthesis</Source>
          </dd>
        </div>
        <div>
          <dt className="font-medium">National Pollutant Release Inventory (NPRI)</dt>
          <dd className="mt-1 text-ink-2">
            Environment and Climate Change Canada took tetracycline hydrochloride off the list for 2016. {status ? number(status.npri_antibiotic_count) : "0"} antibiotics are reportable now, so a plant has no NPRI
            line on which to report an antibiotic release. <Source href={CANADA_SOURCES.npri}>2016 deletions (archived page)</Source>,{" "}
            <Source href={CANADA_SOURCES.npriList}>current list</Source>
          </dd>
        </div>
      </dl>
      {status && (
        <p className="mt-5 text-[13px] text-ink-2">
          Drug and Health Product Inspections Database, checked {date(status.del_checked_at)}: {status.del_database_status.replace(/\.$/, "")}.
        </p>
      )}
    </section>
  );
}
