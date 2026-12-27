"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const isMap = (path: string | null) => path !== null && /^\/map(?:[/?#]|$)/.test(path);

/**
 * A link that loads a new document on the way into and out of /map. That page
 * has its own content security policy, and a client-side navigation would keep
 * the old one: the map could load no tiles, and the next page could reach the
 * tile host. A plain link also never prefetches the map.
 */
export function SiteLink({ href, children, ...rest }: Omit<React.ComponentProps<"a">, "href"> & { href: string }) {
  const path = usePathname();
  if (isMap(path) || isMap(href)) {
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} {...rest}>
      {children}
    </Link>
  );
}

/**
 * To the sites of one product, or to one site. On /audit and /cabinet it names
 * the product after a hash, which the browser never sends to the server. On
 * /audit it also opens a new tab, so the reader keeps their list.
 */
export function MapLink({ fei, ndc, children, ...rest }: Omit<React.ComponentProps<"a">, "href"> & { fei?: string; ndc?: string }) {
  const path = usePathname();
  const audit = path === "/audit";
  const query = new URLSearchParams({ ...(ndc ? { ndc } : {}), ...(fei ? { fei } : {}) });
  return (
    <a href={`/map${audit || path === "/cabinet" ? "#" : "?"}${query}`} {...(audit ? { target: "_blank", rel: "noreferrer" } : {})} {...rest}>
      {children}
      {audit && <span className="sr-only"> (opens in a new tab)</span>}
    </a>
  );
}
