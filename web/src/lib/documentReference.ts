/**
 * Whether an evidence reference points at one document: a link, a file name, or
 * a document number. This checks the form only. It cannot show that the document
 * exists or is genuine, which stays with the reviewer.
 */

/** Characters a reader cannot see: control, format, unpaired surrogate and blank filler characters. */
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}]/u;
const INVISIBLES = new RegExp(INVISIBLE.source, "gu");

export const stripInvisible = (s: string): string => s.replace(INVISIBLES, "");

const LINK = /\bhttps?:\/\/[\p{L}\p{N}]\S*/iu;
const FILE = /[\p{L}\p{N}_)\]-]\.(?:pdf|docx?|odt|rtf|txt|md|xlsx?|ods|csv|tsv|pptx?|odp|xml|json|html?|eml|msg|zip|7z|png|jpe?g|tiff?|heic|webp)(?![\p{L}\p{N}])/iu;

/** Numbers that turn up in a general assurance and identify no document: standards, measurements, dates and years. */
const NOT_A_DOCUMENT_NUMBER = [
  /\b(?:ISO|IEC|EN)(?:[\s/]*(?:ISO|IEC|EN))*[\s-]*\d+(?:[-:.]\d+)*\b/gi,
  /\d[\d.,]*\s*(?:%|(?:[nµμum]|mc|k)?g(?:\s*\/\s*(?:m?l|kg|g))?(?!\p{L}))/giu,
  /(?<![\p{L}\p{N}/.-])(?:(?:19|20)\d{2}(?:[-/.]\d{1,2}){0,2}|\d{1,2}[-/.]\d{1,2}[-/.](?:19|20)?\d{2})(?![\p{L}\p{N}/-])/gu,
  /\b(?:jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*[-/.\s]?(?:19|20)?\d{2}(?![\p{L}\p{N}/-])/giu,
];

const DOCUMENT_NUMBER = [
  // "NY0258636", "DMS-101", "RPT/2025/14": a code with a capital or caseless letter, then three digits or a joined number.
  /(?<![\p{L}\p{N}])(?=[\p{L}\p{N}_/.-]*[\p{Lu}\p{Lo}])\p{L}[\p{L}_/.-]*(?:\d{3,}|[-_/.]\d)/u,
  // "KM 797867"
  /(?<![\p{L}\p{N}])\p{Lu}{2,}[\s:]+\d{3,}/u,
  // "report 442", "Certificate No. 4", "lab-report-14"
  /(?:report|certificate|cert|permit|licen[cs]e|letter|document|doc|ref|reference|file|record|protocol|sop|dossier|annex|coa)[\s:._-]*(?:(?:no|nr|number)\b[\s:.]*|#\s*)?\p{L}{0,4}-?\d/iu,
  // "#442", "No. 442"
  /(?:#|\bNo\.)\s*\d{2,}/u,
  // "797867" and nothing else
  /^\D{0,2}\d{5,}\D{0,2}$/u,
];

/** Long enough for any link. It also bounds the work a hostile saved file can cause. */
const MAX_LENGTH = 2_000;

export function identifiesDocument(reference: string): boolean {
  const trimmed = reference.trim();
  if (trimmed.length > MAX_LENGTH || INVISIBLE.test(trimmed)) return false;
  const text = trimmed.replaceAll("№", "#").normalize("NFKC");
  if (LINK.test(text) || FILE.test(text)) return true;
  const rest = NOT_A_DOCUMENT_NUMBER.reduce((t, pattern) => t.replace(pattern, " "), text).trim();
  return DOCUMENT_NUMBER.some((pattern) => pattern.test(rest));
}
