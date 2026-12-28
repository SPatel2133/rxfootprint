"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { validateDataset, type DatasetName, type Datasets } from "./datasets";
import { decodeEveryday, EMPTY_EVERYDAY, type CompactEverydayPayload } from "./everyday";
import type { BuildMode, Drug, FactoryMap } from "./types";

export interface Loaded<T> {
  value: T;
  /** True when this is the development fixture, not pipeline output. */
  fallback: boolean;
}

const NAMES: DatasetName[] = ["meta", "search_index", "factories", "companies", "hotspots", "pnec_table"];
const url = (name: DatasetName) => `/data/${name}.json`;

/** Any one real file means the pipeline has run, so a missing sibling is an error, not a cue for fixtures. */
async function pipelineHasRun(): Promise<boolean> {
  const found = await Promise.all(NAMES.map((n) => fetch(url(n), { method: "HEAD" }).then((r) => r.status !== 404)));
  return found.some(Boolean);
}

async function load<K extends DatasetName>(name: K): Promise<Loaded<Datasets[K]>> {
  const res = await fetch(url(name));
  if (res.ok) {
    let payload: unknown;
    try {
      payload = await res.json();
    } catch {
      throw new Error(`${url(name)} is not valid JSON`);
    }
    return { value: validateDataset(name, payload), fallback: false };
  }
  // Label declarations, the lazy everyday catalog and the community records may be absent from older builds.
  if (res.status === 404 && name === "spl_evidence") return { value: {} as Datasets[K], fallback: false };
  if (res.status === 404 && name === "everyday") return { value: EMPTY_EVERYDAY as Datasets[K], fallback: false };
  if (res.status === 404 && name === "communities") return { value: [] as unknown as Datasets[K], fallback: false };
  if (res.status === 404 && !(await pipelineHasRun())) {
    const { FALLBACK } = await import("./fallbackData");
    return { value: FALLBACK[name], fallback: true };
  }
  throw new Error(`${url(name)} returned ${res.status}`);
}

const cache = new Map<DatasetName, Promise<Loaded<unknown>>>();

export function loadDataset<K extends DatasetName>(name: K): Promise<Loaded<Datasets[K]>> {
  let p = cache.get(name) as Promise<Loaded<Datasets[K]>> | undefined;
  if (!p) {
    p = load(name);
    cache.set(name, p);
    p.catch(() => cache.delete(name)); // let a retry refetch
  }
  return p;
}

export type DataState<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T; fallback: boolean };

/**
 * One state per dataset, shared by every component. A drawer or page that opens
 * after the file has loaded renders it at once, with no loading flash. The server
 * snapshot stays "loading" so hydration always matches the prerendered HTML.
 */
const LOADING: DataState<never> = { status: "loading" };
const states = new Map<DatasetName, DataState<unknown>>();
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
function publish(name: DatasetName, state: DataState<unknown>) {
  states.set(name, state);
  listeners.forEach((l) => l());
}

function start(name: DatasetName) {
  if (cache.has(name)) return; // in flight or done
  if (states.has(name)) publish(name, LOADING);
  loadDataset(name).then(
    (r) => publish(name, { status: "ready", data: r.value, fallback: r.fallback }),
    (e: unknown) => publish(name, { status: "error", message: e instanceof Error ? e.message : String(e) }),
  );
}

/** Loads one dataset, once per session. Pass `enabled: false` to wait until it is needed. */
export function useDataset<K extends DatasetName>(
  name: K,
  enabled = true,
): { state: DataState<Datasets[K]>; retry: () => void } {
  const state = useSyncExternalStore(
    subscribe,
    () => (states.get(name) ?? LOADING) as DataState<Datasets[K]>,
    () => LOADING as DataState<Datasets[K]>,
  );
  useEffect(() => {
    if (enabled) start(name);
  }, [name, enabled]);
  const retry = useCallback(() => start(name), [name]);
  return { state, retry };
}

/** Undefined while meta.json loads, and for older builds, which were all full. */
export const useBuildMode = (): BuildMode | undefined => dataOf(useDataset("meta").state)?.build_mode;

export const dataOf = <T,>(s: DataState<T>): T | null => (s.status === "ready" ? s.data : null);

/** Module-level memo so every page shares one combined Drug[] array reference (and one indexesFor build). */
const combinedCache = new WeakMap<Drug[], WeakMap<CompactEverydayPayload, WeakMap<FactoryMap, Drug[]>>>();

function combineCatalog(base: Drug[], compact: CompactEverydayPayload, factories: FactoryMap): Drug[] {
  let byCompact = combinedCache.get(base);
  if (!byCompact) {
    byCompact = new WeakMap();
    combinedCache.set(base, byCompact);
  }
  let byFactories = byCompact.get(compact);
  if (!byFactories) {
    byFactories = new WeakMap();
    byCompact.set(compact, byFactories);
  }
  let combined = byFactories.get(factories);
  if (!combined) {
    if (compact.n === 0) combined = base;
    else {
      const seen = new Set(base.map((d) => d.ndc));
      const extra = decodeEveryday(compact, factories).filter((d) => !seen.has(d.ndc));
      combined = extra.length === 0 ? base : [...base, ...extra];
    }
    byFactories.set(factories, combined);
  }
  return combined;
}

/**
 * Loads search_index.json immediately for fast first paint, then lazily appends decoded everyday.json
 * once both everyday.json and factories.json are ready. Keeps CSP worker-free on all routes.
 */
export function useFullCatalog(enabled = true) {
  const baseState = useDataset("search_index", enabled);
  const factoriesState = useDataset("factories", enabled);
  const everydayState = useDataset("everyday", enabled && baseState.state.status === "ready");
  const base = dataOf(baseState.state);
  const factories = dataOf(factoriesState.state);
  const compact = dataOf(everydayState.state);

  const drugs = useMemo(() => {
    if (!base) return null;
    if (!compact || !factories) return base;
    return combineCatalog(base, compact, factories);
  }, [base, compact, factories]);

  /** Asks again for every catalog file that failed, so that one press is enough. */
  const retryAll = () => {
    [baseState, factoriesState, everydayState].forEach((s) => s.state.status === "error" && s.retry());
  };

  /** Set when the everyday products cannot be shown. A search or an audit is then incomplete, and must not say "not found". */
  const failed = !base ? null : everydayState.state.status === "error" ? everydayState : factoriesState.state.status === "error" && compact?.n !== 0 ? factoriesState : null;
  const everydayError = failed?.state.status === "error" ? {
    message: failed.state.message,
    retry: retryAll,
  } : null;

  return {
    baseState,
    factoriesState,
    everydayState,
    retryAll,
    drugs,
    factories,
    everydayReady: Boolean(base && compact && factories && compact.n > 0),
    everydayError,
    // The rows need the factory file too, so the catalog is still on its way until both are here.
    everydayLoading: Boolean(base && !failed && (everydayState.state.status === "loading" || (compact && compact.n > 0 && factoriesState.state.status === "loading"))),
  };
}
