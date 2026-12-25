"use client";

import { useCallback, useEffect, useState } from "react";
import { validateDataset, type DatasetName, type Datasets } from "./datasets";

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

/** Loads one dataset, once per session. Pass `enabled: false` to wait until it is needed. */
export function useDataset<K extends DatasetName>(
  name: K,
  enabled = true,
): { state: DataState<Datasets[K]>; retry: () => void } {
  const [state, setState] = useState<DataState<Datasets[K]>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    loadDataset(name).then(
      (r) => live && setState({ status: "ready", data: r.value, fallback: r.fallback }),
      (e: unknown) => live && setState({ status: "error", message: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      live = false;
    };
  }, [name, enabled, attempt]);

  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  return { state, retry };
}

export const dataOf = <T,>(s: DataState<T>): T | null => (s.status === "ready" ? s.data : null);
