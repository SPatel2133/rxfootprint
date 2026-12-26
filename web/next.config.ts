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
const CSP = [
  "default-src 'self'",
  // React needs eval for error stacks in `next dev` only.
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  turbopack: { root: path.resolve(import.meta.dirname) },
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
      {
        source: "/data/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=0, must-revalidate" }],
      },
    ];
  },
};

export default nextConfig;
