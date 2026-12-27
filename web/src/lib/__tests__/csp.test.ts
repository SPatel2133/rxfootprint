import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import config from "../../../next.config";
import { STREET_STYLE, TILE_HOST } from "../map";

const rules = await config.headers!();
const directives = (source: string) => {
  const csp = rules.find((r) => r.source === source)!.headers.find((h) => h.key === "Content-Security-Policy")!.value;
  return Object.fromEntries(csp.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1).join(" ")]));
};
const STRICT = {
  "default-src": "'self'",
  "script-src": "'self' 'unsafe-inline'",
  "style-src": "'self' 'unsafe-inline'",
  "img-src": "'self' data:",
  "connect-src": "'self'",
  "form-action": "'self'",
  "object-src": "'none'",
  "base-uri": "'self'",
  "frame-ancestors": "'none'",
  "worker-src": "'none'",
};

it("sends a restrictive CSP that still lets prerendered Next.js pages run", () => {
  expect(directives("/:path*")).toEqual(STRICT);
});

it("lets /map and its worker reach the tile host, and nothing else beyond that", () => {
  const map = { ...STRICT, "connect-src": `'self' ${TILE_HOST}`, "worker-src": "'self'" };
  expect(directives("/map")).toEqual(map);
  expect(directives("/maplibre-gl-csp-worker.js")).toEqual(map);
  expect(STREET_STYLE.startsWith(`${TILE_HOST}/`)).toBe(true);
});

it("names an outside host and a policy of its own for no other address", () => {
  const open = rules.filter((r) => r.headers.some((h) => h.key === "Content-Security-Policy" && /https?:|blob:/.test(h.value)));
  expect(open.map((r) => r.source)).toEqual(["/map", "/maplibre-gl-csp-worker.js"]);
  // The last rule that matches wins, so the wide one has to come first.
  expect(rules[0]!.source).toBe("/:path*");
});

it("serves the worker of the installed MapLibre, whose version is pinned", () => {
  const { dependencies } = JSON.parse(readFileSync("package.json", "utf8")) as { dependencies: Record<string, string> };
  expect(dependencies["maplibre-gl"]).toMatch(/^6\.\d+\.\d+$/);
  const installed = readFileSync(createRequire(import.meta.url).resolve("maplibre-gl/dist/maplibre-gl-worker.mjs"), "utf8");
  expect(readFileSync("public/maplibre-gl-csp-worker.js", "utf8")).toBe(installed.replace(/\n\/\/# sourceMappingURL=\S+\s*$/, "\n"));
});

it("turns off the camera, microphone and location for every page", () => {
  expect(rules.find((r) => r.source === "/:path*")!.headers).toContainEqual({ key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" });
});
