import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { validateCanada } from "./canada/datasets";
import type { CanadaMeta } from "./canada/types";
import type { CitedMeta } from "./dataset";
import { accountabilityFindings, headline } from "./findings";
import type { Drug, Factory } from "./types";

/** Server code only. Every page that uses these is prerendered, so the files are read once, at build. */
const DATA = path.join(process.cwd(), "public", "data");

export const hasDataPackage = (): boolean => existsSync(path.join(DATA, "datapackage.json"));

/** Empty when the pipeline has not run, so the build still succeeds. */
export function readMeta(): CitedMeta {
  try {
    return JSON.parse(readFileSync(path.join(DATA, "meta.json"), "utf8")) as CitedMeta;
  } catch {
    return {};
  }
}

/** The home page headline, worked out at build time so it is in the HTML and does not move the page when the index loads. */
export function readHeadline(): string | null {
  try {
    return headline(accountabilityFindings(JSON.parse(readFileSync(path.join(DATA, "search_index.json"), "utf8")) as Drug[]));
  } catch {
    return null;
  }
}

export function readFactories(): Factory[] {
  try {
    return Object.values(JSON.parse(readFileSync(path.join(DATA, "factories.json"), "utf8")) as Record<string, Factory>);
  } catch {
    return [];
  }
}

/** Null when the Canadian files are missing or malformed. The page then leaves those figures out. */
export function readCanadaMeta(): CanadaMeta | null {
  try {
    return validateCanada("meta", JSON.parse(readFileSync(path.join(DATA, "canada", "meta.json"), "utf8")));
  } catch {
    return null;
  }
}
