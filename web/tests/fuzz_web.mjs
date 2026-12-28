// Run from the repository root with node web/tests/fuzz_web.mjs 42.
// jiti is already locked by the web project. No dev server or network required.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

if (process.argv.length !== 3 || !/^[+-]?\d+$/.test(process.argv[2])) {
  console.error("Usage: node web/tests/fuzz_web.mjs <integer seed>");
  process.exit(2);
}
const seed = process.argv[2];
let state = Number(BigInt.asUintN(32, BigInt(seed)));
function int(n) {
  state = (Math.imul(1664525, state) + 1013904223) >>> 0;
  return Math.floor(state * n / 2 ** 32);
}
const pick = (xs) => xs[int(xs.length)];
const digits = (n) => Array.from({ length: n }, () => int(10)).join("");
const loader = createJiti(import.meta.url, {
  fsCache: false, jsx: { runtime: "automatic" }, alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) },
});
const lib = (name) => loader.import(`../src/lib/${name}.ts`);
const { CsvError, parseCsv, toCsv } = await lib("csv");
const { ndcKeys, isNdc } = await lib("ndc");
const { buildNameIndex, matchName } = await lib("drugNames");
const { blankRecord, DOMAINS, RegisterError, parseRegister, registerCsv, registerJson,
  mergeRegister, recordFor, followUpRequest } = await lib("register");
const { disclosureLetter, openQuestionSuppliers, letterOpenings } = await lib("letter");
const { buildExecutiveBrief } = await lib("brief");
const { auditFormulary, parseFormulary, summarise } = await lib("formulary");
const { indexesFor } = await lib("indexes");
const { drug, site } = await lib("__tests__/fixtures");
const { validateDataset } = await lib("datasets");
const { validateEverydayPayload } = await lib("everyday");
const { everydayContextFor } = await lib("everydayContext");
const { findAlternatives } = await lib("alternatives");
const { evidenceMatrix, evidenceVerdict } = await lib("evidence");
const { circleRing, discRing, drawnSites, geoFrom, groupByPoint, kmBetween, mapHref, parseMapLink, pickFrom,
  placedAt, pointOf, precisionText, regionLabel, searchSites, searchView, sharedWith, uncertaintyKm, uniqueFeis,
  viewFor, zoomCaps, greatCircleArc, feisHref, parseFeisLink, parseFeisParam, MAX_MAP_FEIS, parseTracePlace, regionTraceHref } = await lib("map");
const { ATLAS_GROUPS, communitiesByFei, countryCountOf, groupOf, inFilter, linkedPlacesForFeis, regionFeis, resolveTracePlace, unifyAtlasRegions } = await lib("communities");
const { cabinetPath, cabinetTweetText, drugTweetText, MAX_CABINET_ITEMS, parseCabinetParam, readCabinetLink, serializeCabinetParam, summarizeCabinet, xIntentUrl } = await lib("cabinet");
const { buildSearch, searchDrugs, suggestQueries } = await lib("search");
const { canadaIndex, searchCanada } = await lib("canada/search");
const { DRUGS: canadianDrugs } = await lib("__tests__/canadaFixtures");
const { BRAND_DISPLAY, brandBreakdown, brandHint, brandMatchRelation, brandMatchTag, BRANDS, brandSummary, commonBrandNames, matchedBrandQuery } = await lib("brands");
const { formAgrees, formKind, routeSet, sameStrength, strengthPart } = await lib("brandTerms");
const { BRAND_FORMULATIONS } = await lib("brandFormulations");
const { conditionCategory, pharmacyIn } = await lib("searchHelp");
const { unitName } = await lib("contract");
const { SiteInspector } = await loader.import("../src/components/map/SiteInspector.tsx");
const today = "2026-12-25";
const options = { date: today, organization: "Pharmacy", contact: "Buyer", replyBy: "2027-01-20" };
const counts = {}, failures = {};
function run(group, input, test) {
  counts[group] = (counts[group] ?? 0) + 1;
  try {
    test(input);
  } catch (error) {
    failures[group] = (failures[group] ?? 0) + 1;
    console.log(JSON.stringify({ seed, group, trial: counts[group], input, error: String(error) },
      (_, v) => typeof v === "number" && !Number.isFinite(v) ? String(v) : v));
  }
}

// Independent reader for the writer's output. Also simulate a reader that ignores
// CSV quotes when it splits on semicolons, tabs or record separators.
function cells(text, sep) {
  const result = [];
  let quoted = false, cell = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted && c === '"' && text[i + 1] === '"') {
      cell += '"';
      i++;
    } else if (c === '"' && (quoted || !cell)) quoted = !quoted;
    else if (!quoted && (c === sep || c === "\r" || c === "\n")) {
      result.push(cell);
      cell = "";
    } else cell += c;
  }
  if (sep === ",") assert.equal(quoted, false);
  result.push(cell);
  return result;
}

function guarded(text) {
  for (const cell of [...cells(text, ","), ...cells(text, ";"), ...text.split(/[;\t\r\n]/)]) {
    assert.doesNotMatch(cell, /^[\s"]*[=+@＝＋＠－-]/u);
  }
}
const attacks = ["=1+1", "+1", "-1", "@SUM(A1)", "\t", "\r", ";=1+1", "\t+cmd", "   =3", "＝x",
  'a;"=1"', "x\r+2", "α\n -3", "  ; \t@a", "x;=1;+2", '";@a', "\uFEFF=1", "x\0;=1"];

function exportCsv(value) {
  const text = toCsv([["left", value, "right"]]);
  guarded(text);
  assert.doesNotMatch(cells(text, ",")[1], /^[\t\r\n]/);
  const rows = parseCsv(text, ",");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].length, 3);
  assert.equal(rows[0][0], "left");
  assert.equal(rows[0][2], "right");
  // Guard apostrophes may be inserted, but the original text cannot be dropped.
  assert.equal(rows[0][1].replaceAll("'", "").trim(), value.replaceAll("'", "").trim());
}

function readCsv({ text, expected, broken }) {
  if (broken) return assert.throws(() => parseCsv(text), CsvError);
  try {
    assert.deepEqual(parseCsv(text), expected);
  } catch (e) {
    // Explicit refusal of legacy CR-only files is safe. Merging records is not.
    if (!(e instanceof CsvError && text.includes("\r") && !text.includes("\n"))) throw e;
  }
}

const shapes = [[4, 4], [5, 3], [5, 4], [4, 4, 2], [5, 3, 2], [5, 4, 1], [5, 4, 2]];
function ndc(input) {
  const expected = new Set();
  const raw = input.replaceAll("-", "");
  if (/^[0-9]+$/.test(raw)) {
    for (const shape of shapes) {
      const [l, p] = shape;
      if (shape.reduce((a, b) => a + b, 0) !== raw.length) continue;
      if (input.includes("-") && input.split("-").map((s) => s.length).join() !== shape.join()) continue;
      expected.add(raw.slice(0, l).padStart(5, "0") + "-" + raw.slice(l, l + p).padStart(4, "0"));
    }
  }
  const keys = ndcKeys(input);
  assert.equal(keys.length, expected.size);
  assert.deepEqual(new Set(keys), expected);
  assert.equal(isNdc(input), expected.size > 0);
  if (expected.size > 1) {
    const drugs = [...expected].map((key) => drug({ ndc: key, best_tier: "undisclosed" }));
    const [row] = auditFormulary([{ line: 1, ndc: input, name: null, units: null }], indexesFor(drugs));
    assert.equal(row.match, "none", "ambiguous NDC assigned a product");
    assert.equal(row.drug, null);
  }
}

function names({ n, vol, salt, blank }) {
  const make = (ndc, strength, generic_name = "amoxicillin") => drug({
    ndc, strength, generic_name, best_tier: "undisclosed", dosage_form: ndc === "mix" ? "SUSPENSION" : "TABLET",
  });
  const index = buildNameIndex([
    make("mix", `${n} mg/${vol}mL`), make("solid", `${n} mg`),
    make("tar", "5 mg", "metoprolol tartrate"), make("suc", "5 mg", "metoprolol succinate"),
  ]);
  const find = (s) => matchName(s, index).drugs.map((d) => d.ndc).sort();
  assert.deepEqual(find(blank), []);
  assert.deepEqual(find(`amoxicillin ${vol} mg`), []);
  assert.deepEqual(find(`amoxicillin ${n} mg / ${vol} mL`), ["mix"]);
  assert.deepEqual(find(`amoxicillin ${n * 1000} mcg`), ["mix", "solid"]);
  assert.deepEqual(find(`metoprolol ${salt} 5 mg`),
    salt === "tartrate" ? ["tar"] : salt === "succinate" ? ["suc"] : []);
}
function overflow(query) {
  const index = buildNameIndex([drug({ ndc: "1111-2222", best_tier: "undisclosed", strength: "5 mg" })]);
  assert.equal(matchName(query, index).drugs.length, 0, "nonfinite strength matched 5 mg");
}

const vague = ["We comply with CPCB norms and are an AMRIA member.", "Trust us", "All good"];
const notes = ['<img src=x onerror="test()">', "<script>test()</script>", "石薬\0", "=1+1", "\t+cmd"];
function readRegister({ text, key, domain, expected, note }) {
  let records;
  try {
    records = parseRegister(text, today);
  } catch (e) {
    if (e instanceof RegisterError && expected !== "complete") return;
    throw e;
  }
  assert.notEqual(expected, "reject", "corrupted register accepted");
  assert.equal(records.length, 1);
  const merged = mergeRegister({}, records);
  assert.equal(Object.getPrototypeOf({}).fuzzLeak, undefined);
  assert.ok(Object.hasOwn(merged, key));
  const record = recordFor(merged, key, "fallback");
  const entry = record.entries[domain];
  assert.equal(entry.status === "evidenced", expected === "complete", entry.status);
  assert.equal(entry.note, note);
  const follow = followUpRequest(record, options, today);
  assert.ok(follow && !follow.includes(note), "internal note leaked");
  guarded(registerCsv(records, today));
}

function registerTrial(i) {
  const d = pick(DOMAINS);
  const key = pick(["constructor", "__proto__", "toString", "a" + digits(3)]);
  const record = blankRecord(key, "Δ");
  const note = pick(notes) + ":private";
  const e = record.entries[d.key];
  Object.assign(e, { status: "evidenced", reference: "DMS-101.pdf", documentDate: "2026-11-01",
    confirmed: d.points.map((p) => p.key), note });
  let expected = "incomplete", group = "register";
  const file = JSON.parse(registerJson([record], today));
  file.suppliers[0] = record;
  file["constructor"] = { prototype: { fuzzLeak: true } };
  Object.defineProperty(file, "__proto__", { value: { fuzzLeak: true }, enumerable: true });
  switch (i % 12) {
    case 0: expected = "complete"; break;
    case 1: e.documentDate = pick(["2026-02-29", "2026-13-01", "tomorrow", "2026-12-26", ""]); break;
    case 2: e.confirmed.splice(int(e.confirmed.length), 1); break;
    case 3: e.reference = pick(vague); e.confirmed = []; break;
    case 4: delete e.reference; break;
    case 5: e.confirmed = { identity: true }; break;
    case 6: e.reference = pick(vague); group = "vague reference"; break;
    case 7: delete record.entries; expected = "reject"; break;
    case 8: e.note = pick([[], {}, 55, false]); expected = "reject"; break;
    case 9: file.version = { toString: 0 }; expected = "reject"; group = "version error"; break;
    case 10: e.reference = pick(["\u200B", "\0", "\u2060"]); group = "invisible reference"; break;
    case 11: expected = "reject"; break;
  }
  let text = JSON.stringify(file);
  if (i % 12 === 11) text = text.slice(0, int(text.length));
  if (int(2)) text = "\uFEFF" + text;
  run(group, { text, key, domain: d.key, expected, note }, readRegister);
}

function audit({ makers, mode }) {
  const drugs = makers.map(({ name, tier }, i) => drug({
    ndc: `12345-00${i}`, best_tier: tier, factories: [site({ name, tier, fei: String(101 + i) })],
  }));
  const rows = auditFormulary(parseFormulary(drugs.map((d) => d.ndc).join("\n")), indexesFor(drugs));
  const summary = summarise(rows);
  assert.equal(summary.matched, makers.length);
  const memo = buildExecutiveBrief({ rows, summary, preparedOn: today }, null);
  assert.ok(memo.includes(`Matched ${makers.length} of ${makers.length} `));
  assert.doesNotMatch(memo, /\b(?:undefined|NaN|Infinity)\b|<script>|^# Forged/m);
  const suppliers = openQuestionSuppliers(rows, { factories: null }, today);
  const pairs = suppliers.flatMap((s) => s.items.map((i) => i.drug.ndc)).sort();
  assert.deepEqual(pairs, drugs.map((d) => d.ndc).sort());
  for (const s of suppliers) {
    const letter = disclosureLetter(s, [], { ...options, recipientMode: mode });
    assert.doesNotMatch(letter, /\b(?:undefined|NaN|Infinity)\b|^To: (?:null)?$/m);
    assert.equal(letter.includes("[DRAFT."), mode === "unconfirmed");
    assert.equal(letter.includes("ATTACHMENT:"), mode === "repackager");
    for (const d of drugs) assert.equal(letter.includes(d.ndc), s.items.some((item) => item.drug === d));
    if (s.items.some((item) => item.site.tier === "epa_flagged")) {
      assert.ok(letterOpenings(s).includes("epa_flagged"));
    }
    assert.doesNotMatch(letter, /^Bcc: injected/m, "supplier forged a separate header line");
  }
}

const tiers = ["company_disclosed", "undisclosed", "epa_flagged", "hotspot_undisclosed", "bsi_certified"];
const supplierNames = [null, "", "   ", "Δ Labs", "薬", "ACME LTD", "A | B", "<script>x</script>", "A\n# Forged",
  "𝒜", "__proto__", "constructor", "=1", "⚗️", "Acme\r\nBcc: injected"];
for (const value of attacks) run("CSV guard", value, exportCsv);
for (let i = 0; i < 480; i++) {
  const attack = attacks[i % attacks.length];
  run("CSV guard", pick(["", "", " ;", "a\t", '"', "\n", " ;  "]) + attack + digits(int(6)), exportCsv);
  const sep = pick([",", ";", "\t"]);
  const eol = pick(["\r\n", "\n"]);
  const tag = digits(5);
  const broken = !!int(2);
  const text = (int(2) ? "\uFEFF" : "") + ["ndc", "name"].join(sep) + eol + tag + eol
    + [tag, '"a""β' + sep + (broken ? "" : '"'), "end"].join(sep);
  run("CSV parse", { text, broken, expected: [["ndc", "name"], [tag], [tag, 'a"β' + sep.trimEnd(), "end"]] }, readCsv);
  if (i % 12 === 0) {
    const a = tag + "-123", b = tag + "-456";
    run("CSV CR", { text: a + "\r" + b, expected: [[a], [b]] }, readCsv);
  }

  const segments = Array.from({ length: 2 + int(2) }, () => digits(1 + int(7)));
  run("NDC", segments.join("-"), ndc);
  run("NDC", digits(pick([8, 9, 10, 10, 11, 12])), ndc);
  run("NDC", i % 80 === 0 ? "9".repeat(65536) : pick(["", "１", "٢", "\0"]) + digits(int(12)), ndc);
  if (i % 10 === 0) run("NDC", "", ndc);

  run("names", { n: i % 4 === 0 ? 250 : 20 + int(500), vol: i % 4 === 0 ? 5 : 1 + int(10),
    salt: pick(["tartrate", "succinate", "sodium", "gluconate", "hcl", "tartrate potassium"]),
    blank: pick(["", ".", "/!!", "---", "…", "  ", "\0"]) }, names);
  if (i % 12 === 0) run("overflow", "amoxicillin " + "9".repeat(309 + int(20)) + " mg", overflow);
  registerTrial(i);
  const makers = Array.from({ length: i % 10 === 0 ? 0 : 1 + int(5) }, (_, j) => ({
    name: pick(supplierNames), tier: tiers[(i + j) % tiers.length],
  }));
  run("audit", { makers, mode: pick(["unconfirmed", "contract_supplier", "repackager"]) }, audit);
}
// Keep the original trial sequence stable. These cases need no pipeline output.
const sources = {
  facility_reported: ["epa_echo", "eea_eprtr"], street: ["us_census", "reviewed_site"],
  postal_or_city: ["geonames_city", "geonames_postal", "reviewed_site"],
};
const factory = (fei, overrides = {}) => ({
  ...site({ fei, tier: "undisclosed" }), evidence: [], ndc_count: 1, antibiotic_ndc_count: 0,
  lat: 0, lng: 0, geo_precision: "postal_or_city", geo_source: "geonames_city", ...overrides,
});
const absent = { lat: null, lng: null, geo_precision: "unlocated", geo_source: null };
const indexOfSites = (sites) => Object.fromEntries(sites.map((f) => [f.fei, f]));
const prototypeKeys = ["constructor", "toString", "__proto__"];
const invalidPoint = (fields) =>
  assert.throws(() => validateDataset("factories", { 1: factory("1", fields) }), /factory 1/);
for (const geo_precision of [...Object.keys(sources), ...prototypeKeys, null, "", "unlocated"]) {
  for (const geo_source of [...new Set(Object.values(sources).flat()), ...prototypeKeys, null, "", {}]) {
    const at = { geo_precision, geo_source };
    if (!Object.hasOwn(sources, geo_precision) || !sources[geo_precision].includes(geo_source)) {
      run("map source", at, invalidPoint);
    }
  }
}
for (const key of ["lat", "lng"]) {
  const limit = key === "lat" ? 90 : 180;
  for (const v of [NaN, Infinity, -Infinity, "0", null, false, [], {}, limit + 1, -limit - 1]) {
    run("map coordinate", { [key]: v }, invalidPoint);
  }
  for (const v of [0, 1, "0", NaN]) run("map unlocated", { ...absent, [key]: v }, invalidPoint);
}
run("map unlocated", { ...absent, geo_source: "reviewed_site" }, invalidPoint);
for (const field of ["geo_precision", "geo_source", "lat", "lng"]) {
  run("map missing field", field, (key) => {
    const f = factory("1");
    delete f[key];
    assert.throws(() => validateDataset("factories", { 1: f }), /factory 1/);
  });
}
run("map legacy", "pre-v9", () => {
  const f = factory("1");
  for (const key of Object.keys(absent)) delete f[key];
  validateDataset("factories", { 1: f });
  assert.equal(placedAt(f), null);
  assert.equal(groupByPoint([f]).size, 0);
});
run("map FEI keys", { 1: factory("1"), 2: factory("1") }, (records) => {
  assert.throws(() => validateDataset("factories", records), /factory 2/);
});
const hotspot = { id: "1", name: "Region", region: "A", lat: 0, lng: 0, studies: [], key_contaminants: [] };
run("map valid hotspot", hotspot, (h) => validateDataset("hotspots", [h]));
for (const bad of [{ lat: 91 }, { lng: -181 }]) {
  run("map hotspot", bad, (fields) => assert.throws(() => validateDataset("hotspots", [{ ...hotspot, ...fields }]), /record 1/));
}

const summary = geoFrom([factory("1")]);
const meta = (geo_summary) => validateDataset("meta", { generated_at: today, counts: {}, sources: [], geo_summary });
const sample = (p90, n = 5) => ({ geonames_city: { n, median: 0, p90 } });
for (const geo of [null, undefined, summary]) {
  run("map absent sample", geo ?? null, () => assert.equal(uncertaintyKm(factory("1"), meta(geo).geo_summary), null));
}
for (const bad of [{}, { ...summary, mapped_count: 2 }, { ...summary, by_precision: null },
  { ...summary, by_source: { geonames_city: 2 } },
  { ...summary, source_error_km: sample(1, 0) }, { ...summary, source_error_km: sample(1, 0.5) },
  ...[null, [], ...[NaN, Infinity, -Infinity, -1, "0"].map((v) => sample(v))].map((source_error_km) => ({ ...summary, source_error_km })),
]) run("map summary", bad, (geo) => assert.throws(() => meta(geo), /geo_summary/));

function checkMapPoint({ at, width, height, km }) {
  const f = factory("1", at);
  validateDataset("factories", { 1: f });
  const area = at.geo_precision === "postal_or_city";
  const auto = area ? 9 : 14;
  assert.deepEqual(zoomCaps(f), { auto, max: !area ? 15 : at.geo_source === "geonames_postal" ? 11 : 9 });
  if (area) assert.doesNotMatch(precisionText(f).badge + " " + precisionText(f).caveat, /\b(street|rooftop)\b/i);
  const view = viewFor([f], width, height);
  assert.equal(view.zoom, auto);
  assert.ok(kmBetween(view.center, [at.lng, at.lat]) < 1e-4);
  const mixed = [f, factory("2"), factory("3", absent)];
  assert.ok(viewFor(mixed, width, height).zoom <= 9);
  assert.ok(searchView(mixed, width, height).zoom < 4.75);
  const geo = meta({ ...geoFrom([f]), source_error_km: { [at.geo_source]: { n: 10, median: km / 2, p90: km } } }).geo_summary;
  const radius = uncertaintyKm(f, geo);
  assert.equal(radius, area ? km : null);
  if (radius === null) return;
  assert.ok(Number.isFinite(radius) && radius >= 0);
  const ring = circleRing(at.lng, at.lat, radius);
  assert.deepEqual(ring[0], ring.at(-1));
  for (const p of ring) {
    assert.ok(p.every(Number.isFinite) && Math.abs(p[1]) <= 90);
    assert.ok(Math.abs(kmBetween(p, [at.lng, at.lat]) - radius) < 1e-5);
  }
}
function checkSharing({ lat, lng, count, visible }) {
  const here = Array.from({ length: count }, (_, i) => factory(String(i + 1), { lat, lng }));
  const missing = [factory("80", absent), factory("81", absent)];
  const other = factory("90", { lat: lat > 0 ? -1 : 1, lng });
  const all = [...here, other, ...missing];
  const byId = validateDataset("factories", indexOfSites(all));
  const groups = groupByPoint(all);
  assert.equal(groups.size, 2);
  for (const f of missing) {
    assert.deepEqual([placedAt(f), pointOf(f), zoomCaps(f), sharedWith(f, groups)], [null, null, null, []]);
  }
  assert.equal(viewFor(missing, 390, 844), null);
  const shown = new Set(visible);
  const on = here.filter((f) => shown.has(f.fei));
  assert.deepEqual(drawnSites(groups, shown), [...(on.length ? on : [here[0]]), other]);
  const hit = (on[0] ?? here[0]).fei;
  const tile = { properties: { fei: hit } };
  const hits = uniqueFeis([tile, {}, tile, { properties: null }, { properties: { fei: 1 } }, tile]);
  assert.deepEqual(hits, [hit]);
  const ids = here.map((f) => f.fei);
  assert.deepEqual(pickFrom([...hits, hit, "80", ...prototypeKeys], byId, groups), { feis: ids, samePoint: true });
  assert.deepEqual(pickFrom([hit, "90", hit], byId, groups), { feis: [...ids, "90"], samePoint: false });
}
for (const lat of [-90, 90]) {
  run("map polar disc", { lat, lng: 0, km: 10 }, (v) => {
    const ring = circleRing(v.lng, v.lat, v.km);
    assert.ok(new Set(ring.map(([lng]) => lng)).size > 3, "polar disc collapses to three meridians");
  });
}
run("map date line", [180, -180], (longitudes) => {
  const sites = longitudes.map((lng, i) => factory(String(i + 1), { lng }));
  assert.equal(groupByPoint(sites).size, 1, "one physical point split at the antimeridian");
});
run("map near date line", [179.99, -179.99], (longitudes) => {
  const view = viewFor(longitudes.map((lng, i) => factory(String(i + 1), { lng })), 390, 844);
  assert.ok(Math.abs(view.center[0]) > 179.99 && view.zoom <= 9);
});

const hostile = [...prototypeKeys, "javascript:alert(1)", "data:text/html,<b>x</b>", "//other.invalid", "a&fei=123#drug=x",
  "JaVaScRiPt:\nalert(1)", "a+b", "%E0%A4%A", "💊", "00001-0023", "x".repeat(200), ...notes];
const products = [drug({ ndc: "00001-0023", best_tier: "undisclosed", factories: [site({ fei: "1", tier: "undisclosed" })] })];
for (const [search, hash, fei, query, ndc] of [
  ["?fei=12345678901", "#main", null, "", false],
  ["?fei=001", "#fei=constructor", null, "", false],
  ["?fei=%00&ndc=%ZZ", "", null, "%ZZ", true],
  ["?ndc=1234-5678", "#drug=a%26fei%3D12", null, "a&fei=12", false],
  ["?fei=3", "#ndc=%20&drug=abc&fei=002", "002", "abc", false],
  ["?fei=123&drug=old", "#__proto__=1", "123", "old", false],
  ["?drug=old", "#ndc=%E0%A4%A&fei=toString", null, "\uFFFD%A", true],
]) {
  run("map raw link", { search, hash }, (v) => assert.deepEqual(parseMapLink(v.search, v.hash), { fei, query, ndc }));
}
for (const q of hostile) {
  run("map search", q, (value) => {
    const { query } = parseMapLink("", "#drug=" + encodeURIComponent(value));
    const results = searchSites(query, [factory("1")], products);
    for (const fei of results?.matches.keys() ?? []) assert.equal(fei, "1");
  });
  run("map external links", q, (value) => {
    const f = factory("1", { address: value, registered_address: value, epa_echo: { fac_name: "Test", source_url: value } });
    const html = renderToStaticMarkup(createElement(SiteInspector, {
      factory: f, sharing: [f], geo: { ...summary, source_error_km: sample(7) },
      drugs: [], drugsFailed: false, asOf: today, buildMode: "full", backLabel: "All sites",
    }));
    assert.match(html, /Observed sample discrepancy, not a containment guarantee/);
    const links = [...html.matchAll(/<a href="([^"]+)"([^>]*)>/g)];
    assert.equal(links.length, 2, "unsafe EPA URL rendered");
    const urls = links.map(([, href, attrs]) => {
      assert.match(attrs, /rel="noreferrer"/);
      return new URL(href.replaceAll("&amp;", "&"));
    });
    assert.deepEqual(urls.map((u) => u.origin).sort(), ["https://www.google.com", "https://www.openstreetmap.org"]);
    assert.equal(urls.find((u) => u.hostname === "www.google.com").searchParams.get("query"), value);
  });
}
const pairs = Object.entries(sources).flatMap(([geo_precision, names]) => names.map((geo_source) => ({ geo_precision, geo_source })));
for (let i = 0; i < 240; i++) {
  const lat = i < 3 ? [-90, 0, 90][i] : int(1800001) / 10000 - 90;
  const lng = i < 3 ? [180, 0, -180][i] : int(3600001) / 10000 - 180;
  const at = { lat, lng, ...pairs[i % pairs.length] };
  run("map point", { at, width: 320 + int(1500), height: 300 + int(800), km: i % 8 ? int(50000) / 1000 : 0 }, checkMapPoint);
  const count = 2 + int(12);
  const visible = Array.from({ length: i % 3 === 0 ? 0 : i % 3 === 1 ? 1 : count }, () => String(1 + int(count)));
  run("map sharing", { lat, lng, count, visible }, checkSharing);
  run("map link", { fei: pick([digits(1 + int(12)), pick(hostile), ""]), query: pick(hostile), quiet: !!int(2) },
    ({ fei, query, quiet }) => {
      const url = new URL(mapHref({ fei, query }, { quiet }), "https://local.invalid");
      assert.equal(url.origin + url.pathname, "https://local.invalid/map");
      assert.equal(quiet ? url.search : url.hash, "");
      const link = parseMapLink(quiet ? "?fei=999" : url.search, quiet ? url.hash : "#main");
      assert.equal(link.fei, /^\d{1,10}$/.test(fei) ? fei : null);
      assert.equal(link.query, query.trim().slice(0, 120));
      assert.equal(link.ndc, ndcKeys(query).length > 0);
    });
}

// Malformed addresses, read as the page reads them. Appended, so the trials above keep their sequence.
// The input is the raw text after "/map", as typed or pasted, and not yet decoded by anything.
const badValues = ["", " ", "%20", "+", "%", "%%", "%E0%A4%A", "%ZZ", "%00", "%0d%0aSet-Cookie:x=1", "%ED%A0%80", "%C0%AF", "\uD800", ...prototypeKeys,
  "%5F%5Fproto%5F%5F", "hasOwnProperty", "valueOf", "javascript:alert(1)", "JaVaScRiPt%3Aalert(1)", "data:text/html,<script>alert(1)</script>", "data%3Atext/html;base64,PHN2Zz4=",
  "//other.invalid", "https://other.invalid/", "../../audit", "-1", "1e9", "0x10", "１２３", "12345678901", "1 OR 1=1", "<img src=x onerror=alert(1)>", "%3Cscript%3E", "9".repeat(4096), "💊".repeat(100)];
const badAddresses = [
  "?", "#", "?#", "??", "##", "?=", "#=", "?&&&", "#&&&", "?fei", "#fei", "?__proto__=1", "?__proto__[fei]=1", "#__proto__=1", "?constructor[prototype][fei]=1", "?fei[]=1", "#toString",
  "#javascript:alert(1)", "#data:text/html,x", "?fei=1&fei=constructor", "?fei=constructor&fei=1", "?FEI=1", "#drug", "?drug=a#fei=__proto__", "#%66ei=1", "#fei=1#drug=x", "?ndc=0001-0023?drug=x",
  ...["fei", "ndc", "drug"].flatMap((name) => ["?", "#"].flatMap((mark) => badValues.map((v) => `${mark}${name}=${v}`))),
];
const bySite = indexOfSites([factory("1")]);
function openAddress(address) {
  // Split by hand: the URL parser would repair some of these first.
  const at = address.indexOf("#");
  const [search, hash] = at < 0 ? [address, ""] : [address.slice(0, at), address.slice(at)];
  const link = parseMapLink(search, hash);
  assert.deepEqual(Object.keys(link).sort(), ["fei", "ndc", "query"]);
  assert.ok(link.fei === null || /^[0-9]{1,10}$/.test(link.fei), `accepted ${link.fei} as a facility ID`);
  assert.ok(typeof link.query === "string" && link.query.length <= 120 && typeof link.ndc === "boolean");
  assert.equal(Object.prototype.fei, undefined);
  // What the page does with it: look the site up, search, and write the address back.
  const f = link.fei === null ? undefined : bySite[link.fei];
  assert.ok(f === undefined || f.fei === "1");
  assert.deepEqual(sharedWith(f ?? factory("2", absent), groupByPoint(Object.values(bySite))).map((x) => x.fei), f ? ["1"] : []);
  for (const fei of searchSites(link.query, Object.values(bySite), products)?.matches.keys() ?? []) assert.equal(fei, "1");
  for (const quiet of [false, true]) {
    const href = mapHref(link, { quiet });
    assert.match(href, /^\/map(?:[?#][\x21-\x7e]*)?$/);
    const url = new URL(href, "https://local.invalid");
    assert.equal(url.origin + url.pathname, "https://local.invalid/map");
    const again = parseMapLink(url.search, url.hash);
    assert.equal(again.fei, link.fei);
    if (link.query.length < 120) assert.equal(again.query, link.query.toWellFormed());
  }
}
for (const address of badAddresses) run("map malformed URL", address, openAddress);
for (let i = 0; i < 240; i++) {
  const part = () => pick(["fei", "ndc", "drug", pick(prototypeKeys), "", "%66ei"]) + pick(["=", "", "==", "[]="]) + pick(badValues) + pick(["", "%", digits(3), "%E0"]);
  run("map malformed URL", pick(["?", "#", ""]) + Array.from({ length: 1 + int(4) }, part).join(pick(["&", "#", ";", "?"])), openAddress);
}
// The same words in every other search: they are names of nothing.
for (const q of [...prototypeKeys, "hasOwnProperty", "valueOf", "amoxicillin constructor", "constructor 5 mg"]) {
  run("prototype words", q, (value) => {
    assert.deepEqual(matchName(value, buildNameIndex(products)).drugs, []);
    assert.deepEqual(suggestQueries(buildSearch(products), value).filter((s) => typeof s.query !== "string"), []);
    assert.deepEqual(searchDrugs(buildSearch(products), value), []);
    assert.deepEqual(searchCanada(canadaIndex(canadianDrugs), value).drugs, []);
    assert.equal(typeof (unitName(value) ?? ""), "string");
  });
}

// Around the six defects that this file found first.
for (const bad of [
  { by_precision: { ...summary.by_precision, postal_or_city: 0, street: 1 } }, { by_precision: { ...summary.by_precision, unlocated: 1 } }, { by_source: {} }, { by_source: { constructor: 1 } },
  { by_source: { us_census: 1 } }, { unlocated_count: 1 }, { total_factories: 0.5, mapped_count: 0.5 }, { source_error_km: { geonames_city: { n: -1, median: 0, p90: 1 } } },
  { source_error_km: { geonames_city: { n: 5, median: -1, p90: 1 } } }, { source_error_km: { geonames_city: { n: 5, median: NaN, p90: 1 } } }, { source_error_km: { geonames_city: { n: "5", median: 0, p90: 1 } } },
]) run("map summary", bad, (fields) => assert.throws(() => meta({ ...summary, ...fields }), /geo_summary/));
for (const bad of [{ lat: -90.01 }, { lng: 180.01 }, { lat: NaN }, { lng: Infinity }, { lat: null }, { lng: "0" }]) {
  run("map hotspot", bad, (fields) => assert.throws(() => validateDataset("hotspots", [{ ...hotspot, ...fields }]), /record 1/));
}
for (const key of [...prototypeKeys, "01", " 1", "1.0"]) {
  run("map FEI keys", key, (k) => assert.throws(() => validateDataset("factories", Object.fromEntries([[k, factory("1")]])), /factory /));
}
for (const [a, b, same] of [[[0, 180], [0, -180], true], [[-0, -0], [0, 0], true], [[90, 12], [90, -170], true], [[-90, 0], [-90, 180], true], [[90, 0], [-90, 0], false], [[0, 179.9999], [0, -179.9999], false]]) {
  run("map one place", [a, b], (points) => {
    const [f, g] = points.map(([lat, lng], i) => factory(String(i + 1), { lat, lng }));
    const groups = groupByPoint([f, g]);
    assert.equal(groups.size, same ? 1 : 2);
    for (const x of [f, g]) assert.ok(groups.get(pointOf(x)).includes(x)); // GlobeMap looks a group up like this
    assert.equal(sharedWith(f, groups).length, same ? 2 : 1);
    assert.deepEqual(pickFrom(["2"], indexOfSites([f, g]), groups), { feis: same ? ["1", "2"] : ["2"], samePoint: true });
  });
}
/** Is the point inside the ring, on a flat map that repeats every 360 degrees? */
const holds = (ring, lng, lat) => [-720, -360, 0, 360, 720].some((turn) => {
  let inside = false;
  for (let i = 1; i < ring.length; i++) {
    const [[x1, y1], [x2, y2]] = [ring[i - 1], ring[i]];
    if (y1 > lat !== y2 > lat && lng + turn < x1 + ((lat - y1) / (y2 - y1)) * (x2 - x1)) inside = !inside;
  }
  return inside;
});
for (let i = 0; i < 240; i++) {
  const km = 1 + int(50000) / 1000;
  const reach = (km / 6371) * (180 / Math.PI);
  // At the pole, near it with the pole inside, near it with the pole outside, and anywhere.
  const lat = (i % 2 ? -1 : 1) * [90, 90 - reach * (int(90) / 100), 90 - reach * (1.1 + int(300) / 100), int(8000) / 100][i % 8 >> 1];
  run("map disc around a pole", { lng: int(3600001) / 10000 - 180, lat, km }, (at) => {
    const ring = discRing(at.lng, at.lat, at.km);
    assert.deepEqual(ring[0], ring.at(-1));
    for (const [x, y] of ring) assert.ok(Number.isFinite(x) && Math.abs(y) <= 90);
    for (let j = 1; j < ring.length; j++) {
      const alongEdge = Math.abs(ring[j][1]) === 90 && Math.abs(ring[j - 1][1]) === 90;
      assert.ok(alongEdge || Math.abs(ring[j][0] - ring[j - 1][0]) < 180, "the ring jumps across the map");
    }
    assert.ok(ring.slice(1).reduce((a, [x, y], j) => a + ring[j][0] * y - x * ring[j][1], 0) > 0, "the ring runs clockwise");
    // Points inside and outside, all around it, measured on the ground. None is due north or south, where the ring has its seam:
    // a point on an edge is neither in nor out.
    for (let j = 1; j < 13; j++) {
      const turn = at.lng + j * 30 + 7;
      for (const [share, within] of [[0.8, true], [1.25, false]]) {
        const y = Math.max(-89.999999, Math.min(89.999999, at.lat - Math.sign(at.lat || 1) * reach * share));
        const spots = Math.abs(at.lat) === 90 ? [turn, y] : circleRing(at.lng, at.lat, at.km * share, 13)[j];
        if (Math.abs(spots[1]) < 89.9999999) assert.equal(holds(ring, ...spots), within, `${spots} should be ${within ? "in" : "out"}`);
      }
    }
  });
}
for (let i = 0; i < 240; i++) {
  const [width, height] = [320 + int(1500), 300 + int(800)];
  run("map region label", { x: int(width + 200) - 100, y: int(height + 200) - 100, line: 200 + int(120), wrapped: 60 + int(140), width, height }, (v) => {
    const at = regionLabel(v.x, v.y, v.line, v.wrapped, v.width, v.height);
    const markInside = v.x >= 9 && v.x <= v.width - 9 && v.y >= 9 && v.y <= v.height - 9;
    assert.equal(at !== null, markInside);
    if (!at) return;
    assert.ok(v.x + at.left >= 4 - 1e-9 && v.x + at.left + at.width <= v.width - 4 + 1e-9, "the label leaves the frame");
    assert.equal(at.width, at.side === "right" ? v.line : v.wrapped);
  });
}

// v10.0.0 everyday.json validation, TRI validation, everyday_summary invariants, context lookups, and brand aliases.
const baseEveryday = {
  version: 1, n: 1, fei: ["1"], links: [{ tier: "undisclosed", linkage_method: "SPL_DUNS_FEI" }], sites: [[0, 0]],
  cols: {
    ndc: { t: "r", v: ["0001-0001"] },
    generic_name: { t: "d", k: ["ibuprofen"], v: [0] },
    labeler: { t: "d", k: ["Acme"], v: [0] },
    best_tier: { t: "d", k: ["undisclosed"], v: [0] },
    factories: { t: "f", v: [0] },
  },
};
for (const bad of [
  null, [], { ...baseEveryday, version: 2 }, { ...baseEveryday, n: -1 }, { ...baseEveryday, n: 1.5 }, { ...baseEveryday, n: "1" },
  { ...baseEveryday, fei: [""] }, { ...baseEveryday, sites: [[0]] }, { ...baseEveryday, sites: [[1, 0]] }, { ...baseEveryday, sites: [[0, 1]] },
  { ...baseEveryday, cols: { ...baseEveryday.cols, ndc: { t: "r", v: [] } } },
  { ...baseEveryday, cols: { ...baseEveryday.cols, generic_name: { t: "d", k: ["a"], v: [1] } } },
  { ...baseEveryday, cols: { ...baseEveryday.cols, best_tier: { t: "d", k: ["magic"], v: [0] } } },
  { ...baseEveryday, cols: { ...baseEveryday.cols, factories: { t: "f", v: [2] } } },
  { ...baseEveryday, cols: { ...baseEveryday.cols, extra: { t: "z", v: [0] } } },
  { ...baseEveryday, cols: { ...baseEveryday.cols, ndc: { t: "r", v: ["1"], m: [5] } } },
  { ...baseEveryday, cols: { ndc: baseEveryday.cols.ndc } },
]) run("everyday payload reject", bad, (p) => assert.throws(() => validateEverydayPayload(p)));

const validTri = {
  trifd: "12345TESTF", facility_name: "Plant", reporting_year: 2025, chemical_count: 1,
  on_site_air_lb: 10, on_site_water_lb: 0, on_site_other_lb: 0, on_site_total_lb: 10,
  potw_transfer_lb: 5, off_site_transfer_lb: 100, off_site_release_lb: 0,
  chemicals: [{ chemical: "METHANOL", cas: "67-56-1", on_site_air_lb: 10, on_site_water_lb: 0, on_site_total_lb: 10, potw_transfer_lb: 5, off_site_transfer_lb: 100 }],
  caveat: "Site-wide estimates", source_url: "https://enviro.epa.gov/triexplorer/release_fac_profile?TRIFID=12345TESTF", retrieved_at: today,
};
for (const bad of [
  { on_site_air_lb: -1 }, { off_site_transfer_lb: NaN }, { potw_transfer_lb: Infinity }, { reporting_year: 1999 },
  { caveat: "" }, { source_url: "" }, { chemical_count: -1 }, { chemicals: [{ ...validTri.chemicals[0], on_site_water_lb: -0.1 }] },
]) run("TRI validation", bad, (patch) => assert.throws(() => validateDataset("factories", { 1: factory("1", { tri_2025: { ...validTri, ...patch } }) })));

const baseEvSummary = {
  total_products: 10, linked_products: 8, unlinked_products: 2, distinct_generics: 5, factories_covered: 4, total_factories: 6,
  medicaid_rx_total: 100, medicaid_rx_all_us_total: 200, medicaid_rx_share_pct: 50, medicaid_spend_usd: 1000,
  linked_api_unknown_count: 7, linked_api_unknown_pct: 87.5,
  non_antibiotic_linked_count: 6, non_antibiotic_api_unknown_count: 5, non_antibiotic_api_unknown_pct: 83.3,
  otc_excluded_count: 20, tri_2025_factories: 1, tri_2025_products: 2,
  categories: { all: { total: 10, linked: 8, unlinked: 2, epa_or_eprtr: 3, tri_2025: 1, api_named: 1, label_read: 2, otc_excluded: 20 } },
};
for (const bad of [
  { unlinked_products: 3 }, { linked_api_unknown_count: 9 }, { non_antibiotic_api_unknown_count: 7 }, { total_products: 9.5 },
  { categories: { all: { ...baseEvSummary.categories.all, unlinked: 1 } } },
  { categories: { all: { ...baseEvSummary.categories.all, api_named: 9 } } },
  { categories: { all: { ...baseEvSummary.categories.all, tri_2025: 4 } } },
  { categories: { all: { ...baseEvSummary.categories.all, epa_or_eprtr: 9 } } },
]) run("everyday_summary validation", bad, (patch) => assert.throws(() => validateDataset("meta", {
  generated_at: today, counts: {}, sources: [], everyday_summary: { ...baseEvSummary, ...patch },
})));

for (const name of [...prototypeKeys, "ibuprofen", "metformin hydrochloride", "atorvastatin calcium", "carbamazepine", "sertraline", "fluoxetine", "estradiol", "diclofenac", "", "a/b, c", "12345", "💊"]) {
  run("everydayContextFor", name, (g) => {
    const ctx = everydayContextFor(g);
    assert.ok(["found", "not_detected", "not_tested"].includes(ctx.river.status));
    assert.match(ctx.janusinfoUrl, /^https:\/\/janusinfo\.se\//);
    assert.equal(Array.isArray(ctx.euStandards), true);
    assert.equal(Array.isArray(ctx.watchList), true);
  });
}

const brandPairs = [
  ["lipitor", "atorvastatin"], ["advil", "ibuprofen"], ["ozempic", "semaglutide"],
  ["zoloft", "sertraline"], ["eliquis", "apixaban"], ["glucophage", "metformin"], ["tylenol", "acetaminophen"],
];
const brandCatalog = brandPairs.map(([, g], i) => drug({
  ndc: `2000-000${i}`, generic_name: g, is_antibiotic: false, spl_status: "not_fetched",
  best_tier: "undisclosed", factories: [site({ fei: "1", tier: "undisclosed" })],
  ob_group_id: `${g.toUpperCase()}|TABLET;ORAL|10MG|AB`, te_code: "AB",
}));
const brandSearch = buildSearch(brandCatalog);
const certifiedAlt = drug({
  ndc: "2000-9999", generic_name: "ibuprofen", is_antibiotic: false, spl_status: "not_fetched",
  best_tier: "bsi_certified", factories: [site({ fei: "2", tier: "bsi_certified" })],
  ob_group_id: "IBUPROFEN|TABLET;ORAL|10MG|AB", te_code: "AB",
});
for (const [brand, generic] of brandPairs) {
  run("everyday brands", { brand, generic }, ({ brand: b, generic: g }) => {
    const hits = searchDrugs(brandSearch, b);
    assert.ok(hits.some((d) => d.generic_name === g), `${b} did not match ${g}`);
  });
}
for (let i = 0; i < 60; i++) {
  const target = pick(brandCatalog);
  run("non-ab drawer invariants", target, (d) => {
    const eq = indexesFor([d, certifiedAlt]).equivalents;
    assert.deepEqual(findAlternatives(d, eq), []);
    const rows = evidenceMatrix(d, { 1: factory("1") });
    const v = evidenceVerdict(d, rows, null);
    assert.match(v.headline, /of 3 evidence questions/);
  });
}

// ---------- brand names: whatever goes in, a hint rests on one FDA formulation or does not appear ----------
const fdaRoutes = ["ORAL", "INTRAVENOUS", "INTRAMUSCULAR", "SUBCUTANEOUS", "TOPICAL", "NASAL", "RESPIRATORY (INHALATION)", "RECTAL", "PARENTERAL", null, undefined, "", ...prototypeKeys];
const fdaForms = ["TABLET", "TABLET, FILM COATED", "TABLET, EXTENDED RELEASE", "CAPSULE", "INJECTION, SOLUTION", "SPRAY, METERED", "SUSPENSION", "CREAM", "KIT", null, undefined, "", ...prototypeKeys];
const brandInputs = ["acetaminophen", "ibuprofen", "atorvastatin calcium", "atorvastatin", "metoprolol tartrate", "metoprolol succinate", "metoprolol", "fluticasone propionate", "fluticasone furoate", "semaglutide",
  "hydrocodone bitartrate and acetaminophen", "oxycodone and acetaminophen", "acetaminophen and codeine", "diclofenac potassium", "hydroxyzine pamoate", "", null, "💊", "a/b, c", ...prototypeKeys];
const amounts = ["10 mg", ".5 mg", "10 mg/mL", "325 mg + 10 mg", "10 mg + 325 mg", "50 ug", "1 g/100mL", "0.1 mg/24h", "10 mg/", "x", "", null, undefined, "9".repeat(400) + " mg"];
const obEntries = ["ACETAMINOPHEN; HYDROCODONE BITARTRATE|TABLET;ORAL|325MG;10MG|AA", "METOPROLOL SUCCINATE|TABLET, EXTENDED RELEASE;ORAL|EQ 50MG TARTRATE|AB", "|||", "||", "A", "", null, undefined];
const claims = /\b(alternatives?|equivalents?|generic for|same as|safe|clean)\b/i;
for (let i = 0; i < 400; i++) {
  const input = { name: pick(brandInputs), route: pick(fdaRoutes), dosageForm: pick(fdaForms), strength: pick(amounts), obGroupId: pick(obEntries) };
  run("commonBrandNames", input, ({ name, ...options }) => {
    const found = commonBrandNames(name, options);
    assert.ok(found.length <= 2 && new Set(found).size === found.length);
    if (found.length > 0) {
      assert.ok(options.route && options.dosageForm && options.route !== "PARENTERAL" && options.dosageForm !== "KIT");
      assert.ok(options.strength !== null && options.strength !== "" && options.strength !== "x");
      // A qualifier in the name, or the product's own Orange Book entry, or a substance that FDA lists only plain.
      if (/^metoprolol$|^atorvastatin$/.test(name)) assert.ok(options.obGroupId?.startsWith(name.toUpperCase()));
    }
    for (const n of found) {
      const key = Object.keys(BRANDS).find((k) => n.startsWith(BRAND_DISPLAY[k]));
      assert.ok(key && BRAND_FORMULATIONS[key].some((f) => !f[5].includes("d")), n);
    }
    if (/INTRA|SUBCUT/.test(options.route ?? "")) assert.ok(!found.some((n) => /Tylenol|Advil|Motrin|Lipitor|Ofirmev/.test(n)));
    if (/ and |[,/]/.test(name ?? "")) assert.ok(!found.some((n) => /^(Tylenol|OxyContin|Roxicodone)$/.test(n)));
    const hint = brandHint(name, options);
    assert.equal(hint === null, found.length === 0);
    if (hint) assert.match(hint, /^Related brand names?: /);
    assert.deepEqual(commonBrandNames(name, { ...options, skip: found.join(" ") }).filter((n) => found.includes(n)), []);
  });
}
for (const q of [...Object.keys(BRANDS), ...prototypeKeys, ...brandInputs, ...hostile, "advil tylenol", "z-pak", "LIPITOR 20 MG"]) {
  run("matchedBrandQuery", q, (value) => {
    const m = matchedBrandQuery(value ?? "");
    if (!m) return assert.ok(!Object.hasOwn(BRANDS, value ?? ""));
    assert.equal(typeof m.brand, "string");
    assert.ok(m.ingredients.length > 0 && m.ingredients.every((x) => typeof x === "string"));
    assert.ok(Array.isArray(m.expectedRoutes) && typeof m.otcCommon === "boolean");
  });
}
for (let i = 0; i < 300; i++) {
  const d = drug({ ndc: "3000-0001", best_tier: "undisclosed", is_antibiotic: false, generic_name: pick(brandInputs) ?? "", route: pick(fdaRoutes), dosage_form: pick(fdaForms) ?? null, strength: pick(amounts) ?? null,
    brand_name: pick([null, "Tylenol", "WEGOVY", "Ibuprofen", "Atorvastatin Calcium", ...prototypeKeys]), ob_group_id: pick(obEntries) });
  run("brandMatchRelation", { d, brand: pick(Object.keys(BRANDS)) }, ({ d: x, brand }) => {
    const m = matchedBrandQuery(brand);
    const relation = brandMatchRelation(x, m);
    assert.ok([null, "exact_brand", "different_brand", "ingredient_only", "ingredient_route_differs", "combination"].includes(relation));
    const own = String(x.brand_name ?? "").toLowerCase();
    if (relation === "exact_brand") assert.ok(own.includes(brand) || (brand === "zpak" && own.includes("zithromax")));
    const b = brandBreakdown([x], m);
    assert.equal(Object.values(b.counts).reduce((p, n) => p + n), 1);
    const s = brandSummary(b, m);
    for (const t of [brandMatchTag(x, m), s.lead, s.rest]) if (!prototypeKeys.some((k) => t.toLowerCase().includes(k.toLowerCase()))) assert.doesNotMatch(t, claims);
  });
}
for (let i = 0; i < 200; i++) {
  const n = int(900) + 1, per = int(30) + 2;
  run("strength denominators", { n, per }, ({ n: a, per: p }) => {
    const text = (s) => { const x = strengthPart(s); return x.amount + x.per; };
    for (const kind of ["tablet", "liquid", "injection"]) {
      assert.equal(sameStrength(text(`${a} mg`), text(`${a} mg/mL`), kind), false);
      assert.equal(sameStrength(text(`${a} mg/mL`), text(`${a} mg/${p}mL`), kind), false);
      assert.equal(sameStrength(text(`${a} mg`), text(`${a} mg/24h`), kind), false);
      assert.equal(sameStrength(text(`${a} mg`), text(`${a * 1000} ug`), kind), true);
    }
    assert.equal(sameStrength(text(`${a * p} mg/${p}mL`), text(`${a} mg/mL`), "liquid"), true);
    assert.equal(sameStrength(text(`${a * p} mg/${p}mL`), text(`${a} mg/mL`), "injection"), false);
  });
}
for (let i = 0; i < 300; i++) {
  const input = { word: pick(["", " extended release", " SR", " xl", " orally disintegrating", " odt", " chewable", " delayed release", " er"]), dosageForm: pick(["TABLET", "TABLET, FILM COATED", "TABLET, EXTENDED RELEASE", "TABLET, ORALLY DISINTEGRATING", "CAPSULE"]),
    ob: pick(["TABLET;ORAL", "TABLET, EXTENDED RELEASE;ORAL", "SOLUTION;INTRAVENOUS", "CAPSULE;ORAL"]), strength: pick([null, "10 mg", "20 mg", "10 mg/mL"]) };
  run("release and strength", input, ({ word, dosageForm, ob, strength }) => {
    const found = commonBrandNames("atorvastatin calcium" + word, { route: "ORAL", dosageForm, strength, obGroupId: `ATORVASTATIN CALCIUM|${ob}|EQ 10MG BASE|AB` });
    const fits = word === "" && /^TABLET(, FILM COATED)?$/.test(dosageForm) && ob === "TABLET;ORAL" && strength === "10 mg";
    assert.deepEqual(found, fits ? ["Lipitor"] : []);
    if (!formAgrees("x" + word, formKind(dosageForm, routeSet("ORAL")))) assert.deepEqual(found, []);
  });
}
const routed = ["ORAL", "INTRAVENOUS", "NASAL", "TOPICAL", "RESPIRATORY (INHALATION)"].flatMap((route, i) => ["ibuprofen", "fluticasone"].map((g, j) => drug({ ndc: `4000-00${i}${j}`, best_tier: "undisclosed", generic_name: g, route, dosage_form: "SOLUTION", strength: "10 mg" })));
const routedNames = buildNameIndex(routed);
for (const [brand, route] of [["Caldolor", "INTRAVENOUS"], ["Cutivate", "TOPICAL"], ["Flonase", "NASAL"], ["Flovent", "RESPIRATORY (INHALATION)"], ["Advil", "ORAL"]]) {
  for (const tail of ["", " 10 mg", " solution", " 10 mg solution", " usp"]) run("order by brand and route", brand + tail, (q) => assert.deepEqual(matchName(q, routedNames).drugs.map((d) => d.route), [route]));
}
run("tynalol", "tynalol", (q) => assert.equal(suggestQueries(brandSearch, q)[0]?.query, "tylenol"));
run("allegra", "allegra", (q) => assert.deepEqual(suggestQueries(buildSearch([...brandCatalog, drug({ ndc: "3000-0002", best_tier: "undisclosed", labeler: "Allergan" })]), q), []));
for (const q of [...prototypeKeys, ...hostile]) run("search help", q, (value) => {
  assert.equal(pharmacyIn(value), null);
  assert.equal(conditionCategory(value), null);
});

// ---------- cabinet links, posts and the map ----------
/** X counts a link as 23 and, at most, every character outside ASCII as 2. */
const tweetWeight = (text, url) => 23 + [...text.slice(0, -url.length)].reduce((n, c) => n + (c.codePointAt(0) < 128 ? 1 : 2), 0);
const productCode = () => pick([`${digits(4)}-${digits(4)}`, `${digits(5)}-${digits(3)}`, `${digits(5)}-${digits(4)}`]);
const tokens = [...prototypeKeys, ...hostile, "", " ", ",", "%2C", "1234-123", "12345-1234-01", "٠١٢٣-٤٥٦٧", "9".repeat(5000), "💊"];
for (let i = 0; i < 400; i++) {
  const list = Array.from({ length: int(30) }, () => (int(3) ? pick(["", "", "~"]) + productCode() : pick(tokens)));
  run("cabinet links", pick([list.join(","), list.join(" , "), null, undefined]), (raw) => {
    const items = parseCabinetParam(raw);
    assert.ok(items.length <= MAX_CABINET_ITEMS && new Set(items.map((e) => e.ndc)).size === items.length);
    for (const { ndc, example } of items) {
      assert.match(ndc, /^(\d{4}-\d{4}|\d{5}-\d{3,4})$/);
      assert.equal(raw.split(",").map((s) => s.trim()).find((s) => s.replace("~", "") === ndc).startsWith("~"), example);
    }
    const link = readCabinetLink(raw);
    const written = (raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    assert.ok(link.entries.length + link.unrecognized + link.overflow <= written.length);
    assert.equal(link.unrecognized, written.filter((s) => !/^~?([0-9]{4}-[0-9]{4}|[0-9]{5}-[0-9]{3,4})$/.test(s)).length);
    const text = serializeCabinetParam(items);
    assert.match(text, /^[\d,~-]*$/);
    assert.deepEqual(parseCabinetParam(text), items);
    const url = new URL(cabinetPath(items), "https://local.invalid");
    assert.equal(url.pathname + url.search, "/cabinet");
    assert.deepEqual(parseCabinetParam(new URLSearchParams(url.hash.slice(1)).get("items")), items);
  });
}
for (let i = 0; i < 400; i++) {
  const items = Array.from({ length: int(16) }, () => drug({
    ndc: productCode(), best_tier: "undisclosed", is_antibiotic: Boolean(int(2)), generic_name: pick([...brandInputs, "界".repeat(int(300)), "x".repeat(int(900))]) ?? "",
    brand_name: pick([null, "Tylenol", "WEGOVY", ...prototypeKeys]), strength: pick(amounts) ?? null, dosage_form: pick(fdaForms) ?? null, route: pick(fdaRoutes) ?? null,
    spl_status: pick(["not_fetched", "no_operations", undefined]), api_site_declared: Boolean(int(2)), site_link_status: pick([undefined, "unlinked_fda_listed"]),
    factories: Array.from({ length: int(5) }, () => ({ fei: digits(int(7) + 4), name: pick(["Plant", ...prototypeKeys]), country: pick(["IN", "US", "", ...prototypeKeys]), city: null, region: null, linkage_method: "FEI", tier: "undisclosed", unconfirmed_address_match: !int(3) })),
  }));
  run("cabinet summary and posts", items, (list) => {
    const s = summarizeCabinet(list, pick([null, {}]), {
      queries: { [list[0]?.ndc ?? "x"]: pick([...prototypeKeys, "Lipitor"]) }, examples: new Set(list.filter(() => !int(3)).map((d) => d.ndc)),
    });
    assert.equal(s.perItem.length, s.totalItems);
    assert.ok(s.totalItems <= MAX_CABINET_ITEMS);
    assert.equal(s.linkedItems + s.unlinkedItems, s.totalItems);
    assert.equal(s.api.named + s.api.checkedNotNamed + s.api.notCheckedYet, s.linkedItems);
    assert.equal(s.countries.reduce((n, c) => n + c.siteCount, 0), s.uniqueFeis.length);
    assert.ok(s.unconfirmedItems <= s.linkedItems && s.exampleCount <= s.totalItems);
    assert.ok(s.unconfirmedFeis.every((fei) => s.uniqueFeis.includes(fei)));
    const url = `https://rxfootprint.vercel.app${cabinetPath(s.perItem)}`;
    if (s.exampleCount) assert.match(cabinetTweetText(s, url), /Includes \d+ example listings?, not matched to a bottle\./);
    for (const text of [cabinetTweetText(s, url), ...list.slice(0, 3).map((d) => drugTweetText(d, null, url))]) {
      assert.ok(tweetWeight(text, url) <= 280, `${tweetWeight(text, url)} characters`);
      const intent = xIntentUrl(text);
      assert.ok(/^https:\/\/(x|twitter)\.com\/intent\/tweet\?/.test(intent));
      assert.equal(new URL(intent).searchParams.get("text"), text.toWellFormed());
      assert.ok(text.endsWith(`Don't stop or switch a medicine over this. ${url}`));
      assert.deepEqual([...new URL(intent).searchParams.keys()], ["text"]);
    }
  });
}
for (let i = 0; i < 300; i++) {
  const known = Object.fromEntries(Array.from({ length: int(80) }, () => digits(pick([3, 7, 10]))).map((fei) => [fei, factory(fei)]));
  const raw = [...Object.keys(known), ...tokens.slice(0, int(tokens.length)), digits(8)].join(",");
  run("parseFeisParam", { raw, known: Object.keys(known).length }, () => {
    for (const feis of [parseFeisParam(raw), parseFeisParam(raw, known), parseFeisParam(null), parseFeisParam(undefined, known)]) {
      assert.ok(feis.length <= 60 && new Set(feis).size === feis.length && feis.every((f) => /^\d{3,15}$/.test(f)));
    }
    const held = parseFeisParam(raw, known);
    assert.ok(held.every((f) => Object.hasOwn(known, f)));
    if (held.length) {
      const weak = held.filter((_, i) => i % 3 === 0);
      const url = new URL(feisHref(held, weak), "https://local.invalid");
      assert.equal(url.search, "");
      assert.deepEqual(parseFeisLink(url.search, url.hash), { feis: held.join(","), unconfirmed: weak.join(",") });
    }
  });
}
const place = () => [pick([-180, 180, 0, int(3600) / 10 - 180]), pick([-90, 90, 0, int(1800) / 10 - 90])];
for (let i = 0; i < 500; i++) {
  run("greatCircleArc", { from: pick([place(), [NaN, 0], [181, 0], [0, -91], [Infinity, 1]]), to: place(), steps: pick([1, 2, 40, 0, -1, 1.5, NaN]) }, ({ from, to, steps }) => {
    const lines = greatCircleArc(from, to, steps);
    if (!Number.isSafeInteger(steps) || steps < 1 || !Number.isFinite(from[0]) || Math.abs(from[0]) > 180 || Math.abs(from[1]) > 90) assert.deepEqual(lines, []);
    for (const line of lines) {
      assert.ok(line.length > 1);
      line.forEach(([lng, lat], j) => {
        assert.ok(Math.abs(lng) <= 180 && Math.abs(lat) <= 90);
        if (j) assert.ok(Math.abs(lng - line[j - 1][0]) <= 180, `Jumps from ${line[j - 1][0]} to ${lng}`);
      });
    }
  });
}
// ---------- community records ----------
const KINDS = ["manufacturing_watershed", "manufacturing_effluent", "mixed_watershed", "regulatory_cleanup", "mixed_river_burden", "regulatory_records"];
const communityStudy = (fields = {}) => ({ citation: "A et al. (2020)", finding: "Found.", url: "https://doi.org/10.1/x", basis_reviewed: "full_text", ...fields });
const community = (fields = {}) => ({
  id: "place", name: "Place", region: "Region", country: "HR", evidence_kind: "mixed_watershed", feis: [], factory_count: 0, ndc_count: 0, antibiotic_ndc_count: 0,
  key_contaminants: [], summary: "", studies: [communityStudy()], lat: 45, lng: 15, coord_basis: "River reach", ...fields,
});
const without = (record, key) => Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));
/** The second record is at fault, so the message must name it and the field. */
const refusesCommunity = (record, field) => assert.throws(() => validateDataset("communities", [community(), record]), (e) => e.message.includes(`record 2 has a missing or invalid "${field}"`), `accepted, or blamed another field than ${field}`);
const latitudes = () => pick([-90, 0, 90, int(1800001) / 10000 - 90]);
const longitudesOf = () => pick([-180, 0, 180, int(3600001) / 10000 - 180]);
for (const evidence_kind of KINDS) for (const at of [{}, { lat: null, lng: null, coord_basis: null }, { lat: 0, lng: 0 }]) {
  run("community valid", { evidence_kind, ...at }, (fields) => assert.equal(validateDataset("communities", [community(fields)]).length, 1));
}
run("community valid", [], (list) => assert.deepEqual(validateDataset("communities", list), []));
for (const payload of [null, {}, "[]", 0, { 0: community() }]) run("community payload", payload, (p) => assert.throws(() => validateDataset("communities", p), /expected a list/));
for (let i = 0; i < 120; i++) {
  const lat = latitudes(), lng = longitudesOf();
  run("community half coordinates", i % 2 ? { lat, lng: null } : { lat: null, lng }, (at) => {
    // With a basis or without one, half a point is no point, and the empty half is the fault.
    for (const coord_basis of ["Sampled reach", null]) refusesCommunity(community({ ...at, coord_basis }), i % 2 ? "lng" : "lat");
    const absentKey = i % 2 ? "lng" : "lat";
    refusesCommunity(without(community(at), absentKey), absentKey);
  });
  run("community coordinate basis", { lat, lng, coord_basis: pick([null, "", undefined, 0, false, [], {}]) }, (fields) => {
    refusesCommunity(community(fields), "coord_basis");
    refusesCommunity(without(community(fields), "coord_basis"), "coord_basis");
    refusesCommunity(community({ lat: null, lng: null, coord_basis: "A point that is not there" }), "coord_basis");
  });
}
for (const [key, limit] of [["lat", 90], ["lng", 180]]) for (const v of [NaN, Infinity, -Infinity, "0", "", false, [], {}, limit + 0.01, -limit - 0.01]) {
  run("community coordinate", { [key]: v }, (fields) => refusesCommunity(community(fields), key));
}
for (const evidence_kind of [...prototypeKeys, "hasOwnProperty", "antibiotic_hotspot", "Mixed_Watershed", " mixed_watershed", "mixed", "", null, undefined, 1, {}, ["mixed_watershed"]]) {
  run("community evidence kind", String(evidence_kind), () => refusesCommunity(community({ evidence_kind }), "evidence_kind"));
}
const insecure = ["http://doi.org/x", "HTTP://doi.org/x", "ftp://doi.org/x", "javascript:alert(1)", "data:text/html,https://x", "//doi.org/x", "doi.org/x", "https://", "https:/doi.org", "https:// doi.org", " https://doi.org/x",
  "https://doi.org/a b", "https://doi.org/x\njavascript:alert(1)", "https://doi.org/x\n", "xhttps://doi.org", "", null, undefined, 1, {}, ["https://doi.org/x"]];
for (const url of insecure) {
  run("community study URL", String(url), () => {
    refusesCommunity(community({ studies: [communityStudy(), communityStudy({ url })] }), "studies");
    if (url != null) refusesCommunity(community({ studies: [communityStudy({ data_url: url })] }), "studies");
  });
}
for (const basis_reviewed of [...prototypeKeys, "Full_text", "full text", "fulltext", "title", "", null, undefined, true, 1, {}, ["abstract"]]) {
  run("community basis reviewed", String(basis_reviewed), () => refusesCommunity(community({ studies: [communityStudy({ basis_reviewed })] }), "studies"));
}
for (const feis of [null, undefined, "3002837900", 3002837900, {}, { 0: "1", length: 1 }, [""], [null], [undefined], [3002837900], [["1"]], [{ fei: "1" }], [NaN], [false]]) {
  run("community FEIs", feis ?? null, () => {
    refusesCommunity(community({ feis }), "feis");
    if (Array.isArray(feis)) refusesCommunity(community({ feis: ["3002837900", ...feis, "3010630287"] }), "feis");
  });
}

for (let i = 0; i < 60; i++) {
  const ids = [...new Set(Array.from({ length: 1 + int(8) }, () => pick([...hostile, ...prototypeKeys, digits(3)])).filter((v) => typeof v === "string" && v !== ""))];
  if (ids.length === 0) ids.push("place");
  run("community repeated ID", ids, (ids) => {
    const list = ids.map((id) => community({ id }));
    assert.equal(validateDataset("communities", list).length, ids.length, "different IDs were refused");
    const first = int(ids.length);
    const at = first + 1 + int(ids.length - first);
    assert.throws(() => validateDataset("communities", list.toSpliced(at, 0, community({ id: ids[first], name: "Another" }))),
      (e) => e.message.includes(`record ${at + 1} has the same "id" as record ${first + 1}: `), "a repeated ID was accepted, or the wrong record was blamed");
  });
}

/**
 * Places, sites and a cabinet that overlap at random. A river survey may carry sites that it must never pass on.
 * IDs repeat only on request, because validateDataset refuses a communities file that repeats one.
 */
function atlasTrial(repeatIds = false) {
  const pool = [...new Set(Array.from({ length: 6 + int(20) }, () => digits(7 + int(4))))];
  const some = (n) => Array.from({ length: int(n) }, () => pick(pool));
  const hotspots = Array.from({ length: int(4) }, (_, i) => ({ ...hotspot, id: `hot_${i}`, name: `Hotspot ${i}`, country: pick(["IN", "CN"]), summary: "" }));
  const communities = Array.from({ length: 1 + int(12) }, (_, i) => community({ id: !repeatIds || int(8) ? `place_${i}` : pick(["hot_0", "place_0"]), name: `Place ${i}`, country: pick(["HR", "US", "PK"]), evidence_kind: pick(KINDS), feis: some(8) }));
  const factories = Object.fromEntries(pool.filter(() => int(5)).map((fei) => [fei, factory(fei, { hotspot_id: pick([null, null, "hot_0", "hot_1", "hot_9"]) })]));
  return { pool, hotspots, communities, factories, cabinet: [...some(12), ...(int(4) ? [] : [pick([...prototypeKeys, "0", ""])])], unconfirmed: some(6) };
}
for (let i = 0; i < 400; i++) {
  const t = atlasTrial();
  validateDataset("communities", t.communities);
  const regions = unifyAtlasRegions(t.hotspots, t.communities);
  const twice = atlasTrial(true);
  run("unifyAtlasRegions", { hotspots: twice.hotspots.map((h) => h.id), communities: twice.communities.map((c) => [c.id, c.evidence_kind]) }, () => {
    const { hotspots, communities } = twice;
    const regions = unifyAtlasRegions(hotspots, communities);
    const ids = regions.map((r) => r.id);
    assert.deepEqual(ids, [...new Set([...hotspots, ...communities].map((r) => r.id))]);
    for (const r of regions) {
      const h = hotspots.find((x) => x.id === r.id);
      const source = h ?? communities.find((c) => c.id === r.id);
      assert.deepEqual(r, { ...source, kind: h ? "antibiotic_hotspot" : source.evidence_kind }, "a community took the place of a hotspot, or lost a field");
      assert.equal(source.kind, undefined, "the source record was changed");
      assert.equal(ATLAS_GROUPS.filter((g) => inFilter(r, g.id)).length, 1, "a place is in no filter, or in two");
      assert.ok(inFilter(r, "all") && inFilter(r, groupOf(r.kind).id));
    }
    assert.equal(countryCountOf(regions), new Set(regions.map((r) => r.country)).size);
    assert.deepEqual(unifyAtlasRegions(null, undefined), []);
    assert.deepEqual(unifyAtlasRegions(hotspots, null).map((r) => r.id), hotspots.map((h) => h.id));
  });
  run("communitiesByFei", t.communities.map((c) => [c.id, c.evidence_kind, c.feis]), () => {
    const index = communitiesByFei(t.communities);
    for (const fei of [...t.pool, ...prototypeKeys]) {
      assert.deepEqual(index.get(fei) ?? [], t.communities.filter((c) => c.evidence_kind !== "mixed_river_burden" && c.feis.includes(fei)));
    }
    assert.ok(![...index.values()].flat().some((c) => c.evidence_kind === "mixed_river_burden"), "a river survey was tied to a factory");
    assert.equal(communitiesByFei(null).size + communitiesByFei(undefined).size, 0);
  });
  run("linkedPlacesForFeis", { cabinet: t.cabinet, unconfirmed: t.unconfirmed }, () => {
    const excluded = new Set(t.unconfirmed);
    const { communities, regulatoryHubs } = linkedPlacesForFeis(t.cabinet, t.factories, t.hotspots, t.communities, excluded);
    assert.ok(regulatoryHubs.every((p) => p.kind === "regulatory_records"), "a study is listed as a permit summary");
    assert.ok(communities.every((p) => p.kind !== "regulatory_records" && p.kind !== "mixed_river_burden"), "a permit summary or a river survey is listed as a community");
    const confirmed = [...new Set(t.cabinet)].filter((fei) => !excluded.has(fei));
    for (const p of [...communities, ...regulatoryHubs]) {
      assert.ok(p.matchedFeis.length > 0 && p.matchedFeis.every((fei) => confirmed.includes(fei)), "an unconfirmed or foreign site ties a place to the cabinet");
      assert.equal(new Set(p.matchedFeis).size, p.matchedFeis.length);
    }
    // Nothing is left out either: worked out again from the records, place by place.
    const listed = new Set([...communities, ...regulatoryHubs].map((p) => p.id));
    for (const r of regions) {
      const own = confirmed.filter((fei) => (Object.hasOwn(t.factories, fei) && t.factories[fei].hotspot_id === r.id) || t.communities.some((c) => c.id === r.id && c.evidence_kind !== "mixed_river_burden" && c.feis.includes(fei)));
      if (r.kind !== "mixed_river_burden") assert.equal(listed.has(r.id), own.length > 0, r.id);
    }
    // Every site unconfirmed, no site at all, or no file: no place.
    for (const none of [linkedPlacesForFeis(t.cabinet, t.factories, t.hotspots, t.communities, new Set(t.cabinet)), linkedPlacesForFeis([], t.factories, t.hotspots, t.communities), linkedPlacesForFeis(t.cabinet, null, null, null)]) {
      assert.deepEqual(none, { communities: [], regulatoryHubs: [] });
    }
  });
}

/** Reads the address as FactoryMap does, then asks the function that FactoryMap asks. */
function namedRegion(hash, { hotspots, communities, factories }) {
  const link = parseFeisLink("", hash);
  return resolveTracePlace(parseTracePlace(hash), link ? parseFeisParam(link.feis) : [], factories, hotspots, communities)?.id ?? null;
}
for (let i = 0; i < 400; i++) {
  const t = atlasTrial();
  const regions = unifyAtlasRegions(t.hotspots, t.communities);
  const r = pick(regions);
  const own = [...new Set(regionFeis(r, t.factories))].filter((fei) => Object.hasOwn(t.factories, fei));
  run("region trace link", { place: r.id, kind: r.kind, own }, () => {
    if (r.kind === "mixed_river_burden") assert.deepEqual(own, []);
    const hash = (feis, place = r.id) => regionTraceHref(place, feis).slice("/map".length);
    const honest = hash(own);
    assert.equal(parseTracePlace(honest), r.id);
    assert.equal(namedRegion(honest, t), own.length > 0 ? r.id : null);
    if (own.length) assert.deepEqual(parseFeisLink("", honest), { feis: own.slice(0, MAX_MAP_FEIS).join(","), unconfirmed: "" });
    // One foreign or unknown site is enough to take the name away, wherever it stands in the list.
    const foreign = [...Object.keys(t.factories).filter((fei) => !own.includes(fei)), "99999999999"];
    for (const fei of foreign) for (const feis of [[fei], [...own, fei], [fei, ...own]]) assert.equal(namedRegion(hash(feis), t), null, `an edited link tied ${fei} to ${r.id}`);
    for (const other of regions) {
      const theirs = new Set(regionFeis(other, t.factories));
      if (own.some((fei) => !theirs.has(fei))) assert.equal(namedRegion(hash(own, other.id), t), null, `an edited link tied ${r.id}'s sites to ${other.id}`);
    }
    for (const place of prototypeKeys) assert.equal(namedRegion(hash(own, place), t), null);
  });
}
for (const place of [...hostile, "", " ", "Sava", "sava-zapresic", "sava zapresic", "sava_zapresic#x", "sava_zapresic\n", "é", "a".repeat(61), "%", "../x"]) {
  run("trace place", place, (value) => assert.equal(parseTracePlace(`#feis=3002837900&place=${encodeURIComponent(value)}`), /^[a-z0-9_]{1,60}(?![\s\S])/.test(value) ? value : null));
}
for (const hash of ["", "#", "#place=sava_zapresic", "#fei=1&place=sava_zapresic", "#drug=x&feis=1&place=sava_zapresic", "?feis=1&place=sava_zapresic", "#FEIS=1&place=sava_zapresic", "#feis=1", "#feis=1&PLACE=sava_zapresic", "#feis=1&place=", "#feis=1&place=%E0%A4%A"]) {
  run("trace place", hash, (value) => assert.equal(parseTracePlace(value), null));
}
for (let i = 0; i < 240; i++) {
  run("trace place", `${pick(["#", "?", ""])}${pick(["feis", "fei", "drug", ...prototypeKeys])}=${pick(badValues)}&place=${pick([...badValues, "sava_zapresic"])}${pick(["", "&place=x", "#", "%"])}`, (hash) => {
    const place = parseTracePlace(hash);
    assert.ok(place === null || (hash.startsWith("#feis=") && /^[a-z0-9_]{1,60}$/.test(place)));
  });
}
console.log(JSON.stringify({ seed, trials: Object.values(counts).reduce((a, b) => a + b), counts, failures }));
process.exitCode = Object.keys(failures).length ? 1 : 0;
