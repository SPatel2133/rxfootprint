import { TIERS } from "./tiers";
import type { Drug, FactoryLink, FactoryMap, Tier } from "./types";

export interface CompactColumnDict {
  t: "d";
  k: unknown[];
  v: number[];
}

export interface CompactColumnRaw {
  t: "r";
  v: unknown[];
  m?: number[];
}

export interface CompactColumnFactories {
  t: "f";
  v: number[];
}

export type CompactColumn = CompactColumnDict | CompactColumnRaw | CompactColumnFactories;

export interface CompactEverydayPayload {
  version: number;
  n: number;
  fei: string[];
  links: Record<string, unknown>[];
  sites: number[][];
  cols: Record<string, CompactColumn>;
}

export const EMPTY_EVERYDAY: CompactEverydayPayload = {
  version: 1,
  n: 0,
  fei: [],
  links: [],
  sites: [],
  cols: {},
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNonNegInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

/** Validates the compact columnar envelope before decoding. Throws on malformed payloads. */
export function validateEverydayPayload(payload: unknown): CompactEverydayPayload {
  const fail = (detail: string): never => {
    throw new Error(`/data/everyday.json is not in the expected format (${detail})`);
  };
  if (!isObject(payload)) fail("expected an object");
  const p = payload as Record<string, unknown>;
  if (p.version !== 1) fail("unsupported version");
  if (!isNonNegInt(p.n)) fail('invalid "n"');
  if (!Array.isArray(p.fei) || !p.fei.every((x) => typeof x === "string" && x.length > 0)) fail('invalid "fei"');
  if (!Array.isArray(p.links) || !p.links.every(isObject)) fail('invalid "links"');
  if (!Array.isArray(p.sites) || !p.sites.every((s) => Array.isArray(s) && s.length % 2 === 0 && s.every(isNonNegInt))) {
    fail('invalid "sites"');
  }
  if (!isObject(p.cols)) fail('invalid "cols"');
  const n = p.n as number;
  const feiLen = (p.fei as string[]).length;
  const linkLen = (p.links as Record<string, unknown>[]).length;
  const siteLen = (p.sites as number[][]).length;
  for (const s of p.sites as number[][]) {
    for (let i = 0; i < s.length; i += 2) {
      if (s[i]! >= feiLen || s[i + 1]! >= linkLen) fail("site table index out of bounds");
    }
  }
  for (const [name, rawCol] of Object.entries(p.cols as Record<string, unknown>)) {
    if (!isObject(rawCol)) fail(`column "${name}" is not an object`);
    const col = rawCol as Record<string, unknown>;
    const t = col.t;
    const v = col.v;
    if (!Array.isArray(v) || v.length !== n) fail(`column "${name}" length mismatch`);
    if (t === "f") {
      if (!(v as unknown[]).every((x) => isNonNegInt(x) && x < siteLen)) fail(`column "${name}" site index out of bounds`);
    } else if (t === "d") {
      const k = col.k;
      if (!Array.isArray(k)) fail(`column "${name}" missing dictionary`);
      if (!(v as unknown[]).every((x) => typeof x === "number" && Number.isInteger(x) && x >= -1 && x < (k as unknown[]).length)) {
        fail(`column "${name}" dictionary index out of bounds`);
      }
    } else if (t === "r") {
      if (col.m !== undefined && (!Array.isArray(col.m) || !(col.m as unknown[]).every((x) => isNonNegInt(x) && x < n))) {
        fail(`column "${name}" missing index list invalid`);
      }
    } else {
      fail(`column "${name}" has unknown encoding "${String(t)}"`);
    }
  }
  if (n > 0) {
    for (const required of ["ndc", "generic_name", "labeler", "best_tier", "factories"]) {
      if (!(required in (p.cols as Record<string, unknown>))) fail(`missing required column "${required}"`);
    }
    const tiers = (p.cols as Record<string, CompactColumn>).best_tier!;
    if (tiers.t === "d" && !tiers.k.every((x) => (TIERS as unknown[]).includes(x))) fail('invalid "best_tier" value');
    if (tiers.t === "r" && !tiers.v.every((x) => (TIERS as unknown[]).includes(x))) fail('invalid "best_tier" value');
  }
  return payload as unknown as CompactEverydayPayload;
}

/**
 * Decodes compact everyday.json into standard Drug records joined against factories.json.
 * Uses a collision-free memo key (siteIdx * links.length + linkIdx) so >1,000 link shapes
 * can never collide.
 */
export function decodeEveryday(payload: CompactEverydayPayload, factories: FactoryMap): Drug[] {
  if (payload.n === 0) return [];
  const { n, fei: feiList, links: linkList, sites: siteLists, cols } = payload;
  const linkStride = Math.max(1, linkList.length);
  const siteBase = feiList.map((fei) => {
    const f = factories[fei];
    return { fei, name: f?.name ?? "", country: f?.country ?? "", city: f?.city ?? null, region: f?.region ?? null };
  });
  const linkMemo = new Map<number, FactoryLink>();
  const linkOf = (siteIdx: number, linkIdx: number): FactoryLink => {
    const key = siteIdx * linkStride + linkIdx;
    let cached = linkMemo.get(key);
    if (!cached) {
      const rest = linkList[linkIdx]!;
      cached = {
        ...siteBase[siteIdx]!,
        ...(rest as Partial<FactoryLink>),
        linkage_method: typeof rest.linkage_method === "string" ? rest.linkage_method : "SPL_DUNS_FEI",
        tier: (TIERS as unknown[]).includes(rest.tier) ? (rest.tier as Tier) : "undisclosed",
      };
      linkMemo.set(key, cached);
    }
    return cached;
  };
  const decodedSites: FactoryLink[][] = siteLists.map((flat) => {
    const out: FactoryLink[] = [];
    for (let i = 0; i < flat.length; i += 2) out.push(linkOf(flat[i]!, flat[i + 1]!));
    return out;
  });

  const rows: Drug[] = Array.from({ length: n }, () => ({
    ndc: "",
    generic_name: "",
    brand_or_product_name: null,
    labeler: "",
    dosage_form: null,
    strength: null,
    is_antibiotic: false,
    pnec_ng_l: null,
    te_code: null,
    anda: null,
    factories: [],
    best_tier: "undisclosed",
    ingredient_pnecs: [],
    more_documented_alternatives: [],
    has_more_documented_option: false,
  }));

  for (const [colName, spec] of Object.entries(cols)) {
    if (spec.t === "f") {
      for (let i = 0; i < n; i++) rows[i]!.factories = decodedSites[spec.v[i]!]!;
    } else if (spec.t === "d") {
      const dict = spec.k;
      const vals = spec.v;
      for (let i = 0; i < n; i++) {
        const idx = vals[i]!;
        if (idx >= 0) (rows[i] as unknown as Record<string, unknown>)[colName] = dict[idx];
      }
    } else {
      const missing = spec.m ? new Set(spec.m) : null;
      const vals = spec.v;
      for (let i = 0; i < n; i++) {
        if (!missing?.has(i)) (rows[i] as unknown as Record<string, unknown>)[colName] = vals[i];
      }
    }
  }
  return rows;
}
