"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { validateDataset, type DatasetName, type Datasets } from "./datasets";
import type { BuildMode } from "./types";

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
  // Label declarations came with a later build. Without them the other pages still work.
  if (res.status === 404 && name === "spl_evidence") return { value: {} as Datasets[K], fallback: false };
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
