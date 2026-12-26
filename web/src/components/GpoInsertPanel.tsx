"use client";

import { useMemo, useState } from "react";
import { GPO_DISCLAIMER, GPO_TEXT, gpoInsert, maxPoints, pointsText } from "@/lib/canada/gpoInsert";
import type { Lang } from "@/lib/canada/types";
import { LanguageToggle, TextActions } from "./CanadaLetter";

export function GpoInsertPanel() {
  const [lang, setLang] = useState<Lang>("en");
  const text = useMemo(() => gpoInsert(lang), [lang]);
  const t = GPO_TEXT[lang];
  return (
    <section id="gpo-insert" className="shell scroll-mt-28">
      <h2 className="text-[26px] font-semibold sm:text-3xl">Four questions for the next antibiotic tender</h2>
      <p className="mt-3 max-w-[70ch] text-ink-2 sm:text-base">
        Hospitals mostly buy through a group. This page puts the disclosure request where it carries weight: beside the ESG and water stewardship items in the group’s RFP. Effluent verification carries 4 of the 10 points.
      </p>
      <div className="card mt-6 max-w-[860px] overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <LanguageToggle lang={lang} onChange={setLang} label="RFP insert language" />
          <TextActions text={text} filename={`gpo-rfp-insert-${lang}.md`} type="text/markdown" copyLabel="Copy RFP insert" downloadLabel="Download .md" />
        </div>
        <article lang={lang === "fr" ? "fr-CA" : "en-CA"} aria-label="RFP insert" className="p-5 sm:p-8">
          <h3 className="text-xl font-semibold">{t.title}</h3>
          <p className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-950">{GPO_DISCLAIMER[lang]}</p>
          <p className="mt-4 text-sm">{t.use}</p>
          <p className="mt-2 text-sm font-medium">{t.applies}</p>
          <ol className="mt-5 space-y-5">
            {t.questions.map((q, i) => (
              <li key={q.title}>
                <h4 className="font-semibold">
                  {i + 1}. {q.title} <span className="font-normal text-ink-2">({lang === "fr" ? "maximum" : "up to"} {pointsText(maxPoints(q), lang)})</span>
                </h4>
                <p className="mt-1 text-sm">{q.ask}</p>
                <dl className="mt-2 divide-y divide-line border-y border-line text-sm">
                  {q.score.map((s) => (
                    <div key={s.points} className="grid grid-cols-[72px_minmax(0,1fr)] gap-3 py-1.5">
                      <dt className="font-medium">{pointsText(s.points, lang)}</dt>
                      <dd className="text-ink-2">{s.for}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ol>
          <h4 className="mt-6 font-semibold">{t.headings.ground}</h4>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-2">
            {t.ground.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        </article>
      </div>
    </section>
  );
}
