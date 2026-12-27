import { countCaveat, dmrCounts, dmrView, epaEntries, epaSummary, exceedanceLine } from "./epa";
import {
  certificateEdition, certificateForms, certificateGaps, certificatesOf, evidenceMatrix, isFlagged, openGaps, rowStatusLabel, siteExpiryWarnings, siteRole, siteRoleText,
  STAGE_LABEL, type EvidenceRow, type ExpiryWarning, type SiteRole,
} from "./evidence";
import { hasOrders } from "./alternatives";
import { renewalStatus, unitName } from "./contract";
import { toCsv } from "./csv";
import { formularyVolume, type AuditRow } from "./formulary";
import { companyCertificates } from "./leaderboard";
import { date, number, oneLine, place, plural, siteName } from "./format";
import { ORDER_CAVEAT, orderSummary, orderText } from "./orders";
import { AMRIA_PNEC_URL, DEFAULT_PNEC_NG_L, ingredientPnecs, ngl, pnecNotes, strictest, WHO_GUIDANCE_URL } from "./pnec";
import { isRepackaged, isRepackLabel, splFor } from "./spl";
import { holdsBsiCertificate, isLabelTextLink, isUndisclosed, namesDrug, recordOf } from "./tiers";
import type { BsiCertificate, BuildMode, Company, Drug, EvidenceKey, Factory, FactoryLink, FactoryMap, IngredientPnec, Pnec, SplEvidence, SplMap } from "./types";

/**
 * Citations used in the letter and its technical annex. Each was read before being cited. The 2014 MQAS
 * text sets no effluent criteria, so the annex says so instead of implying it does.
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
  /** Null for a product that no public source ties to a factory. It stays on the letter, because the labeler can name the sites. */
  site: FactoryLink | null;
  /** Annual units on every line of the list that names this product. Null when they are in different units of measure. */
  units: number | null;
  /** The unit of measure the list gives for them, such as "carton". */
  unitOfMeasure?: string | null;
  /** What ranks it: those units or, where the list gives none, its Medicaid prescriptions. */
  volume: number;
  /** What the record says this site did for this product. */
  role: SiteRole;
  /** What public records leave open for this product at this site. */
  gaps: EvidenceRow[];
  factory?: Factory | null;
  label?: SplEvidence | null;
}

type LinkedItem = SupplierItem & { site: FactoryLink };
const linked = (items: SupplierItem[]): LinkedItem[] => items.filter((i): i is LinkedItem => i.site !== null);

/** The labeler is whom a hospital buys from, so it is the default. The factory view suits a buyer who already knows the supply chain. */
export type GroupBy = "labeler" | "factory";
export const GROUP_LABEL: Record<GroupBy, string> = { labeler: "Awarded labeler", factory: "Linked factory" };

export interface ContractRef {
  number: string | null;
  /** ISO date. */
  expiry: string | null;
}

export interface Supplier {
  key: string;
  /** The labeler, or in the factory view the maker behind the linked sites. */
  name: string;
  groupBy?: GroupBy;
  items: SupplierItem[];
  /** The firm on the label, set when that label declares only repacking or relabeling. It gets the letter, not the maker. */
  repackager?: string | null;
  company?: Company | null;
  /** Owns the linked site, where nothing shows that its reporting covers it. Never cited as the site's own disclosure. */
  parent?: Company | null;
  /** Reviewed companies behind the linked sites, where a labeler buys from more than one. */
  companies?: Company[];
  /** Contracts the list names for these products. */
  contracts?: ContractRef[];
  /** Firms behind the linked sites that hold BSI certificates at another address of the same name, and none at the linked one. */
  heldAtOtherSites?: { name: string; count: number }[];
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

/** A contract number in the hospital's own list settles who holds the contract. Nothing else here can. */
export const defaultRecipientMode = (s: Supplier): RecipientMode =>
  s.repackager ? "repackager" : s.groupBy === "labeler" && s.contracts?.some((c) => c.number) ? "contract_supplier" : "unconfirmed";

const labelers = (s: Supplier) => [...new Set(s.items.map((i) => oneLine(i.drug.labeler ?? "")).filter(Boolean))];

export function defaultRecipient(s: Supplier, mode: RecipientMode): string {
  if (mode !== "repackager" || s.groupBy === "labeler") return s.name;
  const firms = labelers(s);
  return s.repackager ?? (firms.length === 1 ? firms[0]! : "");
}

/** Names the supplier in lists, where a repackager and the maker behind it both matter. */
export const supplierLabel = (s: Supplier): string => (!s.repackager ? s.name : s.groupBy === "labeler" ? `${s.name} (repackager)` : `${s.repackager} (source maker: ${s.name})`);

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

const certified = new WeakMap<FactoryMap, Map<string, { name: string; count: number }>>();

/** Certificates by firm name, over every site on record. A firm we hold no company profile for can still hold some next door. */
function certifiedFirms(factories: FactoryMap | null): ReadonlyMap<string, { name: string; count: number }> {
  if (!factories) return new Map();
  let firms = certified.get(factories);
  if (!firms) {
    firms = new Map();
    for (const f of Object.values(factories)) {
      const count = certificatesOf(f).length || (holdsBsiCertificate(f) ? 1 : 0);
      if (count === 0) continue;
      const key = nameKey(f.name, f.fei);
      firms.set(key, { name: siteName(f), count: (firms.get(key)?.count ?? 0) + count });
    }
    certified.set(factories, firms);
  }
  return firms;
}

interface Grouping {
  groupBy: GroupBy;
  /** In the factory view, keeps a repackaged product apart from the maker's own. */
  byRepackager?: boolean;
  /** ISO date that contract renewals are judged on. */
  today?: string;
}

const NO_ROLE: SiteRole = { basis: "none", operations: [], makesApi: false, makesFdf: false };

/** The soonest contract end inside the renewal window. Null when none is. */
export const nextRenewal = (s: Supplier, today: string): string | null =>
  (s.contracts ?? []).flatMap((c) => (c.expiry && renewalStatus(c.expiry, today) === "renewal_window" ? [c.expiry] : [])).sort()[0] ?? null;

/**
 * Groups the NDC-matched lines by labeler or by maker. Name-only lines are
 * skipped: without an NDC we do not know whom the hospital buys from. By
 * labeler, a product without a linked factory counts too, because its labeler
 * is the one firm that can name the sites. By factory it has no group to join.
 */
function groupSuppliers(rows: AuditRow[], { factories, spl, companies }: SupplierSources, { groupBy, byRepackager = false, today = TODAY() }: Grouping, include: (i: SupplierItem) => boolean): Supplier[] {
  const suppliers = new Map<string, Supplier>();
  const volume = formularyVolume(rows);
  const totals = new Map<string, { units: number | null; volume: number; measures: Set<string | null> }>();
  const contracts = new Map<string, ContractRef[]>();
  for (const r of rows) {
    if (!r.drug) continue;
    const t = totals.get(r.drug.ndc) ?? { units: null, volume: 0, measures: new Set() };
    if (r.units !== null) t.measures.add(unitName(r.unitOfMeasure));
    totals.set(r.drug.ndc, { units: r.units === null ? t.units : (t.units ?? 0) + r.units, volume: t.volume + (volume?.of(r) ?? 0), measures: t.measures });
    const contract = { number: oneLine(r.contractNumber ?? "") || null, expiry: r.contractExpiry ?? null };
    if (contract.number || contract.expiry) contracts.set(r.drug.ndc, [...(contracts.get(r.drug.ndc) ?? []), contract]);
  }
  const labeled = groupBy === "labeler";
  const done = new Set<string>();
  for (const { drug } of rows) {
    if (!drug || done.has(drug.ndc)) continue;
    done.add(drug.ndc);
    const total = totals.get(drug.ndc)!;
    const mixed = total.measures.size > 1;
    for (const site of labeled && drug.factories.length === 0 ? [null] : drug.factories) {
      const factory = site && recordOf(site, factories);
      const item: SupplierItem = {
        drug, site, factory, units: mixed ? null : total.units, volume: total.volume, unitOfMeasure: mixed ? null : [...total.measures][0], label: splFor(spl, drug.ndc),
        role: site ? siteRole(drug, site, spl) : NO_ROLE, gaps: openGaps(evidenceMatrix(drug, factories, { site: site ?? undefined, spl })),
      };
      if (!include(item)) continue;
      // Ownership alone is no disclosure, so such a site keeps its own name and its parent's reporting stays off the letter.
      const owned = factory?.parent_disclosure_unconfirmed === true;
      const slug = owned ? null : factory?.company_slug;
      if (labeled || !site) {
        const name = oneLine(drug.labeler ?? "");
        const key = `labeler:${nameKey(name, drug.ndc)}`;
        let s = suppliers.get(key);
        if (!s) suppliers.set(key, (s = { key, name: name || `Unnamed labeler (NDC ${drug.ndc})`, groupBy, items: [], company: null, companies: [] }));
        const company = slug ? companies?.find((c) => c.slug === slug) : undefined;
        if (company && !s.companies!.includes(company)) s.companies!.push(company);
        if (!s.items.some((i) => i.drug.ndc === drug.ndc && i.site?.fei === site?.fei)) s.items.push(item);
        continue;
      }
      const repackager = byRepackager && isRepackaged(drug, spl) ? oneLine(drug.labeler ?? "") || null : null;
      const key = `${slug || nameKey(site.name, site.fei)}${repackager ? `|via:${nameKey(repackager, drug.ndc)}` : ""}`;
      let s = suppliers.get(key);
      if (!s) suppliers.set(key, (s = { key, name: siteName(site), groupBy, items: [], repackager, company: companies?.find((c) => c.slug === slug) ?? null, parent: owned ? (companies?.find((c) => c.slug === factory!.company_slug) ?? null) : null }));
      else if (site.name?.trim() && !s.items.some((i) => i.site?.name?.trim())) s.name = siteName(site);
      if (!s.items.some((i) => i.drug.ndc === drug.ndc && i.site?.fei === site.fei)) s.items.push(item);
    }
  }
  for (const s of suppliers.values()) {
    if (labeled && s.items.every((i) => isRepackaged(i.drug, spl))) s.repackager = s.name;
    const own = [...new Set(s.items.map((i) => i.drug.ndc))].flatMap((ndc) => contracts.get(ndc) ?? []);
    s.contracts = [...new Map(own.map((c) => [`${c.number}|${c.expiry}`, c])).values()];
    const firms = certifiedFirms(factories);
    const keys = (items: LinkedItem[]) => new Set(items.map((i) => nameKey(i.site.name, i.site.fei)));
    const here = keys(linked(s.items).filter((i) => holdsBsiCertificate(i.factory)));
    s.heldAtOtherSites = [...keys(linked(s.items).filter((i) => !isLabelTextLink(i.site)))].flatMap((k) => (here.has(k) ? [] : (firms.get(k) ?? [])));
  }
  const antibiotics = (s: Supplier) => s.items.filter((i) => i.drug.is_antibiotic);
  const rank = new Map([...suppliers.values()].map((s) => [s, { antibiotic: weight(antibiotics(s)), all: weight(s.items), count: antibiotics(s).length }]));
  return [...suppliers.values()].sort((a, b) => {
    const [x, y] = [rank.get(a)!, rank.get(b)!];
    const [p, q] = [nextRenewal(a, today), nextRenewal(b, today)];
    if (p !== q) return p === null ? 1 : q === null ? -1 : p.localeCompare(q);
    return y.antibiotic - x.antibiotic || y.count - x.count || y.all - x.all || b.items.length - a.items.length || a.name.localeCompare(b.name);
  });
}

/** One entry per product, with every linked site under it. */
function byProduct(items: SupplierItem[]): SupplierItem[][] {
  const products = new Map<string, SupplierItem[]>();
  for (const i of items) products.set(i.drug.ndc, [...(products.get(i.drug.ndc) ?? []), i]);
  return [...products.values()];
}

const openCount = (items: SupplierItem[]) => new Set(items.flatMap((i) => i.gaps.map((g) => g.key))).size;

/** Volume times open evidence items, so a product bought in bulk with nothing known about it weighs most. */
const weight = (items: SupplierItem[]) => byProduct(items).reduce((n, product) => n + product[0]!.volume * openCount(product), 0);

/** How the letters are ordered, in words for the reader. */
export const RANKING_NOTE = "Contracts up for renewal come first. The rest are ordered by antibiotic volume and how much evidence is open, then by number of antibiotics.";

/** Products in the order the letter and the schedule list them. */
export const byPriority = (s: Supplier): SupplierItem[][] =>
  byProduct(s.items).sort(
    (a, b) =>
      Number(b[0]!.drug.is_antibiotic) - Number(a[0]!.drug.is_antibiotic) || b[0]!.volume * openCount(b) - a[0]!.volume * openCount(a) ||
      openCount(b) - openCount(a) || a[0]!.drug.generic_name.localeCompare(b[0]!.drug.generic_name) || a[0]!.drug.ndc.localeCompare(b[0]!.drug.ndc),
  );

/** Makers with no public disclosure behind the NDCs in this formulary. A maker known only from label text is not confirmed, so it is left out. */
export const undisclosedSuppliers = (rows: AuditRow[], factories: FactoryMap | null, companies: Company[] | null = null): Supplier[] =>
  groupSuppliers(rows, { factories, companies }, { groupBy: "factory" }, (i) => i.site !== null && !isLabelTextLink(i.site) && isUndisclosed(i.site.tier));

const TODAY = () => new Date().toISOString().slice(0, 10);

/** A certified site still has a question open when its certificate leaves out a stage, runs out soon, or has no current expiry date on record. */
const certificateOpen = (i: SupplierItem, today: string) => certificatesOf(i.factory).some((c) => certificateGaps(c, today).length > 0);

/** Every supplier public records leave a question about, whatever its tier. */
export const openQuestionSuppliers = (rows: AuditRow[], sources: SupplierSources, today = TODAY(), groupBy: GroupBy = "labeler"): Supplier[] =>
  groupSuppliers(rows, sources, { groupBy, byRepackager: true, today }, (i) => (i.site?.tier === "bsi_certified" && i.factory ? certificateOpen(i, today) : i.gaps.length > 0));

/** How far the letters reach over an audited list, so nothing on it goes missing without a word. */
export interface LetterCoverage {
  total: number;
  covered: number;
  /** Matched by NDC and left out because no factory is linked. Only the factory view leaves these out. */
  unlinked: number;
  /** Matched by NDC with every question answered by public records. */
  settled: number;
  /** No NDC match, so nobody to write to: a name alone, or a line outside the index. */
  unidentified: number;
}

export function letterCoverage(rows: AuditRow[], suppliers: Supplier[]): LetterCoverage {
  const written = new Set(suppliers.flatMap((s) => s.items.map((i) => i.drug.ndc)));
  const left = rows.filter((r) => r.drug && !written.has(r.drug.ndc));
  const unlinked = left.filter((r) => r.drug!.factories.length === 0).length;
  const unidentified = rows.filter((r) => !r.drug).length;
  return { total: rows.length, covered: rows.length - left.length - unidentified, unlinked, settled: left.length - unlinked, unidentified };
}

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

const GAP_STATUS = { documented: "Documented", partially_documented: "Partly documented", unresolved: "Unresolved", compliance_flag: "Compliance flag" };

/** What fits on one page. The product schedule lists everything. */
const MAX_PRODUCTS = 5;
const MAX_SITES = 2;
const MAX_CERTIFICATES = 3;
const MAX_TARGETS = 5;

const siteLines = (lead: string, all: SupplierItem[]) => {
  const items = linked(all);
  if (items.length === 0) return [`     ${lead}: none in the public records we hold. Please name the finished-dose and API sites`];
  return [
  ...items.slice(0, MAX_SITES).map(({ site, role }) => `     ${lead}: ${siteName(site)}, ${place(site)} (FEI ${site.fei}); ${siteRoleText(role)}${site.unconfirmed_address_match ? "; matched by address only, please confirm" : isLabelTextLink(site) ? "; matched by label text only, please confirm" : ""}`),
  ...(items.length > MAX_SITES ? [`     And ${plural(items.length - MAX_SITES, "more linked site")}`] : []),
  ];
};

/** Rows whose sources an FDA-only build leaves out. */
const THIRD_PARTY: EvidenceKey[] = ["certificate_scope", "company_reporting"];

/** Open items by status. One that is open at only some of the sites names them. */
function gapLine(items: SupplierItem[], fdaOnly: boolean): string {
  const found = new Map<string, Map<string, string[]>>();
  for (const { gaps, site } of items) {
    for (const g of gaps) {
      const status = fdaOnly && g.status === "unresolved" && THIRD_PARTY.includes(g.key) ? "Not checked, source not in this build" : GAP_STATUS[g.status];
      const labels = found.get(status) ?? new Map<string, string[]>();
      labels.set(g.label, [...(labels.get(g.label) ?? []), ...(site ? [site.fei] : [])]);
      found.set(status, labels);
    }
  }
  return [...found]
    .map(([status, labels]) => `${status}: ${[...labels].map(([label, feis]) => `${label}${feis.length > 0 && feis.length < items.length ? ` (FEI ${feis.join(", ")})` : ""}`).join(", ")}`)
    .join(". ");
}

/** Products from one supplier often share a site and its gaps. Saying so once keeps the letter to a page. */
function productLines(products: SupplierItem[][], fdaOnly: boolean): string {
  const seen = new Map<string, number>();
  const once = (text: string, n: number, what: string) => {
    const first = seen.get(text);
    if (first === undefined) seen.set(text, n);
    return first === undefined ? text : `     ${what} as product ${first}`;
  };
  return products
    .map((items, i) => {
      const { drug, units, unitOfMeasure } = items[0]!;
      const gaps = gapLine(items, fdaOnly);
      return [
        `  ${i + 1}. ${productName(drug)}. NDC ${drug.ndc}, labeled by ${units !== null ? labeledBy(drug).replace(/\.$/, "") : labeledBy(drug)}${units !== null ? `. ${plural(units, "unit")}${unitOfMeasure ? ` (${unitOfMeasure})` : ""} a year` : ""}`,
        once(siteLines("Site on record", items).join("\n"), i + 1, "Same site and role"),
        ...(gaps ? [once(`     ${gaps}`, i + 1, "Same open items")] : []),
      ].join("\n");
    })
    .join("\n");
}

/** The whole list in two sentences, so that the five products below it are not mistaken for all of them. */
function productSummary(products: SupplierItem[][], fdaOnly: boolean): string {
  const total = products.length;
  const open = (key: EvidenceKey) => products.filter((p) => p.some((i) => i.gaps.some((g) => g.key === key && g.status !== "compliance_flag"))).length;
  const parts = ([
    ["the active ingredient (API) site", open("api_identity")],
    ["the finished-dose site", open("fdf_identity")],
    ["a certificate for the product and stage", fdaOnly ? 0 : open("certificate_scope")],
  ] as const).filter(([, n]) => n > 0);
  const antibiotics = products.filter((p) => p[0]!.drug.is_antibiotic).length;
  const sites = bySite(products.flat()).length;
  const unlinked = products.filter((p) => linked(p).length === 0).length;
  return [
    `${plural(total, "product")}${sites > 0 ? ` at ${plural(sites, "site")}` : ""}${unlinked > 0 ? `${sites > 0 ? ", " : " with "}${sites > 0 ? `${number(unlinked)} of them with ` : ""}no factory on record` : ""}, ${antibiotics === 0 ? "none an antibiotic" : antibiotics === total ? (total === 1 ? "an antibiotic" : "all antibiotics") : `${number(antibiotics)} of them antibiotics`}.`,
    parts.length > 0 && `Not fully documented in public records: ${parts.map(([what, n]) => (total === 1 ? what : `${what} for ${number(n)}`)).join(", ")}.`,
    sites > 0 && "A linked site did not necessarily make a specific lot.",
  ].filter(Boolean).join(" ");
}

/** Which opening leads. A letter can need more than one, because a supplier can have several sites. */
export type LetterOpening = "epa_flagged" | "regulatory_order" | "partial_certificate" | "company_disclosed" | "fda_only" | "undisclosed" | "label_text" | "unlinked";

export const OPENING_LABEL: Record<LetterOpening, string> = {
  epa_flagged: "EPA record",
  regulatory_order: "regulator’s order",
  partial_certificate: "certificate scope",
  company_disclosed: "company disclosure",
  fda_only: "certification not checked",
  undisclosed: "no disclosure found",
  label_text: "site known only from label text",
  unlinked: "no factory on record",
};

const companiesOf = (s: Supplier): Company[] => (s.company ? [s.company] : (s.companies ?? []));
const reporters = (s: Supplier) => companiesOf(s).filter((c) => c.reporting_channel === "public" || c.reporting_channel === "partial_public");

const discloses = (s: Supplier) =>
  reporters(s).length > 0 ||
  s.items.some((i) => i.site?.tier === "company_disclosed" || i.factory?.evidence?.some((e) => e.level === "company_disclosed"));

/** An order is never passed on to a product whose only tie to the site is an unconfirmed address. A label-text link carries no factory record at all. */
const ordered = (i: LinkedItem) => hasOrders(i.factory) && !i.site.unconfirmed_address_match;

/** The tier alone is enough when the factory record did not load: never tell a certified site we found nothing. */
const holdsCertificate = (i: SupplierItem): i is LinkedItem => i.site !== null && (holdsBsiCertificate(i.factory) || i.site.tier === "bsi_certified");

/** Every opening that is true of this supplier, most specific first. "undisclosed" stands in only where nothing else is known of the linked sites, and never in an FDA-only build. */
export function letterOpenings(s: Supplier, buildMode?: BuildMode | null): LetterOpening[] {
  const found: (LetterOpening | false)[] = [
    linked(s.items).some((i) => isFlagged(i.site)) && "epa_flagged",
    linked(s.items).some(ordered) && "regulatory_order",
    s.items.some(holdsCertificate) && "partial_certificate",
    discloses(s) && "company_disclosed",
    buildMode === "fda_only" && "fda_only",
  ];
  const known = found.filter((o): o is LetterOpening => o !== false);
  const sites = linked(s.items).length;
  const byText = linked(s.items).filter((i) => isLabelTextLink(i.site)).length;
  if (known.length === 0 && sites > byText) known.push("undisclosed");
  if (byText > 0) known.push("label_text");
  return sites < s.items.length ? [...known, "unlinked"] : known;
}

/** One entry per site, however many products link to it. */
const bySite = (items: SupplierItem[]): LinkedItem[] => [...new Map(linked(items).map((i) => [i.site.fei, i])).values()];
const sentenceList = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/**
 * Where every statement about what we hold comes from. The letter goes out under
 * the hospital's name, and the hospital searched and verified nothing itself.
 */
/** Companies with amr_benchmark_2026_assessed in companies.json, and never the whole file. A test holds the two together. */
export const BENCHMARKED_COMPANIES = 14;
export const COMPILED = `According to public records compiled in RxFootprint (reviewing ${BENCHMARKED_COMPANIES} benchmarked companies and selected public BSI listings)`;
const COMPILED_AGAIN = "According to the same records";

/** Our screening rule put the site here. EPA itself designated nothing. */
const SCREENED = "(meeting RxFootprint's screening threshold; not an EPA agency designation)";

function epaParagraph(items: SupplierItem[]): string {
  const sites = bySite(items).filter((i) => isFlagged(i.site));
  const lines = sites.slice(0, MAX_SITES).map(({ site, factory }) => {
    const echo = factory?.epa_echo;
    const where = `  - ${siteName(site)}, ${place(site)} (FEI ${site.fei})`;
    if (!echo) return `${where}: the program details are not in our copy of the record.`;
    const dmr = dmrView(echo);
    const counts = dmrCounts(echo);
    return [
      sites.length === 1 ? where : `${where}: ${epaSummary(echo)}.`,
      counts && `    Discharge monitoring under permit ${dmr!.permits.join(", ")}: ${counts}.`,
      ...(dmr?.exceedances ?? []).slice(0, 2).map((x) => `      Exceedance: ${exceedanceLine(x)}.`),
      counts && `    ${dmr!.note}`,
      countCaveat(echo) && `    About this record: ${countCaveat(echo)}`,
      `    Source: ${echo.source_url}`,
    ].filter(Boolean).join("\n");
  });
  const counts = sites.map((i) => i.factory?.epa_echo?.dmr_summary).filter((d) => d != null);
  const only = sites.length === 1 ? sites[0]!.factory?.epa_echo : null;
  return `Public US EPA ECHO records list ${only ? epaEntries(only) : "the entries below"} at ${sites.length === 1 ? "a linked facility" : `${sites.length} linked facilities`} ${SCREENED}:

${lines.join("\n")}${sites.length > MAX_SITES ? `\n  - And ${plural(sites.length - MAX_SITES, "more site")}, marked in the product schedule` : ""}

${
    counts.some((d) => d.overdue_report_violations > 0) ? "An overdue report is a reporting violation, not a measured exceedance. " : ""
  }${counts.some((d) => d.action_level_results > 0) ? "An action-level result is not a breach of an enforceable limit. " : ""}These records cover permit and program compliance. They do not measure antibiotic concentrations, so they neither show nor rule out an antibiotic discharge.`;
}

/** Orders are quoted whole, with status and appeal. One case can name several plants, so it is told once and the others are listed. */
function ordersParagraph(items: SupplierItem[]): string {
  const orders = bySite(items.filter((i) => i.site !== null && ordered(i as LinkedItem))).flatMap(({ site, factory }) => (factory?.regulatory_orders ?? []).map((o) => ({ site, o })));
  const byCase = new Map<string, typeof orders>();
  for (const x of orders) byCase.set(x.o.case_id, [...(byCase.get(x.o.case_id) ?? []), x]);
  const cases = [...byCase.values()];
  const name = ({ site }: (typeof orders)[number]) => `${siteName(site)}, ${place(site)} (FEI ${site.fei})`;
  const lines = cases.slice(0, MAX_SITES).map(([first, ...others]) =>
    [
      `  - ${name(first!)}: ${oneLine(orderSummary(first!.o))}`,
      others.length > 0 && `    The same case names ${sentenceList(others.map(name))}. Their entries can differ and are in the product schedule.`,
      `    Source: ${first!.o.source_url}`,
    ].filter(Boolean).join("\n"),
  );
  return `Public records of Indian regulators name ${orders.length === 1 ? "a site" : "sites"} linked to products we buy:\n\n${lines.join("\n")}${
    cases.length > lines.length ? `\n  - And ${plural(cases.length - lines.length, "more case")}, listed in the product schedule` : ""
  }\n\n${ORDER_CAVEAT}. If our record is out of date, please send us the current order or closure.`;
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
  const sites = bySite(items).filter(holdsCertificate);
  const where = (i: LinkedItem) => `${siteName(i.site)}, ${place(i.site)}`;
  const listed: string[] = [];
  const summaries: string[] = [];
  let total = 0;
  for (const s of sites) {
    const drugs = items.filter((i) => i.site?.fei === s.site.fei).map((i) => i.drug);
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
  const kept = listed.slice(0, MAX_CERTIFICATES);
  if (listed.length > kept.length) kept.push(`  - And ${plural(listed.length - kept.length, "more certificate")} that ${listed.length - kept.length === 1 ? "names" : "name"} a product on this list`);
  return [
    `${COMPILED}, BSI's public directory lists ${total > 1 ? "BSI certificates" : "a BSI certificate"} for antibiotic manufacturing at ${sentenceList(sites.map(where))}, and we recognize that work${kept.length > 0 ? `:\n\n${kept.join("\n")}` : "."}`,
    ...summaries,
    "A certificate covers only the products, dosage forms and stages it names. Please tell us which one applies to each product, and send the same evidence for what it leaves out.",
  ].join("\n\n");
}

/** Facts first, in the third person: the reader may be a distributor or repackager, not the maker. */
function openingParagraph(kind: LetterOpening, s: Supplier, today: string): string {
  switch (kind) {
    case "epa_flagged":
      return epaParagraph(s.items);
    case "regulatory_order":
      return ordersParagraph(s.items);
    case "partial_certificate":
      return certificateParagraph(s.items, today);
    case "company_disclosed": {
      // The reviewers' notes on a company never go into a letter. Its reporting channel says the same in words meant for the supplier.
      const reps = reporters(s);
      const methodOnly = reps.length > 0 && reps.every((c) => c.public_quantitative_reporting === false);
      const partialQuant = !methodOnly && reps.some((c) => c.reporting_channel === "partial_public");
      return `${COMPILED}, there is public company-level reporting on antibiotic wastewater for ${reportingNames(s)}.${
        methodOnly
          ? " Public documents describe methods rather than product compliance levels; compliance results reached the AMR Benchmark in confidence or are not published, so a buyer cannot check them."
          : partialQuant
            ? " Some results are published. Others reached the AMR Benchmark in confidence or are missing, so a buyer cannot check them."
            : ""
      }${reportSources(s)} It covers the company, not the products and sites below, so our questions are about those.${heldElsewhere(s)}`;
    }
    case "fda_only":
      return FDA_ONLY_NOTICE;
    case "undisclosed": {
      const hasAb = s.items.some((i) => i.drug.is_antibiotic);
      if (!hasAb) {
        return "According to public records compiled in RxFootprint, no independent wastewater certification exists for this type of drug, and no public record names manufacturing wastewater controls for the products below. That is a gap in the public record, not a finding about any site. If you already publish wastewater discharge or site information, please send us the link.";
      }
      const channels = companiesOf(s).map((c) => c.reporting_channel);
      return `${COMPILED}, no current public company disclosure covers how active substances in wastewater are controlled at the sites below, and no BSI certificate is matched to them. Those records are not a complete list of certificates.${heldElsewhere(s)}${
        channels.includes("benchmark_only")
          ? " The AMR Benchmark reports receiving some information in confidence, which a buyer cannot check."
          : channels.includes("historical_only")
            ? " Earlier reporting is on record, but nothing current."
            : channels.includes("general_esg_only")
              ? " General environmental reporting is on record, with no antibiotic discharge results in what was read."
              : ""
      }${s.items.some((i) => i.factory?.parent_disclosure_unconfirmed) ? " A parent company of a site below publishes some results, but nothing in the records shows that they cover that site." : ""} That is a gap in the public record, not a finding about any site. If this has already been published, or a site holds a certificate, please send us the link or number and we will correct our record.`;
    }
    case "label_text": {
      const products = byProduct(s.items.filter((i) => i.site !== null && isLabelTextLink(i.site)));
      return `For ${products.length === productCount(s) ? (products.length === 1 ? "the product below" : "the products below") : `${number(products.length)} of the products below`}, the site shown rests only on a maker and place printed on a label. No facility ID confirms it. Please confirm or correct the finished-dose site and name the active ingredient (API) site.`;
    }
    case "unlinked": {
      const products = byProduct(s.items.filter((i) => i.site === null));
      const all = products.length === productCount(s);
      const [one, many] = all ? ["the product below", "the products below"] : ["one of the products below", `${number(products.length)} of the products below`];
      return `Public records do not tie ${products.length === 1 ? one : many} to an FDA-registered facility${all ? "" : `: ${sentenceList([
        ...products.slice(0, MAX_PRODUCTS).map((p) => `NDC ${p[0]!.drug.ndc}`), ...(products.length > MAX_PRODUCTS ? [`${number(products.length - MAX_PRODUCTS)} more in the product schedule`] : []),
      ])}`}. As the labeler, please disclose both the finished-dose manufacturing site and the active ingredient (API) site for ${products.length === 1 ? "it" : "each"}.`;
    }
  }
}

const reportingNames = (s: Supplier): string => {
  const named = reporters(s).map((c) => oneLine(c.name));
  return named.length > 0 ? sentenceList(named) : s.groupBy === "labeler" ? "a company behind the linked sites" : oneLine(s.company?.name ?? s.name);
};
const reportSources = (s: Supplier): string => {
  const urls = reporters(s).flatMap((c) => c.amr_benchmark_url ?? []).slice(0, MAX_SITES);
  return urls.length > 0 ? ` ${urls.length === 1 ? "Source" : "Sources"}: ${urls.join(" and ")}` : "";
};

/** Several openings can cite the same records. The full description is given once. */
function openingText(kinds: LetterOpening[], s: Supplier, today: string): string {
  const [first, ...rest] = kinds.map((kind) => openingParagraph(kind, s, today)).join("\n\n").split(COMPILED);
  return rest.length === 0 ? first! : `${first}${COMPILED}${rest.join(COMPILED_AGAIN)}`;
}

/** Certificates the company holds that we could not tie to a site on this letter. Said so the reader is not told less than we know. */
function heldElsewhere(s: Supplier): string {
  const matched = new Set(s.items.filter(holdsCertificate).map((i) => i.factory?.company_slug));
  if (s.company && matched.size > 0) return "";
  const firms = (s.heldAtOtherSites ?? []).map(({ name, count }) =>
    ` BSI's directory lists ${plural(count, "certificate")} for ${oneLine(name)} at another address. The records do not match ${count === 1 ? "it" : "them"} to the sites below, so please tell us which sites and products ${count === 1 ? "it covers" : "they cover"}.`,
  );
  // The company's own count covers its sites, so the two are never both given.
  const byCompany = companiesOf(s).map((company) => {
    const held = matched.has(company.slug) ? null : companyCertificates(company);
    if (!held || held.count === 0) return "";
    const one = held.count === 1;
    return ` BSI's directory lists ${held.count === null ? "certificates" : plural(held.count, "certificate")} for ${oneLine(company.name)}. The records do not match ${one ? "it" : "them"} to the sites below, so please tell us which sites and products ${one ? "it covers" : "they cover"}.`;
  }).join("");
  return byCompany || firms.join("");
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

/** What each question asks for, in a line or two. The technical annex spells out the thresholds. Asked only when a line on this supplier's list leaves it open. */
function shortRequests(open: Set<EvidenceKey>, antibiotics: boolean, flagged: boolean, expiring: ExpiryWarning[], fdaOnly: boolean): string[] {
  const list: (string | false)[] = [
    (open.has("api_identity") || open.has("fdf_identity")) &&
      "Manufacturing locations. Both the finished-dose site and the API synthesis or fermentation site for every product, with name, address, FEI and approved alternates, and the sites for intermediates and primary packaging.",
    antibiotics && open.has("certificate_scope") &&
      "Certification (Nordic criterion A). The certificate for each site, with the products, dosage forms and stages it covers and its expiry date. AMRIA or BSI certification is not WHO Good or WHO Stringent certification, so state which you hold.",
    expiring.length > 0 && renewalRequest(expiring),
    antibiotics && open.has("company_reporting") &&
      `Measurement (Nordic criterion B). Results in undiluted effluent and after dilution, against ${fdaOnly ? "the discharge target you use, with its source" : "both WHO targets above"}, with the method (ECA or ECM), LOQ and sampling dates.`,
    antibiotics && open.has("company_reporting") &&
      "Treatment and waste (Nordic criteria C and D). The treatment route, any shared plant that receives the effluent, solid waste handling and the open items in your corrective action plan.",
    !antibiotics &&
      "Wastewater procedures. Whether the API maker and the finished-product maker have procedures to limit active substance in wastewater and waste, any shared plant that receives the effluent, any discharge testing performed, and the target used.",
    open.has("regulatory_record") &&
      `Permits and compliance. Current permits, and any enforcement action or exceedance in the past five years.${flagged ? " For each finding cited above, give the cause, the corrective action and the date it was closed." : ""}`,
  ];
  return list.filter((q): q is string => typeof q === "string");
}

/** The same questions in full, for the technical annex. */
function requests(open: Set<EvidenceKey>, antibiotics: boolean, epa: boolean, expiring: ExpiryWarning[], fdaOnly: boolean): string[] {
  const list: (string | false)[] = [
    (open.has("api_identity") || open.has("fdf_identity")) &&
      `Manufacturing locations (WHO Table A6.1, transparency). For each NDC, give the name, address and FEI of every site that performs: (a) API synthesis or fermentation, (b) active intermediates, (c) finished-dose manufacture and (d) primary packaging. List the approved alternate suppliers for each stage.${
        antibiotics && !fdaOnly ? " WHO's Good and Stringent levels apply to a product only when every facility from API synthesis or fermentation to primary packaging meets at least that level." : ""
      }`,
    antibiotics && open.has("certificate_scope") &&
      `Certification (Nordic criterion A; WHO Table A6.1). For each site, name the standard and edition, the certificate number, and the exact molecules, dosage forms and manufacturing stages it covers, and the date it is valid until. Please send the certificate. Certification to the AMRIA Antibiotic Manufacturing Standard, including edition 2.1, is not WHO Good or WHO Stringent certification: WHO's guidance goes beyond that standard in several respects (WHO Box 5). State which you hold.`,
    expiring.length > 0 && renewalRequest(expiring),
    // This build holds no WHO data, so it states none of WHO's thresholds and asks for the supplier's own.
    antibiotics && fdaOnly && open.has("company_reporting") &&
      `Measurement (Nordic criterion B). For each antibiotic and stage, give the result in undiluted effluent and after dilution, the discharge target you compare it with and its source, whether it comes from chemical analysis (ECA) or mass balance (ECM), the limit of quantification (LOQ), and the sampling point, dates and production campaign.`,
    antibiotics && !fdaOnly && open.has("company_reporting") &&
      `Measurement (Nordic criterion B; WHO Table 2 and Annex 5). For each antibiotic and stage:
   - Say whether sampling follows production campaigns and expected peak release, or whether the result is an annual average. WHO asks for sampling when concentrations are expected to peak.
   - Say whether the result comes from chemical analysis (ECA) or mass balance (ECM). WHO does not accept mass balance for fermentation-based processes, which need ECA.
   - Give the limit of quantification (LOQ) beside each target listed above. For WHO Stringent, the LOQ in undiluted effluent must be below PNECres and no more than 10 times PNECeco.
   - Report results against both WHO targets. At the Stringent level, undiluted effluent must be strictly below PNECres (ECA < PNECres), and the diluted concentration must be below PNECeco.`,
    open.has("company_reporting") &&
      (fdaOnly && antibiotics
        ? `Wastewater treatment and discharge (Nordic criterion C). Describe the treatment route, name any shared or third-party plant that receives the effluent, and say whether compliance is assessed at end of pipe or in receiving water, with the dilution factor. For any zero liquid discharge (ZLD) claim, send operating records that verify it.`
        : antibiotics
        ? `Wastewater treatment and discharge (Nordic criterion C; WHO Section 3). Describe the treatment route and name any shared or third-party plant that receives the effluent. Say whether compliance is assessed at end of pipe before release, or in receiving water after dilution, and state the dilution factor. If effluent goes to a municipal plant, give results from before it leaves your site. For any zero liquid discharge (ZLD) claim, send operating records that verify it and say where recovered water goes. Water applied to land or used in horticulture is not strictly ZLD under WHO's guidance and must meet the effluent targets.`
        : `Wastewater procedures. Do the API maker and the finished-product maker both have standard operating procedures to minimize active substance in wastewater? Name any shared or third-party treatment plant that receives the effluent.`),
    open.has("company_reporting") &&
      (fdaOnly && antibiotics
        ? `Solid waste, resistant bacteria and corrective action (Nordic criterion D). Describe how solid waste, fermentation biomass and sludge are handled, how much of the API that removes and how it was validated, and any treatment that reduces resistant bacteria. Send the current corrective and preventive action plan and its open items.`
        : antibiotics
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
  ["Sites and stages", "Name, address, FEI and stage of each site"],
  ["Certificate", "Number, standard, edition, scope and expiry date"],
  ["PNEC", "Target and its source. Antibiotics only"],
  ["Measurement", "Result, ECA or ECM, LOQ, dilution, sampling point and date"],
  ["Permits and actions", "Permit numbers, open actions, cause and closure date"],
];

export const REPLY_TABLE = [
  "STRUCTURED REPLY",
  "",
  "Items follow WHO 2024 (Annex 6) and Nordic criteria A to D. Please complete one table per product.",
  "",
  "| Item | What to provide | Your answer | Document reference | Document date |",
  "|---|---|---|---|---|",
  ...REPLY_ITEMS.map(([item, what], i) => `| ${i + 1}. ${item} | ${what} | | | |`),
].join("\n");

const EVERYDAY_REPLY_TABLE = [
  "STRUCTURED REPLY",
  "",
  "Please complete one table per product.",
  "",
  "| Item | What to provide | Your answer | Document reference | Document date |",
  "|---|---|---|---|---|",
  "| 1. Sites and stages | Name, address, FEI and stage of each site | | | |",
  "| 2. Wastewater and waste procedures | Destination plant, any discharge testing, and the target used | | | |",
  "| 3. Permits and actions | Permit numbers, open actions, cause and closure date | | | |",
].join("\n");

export const productCount = (s: Supplier) => new Set(s.items.map((i) => i.drug.ndc)).size;

const openItems = (supplier: Supplier, today: string): Set<EvidenceKey> => {
  const open = new Set(supplier.items.flatMap((i) => i.gaps.map((g) => g.key)));
  if (supplier.items.some((i) => certificateOpen(i, today))) open.add("certificate_scope");
  return open;
};

const isCited = (openings: LetterOpening[]) => openings.includes("epa_flagged") || openings.includes("regulatory_order");

/** One line per ingredient: both frameworks, or what is missing. */
function shortLimit(p: Limit, fdaOnly: boolean): string {
  if (fdaOnly && strictest(p) === null) return `  - ${capital(p.ingredient)}: state the target you use and its source.`;
  if (strictest(p) === null) {
    return `  - ${capital(p.ingredient)}: no WHO or AMRIA value found. ${p.partner ? "State the target you use and its source." : `Default target of ${DEFAULT_PNEC_NG_L} ng/L applies unless you can justify another.`}`;
  }
  return `  - ${capital(p.ingredient)}: WHO PNECres ${ngl(p.who_pnec_res_ng_l)}, PNECeco ${ngl(p.who_pnec_eco_ng_l)}; AMRIA PNEC-MIC ${ngl(p.amria_pnec_mic_ng_l)}, PNEC-ENV ${ngl(p.amria_pnec_env_ng_l)}`;
}

/** Says what an answer, and no answer, leads to, without telling the supplier that ignoring the letter costs nothing. */
export const RECORDED = "Responses and non-responses are recorded in our P&T Committee and contract-renewal dossier.";
export const CONFIDENTIALITY =
  "We offer standard mutual confidentiality (NDA) handling for manufacturing site disclosures. If you claim that an item is confidential, name the item and the product it covers, and answer the rest.";

/** The request itself: what we found, what is open and what we ask for. A repackager forwards this part unchanged. */
function evidenceRequest(supplier: Supplier, table: Pnec[], o: LetterOptions): (string | false)[] {
  const products = byPriority(supplier);
  const shown = products.slice(0, MAX_PRODUCTS);
  const limits = limitsFor(shown.map((p) => p[0]!.drug), table);
  const hasAntibiotics = supplier.items.some((i) => i.drug.is_antibiotic);
  const fdaOnly = o.buildMode === "fda_only";
  const openings = letterOpenings(supplier, o.buildMode);
  const asks = shortRequests(openItems(supplier, o.date), hasAntibiotics, isCited(openings), supplierExpiryWarnings(supplier, o.date), fdaOnly);
  const ranked = shown.some((p) => p[0]!.units !== null) ? "volume and open evidence" : shown.some((p) => p[0]!.volume > 0) ? "US Medicaid volume and open evidence" : "open evidence";
  const rest = products.length - shown.length;

  return [
    openingText(openings, supplier, o.date),
    `PRODUCTS AND OPEN EVIDENCE\n\n${productSummary(products, fdaOnly)}\n\n${rest > 0 ? `First ${shown.length} by ${ranked}. The other ${number(rest)} are in the attached product schedule:\n\n` : ""}${productLines(shown, fdaOnly)}`,
    hasAntibiotics &&
      `DISCHARGE TARGETS (PNEC)\n\n${limits.slice(0, MAX_TARGETS).map((p) => shortLimit(p, fdaOnly)).join("\n")}${limits.length > MAX_TARGETS ? `\n  - And ${limits.length - MAX_TARGETS} more in the product schedule` : ""}`,
    asks.length > 0 && `WHAT WE ARE ASKING FOR\n\n${asks.map((q, i) => `${i + 1}. ${q}`).join("\n")}\n\nOur technical annex, available on request, gives the thresholds behind each item.`,
    `CONTINUITY OF SUPPLY\n\nThis inquiry does not disrupt active clinical supply, and patients come first. We ask for our next contract renewal or group purchasing organization (GPO) request for information. Please tell us about any supply risk a change could create. ${RECORDED}${
      supplier.items.some((i) => i.site?.hotspot_id != null)
        ? " At least one site is in a region where published studies examined pharmaceutical pollution. We are not attributing any discharge to a site listed here."
        : ""
    }`,
    `CONFIDENTIALITY\n\n${CONFIDENTIALITY}`,
  ];
}

/**
 * The criteria behind the letter, for the buyer to attach or to answer questions
 * with. It holds what one page cannot: every threshold, all ingredients on the
 * list, and the documents the questions come from.
 */
export function technicalAnnex(supplier: Supplier, table: Pnec[], o: LetterOptions): string {
  const limits = limitsFor(supplier.items.map((i) => i.drug), table);
  const hasAntibiotics = limits.length > 0;
  const fdaOnly = o.buildMode === "fda_only";
  const openings = letterOpenings(supplier, o.buildMode);
  const asks = requests(openItems(supplier, o.date), hasAntibiotics, isCited(openings), supplierExpiryWarnings(supplier, o.date), fdaOnly);
  const refs = hasAntibiotics
    ? [REFERENCES.mqas, REFERENCES.who, REFERENCES.nordic, REFERENCES.amria, REFERENCES.amriaPnec]
    : [REFERENCES.mqas, REFERENCES.who, REFERENCES.nordic];
  return `${[
    `TECHNICAL ANNEX TO OUR MANUFACTURING EVIDENCE REQUEST\nFor: ${oneLine(supplier.name)}\nFrom: ${oneLine(o.organization) || "[Organization name]"}\nDate: ${date(o.date)}`,
    hasAntibiotics &&
      `DISCHARGE TARGETS FOR THESE ANTIBIOTICS\n\n${
        fdaOnly
          ? "This build does not load predicted no-effect concentrations (PNEC), so it lists no values. WHO 2024, Annex 1, Table A1.1 [2] and the AMR Industry Alliance, June 2026 revision [5] publish them."
          : "Predicted no-effect concentrations (PNEC) from WHO 2024, Annex 1, Table A1.1 [2] and the AMR Industry Alliance, June 2026 revision [5]."
      } PNECres and PNEC-MIC address resistance. PNECeco and PNEC-ENV address aquatic life. Where the two differ, please report against both.\n\n${limits.map((p) => limitLine(p, fdaOnly)).join("\n")}`,
    asks.length > 0 &&
      `EACH REQUEST IN FULL\n\nPlease answer for each site listed, and for the maker of the active ingredient.\n\n${asks.map((q, i) => `${i + 1}. ${q}`).join("\n\n")}`,
    `BASIS FOR THIS REQUEST\n\nThis request supplements supplier qualification under the WHO Model Quality Assurance System for procurement agencies (MQAS) [1]. The 2014 MQAS text covers product quality and does not set effluent criteria itself, so these questions fill that gap. ${
      hasAntibiotics
        ? "They draw on WHO's 2024 guidance on antibiotic manufacturing waste, including its example audit checklist (Annex 6, Table A6.1) [2], and on the award criteria used in joint Nordic tenders [3], which are based on the AMR Industry Alliance standard [4]. WHO names procurers among the guidance's intended users."
        : "They draw on the example audit checklist in WHO's 2024 guidance (Annex 6, Table A6.1) [2] and on the wastewater and waste criteria used in joint Nordic tenders [3]. Both were written for antibiotics; we are asking the same of other medicines."
    } WHO also asks those who adopt its guidance to assess whether new criteria could disturb supply (WHO Section 6.1).`,
    `REFERENCES\n\n${refs.map((r, i) => `[${i + 1}] ${r.title}\n    ${r.url}`).join("\n")}`,
  ].filter((t): t is string => typeof t === "string").join("\n\n")}\n`;
}

const SCHEDULE_KEYS: EvidenceKey[] = ["api_identity", "fdf_identity", "certificate_scope", "company_reporting", "regulatory_record"];

/** Every product and linked site on the supplier's list, with blank columns for its answers. */
export function productScheduleCsv(supplier: Supplier, table: Pnec[], o: Pick<LetterOptions, "buildMode">): string {
  const fdaOnly = o.buildMode === "fda_only";
  const target = (pick: (p: Limit) => number | null, limits: Limit[]) => limits.flatMap((p) => (pick(p) === null ? [] : [`${p.ingredient} ${pick(p)}`])).join(" | ") || null;
  return toCsv([
    [
      "priority", "ndc", "product", "route", "labeler", "fda_application", "annual_units", "linked_site", "city", "country", "fei", "site_role_on_record", ...SCHEDULE_KEYS, "regulatory_orders",
      "who_2024_pnec_res_ng_l", "who_2024_pnec_eco_ng_l", "amria_2026_pnec_mic_ng_l", "amria_2026_pnec_env_ng_l", ...REPLY_ITEMS.map(([item]) => `reply_${item.toLowerCase().replace(/\s+/g, "_")}`),
    ],
    ...byPriority(supplier).flatMap((product, n) =>
      product.map((i) => {
        const limits = limitsFor([i.drug], table);
        const status = (key: EvidenceKey) => {
          const gap = i.gaps.find((g) => g.key === key);
          if (!gap) return "Documented";
          return fdaOnly && gap.status === "unresolved" && THIRD_PARTY.includes(key) ? "Not checked in this build" : rowStatusLabel(gap);
        };
        return [
          n + 1, i.drug.ndc, productName(i.drug), i.drug.route, i.drug.labeler, i.drug.anda, i.units, i.site ? siteName(i.site) : "No factory on record", i.site?.city, i.site?.country, i.site?.fei, i.site ? siteRoleText(i.role) : null,
          ...SCHEDULE_KEYS.map(status), (i.site && ordered(i as LinkedItem) ? i.factory!.regulatory_orders! : []).map(orderText).join(" | "),
          target((p) => p.who_pnec_res_ng_l, limits), target((p) => p.who_pnec_eco_ng_l, limits), target((p) => p.amria_pnec_mic_ng_l, limits), target((p) => p.amria_pnec_env_ng_l, limits),
          ...REPLY_ITEMS.map(() => null),
        ];
      }),
    ),
  ]);
}

function sourceLine(items: SupplierItem[], n: number): string {
  const { drug, label } = items[0]!;
  return [
    `  ${n}. ${productName(drug)}. NDC ${drug.ndc}, labeled by ${labeledBy(drug)}`,
    `     Source product NDC: ${label?.source_ndc ? `${label.source_ndc}, as named on your label. Please confirm` : "not found. Please supply"}`,
    `     Application on record: ${drug.anda ?? "not found. Please supply"}`,
    ...(label?.source_discrepancy_note ? [`     Please resolve: ${label.source_discrepancy_note}`] : []),
  ].join("\n");
}

/** Asks for what a repackager can answer. It did not make the product, so the wastewater questions travel in the attachment. */
function repackagerRequest(s: Supplier, organization: string): string[] {
  const declared = s.items.every((i) => i.label && isRepackLabel(i.label));
  const one = productCount(s) === 1;
  const products = byPriority(s);
  const rest = products.length - MAX_PRODUCTS;
  return [
    declared
      ? `${organization} buys the ${one ? "product" : "products"} below under your label. The current FDA label declares repacking or relabeling, and names no manufacturing site of its own. We therefore need your help to reach the maker.`
      : `${organization} buys the ${one ? "product" : "products"} below. We understand that you repackage or relabel ${one ? "it" : "them"}. If that is wrong, please tell us your role.`,
    `PRODUCTS\n\n${products.slice(0, MAX_PRODUCTS).map((p, i) => sourceLine(p, i + 1)).join("\n")}${rest > 0 ? `\n  And ${plural(rest, "more product")} in the attached product schedule.` : ""}`,
    `PLEASE CONFIRM\n\n1. The source product NDC and labeler for each product, including any source you used in the past 12 months.\n\n2. The holder and number of the FDA application (ANDA or NDA) for each source product.\n\n3. The name, address and FEI of each site that made the active ingredient and the finished dose.\n\n4. That you have forwarded the attached manufacturer evidence request, the date, and whom you sent it to. Please return the reply to us, or ask the maker to write to us directly.`,
  ];
}

/** Whom a repackager forwards the attachment to. */
function makerNames(s: Supplier): string {
  if (s.groupBy !== "labeler") return oneLine(s.name);
  const makers = [...new Set(bySite(s.items).map((i) => siteName(i.site)))];
  return makers.length > 0 && makers.length <= 3 ? makers.join("; ") : "The manufacturer of each product below";
}

/** " GPO-123 (ends Mar 1, 2027)", when the list names one contract. Several are left to the reader. */
function contractText(s: Supplier): string {
  const [c, ...more] = (s.contracts ?? []).filter((x) => x.number);
  return !c ? "" : more.length > 0 ? `s ${sentenceList([c, ...more].slice(0, 3).map((x) => x.number!))}${more.length > 2 ? " and others" : ""}` : ` ${c.number}${c.expiry ? ` (ends ${date(c.expiry)})` : ""}`;
}

const DRAFT_NOTICE =
  "[DRAFT. Before sending, confirm that this firm is your contractual counterparty for these products, or replace the recipient. Then delete this note.]";

export function disclosureLetter(supplier: Supplier, table: Pnec[], o: LetterOptions): string {
  const organization = oneLine(o.organization) || "[Organization name]";
  const contact = oneLine(o.contact) || "[Name, title, email]";
  const mode = o.recipientMode ?? defaultRecipientMode(supplier);
  const recipient = oneLine(o.recipient ?? defaultRecipient(supplier, mode)) || "[Recipient name]";
  const products = plural(productCount(supplier), "product");
  const request = evidenceRequest(supplier, table, o);
  const close = [
    `Please reply by ${date(o.replyBy)}. If another firm holds an answer, tell us which.`,
    `Sincerely,\n\n${contact}\n${organization}`,
  ];
  const head = (subject: string) => [
    date(o.date),
    `To: ${recipient}\nAttention: Quality and Environment, Health and Safety`,
    `From: ${organization}, ${contact}`,
    `Subject: ${subject}`,
    `To whom it may concern,`,
  ];
  const notYours = bySite(supplier.items).length > 0 ? " We do not assume that you operate the sites named below." : "";
  const subject = `Request for missing manufacturing evidence, ${products} on our formulary`;

  const body: Record<RecipientMode, () => (string | false)[]> = {
    contract_supplier: () => [
      ...head(subject),
      `You supply ${products} to ${organization} under contract${contractText(supplier)}. Please coordinate one reply across the supply chain: the application holder, the finished-dose maker and the maker of the active ingredient. Where another firm holds the evidence, please request it and tell us who will answer.${notYours}`,
      ...request,
      ...close,
    ],
    unconfirmed: () => [
      DRAFT_NOTICE,
      ...head(subject),
      supplier.groupBy === "labeler"
        ? `${organization} buys the ${productCount(supplier) === 1 ? "product" : "products"} below, and your firm is the labeler named on ${productCount(supplier) === 1 ? "it" : "them"}. Please coordinate one reply across your supply chain: the application holder, the finished-dose maker and the maker of the active ingredient.${notYours} If another firm holds our supply contract, please tell us who it is and forward this request.`
        : `${organization} buys medicines that public US FDA data links to the ${bySite(supplier.items).length === 1 ? "site" : "sites"} below. Public records do not show who holds our supply contract for them. If you are not the right firm to answer, please tell us who is and forward this request.`,
      ...request,
      ...close,
    ],
    repackager: () => [
      ...head(`Request to confirm source products and forward an evidence request, ${products} on our formulary`),
      ...repackagerRequest(supplier, organization),
      ...close,
      `${"-".repeat(72)}\nATTACHMENT: MANUFACTURER EVIDENCE REQUEST\nFor: ${makerNames(supplier)}\nFrom: ${organization}\nReply by: ${date(o.replyBy)}\n${"-".repeat(72)}`,
      bySite(supplier.items).length === 0
        ? `${organization} buys the medicines below through ${recipient}. Public US FDA data links them to no site.`
        : `${organization} buys medicines that public US FDA data links to the ${bySite(supplier.items).length === 1 ? "site" : "sites"} below, through ${recipient}.`,
      ...request,
    ],
  };

  const hasAntibiotics = supplier.items.some((i) => i.drug.is_antibiotic);
  const footer = hasAntibiotics
    ? [`Sources: WHO 2024 guidance on antibiotic manufacturing waste, ${REFERENCES.who.url}. Nordic tender criteria, Amgros, April 2024.`, REPLY_TABLE]
    : [EVERYDAY_REPLY_TABLE];
  return (
    [...body[mode](), ...footer]
      .filter((s): s is string => typeof s === "string")
      .join("\n\n") + "\n"
  );
}
