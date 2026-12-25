import type { Metadata } from "next";
import { HotspotExplorer } from "@/components/HotspotExplorer";
import { Methodology } from "@/components/Methodology";
import { PageIntro } from "@/components/ui";

export const metadata: Metadata = {
  title: "Pollution hotspots and methods",
  description: "Regions where published studies examined pharmaceutical pollution, and how RxFootprint attributes evidence.",
};

export default function Page() {
  return (
    <>
      <PageIntro title="Where researchers have tested for drug pollution">
        These regions make medicines sold in the US, and researchers have sampled their water. The findings describe
        places. They do not show that any one factory polluted.
      </PageIntro>
      <HotspotExplorer />
      <Methodology />
    </>
  );
}
