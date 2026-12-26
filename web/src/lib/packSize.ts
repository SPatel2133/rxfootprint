import { readDoses } from "./doses";

/**
 * Order lines end with how the drug is packed: "#30", "(30ct)", "100/bottle",
 * "UD". None of it names the drug or its strength, and "#30" would read as a
 * strength of 30.
 */
const CONTAINER = String.raw`(?:bottles?|btls?|boxe?s?|bx|bags?|cups?|syringes?|syr|cartons?|ctns?|cases?|packs?|pkgs?|pks?|blisters?|ampu?le?s?|vials?|unit\s+of\s+use)`;
const UNITS = String.raw`(?:ct|count|ea|each|caps?|capsules?|tabs?|tablets?|pills?|doses?|ud|u\/d)`;

/** Each is a pack size wherever it stands. */
const ALWAYS = [
  /#\s*\d+/g,
  /\bqty\.?\s*[:=]?\s*\d+/gi,
  /\bquantity\s*[:=]?\s*\d+/gi,
  /\(\s*\d+\s*\)\s*$/g,
  /\b\d+\s*['’]?s\b/gi,
  /\b(?:\d+\s*x\s*\d+|x\s*\d+)\b(?!\s*(?:mg|mcg|g|ml|units?)\b)/gi,
  /\b\d+\s*x\s*(?=\d+(?:\.\d+)?\s*ml\b)/gi, // "25 x 2 mL": the vial size stays
  /\b\d+\s*-?\s*(?:ct|count|ea|each)\b\.?/gi,
  /\b(?:ud|u\/d)\s*\d+\b/gi,
  new RegExp(String.raw`\b${CONTAINER}\s*(?:of|\/)\s*\d+\b`, "gi"),
  new RegExp(String.raw`\b\d+\s*(?:\/|per\s)\s*${CONTAINER}(?![a-z])`, "gi"),
  /\b(?:unit[\s-]dose|ud|u\/d|udc?)(?![a-z])/gi,
];

/** These could be the strength ("amoxicillin 500 caps"), so they go only when another number carries a unit. */
const WITH_STRENGTH = [
  new RegExp(String.raw`\b\d+\s*${UNITS}(?![a-z])\.?\s*(?:${CONTAINER})?\s*$`, "i"),
  new RegExp(String.raw`(?<=\b(?:${UNITS}|${CONTAINER}|suspension|susp|solution|soln|injection|inj|cream|ointment|gel)\b[\s,.-]*)\d+\s*$`, "i"),
];

/** Containers say nothing about the drug. "Vial" and "syringe" stay out of this list, because they hint at the form. */
const NAME_NOISE = new RegExp(String.raw`(?<![a-z])(?:bottles?|btls?|box(?:es)?|bx|bags?|cups?|cartons?|ctns?|cases?|packs?|pkgs?|pks?|blisters?|ea|each)(?![a-z])\.?`, "gi");

/**
 * How hospital systems and wholesalers shorten an injectable's container and
 * route: "VL", "IVPB", "GALAXY", "ADD-VANTAGE". Each becomes a word the rest of
 * the matcher knows. IVPB keeps its "iv", because a piggyback is never a tablet.
 */
const HOSPITAL_WORDS: [RegExp, string][] = [
  [/\bivpb\b/gi, "iv bag"],
  [/\biv\s+piggy\s*back\b/gi, "iv bag"],
  [/\b(?:galaxy|mini-?\s?bags?(?:\s+plus)?|viaflex|excel\s+bag|duplex|pre-?mix(?:ed)?)\b/gi, "iv bag"],
  [/\badd-?\s?vantage\b|\badv(?=\s*(?:\d+\s*)?$)/gi, "iv vial"],
  [/\b(?:sdv|mdv|vls?)\b/gi, "vial"],
  [/\bsod\b/gi, "sodium"],
  [/\bpot\b/gi, "potassium"],
];

/** "1 GM VL 25": a bare number after the container or route is the pack. */
const AFTER_ROUTE = /(?<=\b(?:iv|im|po)\b[\s,.-]*(?:\b(?:bags?|vials?)\b[\s,.-]*)?)\d{1,4}\s*$/i;

export function stripPackSize(text: string): string {
  const words = HOSPITAL_WORDS.reduce((t, [p, plain]) => t.replace(p, ` ${plain} `), text)
    // "5 MU" is five million units of penicillin.
    .replace(/\b(\d{1,3}(?:\.\d+)?)\s*m?mu\b/gi, (_, n: string) => `${Math.round(Number(n) * 1e6)} units`);
  let s = ALWAYS.reduce((t, p) => t.replace(p, " "), words).replace(/\(\s*\)/g, " ").trimEnd();
  const dropCounts = () => {
    for (const p of [...WITH_STRENGTH, AFTER_ROUTE]) {
      const shorter = s.replace(p, (m) => m.replace(/\d+/, " "));
      if (shorter !== s && readDoses(shorter).doses.some((d) => d.dimension !== null)) s = shorter.trimEnd();
    }
  };
  dropCounts();
  s = s.replace(NAME_NOISE, " ").trimEnd();
  dropCounts();
  return s.replace(/\s+/g, " ").trim();
}
