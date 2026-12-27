import path from "node:path";
import type { NextConfig } from "next";

/**
 * Backs the /audit privacy promise. What it does: the page cannot send data to
 * another origin through fetch, XHR, WebSocket, EventSource or sendBeacon
 * (connect-src), a form post (form-action), or an image, font, frame or script
 * URL (default-src, img-src).
 *
 * What it does not do: stop requests to our own origin (the app has no endpoint
 * that accepts uploads), stop a link or script from navigating the tab, cover
 * WebRTC, or block injected inline scripts. Next.js puts inline scripts in prerendered pages, and
 * allowing only those needs a per-request nonce, which would end static rendering.
 */
const policy = (connect: string, workers: string) => [
  "default-src 'self'",
  // React needs eval for error stacks in `next dev` only.
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  `connect-src ${connect}`,
  "form-action 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  `worker-src ${workers}`,
].join("; ");

/**
 * The one exception. /map loads street tiles from this host once a reader zooms
 * in. A document keeps the policy it was loaded with, so every link into or out
 * of /map is a plain <a>: a next/link would carry one page's policy to the other.
 *
 * MapLibre fetches tiles in a worker, and a worker obeys the policy sent with its
 * own script, so that file needs the same exception. No blob: worker is allowed.
 */
const CSP = policy("'self'", "'none'"); // no workers, so no other page can borrow that one
const MAP_CSP = policy("'self' https://tiles.openfreemap.org", "'self'");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  turbopack: {
    root: path.resolve(import.meta.dirname),
    // Without this the build carries unused copies of all MapLibre files. The loader says why.
    rules: { "**/maplibre-gl/dist/maplibre-gl.mjs": { loaders: [path.resolve(import.meta.dirname, "scripts/maplibre-loader.cjs")] } },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: CSP },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      // A later rule replaces an earlier one that sets the same header.
      { source: "/map", headers: [{ key: "Content-Security-Policy", value: MAP_CSP }] },
      { source: "/maplibre-gl-csp-worker.js", headers: [{ key: "Content-Security-Policy", value: MAP_CSP }] },
      {
        source: "/data/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=0, must-revalidate" }],
      },
    ];
  },
};

export default nextConfig;
