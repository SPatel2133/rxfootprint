// Run from the repository root with node web/tests/fuzz_web.mjs 42.
// jiti is already locked by the web project. No dev server or network required.
import assert from "node:assert/strict";
import { createJiti } from "jiti";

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
const loader = createJiti(import.meta.url, { fsCache: false });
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
const today = "2026-12-25";
const options = { date: today, organization: "Pharmacy", contact: "Buyer", replyBy: "2027-01-20" };
const counts = {}, failures = {};
function run(group, input, test) {
  counts[group] = (counts[group] ?? 0) + 1;
  try {
    test(input);
  } catch (error) {
    failures[group] = (failures[group] ?? 0) + 1;
    console.log(JSON.stringify({ seed, group, trial: counts[group], input, error: String(error) }));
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
console.log(JSON.stringify({ seed, trials: Object.values(counts).reduce((a, b) => a + b), counts, failures }));
process.exitCode = Object.keys(failures).length ? 1 : 0;
