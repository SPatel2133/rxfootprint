import { displayStrength } from "./brandTerms";
import { routeText } from "./brands";
import { API_STATUS_LABEL, exampleNote, summarizeCabinet, UNCONFIRMED_TAG, unconfirmedNote, type CabinetSummary } from "./cabinet";
import { siteRole } from "./evidence";
import { countryName, number, oneLine, plural, siteName } from "./format";
import { geoFrom, precisionGroup } from "./map";
import { bsiScope, isUnconfirmedLink, SITE_FLAG } from "./tiers";
import type { Drug, Factory, FactoryMap, SplMap } from "./types";

export const CARD_WIDTH = 2400;
export const CARD_HEIGHT = 1350;

export interface DrugCardInput {
  drug: Drug;
  factories: FactoryMap | null;
  label?: string;
  spl?: SplMap | null;
}

export interface CabinetCardInput {
  summary: CabinetSummary;
}

export interface MapTraceCardInput {
  query: string;
  factories: readonly Factory[];
  title?: string;
  /** Sites whose link nothing confirms. Null where the page was not told, which is not the same as none. */
  unconfirmedFeis?: ReadonlySet<string> | null;
}

export const UNCONFIRMED_UNKNOWN = "Some of these links may be unconfirmed. This trace link does not say which.";

type Measure = (text: string) => number;

export function truncateText(text: string, maxWidth: number, measure: Measure): string {
  if (measure(text) <= maxWidth) return text;
  if (measure("…") > maxWidth) return "";
  const chars = Array.from(text);
  let lo = 0;
  let hi = chars.length;
  while (lo + 1 < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (measure(chars.slice(0, mid).join("") + "…") <= maxWidth) lo = mid;
    else hi = mid;
  }
  return chars.slice(0, lo).join("").trimEnd() + "…";
}

export function wrapLines(text: string, maxWidth: number, measure: Measure, maxLines = Infinity): string[] {
  if (maxLines < 1 || maxWidth <= 0) return [];
  const lines: string[] = [];
  let line = "";
  for (const word of text.trim().split(/\s+/)) {
    const next = line ? line + " " + word : word;
    if (measure(next) <= maxWidth) {
      line = next;
      continue;
    }
    if (lines.length + 1 >= maxLines) return [...lines, truncateText(next, maxWidth, measure)];
    if (line) lines.push(line);
    line = "";
    for (const char of word) {
      if (measure(line + char) > maxWidth) {
        if (!line || lines.length + 1 >= maxLines) return [...lines, truncateText(line + char, maxWidth, measure)].filter(Boolean);
        lines.push(line);
        line = "";
      }
      line += char;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const COAL = "#101113", IVORY = "#F3EFE6", ASH = "#A8A298", VERMILION = "#DC5135";
const PAPER = "#F6F3EC", PARCHMENT = "#EDE8DD", RULE = "#D5CEC1";
const INK = "#141311", NOTE_INK = "#111827", MUTED = "#544F46";
const SERIF = '"Iowan Old Style", Georgia, serif';
const SANS = '"Libre Franklin Variable", "Libre Franklin", system-ui, sans-serif';
const MONO = '"IBM Plex Mono", ui-monospace, monospace';
const LEFT = 120, WIDTH = CARD_WIDTH - LEFT * 2;

function receipt(canvas: HTMLCanvasElement, section: string, title: string) {
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D is unavailable.");
  const measure = (s: string) => ctx.measureText(s).width;
  const rect = (x: number, y: number, width: number, height: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width, height);
  };
  const block = (x: number, y: number, width: number, height: number, color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 2);
    ctx.fill();
  };
  const panel = (x: number, y: number, width: number, height: number) => {
    block(x, y, width, height, RULE);
    rect(x + 2, y + 2, width - 4, height - 4, PARCHMENT);
  };
  const text = (s: string, x: number, y: number, width: number, size: number, weight = 500, color = INK, family = SANS) => {
    ctx.font = `${weight} ${size}px ${family}`;
    ctx.fillStyle = color;
    const visible = truncateText(oneLine(s), width, measure);
    ctx.fillText(visible, x, y);
    return measure(visible);
  };
  const detail = (s: string, y: number, color: string) => {
    ctx.font = `500 35px ${SANS}`;
    const lines = wrapLines(s, 1470, measure, 2);
    lines.forEach((line, i) => text(line, 810, y + (lines.length === 1 ? 83 : 67 + i * 44), 1470, 35, 500, color));
  };
  const label = (s: string, x: number, y: number, width: number, color = MUTED) => text(s.toUpperCase(), x, y, width, 32, 500, color, MONO);
  const divider = (y: number) => rect(LEFT, y, WIDTH, 2, RULE);
  /** Three blocks of 704 with gaps of 24. The first is the anchor. */
  const stat = (value: string, what: string, i: 0 | 1 | 2) => {
    const x = LEFT + i * 728, anchor = i === 0;
    if (anchor) block(x, 332, 704, 212, COAL);
    else panel(x, 332, 704, 212);
    const width = text(value, x + 36, 436, 632, 104, 400, anchor ? IVORY : INK, SERIF);
    if (anchor) rect(x + 36, 462, width, 6, VERMILION);
    text(what, x + 36, 516, 632, 32, 500, anchor ? ASH : MUTED);
  };

  rect(0, 0, CARD_WIDTH, CARD_HEIGHT, PAPER);
  rect(0, 0, CARD_WIDTH, 174, COAL);
  rect(0, 174, CARD_WIDTH, 6, VERMILION);
  ctx.save();
  ctx.translate(155, 88);
  ctx.rotate(-Math.PI / 4);
  ctx.fillStyle = IVORY;
  ctx.beginPath();
  ctx.roundRect(-40, -18, 80, 36, 18);
  ctx.fill();
  ctx.fillStyle = COAL;
  ctx.beginPath();
  ctx.roundRect(-34, -12, 34, 24, [12, 0, 0, 12]);
  ctx.fill();
  ctx.restore();
  text("RXFOOTPRINT", 217, 107, 800, 54, 500, IVORY, MONO);
  ctx.textAlign = "right";
  label(section, LEFT + WIDTH, 100, 1100, ASH);
  ctx.textAlign = "left";
  text(title, LEFT, 288, WIDTH, 88, 400, INK, SERIF);
  rect(0, 1146, CARD_WIDTH, 204, PARCHMENT);
  rect(0, 1146, CARD_WIDTH, 2, INK);
  text("Gaps prove neither pollution nor clean operations.", LEFT, 1235, 1500, 38, 600);
  text("Don’t stop or switch a medicine based on this record.", LEFT, 1288, 1500, 36, 500, MUTED);
  ctx.textAlign = "right";
  text("rxfootprint.vercel.app", LEFT + WIDTH, 1262, 650, 42, 500, INK, MONO);
  ctx.textAlign = "left";
  return { rect, panel, text, label, divider, stat, detail };
}

/** One line under the drawing. Site records keep neutral ink here, away from the drug's own answers. */
const NOTE_SIZE = 31;

const RECORD_NAMES = [["epa_echo", "US EPA ECHO"], ["tri_2025", "TRI 2025"], ["eprtr_archive", "E-PRTR archive"]] as const;

export function renderDrugCard(canvas: HTMLCanvasElement, { drug, factories, label, spl }: DrugCardInput): void {
  const summary = summarizeCabinet([drug], factories, { queries: { [drug.ndc]: label } });
  const item = summary.perItem[0]!;
  const { text, rect, panel, divider, detail } = receipt(canvas, `Product trace   /   NDC ${item.ndc}`, item.title);
  panel(LEFT, 337, 660, 705);
  rect(LEFT, 337, WIDTH, 2, INK);
  const step = (n: number, heading: string, answer: string, note: string) => {
    const y = 400 + (n - 1) * 182;
    if (n > 1) divider(y - 63);
    text("0" + n, 152, y + 41, 90, 42, 500, MUTED, MONO);
    text(heading, 256, y + 41, 500, 44, 600);
    // A long dosage form takes a smaller size, so the route after it is never cut off.
    text(answer, 810, y + 12, 1470, answer.length > 56 ? 38 : 51, 600);
    detail(note, y - 6, MUTED);
  };
  const dosage = [displayStrength(drug.strength) || "strength not listed", drug.dosage_form?.toLowerCase() || "form not listed", routeText(drug.route)];
  step(1, "Bottle label", dosage.join(" · "), [`Labeler: ${oneLine(drug.labeler) || "not listed"}`, item.brandNote].filter(Boolean).join("  /  "));

  const links = (item.siteCount ? drug.factories : []).map((link) => ({ link, role: siteRole(drug, link, spl), weak: isUnconfirmedLink(link) }));
  const weak = links.some((entry) => entry.weak);
  const dose = links.find((entry) => entry.role.makesFdf && !entry.weak);
  const first = dose ?? links.find((entry) => !entry.role.makesApi && !entry.weak) ?? links.find((entry) => !entry.role.makesApi);
  const site = first && (factories?.[first.link.fei] ?? first.link);
  const country = site?.country ? countryName(site.country) : "Country unknown";
  const level = first && factories?.[first.link.fei]?.geo_precision;
  const precision = level === "postal_or_city" ? "Area only" : level === "street" || level === "facility_reported" ? "Facility or street" : "Location precision unknown";
  const location = site ? `${country} · ${siteName(site)}` : "Only ingredient sites linked";
  const noRole = first && !first.weak && first.role.basis === "none";
  step(2, "Finished dose",
    dose ? location : noRole ? "Linked site (role not stated)" : links.length ? "Dose site unconfirmed" : "No factory on record",
    links.length ? [
      !dose && location,
      plural(item.siteCount, "linked site"),
      item.unconfirmedOnly ? UNCONFIRMED_TAG : weak ? "Includes unconfirmed links" : precision,
      dose && `${dose.role.basis === "source_label" ? "Source label" : "FDA label"} · Lot unknown`,
    ].filter(Boolean).join(" · ") : "No public source we hold ties this product to a registered site.");

  const maker = links.find((entry) => entry.role.makesApi && !entry.weak)?.link;
  const status = maker ? "named" : item.makerStatus;
  const labelNote = {
    named: maker ? `Public record · ${siteName(factories?.[maker.fei] ?? maker)}` : "A public record names a maker for this listing.",
    checkedNotNamed: "We read the FDA label and found no ingredient maker.",
    notCheckedYet: links.length ? "We haven’t read the FDA label. It may name a maker." : "We haven’t read the FDA label.",
  }[status];
  step(3, "Active ingredient", `Maker · ${API_STATUS_LABEL[status]}`, links.length ? labelNote : `No factory on record. ${labelNote}`);

  // Only records that a confirmed link carries, and only those about releases from a whole site.
  const sites = links.filter((entry) => !entry.weak).map((entry) => factories?.[entry.link.fei]);
  const records = RECORD_NAMES.filter(([key]) => sites.some((f) => f?.[key])).map(([, name]) => name);
  step(4, "Wastewater", "Drug-specific data: none found in sources checked",
    records.length ? `Site-wide record found: ${records.join(", ")}` : !summary.siteRecordsComplete ? "Site records incomplete" : "No confirmed ECHO, TRI 2025 or E-PRTR record");

  const notes = item.flags.map((flag) => SITE_FLAG[flag].note);
  if (drug.is_antibiotic && !weak && bsiScope(drug, factories) === "in_scope") notes.push("BSI antibiotic manufacturing certificate covers this product at a linked site.");
  if (notes.length === 0) return;
  divider(1042);
  rect(LEFT, 1058, 4, 72, NOTE_INK);
  text("Linked site", 256, 1092, 500, NOTE_SIZE, 600);
  notes.slice(0, 2).forEach((note, i) => text(note, 810, 1092 + 38 * i, 1470, NOTE_SIZE, 500, NOTE_INK));
}

export function renderCabinetCard(canvas: HTMLCanvasElement, { summary: s }: CabinetCardInput): void {
  const { text, rect, panel, label, stat } = receipt(canvas, "Medicine cabinet   /   US listings", "My medicine cabinet");
  stat(`${s.linkedItems} of ${s.totalItems}`, "products linked to factories", 0);
  stat(number(s.uniqueFeis.length), "distinct linked sites", 1);
  stat(s.siteRecordsComplete ? `${s.siteRecordsCount} of ${s.totalItems}` : "Partial", "site-wide records, not for the drug", 2);
  panel(1354, 568, 926, 554);
  rect(1390, 644, 854, 2, INK);
  rect(LEFT, 644, 1150, 2, INK);
  label("Sites by country", LEFT, 626, 1100);
  label(`Products  /  ${s.unlinkedItems} unlinked`, 1390, 626, 854);
  const countries = s.countries.slice(0, 4).map(({ country, siteCount }) => ({ country, siteCount }));
  if (s.countries.length > 4) {
    countries[3] = { country: "Other locations", siteCount: s.countries.slice(3).reduce((n, row) => n + row.siteCount, 0) };
  }
  const scale = Math.max(1, ...countries.map((c) => c.siteCount));
  countries.forEach(({ country, siteCount }, i) => {
    const y = 686 + 52 * i;
    text(country, LEFT, y, 450, 38, 620);
    rect(603, y - 29, 550, 29, RULE);
    rect(603, y - 29, 550 * siteCount / scale, 29, INK);
    text(number(siteCount), 1182, y, 140, 37, 500, INK, MONO);
  });
  if (!countries.length) text("No linked sites", LEFT, 697, 960, 42, 600, MUTED);
  label(`Active ingredient maker  /  ${s.linkedItems} linked`, LEFT, 904, 1200);
  const segments = [
    [s.api.named, "Named", INK],
    [s.api.checkedNotNamed, "Checked, not named", MUTED],
    [s.api.notCheckedYet, "Not checked yet", ASH],
  ] as const;
  rect(LEFT, 926, 1150, 30, RULE);
  let x = LEFT;
  for (const [count, , color] of segments) {
    const width = 1150 * count / (s.linkedItems || 1);
    rect(x, 926, width, 30, color);
    x += width;
  }
  segments.forEach(([count, name, color], i) => {
    const start = [LEFT, 355, 870][i]!;
    rect(start, 981, 25, 25, color);
    text(`${count} ${name}`, start + 39, 1006, [185, 465, 425][i]!, 35, 600);
  });
  const notes = [
    "Drug-specific wastewater data: none found in sources checked.",
    s.unconfirmedItems > 0 && unconfirmedNote(s.unconfirmedItems),
    s.exampleCount > 0 && exampleNote(s.exampleCount),
  ].filter((note) => note !== false);
  notes.forEach((note, i) => text(note, LEFT, 1052 + i * 39, 1190, NOTE_SIZE, i ? 650 : 500, i ? INK : MUTED));
  s.perItem.slice(0, 8).forEach((d, i) => {
    const y = 688 + i * 53;
    if (i > 0) rect(1390, y - 40, 854, 2, RULE);
    const tag = d.unconfirmedOnly ? UNCONFIRMED_TAG : d.apiStatus === "unlinked" ? "No factory" : null;
    text(d.title, 1390, y, tag ? 392 : 654, 36, 600);
    if (tag) text(tag, 1798, y, 253, 26, 600, MUTED);
    text(d.ndc, 2064, y, 180, 28, 500, MUTED, MONO);
  });
  if (s.totalItems > 8) text(`+${s.totalItems - 8} more`, 1390, 1106, 700, 34, 600, INK);
}

export function renderMapTraceCard(canvas: HTMLCanvasElement, { query, factories, title, unconfirmedFeis }: MapTraceCardInput): void {
  const sites = [...new Map(factories.map((f) => [f.fei, f])).values()];
  const geo = geoFrom(sites);
  const { text, label, rect, stat } = receipt(canvas, title && query ? `Map trace   /   ${query}` : "Factory map", title || query || "Factory locations");
  stat(`${number(geo.mapped_count)} of ${number(sites.length)}`, "sites mapped", 0);
  stat(number(geo.by_precision.facility_reported + geo.by_precision.street), "at facility or street level", 1);
  stat(number(geo.by_precision.postal_or_city), "at postal or city level", 2);
  const groups = new Map<string, { exact: number; area: number; unlocated: number; total: number; unconfirmed: number }>();
  for (const site of sites) {
    const name = site.country ? countryName(site.country) : "Country unknown";
    const counts = groups.get(name) ?? { exact: 0, area: 0, unlocated: 0, total: 0, unconfirmed: 0 };
    counts[precisionGroup(site)]++;
    counts.total++;
    if (unconfirmedFeis?.has(site.fei)) counts.unconfirmed++;
    groups.set(name, counts);
  }
  const rows = [...groups].sort(([a, x], [b, y]) => y.total - x.total || a.localeCompare(b));
  const columns = [LEFT, 855, 1270, 1680, 2090];
  ["Country", "Facility/street", "Postal/city", "Unmapped", "Total"].forEach((s, i) => label(s, columns[i]!, 633, i ? 380 : 660));
  rect(LEFT, 653, WIDTH, 2, INK);
  rows.slice(0, 5).forEach(([name, counts], i) => {
    const y = 706 + 72 * i;
    const width = text(name, LEFT, y, counts.unconfirmed ? 350 : 680, 44, 670);
    if (counts.unconfirmed) text(counts.unconfirmed === 1 ? UNCONFIRMED_TAG : `${counts.unconfirmed} unconfirmed links`, LEFT + width + 24, y, 340, 28, 600, MUTED);
    [counts.exact, counts.area, counts.unlocated, counts.total].forEach((n, j) => {
      text(number(n), columns[j + 1]!, y, 185, 44, 500, j === 3 ? INK : MUTED, MONO);
    });
    rect(LEFT, y + 22, WIDTH, 2, RULE);
  });
  const unconfirmed = rows.reduce((n, [, counts]) => n + counts.unconfirmed, 0);
  const trust = unconfirmedFeis === null ? UNCONFIRMED_UNKNOWN : unconfirmed > 0 ? unconfirmedNote(unconfirmed) : null;
  if (trust) text(trust, LEFT, 1071, WIDTH, 36, 650);
  const note = rows.length > 5 ? `Top 5 of ${number(rows.length)} locations. ` : "";
  text(note + "Postal and city points show approximate areas. No point identifies a specific lot.", LEFT, 1118, WIDTH, 36, 500, MUTED);
}

/** Draws a card once its fonts are here. A canvas does not wait for a font, and would draw in another one. */
export async function drawCard(draw: (canvas: HTMLCanvasElement) => void): Promise<HTMLCanvasElement> {
  await Promise.allSettled([`400 88px ${SERIF}`, `500 40px ${SANS}`, `500 40px ${MONO}`].map((font) => document.fonts.load(font)));
  const canvas = document.createElement("canvas");
  draw(canvas);
  return canvas;
}

export const canvasToDataUrl = (canvas: HTMLCanvasElement): string => canvas.toDataURL("image/png");

export async function canvasToFile(canvas: HTMLCanvasElement, filename: string): Promise<File> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((png) => png ? resolve(png) : reject(new Error("Could not encode PNG.")), "image/png");
  });
  const name = filename.replace(/\.png$/i, "").replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 96).replace(/^-+|-+$/g, "");
  return new File([blob], `${name || "rxfootprint"}.png`, { type: "image/png" });
}

export async function downloadCanvasPng(canvas: HTMLCanvasElement, filename: string): Promise<void> {
  const file = await canvasToFile(canvas, filename);
  const link = document.createElement("a");
  link.download = file.name;
  const url = URL.createObjectURL(file);
  try {
    link.href = url;
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
