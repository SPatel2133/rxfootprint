import { Glossary } from "@/components/Glossary";
import { HotspotExplorer } from "@/components/HotspotExplorer";
import { Methodology } from "@/components/Methodology";
import { OpenData } from "@/components/OpenData";
import { PathwayDiagram } from "@/components/PathwayDiagram";
import { PolicyTimeline } from "@/components/PolicyTimeline";
import { SectionTabs } from "@/components/SectionTabs";
import { PageIntro } from "@/components/ui";
import { WatershedEvidence } from "@/components/WatershedEvidence";
import { isFdaOnly } from "@/lib/buildMode";
import { hasDataPackage, readMeta } from "@/lib/buildFiles";
import { bibtex, datasetJsonLd, jsonLdText } from "@/lib/dataset";
import { pageMetadata } from "@/lib/metadata";
import { baseUrl, publicUrl } from "@/lib/site";

export const metadata = pageMetadata(
  "/hotspots",
  "Affected communities & water studies",
  `Places where researchers tested water near drug manufacturing, river surveys, EPA solvent cleanups and US state permit records, how antibiotic wastewater reaches people, ${
    isFdaOnly(readMeta().build_mode) ? "" : "WHO’s Good and Stringent levels, "
  }a glossary, and how RxFootprint attributes evidence.`,
);

export default function Page() {
  const meta = readMeta();
  const hasPackage = hasDataPackage();
  const fdaOnly = isFdaOnly(meta.build_mode);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdText(datasetJsonLd(meta, baseUrl(), hasPackage)) }} />
      <PageIntro title="Affected communities & water studies">
        {fdaOnly
          ? "This FDA-only build loads no regional studies. The methods, standards and policy history are below."
          : "Studies of water near drug factories and in mixed city and industrial rivers, EPA solvent cleanups in Puerto Rico, river surveys across the Global South, and permit records for seven US states. Regional records describe places. They cannot be attributed to one factory."}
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
            sections: [["pathway", "Pathway"], ["methodology", "Methodology"], ...(fdaOnly ? [] : [["who-levels", "WHO levels"] as const]), ["sources", "Sources"], ["reuse", "Reuse"], ["glossary", "Glossary"]],
            content: (
              <>
                <PathwayDiagram />
                <Methodology buildMode={meta.build_mode} />
                <Glossary />
              </>
            ),
          },
          {
            id: "policy", label: "Policy & Open Data", sections: [["policy", "Policy timeline"], ["open-data", "Open data"]],
            content: (
              <>
                <PolicyTimeline />
                <OpenData bibtex={bibtex(meta, publicUrl())} hasPackage={hasPackage} licensing={meta.data_licensing} buildMode={meta.build_mode} />
              </>
            ),
          },
        ]}
      />
    </>
  );
}
