"use client";

import { FDA_ONLY_SCOPE, isFdaOnly } from "@/lib/buildMode";
import { useBuildMode, useDataset } from "@/lib/data";

/** Shown on every page while the development fixture stands in for pipeline output. */
export function FixtureBanner() {
  const { state } = useDataset("meta");
  if (state.status !== "ready" || !state.fallback) return null;
  return (
    <div role="status" className="border-b border-amber-300 bg-amber-50 text-sm text-amber-900">
      <p className="shell py-2">
        <strong className="font-semibold">Development fixture, not real data.</strong> No pipeline output was found in{" "}
        <code className="font-mono text-[13px]">public/data</code>. Run the pipeline, then reload.
      </p>
    </div>
  );
}

/** Shown on every page of a build that leaves sources out, so a gap is never read as a search that found nothing. */
export function BuildModeBanner() {
  if (!isFdaOnly(useBuildMode())) return null;
  return (
    <div role="status" className="border-b border-amber-300 bg-amber-50 text-sm text-amber-950">
      <p className="shell py-2">{FDA_ONLY_SCOPE}</p>
    </div>
  );
}
