"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { GLOSSARY, glossaryAnchor } from "@/lib/glossary";
import { SiteLink } from "./SiteLink";

/** Matches w-80 and the max-width on the note. The width is in CSS so that the first measurement already has the right height. */
const WIDTH = 320;
const EDGE = 12;

/** Below the word where there is room, above it where there is not, and never past the edge of the screen. */
function placeBeside(anchor: DOMRect, height: number): React.CSSProperties {
  const width = Math.min(WIDTH, window.innerWidth - EDGE * 2);
  const left = Math.min(Math.max(anchor.left, EDGE), window.innerWidth - width - EDGE);
  const below = anchor.bottom + 4;
  const top = below + height > window.innerHeight - EDGE && anchor.top - height - 4 > EDGE ? anchor.top - height - 4 : below;
  return { left, top };
}

/**
 * A word with its meaning one tap away. Nobody has to leave the page to read it,
 * which on /audit would drop the reader's list. Escape closes the note and leaves
 * a drawer around it open. Everything is a span, so it can sit inside a paragraph.
 */
export function Term({ id, children }: { id: string; children: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<React.CSSProperties>({ visibility: "hidden" });
  const button = useRef<HTMLButtonElement>(null);
  const note = useRef<HTMLSpanElement>(null);
  const noteId = useId();
  const entry = GLOSSARY.find((e) => e.id === id);

  const move = useCallback(() => {
    if (button.current && note.current) setStyle(placeBeside(button.current.getBoundingClientRect(), note.current.offsetHeight));
  }, []);

  useLayoutEffect(() => {
    if (open) move();
  }, [open, move]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const at = e.target as Node;
      if (!button.current?.contains(at) && !note.current?.contains(at)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Without this the same key would also close the drawer.
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", move, true);
    window.addEventListener("resize", move);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", move, true);
      window.removeEventListener("resize", move);
    };
  }, [open, move]);

  if (!entry) return <>{children}</>;
  const hash = `#${glossaryAnchor(id)}`;
  const link = "link inline-flex min-h-8 items-center font-medium";
  const more = "Read full glossary →";
  return (
    <span className="inline">
      {/* The box is at least 32px each way for a thumb. The negative margins keep the line of text as it was. */}
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={open ? noteId : undefined}
        onClick={() => setOpen((o) => !o)}
        className="term -mx-2 -my-1.5 inline-flex min-h-8 items-center px-2 text-left align-baseline [font:inherit]"
      >
        {children}
      </button>
      {open && (
        <span
          ref={note}
          id={noteId}
          role="note"
          aria-label={entry.full ?? entry.term}
          style={style}
          className="fixed z-50 block max-h-[60vh] w-80 max-w-[calc(100vw-24px)] overflow-y-auto rounded-card border border-line-strong bg-surface p-3 text-left text-sm font-normal tracking-normal whitespace-normal text-ink normal-case shadow-lg"
        >
          <span className="block font-semibold">{entry.term}</span>
          {entry.full && <span className="block text-[13px] text-ink-2">{entry.full}</span>}
          <span className="mt-1.5 block">{entry.definition}</span>
          <span className="mt-1.5 block text-ink-2">{entry.here}</span>
          <span className="mt-1 block text-[13px]">
            {path === "/hotspots" ? (
              <a href={hash} className={link} onClick={() => setOpen(false)}>
                {more}
              </a>
            ) : path === "/audit" ? (
              // Leaving that page would drop the reader's list, which lives only there.
              <a href={`/hotspots${hash}`} target="_blank" rel="noreferrer" className={link}>
                {more}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            ) : (
              <SiteLink href={`/hotspots${hash}`} className={link}>
                {more}
              </SiteLink>
            )}
          </span>
        </span>
      )}
    </span>
  );
}
