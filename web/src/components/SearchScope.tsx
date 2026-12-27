import { SiteLink } from "./SiteLink";

/** What the search box does and does not reach, beside the box itself. */
export function SearchScope() {
  return (
    <p className="mt-2 text-[13px] text-ink-2">
      Prescription products, mostly generics. Over-the-counter drugs and many brand-name drugs are not covered.{" "}
      <SiteLink href="/hotspots#methodology" className="link font-medium whitespace-nowrap text-ink">How we know</SiteLink>
    </p>
  );
}
