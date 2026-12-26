const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

export function countryName(code: string | null | undefined): string {
  if (!code) return "Country not listed";
  if (!/^[A-Za-z]{2}$/.test(code)) return code;
  return regionNames.of(code.toUpperCase()) ?? code;
}

/** FDA records arrive in capitals; soften them without touching mixed-case names. */
export function titleCase(s: string): string {
  if (s !== s.toUpperCase()) return s;
  return s
    .toLowerCase()
    .replace(/(^|[\s(/.-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
    .replace(/\b(Usa|Llc|Lp|Ii|Iii|Iv|Uk|Pvt)\b/g, (w) => (w === "Pvt" ? w : w.toUpperCase()));
}

/** Joins a value onto one line, so a name with a line break cannot start a line of its own in a letter. */
export const oneLine = (s: string): string =>
  s.split(/[\n\v\f\r\u0085\u2028\u2029]+/).map((part) => part.trim()).filter(Boolean).join(" ");

/** Some FDA registrations carry no firm name. Fall back to the facility ID rather than a blank. */
export const siteName = (f: { name: string | null; fei: string }): string =>
  titleCase(oneLine(f.name ?? "")) || `Unnamed registrant (FEI ${f.fei})`;

export function place(f: { city: string | null; region?: string | null; country: string }): string {
  return oneLine([f.city && titleCase(f.city), countryName(f.country)].filter(Boolean).join(", "));
}

export const number = (n: number): string => n.toLocaleString("en-US");

export const plural = (n: number, one: string, many = `${one}s`): string => `${number(n)} ${n === 1 ? one : many}`;

/** Whole percent, without rounding a real minority to 0% or a real gap to 100%. */
export function percent(part: number, whole: number): string {
  if (whole === 0) return "0%";
  const p = (part / whole) * 100;
  if (p > 0 && p < 1) return "<1%";
  if (p > 99 && p < 100) return ">99%";
  return `${Math.round(p)}%`;
}

export function date(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
}

/** Today in the reader's own time zone, plus an offset in days, as YYYY-MM-DD. */
export function isoDay(offset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export const usd = (n: number): string =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** Only http(s) links from data files are ever rendered as links. */
export const safeUrl = (url: string | null | undefined): string | null =>
  url && /^https?:\/\//i.test(url) ? url : null;
