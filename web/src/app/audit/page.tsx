import { Auditor } from "@/components/Auditor";
import { PageIntro } from "@/components/ui";
import { pageMetadata } from "@/lib/metadata";

export const metadata = pageMetadata("/audit", "Formulary audit", "Check a hospital formulary or tender list against public records of who made each drug and what they disclose.", {
  image: "/og/audit.png",
  imageAlt: "Audit your hospital or clinic formulary in your browser, with no uploads. The reference index holds factory-linked and unlinked US prescription products.",
});

export default function Page() {
  return (
    <>
      <link rel="preload" href="/data/search_index.json" as="fetch" crossOrigin="anonymous" />
      <PageIntro title="Audit a hospital formulary or tender">
        See which factories stand behind each line, which makers disclose how they control antibiotic wastewater, and
        where we found nothing. Then export the report, and write to suppliers about what is still open.
      </PageIntro>
      <Auditor />
    </>
  );
}
