import { useEffect, useRef, type RefObject } from "react";

/**
 * Opens and closes a drawer with its record, and looks after the focus: on the
 * title when it opens, and on the row it came from when it closes. A drawer opened
 * from a link, or from a button that Safari does not focus, has no such row, and
 * then the focus goes to the search box and not to the page itself.
 */
export function useDrawerFocus(ref: RefObject<HTMLDialogElement | null>, title: RefObject<HTMLElement | null>, record: object | null, rowSelector: string | null, fallback: string) {
  const opener = useRef<HTMLElement | null>(null);
  const row = useRef<string | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (record) {
      if (!el.open) {
        const at = document.activeElement;
        opener.current = at instanceof HTMLElement && at !== document.body ? at : null;
        el.showModal();
      }
      row.current = rowSelector;
      el.scrollTop = 0;
      title.current?.focus({ preventScroll: true });
      return;
    }
    if (el.open) el.close();
    if (row.current === null) return;
    const selector = row.current;
    row.current = null;
    requestAnimationFrame(() => {
      if (el.open || (document.activeElement && document.activeElement !== document.body)) return;
      const to = opener.current?.isConnected ? opener.current : document.querySelector<HTMLElement>(selector) ?? document.querySelector<HTMLElement>(fallback);
      to?.focus({ preventScroll: true });
    });
    // The selector and the fallback belong to the record.
  }, [record]);
}
