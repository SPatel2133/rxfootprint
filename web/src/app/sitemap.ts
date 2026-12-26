import type { MetadataRoute } from "next";
import { readMeta } from "@/lib/buildFiles";
import { baseUrl } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = readMeta().generated_at?.slice(0, 10);
  return ["/", "/audit", "/leaderboard", "/hotspots", "/canada"].map((path) => ({
    url: `${baseUrl()}${path}`,
    ...(lastModified ? { lastModified } : {}),
  }));
}
