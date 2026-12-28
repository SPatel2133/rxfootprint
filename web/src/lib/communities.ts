import type { Community, CommunityEvidenceKind, FactoryMap, Hotspot } from "./types";

export type AtlasKind = "antibiotic_hotspot" | CommunityEvidenceKind;

/** Places in the Wilkinson et al. (2022) survey, for "#4 of 137". */
export const WILKINSON_AREAS = 137;

export const EVIDENCE_KIND_LABEL: Record<AtlasKind, string> = {
  antibiotic_hotspot: "Antibiotic manufacturing region",
  manufacturing_watershed: "Water near drug manufacturing",
  manufacturing_effluent: "Drug-manufacturing effluent",
  mixed_watershed: "Mixed urban and industrial watershed",
  regulatory_cleanup: "EPA solvent cleanup",
  mixed_river_burden: "River survey, mixed sources",
  regulatory_records: "State permit and TRI records",
};

/** For a list, beside a name. */
export const EVIDENCE_KIND_SHORT: Record<AtlasKind, string> = {
  antibiotic_hotspot: "Antibiotic hub",
  manufacturing_watershed: "Manufacturing",
  manufacturing_effluent: "Effluent",
  mixed_watershed: "Mixed sources",
  regulatory_cleanup: "Solvent cleanup",
  mixed_river_burden: "River survey",
  regulatory_records: "State records",
};

/** What the evidence cannot say. Shown above every record of its kind. */
export const EVIDENCE_KIND_NOTE: Record<AtlasKind, string> = {
  antibiotic_hotspot: "Researchers sampled water in a region with many antibiotic makers. The results describe the region. They cannot be attributed to one factory.",
  manufacturing_watershed: "Researchers sampled water near drug manufacturing. Cities, farms and other plants also discharge here, so no result can be attributed to one listed factory.",
  manufacturing_effluent: "Researchers sampled wastewater that carries discharge from drug manufacturing. The results describe the samples and cannot be attributed to one listed factory.",
  mixed_watershed: "This water takes in city sewage, farming and many industries. The studies do not separate them, and no result can be attributed to one listed factory.",
  regulatory_cleanup: "These records concern industrial solvents, not drug residues. Check each record for site history and current status.",
  mixed_river_burden: "Not linked to any factory in this dataset. The drugs can come from sewage, hospitals, dumped waste and manufacturing, and the survey does not separate them.",
  regulatory_records: "This is a summary of site permits and yearly release reports in one state, not a water study. It does not measure drug residues, and a compliance flag is not proof of harm to neighbors.",
};

/** A region of hotspots.json or a record of communities.json, told apart by `kind`. */
export type AtlasRegion =
  | (Hotspot & { kind: "antibiotic_hotspot" })
  | (Community & { kind: CommunityEvidenceKind });

/** Hotspots first. If both files hold an ID, the hotspot stands. */
export function unifyAtlasRegions(hotspots: Hotspot[] | null | undefined, communities: Community[] | null | undefined): AtlasRegion[] {
  const regions = new Map<string, AtlasRegion>();
  for (const h of hotspots ?? []) if (!regions.has(h.id)) regions.set(h.id, { ...h, kind: "antibiotic_hotspot" });
  for (const c of communities ?? []) if (!regions.has(c.id)) regions.set(c.id, { ...c, kind: c.evidence_kind });
  return [...regions.values()];
}

export const countryCountOf = (regions: AtlasRegion[]): number => new Set(regions.map((r) => r.country)).size;

export type AtlasFilter = "all" | "manufacturing" | "mixed" | "cleanup" | "rivers" | "records";

/** One group is one filter, one marker and one line of the legend. */
export const ATLAS_GROUPS: { id: Exclude<AtlasFilter, "all">; label: string; legend: string; kinds: readonly AtlasKind[] }[] = [
  { id: "manufacturing", label: "Manufacturing hubs", legend: "Antibiotic and drug manufacturing", kinds: ["antibiotic_hotspot", "manufacturing_watershed", "manufacturing_effluent"] },
  { id: "mixed", label: "Mixed watersheds", legend: "Mixed urban and industrial water", kinds: ["mixed_watershed"] },
  { id: "cleanup", label: "EPA solvent cleanups", legend: "EPA solvent cleanup, Puerto Rico", kinds: ["regulatory_cleanup"] },
  { id: "rivers", label: "Global river burden", legend: "River survey, no factory link", kinds: ["mixed_river_burden"] },
  { id: "records", label: "US permit & TRI hubs", legend: "US state permit and TRI records", kinds: ["regulatory_records"] },
];

export const groupOf = (kind: AtlasKind) => ATLAS_GROUPS.find((g) => g.kinds.includes(kind))!;

export const inFilter = (r: AtlasRegion, filter: AtlasFilter): boolean => filter === "all" || groupOf(r.kind).id === filter;

/** A water study or a cleanup, as opposed to a summary of permits. */
export const isPlaceStudy = (c: Community): boolean => c.evidence_kind !== "regulatory_records";

/** Every record that lists a factory, by that factory. A river survey never does, whatever the file says. */
export function communitiesByFei(communities: Community[] | null | undefined): Map<string, Community[]> {
  const index = new Map<string, Community[]>();
  for (const c of communities ?? []) {
    if (c.evidence_kind === "mixed_river_burden") continue;
    for (const fei of new Set(c.feis)) {
      const list = index.get(fei);
      if (list) list.push(c);
      else index.set(fei, [c]);
    }
  }
  return index;
}

/** The factories of a region. For a hotspot they are in the factory file. */
export const regionFeis = (r: AtlasRegion, factories: FactoryMap | null): string[] =>
  r.kind === "antibiotic_hotspot"
    ? Object.values(factories ?? {}).filter((f) => f.hotspot_id === r.id).map((f) => f.fei)
    : r.kind === "mixed_river_burden" ? [] : r.feis;

/**
 * The region that a `#feis=…&place=<id>` link may name, or null. Anyone can edit an address, so a region is named
 * only if its own record lists every factory in the link, and each of them is in the factory file.
 */
export function resolveTracePlace(
  placeId: string | null,
  requestedFeis: readonly string[],
  factories: FactoryMap | null,
  hotspots: Hotspot[] | null,
  communities: Community[] | null,
): AtlasRegion | null {
  if (!placeId || !factories || requestedFeis.length === 0) return null;
  const region = unifyAtlasRegions(hotspots, communities).find((r) => r.id === placeId);
  if (!region) return null;
  const listed = new Set(regionFeis(region, factories));
  return requestedFeis.every((fei) => Object.hasOwn(factories, fei) && listed.has(fei)) ? region : null;
}

export interface LinkedPlace {
  id: string;
  name: string;
  region: string;
  country: string;
  kind: AtlasKind;
  evidenceLabel: string;
  matchedFeis: string[];
  summary: string;
}

/**
 * Places that list any of these factories. A state's permit summary is kept
 * apart, because it is not a study of a community. `excludeFeis` holds the
 * sites that no confirmed link ties to the reader's products.
 */
export function linkedPlacesForFeis(
  feis: Iterable<string>,
  factories: FactoryMap | null,
  hotspots: Hotspot[] | null,
  communities: Community[] | null,
  excludeFeis?: ReadonlySet<string>,
): { communities: LinkedPlace[]; regulatoryHubs: LinkedPlace[] } {
  const confirmed = [...new Set(feis)].filter((fei) => !excludeFeis?.has(fei));
  const byFei = communitiesByFei(communities);
  const matched = new Map<string, string[]>();
  for (const fei of confirmed) {
    const hotspot = factories && Object.hasOwn(factories, fei) ? factories[fei]!.hotspot_id : null;
    for (const id of new Set([...(hotspot ? [hotspot] : []), ...(byFei.get(fei) ?? []).map((c) => c.id)])) matched.set(id, [...(matched.get(id) ?? []), fei]);
  }
  const places = unifyAtlasRegions(hotspots, communities).flatMap((r): LinkedPlace[] => {
    const matchedFeis = matched.get(r.id);
    return matchedFeis ? [{ id: r.id, name: r.name, region: r.region, country: r.country, kind: r.kind, evidenceLabel: EVIDENCE_KIND_LABEL[r.kind], matchedFeis, summary: r.summary }] : [];
  });
  return { communities: places.filter((p) => p.kind !== "regulatory_records"), regulatoryHubs: places.filter((p) => p.kind === "regulatory_records") };
}
