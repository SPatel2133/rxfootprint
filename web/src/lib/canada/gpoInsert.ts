import { AMRIA_PNEC_URL, WHO_GUIDANCE_URL } from "../pnec";
import { REQUEST_REFERENCES } from "./letter";
import type { Lang } from "./types";

export const GPO_DISCLAIMER: Record<Lang, string> = {
  en: "Draft procurement language — not endorsed by HealthPRO, Mohawk Medbuy, CAG, or CASCADES.",
  fr: "Projet de libellé d’approvisionnement — non approuvé par HealthPRO, Mohawk Medbuy, le CAG ni CASCADES.",
};

interface Question {
  title: string;
  ask: string;
  /** From no points to full points. */
  score: [string, string, string];
}

interface InsertText {
  title: string;
  use: string;
  applies: string;
  questions: Question[];
  points: [string, string, string];
  ground: string[];
  headings: { questions: string; ground: string; sources: string };
  sources: string[];
}

export const GPO_TEXT: Record<Lang, InsertText> = {
  en: {
    title: "RFP insert: antibiotic manufacturing sites and effluent",
    use: "One page, written to sit beside the ESG or water stewardship questions already in an antibiotic tender run by a group purchaser such as HealthPRO, Mohawk Medbuy or Quebec’s Centre d’acquisitions gouvernementales (CAG).",
    applies: "Applies to every antibiotic DIN offered. Answer for each DIN. Each question is worth 0, 1 or 2 points, 8 in all.",
    questions: [
      {
        title: "Manufacturing sites",
        ask: "Name every site listed in CPID section 2.3.S.2.1 (active ingredient) and section 2.3.P.3.1 (finished dosage form), with its street address, city, country and activity.",
        score: ["No site named", "Finished-dose sites named, API sites missing or partial", "All API and finished-dose sites named, with addresses"],
      },
      {
        title: "Drug Establishment Licence listing",
        ask: "Provide the matching foreign building annex entries of the importer’s Drug Establishment Licence (FB annex and API FB annex), or the site’s own licence for work done in Canada.",
        score: ["Not provided", "Provided for some sites", "Provided for every site named in question 1"],
      },
      {
        title: "Antibiotic effluent",
        ask: "For each site, state whether it meets the WHO 2024 Good or Stringent level or the AMRIA standard, and give results against the published PNECs. Provide any BSI Kitemark for Minimized Risk of AMR: certificate number, product scope, stage and expiry.",
        score: ["No evidence", "Company statement, or evidence for some sites, stages or products", "Current third-party verification that covers the product, at both the API and finished-dose sites"],
      },
      {
        title: "Confidentiality and change notice",
        ask: "Say which items above, if any, you claim as confidential, DIN by DIN, and why. Commit to tell the purchaser of a change of API or finished-dose site, and give the notice period.",
        score: ["Blanket claim, or no answer", "Claims limited to named items, no commitment on change notice", "Claims limited to named items or none, with a stated notice period"],
      },
    ],
    points: ["0 points", "1 point", "2 points"],
    ground: [
      "Supply comes first. Score these questions as rated criteria, not as pass or fail. No DIN on Health Canada’s Critical and Vulnerable Drug List should be left without a supplier because of them.",
      "Do not rank bidders on what is missing from public records. Canada publishes no factory for any DIN, so a gap says nothing about a bidder.",
      "The DIN owner’s Canadian address is not a manufacturing site and earns no points in question 1.",
      "A BSI Kitemark is not WHO certification. Record them apart.",
    ],
    headings: { questions: "Questions", ground: "Ground rules for evaluators", sources: "Sources" },
    sources: [
      `Health Canada, CPID template: ${REQUEST_REFERENCES.cpid.en}`,
      `Health Canada, foreign buildings on a DEL (GUI-0080): ${REQUEST_REFERENCES.del.en}`,
      `Health Canada, Critical and Vulnerable Drug List: ${REQUEST_REFERENCES.critical.en}`,
      `WHO, wastewater guidance for antibiotic manufacturing, 2024: ${WHO_GUIDANCE_URL}`,
      `AMR Industry Alliance, PNEC table, 2026: ${AMRIA_PNEC_URL}`,
    ],
  },
  fr: {
    title: "Clause d’appel d’offres : lieux de fabrication et effluents d’antibiotiques",
    use: "Une page, conçue pour accompagner les questions ESG ou de gérance de l’eau déjà présentes dans un appel d’offres d’antibiotiques mené par un organisme d’achats groupés comme HealthPRO, Mohawk Medbuy ou le Centre d’acquisitions gouvernementales (CAG) du Québec.",
    applies: "S’applique à chaque DIN d’antibiotique offert. Répondre pour chaque DIN. Chaque question vaut 0, 1 ou 2 points, pour un total de 8.",
    questions: [
      {
        title: "Lieux de fabrication",
        ask: "Nommer chaque établissement indiqué aux sections 2.3.S.2.1 (ingrédient actif) et 2.3.P.3.1 (forme posologique finie) du DCIP (CPID), avec l’adresse municipale, la ville, le pays et l’activité.",
        score: ["Aucun établissement nommé", "Établissements des produits finis nommés, établissements des IPA absents ou incomplets", "Tous les établissements des IPA et des produits finis nommés, avec adresses"],
      },
      {
        title: "Inscription à la licence d’établissement",
        ask: "Fournir les inscriptions correspondantes aux annexes des bâtiments étrangers (produits finis et IPA) de la licence d’établissement de produits pharmaceutiques (LEPP) de l’importateur, ou la licence de l’établissement pour les activités réalisées au Canada.",
        score: ["Non fournies", "Fournies pour certains établissements", "Fournies pour chaque établissement nommé à la question 1"],
      },
      {
        title: "Effluents d’antibiotiques",
        ask: "Pour chaque établissement, indiquer s’il respecte le niveau Good (bon) ou Stringent (rigoureux) de l’OMS (2024) ou la norme de l’AMRIA, et donner les résultats par rapport aux PNEC publiées. Fournir tout certificat BSI Kitemark for Minimized Risk of AMR : numéro, produits visés, étape et date d’expiration.",
        score: ["Aucune preuve", "Déclaration de l’entreprise, ou preuves pour une partie des établissements, des étapes ou des produits", "Vérification en vigueur par un tiers qui vise le produit, aux établissements de l’IPA et du produit fini"],
      },
      {
        title: "Confidentialité et avis de changement",
        ask: "Préciser, DIN par DIN, les éléments ci-dessus jugés confidentiels, s’il y a lieu, et pourquoi. S’engager à aviser l’acheteur de tout changement d’établissement de l’IPA ou du produit fini, et indiquer le délai de préavis.",
        score: ["Revendication générale, ou aucune réponse", "Revendications limitées à des éléments précis, sans engagement de préavis", "Revendications limitées à des éléments précis, ou aucune, avec un délai de préavis indiqué"],
      },
    ],
    points: ["0 point", "1 point", "2 points"],
    ground: [
      "L’approvisionnement passe en premier. Traiter ces questions comme des critères cotés, et non comme des critères éliminatoires. Aucun DIN inscrit à la Liste des médicaments essentiels et vulnérables de Santé Canada ne devrait se retrouver sans fournisseur à cause d’elles.",
      "Ne pas classer les soumissionnaires selon ce qui manque aux registres publics. Le Canada ne publie l’usine d’aucun DIN; une lacune ne dit donc rien d’un soumissionnaire.",
      "L’adresse canadienne du titulaire du DIN n’est pas un lieu de fabrication et ne donne aucun point à la question 1.",
      "Un certificat BSI Kitemark n’est pas une certification de l’OMS. Les consigner séparément.",
    ],
    headings: { questions: "Questions", ground: "Règles pour les évaluateurs", sources: "Sources" },
    sources: [
      `Santé Canada, modèle de DCIP : ${REQUEST_REFERENCES.cpid.fr}`,
      `Santé Canada, bâtiments étrangers sur une LEPP (GUI-0080) : ${REQUEST_REFERENCES.del.fr}`,
      `Santé Canada, Liste des médicaments essentiels et vulnérables : ${REQUEST_REFERENCES.critical.fr}`,
      `OMS, lignes directrices sur les eaux usées de la fabrication d’antibiotiques, 2024 (en anglais) : ${WHO_GUIDANCE_URL}`,
      `AMR Industry Alliance, tableau des PNEC, 2026 (en anglais) : ${AMRIA_PNEC_URL}`,
    ],
  },
};

/** The insert as Markdown, ready to paste into a tender document. */
export function gpoInsert(lang: Lang): string {
  const t = GPO_TEXT[lang];
  return [
    `# ${t.title}`,
    `**${GPO_DISCLAIMER[lang]}**`,
    t.use,
    t.applies,
    `## ${t.headings.questions}`,
    ...t.questions.map((q, i) => `**${i + 1}. ${q.title}.** ${q.ask}\n\n${q.score.map((s, n) => `- ${t.points[n]}${lang === "fr" ? " :" : ":"} ${s}`).join("\n")}`),
    `## ${t.headings.ground}`,
    t.ground.map((g) => `- ${g}`).join("\n"),
    `## ${t.headings.sources}`,
    t.sources.map((s) => `- ${s}`).join("\n"),
  ].join("\n\n") + "\n";
}
