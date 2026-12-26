import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { CitedMeta } from "./dataset";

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
