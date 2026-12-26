import { date, oneLine, titleCase } from "./format";
import { ndcKeys } from "./ndc";
import type { Drug, SplDeclaration, SplEvidence, SplLabelSet, SplMap, SplStatus } from "./types";

/**
 * Establishments and operations declared on the current FDA label (Structured
 * Product Labeling, published on DailyMed). Three kinds of record stay apart in
 * this app: these label declarations, the historical product-to-site links from
 * ProPublica, and the operations a site is registered for (DECRS).
 */
export const LOT_NOTE =
  "Label declarations list establishments registered for this product; they do not identify which factory made a specific bottle or lot.";

/** FDA business operations a label can declare, by NCI Thesaurus code. */
const OPERATION_NAMES = new Map([
  ["C82401", "API MANUFACTURE"],
  ["C43360", "MANUFACTURE"],
  ["C101510", "FDF MANUFACTURE"],
  ["C84731", "PACK"],
  ["C84732", "LABEL"],
  ["C73606", "REPACK"],
  ["C73607", "RELABEL"],
  ["C84382", "STERILIZE"],
  ["C84386", "PARTICLE SIZE REDUCTION"],
  ["C25391", "ANALYSIS"],
]);

/** Operations by name, once each. A known code counts even where the record gives no name for it. */
export const operationNames = (d: Pick<SplDeclaration, "operations" | "operation_codes">): string[] => {
  const given = d.operations.map((o) => o.trim().toUpperCase());
  const coded = (d.operation_codes ?? []).flatMap((c) => OPERATION_NAMES.get(c) ?? []);
  return [...new Set([...given.map((o) => OPERATION_NAMES.get(o) ?? o), ...coded])].filter(Boolean);
};

const API_OPERATIONS = new Set(["API MANUFACTURE"]);
const FDF_OPERATIONS = new Set(["MANUFACTURE", "FDF MANUFACTURE"]);
/** LABEL, STERILIZE and PARTICLE SIZE REDUCTION prove no making of their own, so they join neither set. LABEL is left out here too: a maker labels its own product, while RELABEL means changing someone else's. */
const REPACK_OPERATIONS = new Set(["REPACK", "RELABEL"]);

export const splFor = (map: SplMap | null | undefined, ndc: string): SplEvidence | null =>
  map && Object.hasOwn(map, ndc) ? map[ndc]! : null;

const sameProduct = (a: string, b: string) => a === b || (ndcKeys(a)[0] ?? a) === (ndcKeys(b)[0] ?? b);

/** One label can cover several products. Only operations declared for this one count. */
function bound(list: SplDeclaration[] | null | undefined, ndc: string | null | undefined): SplDeclaration[] {
  return (list ?? []).filter((d) => !d.referenced_product_code || (ndc ? sameProduct(d.referenced_product_code, ndc) : false));
}

export const directDeclarations = (e: SplEvidence) => bound(e.direct_declarations, e.ndc);
export const sourceDeclarations = (e: SplEvidence) => (e.source_ndc ? bound(e.source_declarations, e.source_ndc) : []);

/** The source products followed to reach the label that names the maker, in order. Older builds follow one and list none. */
export const sourceChain = (e: SplEvidence): string[] => (e.source_chain?.length ? e.source_chain : e.source_ndc ? [e.source_ndc] : []);

type Where = "direct" | "source";
const declaring = (e: SplEvidence, where: Where, operations: Set<string>) =>
  (where === "direct" ? directDeclarations(e) : sourceDeclarations(e)).filter((d) => operationNames(d).some((o) => operations.has(o)));

export const apiDeclarations = (e: SplEvidence, where: Where = "direct") => declaring(e, where, API_OPERATIONS);
export const fdfDeclarations = (e: SplEvidence, where: Where = "direct") => declaring(e, where, FDF_OPERATIONS);

export const declaredOnLabel = (e: SplEvidence): boolean => directDeclarations(e).some((d) => operationNames(d).length > 0);

/** The label declares repacking or relabeling and no making of any kind. Packing and testing do not change that. */
export const isRepackLabel = (e: SplEvidence): boolean =>
  declaring(e, "direct", REPACK_OPERATIONS).length > 0 && apiDeclarations(e).length === 0 && fdfDeclarations(e).length === 0;

/** The label record decides. The index carries only a short status, used until that record loads. */
export function isRepackaged(drug: Drug, spl: SplMap | null | undefined): boolean {
  const e = splFor(spl, drug.ndc);
  return e ? isRepackLabel(e) : drug.spl_status === "repack_only" || drug.spl_status === "source_linked";
}

export const declarationName = (d: SplDeclaration): string =>
  titleCase(oneLine(d.firm_name ?? "")) || (d.fei ? `Unnamed establishment (FEI ${d.fei})` : "Unnamed establishment");

export const declaredNames = (list: SplDeclaration[]): string => [...new Set(list.map(declarationName))].join("; ");

/** "Acme Labs (FEI 1): MANUFACTURE, PACK", one line per establishment across every label. For exports and letters. */
export function declarationTexts(list: SplDeclaration[]): string[] {
  const sites = new Map<string, { d: SplDeclaration; operations: Set<string> }>();
  for (const d of list) {
    const key = d.fei || d.duns || declarationName(d);
    const known = sites.get(key);
    if (known) operationNames(d).forEach((o) => known.operations.add(o));
    else sites.set(key, { d, operations: new Set(operationNames(d)) });
  }
  return [...sites.values()].map(
    ({ d, operations }) => `${declarationName(d)}${d.fei && d.firm_name ? ` (FEI ${d.fei})` : ""}: ${[...operations].join(", ") || "no operation stated"}`,
  );
}

/** Every current label for the product, each with its own version and declarations. Older records hold one, at the top level. */
export function labelSets(e: SplEvidence): SplLabelSet[] {
  const sets = e.label_sets?.length
    ? e.label_sets
    : (e.set_ids ?? [""]).map((set_id) => ({ ...e, set_id, package_ndcs: null, declarations: e.direct_declarations }));
  return sets.map((s) => ({ ...s, declarations: bound(s.declarations, e.ndc) }));
}

/** The pipeline leaves out a label filed under another application than this product's, so its declarations do not count. */
export const isOtherApplication = (e: SplEvidence, s: SplLabelSet): boolean =>
  s.declarations.length > 0 && Boolean(e.label_sets?.length) && !directDeclarations(e).some((d) => d.set_id === s.set_id);

const edition = (s: Pick<SplLabelSet, "spl_version" | "effective_date">) =>
  ["DailyMed SPL", s.spl_version != null && `version ${s.spl_version}`, s.effective_date && `effective ${date(s.effective_date)}`].filter(Boolean).join(", ");

/** Which label the given declarations come from, and how many labels there are when not all of them agree. */
export function labelCited(e: SplEvidence, declarations = directDeclarations(e)): string {
  const sets = labelSets(e);
  if (sets.length === 1) return `The FDA label (${edition(sets[0]!)}) declares`;
  const from = sets.filter((s) => declarations.some((d) => d.set_id === s.set_id));
  const cited = from.length === 1 ? ` (${edition(from[0]!)})` : " (DailyMed SPL)";
  return `${from.length || "Some"} of ${sets.length} FDA labels for this NDC${cited} ${from.length === 1 ? "declares" : "declare"}`;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The label file for one SETID. The record's own URL is used where it points at that SETID. */
export function labelXml(s: Pick<SplLabelSet, "set_id" | "source_url">): string | null {
  if (!s.set_id || s.source_url?.toLowerCase().includes(s.set_id.toLowerCase())) return s.source_url ?? null;
  return UUID.test(s.set_id) ? `https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/${s.set_id.toLowerCase()}.xml` : null;
}

/** Why a repackager's named source gives us no operations. */
export function noSourceReason(e: SplEvidence): string {
  switch (e.source_traversal_status) {
    case "ambiguous":
      return "The source product has more than one FDA label, so we did not pick one.";
    case "verified":
    case "form_discrepancy":
      return "We read the source product’s label. It declares no establishment operation.";
    default:
      return "We hold no confirmed label for the source product.";
  }
}

/** Why there is nothing to show, without implying the label declares nothing when we never read it. */
export function noDeclarationReason(status: SplStatus | undefined): string {
  return status === "no_operations"
    ? "We read this product’s label on DailyMed. It declares no establishment operation for this NDC."
    : "We have not retrieved this product’s label from DailyMed, so the operations it declares are unknown here.";
}
