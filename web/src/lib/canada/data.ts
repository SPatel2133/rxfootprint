"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { DataState } from "../data";
import { withOwnerCounts } from "./owners";
import { validateCanada, type CanadaDatasetName, type CanadaDatasets } from "./datasets";

/** The Canadian files have a store of their own, so no US page ever loads them and no fixture ever stands in for them. */
const LOADING: DataState<never> = { status: "loading" };
const states = new Map<CanadaDatasetName, DataState<unknown>>();
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
function publish(name: CanadaDatasetName, state: DataState<unknown>) {
  states.set(name, state);
  listeners.forEach((l) => l());
}

async function load<K extends CanadaDatasetName>(name: K): Promise<CanadaDatasets[K]> {
  const url = `/data/canada/${name}.json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  let payload: unknown;
  try {
    payload = await res.json();
  } catch {
    throw new Error(`${url} is not valid JSON`);
  }
  const data = validateCanada(name, payload);
  return name === "drugs" ? (withOwnerCounts(data as CanadaDatasets["drugs"]) as CanadaDatasets[K]) : data;
}

function start(name: CanadaDatasetName) {
  const now = states.get(name)?.status;
  if (now === "loading" || now === "ready") return;
  publish(name, LOADING);
  load(name).then(
    (data) => publish(name, { status: "ready", data, fallback: false }),
    (e: unknown) => publish(name, { status: "error", message: e instanceof Error ? e.message : String(e) }),
  );
}

export function useCanadaDataset<K extends CanadaDatasetName>(name: K): { state: DataState<CanadaDatasets[K]>; retry: () => void } {
  const state = useSyncExternalStore(
    subscribe,
    () => (states.get(name) ?? LOADING) as DataState<CanadaDatasets[K]>,
    () => LOADING as DataState<CanadaDatasets[K]>,
  );
  useEffect(() => {
    if (!states.has(name)) start(name);
  }, [name]);
  const retry = useCallback(() => start(name), [name]);
  return { state, retry };
}
