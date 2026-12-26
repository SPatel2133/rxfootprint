import { CanadaAuditor } from "@/components/CanadaAuditor";
import { CanadianWaterEvidence, TransparencyTable } from "@/components/CanadaPolicy";
import { DinLookup } from "@/components/DinLookup";
import { GpoInsertPanel } from "@/components/GpoInsertPanel";
import { SectionTabs } from "@/components/SectionTabs";
import { PageIntro, Source } from "@/components/ui";
import { readCanadaMeta, readHeadline } from "@/lib/buildFiles";
import { pageMetadata } from "@/lib/metadata";

const base = pageMetadata(
  "/canada",
  "Canada: DIN lookup and formulary audit",
  "Look up a Canadian DIN, audit a hospital formulary, and write English or French supplier disclosure requests and GPO RFP questions. Canada does not publish the factory behind a DIN.",
);
export const metadata = { ...base, openGraph: { ...base.openGraph, locale: "en_CA" } };

export default function Page() {
  return (
    <>
      {/* No preload of the DIN index: a prefetched link to this page would pull it into every US page. */}
      <PageIntro title="Health Canada requires importers to list the foreign buildings that make their drugs. Hospitals cannot see that list.">
        Look up a Canadian DIN, audit a hospital formulary, and generate English or French supplier disclosure requests and GPO RFP questions.
      </PageIntro>
      <SectionTabs
        label="RxFootprint Canada"
        tabs={[
          { id: "lookup", label: "DIN lookup", sections: [["din-lookup", "DIN lookup"]], content: <DinLookup /> },
          { id: "audit", label: "DIN formulary audit", sections: [["din-audit", "DIN formulary audit"]], content: <CanadaAuditor /> },
          {
            id: "gpo", label: "GPO RFP insert & policy",
            sections: [["gpo-insert", "RFP insert"], ["transparency", "Canada, US and EU"], ["water-evidence", "Canadian water evidence"]],
            content: (
              <>
                <GpoInsertPanel />
                <TransparencyTable usGap={readHeadline()} />
                <CanadianWaterEvidence meta={readCanadaMeta()} />
              </>
            ),
          },
        ]}
      />
      <p className="shell mt-12 text-[13px] text-ink-2">
        Product records come from Health Canada’s Drug Product Database. Contains information licensed under the{" "}
        <Source href="https://open.canada.ca/en/open-government-licence-canada">Open Government Licence – Canada</Source>.
      </p>
    </>
  );
}
