import type { BuildMode } from "./types";

/** From meta.json. Missing in older builds, which were all full, and while the file loads. */
export type Mode = BuildMode | null | undefined;

/**
 * An FDA-only build never opens BSI, AMR Benchmark, WHO, AMRIA or regional study
 * sources. Nothing about them may be shown as searched for and not found.
 */
export const isFdaOnly = (mode: Mode): boolean => mode === "fda_only";

export const FDA_ONLY_SCOPE =
  "This is an FDA-only build. It does not load BSI certificates, the AMR Benchmark, WHO or AMRIA discharge targets, or regional studies, so it cannot say whether any exist for a product or site.";
