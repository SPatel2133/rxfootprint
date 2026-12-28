import type { Mode } from "@/lib/buildMode";
import { licenseTerms } from "@/lib/licensing";
import type { Meta } from "@/lib/types";
import { Source } from "./ui";

/** One licence per source, because no single one covers the files. Laid out as a list so that it stacks on a phone. */
export function ReuseTerms({ licensing, buildMode }: { licensing: Meta["data_licensing"]; buildMode?: Mode }) {
  return (
    <ul aria-label="Reuse terms by source" className="card mt-3 divide-y divide-line text-sm">
      {licenseTerms(licensing, buildMode).map((t) => (
        <li key={t.id} data-license={t.id} className="grid gap-x-6 gap-y-0.5 px-4 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)]">
          <span className="min-w-0 font-medium wrap-anywhere">{t.source}</span>
          <span className="min-w-0 wrap-anywhere">
            <Source href={t.url}>{t.license}</Source>
          </span>
          <span className="min-w-0 text-ink-2 wrap-anywhere">{t.terms}</span>
        </li>
      ))}
    </ul>
  );
}
