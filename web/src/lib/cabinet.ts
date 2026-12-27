import { displayStrength } from "./brandTerms";
import { brandMatchRelation, brandMatchTag, matchedBrandQuery, ownBrandName, routeText } from "./brands";
import { countryName, oneLine, plural, titleCase } from "./format";
import { apiStatus, isUnconfirmedLink, makerStatus, recordOf, siteFlags, type ApiStatus, type MakerStatus, type SiteFlag } from "./tiers";
import type { Drug, FactoryMap } from "./types";

export const MAX_CABINET_ITEMS = 12;

export const CABINET_PRESETS = [
  { label: "Lipitor", generic: "atorvastatin", note: "A brand search can return other atorvastatin products." },
  { label: "Metformin", generic: "metformin", note: "Check immediate or extended release." },
  { label: "Lisinopril", generic: "lisinopril", note: "Check whether the label lists a second ingredient." },
  { label: "Zoloft", generic: "sertraline", note: "A brand search can return other sertraline products." },
  { label: "Ozempic", generic: "semaglutide", note: "Check the brand and form. Other semaglutide products are separate listings." },
  { label: "Ibuprofen", generic: "ibuprofen", note: "Prescription listings only. Over-the-counter (OTC) products are excluded." },
  { label: "Amoxicillin", generic: "amoxicillin", note: "Check for clavulanate and the strength per dose." },
  { label: "Levothyroxine", generic: "levothyroxine", note: "Match the labeler and strength in micrograms." },
  { label: "Omeprazole", generic: "omeprazole", note: "Prescription listings only. Over-the-counter (OTC) products are excluded." },
  { label: "Gabapentin", generic: "gabapentin", note: "Match the strength and dosage form." },
  { label: "Amlodipine", generic: "amlodipine", note: "Check for other ingredients in combination tablets." },
  { label: "Albuterol", generic: "albuterol", note: "Match the route and form, including inhaler or nebulizer solution." },
].map((item) => ({ ...item, id: item.label.toLowerCase(), query: item.label }));

export type CabinetPreset = (typeof CABINET_PRESETS)[number];

/** The most prescribed plain listing among what a preset found: its own brand where we hold that, and never a combination. */
export function exampleListing(hits: Drug[], preset: CabinetPreset): Drug | null {
  const brand = matchedBrandQuery(preset.query);
  const plain = hits.filter((d) => {
    const relation = brand && brandMatchRelation(d, brand);
    return brand ? relation === "exact_brand" || relation === "ingredient_only" : d.generic_name.toLowerCase().startsWith(preset.generic) && !/,|;|\/| and /i.test(d.generic_name);
  });
  const own = brand ? plain.filter((d) => brandMatchRelation(d, brand) === "exact_brand") : [];
  return (own.length > 0 ? own : plain).reduce<Drug | null>((best, d) => (!best || (d.medicaid_rx_2025 ?? 0) > (best.medicaid_rx_2025 ?? 0) ? d : best), null);
}

export const GAP_CAVEAT = "A gap in public records proves neither pollution nor clean operations.";
export const NOT_ADVICE = "Not medical advice. Do not change or stop a medicine based on this.";

export const API_STATUS_LABEL: Record<ApiStatus, string> = {
  named: "Named",
  checkedNotNamed: "Checked, not named",
  notCheckedYet: "Not checked yet",
  unlinked: "No factory link",
};

// ---------- the cabinet in a link ----------

/** One product in a cabinet link. An example is a listing we picked, which nobody matched to a bottle. The link marks it with "~". */
export interface CabinetEntry { ndc: string; example: boolean }

export interface CabinetLink {
  entries: CabinetEntry[];
  /** Entries that are no product code. */
  unrecognized: number;
  /** Products past the most a cabinet holds. */
  overflow: number;
}

/** Cabinet links carry exact product keys from the index, never ambiguous package or billing codes. */
export function readCabinetLink(raw: string | null | undefined): CabinetLink {
  const entries = new Map<string, CabinetEntry>();
  const link = { unrecognized: 0, overflow: 0 };
  for (const part of raw?.split(",") ?? []) {
    const token = part.trim();
    if (!token) continue;
    const [, mark, ndc] = /^(~?)(\d{4}-\d{4}|\d{5}-\d{3,4})$/.exec(token) ?? [];
    if (!ndc) link.unrecognized++;
    else if (entries.has(ndc)) continue;
    else if (entries.size === MAX_CABINET_ITEMS) link.overflow++;
    else entries.set(ndc, { ndc, example: mark === "~" });
  }
  return { entries: [...entries.values()], ...link };
}

export const parseCabinetParam = (raw: string | null | undefined): CabinetEntry[] => readCabinetLink(raw).entries;

export const serializeCabinetParam = (entries: readonly CabinetEntry[]): string =>
  parseCabinetParam(entries.map((e) => (e.example ? "~" : "") + e.ndc).join(",")).map((e) => (e.example ? "~" : "") + e.ndc).join(",");

/** The products stand after the hash, which a browser never sends to a server. */
export const cabinetPath = (entries: readonly CabinetEntry[]): string => {
  const items = serializeCabinetParam(entries);
  return items ? `/cabinet#items=${items}` : "/cabinet";
};

const STORE = "rxfootprint:cabinet";

/** The cabinet built in this tab, or null. A browser may refuse the storage, and then the address alone holds the cabinet. */
export function storedCabinet(): string | null {
  try {
    return sessionStorage.getItem(STORE);
  } catch {
    return null;
  }
}

export function storeCabinet(entries: readonly CabinetEntry[]): void {
  const items = serializeCabinetParam(entries);
  try {
    if (items) sessionStorage.setItem(STORE, items);
    else sessionStorage.removeItem(STORE);
  } catch {
    // The address still holds it.
  }
}

/** This tab's cabinet with one more product. A product the reader matched replaces an example of itself. */
export const withProduct = (entries: readonly CabinetEntry[], ndc: string): CabinetEntry[] =>
  entries.some((e) => e.ndc === ndc) ? entries.map((e) => (e.ndc === ndc ? { ndc, example: false } : e)) : [...entries, { ndc, example: false }];

// ---------- what the records say about it ----------

export interface CabinetItemSummary {
  ndc: string;
  title: string;
  subtitle: string;
  brandNote: string | null;
  countryList: string[];
  apiStatus: ApiStatus;
  /** The same answer without regard to a factory link. */
  makerStatus: MakerStatus;
  siteCount: number;
  /** Linked, but only by address matches or label text that nothing confirms. */
  unconfirmedOnly: boolean;
  example: boolean;
  hasEnvironmentalRecord: boolean;
  flags: SiteFlag[];
}

export interface CabinetSummary {
  totalItems: number;
  linkedItems: number;
  unlinkedItems: number;
  unconfirmedItems: number;
  exampleCount: number;
  uniqueFeis: string[];
  /** Sites that no product here is surely tied to. */
  unconfirmedFeis: string[];
  countries: { country: string; siteCount: number; drugCount: number }[];
  api: Record<ApiStatus, number>;
  siteRecordsCount: number;
  siteRecordsComplete: boolean;
  drugSpecificWastewaterCount: 0;
  perItem: CabinetItemSummary[];
}

const UNKNOWN_COUNTRY = "Country unknown";

export interface CabinetContext {
  /** What the reader searched for to add each product, by NDC. */
  queries?: Readonly<Record<string, string | undefined>>;
  /** Products added as examples. */
  examples?: ReadonlySet<string>;
}

export function summarizeCabinet(items: Drug[], factories: FactoryMap | null, { queries = {}, examples }: CabinetContext = {}): CabinetSummary {
  const drugs = [...new Map(items.map((d) => [d.ndc, d])).values()].slice(0, MAX_CABINET_ITEMS);
  const api: CabinetSummary["api"] = { named: 0, checkedNotNamed: 0, notCheckedYet: 0, unlinked: 0 };
  const feis = new Set<string>();
  const confirmed = new Set<string>();
  const places = new Map<string, { country: string; siteCount: number; drugCount: number }>();
  let siteRecordsComplete = true;
  const perItem = drugs.map((d): CabinetItemSummary => {
    const status = apiStatus(d);
    api[status]++;
    const links = status === "unlinked" ? [] : d.factories;
    const countries = new Set<string>();
    let hasEnvironmentalRecord = false;
    for (const link of links) {
      const code = (factories?.[link.fei]?.country ?? link.country ?? "").trim();
      const country = code ? countryName(code) : UNKNOWN_COUNTRY;
      const counts = places.get(country) ?? { country, siteCount: 0, drugCount: 0 };
      if (!feis.has(link.fei)) counts.siteCount++;
      if (!countries.has(country)) counts.drugCount++;
      places.set(country, counts);
      feis.add(link.fei);
      countries.add(country);

      if (isUnconfirmedLink(link)) continue;
      confirmed.add(link.fei);
      const site = recordOf(link, factories);
      if (!site) siteRecordsComplete = false;
      if (site?.epa_echo || site?.tri_2025 || site?.eprtr_archive) hasEnvironmentalRecord = true;
    }
    const brand = ownBrandName(d);
    const search = matchedBrandQuery(queries[d.ndc] ?? "");
    const generic = oneLine(d.generic_name);
    return {
      ndc: d.ndc,
      title: brand ? `${titleCase(oneLine(brand))} (${generic})` : generic.charAt(0).toUpperCase() + generic.slice(1),
      subtitle: [displayStrength(d.strength) || "strength not listed", d.dosage_form?.toLowerCase() || "form not listed", routeText(d.route), oneLine(d.labeler) || "labeler not listed"].join(" · "),
      brandNote: search ? `${search.brand} search · ${brandMatchTag(d, search)}` : null,
      countryList: [...countries],
      apiStatus: status,
      makerStatus: makerStatus(d),
      siteCount: new Set(links.map((f) => f.fei)).size,
      unconfirmedOnly: links.length > 0 && links.every(isUnconfirmedLink),
      example: examples?.has(d.ndc) ?? false,
      hasEnvironmentalRecord,
      flags: siteFlags(d, factories),
    };
  });
  const count = (test: (item: CabinetItemSummary) => boolean) => perItem.filter(test).length;
  return {
    totalItems: drugs.length,
    linkedItems: drugs.length - api.unlinked,
    unlinkedItems: api.unlinked,
    unconfirmedItems: count((i) => i.unconfirmedOnly),
    exampleCount: count((i) => i.example),
    uniqueFeis: [...feis],
    unconfirmedFeis: [...feis].filter((fei) => !confirmed.has(fei)),
    countries: [...places.values()].sort((a, b) => b.siteCount - a.siteCount || a.country.localeCompare(b.country)),
    api,
    siteRecordsCount: count((i) => i.hasEnvironmentalRecord),
    siteRecordsComplete,
    drugSpecificWastewaterCount: 0,
    perItem,
  };
}

export const UNCONFIRMED_TAG = "Unconfirmed link";
export const unconfirmedNote = (n: number): string => `${n} of these links ${n === 1 ? "is" : "are"} unconfirmed.`;
export const exampleNote = (n: number): string => `Includes ${plural(n, "example listing")}, not matched to a bottle.`;

// ---------- posts on X ----------

const TWEET_CAVEAT = "Gaps prove neither pollution nor clean operations. Don't stop or switch a medicine over this.";
/** X allows 280 and counts a link as 23. One more is the space before it. */
const TWEET_BODY = 280 - 24;
/** X counts some characters outside ASCII as 2. Counting them all so stays on the safe side. */
const tweetWeight = (text: string): number => [...text].reduce((n, c) => n + (c.charCodeAt(0) < 128 ? 1 : 2), 0);

/** The first wording that fits, fullest first. The last one always does. */
function tweet(wordings: (string | false)[][], url: string): string {
  const bodies = wordings.map((parts) => [...parts, TWEET_CAVEAT].filter(Boolean).join(" "));
  return `${bodies.find((body) => tweetWeight(body) <= TWEET_BODY) ?? bodies.at(-1)!} ${url}`;
}

const MAKER_FINDING: Record<MakerStatus, string> = {
  named: "A public record names an active ingredient maker.",
  checkedNotNamed: "FDA label checked, no active ingredient maker named.",
  notCheckedYet: "ProPublica's file names no active ingredient maker. FDA label not checked yet.",
};
const UNLINKED_FINDING: Record<MakerStatus, string> = {
  named: `No factory on record. ${MAKER_FINDING.named}`,
  checkedNotNamed: `No factory on record. ${MAKER_FINDING.checkedNotNamed}`,
  notCheckedYet: "No factory on record. FDA label not checked yet.",
};

export function drugTweetText(drug: Drug, factories: FactoryMap | null, url: string): string {
  const item = summarizeCabinet([drug], factories).perItem[0]!;
  const finding = [
    (item.apiStatus === "unlinked" ? UNLINKED_FINDING : MAKER_FINDING)[item.makerStatus],
    item.unconfirmedOnly && "The factory link is unconfirmed.",
  ].filter(Boolean).join(" ");
  const names = [item.title, titleCase(oneLine(ownBrandName(drug) ?? "")) || "US prescription listing", "US prescription listing"];
  return tweet(names.map((name) => [`${name} (NDC ${item.ndc}).`, finding]), url);
}

export function cabinetTweetText(s: CabinetSummary, url: string): string {
  const known = s.countries.map((c) => c.country).filter((c) => c !== UNKNOWN_COUNTRY);
  const places = (most: number) => known.slice(0, most).join(", ") + (known.length > most ? ` +${known.length - most} more` : "");
  const long = known.length > 0 ? `Factories linked to this medicine cabinet: ${places(2)}.` : s.linkedItems === 0 && "No factory on record for this medicine cabinet.";
  const short = (most: number) => known.length > 0 && `Linked factories: ${places(most)}.`;
  const counts = `${s.linkedItems} of ${plural(s.totalItems, "product")} linked${s.unconfirmedItems > 0 ? ` (${s.unconfirmedItems} unconfirmed)` : ""}.`;
  const split = [
    s.api.named > 0 && `${s.api.named} named`,
    s.api.checkedNotNamed > 0 && `${s.api.checkedNotNamed} checked, not named`,
    s.api.notCheckedYet > 0 && `${s.api.notCheckedYet} not checked yet`,
  ].filter(Boolean).join(", ");
  const makers = split && `Ingredient maker: ${split}.`;
  const examples = s.exampleCount > 0 && exampleNote(s.exampleCount);
  return tweet([
    [long, counts, makers, examples],
    [short(2), counts, makers, examples],
    [short(1), counts, makers, examples],
    [short(2), counts, examples],
    [short(1), counts, examples],
    [known.length > 0 && `Linked factories in ${plural(known.length, "country", "countries")}.`, counts, examples],
  ], url);
}

/** `text` already ends with its link. */
export const xIntentUrl = (text: string): string => `https://twitter.com/intent/tweet?${new URLSearchParams({ text })}`;
