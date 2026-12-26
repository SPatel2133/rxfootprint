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
  /** What each number of points takes, from none to the most the question can earn. */
  score: { points: number; for: string }[];
}

/** Points in order from zero, one per description. */
const scale = (...levels: string[]): Question["score"] => levels.map((text, points) => ({ points, for: text }));

export const maxPoints = (q: Question): number => Math.max(...q.score.map((s) => s.points));

/** "4 points", "0 point" in French, which counts zero as singular. */
export const pointsText = (n: number, lang: Lang): string => (lang === "fr" ? `${n} ${n > 1 ? "points" : "point"}` : `${n} ${n === 1 ? "point" : "points"}`);

interface InsertText {
  title: string;
  use: string;
  applies: string;
  questions: Question[];
  ground: string[];
  headings: { questions: string; ground: string; sources: string };
  sources: string[];
}

export const GPO_TEXT: Record<Lang, InsertText> = {
  en: {
    title: "RFP insert: antibiotic manufacturing sites and effluent",
    use: "One page, written to sit beside the ESG or water stewardship questions already in an antibiotic tender run by a group purchaser such as HealthPRO, Mohawk Medbuy or Quebec’s Centre d’acquisitions gouvernementales (CAG).",
    applies: "Applies to every antibiotic DIN offered. Answer for each DIN. 10 points in all: sites 2, licence annex 2, effluent verification 4, change notice and audit 2.",
    questions: [
      {
        title: "Manufacturing sites",
        ask: "Name every site listed in CPID section 2.3.S.2.1 (active ingredient) and section 2.3.P.3.1 (finished dosage form), with its street address, city, country and activity.",
        score: scale("No site named", "Finished-dose sites named, API sites missing or partial", "All API and finished-dose sites named, with addresses"),
      },
      {
        title: "Drug Establishment Licence listing",
        ask: "Provide the matching foreign building annex entries of the importer’s Drug Establishment Licence (FB annex and API FB annex), or the site’s own licence for work done in Canada.",
        score: scale("Not provided", "Provided for some sites", "Provided for every site named in question 1"),
      },
      {
        title: "Effluent verification",
        ask: "For each site, state whether it meets the WHO 2024 Good or Stringent level or the AMRIA standard, where compliance is measured, and the results against the published PNECs. Provide any third-party verification, such as a BSI Kitemark for Minimized Risk of AMR: certificate number, product scope, stage and expiry. It must cover the DIN offered.",
        score: scale(
          "No evidence, or a general company statement",
          "Documented compliance with the PNECs in receiving water, after dilution, for this product",
          "Current third-party verification of the WHO Good level or the AMRIA standard at the finished-dose site",
          "The same verification at the API site, or compliance with WHO Stringent before release, tested in undiluted effluent",
          "Current third-party verification at both the API and finished-dose sites",
        ),
      },
      {
        title: "Change notice and verification audit",
        ask: "Commit in the contract to written notice before any change of API or finished-dose site, with the notice period, and to an audit of the evidence above by the purchaser or its agent. Name any item you claim as confidential, DIN by DIN, and why. The purchaser will receive it under a mutual confidentiality agreement.",
        score: scale("No commitment, or a blanket confidentiality claim", "Change notice or audit clause accepted, not both", "Both accepted, with a stated notice period, and any confidentiality claim limited to named items"),
      },
    ],
    ground: [
      "Supply comes first. Score these questions as rated criteria, not as pass or fail. No sole-source or clinically critical antibiotic should be left without a supplier because of them, whether or not its DIN is on Health Canada’s Critical and Vulnerable Drug List, which is not complete.",
      "Points hold for the life of the contract. If a scored commitment is not met, or evidence proves wrong or lapses, the supplier files a corrective plan within 30 days. If it fails, the purchaser may rescore, recover any price preference given for the points, and decline renewal. No remedy may interrupt supply to patients.",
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
    applies: "S’applique à chaque DIN d’antibiotique offert. Répondre pour chaque DIN. Total de 10 points : établissements 2, annexe de la licence 2, vérification des effluents 4, préavis de changement et audit 2.",
    questions: [
      {
        title: "Lieux de fabrication",
        ask: "Nommer chaque établissement indiqué aux sections 2.3.S.2.1 (ingrédient actif) et 2.3.P.3.1 (forme posologique finie) du DCIP (CPID), avec l’adresse municipale, la ville, le pays et l’activité.",
        score: scale("Aucun établissement nommé", "Établissements des produits finis nommés, établissements des IPA absents ou incomplets", "Tous les établissements des IPA et des produits finis nommés, avec adresses"),
      },
      {
        title: "Inscription à la licence d’établissement",
        ask: "Fournir les inscriptions correspondantes aux annexes des bâtiments étrangers (produits finis et IPA) de la licence d’établissement de produits pharmaceutiques (LEPP) de l’importateur, ou la licence de l’établissement pour les activités réalisées au Canada.",
        score: scale("Non fournies", "Fournies pour certains établissements", "Fournies pour chaque établissement nommé à la question 1"),
      },
      {
        title: "Vérification des effluents",
        ask: "Pour chaque établissement, indiquer s’il respecte le niveau Good (bon) ou Stringent (rigoureux) de l’OMS (2024) ou la norme de l’AMRIA, le point où la conformité est mesurée et les résultats par rapport aux PNEC publiées. Fournir toute vérification par un tiers, comme un certificat BSI Kitemark for Minimized Risk of AMR : numéro, produits visés, étape et date d’expiration. Elle doit viser le DIN offert.",
        score: scale(
          "Aucune preuve, ou déclaration générale de l’entreprise",
          "Conformité documentée aux PNEC dans le milieu récepteur, après dilution, pour ce produit",
          "Vérification en vigueur par un tiers du niveau Good de l’OMS ou de la norme de l’AMRIA à l’établissement du produit fini",
          "La même vérification à l’établissement de l’IPA, ou conformité au niveau Stringent de l’OMS avant le rejet, mesurée dans l’effluent non dilué",
          "Vérification en vigueur par un tiers aux établissements de l’IPA et du produit fini",
        ),
      },
      {
        title: "Préavis de changement et audit de vérification",
        ask: "S’engager par contrat à donner un préavis écrit de tout changement d’établissement de l’IPA ou du produit fini, en indiquant le délai, et à permettre à l’acheteur ou à son mandataire d’auditer les preuves ci-dessus. Nommer, DIN par DIN, tout élément jugé confidentiel, et pourquoi. L’acheteur le recevra aux termes d’une entente de confidentialité mutuelle.",
        score: scale("Aucun engagement, ou revendication générale de confidentialité", "Clause de préavis ou d’audit acceptée, mais pas les deux", "Les deux acceptées, avec un délai de préavis indiqué, et toute revendication limitée à des éléments précis"),
      },
    ],
    ground: [
      "L’approvisionnement passe en premier. Traiter ces questions comme des critères cotés, et non comme des critères éliminatoires. Aucun antibiotique à fournisseur unique ou essentiel sur le plan clinique ne devrait se retrouver sans fournisseur à cause d’elles, que son DIN figure ou non à la Liste des médicaments essentiels et vulnérables de Santé Canada, qui n’est pas complète.",
      "Les points valent pour toute la durée du contrat. Si un engagement coté n’est pas respecté, ou si une preuve est inexacte ou périmée, le fournisseur dépose un plan correctif dans les 30 jours. À défaut, l’acheteur peut réviser la cote, récupérer toute préférence de prix accordée pour ces points et refuser le renouvellement. Aucun recours ne peut interrompre l’approvisionnement des patients.",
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
    ...t.questions.map((q, i) => `**${i + 1}. ${q.title} (${lang === "fr" ? "maximum" : "up to"} ${pointsText(maxPoints(q), lang)}).** ${q.ask}\n\n${q.score.map((s) => `- ${pointsText(s.points, lang)}${lang === "fr" ? " :" : ":"} ${s.for}`).join("\n")}`),
    `## ${t.headings.ground}`,
    t.ground.map((g) => `- ${g}`).join("\n"),
    `## ${t.headings.sources}`,
    t.sources.map((s) => `- ${s}`).join("\n"),
  ].join("\n\n") + "\n";
}
