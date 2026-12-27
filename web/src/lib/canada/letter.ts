import { toCsv } from "../csv";
import { oneLine } from "../format";
import { wordTable } from "../lookup";
import { AMRIA_PNEC_URL, WHO_GUIDANCE_URL } from "../pnec";
import type { IngredientPnec, Pnec } from "../types";
import type { CanadaRow } from "./audit";
import { isSoleOwner, NOT_LISTED_LABEL } from "./owners";
import { brandName, canadaPnecs, formText, ingredientList, ownerName, routeText, strengthList } from "./product";
import type { CanadaDrugRecord, Lang } from "./types";

export const REQUEST_REFERENCES = {
  cpid: {
    en: "https://www.canada.ca/en/health-canada/services/drugs-health-products/drug-products/applications-submissions/templates/certified-product-information-document-chemical-entities-cpid-applications-submissions-drug-products.html",
    fr: "https://www.canada.ca/fr/sante-canada/services/medicaments-produits-sante/medicaments/demandes-presentations/modeles/document-certifie-information-produit-entites-chimiques-dcip-demandes-presentations-medicaments.html",
  },
  del: {
    en: "https://www.canada.ca/en/health-canada/services/drugs-health-products/compliance-enforcement/good-manufacturing-practices/guidance-documents/guidance-evidence-demonstrate-drug-compliance-foreign-sites-0080/listing-foreign-buildings-del.html",
    fr: "https://www.canada.ca/fr/sante-canada/services/medicaments-produits-sante/conformite-application-loi/bonnes-pratiques-fabrication/documents-orientation/guide-preuves-conformite-medicaments-sites-etrangers-0080/directives-inscription-batiments-etrangers-lepp.html",
  },
  critical: {
    en: "https://www.canada.ca/en/health-canada/services/drugs-health-products/drug-products/drug-shortages/critical-vulnerable-list.html",
    fr: "https://www.canada.ca/fr/sante-canada/services/medicaments-produits-sante/medicaments/penuries-medicaments/liste-essentiels-vulnerables.html",
  },
} as const;

export interface CanadaSupplierItem {
  drug: CanadaDrugRecord;
  /** Annual units on every line of the list with this DIN. */
  units: number | null;
}

/** A DIN owner and what the buyer purchases under its DINs. The order carries no judgment: only volume and count. */
export interface CanadaSupplier {
  key: string;
  name: string;
  items: CanadaSupplierItem[];
  /** Null when the list gives no quantity for any of its DINs. */
  units: number | null;
}

const ownerKey = (name: string) => name.normalize("NFKC").toUpperCase().replace(/[.,'’]/g, "").replace(/\s+/g, " ").trim();
const byVolume = (a: { units: number | null }, b: { units: number | null }) => (b.units ?? 0) - (a.units ?? 0);

/** Only lines matched by DIN. A name alone does not say whom the hospital buys from. */
export function dinOwners(rows: CanadaRow[]): CanadaSupplier[] {
  const owners = new Map<string, { name: string; items: Map<string, CanadaSupplierItem> }>();
  for (const { drug, units } of rows) {
    if (!drug) continue;
    const name = ownerName(drug);
    const owner = owners.get(ownerKey(name)) ?? { name, items: new Map() };
    owners.set(ownerKey(name), owner);
    const item = owner.items.get(drug.din) ?? { drug, units: null };
    owner.items.set(drug.din, { drug, units: units === null ? item.units : (item.units ?? 0) + units });
  }
  return [...owners]
    .map(([key, { name, items }]): CanadaSupplier => {
      const list = [...items.values()].sort((a, b) => byVolume(a, b) || a.drug.din.localeCompare(b.drug.din));
      const known = list.filter((i) => i.units !== null);
      return { key, name, items: list, units: known.length > 0 ? known.reduce((n, i) => n + i.units!, 0) : null };
    })
    .sort((a, b) => byVolume(a, b) || b.items.length - a.items.length || a.name.localeCompare(b.name));
}

export const ownerOf = (drug: CanadaDrugRecord): CanadaSupplier => ({ key: ownerKey(ownerName(drug)), name: ownerName(drug), items: [{ drug, units: null }], units: null });

export interface CanadaLetterOptions {
  lang: Lang;
  organization: string;
  contact: string;
  /** ISO dates. */
  date: string;
  replyBy: string;
}

// ---------- French ----------

const FRENCH = wordTable({
  "clavulanic acid": "acide clavulanique", "fusidic acid": "acide fusidique", "fusidate sodium": "fusidate de sodium", nitrofurantoin: "nitrofurantoïne", trimethoprim: "triméthoprime",
  sulfamethoxazole: "sulfaméthoxazole", metronidazole: "métronidazole", linezolid: "linézolide", isoniazid: "isoniazide", rifampin: "rifampine", rifampicin: "rifampicine", tigecycline: "tigécycline",
  tetracycline: "tétracycline", ertapenem: "ertapénem", imipenem: "imipénem", meropenem: "méropénem", aztreonam: "aztréonam", cephalexin: "céphalexine", cefazolin: "céfazoline",
  cefepime: "céfépime", cefuroxime: "céfuroxime", cefixime: "céfixime", cefoxitin: "céfoxitine", cefadroxil: "céfadroxil", cefotaxime: "céfotaxime", "cefotaxime sodium": "céfotaxime sodique",
  colistin: "colistine", "colistimethate sodium": "colistiméthate sodique", bacitracin: "bacitracine", "bacitracin zinc": "bacitracine zinc", gramicidin: "gramicidine", "polymyxin b": "polymyxine B",
  "polymyxin b sulfate": "sulfate de polymyxine B", cilastatin: "cilastatine", "penicillin g": "pénicilline G", "penicillin g benzathine": "pénicilline G benzathine", "penicillin v potassium": "pénicilline V potassique",
  benzylpenicillin: "benzylpénicilline", phenoxymethylpenicillin: "phénoxyméthylpénicilline", erythromycin: "érythromycine", neomycin: "néomycine", "ethambutol hydrochloride": "chlorhydrate d’éthambutol",
  "tetracycline hydrochloride": "chlorhydrate de tétracycline", chloramphenicol: "chloramphénicol", framycetine: "framycétine", "framycetin sulfate": "sulfate de framycétine",
});
/** Most antibiotic names only gain an "e". Anything not listed or covered stays as Health Canada writes it in English. */
const frenchName = (name: string) => FRENCH[name.toLowerCase()] ?? name.replace(/(cillin|mycin|micin|floxacin)$/i, "$1e");
const frenchList = (names: string) => names.split(" and ").map(frenchName).join(" et ");
const frenchStrength = (s: string) =>
  s.replace(/(\d)\.(\d)/g, "$1,$2").replace(/\bunits\b/g, "unités").replace(/\/vial\b/g, "/fiole").replace(/\/bag\b/g, "/sac").replace(/\/container\b/g, "/contenant").replace(/\/cap\b/g, "/capsule").replace(/\/tab\b/g, "/comprimé");

/** Plain spaces between digits, so a pasted letter keeps no invisible characters. */
const count = (n: number, lang: Lang) => n.toLocaleString(lang === "fr" ? "fr-CA" : "en-CA").replace(/[\u00a0\u202f]/g, " ");

function longDate(iso: string, lang: Lang): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return oneLine(iso);
  const text = d.toLocaleDateString(lang === "fr" ? "fr-CA" : "en-CA", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
  return lang === "fr" ? text.replace(/^1 /, "1er ") : text;
}

// ---------- the letter ----------

/** Longer lists go in the product schedule, so the letter stays near one page. */
export const MAX_LETTER_DINS = 8;
const MAX_LETTER_PNECS = 6;
const MAX_CRITICAL = 10;

const describe = ({ drug: d }: CanadaSupplierItem, lang: Lang) => {
  const what = `${lang === "fr" ? frenchList(ingredientList(d)) : ingredientList(d)} ${lang === "fr" ? frenchStrength(strengthList(d)) : strengthList(d)}`.trim();
  return `- DIN ${d.din}: ${brandName(d)} (${what})${d.critical_vulnerable ? " *" : ""}`;
};

function targetsOf(items: CanadaSupplierItem[], table: Pnec[] | null): IngredientPnec[] {
  return [...new Map(items.flatMap((i) => canadaPnecs(i.drug, table)).map((p) => [p.ingredient, p])).values()];
}

function targetLine(p: IngredientPnec, lang: Lang): string {
  const v = (n: number | null) => (n === null ? (lang === "fr" ? "aucune" : "none") : count(n, lang));
  return lang === "fr"
    ? `- ${frenchName(p.ingredient)} : OMS ${v(p.who_pnec_res_ng_l)} (résistance), ${v(p.who_pnec_eco_ng_l)} (écologie); AMRIA ${v(p.amria_pnec_mic_ng_l)} (PNEC-MIC), ${v(p.amria_pnec_env_ng_l)} (PNEC-ENV)`
    : `- ${p.ingredient}: WHO ${v(p.who_pnec_res_ng_l)} (resistance), ${v(p.who_pnec_eco_ng_l)} (ecology); AMRIA ${v(p.amria_pnec_mic_ng_l)} (PNEC-MIC), ${v(p.amria_pnec_env_ng_l)} (PNEC-ENV)`;
}

const listed = (dins: string[], lang: Lang) => dins.slice(0, MAX_CRITICAL).join(", ") + (dins.length > MAX_CRITICAL ? (lang === "fr" ? ` et ${dins.length - MAX_CRITICAL} autres` : ` and ${dins.length - MAX_CRITICAL} more`) : "");

/** Not on the critical list, yet nobody else holds a DIN for the same product. */
const soleOwned = (s: CanadaSupplier) => s.items.filter((i) => isSoleOwner(i.drug) && !i.drug.critical_vulnerable).map((i) => i.drug.din);

function english(s: CanadaSupplier, targets: IngredientPnec[], o: Record<"organization" | "contact" | "date" | "replyBy", string>): string {
  const shown = s.items.slice(0, MAX_LETTER_DINS);
  const critical = s.items.filter((i) => i.drug.critical_vulnerable).map((i) => i.drug.din);
  const sole = soleOwned(s);
  const more = s.items.length - shown.length;
  const one = s.items.length === 1;
  return [
    o.date,
    `To: ${s.name}, as DIN owner\nFrom: ${o.organization}\nReply to: ${o.contact}`,
    `Subject: Manufacturing sites and antibiotic effluent for ${one ? `DIN ${s.items[0]!.drug.din}` : `${s.items.length} DINs`}`,
    "Hello,",
    `We buy the ${one ? "product" : "products"} below. Canada’s public records name you as the DIN owner. They do not name the factory for any DIN from any company, so this request reflects a gap in the public system and not a finding about you.`,
    `PRODUCTS\n${shown.map((i) => describe(i, "en")).join("\n")}${more > 0 ? `\n- And ${more} more, in the attached product schedule` : ""}${critical.length > 0 ? "\n* Ingredient and route on Health Canada’s Critical and Vulnerable Drug List" : ""}`,
    [
      "WHAT WE ARE ASKING FOR, FOR EACH DIN",
      "1. Manufacturing sites. The sites in sections 2.3.S.2.1 (active ingredient, API) and 2.3.P.3.1 (finished dosage form) of the Certified Product Information Document (CPID): site name, street address, city, country and the work done there.",
      "2. Licence listing. The matching entries in the foreign building annexes (FB annex and API FB annex) of the Drug Establishment Licence (DEL) used to import it. For work done in Canada, the DEL of that site.",
      "3. Effluent verification. For each antibiotic site, whether it meets the WHO 2024 Good or Stringent level or the AMR Industry Alliance (AMRIA) standard, with results against the targets below. If you hold a BSI Kitemark for Minimized Risk of AMR: the certificate number, the products and stage (API or finished dose) it covers, and its expiry date. It is not WHO certification, so say which you meet.",
      "4. Confidentiality. If you claim commercial confidentiality, name the exact item and DIN it covers, and answer the rest. We can receive such an item under a confidentiality agreement.",
    ].join("\n"),
    ...(targets.length > 0
      ? [`TARGETS (predicted no-effect concentrations, ng/L)\n${targets.slice(0, MAX_LETTER_PNECS).map((p) => targetLine(p, "en")).join("\n")}${targets.length > MAX_LETTER_PNECS ? `\n- And ${targets.length - MAX_LETTER_PNECS} more, in the product schedule` : ""}`]
      : []),
    `CONTINUITY OF SUPPLY\nThis inquiry does not disrupt active clinical supply. Please do not stop, delay or reallocate supply because of it.${
      critical.length > 0 ? ` Hospital supply of ${critical.length === 1 ? "this DIN" : "these DINs"} must not be disrupted, because the drug is on the Critical and Vulnerable Drug List: ${listed(critical, "en")}.` : " Disclosure must not disrupt hospital supply."
    }${sole.length > 0 ? ` You are the only DIN owner in our index for ${listed(sole, "en")}, so ${sole.length === 1 ? "its" : "their"} supply needs the same protection.` : ""} If an answer could affect supply, tell us before you act.`,
    `Please reply by ${o.replyBy}. A partial answer is useful. For anything you do not hold, tell us who does. Responses and non-responses are recorded in our P&T Committee and contract-renewal dossier.`,
    `Thank you,\n${o.contact}\n${o.organization}`,
    `References\nCPID template: ${REQUEST_REFERENCES.cpid.en}\nForeign buildings on a DEL (GUI-0080): ${REQUEST_REFERENCES.del.en}\nWHO 2024: ${WHO_GUIDANCE_URL}\nAMRIA PNEC table: ${AMRIA_PNEC_URL}`,
  ].join("\n\n") + "\n";
}

function french(s: CanadaSupplier, targets: IngredientPnec[], o: Record<"organization" | "contact" | "date" | "replyBy", string>): string {
  const shown = s.items.slice(0, MAX_LETTER_DINS);
  const critical = s.items.filter((i) => i.drug.critical_vulnerable).map((i) => i.drug.din);
  const sole = soleOwned(s);
  const more = s.items.length - shown.length;
  const one = s.items.length === 1;
  return [
    o.date,
    `À : ${s.name}, à titre de titulaire du DIN\nDe : ${o.organization}\nRépondre à : ${o.contact}`,
    `Objet : Lieux de fabrication et effluents d’antibiotiques pour ${one ? `le DIN ${s.items[0]!.drug.din}` : `${s.items.length} DIN`}`,
    "Bonjour,",
    `Nous achetons ${one ? "le produit indiqué" : "les produits indiqués"} ci-dessous. Les registres publics canadiens vous désignent comme titulaire du DIN. Ils ne nomment l’usine d’aucun DIN, quelle que soit l’entreprise. La présente demande découle donc d’une lacune du système public et non d’un constat à votre sujet.`,
    `PRODUITS\n${shown.map((i) => describe(i, "fr")).join("\n")}${more > 0 ? `\n- Et ${more} de plus, dans la liste de produits ci-jointe` : ""}${critical.length > 0 ? "\n* Ingrédient et voie d’administration inscrits à la Liste des médicaments essentiels et vulnérables de Santé Canada" : ""}`,
    [
      "CE QUE NOUS DEMANDONS, POUR CHAQUE DIN",
      "1. Lieux de fabrication. Les établissements indiqués aux sections 2.3.S.2.1 (ingrédient pharmaceutique actif, IPA) et 2.3.P.3.1 (forme posologique finie) du document certifié d’information sur les produits (DCIP; CPID en anglais) : nom, adresse municipale, ville, pays et activités réalisées.",
      "2. Inscription à la licence. Les inscriptions correspondantes aux annexes des bâtiments étrangers (produits finis et IPA) de la licence d’établissement de produits pharmaceutiques (LEPP; DEL en anglais) utilisée pour l’importation. Pour les activités réalisées au Canada, la LEPP de l’établissement.",
      "3. Vérification des effluents. Pour chaque établissement qui manipule un antibiotique, indiquez s’il respecte le niveau Good (bon) ou Stringent (rigoureux) des lignes directrices 2024 de l’OMS, ou la norme de l’AMR Industry Alliance (AMRIA), avec les résultats par rapport aux cibles ci-dessous. Si vous détenez un certificat BSI Kitemark for Minimized Risk of AMR : son numéro, les produits et l’étape (IPA ou produit fini) visés et sa date d’expiration. Ce certificat n’est pas une certification de l’OMS; précisez donc ce que vous respectez.",
      "4. Confidentialité. Si vous invoquez la confidentialité commerciale, précisez l’élément et le DIN visés, et répondez au reste. Nous pouvons recevoir cet élément aux termes d’une entente de confidentialité.",
    ].join("\n"),
    ...(targets.length > 0
      ? [`CIBLES (concentrations prédites sans effet, PNEC, en ng/L)\n${targets.slice(0, MAX_LETTER_PNECS).map((p) => targetLine(p, "fr")).join("\n")}${targets.length > MAX_LETTER_PNECS ? `\n- Et ${targets.length - MAX_LETTER_PNECS} de plus, dans la liste de produits` : ""}`]
      : []),
    `CONTINUITÉ DE L’APPROVISIONNEMENT\nLa présente demande ne perturbe pas l’approvisionnement clinique en cours. Veuillez ne pas interrompre, retarder ni réaffecter l’approvisionnement en raison de celle-ci.${
      critical.length > 0
        ? ` L’approvisionnement des hôpitaux ne doit pas être perturbé pour ${critical.length === 1 ? "le DIN suivant, inscrit" : "les DIN suivants, inscrits"} à la Liste des médicaments essentiels et vulnérables : ${listed(critical, "fr")}.`
        : " La divulgation ne doit pas perturber l’approvisionnement des hôpitaux."
    }${sole.length > 0 ? ` Vous êtes le seul titulaire d’un DIN dans notre index pour ${listed(sole, "fr")}; ${sole.length === 1 ? "cet approvisionnement exige" : "ces approvisionnements exigent"} la même protection.` : ""} Si une réponse risque d’avoir une incidence sur l’approvisionnement, avisez-nous avant d’agir.`,
    `Veuillez répondre au plus tard le ${o.replyBy}. Une réponse partielle est utile. Pour tout élément que vous n’avez pas, indiquez-nous qui le détient. Les réponses et les absences de réponse sont consignées au dossier de notre comité de pharmacologie et de renouvellement des contrats.`,
    `Merci de votre collaboration,\n${o.contact}\n${o.organization}`,
    `Références\nModèle de DCIP : ${REQUEST_REFERENCES.cpid.fr}\nBâtiments étrangers sur une LEPP (GUI-0080) : ${REQUEST_REFERENCES.del.fr}\nOMS 2024 (en anglais) : ${WHO_GUIDANCE_URL}\nTableau des PNEC de l’AMRIA (en anglais) : ${AMRIA_PNEC_URL}`,
  ].join("\n\n") + "\n";
}

export function canadaLetter(supplier: CanadaSupplier, table: Pnec[] | null, options: CanadaLetterOptions): string {
  const { lang } = options;
  // Typed and registry text is kept to one line, so none of it can add a line of its own.
  const o = {
    organization: oneLine(options.organization) || (lang === "fr" ? "[Votre établissement]" : "[Your organization]"),
    contact: oneLine(options.contact) || (lang === "fr" ? "[Nom et courriel]" : "[Name and email]"),
    date: longDate(options.date, lang),
    replyBy: longDate(options.replyBy, lang),
  };
  const s = { ...supplier, name: oneLine(supplier.name) };
  return (lang === "fr" ? french : english)(s, targetsOf(s.items, table), o);
}

/** Every DIN of one owner, with blank columns for the four answers. */
export function canadaScheduleCsv(supplier: CanadaSupplier, table: Pnec[] | null, lang: Lang): string {
  const fr = lang === "fr";
  const head = fr
    ? ["DIN", "Marque nominative", "Ingrédients actifs", "Teneur", "Forme (anglais)", "Voie (anglais)", "Unités annuelles", "Liste des médicaments essentiels et vulnérables", "PNEC OMS et AMRIA (ng/L)",
       "1a. Site de l’IPA (nom, adresse, ville, pays)", "1b. Site de la forme posologique finie (nom, adresse, ville, pays)", "2. Inscription à l’annexe de la LEPP", "3a. Niveau OMS ou norme AMRIA, et résultats", "3b. Certificat BSI (numéro, portée, étape, expiration)", "4. Confidentialité invoquée (élément visé)"]
    : ["DIN", "Brand name", "Active ingredients", "Strength", "Dosage form", "Route", "Annual units", "Critical and Vulnerable Drug List", "WHO and AMRIA PNECs (ng/L)",
       "1a. API site (name, address, city, country)", "1b. Finished dosage form site (name, address, city, country)", "2. DEL foreign building annex entry", "3a. WHO level or AMRIA standard, and results", "3b. BSI certificate (number, scope, stage, expiry)", "4. Confidentiality claimed (which item)"];
  return toCsv([
    head,
    ...supplier.items.map(({ drug: d, units }) => [
      d.din, brandName(d), fr ? frenchList(ingredientList(d)) : ingredientList(d), fr ? frenchStrength(strengthList(d)) : strengthList(d), formText(d), routeText(d), units,
      [d.critical_vulnerable ? (fr ? "Sur la liste de Santé Canada" : "On Health Canada list") : fr ? "Absent de la liste de Santé Canada" : NOT_LISTED_LABEL, isSoleOwner(d) && (fr ? "Seul titulaire du DIN; protéger l’approvisionnement" : "Sole DIN owner; protect supply")].filter(Boolean).join(". "),
      canadaPnecs(d, table).map((p) => targetLine(p, lang).slice(2)).join(" | "),
      "", "", "", "", "", "",
    ]),
  ]);
}
