import { Suspense } from "react";
import { DrugLookup } from "@/components/DrugLookup";
import { Skeleton } from "@/components/ui";
import { HOME_DESCRIPTION, pageMetadata } from "@/lib/metadata";

export const metadata = pageMetadata("/", null, HOME_DESCRIPTION);

/** Holds the space of the search panel, which reads the address and so renders only in the browser. */
function LookupPlaceholder() {
  return (
    <div className="border-b border-line bg-surface">
      <div role="status" className="shell pt-5 pb-5">
        <span className="sr-only">Loading the drug search</span>
        <Skeleton className="h-13 !rounded-lg" />
        <Skeleton className="mt-3 h-20 sm:h-9" />
        <Skeleton className="mt-6 h-40 sm:h-16" />
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <>
      {/* Outside Suspense, so the prerendered HTML carries it. */}
      <div className="bg-surface">
        <div className="shell pt-7 sm:pt-10">
          <h1 className="max-w-[40ch] text-[27px] font-semibold sm:text-[36px] sm:leading-[1.14]">
            Manufacturers are held accountable for drug quality, not the pollution generated from it.
          </h1>
          <p className="mt-3 text-ink-2 sm:text-base">
            Look up a US drug to see which factories FDA data links to it and what they have disclosed about their wastewater.
          </p>
        </div>
      </div>
      <Suspense fallback={<LookupPlaceholder />}>
        <DrugLookup />
      </Suspense>
    </>
  );
}
