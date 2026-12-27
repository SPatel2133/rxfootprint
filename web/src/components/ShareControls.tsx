"use client";

import { Download, Link2, Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import { xIntentUrl } from "@/lib/cabinet";
import { canvasToFile, downloadCanvasPng, drawCard } from "@/lib/shareCard";
import { useCopy } from "@/lib/useCopy";

const STATUS = "text-[13px] text-ink-2 empty:sr-only";

/** Draws the card when it is asked for, and saves it. Nothing leaves the browser. */
export function SaveCard({ draw, filename, children, className = "btn", disabled = false }: {
  draw: (canvas: HTMLCanvasElement) => void;
  filename: string;
  children: React.ReactNode;
  className?: string;
  disabled?: boolean;
}) {
  const [saved, setSaved] = useState<boolean | null>(null);
  const save = async () => {
    setSaved(null);
    try {
      await downloadCanvasPng(await drawCard(draw), filename);
      setSaved(true);
    } catch {
      setSaved(false);
    }
  };
  return (
    <>
      <button type="button" disabled={disabled} onClick={() => void save()} className={className}>
        <Download className="size-4" aria-hidden="true" /> {children}
      </button>
      <span aria-live="polite" data-card-status className={STATUS}>
        {saved === true ? "Card saved" : saved === false ? "Could not make the card. Try again." : ""}
      </span>
    </>
  );
}

/** Hands the card and the text to the device's own share sheet. Shown only where the browser can share a picture. */
export function ShareCard({ draw, filename, text, className = "btn", disabled = false }: {
  draw: (canvas: HTMLCanvasElement) => void;
  filename: string;
  text: string;
  className?: string;
  disabled?: boolean;
}) {
  const [able, setAble] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setAble(navigator.canShare?.({ files: [new File([], "card.png", { type: "image/png" })] }) === true);
  }, []);
  if (!able) return null;
  const share = async () => {
    setFailed(false);
    try {
      await navigator.share({ files: [await canvasToFile(await drawCard(draw), filename)], text });
    } catch (e) {
      // Closing the share sheet is not a failure.
      setFailed(!(e instanceof DOMException && e.name === "AbortError"));
    }
  };
  return (
    <>
      <button type="button" disabled={disabled} onClick={() => void share()} className={className}>
        <Share2 className="size-4" aria-hidden="true" /> Share card
      </button>
      <span aria-live="polite" data-share-status className={STATUS}>{failed ? "Could not share the card. Save it instead." : ""}</span>
    </>
  );
}

/** Where the browser refuses the clipboard, the link appears in a box to copy by hand. */
export function CopyLink({ url, children = "Copy link", className = "btn" }: { url: string; children?: React.ReactNode; className?: string }) {
  const { copied, copy } = useCopy(url);
  return (
    <>
      <button type="button" onClick={() => void copy()} className={className}>
        <Link2 className="size-4" aria-hidden="true" /> {children}
      </button>
      <span aria-live="polite" data-copy-status className={STATUS}>
        {copied === true ? "Copied" : copied === false ? "Select and copy the link below." : ""}
      </span>
      {copied === false && (
        <input aria-label="Link to copy" readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="field min-w-0 basis-full text-base" />
      )}
    </>
  );
}

/** `text` already ends with its link. A link to X cannot carry the card, so the reader attaches it. */
export function PostToX({ text, className = "btn" }: { text: string; className?: string }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <a href={xIntentUrl(text)} target="_blank" rel="noopener noreferrer" className={className}>
        Post to X<span className="sr-only"> (opens in a new tab)</span>
      </a>
      <span className="text-[13px] text-ink-2">Save the card, then attach it.</span>
    </span>
  );
}
