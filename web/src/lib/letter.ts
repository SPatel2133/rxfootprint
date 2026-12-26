import { dmrCounts, dmrView, epaSummary, exceedanceLine } from "./epa";
import {
  certificateEdition, certificateForms, certificateGaps, certificatesOf, evidenceMatrix, isFlagged, openGaps, siteExpiryWarnings, STAGE_LABEL,
  type EvidenceRow, type ExpiryWarning,
} from "./evidence";
import type { AuditRow } from "./formulary";
import { companyCertificates } from "./leaderboard";
import { date, oneLine, place, plural, siteName } from "./format";
import { AMRIA_PNEC_URL, DEFAULT_PNEC_NG_L, ingredientPnecs, ngl, pnecNotes, strictest, WHO_GUIDANCE_URL } from "./pnec";
import { declarationTexts, directDeclarations, isRepackaged, isRepackLabel, labelCited, sourceDeclarations, splFor } from "./spl";
import { isUndisclosed, namesDrug } from "./tiers";
import type { BsiCertificate, BuildMode, Company, Drug, EvidenceKey, Factory, FactoryLink, FactoryMap, IngredientPnec, Pnec, SplEvidence, SplMap } from "./types";

/**
 * Citations used in the letter. Each was read before being cited. The 2014 MQAS
 * text sets no effluent criteria, so the letter says so instead of implying it does.
 */
export const REFERENCES = {
  mqas: {
    title:
      "WHO. Model quality assurance system for procurement agencies (MQAS). WHO Technical Report Series No. 986, Annex 3, 2014.",
    url: "https://cdn.who.int/media/docs/default-source/medicines/norms-and-standards/guidelines/quality-control/trs986-annex3-who-model-quality-assurance-system-for-procurement-agencies.pdf",
  },
  who: {
    title: "WHO. Guidance on wastewater and solid waste management for manufacturing of antibiotics. 2024.",
    url: WHO_GUIDANCE_URL,
  },
  nordic: {
    title: "Amgros. Introduction to environmental criteria in Nordic tenders. 10 April 2024 (criteria A to D).",
    url: "https://www.lif.se/contentassets/189b260920474108ab108dc539e9a7f3/2024.04.10_environmental-criteria-in-nordic-tenders_lif.se_spe.pdf",
  },
  amria: {
    title: "AMR Industry Alliance. Antibiotic Manufacturing Standard, with BSI certification.",
    url: "https://www.amrindustryalliance.org/antibiotic-manufacturing-standard/",
  },
  amriaPnec: {
    title: "AMR Industry Alliance. PNEC Table 1. June 2026 revision (February 2026 file).",
    url: AMRIA_PNEC_URL,
  },
} as const;

export interface SupplierItem {
  drug: Drug;
  site: FactoryLink;
  units: number | null;
  /** What public records leave open for this product at this site. */
  gaps: EvidenceRow[];
  factory?: Factory | null;
  label?: SplEvidence | null;
}

export interface Supplier {
  key: string;
  /** The maker behind the linked sites. */
  name: string;
  items: SupplierItem[];
  /** The firm on the label, set when that label declares only repacking or relabeling. It gets the letter, not the maker. */
  repackager?: string | null;
  company?: Company | null;
}

/**
 * Who the letter goes to. Nothing here can tell whom a hospital has a contract
 * with, so a letter starts as a draft to confirm unless the label shows a repackager.
 */
export type RecipientMode = "contract_supplier" | "repackager" | "unconfirmed";

export const RECIPIENT_MODES: Record<RecipientMode, { label: string; help: string }> = {
  contract_supplier: {
    label: "Confirmed contract supplier",
    help: "You have checked that this firm holds the contract. The letter asks it to collect one answer from the whole supply chain.",
  },
  repackager: {
    label: "Repackager or relabeler",
    help: "Asks the firm to confirm the source product, application holder and manufacturing sites, and to forward the attached request to the maker.",
  },
  unconfirmed: {
    label: "Unconfirmed recipient",
    help: "A draft. Confirm who your contractual counterparty is before you send it.",
  },
};

export const defaultRecipientMode = (s: Supplier): RecipientMode => (s.repackager ? "repackager" : "unconfirmed");

const labelers = (s: Supplier) => [...new Set(s.items.map((i) => oneLine(i.drug.labeler ?? "")).filter(Boolean))];

export function defaultRecipient(s: Supplier, mode: RecipientMode): string {
  if (mode !== "repackager") return s.name;
  const firms = labelers(s);
  return s.repackager ?? (firms.length === 1 ? firms[0]! : "");
}

/** Names the supplier in lists, where a repackager and the maker behind it both matter. */
export const supplierLabel = (s: Supplier): string => (s.repackager ? `${s.repackager} (source maker: ${s.name})` : s.name);

export interface LetterOptions {
  organization: string;
  contact: string;
  /** ISO dates. */
  date: string;
  replyBy: string;
  recipientMode?: RecipientMode;
  /** Overrides the default name. Blank leaves a visible gap to fill in. */
  recipient?: string;
  /** From meta.json. Decides what the letter may say was looked for. */
  buildMode?: BuildMode | null;
}

/** Stands in for every "not found" statement about a source an FDA-only build never loaded. */
export const FDA_ONLY_NOTICE =
  "This FDA-only build excludes third-party certification, Benchmark, and WHO/AMRIA PNEC tables; please provide applicable certificates and PNEC references directly.";

const SUFFIXES = new Set(
  "limited ltd inc incorporated llc lp corp corporation co company pvt private plc gmbh ag sa spa bv nv".split(" "),
);

/** Groups spellings of one firm. Letters of every script count; a nameless one is keyed by its FEI so it never merges. */
function nameKey(name: string | null, id: string): string {
  const words = (name ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[.,'’]/g, "")
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);
  const core = words.filter((w) => !SUFFIXES.has(w));
  return (core.length > 0 ? core : words).join(" ") || `fei:${id}`;
}

export interface SupplierSources {
  factories: FactoryMap | null;
  spl?: SplMap | null;
  companies?: Company[] | null;
}

/**
 * Groups the NDC-matched lines by maker. Name-only lines are skipped: without an
 * NDC we do not know whom the hospital buys from. A repackaged product is kept
 * under its repackager, because that is the firm the buyer can write to.
 */
function groupSuppliers(rows: AuditRow[], { factories, spl, companies }: SupplierSources, byRepackager: boolean, include: (i: SupplierItem) => boolean): Supplier[] {
  const suppliers = new Map<string, Supplier>();
  for (const { drug, units } of rows) {
    if (!drug) continue;
    for (const site of drug.factories) {
      const factory = factories?.[site.fei] ?? null;
      const item: SupplierItem = { drug, site, units, factory, label: splFor(spl, drug.ndc), gaps: openGaps(evidenceMatrix(drug, factories, { site, spl })) };
      if (!include(item)) continue;
      const slug = factory?.company_slug;
      const repackager = byRepackager && isRepackaged(drug, spl) ? oneLine(drug.labeler ?? "") || null : null;
      const key = `${slug || nameKey(site.name, site.fei)}${repackager ? `|via:${nameKey(repackager, drug.ndc)}` : ""}`;
      let s = suppliers.get(key);
      if (!s) suppliers.set(key, (s = { key, name: siteName(site), items: [], repackager, company: companies?.find((c) => c.slug === slug) ?? null }));
      else if (site.name?.trim() && !s.items.some((i) => i.site.name?.trim())) s.name = siteName(site);
      if (!s.items.some((i) => i.drug.ndc === drug.ndc && i.site.fei === site.fei)) s.items.push(item);
    }
  }
  const antibiotics = (s: Supplier) => s.items.filter((i) => i.drug.is_antibiotic).length;
  return [...suppliers.values()].sort(
    (a, b) => antibiotics(b) - antibiotics(a) || b.items.length - a.items.length || a.name.localeCompare(b.name),
  );
}

/** Makers with no public disclosure behind the NDCs in this formulary. */
export const undisclosedSuppliers = (rows: AuditRow[], factories: FactoryMap | null): Supplier[] =>
  groupSuppliers(rows, { factories }, false, (i) => isUndisclosed(i.site.tier));

const TODAY = () => new Date().toISOString().slice(0, 10);

/** A certified site still has a question open when its certificate leaves out a stage, runs out soon, or has no current expiry date on record. */
const certificateOpen = (i: SupplierItem, today: string) => certificatesOf(i.factory).some((c) => certificateGaps(c, today).length > 0);

/** Every supplier public records leave a question about, whatever its tier. */
export const openQuestionSuppliers = (rows: AuditRow[], sources: SupplierSources, today = TODAY()): Supplier[] =>
  groupSuppliers(rows, sources, true, (i) => (i.site.tier === "bsi_certified" && i.factory ? certificateOpen(i, today) : i.gaps.length > 0));

type Limit = IngredientPnec & {
  /** Unlisted, but sold with a listed antibiotic. Often a beta-lactamase inhibitor, so the antibiotic default may not fit. */
  partner?: boolean;
};

/** WHO and AMRIA targets for each antibiotic on the list, one entry per ingredient. */
export function limitsFor(drugs: Drug[], table: Pnec[]): Limit[] {
  const limits = new Map<string, Limit>();
  for (const d of drugs) {
    if (!d.is_antibiotic) continue;
    const found = ingredientPnecs(d, table);
    const anyListed = found.some((p) => strictest(p) !== null);
    for (const p of found) limits.set(p.ingredient.toLowerCase(), anyListed && strictest(p) === null ? { ...p, partner: true } : p);
    if (found.length === 0) {
      const ingredient = d.generic_name.toLowerCase();
      limits.set(ingredient, { ingredient, who_pnec_res_ng_l: null, who_pnec_eco_ng_l: null, amria_pnec_mic_ng_l: null, amria_pnec_env_ng_l: null });
    }
  }
  return [...limits.values()].sort((a, b) => a.ingredient.localeCompare(b.ingredient));
}

export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function limitLine(p: Limit, fdaOnly: boolean): string {
  if (fdaOnly && strictest(p) === null) return `  - ${capital(p.ingredient)}: state the target you use and its source.`;
  if (p.partner) return `  - ${capital(p.ingredient)}: no WHO or AMRIA value found. State the target you use and its source.`;
  if (strictest(p) === null) {
    return `  - ${capital(p.ingredient)}: no WHO or AMRIA value found. Default target of ${DEFAULT_PNEC_NG_L} ng/L applies unless you can justify another.`;
  }
  return [
    `  - ${capital(p.ingredient)}`,
    `    WHO 2024: PNECres ${ngl(p.who_pnec_res_ng_l)}; PNECeco ${ngl(p.who_pnec_eco_ng_l)}`,
    `    AMRIA 2026: PNEC-MIC ${ngl(p.amria_pnec_mic_ng_l)}; PNEC-ENV ${ngl(p.amria_pnec_env_ng_l)}`,
    ...pnecNotes(p).map((n) => `    ${n}`),
  ].join("\n");
}

const productName = (d: Drug) => oneLine([capital(d.generic_name), d.strength, d.dosage_form?.toLowerCase()].filter(Boolean).join(", "));
const labeledBy = (d: Drug) => oneLine(d.labeler ?? "") || "a firm the record does not name";

function labelLines(e: SplEvidence | null | undefined): string[] {
  if (!e) return [];
  const direct = directDeclarations(e);
  const source = sourceDeclarations(e);
  return [
    ...(direct.length > 0 ? [`    ${labelCited(e, direct)}:`, ...declarationTexts(direct).map((t) => `      ${t}`)] : []),
    ...(source.length > 0 ? [`    Declared on the label of source product ${e.source_ndc}:`, ...declarationTexts(source).map((t) => `      ${t}`)] : []),
    ...(e.source_discrepancy_note ? [`    Please resolve: ${e.source_discrepancy_note}`] : []),
  ];
}

const GAP_STATUS = { documented: "documented", partially_documented: "partly documented", unresolved: "unresolved", compliance_flag: "compliance flag" };

/** One entry per product, with every linked site under it. */
function byProduct(items: SupplierItem[]): SupplierItem[][] {
  const products = new Map<string, SupplierItem[]>();
  for (const i of items) products.set(i.drug.ndc, [...(products.get(i.drug.ndc) ?? []), i]);
  return [...products.values()];
}

const siteLines = (lead: string, items: SupplierItem[]) => items.map(({ site }) => `    ${lead}: ${siteName(site)}, ${place(site)} (FEI ${site.fei})`);

/** Rows whose sources an FDA-only build leaves out. */
const THIRD_PARTY: EvidenceKey[] = ["certificate_scope", "company_reporting"];

/** A gap that holds at only some of the sites names them. */
function gapLines(items: SupplierItem[], fdaOnly: boolean): string[] {
  const found = new Map<string, string[]>();
  for (const { gaps, site } of items) {
    for (const g of gaps) {
      const text = `${g.label}: ${fdaOnly && g.status === "unresolved" && THIRD_PARTY.includes(g.key) ? "not checked, source not in this build" : GAP_STATUS[g.status]}`;
      found.set(text, [...(found.get(text) ?? []), site.fei]);
    }
  }
  return [...found].map(([text, feis]) => `      ${text}${feis.length < items.length ? ` (FEI ${feis.join(", ")})` : ""}`);
}

function productLine(items: SupplierItem[], fdaOnly: boolean): string {
  const { drug, label } = items[0]!;
  const gaps = gapLines(items, fdaOnly);
  return [
    `  - ${productName(drug)}`,
    `    NDC ${drug.ndc}, labeled by ${labeledBy(drug)}`,
    ...siteLines("Site on record", items),
    ...labelLines(label),
    ...(gaps.length > 0 ? [fdaOnly ? "    Open or not checked:" : "    Open in the public record:", ...gaps] : []),
  ].join("\n");
}

/** Which opening leads. A letter can need more than one, because a supplier can have several sites. */
export type LetterOpening = "epa_flagged" | "partial_certificate" | "company_disclosed" | "fda_only" | "undisclosed";

export const OPENING_LABEL: Record<LetterOpening, string> = {
  epa_flagged: "EPA record",
  partial_certificate: "certificate scope",
  company_disclosed: "company disclosure",
  fda_only: "certification not checked",
  undisclosed: "no disclosure found",
};

const discloses = (s: Supplier) =>
  s.company?.reporting_channel === "public" ||
  s.company?.reporting_channel === "partial_public" ||
  s.items.some((i) => i.site.tier === "company_disclosed" || i.factory?.evidence?.some((e) => e.level === "company_disclosed"));

/** The tier alone is enough when the factory record did not load: never tell a certified site we found nothing. */
const holdsCertificate = (i: SupplierItem) => certificatesOf(i.factory).length > 0 || i.site.tier === "bsi_certified";

/** Every opening that is true of this supplier, most specific first. "undisclosed" only ever stands alone, and never in an FDA-only build. */
export function letterOpenings(s: Supplier, buildMode?: BuildMode | null): LetterOpening[] {
  const found: (LetterOpening | false)[] = [
    s.items.some((i) => isFlagged(i.site)) && "epa_flagged",
    s.items.some(holdsCertificate) && "partial_certificate",
    discloses(s) && "company_disclosed",
    buildMode === "fda_only" && "fda_only",
  ];
  const known = found.filter((o): o is LetterOpening => o !== false);
  return known.length > 0 ? known : ["undisclosed"];
}

/** One entry per site, however many products link to it. */
const bySite = (items: SupplierItem[]) => [...new Map(items.map((i) => [i.site.fei, i])).values()];
const sentenceList = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

function epaParagraph(items: SupplierItem[]): string {
  const sites = bySite(items.filter((i) => isFlagged(i.site)));
  const lines = sites.map(({ site, factory }) => {
    const echo = factory?.epa_echo;
    const where = `  - ${siteName(site)}, ${place(site)} (FEI ${site.fei})`;
    if (!echo) return `${where}: compliance flag. The program details are not in our copy of the record.`;
    const dmr = dmrView(echo);
    const counts = dmrCounts(echo);
    return [
      `${where}: ${epaSummary(echo)}.`,
      counts && `    Discharge monitoring under permit ${dmr!.permits.join(", ")}: ${counts}.`,
      ...(dmr?.exceedances ?? []).slice(0, 5).map((x) => `      Exceedance: ${exceedanceLine(x)}.`),
      counts && `    ${dmr!.note}`,
      `    Source: ${echo.source_url}`,
    ].filter(Boolean).join("\n");
  });
  const counts = sites.map((i) => i.factory?.epa_echo?.dmr_summary).filter((d) => d != null);
  return `US EPA records show a compliance flag at ${sites.length === 1 ? "a site" : `${sites.length} sites`} linked to products we buy:

${lines.join("\n")}

${
    counts.some((d) => d.overdue_report_violations > 0) ? "An overdue report is a reporting violation, not a measured exceedance. " : ""
  }${counts.some((d) => d.action_level_results > 0) ? "An action-level result is not a breach of an enforceable limit. " : ""}These records cover permit and program compliance. They do not measure antibiotic concentrations, so they neither show nor rule out an antibiotic discharge.`;
}

/** Dosage form text that describes our own review of the entry. It is for the app, never for the supplier. */
const REVIEW_TEXT = /\b(?:BSI|reviewed|provisional)\b/i;

/** `stage_note` and the review text stay out: they explain how the record was built. The supplier is asked to confirm the reading instead. */
function certificateLine(c: BsiCertificate, today: string): string {
  const gaps = certificateGaps(c, today);
  const stage = c.certified_stage;
  const stageName = stage && STAGE_LABEL[stage].toLowerCase().replace(/\b(api|fdf)\b/g, (w) => w.toUpperCase());
  const forms = certificateForms(c);
  return [
    `  - ${c.scope.startsWith(c.number) ? c.scope : `${c.number}: ${c.scope}`}`,
    `    Edition: ${certificateEdition(c) ?? "not recorded"}. Stage: ${stageName ?? "not recorded"}${
      stageName && c.stage_note ? ", as we read the public entry, which does not state one. Please confirm" : ""
    }.${forms ? (REVIEW_TEXT.test(forms) ? " The public entry does not fully specify the dosage form." : ` Scope: ${forms.replace(/\.$/, "")}.`) : ""}`,
    `    ${
      gaps.includes("expired")
        ? `Our record says it ${c.valid_until ? `was valid until ${date(c.valid_until)}` : "has expired"}. Please send the current certificate.`
        : `${c.valid_until ? `Valid until ${date(c.valid_until)}.` : "Our record has no expiry date. Please tell us the date it is valid until."}${
            gaps.includes("expiring_soon") ? " That is soon, so please confirm renewal." : ""
          }`
    }`,
    gaps.includes("stage") &&
      `    Still open: ${
        stage === "api" ? "finished-dose manufacture, which this certificate does not cover" : "active ingredient (API) manufacture, which this certificate does not cover"
      }.`,
  ].filter(Boolean).join("\n");
}

/** Lists the certificates that state a stage and name a product on this letter. The rest of a site's certificates get one sentence per kind. */
function certificateParagraph(items: SupplierItem[], today: string): string {
  const sites = bySite(items.filter(holdsCertificate));
  const where = (i: SupplierItem) => `${siteName(i.site)}, ${place(i.site)}`;
  const listed: string[] = [];
  const summaries: string[] = [];
  let total = 0;
  for (const s of sites) {
    const drugs = items.filter((i) => i.site.fei === s.site.fei).map((i) => i.drug);
    const names = (c: BsiCertificate) => drugs.some((d) => namesDrug(d, `${c.scope} ${c.certified_products_note ?? ""}`));
    const certificates = certificatesOf(s.factory);
    const staged = certificates.filter((c) => c.certified_stage);
    const relevant = staged.filter(names);
    const unstaged = certificates.length - staged.length;
    const other = staged.length - relevant.length;
    const lists = (n: number) => `BSI's public directory lists ${n}${relevant.length > 0 ? " additional" : ""} ${n === 1 ? "certificate" : "certificates"} at ${sites.length === 1 ? "this address" : where(s)}`;
    total += certificates.length;
    listed.push(...relevant.map((c) => certificateLine(c, today)));
    if (unstaged > 0) {
      summaries.push(`${lists(unstaged)} whose manufacturing stage was not specified in the public entry; please confirm ${unstaged === 1 ? "whether it applies" : "which of them, if any, apply"} to the listed NDCs and stages.`);
    }
    if (other > 0) {
      summaries.push(`${lists(other)} whose public ${other === 1 ? "entry does" : "entries do"} not name the products below; please tell us if ${other === 1 ? "it" : "any of them"} applies.`);
    }
  }
  if (total === 0) listed.push("  - The certificate details are not in our copy of the record. Please send them.");
  return [
    `We verified ${total > 1 ? "BSI certificates" : "a BSI certificate"} for antibiotic manufacturing at ${sentenceList(sites.map(where))}, and we recognize that work${listed.length > 0 ? `:\n\n${listed.join("\n")}` : "."}`,
    ...summaries,
    "A certificate covers only the products, dosage forms and stages it names. For each product below, please tell us which certificate applies, and send the same evidence for every stage and site it does not cover.",
  ].join("\n\n");
}

/** Facts first, in the third person: the reader may be a distributor or repackager, not the maker. */
function openingParagraph(kind: LetterOpening, s: Supplier, today: string): string {
  switch (kind) {
    case "epa_flagged":
      return epaParagraph(s.items);
    case "partial_certificate":
      return certificateParagraph(s.items, today);
    case "company_disclosed": {
      const note = s.company?.public_disclosure_note?.trim();
      return `We found public company-level reporting on antibiotic wastewater for ${oneLine(s.company?.name ?? s.name)}, and we have taken it into account.${
        note ? ` Our summary of it: ${note}` : ""
      }${s.company?.amr_benchmark_url ? ` Source: ${s.company.amr_benchmark_url}` : ""}

It describes the company as a whole. It does not tell us the results for the products and sites below, so our questions are about those.${heldElsewhere(s)}`;
    }
    case "fda_only":
      return FDA_ONLY_NOTICE;
    case "undisclosed": {
      const channel = s.company?.reporting_channel;
      return `The sites below are not in our reviewed BSI set, which is not a complete list of certificates. We also searched public sources and found no current public company disclosure covering how active substances in wastewater are controlled there.${heldElsewhere(s)}${
        channel === "benchmark_only"
          ? " The AMR Benchmark reports receiving some information in confidence, which a buyer cannot check."
          : channel === "historical_only"
            ? " We did find earlier reporting, but nothing current."
            : ""
      } That is a gap in the public record, not a finding about any site. If this has already been published, or a site holds a certificate, please send us the link or number and we will correct our record.`;
    }
  }
}

/** Certificates the company holds that we could not tie to a site on this letter. Said so the reader is not told less than we know. */
function heldElsewhere(s: Supplier): string {
  const held = s.items.some(holdsCertificate) ? null : companyCertificates(s.company);
  if (!held || held.count === 0) return "";
  const one = held.count === 1;
  return ` BSI's directory lists ${held.count === null ? "certificates" : plural(held.count, "certificate")} for ${oneLine(s.company!.name)}. We have not matched ${one ? "it" : "them"} to the sites below, so please tell us which sites and products ${one ? "it covers" : "they cover"}.`;
}

/** Certificates behind this supplier's products that have expired or soon will. */
export const supplierExpiryWarnings = (s: Supplier, asOf: string): ExpiryWarning[] =>
  bySite(s.items).flatMap((i) => siteExpiryWarnings(i.site, i.factory, asOf));

/** The question a buyer asks about them. Asked for any product, because the certificate is the site's. */
export const RENEWAL_QUESTION =
  "Has the certificate been renewed? Please send the renewed certificate, or the certification body's written confirmation of where renewal stands, with the new valid-until date and any change in the products, dosage forms or stages it covers. If it has lapsed or will not be renewed, tell us the date and what evidence replaces it.";

const renewalRequest = (warnings: ExpiryWarning[]): string =>
  `Certificate renewal. ${sentenceList(
    warnings.map(({ certificate: c, site, status }) =>
      `${c.number} at ${siteName(site)}, ${place(site)}${status === "expired" ? (c.valid_until ? ` ran out on ${date(c.valid_until)}` : " has expired") : c.valid_until ? ` runs out on ${date(c.valid_until)}` : " runs out soon"}`,
    ),
  )}. ${warnings.length === 1 ? RENEWAL_QUESTION : `For each one: ${RENEWAL_QUESTION}`}`;

/** Each request appears only when a line on this supplier's list leaves that question open. */
function requests(open: Set<EvidenceKey>, antibiotics: boolean, epa: boolean, expiring: ExpiryWarning[], fdaOnly: boolean): string[] {
  const list: (string | false)[] = [
    (open.has("api_identity") || open.has("fdf_identity")) &&
      `Manufacturing locations (WHO Table A6.1, transparency). For each NDC, give the name, address and FEI of every site that performs: (a) API synthesis or fermentation, (b) active intermediates, (c) finished-dose manufacture and (d) primary packaging. List the approved alternate suppliers for each stage.${
        antibiotics ? " WHO's Good and Stringent levels apply to a product only when every facility from API synthesis or fermentation to primary packaging meets at least that level." : ""
      }`,
    antibiotics && open.has("certificate_scope") &&
      `Certification (Nordic criterion A; WHO Table A6.1). For each site, name the standard and edition, the certificate number, and the exact molecules, dosage forms and manufacturing stages it covers, and the date it is valid until. Please send the certificate. Certification to the AMRIA Antibiotic Manufacturing Standard, including edition 2.1, is not WHO Good or WHO Stringent certification: WHO's guidance goes beyond that standard in several respects (WHO Box 5). State which you hold.`,
    expiring.length > 0 && renewalRequest(expiring),
    antibiotics && open.has("company_reporting") &&
      `Measurement (Nordic criterion B; WHO Table 2 and Annex 5). For each antibiotic and stage:
   - Say whether sampling follows production campaigns and expected peak release, or whether the result is an annual average. WHO asks for sampling when concentrations are expected to peak.
   - Say whether the result comes from chemical analysis (ECA) or mass balance (ECM). WHO does not accept mass balance for fermentation-based processes, which need ECA.
   - Give the limit of quantification (LOQ) beside each target ${fdaOnly ? "you report against" : "listed above"}. For WHO Stringent, the LOQ in undiluted effluent must be below PNECres and no more than 10 times PNECeco.
   - Report results against both WHO targets. At the Stringent level, undiluted effluent must be strictly below PNECres (ECA < PNECres), and the diluted concentration must be below PNECeco.`,
    open.has("company_reporting") &&
      (antibiotics
        ? `Wastewater treatment and discharge (Nordic criterion C; WHO Section 3). Describe the treatment route and name any shared or third-party plant that receives the effluent. Say whether compliance is assessed at end of pipe before release, or in receiving water after dilution, and state the dilution factor. If effluent goes to a municipal plant, give results from before it leaves your site. For any zero liquid discharge (ZLD) claim, send operating records that verify it and say where recovered water goes. Water applied to land or used in horticulture is not strictly ZLD under WHO's guidance and must meet the effluent targets.`
        : `Wastewater procedures. Do the API maker and the finished-product maker both have standard operating procedures to minimize active substance in wastewater? Name any shared or third-party treatment plant that receives the effluent.`),
    open.has("company_reporting") &&
      (antibiotics
        ? `Solid waste, resistant bacteria and corrective action (Nordic criterion D; WHO Tables 3 and 4). Describe how solid waste, fermentation biomass and sludge are handled. WHO's provisional targets are incineration or secure landfill. Waste disposed of elsewhere needs validated treatment that removes at least 99% of the API for fermentation-based processes and at least 80% for other processes. For fermentation, name the tertiary or advanced treatment that reduces resistant bacteria (WHO Table 3). Send the current corrective and preventive action plan and its open items.`
        : `Waste procedures. Do both makers have standard operating procedures for handling, processing and disposing of waste that contains active substance? Send any open corrective action plan.`),
    open.has("regulatory_record") &&
      `Permits and compliance (WHO Table A6.1). Send the current environmental permits for each site and any enforcement action, notice or exceedance in the past five years, with its resolution.${
        epa ? " For each EPA finding cited above, give the cause, the corrective action and the date it was closed. If it is still open, say so." : ""
      }`,
  ];
  return list.filter((r): r is string => typeof r === "string");
}

/** The same five items in every letter, so replies can be compared and logged in the register. */
export const REPLY_ITEMS: [string, string][] = [
  ["Sites and stages", "Name, address and FEI of each site, and the stage it performs (API, intermediate, finished dose, packaging)"],
  ["Certificate", "Number, standard and edition, products, dosage forms and stages covered, expiry date"],
  ["PNEC", "Target value and its source, for API and finished dose. Antibiotics only; otherwise write \"not applicable\""],
  ["Measurement", "Result, ECA or ECM, LOQ, dilution factor, sampling point and sampling date"],
  ["Permits and actions", "Permit numbers, open actions, cause and closure date"],
];

export const REPLY_TABLE = [
  "STRUCTURED REPLY",
  "",
  "Please complete this table for each product and return it with the documents.",
  "",
  "| Item | What to provide | Your answer | Document reference | Document date |",
  "|---|---|---|---|---|",
  ...REPLY_ITEMS.map(([item, what], i) => `| ${i + 1}. ${item} | ${what} | | | |`),
].join("\n");

export const productCount = (s: Supplier) => new Set(s.items.map((i) => i.drug.ndc)).size;

/** The request itself: what we found, what is open and what we ask for. A repackager forwards this part unchanged. */
function evidenceRequest(supplier: Supplier, table: Pnec[], o: LetterOptions): (string | false)[] {
  const limits = limitsFor(supplier.items.map((i) => i.drug), table);
  const hasAntibiotics = limits.length > 0;
  const inHotspot = supplier.items.some((i) => i.site.hotspot_id != null);
  const fdaOnly = o.buildMode === "fda_only";
  const openings = letterOpenings(supplier, o.buildMode);
  const open = new Set(supplier.items.flatMap((i) => i.gaps.map((g) => g.key)));
  if (supplier.items.some((i) => certificateOpen(i, o.date))) open.add("certificate_scope");
  const asks = requests(open, hasAntibiotics, openings.includes("epa_flagged"), supplierExpiryWarnings(supplier, o.date), fdaOnly);

  return [
    openings.map((kind) => openingParagraph(kind, supplier, o.date)).join("\n\n"),
    `PRODUCTS AND OPEN EVIDENCE\n\nSites come from public US FDA data. A listed site is linked to the product. That does not show it made a specific lot.\n\n${byProduct(supplier.items).map((items) => productLine(items, fdaOnly)).join("\n")}`,
    hasAntibiotics &&
      `DISCHARGE TARGETS FOR THESE ANTIBIOTICS\n\n${
        fdaOnly
          ? "This build does not load predicted no-effect concentrations (PNEC), so it lists no values. WHO 2024, Annex 1, Table A1.1 [2] and the AMR Industry Alliance, June 2026 revision [5] publish them."
          : "Predicted no-effect concentrations (PNEC) from WHO 2024, Annex 1, Table A1.1 [2] and the AMR Industry Alliance, June 2026 revision [5]."
      } PNECres and PNEC-MIC address resistance. PNECeco and PNEC-ENV address aquatic life. Where the two differ, please report against both.\n\n${limits.map((p) => limitLine(p, fdaOnly)).join("\n")}`,
    asks.length > 0 &&
      `WHAT WE ARE ASKING FOR\n\nPlease answer for each site listed, and for the maker of the active ingredient.\n\n${asks.map((q, i) => `${i + 1}. ${q}`).join("\n\n")}`,
    `CONTINUITY OF SUPPLY\n\nThis request does not change any current order, and it is not a reason to interrupt supply to patients. We are asking for this evidence for our next contract renewal or group purchasing organization (GPO) request for information. If you cannot supply an item by the reply date, tell us when you can. Please also tell us about any supply risk that a change of site, process or contract terms could create. WHO asks those who adopt its guidance to assess whether new criteria could disturb supply (WHO Section 6.1).`,
    `BASIS FOR THIS REQUEST\n\nThis request supplements supplier qualification under the WHO Model Quality Assurance System for procurement agencies (MQAS) [1]. The 2014 MQAS text covers product quality and does not set effluent criteria itself, so these questions fill that gap. ${
      hasAntibiotics
        ? "They draw on WHO's 2024 guidance on antibiotic manufacturing waste, including its example audit checklist (Annex 6, Table A6.1) [2], and on the award criteria used in joint Nordic tenders [3], which are based on the AMR Industry Alliance standard [4]. WHO names procurers among the guidance's intended users."
        : "They draw on the example audit checklist in WHO's 2024 guidance (Annex 6, Table A6.1) [2] and on the wastewater and waste criteria used in joint Nordic tenders [3]. Both were written for antibiotics; we are asking the same of other medicines."
    }`,
    inHotspot &&
      `At least one site above is in a region where published studies have examined pharmaceutical pollution or resistant bacteria. Those studies describe the region. We are not attributing any discharge to a site listed here, and your answer would help us tell the two apart.`,
  ];
}

function sourceLine(items: SupplierItem[]): string {
  const { drug, label } = items[0]!;
  return [
    `  - ${productName(drug)}`,
    `    NDC ${drug.ndc}, labeled by ${labeledBy(drug)}`,
    `    Source product NDC: ${label?.source_ndc ? `${label.source_ndc}, as named on your label. Please confirm` : "not found. Please supply"}`,
    `    Application on record: ${drug.anda ?? "not found. Please supply"}`,
    ...siteLines("Linked site on record", items),
    ...(label?.source_discrepancy_note ? [`    Please resolve: ${label.source_discrepancy_note}`] : []),
  ].join("\n");
}

/** Asks for what a repackager can answer. It did not make the product, so the wastewater questions travel in the attachment. */
function repackagerRequest(s: Supplier, organization: string): string[] {
  const declared = s.items.every((i) => i.label && isRepackLabel(i.label));
  const one = productCount(s) === 1;
  return [
    declared
      ? `${organization} buys the ${one ? "product" : "products"} below under your label. The current FDA label declares repacking or relabeling, and names no manufacturing site of its own. We therefore need your help to reach the maker.`
      : `${organization} buys the ${one ? "product" : "products"} below. We understand that you repackage or relabel ${one ? "it" : "them"}. If that is wrong, please tell us your role.`,
    `PRODUCTS\n\n${byProduct(s.items).map(sourceLine).join("\n")}`,
    `PLEASE CONFIRM\n\n1. The source product NDC and labeler for each product, including any source you used in the past 12 months.\n\n2. The holder and number of the FDA application (ANDA or NDA) for each source product.\n\n3. The name, address and FEI of each site that made the active ingredient and the finished dose.\n\n4. That you have forwarded the attached manufacturer evidence request, the date, and whom you sent it to. Please return the reply to us, or ask the maker to write to us directly.`,
  ];
}

const DRAFT_NOTICE =
  "[DRAFT. Before sending, confirm that this firm is your contractual counterparty for these products, or replace the recipient. Then delete this note.]";

export function disclosureLetter(supplier: Supplier, table: Pnec[], o: LetterOptions): string {
  const organization = oneLine(o.organization) || "[Organization name]";
  const contact = oneLine(o.contact) || "[Name, title, email]";
  const mode = o.recipientMode ?? defaultRecipientMode(supplier);
  const recipient = oneLine(o.recipient ?? defaultRecipient(supplier, mode)) || "[Recipient name]";
  const products = plural(productCount(supplier), "product");
  const hasAntibiotics = supplier.items.some((i) => i.drug.is_antibiotic);
  const refs = hasAntibiotics
    ? [REFERENCES.mqas, REFERENCES.who, REFERENCES.nordic, REFERENCES.amria, REFERENCES.amriaPnec]
    : [REFERENCES.mqas, REFERENCES.who, REFERENCES.nordic];
  const request = evidenceRequest(supplier, table, o);
  const close = [
    `Please reply by ${date(o.replyBy)}. We will record your answer, or that we received none, in our supplier file.`,
    `Sincerely,\n\n${contact}\n${organization}`,
  ];
  const head = (subject: string) => [
    date(o.date),
    `To: ${recipient}\nAttention: Quality and Environment, Health and Safety`,
    `From: ${organization}\nContact: ${contact}`,
    `Subject: ${subject}`,
    `To whom it may concern,`,
  ];
  const subject = `Request for missing manufacturing evidence, ${products} on our formulary`;

  const body: Record<RecipientMode, () => (string | false)[]> = {
    contract_supplier: () => [
      ...head(subject),
      `You supply ${products} to ${organization} under contract. Please coordinate one reply across the supply chain: the application holder, the finished-dose maker and the maker of the active ingredient. Where another firm holds the evidence, please request it and tell us who will answer. We do not assume that you operate the sites named below.`,
      ...request,
      ...close,
    ],
    unconfirmed: () => [
      DRAFT_NOTICE,
      ...head(subject),
      `${organization} buys medicines that public US FDA data links to the ${bySite(supplier.items).length === 1 ? "site" : "sites"} below. Public records do not show who holds our supply contract for them. If you are not the right firm to answer, please tell us who is and forward this request.`,
      ...request,
      ...close,
    ],
    repackager: () => [
      ...head(`Request to confirm source products and forward an evidence request, ${products} on our formulary`),
      ...repackagerRequest(supplier, organization),
      ...close,
      `${"-".repeat(72)}\nATTACHMENT: MANUFACTURER EVIDENCE REQUEST\nFor: ${oneLine(supplier.name)}\nFrom: ${organization}\nReply by: ${date(o.replyBy)}\n${"-".repeat(72)}`,
      `${organization} buys medicines that public US FDA data links to the ${bySite(supplier.items).length === 1 ? "site" : "sites"} below, through ${recipient}.`,
      ...request,
    ],
  };

  return (
    [...body[mode](), `REFERENCES\n\n${refs.map((r, i) => `[${i + 1}] ${r.title}\n    ${r.url}`).join("\n")}`, REPLY_TABLE]
      .filter((s): s is string => typeof s === "string")
      .join("\n\n") + "\n"
  );
}
