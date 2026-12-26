import { Leaderboard } from "@/components/Leaderboard";
import { PageIntro } from "@/components/ui";
import { pageMetadata } from "@/lib/metadata";

export const metadata = pageMetadata("/leaderboard", "Disclosure gap leaderboard", "Major generic makers, the BSI wastewater certificates they hold, and the share of their US antibiotic products that no certificate in our reviewed set covers.");

export default function Page() {
  return (
    <>
      <PageIntro title="Which big makers have the widest disclosure gap?">
        The gap looks only at antibiotics in the US index. It is the share of a company’s antibiotic NDC and factory
        pairs that no certificate in our reviewed BSI set covers. It measures missing proof, not pollution. Company-wide
        disclosure, and certificates held at other sites, are shown beside it and do not lower it.
      </PageIntro>
      <Leaderboard />
    </>
  );
}
