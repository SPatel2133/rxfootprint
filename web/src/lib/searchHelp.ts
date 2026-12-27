import { wordTable } from "./lookup";
import type { DrugCategory } from "./types";

/** What to say when someone types something that is not a drug, a maker or a code. */

const plain = (query: string) => query.slice(0, 200).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const PHARMACIES = wordTable({
  cvs: "CVS", walgreens: "Walgreens", walgreen: "Walgreens", walmart: "Walmart", "rite aid": "Rite Aid", riteaid: "Rite Aid", kroger: "Kroger", costco: "Costco",
  publix: "Publix", "express scripts": "Express Scripts", optumrx: "OptumRx", "optum rx": "OptumRx", target: "Target",
});

/** The pharmacy a search names, when it names nothing else. It dispensed the bottle and did not make it. */
export const pharmacyIn = (query: string): string | null => PHARMACIES[plain(query).replace(/ (pharmacy|pharmacies|drug|drugs|drugstore|store)$/, "")] ?? null;
export const PHARMACY_NOTE = "That’s a pharmacy, not the manufacturer. Look on your bottle after MFR, MFG, or Dist. by for the company name.";

const CONDITIONS = wordTable<DrugCategory>({
  "blood pressure": "heart", hypertension: "heart", "heart failure": "heart", "blood thinner": "heart",
  pain: "pain", fever: "pain", headache: "pain", arthritis: "pain", inflammation: "pain",
  cholesterol: "cholesterol", "high cholesterol": "cholesterol",
  diabetes: "diabetes", diabetic: "diabetes", "blood sugar": "diabetes",
  depression: "mental_health", anxiety: "mental_health", "mental health": "mental_health", adhd: "mental_health", insomnia: "mental_health",
  heartburn: "stomach", "acid reflux": "stomach", reflux: "stomach", gerd: "stomach", nausea: "stomach", ulcer: "stomach",
  asthma: "breathing", allergy: "breathing", allergies: "breathing", copd: "breathing",
  thyroid: "hormones", menopause: "hormones",
  seizure: "nerve", seizures: "nerve", epilepsy: "nerve", "nerve pain": "nerve",
  infection: "antibiotics", infections: "antibiotics", "bacterial infection": "antibiotics",
});

/** The category to browse for a condition word. A category groups products by what they are often used for, and advises nothing. */
export function conditionCategory(query: string): DrugCategory | null {
  const words = plain(query).replace(/\b(medicines?|medications?|meds?|drugs?|pills?|tablets?|for|high|treatment)\b/g, " ").replace(/\s+/g, " ").trim();
  return CONDITIONS[words] ?? null;
}
