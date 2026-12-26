import { Glossary } from "@/components/Glossary";
import { HotspotExplorer } from "@/components/HotspotExplorer";
import { Methodology } from "@/components/Methodology";
import { OpenData } from "@/components/OpenData";
import { PathwayDiagram } from "@/components/PathwayDiagram";
import { PolicyTimeline } from "@/components/PolicyTimeline";
import { SectionTabs } from "@/components/SectionTabs";
import { PageIntro } from "@/components/ui";
import { WatershedEvidence } from "@/components/WatershedEvidence";
import { hasDataPackage, readMeta } from "@/lib/buildFiles";
import { bibtex, datasetJsonLd, jsonLdText } from "@/lib/dataset";
import { pageMetadata } from "@/lib/metadata";
import { baseUrl, publicUrl } from "@/lib/site";

export const metadata = pageMetadata(
  "/hotspots",
  "Pollution hotspots and methods",
  "Regions where published studies examined pharmaceutical pollution, how antibiotic wastewater reaches people, WHO’s Good and Stringent levels, a glossary, and how RxFootprint attributes evidence.",
);

export default function Page() {
  const meta = readMeta();
  const hasPackage = hasDataPackage();
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(datasetJsonLd(meta, baseUrl(), hasPackage)) }} />
      <PageIntro title="Where researchers have tested for drug pollution">
        Medicines are made in these regions, and researchers have sampled the water. The findings describe places. They do not
        show that any one factory polluted.
      </PageIntro>
      <SectionTabs
        tabs={[
          {
            id: "regions", label: "Regions", sections: [["regions", "Study regions"], ["global-rivers", "Global rivers"]],
            content: (
              <>
                {/* The anchor sits here so it exists while the regions load, and in a build that has none. */}
                <div id="regions" className="scroll-mt-28">
                  <HotspotExplorer />
                </div>
                <WatershedEvidence />
              </>
            ),
          },
          {
            id: "methods", label: "Methods & Standards",
            sections: [["pathway", "Pathway"], ["methodology", "Methodology"], ["who-levels", "WHO levels"], ["sources", "Sources"], ["reuse", "Reuse"], ["glossary", "Glossary"]],
            content: (
              <>
                <PathwayDiagram />
                <Methodology />
                <Glossary />
              </>
            ),
          },
          {
            id: "policy", label: "Policy & Open Data", sections: [["policy", "Policy timeline"], ["open-data", "Open data"]],
            content: (
              <>
                <PolicyTimeline />
                <OpenData bibtex={bibtex(meta, publicUrl())} hasPackage={hasPackage} />
              </>
            ),
          },
        ]}
      />
    </>
  );
}
