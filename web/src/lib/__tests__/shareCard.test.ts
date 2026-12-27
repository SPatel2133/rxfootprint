import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { summarizeCabinet } from "../cabinet";
import { validateDataset } from "../datasets";
import { decodeEveryday, validateEverydayPayload } from "../everyday";
import {
  CARD_HEIGHT, CARD_WIDTH, canvasToDataUrl, downloadCanvasPng, renderCabinetCard, renderDrugCard,
  renderMapTraceCard, truncateText, wrapLines,
} from "../shareCard";
import { bsiScope, isUnconfirmedLink, SITE_FLAG, siteFlags } from "../tiers";
import type { Drug } from "../types";

const factories = validateDataset("factories", JSON.parse(readFileSync("public/data/factories.json", "utf8")));
const drugs = validateDataset("search_index", JSON.parse(readFileSync("public/data/search_index.json", "utf8")));
const everyday = decodeEveryday(validateEverydayPayload(JSON.parse(readFileSync("public/data/everyday.json", "utf8"))), factories);
const byNdc = (ndc: string) => [...drugs, ...everyday].find((d) => d.ndc === ndc)!;
const first = drugs.find((d) => d.spl_status === "not_fetched" && !d.api_site_declared &&
  d.factories.some((f) => !f.unconfirmed_address_match && !f.prose_match_unconfirmed))!;

describe("measured text", () => {
  const measure = (s: string) => Array.from(s).length;
  it("wraps words, splitting overlong tokens and marking omitted lines", () => {
    expect(wrapLines("one two   three", 7, measure)).toEqual(["one two", "three"]);
    expect(wrapLines("ABCDEFGHIJK", 4, measure)).toEqual(["ABCD", "EFGH", "IJK"]);
    expect(wrapLines("one two three four", 7, measure, 2)).toEqual(["one two", "three…"]);
    expect(wrapLines("long", 0, measure)).toEqual([]);
    expect(wrapLines("", 100, measure)).toEqual([]);
    expect(truncateText("😀😀😀", 2, measure)).toBe("😀…");
    expect(truncateText("abc", 0, measure)).toBe("");
    expect(truncateText("abc", 3, measure)).toBe("abc");
  });
  it("keeps every line within its measured bounds, including the ellipsis", () => {
    const width = (s: string) => [...s].reduce((n, c) => n + (c === "W" ? 5 : 2), 0);
    for (let w = 0; w < 80; w++) {
      const lines = wrapLines("WWW a W abcdefghijklmn abc def", w, width, 3);
      expect(lines.length).toBeLessThanOrEqual(3);
      for (const line of lines) expect(width(line)).toBeLessThanOrEqual(w);
    }
  });
});

function mockCanvas() {
  const printed: { value: string; color: string }[] = [];
  const context = {
    font: "", fillStyle: "", textAlign: "left",
    save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(), beginPath: vi.fn(), roundRect: vi.fn(), fill: vi.fn(),
    measureText(value: string) {
      const size = Number(/(\d+)px/.exec(this.font)![1]);
      return { width: Array.from(value).length * size * 0.54 };
    },
    fillText(value: string, x: number, y: number) {
      const width = this.measureText(value).width;
      const left = this.textAlign === "right" ? x - width : x;
      expect(left).toBeGreaterThanOrEqual(0);
      expect(left + width).toBeLessThanOrEqual(CARD_WIDTH);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(CARD_HEIGHT);
      printed.push({ value, color: this.fillStyle });
    },
    fillRect(x: number, y: number, w: number, h: number) {
      expect(w).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(CARD_WIDTH);
      expect(y + h).toBeLessThanOrEqual(CARD_HEIGHT);
    },
  };
  const canvas = { getContext: () => context } as unknown as HTMLCanvasElement;
  const check = () => {
    expect([canvas.width, canvas.height]).toEqual([2400, 1350]);
    const text = printed.map((p) => p.value).join(" ");
    expect(text).toContain("neither pollution nor clean operations");
    expect(text).toContain("rxfootprint.vercel.app");
    return text;
  };
  return { canvas, printed, check };
}

describe("receipt content", () => {
  it("distinguishes unchecked labels, site records, and drug-specific results", () => {
    const { canvas, check, printed } = mockCanvas();
    const drug: Drug = { ...first, generic_name: "Very long ".repeat(100), labeler: "W".repeat(500), is_antibiotic: false };
    renderDrugCard(canvas, { drug, factories: null });
    const text = check();
    for (const phrase of ["Bottle label", "Finished dose", "Active ingredient", "Not checked yet", "Wastewater", "none found", "Site records incomplete"]) expect(text).toContain(phrase);
    expect(printed.some((p) => p.color === "#047857")).toBe(false);
    expect(text).not.toContain("undisclosed");
  });
  it("does not attribute an ingredient-only site to the finished dose", () => {
    const { canvas, check } = mockCanvas();
    const drug: Drug = { ...first, factories: [{ ...first.factories[0]!, product_role_declaration: "api_only_declared" }] };
    renderDrugCard(canvas, { drug, factories });
    expect(check()).toContain("Only ingredient sites linked");
  });
  it("names an Indian order on a line of its own, in neutral ink, and never beside the wastewater answer", () => {
    const { canvas, check, printed } = mockCanvas();
    renderDrugCard(canvas, { drug: byNdc("59651-362"), factories });
    const text = check();
    expect(text).toContain("Ibuprofen");
    expect(text).not.toMatch(/Regulatory flag/i);
    expect(printed.some((p) => /^#(BE123C|E11D48)$/i.test(p.color))).toBe(false);
    const at = (words: string) => printed.findIndex((p) => p.value.includes(words));
    expect(printed[at("Drug-specific data")]!.value).toBe("Drug-specific data: none found in sources checked");
    expect(printed[at("Drug-specific data") + 1]!.value).toBe("No confirmed ECHO, TRI 2025 or E-PRTR record");
    expect(printed[at("Indian pollution-board order")]).toMatchObject({ value: "Indian pollution-board order on file for a linked site (not a wastewater measurement).", color: "#111827" });
    expect(at("Indian pollution-board order")).toBeGreaterThan(at("No confirmed ECHO") + 1);
  });
  it("calls an EPA flag our own threshold, and names the site-wide records it found", () => {
    const drug = [...drugs, ...everyday].find((d) => siteFlags(d, factories).join() === "epa_screening" && d.factories.some((f) => factories[f.fei]?.tri_2025))!;
    const { canvas, check } = mockCanvas();
    renderDrugCard(canvas, { drug, factories });
    const text = check();
    expect(text).toContain("Linked site meets our EPA screening threshold (not an EPA designation).");
    expect(text).toMatch(/Site-wide record found: US EPA ECHO, TRI 2025/);
  });
  it("has room for every note a product can carry", () => {
    for (const drug of [...drugs, ...everyday].filter((d) => siteFlags(d, factories).length + Number(bsiScope(d, factories) === "in_scope") > 1).slice(0, 200)) {
      const { canvas, check } = mockCanvas();
      renderDrugCard(canvas, { drug, factories });
      const text = check();
      for (const flag of siteFlags(drug, factories)) expect(text).toContain(SITE_FLAG[flag].note);
      if (drug.is_antibiotic && bsiScope(drug, factories) === "in_scope" && !drug.factories.some(isUnconfirmedLink)) expect(text).toContain("BSI antibiotic manufacturing certificate");
    }
  });
  it("says when a linked site has no stated role, and when no site is linked", () => {
    const linked = mockCanvas();
    renderDrugCard(linked.canvas, { drug: byNdc("67046-1453"), factories });
    expect(linked.check()).toContain("Linked site (role not stated)");
    const unlinked = mockCanvas();
    renderDrugCard(unlinked.canvas, { drug: byNdc("60505-2579"), factories });
    const text = unlinked.check();
    expect(text).toContain("Maker · Not checked yet");
    expect(text).toContain("No factory on record. We haven’t read the FDA label.");
    expect(text).not.toContain("No factory link");
    const read = mockCanvas();
    renderDrugCard(read.canvas, { drug: { ...byNdc("60505-2579"), spl_status: "no_operations" }, factories });
    expect(read.check()).toContain("Maker · Checked, not named");
  });
  it("marks unconfirmed links and examples on the cabinet card", () => {
    const weak = everyday.find((d) => d.factories.length > 0 && d.factories.every(isUnconfirmedLink))!;
    const items = [weak, byNdc("59651-362"), byNdc("60505-2579")];
    const { canvas, check } = mockCanvas();
    renderCabinetCard(canvas, { summary: summarizeCabinet(items, factories, { examples: new Set(["60505-2579"]) }) });
    const text = check();
    for (const phrase of ["Unconfirmed link", "1 of these links is unconfirmed.", "Includes 1 example listing, not matched to a bottle.", "site-wide records, not for the drug", "0 of 3", "No factory"]) expect(text).toContain(phrase);
    const plain = mockCanvas();
    renderCabinetCard(plain.canvas, { summary: summarizeCabinet([items[1]!], factories) });
    expect(plain.check()).not.toMatch(/unconfirmed|example/i);
  });
  it("counts unconfirmed links on a map trace, and says when it cannot know", () => {
    const sites = Object.values(factories).slice(0, 3);
    const draw = (unconfirmedFeis?: ReadonlySet<string> | null) => {
      const { canvas, check } = mockCanvas();
      renderMapTraceCard(canvas, { query: "Medicine cabinet", factories: sites, unconfirmedFeis });
      return check();
    };
    expect(draw(new Set([sites[0]!.fei]))).toContain("1 of these links is unconfirmed.");
    expect(draw(new Set([sites[0]!.fei]))).toContain("Unconfirmed link");
    expect(draw(new Set())).not.toMatch(/unconfirmed/i);
    expect(draw(null)).toContain("Some of these links may be unconfirmed.");
  });
  it("shows eight selected NDCs and the exact count left out", () => {
    const { canvas, check } = mockCanvas();
    const summary = summarizeCabinet(drugs.slice(0, 12), factories);
    renderCabinetCard(canvas, { summary });
    const text = check();
    for (const d of summary.perItem.slice(0, 8)) expect(text).toContain(d.ndc);
    expect(text).not.toContain(summary.perItem[8]!.ndc);
    for (const phrase of ["+4 more", "Named", "Checked, not named", "Not checked yet"]) expect(text).toContain(phrase);
  });
  it("handles a cabinet with no linked sites", () => {
    const { canvas, check } = mockCanvas();
    renderCabinetCard(canvas, { summary: summarizeCabinet([{ ...first, factories: [] }], null) });
    expect(check()).toContain("No linked sites");
  });
  it("reports precision and deduplicates mapped and unplaced sites", () => {
    const { canvas, check } = mockCanvas();
    const sites = Object.values(factories);
    const area = sites.find((s) => s.geo_precision === "postal_or_city")!;
    const unplaced = sites.find((s) => s.geo_precision === "unlocated")!;
    renderMapTraceCard(canvas, { query: "A long query ".repeat(100), factories: [area, area, unplaced] });
    const text = check();
    expect(text).toContain("1 of 2");
    expect(text).toContain("approximate areas");
    expect(text).toContain("UNMAPPED");
  });
});

describe("local PNG export", () => {
  it("exports a PNG, sanitizes the download, and releases its object URL after the click", async () => {
    const anchor = { download: "", href: "", click: vi.fn() };
    const blob = new Blob(["test"], { type: "image/png" });
    const canvas = {
      toBlob: (cb: BlobCallback) => cb(blob),
      toDataURL: (type: string) => "data:" + type,
    } as unknown as HTMLCanvasElement;
    expect(canvasToDataUrl(canvas)).toBe("data:image/png");
    vi.useFakeTimers();
    vi.stubGlobal("document", { createElement: () => anchor });
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:local");
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    try {
      await downloadCanvasPng(canvas, "../My card?.PNG");
      expect(anchor.download).toBe("My-card.png");
      expect(anchor.href).toBe("blob:local");
      expect(anchor.click).toHaveBeenCalledOnce();
      expect(revoke).not.toHaveBeenCalled();
      vi.runAllTimers();
      expect(revoke).toHaveBeenCalledWith("blob:local");
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
  it("surfaces encoding errors without creating a download", async () => {
    const canvas = { toBlob: (cb: BlobCallback) => cb(null) } as unknown as HTMLCanvasElement;
    await expect(downloadCanvasPng(canvas, "test")).rejects.toThrow("PNG");
  });
});
