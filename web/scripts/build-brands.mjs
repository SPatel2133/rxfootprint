// Regenerates src/lib/brandFormulations.ts: the exact formulations each name in BRANDS is or was sold in.
// Sources: FDA Orange Book and openFDA NDC Directory, as cached by the pipeline. No network.
// Run with `node scripts/build-brands.mjs` from web/. Output is committed.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const load = createJiti(import.meta.url, { fsCache: false });
const { BRANDS, FULL_INGREDIENTS } = await load.import("../src/lib/brands.ts");
const { baseTokens, byBase, formAgrees, formKind, hasQualifier, printedAmounts, routeSet, sameStrength, sameWords, strengthList, substanceTokens } = await load.import("../src/lib/brandTerms.ts");
const unzip = (zip, name) => execFileSync("unzip", ["-p", at(`../../pipeline/.cache/${zip}`), name], { maxBuffer: 2 ** 30, encoding: "latin1" });

/** Names of a release or a line that belong to the brand name itself. Everything else after the first word is packaging. */
const VARIANT = /\b(XR|XL|SR|ER|CR|LA|CD|ODT|SENSIMIST|SPRINKLES?)\b/i;
const rows = [];

// Orange Book strengths: "325MG;5MG", "100MG/5ML". One given as a base ("EQ 10MG BASE"), per spray, per vial or per day is left out, not converted.
const obStrength = (s) => s.split(";").map((p) => {
  const m = /^\s*([\d.,]+)\s*(MG|GM|MCG)(?:\s*\/\s*([\d.]*)\s*ML)?\s*$/i.exec(p);
  return m ? `${m[1].replaceAll(",", "")} ${m[2].toLowerCase().replace("gm", "g")}${/\//.test(p) ? `/${m[3] || 1}mL` : ""}` : "?";
});

/** Ingredients in one order, each with its own strength, so 5 mg of one never passes for 5 mg of the other. */
const recipe = (names, strengths) => {
  const parts = strengths.length === names.length ? strengthList(strengths.join(" + ")) : null;
  const all = names.map((n, i) => ({ t: substanceTokens(n), s: parts?.[i] })).filter((x) => x.t.length > 0).sort((a, b) => byBase(a.t, b.t));
  return { substance: all.map((x) => x.t.join(" ")).join("+"), strength: parts ? all.map((x) => x.s).join("+") : null };
};

const firstWord = (trade) => trade.toLowerCase().split(/[\s\-'/,(]+/)[0];
/** Orange Book entries that carry a brand name, by brand and application. They decide whether a formulation is still in use. */
const ownEntries = new Map();
/** Dry-powder devices, whose NDC form can read "INHALANT". */
const POWDER_DEVICE = /DIGIHALER|RESPICLICK|DISKUS|ELLIPTA|HANDIHALER|FLEXHALER|INHALATION POWDER/i;
/** Firms that repack or resell what others make. Their listing can outlive the brand, so it proves nothing about it. */
const REPACKS = /repack|packag|a-s medication|bryant ranch|direct_?\s?rx|proficient rx|nucare|henry schein|medical purchasing|cardinal health|lil'? drug|quality care|pd-rx|preferred pharm|asclemed|enovachem|r j general|morning star|jones healthcare|savings distributors|select consumer|atlantic biological|propharma|general injectables|hf acquisition|healthfirst|northwind|unit dose|mckesson|major pharm|rebel distrib|st\.? mary|lake erie|aidarex|blenheim|aphena|carilion|physicians total|safecor|advanced rx|marlex|chateau|navajo|dispensing|denton|altura|clinical solutions|readymeds|liberty pharm|med-health|medvantx|stat rx|keltman|contract pharm|legacy pharm|american health|avkare|avpak|golden state|precision dose|a\.?q pharm/i;
const OUTSIDE_ORANGE_BOOK = new Map();

const [head, ...lines] = unzip("orange.zip", "products.txt").split(/\r?\n/).filter(Boolean).map((l) => l.split("~"));
const everySubstance = new Set();
for (const l of lines) {
  const r = Object.fromEntries(head.map((h, i) => [h, l[i] ?? ""]));
  for (const n of r.Ingredient.split(";")) everySubstance.add(substanceTokens(n).join(" "));
  const [form, route] = r["DF;Route"].split(";");
  const known = recipe(r.Ingredient.split(";"), obStrength(r.Strength.replace(/\*\*.*$/, "")));
  const live = r.Type !== "DISCN";
  const names = r.Ingredient.split(";");
  const printed = r.Strength.replace(/\*\*.*$/, "").split(";").map(printedAmounts);
  /** Every way the entry prints its strength, in the order of its substances. Empty when one part cannot be read. */
  const amounts = printed.length !== names.length || printed.some((p) => p.length === 0) ? []
    : names.length === 1 ? printed[0].map((p) => [p])
      : [names.map((n, i) => ({ t: substanceTokens(n), s: printed[i][0] })).sort((a, b) => byBase(a.t, b.t)).map((x) => x.s)];
  const id = `${firstWord(r.Trade_Name)}|${r.Appl_No}`;
  ownEntries.set(id, [...(ownEntries.get(id) ?? []), { live, substance: known.substance, amounts, kind: formKind(form, routeSet(route)) }]);
  // "EQ 10MG BASE" is never converted. It is kept as written, and only a listing with the very same Orange Book entry can match it.
  const strength = known.strength ?? `=${r.Strength.replace(/\*\*.*$/, "").replace(/\s+/g, "").toUpperCase()}`;
  // "INJECTION" does not say into what, so it supports no association by route.
  rows.push({ trade: r.Trade_Name, substance: known.substance, strength, form, route, codes: r.TE_Code.split(",").filter((c) => /\d$/.test(c)), active: live && route !== "INJECTION" });
}

/**
 * Whether an NDC listing shows that a brand is in use. The Orange Book decides
 * wherever it knows the brand's application, so a repackager's old stock never
 * revives a withdrawn brand. It leaves out biologics and OTC monograph drugs, and
 * for those the listing has to come from a firm that does not repack.
 */
function inUse(r, substance, strength, kind) {
  const [, type, number] = /^(NDA|ANDA|BLA)0*(\d+)$/.exec(r.application_number ?? "") ?? [];
  const brand = firstWord(r.brand_name);
  if (type === "NDA" || type === "ANDA") {
    const base = (x) => x.split(/[+ ]/).filter((t) => baseTokens([t, "x"]).includes(t)).sort().join(" ");
    const own = (ownEntries.get(`${brand}|${number.padStart(6, "0")}`) ?? []).filter((e) => e.kind === kind && base(e.substance) === base(substance));
    if (!own.some((e) => e.live)) return false;
    // A strength that is withdrawn while others stay is withdrawn, also where the Orange Book prints it as "EQ 4MG BASE".
    const have = strength?.split("+") ?? null;
    const same = (e) => have !== null && e.amounts.some((a) => a.length === have.length && a.every((x, i) => sameStrength(x, have[i], kind)));
    if (own.some((e) => e.live && same(e))) return true;
    // No entry in use has this strength. That settles it, unless one of them prints a strength we cannot read.
    return !own.some((e) => !e.live && same(e)) && own.some((e) => e.live && e.amounts.length === 0);
  }
  if (type !== "BLA" && r.marketing_category !== "OTC MONOGRAPH DRUG") return false;
  if (REPACKS.test(r.labeler_name ?? "")) return false;
  if (brand in BRANDS) OUTSIDE_ORANGE_BOOK.set(`${brand}: ${r.labeler_name}`, (OUTSIDE_ORANGE_BOOK.get(`${brand}: ${r.labeler_name}`) ?? 0) + 1);
  return true;
}

for (const r of JSON.parse(Buffer.from(unzip("ndc.zip", "drug-ndc-0001-of-0001.json"), "latin1").toString("utf8")).results) {
  const actives = r.active_ingredients ?? [];
  if (actives.length === 0) continue;
  for (const a of actives) everySubstance.add(substanceTokens(a.name).join(" "));
  if (!r.brand_name) continue;
  const known = recipe(actives.map((a) => a.name), actives.map((a) => a.strength ?? "?"));
  const route = (r.route ?? []).join(", ");
  const form = POWDER_DEVICE.test(r.brand_name) ? "POWDER, METERED" : r.dosage_form;
  rows.push({ trade: r.brand_name, ...known, form, route, active: inUse(r, known.substance, known.strength, formKind(form, routeSet(route))) });
}
/** Base substances that FDA also lists with a salt, ester or hydrate. A name without one is then ambiguous. */
const salted = new Set([...everySubstance].map((s) => s.split(" ")).filter(hasQualifier).map((t) => baseTokens(t).join(" ")));

const out = {};
for (const [brand, listed] of Object.entries(BRANDS)) {
  const want = FULL_INGREDIENTS[brand] ?? listed;
  const found = new Map();
  for (const r of rows) {
    if (firstWord(r.trade) !== brand) continue;
    const tokens = r.substance.split(/[+ ]/);
    if (!sameWords(baseTokens(tokens), want)) continue;
    const routes = routeSet(r.route);
    const kind = formKind(r.form, routes);
    if (!kind || routes.size === 0) continue;
    // FDA's own listing of Wellbutrin SR says "TABLET, FILM COATED". A name and a form that disagree describe nothing we can match.
    if (!formAgrees(r.trade, kind)) continue;
    const variant = (VARIANT.exec(r.trade.replaceAll("-", " "))?.[1] ?? "").toUpperCase().replace("SENSIMIST", "Sensimist").replace(/SPRINKLES?/, "Sprinkles");
    const key = [variant, r.substance, kind].join("|");
    const f = found.get(key) ?? { variant, substance: r.substance, kind, routes: new Set(), strengths: new Set(), codes: new Set(), active: false };
    // A withdrawn formulation adds nothing to one that is still listed.
    if (f.active && !r.active) { found.set(key, f); continue; }
    if (r.active && !f.active) { f.routes.clear(); f.strengths.clear(); f.codes.clear(); }
    f.active ||= r.active;
    for (const x of routes) f.routes.add(x);
    // Only a formulation in use can support a hint, so only its strengths are needed.
    if (r.strength && r.active) f.strengths.add(r.strength);
    if (r.active) for (const c of r.codes ?? []) f.codes.add(c);
    found.set(key, f);
  }
  if (found.size > 0) out[brand] = [...found.values()].map((f) => [
    f.variant, f.substance, [...f.routes].sort().join(","), f.kind, [...f.strengths].sort().join(" "),
    (f.active ? "" : "d") + (f.substance.split("+").some((x) => !hasQualifier(x.split(" ")) && salted.has(x)) ? "a" : ""), [...f.codes].sort().join(" "),
  ]).sort((a, b) => (a.join() < b.join() ? -1 : 1));
}
const missing = Object.keys(BRANDS).filter((b) => !out[b]);
const text = `// Generated by scripts/build-brands.mjs from FDA's Orange Book and NDC Directory. Do not edit by hand.
/**
 * [line name, substances with their salt or ester, routes, form, strengths, flags, numbered equivalence codes] for each brand.
 * Flags: "d" = no FDA entry in use supports it (discontinued, or a route given only as "injection"), "a" = FDA also lists this substance as a
 * salt, ester or hydrate, so a listing that names none is ambiguous.
 * Strengths keep the denominator that FDA wrote. In a combination they follow the order of the substances.
 * One that starts with "=" is an Orange Book strength as printed, such as "EQ 10MG BASE", which we do not convert.
 * Numbered codes (AB1, AB2) are how FDA keeps designs of one substance apart.
 */
export type BrandFormulation = readonly [line: string, substance: string, routes: string, kind: string, strengths: string, flags: string, codes: string];
export const BRAND_FORMULATIONS: Record<string, readonly BrandFormulation[]> = {
${Object.entries(out).map(([b, fs]) => `  ${b}: ${JSON.stringify(fs)},`).join("\n")}
};
`;
writeFileSync(at("../src/lib/brandFormulations.ts"), text);
console.log(`brandFormulations.ts ${(text.length / 1024).toFixed(0)} kB, ${Object.keys(out).length} brands. No FDA formulation found for: ${missing.join(", ") || "none"}`);
console.log(`In use on an NDC listing alone, to review by eye:\n  ${[...OUTSIDE_ORANGE_BOOK].map(([k, n]) => `${k} (${n})`).sort().join("\n  ")}`);
