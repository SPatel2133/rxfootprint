import { Leaderboard } from "@/components/Leaderboard";
import { PageIntro } from "@/components/ui";
import { pageMetadata } from "@/lib/metadata";

export const metadata = pageMetadata("/leaderboard", "Disclosure leaderboard", "Major antibiotic makers, ordered by who can read their wastewater results and by the BSI certificates they hold.");

export default function Page() {
  return (
    <>
      <PageIntro title="Which big makers let the public see their wastewater results?">
        Some companies publish their antibiotic wastewater results. Others give them only to the AMR Benchmark, in confidence,
        or to no one. This list puts the most open first, then counts verified BSI certificates. It measures openness, not
        pollution.
      </PageIntro>
      <Leaderboard />
    </>
  );
}
