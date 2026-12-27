// Copies MapLibre's worker into public/, so /map can start it from our own origin and the CSP needs no blob: worker.
// Runs before every build and dev server. The copy is committed too, like the other generated files.
// MapLibre 6 ships one module worker, maplibre-gl-worker.mjs, in place of the maplibre-gl-csp-worker.js of version 5.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const source = createRequire(import.meta.url).resolve("maplibre-gl/dist/maplibre-gl-worker.mjs");
// Without its last line, which points to a source map that we do not serve.
const worker = readFileSync(source, "utf8").replace(/\n\/\/# sourceMappingURL=\S+\s*$/, "\n");
writeFileSync(new URL("../public/maplibre-gl-csp-worker.js", import.meta.url), worker);
console.log(`maplibre-gl-csp-worker.js ${(worker.length / 1024).toFixed(0)} kB`);
