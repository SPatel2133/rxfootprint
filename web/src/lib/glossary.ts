import { AMRIA_PNEC_URL, WHO_GUIDANCE_URL } from "./pnec";

export interface GlossaryEntry {
  /** The anchor is #glossary-<id>. Pages link to it, so do not rename one lightly. */
  id: string;
  term: string;
  /** The words spelled out, where the term is an abbreviation. */
  full?: string;
  definition: string;
  /** How the term is used on this site, or the mistake it invites. */
  here: string;
  source?: { label: string; url: string };
}

const OPERATIONS = "https://www.fda.gov/industry/structured-product-labeling-resources/business-operation";

export const GLOSSARY: GlossaryEntry[] = [
  {
    id: "anda", term: "ANDA", full: "Abbreviated New Drug Application",
    definition: "The application a company files with FDA to sell a generic drug. It relies on the brand product’s safety and efficacy findings and must show the generic is equivalent.",
    here: "Several labels can sell the same product under one ANDA. We never offer another label on the same ANDA as an option, and we say how many labelers share one, because they are not separate sources.",
    source: { label: "FDA, ANDA", url: "https://www.fda.gov/drugs/types-applications/abbreviated-new-drug-application-anda" },
  },
  {
    id: "api-fdf", term: "API vs. FDF", full: "Active pharmaceutical ingredient, and finished dosage form",
    definition: "The API is the substance that treats the patient. The FDF is the tablet, capsule or vial it is made into. Different factories, in different countries, often do the two jobs.",
    here: "Each step can release antibiotic to water, so we ask about both. A certificate for one stage says nothing about the other.",
    source: { label: "FDA operation codes", url: OPERATIONS },
  },
  {
    id: "bsi-set", term: "Reviewed BSI set", full: "The BSI Kitemark certificates we have checked by hand",
    definition: "BSI certifies antibiotic manufacturing against the AMR Industry Alliance standard. We read each certificate and match its address, stage, ingredient and dosage form before it counts for a product.",
    here: "“Not in our reviewed BSI set” means we have not matched a certificate. It does not mean that none exists. Ask the supplier for its certificate number.",
    source: { label: "AMR Industry Alliance standard", url: "https://www.amrindustryalliance.org/antibiotic-manufacturing-standard/" },
  },
  {
    id: "cetp", term: "CETP", full: "Common effluent treatment plant",
    definition: "A plant that treats wastewater from many factories in one industrial area. A municipal wastewater treatment plant (WWTP) mainly treats sewage.",
    here: "A sample taken after a shared plant mixes every sender’s water, so it cannot be traced to one factory. The Patancheru result from 2006 is one of these.",
    source: { label: "WHO 2024, Section 3", url: WHO_GUIDANCE_URL },
  },
  {
    id: "dmr-npdes", term: "DMR / NPDES", full: "Discharge monitoring report, and National Pollutant Discharge Elimination System",
    definition: "NPDES is the US permit system for discharging pollutants to water. A DMR is the report a permit holder files with its own measurements.",
    here: "The permits we reviewed do not list antibiotics. A site with no exceedance has therefore not been shown to be free of antibiotic discharge.",
    source: { label: "EPA, About NPDES", url: "https://www.epa.gov/npdes/about-npdes" },
  },
  {
    id: "duns", term: "DUNS", full: "Data Universal Numbering System",
    definition: "A nine-digit business number issued by Dun & Bradstreet. Drug labels filed with FDA use it to identify each establishment.",
    here: "We join a label’s DUNS number to FDA’s registration file to find the matching FEI.",
    source: { label: "FDA, establishment registration", url: "https://www.fda.gov/drugs/drug-approvals-and-databases/drug-establishments-current-registration-site" },
  },
  {
    id: "fei", term: "FEI", full: "FDA Establishment Identifier",
    definition: "The number FDA uses to identify one establishment: a firm at a physical location.",
    here: "Every factory here is keyed by its FEI. One FEI can cover more than one address, which is why some certificates stay unmatched.",
    source: { label: "FDA, establishment registration", url: "https://www.fda.gov/drugs/drug-approvals-and-databases/drug-establishments-current-registration-site" },
  },
  {
    id: "loq", term: "LOQ", full: "Limit of quantification",
    definition: "The lowest concentration a laboratory method can measure reliably.",
    here: "“Not detected” means little if the LOQ is above the target. For WHO Stringent, the LOQ in undiluted effluent must be below PNECres.",
    source: { label: "WHO 2024, Annex 5", url: WHO_GUIDANCE_URL },
  },
  {
    id: "te-codes", term: "Orange Book TE codes", full: "Therapeutic equivalence codes in FDA’s Orange Book",
    definition: "Codes that say whether FDA considers products interchangeable. Codes that start with A are rated equivalent. AB1 and AB2 refer to different reference products.",
    here: "We compare only products with the same AB or AP code, form, strength and route, under different FDA applications. AB covers most oral products and AP covers injectables. A code is not advice to switch.",
    source: { label: "FDA, Orange Book preface", url: "https://www.fda.gov/drugs/development-approval-process-drugs/orange-book-preface" },
  },
  {
    id: "pnec", term: "PNECres vs. PNECeco", full: "Predicted no-effect concentrations for resistance and for ecology",
    definition: "Two reference targets for one antibiotic. PNECres is the level below which it is not expected to select for resistant bacteria. PNECeco is the level below which it is not expected to harm aquatic life.",
    here: "Either one can be lower. For ciprofloxacin it is PNECres, for azithromycin PNECeco. Both are targets, not measurements from a factory.",
    source: { label: "AMRIA Table 1", url: AMRIA_PNEC_URL },
  },
  {
    id: "zld", term: "ZLD", full: "Zero liquid discharge",
    definition: "A plant recovers all of its process water for its own use and releases none. The antibiotic stays behind in solid residue, which still needs safe disposal.",
    here: "Water spread on land or used for gardens is not strictly ZLD under WHO’s guidance. It must meet the same targets as water sent to a river.",
    source: { label: "WHO 2024, Section 3.1.4", url: WHO_GUIDANCE_URL },
  },
];

export const glossaryAnchor = (id: string) => `glossary-${id}`;
