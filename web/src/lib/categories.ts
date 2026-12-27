import type { Drug, DrugCategory } from "./types";

export interface CabinetCategory {
  id: DrugCategory;
  label: string;
  shortLabel: string;
  examples: string;
}

export const CABINET_CATEGORIES: readonly CabinetCategory[] = [
  { id: "pain", label: "Pain & fever", shortLabel: "Pain", examples: "ibuprofen, acetaminophen, naproxen" },
  { id: "heart", label: "Heart & BP", shortLabel: "Heart & BP", examples: "lisinopril, amlodipine, losartan" },
  { id: "cholesterol", label: "Cholesterol", shortLabel: "Cholesterol", examples: "atorvastatin, rosuvastatin" },
  { id: "diabetes", label: "Diabetes", shortLabel: "Diabetes", examples: "metformin, glipizide, semaglutide" },
  { id: "mental_health", label: "Mental health", shortLabel: "Mental health", examples: "sertraline, fluoxetine, bupropion" },
  { id: "nerve", label: "Nerve & seizure", shortLabel: "Nerve", examples: "gabapentin, carbamazepine, lamotrigine" },
  { id: "hormones", label: "Hormones", shortLabel: "Hormones", examples: "levothyroxine, estradiol, prednisone" },
  { id: "stomach", label: "Stomach", shortLabel: "Stomach", examples: "omeprazole, pantoprazole, famotidine" },
  { id: "breathing", label: "Breathing & allergy", shortLabel: "Breathing", examples: "albuterol, montelukast, cetirizine" },
  { id: "antibiotics", label: "Antibiotics", shortLabel: "Antibiotics", examples: "amoxicillin, ciprofloxacin, vancomycin" },
];

export const CATEGORY_LABELS: Record<"all" | DrugCategory, string> = {
  all: "All drugs",
  pain: "Pain & fever",
  heart: "Heart & BP",
  cholesterol: "Cholesterol",
  diabetes: "Diabetes",
  mental_health: "Mental health",
  nerve: "Nerve & seizure",
  hormones: "Hormones",
  stomach: "Stomach",
  breathing: "Breathing & allergy",
  antibiotics: "Antibiotics",
  other: "Other prescription drugs",
};

const FALLBACK_PATTERNS: readonly [DrugCategory, RegExp][] = [
  ["cholesterol", /\b(atorvastatin|rosuvastatin|simvastatin|pravastatin|lovastatin|ezetimibe|fenofibrate)\b/i],
  ["diabetes", /\b(metformin|glipizide|glimepiride|glyburide|sitagliptin|pioglitazone|empagliflozin|semaglutide|tirzepatide|insulin)\b/i],
  ["pain", /\b(ibuprofen|acetaminophen|naproxen|diclofenac|meloxicam|celecoxib|tramadol|ketorolac|aspirin|oxycodone|hydrocodone)\b/i],
  ["heart", /\b(lisinopril|amlodipine|losartan|metoprolol|hydrochlorothiazide|propranolol|carvedilol|atenolol|valsartan|furosemide|apixaban|warfarin|clopidogrel)\b/i],
  ["mental_health", /\b(sertraline|fluoxetine|escitalopram|citalopram|venlafaxine|bupropion|trazodone|duloxetine|alprazolam|quetiapine|lithium)\b/i],
  ["nerve", /\b(gabapentin|carbamazepine|lamotrigine|levetiracetam|pregabalin|topiramate|phenytoin|valproate|divalproex|sumatriptan|baclofen)\b/i],
  ["hormones", /\b(levothyroxine|estradiol|progesterone|norethindrone|prednisone|dexamethasone|testosterone|finasteride|tamsulosin)\b/i],
  ["stomach", /\b(omeprazole|pantoprazole|famotidine|esomeprazole|lansoprazole|ondansetron|mesalamine)\b/i],
  ["breathing", /\b(albuterol|montelukast|fluticasone|budesonide|cetirizine|levocetirizine|loratadine|fexofenadine|tiotropium)\b/i],
];

export const ALL_CATEGORY_IDS: readonly ("all" | DrugCategory)[] = [
  "all",
  ...CABINET_CATEGORIES.map((c) => c.id),
  "other",
];

export const isCategoryId = (value: string | null | undefined): value is "all" | DrugCategory =>
  Boolean(value) && (ALL_CATEGORY_IDS as readonly string[]).includes(value!);

/** Reads the pipeline-assigned category, falling back to ingredient matching for legacy/test records. */
export function categoryOf(drug: Pick<Drug, "is_antibiotic" | "category" | "generic_name">): DrugCategory {
  if (drug.is_antibiotic) return "antibiotics";
  if (drug.category) return drug.category;
  for (const [cat, pattern] of FALLBACK_PATTERNS) {
    if (pattern.test(drug.generic_name)) return cat;
  }
  return "other";
}
