import { expect, it } from "vitest";
import config from "../../../next.config";

it("sends a restrictive CSP that still lets prerendered Next.js pages run", async () => {
  const rules = await config.headers!();
  const csp = rules.find((r) => r.source === "/:path*")!.headers.find((h) => h.key === "Content-Security-Policy")!.value;
  const directives = new Map(csp.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1).join(" ")]));
  expect(Object.fromEntries(directives)).toEqual({
    "default-src": "'self'",
    "script-src": "'self' 'unsafe-inline'",
    "style-src": "'self' 'unsafe-inline'",
    "img-src": "'self' data:",
    "connect-src": "'self'",
    "form-action": "'self'",
    "object-src": "'none'",
    "base-uri": "'self'",
    "frame-ancestors": "'none'",
  });
});

it("turns off the camera, microphone and location for every page", async () => {
  const { headers } = (await config.headers!()).find((r) => r.source === "/:path*")!;
  expect(headers).toContainEqual({ key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" });
});
