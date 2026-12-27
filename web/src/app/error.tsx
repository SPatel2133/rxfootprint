"use client";

import { RotateCw } from "lucide-react";
import { useEffect } from "react";
import { SiteLink } from "@/components/SiteLink";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error); // stays in this browser: the app has no endpoint to report to
  }, [error]);
  return (
    <div role="alert" className="shell py-20">
      <h1 className="text-3xl font-semibold">Something went wrong on this page</h1>
      <p className="mt-3 max-w-[65ch] text-ink-2">
        The page stopped before it finished, so what it showed may be incomplete. Try it again. If you were auditing a list, you
        may need to load the list again, because it was only ever held in this tab.
      </p>
      <div className="mt-6 flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary" onClick={reset}>
          <RotateCw className="size-4" aria-hidden="true" /> Try again
        </button>
        <SiteLink href="/" className="btn">
          Look up a drug
        </SiteLink>
      </div>
      {error.digest && <p className="mt-6 text-sm text-ink-2">Reference: <span className="font-mono">{error.digest}</span></p>}
    </div>
  );
}
