import { wordTable } from "./lookup";

/**
 * Common US brand names and the ingredients a reader means by them. FDA lists most
 * generics under their generic name alone, so "Augmentin" would otherwise find
 * nothing. Each ingredient is written as the index spells it.
 */
const TMP_SMX = ["sulfamethoxazole", "trimethoprim"];
const AMOX_CLAV = ["amoxicillin", "clavulanate"];
const NITROFURANTOIN = ["nitrofurantoin"];

export const BRANDS = wordTable({
  augmentin: AMOX_CLAV, amoxil: ["amoxicillin"], bactrim: TMP_SMX, septra: TMP_SMX, sulfatrim: TMP_SMX,
  cipro: ["ciprofloxacin"], levaquin: ["levofloxacin"], avelox: ["moxifloxacin"],
  keflex: ["cephalexin"], omnicef: ["cefdinir"], rocephin: ["ceftriaxone"], ancef: ["cefazolin"], kefzol: ["cefazolin"], ceftin: ["cefuroxime"], maxipime: ["cefepime"], suprax: ["cefixime"],
  zpak: ["azithromycin"], zithromax: ["azithromycin"], biaxin: ["clarithromycin"],
  flagyl: ["metronidazole"], cleocin: ["clindamycin"], vancocin: ["vancomycin"], zyvox: ["linezolid"], cubicin: ["daptomycin"],
  zosyn: ["piperacillin", "tazobactam"], unasyn: ["ampicillin", "sulbactam"], merrem: ["meropenem"], invanz: ["ertapenem"], primaxin: ["imipenem", "cilastatin"],
  doryx: ["doxycycline"], vibramycin: ["doxycycline"], minocin: ["minocycline"], tygacil: ["tigecycline"],
  macrobid: NITROFURANTOIN, macrodantin: NITROFURANTOIN, monurol: ["fosfomycin"], bactroban: ["mupirocin"], rifadin: ["rifampin"],
  // Everyday US brand names across major therapeutic categories
  advil: ["ibuprofen"], motrin: ["ibuprofen"], tylenol: ["acetaminophen"], aleve: ["naproxen"], celebrex: ["celecoxib"],
  voltaren: ["diclofenac"], mobic: ["meloxicam"], toradol: ["ketorolac"], ultram: ["tramadol"], indocin: ["indomethacin"],
  prinivil: ["lisinopril"], zestril: ["lisinopril"], norvasc: ["amlodipine"], cozaar: ["losartan"], lopressor: ["metoprolol"],
  toprol: ["metoprolol"], inderal: ["propranolol"], coreg: ["carvedilol"], tenormin: ["atenolol"], diovan: ["valsartan"],
  lasix: ["furosemide"], cardizem: ["diltiazem"], calan: ["verapamil"], procardia: ["nifedipine"], benicar: ["olmesartan"],
  avapro: ["irbesartan"], micardis: ["telmisartan"], altace: ["ramipril"], aldactone: ["spironolactone"], eliquis: ["apixaban"],
  xarelto: ["rivaroxaban"], plavix: ["clopidogrel"], coumadin: ["warfarin"], lanoxin: ["digoxin"],
  lipitor: ["atorvastatin"], crestor: ["rosuvastatin"], zocor: ["simvastatin"], pravachol: ["pravastatin"], mevacor: ["lovastatin"],
  zetia: ["ezetimibe"], tricor: ["fenofibrate"], vascepa: ["icosapent"],
  glucophage: ["metformin"], glucotrol: ["glipizide"], amaryl: ["glimepiride"], januvia: ["sitagliptin"], tradjenta: ["linagliptin"],
  actos: ["pioglitazone"], jardiance: ["empagliflozin"], farxiga: ["dapagliflozin"], invokana: ["canagliflozin"],
  ozempic: ["semaglutide"], wegovy: ["semaglutide"], rybelsus: ["semaglutide"], trulicity: ["dulaglutide"], victoza: ["liraglutide"],
  mounjaro: ["tirzepatide"], zepbound: ["tirzepatide"],
  zoloft: ["sertraline"], prozac: ["fluoxetine"], lexapro: ["escitalopram"], celexa: ["citalopram"], effexor: ["venlafaxine"],
  pristiq: ["desvenlafaxine"], wellbutrin: ["bupropion"], desyrel: ["trazodone"], cymbalta: ["duloxetine"], paxil: ["paroxetine"],
  remeron: ["mirtazapine"], elavil: ["amitriptyline"], xanax: ["alprazolam"], ativan: ["lorazepam"], klonopin: ["clonazepam"],
  valium: ["diazepam"], buspar: ["buspirone"], seroquel: ["quetiapine"], abilify: ["aripiprazole"], risperdal: ["risperidone"],
  zyprexa: ["olanzapine"], ritalin: ["methylphenidate"], concerta: ["methylphenidate"], adderall: ["amphetamine"],
  vyvanse: ["lisdexamfetamine"], strattera: ["atomoxetine"], ambien: ["zolpidem"],
  neurontin: ["gabapentin"], lyrica: ["pregabalin"], tegretol: ["carbamazepine"], lamictal: ["lamotrigine"], keppra: ["levetiracetam"],
  topamax: ["topiramate"], dilantin: ["phenytoin"], depakote: ["divalproex"], trileptal: ["oxcarbazepine"], imitrex: ["sumatriptan"],
  maxalt: ["rizatriptan"], flexeril: ["cyclobenzaprine"], zanaflex: ["tizanidine"], robaxin: ["methocarbamol"], aricept: ["donepezil"],
  namenda: ["memantine"], sinemet: ["carbidopa", "levodopa"],
  synthroid: ["levothyroxine"], levoxyl: ["levothyroxine"], cytomel: ["liothyronine"], estrace: ["estradiol"], prometrium: ["progesterone"],
  provera: ["medroxyprogesterone"], deltasone: ["prednisone"], decadron: ["dexamethasone"], medrol: ["methylprednisolone"],
  proscar: ["finasteride"], flomax: ["tamsulosin"], fosamax: ["alendronate"],
  prilosec: ["omeprazole"], protonix: ["pantoprazole"], pepcid: ["famotidine"], nexium: ["esomeprazole"], prevacid: ["lansoprazole"],
  aciphex: ["rabeprazole"], zofran: ["ondansetron"], phenergan: ["promethazine"], reglan: ["metoclopramide"], carafate: ["sucralfate"],
  bentyl: ["dicyclomine"], lialda: ["mesalamine"], imodium: ["loperamide"],
  proair: ["albuterol"], ventolin: ["albuterol"], proventil: ["albuterol"], xopenex: ["levalbuterol"], singulair: ["montelukast"],
  flonase: ["fluticasone"], flovent: ["fluticasone"], pulmicort: ["budesonide"], nasonex: ["mometasone"], symbicort: ["budesonide", "formoterol"],
  advair: ["fluticasone", "salmeterol"], zyrtec: ["cetirizine"], xyzal: ["levocetirizine"], claritin: ["loratadine"],
  allegra: ["fexofenadine"], astelin: ["azelastine"], atrovent: ["ipratropium"], spiriva: ["tiotropium"], tessalon: ["benzonatate"],
  mucinex: ["guaifenesin"], benadryl: ["diphenhydramine"],
});

/** Names used outside US labels, and shorthand from orders. */
export const NAME_SYNONYMS = wordTable({
  clavulanic: ["clavulanate"], coamoxiclav: AMOX_CLAV, amoxiclav: AMOX_CLAV, cotrimoxazole: TMP_SMX, tmpsmx: TMP_SMX, smxtmp: TMP_SMX, smztmp: TMP_SMX,
  piptazo: ["piperacillin", "tazobactam"], vanco: ["vancomycin"],
  smx: ["sulfamethoxazole"], smz: ["sulfamethoxazole"], tmp: ["trimethoprim"],
  rifampicin: ["rifampin"], rifampin: ["rifampicin"], cefalexin: ["cephalexin"], cefazoline: ["cefazolin"], hcl: ["hydrochloride"], hbr: ["hydrobromide"], sulphate: ["sulfate"],
  paracetamol: ["acetaminophen"], salbutamol: ["albuterol"], adrenaline: ["epinephrine"], frusemide: ["furosemide"],
  lthyroxine: ["levothyroxine"], hctz: ["hydrochlorothiazide"], apap: ["acetaminophen"],
});

/** Spellings that a split on hyphens and spaces would break up. */
export const joinBrandSpellings = (text: string): string =>
  text
    .replace(/\bz[\s-]?pa(?:k|c|ck)s?\b/gi, "zpak")
    .replace(/\bco[\s-](amoxiclav|trimoxazole)\b/gi, "co$1")
    .replace(/\b(tmp|sm[xz])\s*[-/]\s*(tmp|sm[xz])\b/gi, "$1 $2")
    .replace(/\bclavulanic\s+acid\b/gi, "clavulanic")
    .replace(/\bpip(?:eracillin)?\s*[-/ ]\s*tazo\b/gi, "piptazo");

/** "Bactrim DS" is the double-strength tablet, 800 mg with 160 mg. */
export const isDoubleStrength = (words: string[]): boolean =>
  words.includes("ds") && words.some((w) => BRANDS[w] === TMP_SMX || NAME_SYNONYMS[w] === TMP_SMX || TMP_SMX.includes(w));
export const DOUBLE_STRENGTH_MG = 800;
