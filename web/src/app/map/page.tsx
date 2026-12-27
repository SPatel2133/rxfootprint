import { FactoryMap } from "@/components/map/FactoryMap";
import { readFactories, readMeta } from "@/lib/buildFiles";
import { precisionSkew } from "@/lib/map";
import { pageMetadata } from "@/lib/metadata";

export const metadata = pageMetadata(
  "/map",
  "Factory map",
  "A map of the FDA-registered factories linked to US generic drugs, with how closely each place is known and what each site has disclosed about antibiotic wastewater.",
  { image: "/og/map.png", imageAlt: "A world map of the FDA-registered factories linked to US generic drugs, with counts of the sites placed at street level, at city level and not at all." },
);

export default function Page() {
  return (
    <>
      {/* Fetched with the page instead of after its scripts. MapLibre itself loads later, and only here. */}
      <link rel="preload" href="/data/factories.json" as="fetch" crossOrigin="anonymous" />
      <FactoryMap initialGeo={readMeta().geo_summary ?? null} initialSkew={precisionSkew(readFactories())} />
    </>
  );
}
