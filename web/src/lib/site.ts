/**
 * The public address, for canonical links, the sitemap and structured data.
 * Server code only: Vercel's variable does not reach the browser bundle.
 * Null when the deployment does not say, so nothing prints a made-up address.
 */
export function publicUrl(env: Record<string, string | undefined> = process.env): string | null {
  const host = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const url = env.NEXT_PUBLIC_SITE_URL?.trim() || (host ? `https://${host}` : "");
  return URL.canParse(url) ? new URL(url).origin : null;
}

/** Same, with a local fallback where Next.js requires an absolute URL. */
export const baseUrl = (): string => publicUrl() ?? "http://localhost:3000";
