import { SiteLink } from "@/components/SiteLink";

export default function NotFound() {
  return (
    <div className="shell py-20">
      <h1 className="text-3xl font-semibold">This page does not exist</h1>
      <p className="mt-3 text-ink-2">The address may be mistyped, or the page may have moved.</p>
      <SiteLink href="/" className="btn btn-primary mt-6">
        Look up a drug
      </SiteLink>
    </div>
  );
}
