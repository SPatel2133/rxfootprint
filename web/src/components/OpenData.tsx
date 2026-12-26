"use client";

import { Check, Copy, Download } from "lucide-react";
import type { Mode } from "@/lib/buildMode";
import { dataOf, useDataset } from "@/lib/data";
import type { Meta } from "@/lib/types";
import { useCopy } from "@/lib/useCopy";
import { ReuseTerms } from "./ReuseTerms";

export function OpenData({ bibtex, hasPackage, licensing, buildMode }: { bibtex: string; hasPackage: boolean; licensing?: Meta["data_licensing"]; buildMode?: Mode }) {
  const meta = dataOf(useDataset("meta").state);
  const { copied, copy } = useCopy(bibtex);
  return (
    <section id="open-data" className="shell mt-16 scroll-mt-28">
      <div className="card grid gap-x-10 gap-y-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div>
          <h2 className="text-xl font-semibold">Open data and citation</h2>
          <p className="mt-2 text-ink-2">
            Every page reads static JSON files that you can download. The data package lists each file, its fields and its
            sources.
          </p>
          <p className="mt-2 text-ink-2">
            The files mix sources with different terms, and some allow noncommercial use only. The terms of each source are below.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {hasPackage && (
              <a href="/data/datapackage.json" download className="btn btn-primary">
                <Download className="size-4" aria-hidden="true" /> Data package (JSON)
              </a>
            )}
            <a href="/data/meta.json" download className="btn">
              <Download className="size-4" aria-hidden="true" /> Sources and counts
            </a>
          </div>
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">Cite this dataset</h3>
            <button type="button" className="btn" onClick={() => void copy()}>
              {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
              {copied ? "Copied" : "Copy BibTeX"}
            </button>
          </div>
          <pre tabIndex={0} aria-label="BibTeX entry" className="mt-3 overflow-x-auto rounded-md border border-line bg-canvas p-3 font-mono text-xs leading-relaxed">
            {bibtex}
          </pre>
          <p role="status" className={copied === false ? "mt-2 text-sm text-ink-2" : "sr-only"}>
            {copied === false ? "Your browser blocked copying. Select the text instead." : copied ? "BibTeX copied" : ""}
          </p>
        </div>
      </div>
      <h3 className="mt-8 text-lg font-semibold">Reuse terms by source</h3>
      <ReuseTerms licensing={meta?.data_licensing ?? licensing} buildMode={meta?.build_mode ?? buildMode} />
    </section>
  );
}
