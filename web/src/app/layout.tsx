import type { Metadata, Viewport } from "next";
import { BuildModeBanner, FixtureBanner } from "@/components/FixtureBanner";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { HOME_DESCRIPTION, HOME_TITLE } from "@/lib/metadata";
import { baseUrl } from "@/lib/site";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(baseUrl()),
  applicationName: "RxFootprint",
  description: HOME_DESCRIPTION,
  title: { default: HOME_TITLE, template: "%s · RxFootprint" },
};

export const viewport: Viewport = { themeColor: "#FAFAFA" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col antialiased">
        <a href="#main" className="btn sr-only z-50 focus:not-sr-only focus:absolute focus:top-2 focus:left-2">
          Skip to content
        </a>
        <SiteHeader />
        <FixtureBanner />
        <BuildModeBanner />
        <main id="main" className="flex-1">
          {children}
        </main>
        <SiteFooter />
      </body>
    </html>
  );
}
