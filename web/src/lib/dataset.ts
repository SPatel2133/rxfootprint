import { isFdaOnly } from "./buildMode";
import type { Meta } from "./types";

/** The parts of meta.json that a citation or a prerendered page needs. Read at build time, so any of it may be missing. */
export type CitedMeta = Partial<Pick<Meta, "generated_at" | "build_mode" | "sources" | "data_licensing" | "geo_summary">>;

/** The title that CITATION.cff and datapackage.json use. */
const NAME = "RxFootprint: antibiotic products, factories and environmental evidence";

const day = (m: CitedMeta) => m.generated_at?.slice(0, 10) || null;

export function bibtex(m: CitedMeta, url: string | null): string {
  const built = day(m);
  const fields: [string, string | null | undefined][] = [
    ["title", `{${NAME}}`],
    ["author", "{RxFootprint contributors}"],
    ["year", built?.slice(0, 4)],
    ["version", built && `Data built ${built}${isFdaOnly(m.build_mode) ? ", FDA-only build" : ""}`],
    ["url", url && `${url}/hotspots#open-data`],
    ["note", "Combines public records under several licences. Cite the original source for any single value"],
  ];
  return `@misc{rxfootprint${built?.slice(0, 4) ?? ""},\n${fields.filter(([, v]) => v).map(([k, v]) => `  ${k.padEnd(7)} = {${v}}`).join(",\n")}\n}`;
}

const FILES: [string, string][] = [
  ["search_index.json", "Products with labelers, linked factories and evidence status"],
  ["factories.json", "Factories with registrations, map points, certificates and EPA records"],
  ["companies.json", "Company reporting and certificate counts"],
  ["hotspots.json", "Regional water studies"],
  ["communities.json", "Global community water studies, EPA cleanup records and state permit hubs"],
  ["pnec_table.json", "WHO and AMR Industry Alliance discharge targets"],
  ["spl_evidence.json", "Operations declared on DailyMed labels"],
  ["meta.json", "Sources, retrieval dates and counts"],
];

/** schema.org Dataset. `base` must be absolute. */
export function datasetJsonLd(m: CitedMeta, base: string, hasPackage: boolean) {
  const sources = [...new Map((m.sources ?? []).map((s) => [s.name, s])).values()];
  return {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: NAME,
    description: isFdaOnly(m.build_mode)
      ? "Links US antibiotic product codes to the factories declared on their FDA labels, with EPA compliance records. This build leaves out certification, AMR Benchmark, WHO and AMRIA sources. It holds no factory discharge measurements."
      : "Links US drug product codes to factories, and attaches public evidence about antibiotic wastewater: BSI certificates, company reporting, EPA compliance records, regional water studies and WHO and AMR Industry Alliance discharge targets. It holds no factory discharge measurements and gives no pollution score.",
    url: `${base}/hotspots`,
    ...(day(m) ? { dateModified: day(m), version: day(m) } : {}),
    creator: { "@type": "Organization", name: "RxFootprint contributors", url: base },
    // The files mix licences, so this points to the terms and does not claim one for all of them.
    license: `${base}/hotspots#reuse`,
    isAccessibleForFree: true,
    keywords: ["antimicrobial resistance", "antibiotic manufacturing", "pharmaceutical supply chain", "wastewater", "PNEC", "National Drug Code"],
    isBasedOn: sources.map((s) => ({ "@type": "CreativeWork", name: s.name, url: s.url })),
    distribution: [...(hasPackage ? [["datapackage.json", "Data package descriptor"]] : []), ...FILES].map(([file, name]) => ({
      "@type": "DataDownload", name, encodingFormat: "application/json", contentUrl: `${base}/data/${file}`,
    })),
  };
}

/** Safe inside a script element: a "<" in a source name cannot close it. */
export const jsonLdText = (value: unknown): string => JSON.stringify(value).replaceAll("<", "\\u003c");
