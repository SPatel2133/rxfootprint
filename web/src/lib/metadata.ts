import type { Metadata } from "next";

/** One source for a page's title, description, canonical address and link preview, so they cannot disagree. */
export function pageMetadata(path: string, title: string | null, description: string): Metadata {
  const shown = title ? `${title} · RxFootprint` : HOME_TITLE;
  return {
    ...(title ? { title } : {}),
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: "RxFootprint", locale: "en_US", url: path, title: shown, description },
    twitter: { card: "summary", title: shown, description },
  };
}

export const HOME_TITLE = "RxFootprint: who made this drug, and what they disclose";
export const HOME_DESCRIPTION =
  "Look up a US generic to see which factories FDA data links to it and what they have disclosed about antibiotic wastewater.";
