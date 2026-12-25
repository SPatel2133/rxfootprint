"use client";

import { useState } from "react";

/** Remembers which text was copied, so a changed text clears the message by itself. */
export function useCopy(text: string) {
  const [result, setResult] = useState<{ text: string; ok: boolean } | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setResult({ text, ok: true });
    } catch {
      setResult({ text, ok: false });
    }
  };
  return { copied: result?.text === text ? result.ok : null, copy };
}
