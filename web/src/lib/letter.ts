import { evidenceMatrix, openGaps, type EvidenceRow } from "./evidence";
import type { AuditRow } from "./formulary";
import { date, place, plural, siteName } from "./format";
import { AMRIA_PNEC_URL, DEFAULT_PNEC_NG_L, ingredientPnecs, ngl, pnecNotes, strictest, WHO_GUIDANCE_URL } from "./pnec";
import { isUndisclosed } from "./tiers";
import type { Drug, EvidenceKey, FactoryLink, FactoryMap, IngredientPnec, Pnec } from "./types";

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
    title: "AMR Industry Alliance. PNEC Table 1. February 2026.",
    url: AMRIA_PNEC_URL,
  },
} as const;

export interface SupplierItem {
  drug: Drug;
  site: FactoryLink;
  units: number | null;
  /** What public records leave open for this product at this site. */
  gaps: EvidenceRow[];
}

export interface Supplier {
  key: string;
  name: string;
  items: SupplierItem[];
}

export interface LetterOptions {
  organization: string;
  contact: string;
  /** ISO dates. */
  date: string;
  replyBy: string;
}

const SUFFIXES = new Set(
  "limited ltd inc incorporated llc lp corp corporation co company pvt private plc gmbh ag sa spa bv nv".split(" "),
);

/** Groups spellings of one firm. Letters of every script count; a nameless site is keyed by its FEI so it never merges. */
function supplierKey(site: FactoryLink): string {
  const words = (site.name ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[.,'’]/g, "")
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);
  const core = words.filter((w) => !SUFFIXES.has(w));
  return (core.length > 0 ? core : words).join(" ") || `fei:${site.fei}`;
}

/**
 * Makers with no public disclosure behind the NDCs in this formulary. Name-only
 * lines are skipped: without an NDC we do not know whom the hospital buys from.
 */
export function undisclosedSuppliers(rows: AuditRow[], factories: FactoryMap | null): Supplier[] {
  const suppliers = new Map<string, Supplier>();
  for (const { drug, units } of rows) {
    if (!drug) continue;
    for (const site of drug.factories) {
      if (!isUndisclosed(site.tier)) continue;
      const key = factories?.[site.fei]?.company_slug || supplierKey(site);
      let s = suppliers.get(key);
      if (!s) suppliers.set(key, (s = { key, name: siteName(site), items: [] }));
      else if (site.name?.trim() && !s.items.some((i) => i.site.name?.trim())) s.name = siteName(site);
      if (!s.items.some((i) => i.drug.ndc === drug.ndc && i.site.fei === site.fei)) {
        s.items.push({ drug, site, units, gaps: openGaps(evidenceMatrix(drug, factories, site)) });
      }
    }
  }
  const antibiotics = (s: Supplier) => s.items.filter((i) => i.drug.is_antibiotic).length;
  return [...suppliers.values()].sort(
    (a, b) => antibiotics(b) - antibiotics(a) || b.items.length - a.items.length || a.name.localeCompare(b.name),
  );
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

function limitLine(p: Limit): string {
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

function productLine({ drug, site, gaps }: SupplierItem): string {
  const what = [capital(drug.generic_name), drug.strength, drug.dosage_form?.toLowerCase()].filter(Boolean).join(", ");
  return [
    `  - ${what}`,
    `    NDC ${drug.ndc}, labeled by ${drug.labeler?.trim() || "a firm the record does not name"}`,
    `    Site on record: ${siteName(site)}, ${place(site)} (FEI ${site.fei})`,
    ...(gaps.length > 0 ? ["    Open in the public record:", ...gaps.map((g) => `      ${g.label}: ${g.status === "partially_documented" ? "partly documented" : g.status === "compliance_flag" ? "compliance flag" : "unresolved"}`)] : []),
  ].join("\n");
}

/** Each request appears only when a line on this supplier's list leaves that question open. */
function requests(open: Set<EvidenceKey>, antibiotics: boolean): string[] {
  const list: (string | false)[] = [
    (open.has("api_identity") || open.has("fdf_identity")) &&
      `Manufacturing locations (WHO Table A6.1, transparency). For each NDC, give the name, address and FEI of every site that performs: (a) API synthesis or fermentation, (b) active intermediates, (c) finished-dose manufacture and (d) primary packaging. List the approved alternate suppliers for each stage.${
        antibiotics ? " WHO's Good and Stringent levels apply to a product only when every facility from API synthesis or fermentation to primary packaging meets at least that level." : ""
      }`,
    antibiotics && open.has("certificate_scope") &&
      `Certification (Nordic criterion A; WHO Table A6.1). For each site, name the standard and edition, the certificate number, and the exact molecules, dosage forms and manufacturing stages it covers. Please send the certificate. Certification to the AMRIA Antibiotic Manufacturing Standard, including edition 2.1, is not WHO Good or WHO Stringent certification: WHO's guidance goes beyond that standard in several respects (WHO Box 5). State which you hold.`,
    antibiotics && open.has("company_reporting") &&
      `Measurement (Nordic criterion B; WHO Table 2 and Annex 5). For each antibiotic and stage:
   - Say whether sampling follows production campaigns and expected peak release, or whether the result is an annual average. WHO asks for sampling when concentrations are expected to peak.
   - Say whether the result comes from chemical analysis (ECA) or mass balance (ECM). WHO does not accept mass balance for fermentation-based processes, which need ECA.
   - Give the limit of quantification (LOQ) beside each target listed above. For WHO Stringent, the LOQ in undiluted effluent must be below PNECres and no more than 10 times PNECeco.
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
      `Permits and compliance (WHO Table A6.1). Send the current environmental permits for each site and any enforcement action, notice or exceedance in the past five years, with its resolution.`,
  ];
  return list.filter((r): r is string => typeof r === "string");
}

export function disclosureLetter(supplier: Supplier, table: Pnec[], o: LetterOptions): string {
  const organization = o.organization.trim() || "[Organization name]";
  const contact = o.contact.trim() || "[Name, title, email]";
  const limits = limitsFor(supplier.items.map((i) => i.drug), table);
  const hasAntibiotics = limits.length > 0;
  const inHotspot = supplier.items.some((i) => i.site.hotspot_id != null);
  const products = new Set(supplier.items.map((i) => i.drug.ndc)).size;
  const asks = requests(new Set(supplier.items.flatMap((i) => i.gaps.map((g) => g.key))), hasAntibiotics);

  const refs = hasAntibiotics
    ? [REFERENCES.mqas, REFERENCES.who, REFERENCES.nordic, REFERENCES.amria, REFERENCES.amriaPnec]
    : [REFERENCES.mqas, REFERENCES.who, REFERENCES.nordic];

  const sections = [
    date(o.date),
    `To: ${supplier.name}\nAttention: Quality and Environment, Health and Safety`,
    `From: ${organization}\nContact: ${contact}`,
    `Subject: Request for missing manufacturing evidence, ${plural(products, "product")} on our formulary`,
    `To whom it may concern,`,
    `${organization} buys medicines that public US FDA data links to your ${supplier.items.length === 1 ? "site" : "sites"}. We searched public sources and found no site-level certification or company disclosure covering how active substances in your wastewater are controlled. The requests below come from the gaps we found for each product. If you have already published this, please send us the link and we will correct our record.`,
    `PRODUCTS AND OPEN EVIDENCE\n\n${supplier.items.map(productLine).join("\n")}`,
    hasAntibiotics &&
      `DISCHARGE TARGETS FOR THESE ANTIBIOTICS\n\nPredicted no-effect concentrations (PNEC) from WHO 2024, Annex 1, Table A1.1 [2] and the AMR Industry Alliance, February 2026 [5]. PNECres and PNEC-MIC address resistance. PNECeco and PNEC-ENV address aquatic life. Where the two differ, please report against both.\n\n${limits.map(limitLine).join("\n")}`,
    `WHAT WE ARE ASKING FOR\n\nPlease answer for each site listed, and for the maker of the active ingredient.\n\n${asks.map((q, i) => `${i + 1}. ${q}`).join("\n\n")}`,
    `CONTINUITY OF SUPPLY\n\nThis request does not change any current order, and it is not a reason to interrupt supply to patients. We are asking for this evidence for our next contract renewal or group purchasing organization (GPO) request for information. If you cannot supply an item by the reply date, tell us when you can. Please also tell us about any supply risk that a change of site, process or contract terms could create. WHO asks those who adopt its guidance to assess whether new criteria could disturb supply (WHO Section 6.1).`,
    `BASIS FOR THIS REQUEST\n\nThis request supplements supplier qualification under the WHO Model Quality Assurance System for procurement agencies (MQAS) [1]. The 2014 MQAS text covers product quality and does not set effluent criteria itself, so these questions fill that gap. ${
      hasAntibiotics
        ? "They draw on WHO's 2024 guidance on antibiotic manufacturing waste, including its example audit checklist (Annex 6, Table A6.1) [2], and on the award criteria used in joint Nordic tenders [3], which are based on the AMR Industry Alliance standard [4]. WHO names procurers among the guidance's intended users."
        : "They draw on the example audit checklist in WHO's 2024 guidance (Annex 6, Table A6.1) [2] and on the wastewater and waste criteria used in joint Nordic tenders [3]. Both were written for antibiotics; we are asking the same of other medicines."
    }`,
    inHotspot &&
      `At least one site above is in a region where published studies have examined pharmaceutical pollution or resistant bacteria. Those studies describe the region. We are not attributing any discharge to your site, and your answer would help us tell the two apart.`,
    `Please reply by ${date(o.replyBy)}. We will record your answer, or that we received none, in our supplier file.`,
    `Sincerely,\n\n${contact}\n${organization}`,
    `REFERENCES\n\n${refs.map((r, i) => `[${i + 1}] ${r.title}\n    ${r.url}`).join("\n")}`,
  ];

  return sections.filter((s): s is string => typeof s === "string").join("\n\n") + "\n";
}
