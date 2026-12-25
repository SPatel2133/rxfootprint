import type { Metadata } from "next";
import { Auditor } from "@/components/Auditor";
import { PageIntro } from "@/components/ui";

export const metadata: Metadata = {
  title: "Formulary audit",
  description: "Check a hospital formulary or tender list against public records of who made each drug and what they disclose.",
};

export default function Page() {
  return (
    <>
      <PageIntro title="Audit a hospital formulary or tender">
        See which factories stand behind each line, which makers disclose how they control antibiotic wastewater, and
        which do not. Then export the report, and write to suppliers about what is still open.
      </PageIntro>
      <Auditor />
    </>
  );
}
