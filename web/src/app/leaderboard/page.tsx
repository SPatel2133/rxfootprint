import type { Metadata } from "next";
import { Leaderboard } from "@/components/Leaderboard";
import { PageIntro } from "@/components/ui";

export const metadata: Metadata = {
  title: "Disclosure gap leaderboard",
  description: "Major generic makers ranked by the share of their US antibiotic products that no verified BSI wastewater certificate covers.",
};

export default function Page() {
  return (
    <>
      <PageIntro title="Which big makers have the widest disclosure gap?">
        The gap looks only at antibiotics in the US index. It is the share of a company’s antibiotic NDC and factory
        pairs that no verified BSI certificate covers. It measures missing proof, not pollution. Company-wide disclosure
        is shown beside it and does not lower it.
      </PageIntro>
      <Leaderboard />
    </>
  );
}
