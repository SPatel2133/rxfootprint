import { mergeRegister, parseRegister, registerJson, type Market, type Register } from "./register";

/**
 * Where a register lives between visits: this browser's localStorage, under one
 * key per market, so a Canadian DIN owner never lands among the US suppliers.
 * Nothing is uploaded. Where storage is missing, blocked or full, the register
 * still works for as long as the tab is open, and `saved` says so.
 */
export const STORAGE_KEY: Record<Market, string> = { us: "rxfootprint.register.us", canada: "rxfootprint.register.canada" };

export interface RegisterState {
  register: Register;
  /** The last change is in this browser's storage. */
  saved: boolean;
  /** What storage held could not be read. It was left where it is, and the next change replaces it. */
  unreadable: boolean;
}

export type RegisterStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface RegisterStore {
  read: () => RegisterState;
  subscribe: (listener: () => void) => () => void;
  update: (register: Register) => void;
  /** Forgets every record, here and in storage. */
  clear: () => void;
}

const EMPTY: RegisterState = { register: {}, saved: true, unreadable: false };
/** For the server and for hydration, which must agree. */
export const emptyState = (): RegisterState => EMPTY;

/** Reading the property alone throws where a browser blocks storage. */
function browserStorage(): RegisterStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function createRegisterStore(market: Market, storage: () => RegisterStorage | null = browserStorage): RegisterStore {
  const key = STORAGE_KEY[market];
  const listeners = new Set<() => void>();
  let state: RegisterState | null = null;

  const load = (): RegisterState => {
    let text: string | null | undefined;
    try {
      text = storage()?.getItem(key);
    } catch {
      return { ...EMPTY, saved: false };
    }
    if (!text) return EMPTY;
    try {
      // The same reader as for a file, so a stored "evidenced" is checked again too.
      return { ...EMPTY, register: mergeRegister({}, parseRegister(text)) };
    } catch {
      return { ...EMPTY, unreadable: true };
    }
  };
  const publish = (next: RegisterState) => {
    state = next;
    listeners.forEach((l) => l());
  };
  const save = (register: Register): boolean => {
    try {
      const s = storage();
      if (!s) return false;
      s.setItem(key, registerJson(Object.values(register)));
      return true;
    } catch {
      return false; // full, or blocked
    }
  };

  // A second tab writes to the same place. Its changes show here instead of being overwritten later.
  const onStorage = (e: StorageEvent) => {
    if (e.key === key || e.key === null) publish(load());
  };

  return {
    read: () => (state ??= load()),
    subscribe(listener) {
      if (listeners.size === 0 && typeof window !== "undefined") window.addEventListener("storage", onStorage);
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && typeof window !== "undefined") window.removeEventListener("storage", onStorage);
      };
    },
    update: (register) => publish({ register, saved: save(register), unreadable: false }),
    clear() {
      let saved = true;
      try {
        storage()?.removeItem(key);
      } catch {
        saved = false;
      }
      publish({ register: {}, saved, unreadable: false });
    },
  };
}

export const registerStores: Record<Market, RegisterStore> = { us: createRegisterStore("us"), canada: createRegisterStore("canada") };
