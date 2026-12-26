"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { GLOSSARY, glossaryAnchor } from "@/lib/glossary";

/**
 * A quiet link from a label to its glossary entry. On /audit it opens a new tab,
 * because leaving that page would drop the reader's list, which lives only there.
 */
export function Term({ id, children }: { id: string; children: React.ReactNode }) {
  const path = usePathname();
  const entry = GLOSSARY.find((e) => e.id === id);
  if (!entry) return <>{children}</>;
  const hash = `#${glossaryAnchor(id)}`;
  const props = { className: "term", title: entry.full ?? entry.term };
  if (path === "/hotspots") return <a href={hash} {...props}>{children}</a>;
  if (path === "/audit") {
    return (
      <a href={`/hotspots${hash}`} target="_blank" rel="noreferrer" {...props}>
        {children}
        <span className="sr-only"> (glossary, opens in a new tab)</span>
      </a>
    );
  }
  return <Link href={`/hotspots${hash}`} {...props}>{children}</Link>;
}
