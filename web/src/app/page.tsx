import { Suspense } from "react";
import { DrugLookup } from "@/components/DrugLookup";
import { HeroFinding } from "@/components/Findings";
import { Skeleton, SkeletonRows } from "@/components/ui";
import { readHeadline } from "@/lib/buildFiles";
import { HOME_DESCRIPTION, pageMetadata } from "@/lib/metadata";

export const metadata = pageMetadata("/", null, HOME_DESCRIPTION);

/** Holds the space of the search panel, which reads the address and so renders only in the browser. The heights match what replaces it. */
function LookupPlaceholder() {
  return (
    <div className="min-h-[1700px]">
      <div className="border-b border-line bg-surface">
        <div role="status" className="shell pt-5 pb-5">
          <span className="sr-only">Loading the drug search</span>
          <Skeleton className="h-13 !rounded-lg" />
          <Skeleton className="mt-3 h-31 sm:h-9" />
          <Skeleton className="mt-6 h-[17rem] sm:h-31" />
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
    <>
      {/* Used by the search below. Fetched with the page instead of after its scripts. */}
      <link rel="preload" href="/data/search_index.json" as="fetch" crossOrigin="anonymous" />
      {/* Outside Suspense, so the prerendered HTML carries it. */}
      <div className="bg-surface">
        <div className="shell pt-7 sm:pt-10">
          <h1 className="max-w-[40ch] text-[27px] font-semibold sm:text-[36px] sm:leading-[1.14]">
            <HeroFinding initial={readHeadline()} />
          </h1>
          <p className="mt-3 text-ink-2 sm:text-base">
            The API is the active ingredient. Look up a US drug to see which factories FDA data links to it and what they have disclosed about their wastewater.
          </p>
        </div>
      </div>
      <Suspense fallback={<LookupPlaceholder />}>
        <DrugLookup />
      </Suspense>
    </>
  );
}
