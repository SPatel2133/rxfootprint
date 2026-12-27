import { readFileSync } from "node:fs";
import path from "node:path";
import { Suspense } from "react";
import { DrugLookup } from "@/components/DrugLookup";
import { SearchScope } from "@/components/SearchScope";
import { HeroFinding, type HeroCounts } from "@/components/Findings";
import { Skeleton, SkeletonRows } from "@/components/ui";
import { decodeEveryday, validateEverydayPayload } from "@/lib/everyday";
import { accountabilityFindings, antibioticLabels, linkedMedicaidShare } from "@/lib/findings";
import { HOME_DESCRIPTION, pageMetadata } from "@/lib/metadata";
import type { Drug, FactoryMap, Meta } from "@/lib/types";

export const metadata = pageMetadata("/", null, HOME_DESCRIPTION);

/** Counted at build time, so the figure is in the HTML and does not move the page when the index loads. Null when the pipeline has not run. */
function readCounts(): HeroCounts | null {
  try {
    const meta = JSON.parse(readFileSync(path.join(process.cwd(), "public", "data", "meta.json"), "utf8")) as Meta;
    const file = (name: string): unknown => JSON.parse(readFileSync(path.join(process.cwd(), "public", "data", `${name}.json`), "utf8"));
    const drugs = file("search_index") as Drug[];
    const { apiUnknown, linked, unlinked, leads, labelText } = accountabilityFindings(drugs);
    return { apiUnknown, linked, unlinked, leads, labelText, everyday: meta.everyday_summary ?? null, asOf: meta.generated_at, linkedRxPct: linkedRxShare(drugs, file, meta), labels: antibioticLabels(drugs) };
  } catch {
    return null;
  }
}

/** Null for a build without the everyday products or the Medicaid totals. */
function linkedRxShare(drugs: Drug[], file: (name: string) => unknown, meta: Meta): number | null {
  try {
    const all = meta.everyday_summary?.medicaid_rx_all_us_total;
    if (!all) return null;
    const everyday = decodeEveryday(validateEverydayPayload(file("everyday")), file("factories") as FactoryMap);
    return linkedMedicaidShare([...drugs, ...everyday], all);
  } catch {
    return null;
  }
}

/** Holds the space of the search panel, which reads the address and so renders only in the browser. The heights match what replaces it. */
function LookupPlaceholder({ hero }: { hero: React.ReactNode }) {
  return (
    <div className="min-h-[1700px]">
      <div className="border-b border-line bg-surface">
        <div className="shell pt-4 pb-4">
          <div role="status">
            <span className="sr-only">Loading the drug search</span>
            <Skeleton className="h-13 !rounded-lg" />
          </div>
          <SearchScope />
          <Skeleton className="mt-2 h-10 !rounded-full" />
          <Skeleton className="mt-1 h-9 w-56" />
          {hero}
        </div>
      </div>
      <div className="shell pt-5">
        <Skeleton className="h-10 !rounded-full sm:max-lg:h-[74px]" />
        <Skeleton className="mt-1.5 h-10 !rounded-full" />
        <div className="mt-5">
          <Skeleton className="mb-6 min-h-[27rem] !rounded-card sm:min-h-[21rem]" />
          <SkeletonRows label="Loading the drug index" />
        </div>
      </div>
    </div>
  );
}

export default function Page() {
  const counts = readCounts();
  // In the fallback too, so the prerendered HTML carries it.
  const hero = <div className="mt-4"><HeroFinding initial={counts} /></div>;
  return (
    <div className="group/home">
      {/* Used by the search below. Fetched with the page instead of after its scripts. */}
      <link rel="preload" href="/data/search_index.json" as="fetch" crossOrigin="anonymous" />
      {/* Purpose, then the search box. On a phone it shrinks to its title once a search is under way. */}
      <div className="bg-surface">
        <div className="shell pt-5 group-has-data-searching/home:pt-3 sm:pt-8 sm:group-has-data-searching/home:pt-6">
          <h1 className="text-[clamp(26px,7.8vw,28px)] leading-[1.12] font-medium tracking-[-0.022em] group-has-data-searching/home:text-lg sm:text-[44px] sm:leading-[48px] sm:group-has-data-searching/home:text-2xl sm:group-has-data-searching/home:leading-[1.14]">
            Who made the medicine in your cabinet?
          </h1>
          <p className="mt-2 max-w-[80ch] text-[15px] text-ink-2 group-has-data-searching/home:hidden sm:text-base">
            Look up a US prescription drug to see which factories FDA data links to it, and where the public record stops.
          </p>
        </div>
      </div>
      <Suspense fallback={<LookupPlaceholder hero={hero} />}>
        <DrugLookup initialEveryday={counts?.everyday ?? null} initialLabels={counts?.labels ?? null} hero={hero} />
      </Suspense>
    </div>
  );
}
