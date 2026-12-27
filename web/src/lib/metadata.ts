import type { Metadata } from "next";

/** One source for a page's title, description, canonical address and link preview, so they cannot disagree. */
export function pageMetadata(path: string, title: string | null, description: string, options: { image?: string; imageAlt?: string } = {}): Metadata {
  const shown = title ? `${title} · RxFootprint` : HOME_TITLE;
  const { image = "/og/home.png", imageAlt = shown } = options;
  return {
    ...(title ? { title } : {}),
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website", siteName: "RxFootprint", locale: "en_US", url: path, title: shown, description,
      images: [{ url: image, width: 1200, height: 630, type: "image/png", alt: imageAlt }],
    },
    twitter: { card: "summary_large_image", title: shown, description, images: [image] },
  };
}

export const HOME_TITLE = "RxFootprint: who made the medicine in your cabinet?";
export const HOME_DESCRIPTION =
  "Look up everyday US prescription drugs and antibiotics to see which factories FDA data links to them and where public environmental accountability stops.";
