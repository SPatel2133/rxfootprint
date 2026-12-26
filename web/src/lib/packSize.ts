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

export function stripPackSize(text: string): string {
  let s = ALWAYS.reduce((t, p) => t.replace(p, " "), text).replace(/\(\s*\)/g, " ").replace(NAME_NOISE, " ").trimEnd();
  for (const p of WITH_STRENGTH) {
    const shorter = s.replace(p, (m) => m.replace(/\d+/, " "));
    if (shorter !== s && readDoses(shorter).doses.some((d) => d.dimension !== null)) s = shorter.trimEnd();
  }
  return s.replace(/\s+/g, " ").trim();
}
