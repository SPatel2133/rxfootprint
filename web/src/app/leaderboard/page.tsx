import { Leaderboard } from "@/components/Leaderboard";
import { PageIntro } from "@/components/ui";
import { pageMetadata } from "@/lib/metadata";

export const metadata = pageMetadata("/leaderboard", "Company openness", "Major antibiotic makers, ordered by who can read their wastewater results and by the BSI certificates they hold.");

export default function Page() {
  return (
    <>
      <PageIntro title="Company openness on antibiotic wastewater">
        It measures openness, not pollution. Makers that publish their wastewater results come first.
      </PageIntro>
      <Leaderboard />
    </>
  );
}
