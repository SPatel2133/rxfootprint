import { optionsOverlap, OVERLAP_NOTICE } from "./alternatives";
import { isFdaOnly, type Mode } from "./buildMode";
import { certifiedElsewhere, mixedUnits } from "./formulary";
import { companyCertificates } from "./leaderboard";
import { caveatText, dmrCounts, dmrView, epaSummary } from "./epa";
import { expiryAsOf, expiryWarnings, isFlagged } from "./evidence";
import { date, number, percent, place, plural, siteName } from "./format";
import { needsEscalation, type AuditRow, type AuditSummary } from "./formulary";
import { orderedSites } from "./orders";
import { capital, RENEWAL_QUESTION, undisclosedSuppliers, type Supplier } from "./letter";
import { AMRIA_PNEC_URL, ecoStricter, ingredientPnecs, ngl, WHO_GUIDANCE_URL } from "./pnec";
import { hasEpaFlag, holdsBsiCertificate, isDocumented, isLabelTextLink, outsideBsiScope, productTierLabel } from "./tiers";
import type { SupplyStatus } from "./alternatives";
import type { Company, Drug, FactoryLink, FactoryMap, IngredientPnec, Pnec } from "./types";

export interface AuditResult {
  rows: AuditRow[];
  summary: AuditSummary;
  /** Used only for products whose own record carries no PNEC values. */
  pnecTable?: Pnec[] | null;
  /** ISO dates. Passed in so the same audit always gives the same memo. */
  preparedOn?: string;
  dataGeneratedAt?: string;
  /** From meta.json. Decides which sources the memo may say were searched. */
  buildMode?: Mode;
  /** Reviewed companies. Without them the memo cannot tell which makers hold certificates at other sites. */
  companies?: Company[] | null;
}

/** Caps that keep the memo near one page. Anything left out is counted in the text. */
const MAX_LINES = 10;
const MAX_MAKERS = 5;
const MAX_SITES = 5;
const MAX_PNEC = 8;

/** Registry text goes into tables, so nothing in it may act as Markdown. */
const md = (s: string): string => s.replace(/\s+/g, " ").trim().replace(/[\\`*_[\]<>|]/g, "\\$&");

const table = (head: string[], rows: string[][]): string =>
  [head, head.map(() => "---"), ...rows].map((cells) => `| ${cells.join(" | ")} |`).join("\n");

const paragraphs = (...parts: (string | false | null)[]): string => parts.filter(Boolean).join("\n\n");

const product = (d: Drug) => md(capital([d.generic_name, d.strength].filter(Boolean).join(" ")));

const SUPPLY_ORDER: SupplyStatus[] = ["only_product", "no_documented_option", "not_comparable"];
const SUPPLY_BASIS: Partial<Record<SupplyStatus, string>> = {
  only_product: "No equivalent under another FDA application in this index",
  no_documented_option: "No more-documented equivalent",
  not_comparable: "Cannot be compared (no usable AB/AP rating, form, strength or route)",
};
const NOT_COMPARED = "Documentation not compared in this build";

const FDA_ONLY_BRIEF =
  "**Not checked in this build.** This memo uses an FDA-only dataset. BSI certificates, the AMR Benchmark, company disclosures, WHO and AMRIA discharge targets, and regional studies were not loaded. Nothing below says whether they exist for a line.";

/** Certificates behind NDC-matched lines that have expired or soon will, and what to ask. Null when there are none. */
function renewalNote(rows: AuditRow[], factories: FactoryMap | null, asOf: string): string | null {
  const found = new Map<string, { text: string; lines: number[]; covered: number[] }>();
  for (const { drug, line } of rows) {
    for (const w of drug ? expiryWarnings(drug, factories, asOf) : []) {
      const key = `${w.certificate.number}|${w.site.fei}`;
      const entry = found.get(key) ?? { text: `**${md(w.certificate.number)}**, ${md(siteName(w.site))}, ${md(place(w.site))}: ${w.label}`, lines: [], covered: [] };
      entry.lines.push(line);
      if (w.coversDrug) entry.covered.push(line);
      found.set(key, entry);
    }
  }
  if (found.size === 0) return null;
  const lineList = (lines: number[]) => `${lines.length === 1 ? "line" : "lines"} ${lines.slice(0, MAX_LINES).join(", ")}${lines.length > MAX_LINES ? ` and ${number(lines.length - MAX_LINES)} more` : ""}`;
  return `**Certificate renewals to confirm**\n\n${[...found.values()]
    .map(({ text, lines, covered }) =>
      `- ${text}. The site is linked to ${lineList(lines)}. ${
        covered.length === lines.length ? "" : covered.length === 0 ? "The certificate names other drugs, not these products. " : `The certificate names the drug on ${lineList(covered)} only. `
      }`.trimEnd(),
    )
    .join("\n")}\n\nAsk the supplier: ${RENEWAL_QUESTION}`;
}

function summarySection({ rows, summary: s, preparedOn, dataGeneratedAt, buildMode }: AuditResult, factories: FactoryMap | null): string {
  const fdaOnly = isFdaOnly(buildMode);
  const matched = rows.filter((r) => r.tier !== null);
  const undisclosed = s.counts.undisclosed + s.counts.hotspot_undisclosed;
  const epa = matched.filter((r) => r.candidates.every(hasEpaFlag)).length;
  const ordered = matched.filter((r) => r.candidates.every((d) => orderedSites(d.factories, factories).length > 0)).length;
  const elsewhere = matched.filter((r) => certifiedElsewhere(r, factories)).length;
  const units = mixedUnits(rows);
  const outside = matched.filter((r) => r.tier === "bsi_certified" && r.candidates.some((d) => outsideBsiScope(d, factories))).length;
  const metric = (label: string, n: number) => [label, number(n), percent(n, s.matched)];

  const flagged = new Map<string, FactoryLink>();
  for (const r of rows) for (const f of r.drug?.factories ?? []) if (isFlagged(f)) flagged.set(f.fei, f);
  const sites = [...flagged.values()].sort((a, b) => siteName(a).localeCompare(siteName(b)));
  // Monitoring counts never appear without the note that antibiotics were not among the parameters.
  const monitoringNotes = new Set(
    sites.slice(0, MAX_SITES).flatMap((f) => {
      const echo = factories?.[f.fei]?.epa_echo;
      return echo && dmrCounts(echo) ? [dmrView(echo)!.note] : [];
    }),
  );

  return paragraphs(
    "## 1. Summary",
    `Matched ${number(s.matched)} of ${plural(s.total, "formulary line")}.`,
    s.matched > 0 &&
      table(["Public evidence", "Lines", "Share of matched"], fdaOnly ? [
        metric(EPA_ROW, epa),
        ["Certification, company disclosure and study regions", "Not checked", "Not checked"],
      ] : [
        metric("BSI AMR certified site linked", s.counts.bsi_certified),
        metric("Company disclosed", s.counts.company_disclosed),
        metric(elsewhere === 0 ? "Undisclosed: no public disclosure found, not in our reviewed BSI set" : "Undisclosed: no public disclosure found", undisclosed),
        ...(elsewhere > 0 ? [metric("Of these, a linked site holds BSI certificates for other products or stages (this product/stage not confirmed)", elsewhere)] : []),
        metric(EPA_ROW, epa),
        ...(ordered > 0 ? [metric("Indian tribunal or pollution board order at a linked site (permits, not antibiotic measurements)", ordered)] : []),
        metric("Site in a studied hotspot region (regional context only)", s.hotspot),
        metric("Mixed or conflicting site evidence", s.mixedEvidence),
      ]),
    s.matched > 0 && !fdaOnly && "One line can appear in more than one row. The BSI set is reviewed by hand and is not a complete list of certificates.",
    units.length > 0 && `Quantities use different units of measure (${units.map(md).join(", ")}), so this memo adds none of them up.`,
    outside > 0 && `On ${plural(outside, "certified-site line")}, the certificate names other drugs. Do not count ${outside === 1 ? "it" : "them"} as product certification.`,
    s.counts.bsi_certified > 0 && !factories && "Certificate scope was not checked because the factory records did not load.",
    Boolean(preparedOn || dataGeneratedAt) && renewalNote(rows, factories, expiryAsOf(dataGeneratedAt, preparedOn ?? "")),
    s.nameOnly > 0 &&
      `${plural(s.nameOnly, "line")} matched by drug name only. ${s.nameOnly === 1 ? "It counts" : "They count"} above only where every possible product agrees, and ${s.nameOnly === 1 ? "is" : "are"} left out of ${fdaOnly ? "" : "the mixed-evidence count and "}sections 2 and 3, because a name does not identify the maker.`,
    s.hotspotPossible > 0 && `${plural(s.hotspotPossible, "more line")} could have a hotspot-region site, depending on the product bought.`,
    sites.length > 0 &&
      `Facilities whose public US EPA ECHO entries meet our screening threshold (not an EPA designation):\n\n${sites
        .slice(0, MAX_SITES)
        .map((f) => {
          const echo = factories?.[f.fei]?.epa_echo;
          return `- ${md(siteName(f))}, ${md(place(f))}: ${echo ? md([[epaSummary(echo), dmrCounts(echo)].filter(Boolean).join(". Discharge reports: "), caveatText(echo)].filter(Boolean).join(". Note: ")) : "program details not available"}`;
        })
        .join("\n")}${sites.length > MAX_SITES ? `\n- And ${number(sites.length - MAX_SITES)} more` : ""}`,
    monitoringNotes.size > 0 && md([...monitoringNotes].join(" ")),
  );
}

const EPA_ROW = "Public US EPA ECHO entries at a linked site that meet our screening threshold";

/** Two different reasons for having no option. Only the first is a comparison that came back empty. */
function splitNote(supply: SupplyStatus[]): string {
  const notComparable = supply.filter((x) => x === "not_comparable").length;
  const compared = supply.length - notComparable;
  return [
    compared > 0 && `This index offers no more-documented option for ${compared === supply.length ? (compared === 1 ? "it" : "them") : number(compared)}.`,
    notComparable > 0 && `${notComparable === supply.length ? (notComparable === 1 ? "It" : "They") : number(notComparable)} cannot be compared, because a rating, form, strength or route is missing or not AB/AP.`,
  ].filter(Boolean).join(" ");
}

function supplySection(rows: AuditRow[], factories: FactoryMap | null, buildMode: Mode): string {
  const fdaOnly = isFdaOnly(buildMode);
  const lines = rows
    .flatMap((r) => (r.drug && needsEscalation(r) ? [{ line: r.line, drug: r.drug, supply: r.supply! }] : []))
    .sort(
      (a, b) =>
        Number(isDocumented(a.drug.best_tier)) - Number(isDocumented(b.drug.best_tier)) ||
        SUPPLY_ORDER.indexOf(a.supply) - SUPPLY_ORDER.indexOf(b.supply) ||
        a.line - b.line,
    );
  const concentrated = rows.filter((r) => r.alternatives.length > 0 && optionsOverlap(r.alternatives).concentrated);
  return paragraphs(
    "## 2. Continuity of supply",
    lines.length === 0
      ? `${fdaOnly ? "" : "Every line matched by NDC links to a certified site or has a more-documented AB/AP-rated option. "}No line needs evidence escalation on supply grounds.`
      : `**Preserve supply on ${plural(lines.length, "line")} and escalate the evidence request at contract renewal.** ${fdaOnly ? "This build does not load the sources used to compare documentation, so it offers no options." : splitNote(lines.map((l) => l.supply))} Missing evidence is not a reason to drop or restrict a product. WHO 2024, Section 6 asks buyers to weigh whether new criteria could disturb supply or raise prices.`,
    lines.length > 0 &&
      table(
        ["Line", "Product", "NDC", "Labeler", "Evidence tier", "Why it is listed"],
        lines.slice(0, MAX_LINES).map(({ line, drug: d, supply }) => [
          String(line), product(d), md(d.ndc), md(d.labeler), productTierLabel(d, d.best_tier, factories, buildMode), fdaOnly && supply === "no_documented_option" ? NOT_COMPARED : SUPPLY_BASIS[supply]!,
        ]),
      ),
    lines.length > MAX_LINES &&
      `Showing ${MAX_LINES} of ${number(lines.length)}${fdaOnly ? "" : ", those with no public disclosure first"}. The CSV audit report lists the rest under \`supply_action\`.`,
    lines.some((l) => l.supply === "only_product") && "Having no equivalent under another FDA application can mean a sole-source product. Several labels on one application are one source. Confirm with your wholesaler or GPO.",
    concentrated.length > 0 &&
      `**Shared sources on ${plural(concentrated.length, "line")} with options** (${concentrated.length === 1 ? "line" : "lines"} ${concentrated
        .slice(0, MAX_LINES)
        .map((r) => r.line)
        .join(", ")}${concentrated.length > MAX_LINES ? ` and ${number(concentrated.length - MAX_LINES)} more` : ""}). ${OVERLAP_NOTICE}`,
  );
}

/**
 * The letters cite a maker's certificates, so the memo must not list that maker
 * as having none. Sites with certificates, and companies that hold some at a
 * site we could not match, get a table of their own.
 */
const certificateBasis = (s: Supplier): string | null =>
  s.items.some((i) => holdsBsiCertificate(i.factory))
    ? "At a linked site, for other products or stages"
    : (companyCertificates(s.company ?? s.parent)?.count ?? (companyCertificates(s.company ?? s.parent) ? 1 : 0)) !== 0 || s.heldAtOtherSites!.length > 0
      ? "Held by the company, not matched to a linked site"
      : null;

function makerSection(rows: AuditRow[], factories: FactoryMap | null, buildMode: Mode, companies: Company[] | null): string {
  const fdaOnly = isFdaOnly(buildMode);
  const linesPerNdc = new Map<string, number>();
  for (const { drug } of rows) if (drug) linesPerNdc.set(drug.ndc, (linesPerNdc.get(drug.ndc) ?? 0) + 1);
  const makers = undisclosedSuppliers(rows, factories, companies)
    .map((s) => ({
      name: s.name,
      certificates: fdaOnly ? null : certificateBasis(s),
      confidential: s.company?.reporting_channel === "benchmark_only",
      // A parent's reporting counts here only as general information. The heading says that nothing in it is credited to these sites.
      general: ["public", "partial_public", "general_esg_only"].includes((s.company ?? s.parent)?.reporting_channel ?? ""),
      lines: [...new Set(s.items.map((i) => i.drug.ndc))].reduce((n, ndc) => n + linesPerNdc.get(ndc)!, 0),
      sites: [...new Set(s.items.flatMap((i) => (i.site ? [place(i.site)] : [])))],
    }))
    .sort((a, b) => b.lines - a.lines || a.name.localeCompare(b.name));
  const byText = rows.filter((r) => r.drug?.factories.some(isLabelTextLink)).length;
  type Maker = (typeof makers)[number];
  const none = makers.filter((m) => fdaOnly || !(m.certificates || m.confidential || m.general));
  const holders = makers.filter((m) => m.certificates);
  const general = fdaOnly ? [] : makers.filter((m) => m.general && !m.certificates);
  const confidential = fdaOnly ? [] : makers.filter((m) => m.confidential && !m.certificates);
  const list = (group: Maker[], extra?: [string, (m: Maker) => string]) =>
    paragraphs(
      table(
        ["Manufacturer", "Audited lines", "Linked sites", ...(extra ? [extra[0]] : [])],
        group.slice(0, MAX_MAKERS).map((m) => [md(m.name), number(m.lines), md(m.sites.join("; ")), ...(extra ? [extra[1](m)] : [])]),
      ),
      group.length > MAX_MAKERS && `Showing the top ${MAX_MAKERS} of ${number(group.length)} by audited lines.`,
    );
  return paragraphs(
    fdaOnly ? "## 3. Manufacturers to ask for evidence" : "## 3. Manufacturers to ask for evidence on these products",
    fdaOnly && "Certificates and company disclosures were not checked for these firms, so ask each one for them. Being listed is not a finding.",
    makers.length === 0 && "None among the lines matched by NDC.",
    none.length > 0 && !fdaOnly && "**No corporate disclosure or BSI certificates found**",
    none.length > 0 && list(none),
    holders.length > 0 && "**Holds BSI certificates (not covering this product/stage)**",
    holders.length > 0 && list(holders, ["Certificates", (m) => m.certificates!]),
    general.length > 0 && "**Publishes general information, without results we can credit to these sites**",
    general.length > 0 && list(general),
    confidential.length > 0 && "**Reported to the AMR Benchmark in confidence, with no public disclosure found**",
    confidential.length > 0 && list(confidential),
    byText > 0 && `${plural(byText, "line")} ${byText === 1 ? "is" : "are"} tied to a factory only by a maker and place printed on a label. No facility ID confirms that, so no maker is listed for ${byText === 1 ? "it" : "them"}. Ask the labeler to confirm the site.`,
    makers.length > 0 && "A line with several linked sites can count for more than one manufacturer.",
  );
}

function pnecSection(rows: AuditRow[], pnecTable: Pnec[] | null, buildMode: Mode): string {
  if (isFdaOnly(buildMode)) {
    return paragraphs(
      "## 4. Discharge targets",
      `This build does not load WHO or AMRIA discharge targets (PNEC), so none are listed here. Ask suppliers to state the target they use for each antibiotic and its source. The published values are in [WHO 2024, Annex 1](${WHO_GUIDANCE_URL}) and [AMRIA Table 1](${AMRIA_PNEC_URL}).`,
    );
  }
  const found = new Map<string, { p: IngredientPnec; lines: number }>();
  for (const r of rows) {
    // Every candidate for a name-only line shares its ingredients, so the first one is enough.
    const drug = r.candidates[0];
    if (!drug) continue;
    const onLine = new Map(ingredientPnecs(drug, pnecTable).map((p) => [p.ingredient.toLowerCase(), p]));
    for (const [key, p] of onLine) found.set(key, { p, lines: (found.get(key)?.lines ?? 0) + 1 });
  }
  const all = [...found.values()].sort((a, b) => a.p.ingredient.localeCompare(b.p.ingredient));
  const both = all.flatMap(({ p, lines }) =>
    p.who_pnec_res_ng_l != null && p.amria_pnec_mic_ng_l != null ? [{ p, lines, who: p.who_pnec_res_ng_l, amria: p.amria_pnec_mic_ng_l }] : [],
  );
  const whoStricter = both.filter((x) => x.who < x.amria).sort((a, b) => b.amria / b.who - a.amria / a.who);
  const amriaStricter = both.filter((x) => x.amria < x.who);
  const eco = all.filter(({ p }) => p.who_pnec_res_ng_l != null && p.who_pnec_eco_ng_l != null && ecoStricter(p));
  const list = (items: string[]) =>
    items.length > MAX_PNEC ? `${items.slice(0, MAX_PNEC).join(", ")} and ${items.length - MAX_PNEC} more` : items.join(", ");

  return paragraphs(
    "## 4. Discharge targets where WHO and AMRIA differ",
    all.length === 0
      ? "No WHO or AMRIA target was found for the matched lines."
      : "Predicted no-effect concentrations (PNEC) for resistance. Ask suppliers to report against both the WHO and AMR Industry Alliance (AMRIA) values.",
    whoStricter.length > 0 &&
      table(
        ["Antibiotic", "WHO 2024 `PNEC_res`", "AMRIA 2026 `PNEC-MIC`", "Lines"],
        whoStricter
          .slice(0, MAX_PNEC)
          .map(({ p, who, amria, lines }) => [md(capital(p.ingredient)), `**${ngl(who)}** (stricter)`, ngl(amria), number(lines)]),
      ),
    whoStricter.length > 0 && "A site can meet the AMRIA value for these antibiotics and still miss the WHO one.",
    whoStricter.length > MAX_PNEC && `Showing the ${MAX_PNEC} widest gaps of ${number(whoStricter.length)}.`,
    all.length > 0 && whoStricter.length === 0 && "No antibiotic on this list has a WHO `PNEC_res` below its AMRIA `PNEC-MIC`.",
    amriaStricter.length > 0 &&
      `AMRIA is the stricter one for: ${list(amriaStricter.map(({ p, who, amria }) => `${md(p.ingredient)} (${ngl(amria)}, against WHO ${ngl(who)})`))}.`,
    eco.length > 0 &&
      `WHO's ecological target (\`PNEC_eco\`) is stricter than its resistance target for: ${list(eco.map(({ p }) => `${md(p.ingredient)} (${ngl(p.who_pnec_eco_ng_l)}, against ${ngl(p.who_pnec_res_ng_l)})`))}.`,
  );
}

function limitsSection(s: AuditSummary, buildMode: Mode): string {
  const fdaOnly = isFdaOnly(buildMode);
  return `## 5. What this brief cannot say

- **Disclosure is not emissions.** More documentation is not proof of lower discharge, and missing documentation is not proof of pollution.
- **This is not clinical switching advice.** Any product change needs clinical, quality and supply review.
- FDA data links sites to a product, but the label does not say which site made a given bottle, and often not what each site did.
- EPA flags are our own screen of public ECHO records for US sites, not an EPA designation. They cover program compliance and do not measure antibiotic discharge.
${
    fdaOnly
      ? "- Certificates, company disclosures, discharge targets and regional studies are missing from this build by design. Their absence here is not a finding."
      : `- Hotspot studies describe a region. They are not findings about a plant.
- BSI certification covers the stages and products each certificate lists. It is not WHO Good or WHO Stringent certification. Our reviewed BSI set is not a complete list.
- PNEC values are targets, not measurements from any factory.`
  }${
    s.unmatched > 0 ? `\n- ${plural(s.unmatched, "line")} did not match the index and ${s.unmatched === 1 ? "is" : "are"} not assessed here.` : ""
  }

${
    fdaOnly
      ? `Sources: US FDA, DailyMed and EPA ECHO public records. The supply advice cites [WHO 2024 guidance](${WHO_GUIDANCE_URL}).`
      : `Sources: [WHO 2024 guidance](${WHO_GUIDANCE_URL}), [AMRIA PNEC Table 1, 16 June 2026 revision](${AMRIA_PNEC_URL}), US FDA and EPA ECHO public records.`
  }`;
}

/** A one-page committee memo in Markdown, built only from the audit on screen. */
export function buildExecutiveBrief(audit: AuditResult, factories: FactoryMap | null): string {
  const escalate = audit.rows.filter(needsEscalation).length;
  const dates = [
    audit.preparedOn && `Prepared ${date(audit.preparedOn)}`,
    audit.dataGeneratedAt && `RxFootprint data from ${date(audit.dataGeneratedAt)}`,
  ].filter(Boolean);
  return `${paragraphs(
    "# Pharmaceutical wastewater evidence: P&T / GPO brief",
    "For a P&T committee, GPO environmentally preferred purchasing (EPP) review or tender working group.",
    dates.length > 0 && `${dates.join(". ")}.`,
    escalate > 0
      ? `**For decision:** keep current supply in place, and make wastewater evidence a contract-renewal request for ${plural(escalate, "line")} (section 2).`
      : "**For information:** no line needs evidence escalation on supply grounds.",
    isFdaOnly(audit.buildMode) && FDA_ONLY_BRIEF,
    summarySection(audit, factories),
    supplySection(audit.rows, factories, audit.buildMode),
    makerSection(audit.rows, factories, audit.buildMode, audit.companies ?? null),
    pnecSection(audit.rows, audit.pnecTable ?? null, audit.buildMode),
    limitsSection(audit.summary, audit.buildMode),
  )}\n`;
}
