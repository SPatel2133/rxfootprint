import { Source } from "./ui";

type Status = "In effect" | "Proposed" | "Scheduled" | "Limits dropped" | "Stayed";

interface Milestone {
  when: string;
  dateTime: string;
  where: string;
  what: string;
  /** What the milestone does not do. Each of these is easy to overstate. */
  limit?: string;
  status: Status;
  source: { label: string; url: string };
}

const SUPREME_COURT_ORDER = "https://api.sci.gov.in/supremecourt/2022/25732/25732_2022_7_9_39015_Order_17-Oct-2022.pdf";
const MINISTRY_AFFIDAVIT =
  "https://www.greentribunal.gov.in/sites/default/files/news_updates/ADDITIONAL%20AFFIDAVIT%20BY%20R-76%20MOEF%20&%20CC%20in%20OA%20NO.%20497%20of%202024%20News%20item%20titled%20Impact%20of%20Pharmaceutical%20toxicity%20on%20the%20environment%20and%20its%20regulatory%20aspects.pdf";
const EU_DIRECTIVE = "https://eur-lex.europa.eu/eli/dir/2026/2649/oj/eng";
const EU_UWWTD = "https://eur-lex.europa.eu/eli/dir/2024/3019/oj/eng";
const EU_WATCHLIST = "https://eur-lex.europa.eu/eli/dec_impl/2025/439/oj/eng";
const EU_WATER = "https://eur-lex.europa.eu/eli/dir/2026/805/oj/eng";
const ROPES_GRAY_C193 = "https://www.ropesgray.com/en/insights/viewpoints/2026/10/102o41b/advocate-generals-opinion-raises-evidential-bar-for-eu-environmental-legislation";

/** Checked against the linked sources on 25 December 2026. */
export const MILESTONES: Milestone[] = [
  {
    when: "Jan 2020", dateTime: "2020-01-23", where: "India", status: "Proposed",
    what: "The environment ministry (MoEFCC) publishes draft limits for 121 antibiotics in treated effluent from drug makers and the shared plants that serve them.",
    limit: "It was a draft, open for comment for 60 days. It never became a rule in this form.",
    source: { label: "Down To Earth, 4 February 2020", url: "https://www.downtoearth.org.in/health/govt-s-fast-tracking-of-draft-rules-on-antibiotic-residues-commendable-69160" },
  },
  {
    when: "Aug 2021", dateTime: "2021-08-06", where: "India", status: "Limits dropped",
    what: "The final effluent rule for drug makers leaves out the antibiotic limits. An expert committee had advised removing them, citing complexity and the lack of a universally accepted test method.",
    limit: "The rule sets other effluent standards. We read this in the Supreme Court’s order below, not in the gazette itself.",
    source: { label: "Supreme Court of India, order of 17 October 2022", url: SUPREME_COURT_ORDER },
  },
  {
    when: "6 Apr 2022", dateTime: "2022-04-06", where: "India", status: "Stayed",
    what: "The National Green Tribunal (NGT) directs that the draft antibiotic limits be followed until the ministry notifies final ones (O.A. No. 136/2020).",
    limit: "The direction is not in force. See October 2022.",
    source: { label: "Order annexed to the ministry’s affidavit, O.A. No. 497/2024", url: MINISTRY_AFFIDAVIT },
  },
  {
    when: "17 Oct 2022", dateTime: "2022-10-17", where: "India", status: "In effect",
    what: "The Supreme Court admits the government’s appeal and stays the tribunal’s order. While the stay holds, the draft antibiotic limits cannot be enforced.",
    limit: "The ministry still relied on the stay in the affidavit above. We found no later ruling, but we have not checked the court’s docket.",
    source: { label: "Supreme Court of India, Diary No. 25732/2022", url: SUPREME_COURT_ORDER },
  },
  {
    when: "Mar 2024", dateTime: "2024-03-11", where: "Nordic countries", status: "In effect",
    what: "Denmark, Iceland and Norway award points in a joint antibiotic tender to suppliers that hold, or plan to hold, certification to the AMR Industry Alliance standard or an equivalent. The agreements started on 1 April 2025.",
    source: { label: "Amgros, 11 March 2024", url: "https://amgros.dk/about-amgros/news/international-standard-against-resistance-to-antibiotics-included-in-nordic-tendering-procedures/" },
  },
  {
    when: "Aug 2024", dateTime: "2024-08-12", where: "United Kingdom", status: "In effect",
    what: "The NHS requires the BSI Kitemark for Minimized Risk of AMR from suppliers that bid for its antimicrobial subscription contracts.",
    limit: "It covers that tender, not every antibiotic the NHS buys.",
    source: { label: "AMR Industry Alliance, 12 August 2024", url: "https://www.amrindustryalliance.org/mediaroom/nhs-requires-compliance-with-bsi-kitemark-to-promote-responsible-antibiotic-manufacturing/" },
  },
  {
    when: "Sep 2024", dateTime: "2024-09", where: "World Health Organization", status: "In effect",
    what: "WHO publishes its guidance on wastewater and solid waste from antibiotic manufacturing, with the Good and Stringent levels.",
    limit: "It is guidance. It binds a manufacturer only where a regulator or buyer adopts it.",
    source: { label: "WHO 2024", url: "https://www.who.int/publications/i/item/9789240097254" },
  },
  {
    when: "28 Feb 2025", dateTime: "2025-02-28", where: "European Union", status: "In effect",
    what: "Implementing Decision (EU) 2025/439 updates the EU surface-water watch list to include everyday drugs such as metformin, fluoxetine, and propranolol.",
    limit: "Monitoring only — not a factory discharge limit. It repeals Decision (EU) 2022/1307, which listed venlafaxine.",
    source: { label: "Implementing Decision (EU) 2025/439", url: EU_WATCHLIST },
  },
  {
    when: "11 May 2026", dateTime: "2026-05-11", where: "European Union", status: "In effect",
    what: "Directive (EU) 2026/805 enters into force with surface-water quality standards for ibuprofen (0.14 µg/L), diclofenac (0.04 µg/L), carbamazepine (2.5 µg/L), and estradiol (0.00018 µg/L).",
    limit: "These are EU river standards, not factory effluent limits or US rules. Transposition is due 22 Dec 2027; good status by 22 Dec 2039.",
    source: { label: "Directive (EU) 2026/805", url: EU_WATER },
  },
  {
    when: "3 Sep 2026", dateTime: "2026-09-03", where: "European Union", status: "Proposed",
    what: "In CJEU Case C-193/25, the Advocate General proposes annulling Directive (EU) 2024/3019 Article 9 (requiring drug and cosmetics producers to pay at least 80% of quaternary sewage treatment costs, due 31 Dec 2028).",
    limit: "An Advocate General opinion is not a final judgment. The directive remains formally in force while the court decides.",
    source: { label: "Case C-193/25 summary (Ropes & Gray); Directive (EU) 2024/3019", url: ROPES_GRAY_C193 },
  },
  {
    when: "Nov 2026", dateTime: "2026-11-06", where: "India", status: "Proposed",
    what: "Draft rule G.S.R. 983(E) would treat antimicrobials as “new drugs”. Makers would need central permission before they apply for a state manufacturing licence.",
    limit: "It concerns product quality and licensing. It sets no wastewater limit, and the text was open for comment.",
    source: { label: "Hindustan Times, 20 November 2026", url: "https://www.hindustantimes.com/india-news/antimicrobial-makers-may-need-centre-s-nod-before-seeking-licences-101795115953664.html" },
  },
  {
    when: "23 Dec 2026", dateTime: "2026-12-23", where: "European Union", status: "In effect",
    what: "Directive (EU) 2026/2649 enters into force. Under Article 23(4), environmental risk assessments for antimicrobials must cover resistance selection across the manufacturing supply chain, use, and disposal.",
    limit: "No matching manufacturing-chain duty appears for non-antibiotic everyday drugs. Member states do not have to apply the directive until December 2028.",
    source: { label: "Directive (EU) 2026/2649", url: EU_DIRECTIVE },
  },
  {
    when: "Apr 2028", dateTime: "2028-04-01", where: "Nordic countries", status: "Scheduled",
    what: "The next joint tender is due to start supply, scored on price, sustainability and security of supply. Region Skåne in Sweden and HUS in Finland join for some products.",
    limit: "The dates come from an advance notice and may change.",
    source: { label: "Joint Nordic Procurement 2028 notice", url: "https://app.mercell.com/tender/-534408613/Joint-Nordic-Procurement-2028" },
  },
  {
    when: "24 Dec 2028", dateTime: "2028-12-24", where: "European Union", status: "Scheduled",
    what: "Member states must apply the directive’s general rules through national law.",
    source: { label: "Directive (EU) 2026/2649, Article 222", url: EU_DIRECTIVE },
  },
  {
    when: "By 24 Jun 2029", dateTime: "2029-06-24", where: "European Union", status: "Scheduled",
    what: "The European Medicines Agency must set up a programme of ERAs for medicines authorised before 30 October 2005 that never had one and may harm the environment.",
    limit: "This is the date for the programme, not for the assessments themselves.",
    source: { label: "Directive (EU) 2026/2649, Article 24", url: EU_DIRECTIVE },
  },
];

const STATUS_STYLE: Record<Status, string> = {
  "In effect": "border-ink text-ink",
  Proposed: "border-dashed border-line-strong text-ink-2",
  Scheduled: "border-line-strong text-ink-2",
  "Limits dropped": "border-line-strong text-ink-2",
  Stayed: "border-dashed border-line-strong text-ink-2",
};

export function PolicyTimeline() {
  return (
    <section id="policy" className="shell mt-16 scroll-mt-28">
      <h2 className="text-[26px] font-semibold sm:text-3xl">Rules are moving from guidance to purchasing</h2>
      <p className="mt-3 max-w-[70ch] text-ink-2 sm:text-base">
        Few rules limit pharmaceuticals in factory wastewater directly. In the US,{" "}
        <Source href="https://www.law.cornell.edu/cfr/text/40/439.1">40 CFR 439.1(m)(1)</Source> excludes active anti-microbial materials from regulated process wastewater, and{" "}
        <Source href="https://www.law.cornell.edu/cfr/text/21/25.31">21 CFR 25.31</Source> exempts many drug approvals expected to stay below 1 ppb in water from environmental assessment.
        Buyers and regulators are starting to ask for evidence instead. Status is as of 26 December 2026.
      </p>
      <p className="mt-2 max-w-[70ch] text-sm text-ink-2">
        Notice: Directive (EU) 2024/3019 (<Source href={EU_UWWTD}>text</Source>) sets an 80% producer-pays rule for advanced sewage treatment due 31 Dec 2028, currently challenged in CJEU Case C-193/25.
      </p>
      <ol className="mt-6 border-l border-line-strong">
        {MILESTONES.map((m) => (
          <li key={`${m.dateTime}-${m.where}`} className="relative grid gap-x-8 gap-y-1 pb-6 pl-6 last:pb-0 md:grid-cols-[190px_minmax(0,1fr)]">
            <span className={`absolute top-1.5 -left-[5px] size-[9px] rounded-full border border-ink ${m.status === "In effect" ? "bg-ink" : "bg-surface"}`} aria-hidden="true" />
            <div>
              <p className="font-semibold">
                <time dateTime={m.dateTime}>{m.when}</time>
              </p>
              <p className="text-sm text-ink-2">{m.where}</p>
              <span className={`mt-1 inline-block rounded border px-1.5 text-xs leading-5 ${STATUS_STYLE[m.status]}`}>{m.status}</span>
            </div>
            <div className="max-w-[72ch]">
              <p>{m.what}</p>
              {m.limit && <p className="mt-1 text-ink-2">{m.limit}</p>}
              <p className="mt-1 text-sm">
                <Source href={m.source.url}>{m.source.label}</Source>
              </p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
