import { brandBreakdown, brandSummary, matchedBrandQuery, ownBrandName, routeText } from "./brands";
import { displayStrength } from "./brandTerms";
import { number, place, plural, siteName } from "./format";
import { shortWay, toVec, type View } from "./geo/globe";
import { isExact, isForeignMarketSite, placedAt, precisionText, US_MARKET_POINT } from "./map";
import { buildSearch, searchDrugs } from "./search";
import { isLabelTextLink, isLinked, makerStatus, SITE_FLAG, siteFlags } from "./tiers";
import type { Drug, Factory, FactoryLink, FactoryMap } from "./types";

/** One city of linked sites on the globe. */
export interface SpecimenPin { lat: number; lon: number; label: string; exact: boolean; foreign: boolean }

export interface SpecimenRow { label: string; value: string; note: string }

/** What the home page's ledger and globe say about one listing. Every word is counted or copied from its record. */
export interface Specimen {
  id: string;
  /** What a reader presses. */
  trigger: string;
  title: string;
  /** Null where no single listing stands behind the entry. */
  ndc: string | null;
  meta: string;
  caveat: string | null;
  rows: SpecimenRow[];
  /** Records of a whole linked site, in neutral ink. Never a wastewater result. */
  siteNotes: string[];
  mapped: number;
  pins: SpecimenPin[];
  view: View;
  /** A search that shows the listings behind an entry without one. */
  search: { query: string; label: string } | null;
}

export const EXAMPLE_NDCS = ["67184-1007", "50090-1648"];
const VANCOMYCIN = "63323-284";
const IBUPROFEN = "59651-362";
const NO_WASTEWATER = "None found in the sources we checked";

const byPrescriptions = (a: Drug, b: Drug) => (b.medicaid_rx_2025 ?? 0) - (a.medicaid_rx_2025 ?? 0);
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Sites of one city share a pin, because their labels would lie on top of each other. */
function pinsOf(sites: Factory[]): SpecimenPin[] {
  const cities = new Map<string, Factory[]>();
  for (const f of sites) cities.set(place(f), [...(cities.get(place(f)) ?? []), f]);
  return [...cities.values()].map((group) => {
    const at = placedAt(group[0]!)!;
    const exact = group.every(isExact);
    const detail = group.length > 1 ? ` · ${group.length} sites` : exact ? "" : " · area";
    return { lat: at.lat, lon: at.lng, label: `${group[0]!.city ?? place(group[0]!)}${detail}`.toUpperCase(), exact, foreign: isForeignMarketSite(group[0]) };
  });
}

/** Between the foreign sites and the US, nearer to the sites, so that both the pins and the start of each arc are in view. */
function viewOf(pins: SpecimenPin[]): View {
  const [usLon, usLat] = US_MARKET_POINT;
  const foreign = pins.filter((p) => p.foreign);
  if (foreign.length === 0) return { lat: usLat - 6, lon: pins.length > 0 ? usLon : usLon + 30 };
  const [x, y, z] = foreign.map((p) => toVec(p.lat, p.lon)).reduce(([a, b, c], [d, e, f]) => [a + d, b + e, c + f] as const);
  const lat = (Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI;
  const lon = (Math.atan2(y, x) * 180) / Math.PI;
  return { lat: Math.max(8, Math.min(42, lat * 0.7 + 12)), lon: lon + 0.18 * shortWay(lon, usLon) };
}

function linkedRow(d: Drug, links: FactoryLink[], sites: (Factory | undefined)[]): SpecimenRow {
  if (!isLinked(d)) return { label: "Linked sites", value: "No factory on record", note: d.is_antibiotic ? "No source we hold ties this listing to a site" : "ProPublica’s file covers generics, and links no factory to this product" };
  const doubt = links.some(isLabelTextLink) ? "Unconfirmed label-text match" : links.some((l) => l.unconfirmed_address_match) ? "Unconfirmed address match" : null;
  if (links.length === 1) {
    return { label: "Linked site", value: siteName(links[0]!), note: [place(links[0]!), sites[0] && precisionText(sites[0]).badge, doubt].filter(Boolean).join(" · ") };
  }
  const cities = new Map<string, number>();
  for (const l of links) cities.set(place(l), (cities.get(place(l)) ?? 0) + 1);
  const countries = new Set(links.map((l) => l.country)).size;
  const mapped = sites.filter((f) => f && placedAt(f)).length;
  return {
    label: "Linked sites",
    value: `${links.length} linked · ${mapped} mapped · ${plural(countries, "country", "countries")}`,
    note: [[...cities].map(([city, n]) => (n > 1 ? `${city} (${n})` : city)).join("; "), doubt].filter(Boolean).join(" · "),
  };
}

/** An unread label is never told as one that names nobody. */
function makerRow(d: Drug): SpecimenRow {
  const maker = makerStatus(d);
  return {
    label: "Active ingredient",
    value: maker === "named" ? "Maker named" : maker === "checkedNotNamed" ? "Checked, not named" : "Not checked yet",
    note: maker === "named" ? "A public record names the ingredient maker"
      : maker === "checkedNotNamed" ? "The public records we read name no ingredient maker"
        : isLinked(d) ? "ProPublica’s file names no maker. We have not read the FDA label" : "We have not read the FDA label",
  };
}

function specimenOf(d: Drug, factories: FactoryMap, id: string, trigger: string, caveat: string | null = null): Specimen {
  const links = [...new Map(d.factories.map((l) => [l.fei, l])).values()];
  const sites = links.map((l) => factories[l.fei]);
  const placed = sites.filter((f): f is Factory => f !== undefined && placedAt(f) !== null);
  const pins = pinsOf(placed);
  const certified = links.filter((l) => l.tier === "bsi_certified");
  const own = ownBrandName(d);
  return {
    id, trigger, ndc: d.ndc, caveat, pins, mapped: placed.length, view: viewOf(pins), search: null,
    title: own ? `${own} (${d.generic_name})` : capital(d.generic_name),
    meta: [displayStrength(d.strength), d.dosage_form?.toLowerCase(), routeText(d.route)].filter(Boolean).join(" · "),
    rows: [
      { label: "Bottle label", value: d.labeler, note: d.medicaid_rx_2025 ? `${number(d.medicaid_rx_2025)} US Medicaid prescriptions in 2025` : "The company FDA lists for this product" },
      linkedRow(d, links, sites),
      makerRow(d),
      { label: "Wastewater", value: NO_WASTEWATER, note: "No factory result for this drug" },
    ],
    siteNotes: [
      ...siteFlags(d, factories).map((flag) => SITE_FLAG[flag].note),
      ...(certified.length > 0 ? [`BSI certificate at ${certified.length} of ${plural(links.length, "linked site")}: ${siteName(certified[0]!)} (not a wastewater measurement).`] : []),
    ],
  };
}

/** Store-bought Tylenol has no listing here, so its entry says what is missing in place of a look-alike. */
function tylenol(drugs: Drug[]): Specimen | null {
  const brand = matchedBrandQuery("Tylenol");
  if (!brand) return null;
  const hits = searchDrugs(buildSearch(drugs), "Tylenol");
  if (hits.length === 0) return null;
  const { lead, otc } = brandSummary(brandBreakdown(hits, brand), brand);
  const outside = "Outside our prescription source, not undisclosed";
  return {
    id: "tylenol", trigger: "Tylenol", title: "Tylenol (acetaminophen)", ndc: null, meta: "Over-the-counter brand · not covered by this index",
    caveat: [otc, lead].filter(Boolean).join(" "),
    rows: [
      { label: "Bottle label", value: "Over-the-counter bottles are not covered", note: outside },
      { label: "Linked sites", value: "Not covered", note: outside },
      { label: "Active ingredient", value: "Not covered", note: `${plural(hits.length, "prescription listing")} here contain acetaminophen` },
      { label: "Wastewater", value: "Not covered", note: "No factory record to look under" },
    ],
    siteNotes: [], mapped: 0, pins: [], view: viewOf([]),
    search: { query: "Tylenol", label: `See the ${number(hits.length)} prescription listings` },
  };
}

/** The worked example: something on file, and a gap. The first one in the index is used. */
export const exampleDrug = (drugs: Drug[]): Drug | undefined => EXAMPLE_NDCS.map((ndc) => drugs.find((d) => d.ndc === ndc)).find((d) => d !== undefined);

/** The listings the home page opens on, in the order of its links. One that the catalog lacks is left out. */
export function buildSpecimens(drugs: Drug[], factories: FactoryMap): Specimen[] {
  const listed = (ndc: string) => drugs.find((d) => d.ndc === ndc);
  const most = (test: (d: Drug) => boolean) => drugs.filter(test).sort(byPrescriptions)[0];
  const [vancomycin, ibuprofen, ceftriaxone] = [listed(VANCOMYCIN), listed(IBUPROFEN), listed(EXAMPLE_NDCS[0]!)];
  const lipitor = most((d) => isLinked(d) && /^atorvastatin( calcium)?$/i.test(d.generic_name) && ownBrandName(d) === null);
  const ozempic = most((d) => ownBrandName(d) === "Ozempic");
  return [
    vancomycin && specimenOf(vancomycin, factories, "vancomycin", "Vancomycin"),
    ibuprofen && specimenOf(ibuprofen, factories, "ibuprofen", "Ibuprofen"),
    lipitor && specimenOf(lipitor, factories, "lipitor", "Lipitor", `Not Lipitor itself. This is a prescription generic from ${lipitor.labeler}. A shared ingredient does not make products interchangeable.`),
    ozempic && specimenOf(ozempic, factories, "ozempic", "Ozempic"),
    tylenol(drugs),
    ceftriaxone && specimenOf(ceftriaxone, factories, "ceftriaxone", "Ceftriaxone"),
  ].filter((s): s is Specimen => Boolean(s));
}

/** Every mapped site as [lon, lat], once per place. */
export function sitePoints(factories: FactoryMap): [number, number][] {
  const points = new Map<string, [number, number]>();
  for (const f of Object.values(factories)) {
    const at = placedAt(f);
    if (!at) continue;
    const point: [number, number] = [Math.round(at.lng * 100) / 100, Math.round(at.lat * 100) / 100];
    points.set(point.join(), point);
  }
  return [...points.values()];
}
