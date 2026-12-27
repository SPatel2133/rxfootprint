"use client";

import { isFdaOnly, type Mode } from "@/lib/buildMode";
import { dataOf, useDataset } from "@/lib/data";
import { date, plural } from "@/lib/format";
import { LOT_NOTE } from "@/lib/spl";
import { LEVEL_INFO, tierInfo, TIERS } from "@/lib/tiers";
import type { AttributionLevel } from "@/lib/types";
import { AMRIA_PNEC_URL, WHO_GUIDANCE_URL } from "@/lib/pnec";
import { ReuseTerms } from "./ReuseTerms";
import { Term } from "./Term";
import { WhoLevels } from "./WhoLevels";
import { LevelTag, LoadError, Skeleton, Source, TierBadge } from "./ui";

const LEVELS: { level: AttributionLevel; examples: string }[] = [
  {
    level: "facility_verified",
    examples:
      "A BSI Kitemark certificate for a named site, or a US EPA record matched to the same firm, street, city and ZIP.",
  },
  {
    level: "company_disclosed",
    examples: "A company’s assessment in the Access to Medicine Foundation AMR Benchmark, or its own published report. A subsidiary earns nothing from a parent’s report that does not say it covers the site.",
  },
  {
    level: "regional_hotspot_context",
    examples: "Peer-reviewed water sampling around an industrial area where the site’s registered address falls.",
  },
];

const LIMITS = [
  ["Undisclosed is not dirty.", "It means we found no public disclosure and the site is not in our reviewed BSI set. A site can treat its wastewater well and never publish it."],
  [
    "Certified does not mean every product, or WHO certified.",
    "A BSI certificate names specific antibiotics and stages under an AMR Industry Alliance standard. It is not WHO Good or WHO Stringent certification. We flag products from a certified site that the certificate does not name.",
  ],
  [
    "Our BSI set is not complete.",
    "We match each certificate by hand to an address, stage, ingredient and dosage form. A company can hold certificates at sites we have not linked to a US product. “Not in our reviewed BSI set” does not mean uncertified.",
  ],
  [
    "A label can point to several factories.",
    "FDA data often links one product to more than one site. The headline badge shows the best documented site. We mark products with mixed or conflicting site evidence and list every flag.",
  ],
  [
    "EPA flags are our screen, and they are not about antibiotics.",
    "We flag a site when its public EPA ECHO entries pass a threshold we set. EPA designates nothing by it. The entries cover water and waste rules in general, and only US sites. Notes beside the counts say where one case was filed twice or a record covers a shared campus. Where we show discharge monitoring, a measured limit exceedance, a late report and an action-level result are listed separately. No comparable open record exists for most other countries.",
  ],
  [
    "The EU register is old, and it is not about antibiotics.",
    "For a few European sites we show the archive of the E-PRTR, from 2007 to 2019. It tracks general industrial pollutants above a reporting threshold and has no antibiotic on its list. It sets no badge.",
  ],
  [
    "PNEC is a target, not a measurement.",
    "It is the concentration below which harm is not expected. WHO and the AMR Industry Alliance set different values for some antibiotics, so we show both. We have no discharge measurements for individual factories.",
  ],
  [
    "Search covers part of the market.",
    "It holds the antibiotics we could trace and a set of common generics. Link counts on this site use the full source data.",
  ],
];

/** `buildMode` comes from the file read when the page was built, so nothing about WHO is drawn and then taken away. */
export function Methodology({ buildMode }: { buildMode?: Mode }) {
  const { state, retry } = useDataset("meta");
  const meta = dataOf(state);
  const mode = meta?.build_mode ?? buildMode;
  const fdaOnly = isFdaOnly(mode);
  return (
    <section id="methodology" className="shell mt-16 scroll-mt-28">
      <h2 className="text-[26px] sm:text-3xl">Methodology, attribution and limits</h2>
      <p className="mt-3 max-w-[70ch] text-ink-2 sm:text-base">
        We start from the FDA label, follow it to the registered factory, then attach whatever public environmental
        evidence exists. We do not calculate a pollution score, and a missing record stays missing.
      </p>

      <h3 className="mt-10 text-xl font-serif font-normal">Three levels of evidence</h3>
      <p className="mt-1 text-ink-2">Every record carries one of these labels, from most to least specific.</p>
      <ol className="card mt-4 divide-y divide-line">
        {LEVELS.map(({ level, examples }) => (
          <li key={level} className="grid gap-x-6 gap-y-1.5 p-4 md:grid-cols-[220px_1fr]">
            <div>
              <LevelTag level={level} />
            </div>
            <p>
              {LEVEL_INFO[level].meaning} <span className="text-ink-2">{examples}</span>
            </p>
          </li>
        ))}
      </ol>

      <h3 className="mt-10 text-xl font-serif font-normal">What each badge means</h3>
      <ul className="card mt-4 divide-y divide-line">
        {TIERS.map((t) => (
          <li key={t} className="grid gap-x-6 gap-y-1.5 p-4 md:grid-cols-[220px_1fr]">
            <div>
              <TierBadge tier={t} />
            </div>
            <p className="text-ink-2">{tierInfo(t, mode).meaning}</p>
          </li>
        ))}
      </ul>

      <h3 className="mt-10 text-xl font-serif font-normal">What a site did, and what it may do</h3>
      <p className="mt-2 max-w-[75ch]">
        We keep three kinds of record apart. The current FDA label on DailyMed declares establishments and their operations
        for one product, such as <Term id="api-fdf">API</Term> manufacture, manufacture or repacking. Historical data compiled by ProPublica links
        products to sites, but usually not to an operation. FDA’s registration file lists what a site may do in general, and
        never tells us what it did for a given product.
      </p>
      <p className="mt-3 max-w-[75ch]">
        When a label names its source product, we read that source’s label too. Where nothing else links the product and the source names a source
        of its own, we read that one as well, and stop there. We show any mismatch, such as a different dosage form. {LOT_NOTE}
      </p>
      {!fdaOnly && (
        <>
          <p className="mt-3 max-w-[75ch]">
            Some labels declare no establishment and only print a maker and place. Where those match exactly one FDA-registered factory, we show it as an
            <strong className="font-semibold"> unconfirmed label-text match</strong>. Nothing on that site’s record reaches the product: no certificate, company report, EPA entry or order.
          </p>
          <p className="mt-3 max-w-[75ch]">
            Where nothing links a product, another label under the same FDA application may name a site. We show that as a <strong className="font-semibold">same-application lead</strong>. It is
            not a link and counts in no total, because one application can use several factories.
          </p>
        </>
      )}
      {meta?.spl_coverage && (
        <p className="mt-3 max-w-[75ch] text-ink-2">
          We have read {plural(meta.spl_coverage.set_ids_fetched, "DailyMed label")} covering{" "}
          {plural(meta.spl_coverage.ndcs_covered, "product")} so far. For the rest, we say that the label was not retrieved.
        </p>
      )}

      {!fdaOnly && <WhoLevels />}

      <h3 className="mt-10 text-xl font-serif font-normal">The evidence audit matrix</h3>
      <p className="mt-2 max-w-[75ch]">
        Each product is checked on five questions: who made the ingredient, who made the finished dose, what a certificate
        covers, what the company reports and what regulators have on record. We adapted them from the example audit
        checklist in <Source href={WHO_GUIDANCE_URL}>WHO’s 2024 guidance</Source> (Annex 6, Table A6.1). WHO’s checklist is
        for inspecting a site. Ours covers public records only.{" "}
        {fdaOnly ? (
          "This build loads no discharge targets."
        ) : (
          <>
            Discharge targets come from the same guidance (Annex 1) and from <Source href={AMRIA_PNEC_URL}>AMR Industry Alliance Table 1</Source>.
          </>
        )}
      </p>

      <h3 className="mt-10 text-xl font-serif font-normal">How we pick more-documented options</h3>
      <p className="mt-2 max-w-[75ch]">
        An option must sit in the same FDA Orange Book group: one ingredient, form, route, strength and{" "}
        <Term id="te-codes">equivalence code</Term>, and that code must be AB (most oral products) or AP (injectables), and identical on both. Older builds of this data record no group, so there we compare the
        generic name (including its salt or ester), form, strength, route and code instead. An oral product is never offered for an injected one, and
        another label on the same FDA application is never offered at all, because it is the same source. We make no suggestion when the group or code is missing, or when the Orange Book lists
        the product as discontinued. Every factory linked to the option must be BSI certified or belong to a company
        that discloses, and all of them must rank above the original. One undisclosed or hotspot-linked site rules it out, and so does an EPA flag or an
        Indian regulator’s order at any site, or a site matched by address or label text alone. More documented does not mean lower emissions, and it is not advice to
        switch. When no option exists, we say to preserve supply and ask for evidence at contract renewal. We count the applications and sites behind the
        options, and say so when they all rest on one. We do not score how independent they are.
      </p>

      <h3 className="mt-10 text-xl font-serif font-normal">Limits</h3>
      <dl className="mt-4 grid gap-x-10 gap-y-5 md:grid-cols-2">
        {LIMITS.map(([title, body]) => (
          <div key={title}>
            <dt className="font-semibold">{title}</dt>
            <dd className="mt-0.5 text-ink-2">{body}</dd>
          </div>
        ))}
      </dl>

      <h3 id="reuse" className="mt-10 scroll-mt-28 text-xl font-serif font-normal">
        Reuse
      </h3>
      <p className="mt-2 max-w-[75ch]">
        {fdaOnly
          ? "This build uses FDA, DailyMed and EPA records, which are generally in the public domain. Label text can carry separate rights, so this is not legal clearance."
          : "The dataset as a whole is for noncommercial use, because some of its sources allow nothing else. No single licence covers it. These are the terms source by source."}
      </p>
      <ReuseTerms licensing={meta?.data_licensing} buildMode={mode} />

      <h3 id="sources" className="mt-10 scroll-mt-28 text-xl font-serif font-normal">
        Data sources
      </h3>
      {state.status === "loading" && <Skeleton className="mt-4 h-64" />}
      {state.status === "error" && (
        <div className="mt-4">
          <LoadError what="the source list" message={state.message} onRetry={retry} />
        </div>
      )}
      {meta && (
        <ul className="card mt-4 divide-y divide-line text-sm">
          {meta.sources.map((s) => (
            <li key={s.id} className="grid gap-x-6 gap-y-1 px-4 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_110px]">
              <span className="font-medium">
                <Source href={s.url}>{s.name}</Source>
              </span>
              <span className="text-ink-2">{s.coverage}</span>
              <span className="text-ink-2 md:text-right">{date(s.retrieved_at)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
