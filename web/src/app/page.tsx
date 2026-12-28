import { readFileSync } from "node:fs";
import path from "node:path";
import { Search } from "lucide-react";
import { Suspense } from "react";
import { DrugLookup } from "@/components/DrugLookup";
import { EverydayGapChart } from "@/components/EverydayGapChart";
import { HeroFinding, type HeroCounts } from "@/components/Findings";
import { HomePlate, PaperBand } from "@/components/HomePlate";
import { SearchScope } from "@/components/SearchScope";
import { SpecimenLedger, SpecimenLinks } from "@/components/SpecimenLedger";
import { Skeleton, SkeletonRows } from "@/components/ui";
import { decodeEveryday, validateEverydayPayload } from "@/lib/everyday";
import { accountabilityFindings, antibioticLabels, linkedMedicaidShare } from "@/lib/findings";
import { HOME_DESCRIPTION, pageMetadata } from "@/lib/metadata";
import { buildSpecimens, sitePoints, type Specimen } from "@/lib/specimens";
import type { Drug, FactoryMap, Meta } from "@/lib/types";

export const metadata = pageMetadata("/", null, HOME_DESCRIPTION);

const file = (name: string): unknown => JSON.parse(readFileSync(path.join(process.cwd(), "public", "data", `${name}.json`), "utf8"));
/** Null for a file that this build does not have, or cannot read. */
function attempt<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

interface Home { counts: HeroCounts; specimens: Specimen[]; sites: [number, number][] }

/** Counted at build time, so the figures, the first specimen and the globe are in the page and do not move it when the index loads. Null when the pipeline has not run. */
function readHome(): Home | null {
  return attempt(() => {
    const meta = file("meta") as Meta;
    const drugs = file("search_index") as Drug[];
    const factories = attempt(() => file("factories") as FactoryMap);
    const everyday = factories && attempt(() => decodeEveryday(validateEverydayPayload(file("everyday")), factories));
    const catalog = [...drugs, ...(everyday ?? [])];
    const all = meta.everyday_summary?.medicaid_rx_all_us_total;
    const { apiUnknown, linked, unlinked, leads, labelText } = accountabilityFindings(drugs);
    return {
      counts: {
        apiUnknown, linked, unlinked, leads, labelText, everyday: meta.everyday_summary ?? null, asOf: meta.generated_at,
        linkedRxPct: everyday && all ? linkedMedicaidShare(catalog, all) : null, labels: antibioticLabels(drugs), communities: meta.counts.communities_count ?? null,
      },
      specimens: factories ? buildSpecimens(catalog, factories) : [],
      sites: factories ? sitePoints(factories) : [],
    };
  });
}

/** The page as it stands before its scripts: the search panel reads the address, and so renders only in the browser. The heights match what replaces it. */
function HomePlaceholder({ home }: { home: Home | null }) {
  const specimens = home?.specimens ?? [];
  return (
    <>
      <HomePlate globe={null}>
        <div role="status" className="mt-4 flex h-13 items-center gap-3 border-b-2 border-ink text-ink-2">
          <Search className="size-5" aria-hidden="true" />
          <span className="sr-only">Loading the drug search</span>
        </div>
        <SearchScope />
        <p className="mt-1 flex min-h-9 items-center text-sm font-medium">Where do I find this on my bottle?</p>
        <SpecimenLinks specimens={specimens} active={specimens[0]?.id ?? null} />
      </HomePlate>
      <div className="border-t-2 border-ink bg-surface">
        <PaperBand
          specimen={specimens[0] ? <SpecimenLedger specimen={specimens[0]} example={specimens.find((s) => s.id === "ceftriaxone") ?? null} /> : <Skeleton className="h-[480px]" />}
          record={<><HeroFinding initial={home?.counts ?? null} /><EverydayGapChart summary={home?.counts.everyday ?? null} category="all" labels={home?.counts.labels ?? null} /></>}
        />
        <div className="shell min-h-[1100px]">
          <div className="border-t-2 border-ink pt-5">
            <Skeleton className="h-10 sm:max-lg:h-[74px]" />
            <Skeleton className="mt-1.5 h-10" />
            <div className="mt-6"><SkeletonRows label="Loading the drug index" /></div>
          </div>
        </div>
      </div>
    </>
  );
}

export default function Page() {
  const home = readHome();
  return (
    <div className="group/home">
      {/* Used by the search below. Fetched with the page instead of after its scripts. */}
      <link rel="preload" href="/data/search_index.json" as="fetch" crossOrigin="anonymous" />
      <Suspense fallback={<HomePlaceholder home={home} />}>
        <DrugLookup initialCounts={home?.counts ?? null} initialSpecimens={home?.specimens ?? []} initialSites={home?.sites ?? []} />
      </Suspense>
    </div>
  );
}
