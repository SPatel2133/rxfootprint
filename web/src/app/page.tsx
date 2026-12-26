import { readFileSync } from "node:fs";
import path from "node:path";
import { Suspense } from "react";
import { DrugLookup } from "@/components/DrugLookup";
import { HeroFinding, type HeroCounts } from "@/components/Findings";
import { Skeleton, SkeletonRows } from "@/components/ui";
import { accountabilityFindings } from "@/lib/findings";
import { HOME_DESCRIPTION, pageMetadata } from "@/lib/metadata";
import type { Drug } from "@/lib/types";

export const metadata = pageMetadata("/", null, HOME_DESCRIPTION);

/** Counted at build time, so the figure is in the HTML and does not move the page when the index loads. Null when the pipeline has not run. */
function readCounts(): HeroCounts | null {
  try {
    const { apiUnknown, linked, unlinked, leads, labelText } = accountabilityFindings(JSON.parse(readFileSync(path.join(process.cwd(), "public", "data", "search_index.json"), "utf8")) as Drug[]);
    return { apiUnknown, linked, unlinked, leads, labelText };
  } catch {
    return null;
  }
}

/** Holds the space of the search panel, which reads the address and so renders only in the browser. The heights match what replaces it. */
function LookupPlaceholder() {
  return (
    <div className="min-h-[1700px]">
      <div className="border-b border-line bg-surface">
        <div role="status" className="shell pt-5 pb-5">
          <span className="sr-only">Loading the drug search</span>
          <Skeleton className="h-13 !rounded-lg" />
          <Skeleton className="mt-3 h-49 sm:h-29" />
        </div>
      </div>
      <div className="shell pt-5">
        <Skeleton className="h-10 !rounded-full" />
        <div className="mt-5">
          <SkeletonRows label="Loading the drug index" />
        </div>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <div className="group/home">
      {/* Used by the search below. Fetched with the page instead of after its scripts. */}
      <link rel="preload" href="/data/search_index.json" as="fetch" crossOrigin="anonymous" />
      {/* Outside Suspense, so the prerendered HTML carries it. On a phone it shrinks to its title once a search is under way. */}
      <div className="bg-surface">
        <div className="shell pt-7 group-has-data-searching/home:pt-3 sm:pt-10 sm:group-has-data-searching/home:pt-6">
          <h1 className="text-[27px] font-semibold group-has-data-searching/home:text-lg sm:text-[36px] sm:leading-[1.14] sm:group-has-data-searching/home:text-2xl">
            Who made the active ingredient in your antibiotic?
          </h1>
          <div className="mt-3 group-has-data-searching/home:hidden">
            <HeroFinding initial={readCounts()} />
            <p className="mt-3 text-sm text-ink-2">
              Look up a US drug to see which factories FDA data links to it and what they have disclosed about their wastewater.
            </p>
          </div>
        </div>
      </div>
      <Suspense fallback={<LookupPlaceholder />}>
        <DrugLookup />
      </Suspense>
    </div>
  );
}
