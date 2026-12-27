"use client";

import { dataOf, useDataset } from "@/lib/data";
import { date } from "@/lib/format";
import { SiteLink } from "./SiteLink";

export function SiteFooter() {
  const meta = dataOf(useDataset("meta").state);
  return (
    <footer className="on-obsidian mt-16">
      <div className="shell flex flex-col gap-2 py-10 text-sm text-ink-2 sm:flex-row sm:justify-between">
        <p className="max-w-[60ch]">
          Built from public records. Not medical advice. Never stop or switch a prescribed medicine without asking a
          clinician or pharmacist.
        </p>
        <p className="shrink-0">
          {meta && <>Data built {date(meta.generated_at)}. </>}
          <SiteLink href="/hotspots#methodology" className="link">
            Methods and sources
          </SiteLink>
        </p>
      </div>
    </footer>
  );
}
