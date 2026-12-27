import { Suspense } from "react";
import { CabinetCheck } from "@/components/CabinetCheck";
import { SearchScope } from "@/components/SearchScope";
import { Skeleton } from "@/components/ui";
import { pageMetadata } from "@/lib/metadata";

export const metadata = pageMetadata(
  "/cabinet",
  "Medicine cabinet",
  "Pick up to 12 US prescription medicines to see their linked factories, countries and public environmental records together, then save or share the card.",
  { image: "/og/cabinet.png", imageAlt: "Check your medicine cabinet: four example prescription listings, each with the country of its linked site or no factory on record, and whether a public record names the active ingredient maker." },
);

/** Holds the space of the builder, which reads the address and so renders only in the browser. */
function CabinetPlaceholder() {
  return (
    <div className="min-h-[900px]">
      <div className="border-b border-line bg-surface">
        <div className="shell pt-4 pb-4">
          <div role="status">
            <span className="sr-only">Loading the medicine cabinet</span>
            <Skeleton className="h-13 !rounded-card" />
          </div>
          <SearchScope />
          <Skeleton className="mt-3 h-16 !rounded-card sm:h-[108px]" />
        </div>
      </div>
      <div className="shell pt-6">
        <Skeleton className="h-48 !rounded-card" />
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <>
      <link rel="preload" href="/data/search_index.json" as="fetch" crossOrigin="anonymous" />
      <div className="on-obsidian">
        <div className="shell pt-6 pb-6 sm:pt-10 sm:pb-8">
          <h1 className="text-[32px] leading-[1.1] sm:text-[46px]">Check your medicine cabinet</h1>
          <p className="mt-3 max-w-[68ch] text-[15px] text-ink-2 sm:text-base">
            Add the prescriptions you take to see which factories and countries FDA data links them to, and what the public record leaves out.
          </p>
        </div>
      </div>
      <Suspense fallback={<CabinetPlaceholder />}>
        <CabinetCheck />
      </Suspense>
    </>
  );
}
