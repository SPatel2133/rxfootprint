// Run from web/ with npm run og. Chrome renders only inline markup, bundled fonts and local data.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { geoNaturalEarth1, geoPath, geoTransform } from "d3-geo";
import { createJiti } from "jiti";

const WEB = path.resolve(import.meta.dirname, "..");
const CHROME = [
  process.env.CHROME_PATH,
  process.env.CHROME,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].find((p) => p && existsSync(p));
if (!CHROME) throw new Error("Set CHROME_PATH to a local Chrome executable.");

const load = createJiti(import.meta.url, { fsCache: false });
const { decodeEveryday, validateEverydayPayload } = await load.import("../src/lib/everyday.ts");
const { API_STATUS_LABEL, CABINET_PRESETS, exampleListing, summarizeCabinet } = await load.import("../src/lib/cabinet.ts");
const { buildSearch, searchDrugs } = await load.import("../src/lib/search.ts");
const { isLinked, makerStatus } = await load.import("../src/lib/tiers.ts");
const { geoFrom, placedAt, isExact } = await load.import("../src/lib/map.ts");
const read = (file) => readFileSync(path.join(WEB, file), "utf8");
const data = (name) => JSON.parse(read(`public/data/${name}.json`));
const { everyday_summary: summary, geo_summary: geo } = data("meta");
const factories = data("factories");
const sites = Object.values(factories);
const drugs = [...data("search_index"), ...decodeEveryday(validateEverydayPayload(data("everyday")), factories)];
const linked = drugs.filter(isLinked);
const everyday = linked.filter((d) => !d.is_antibiotic);
const everydayWith = (status) => everyday.filter((d) => makerStatus(d) === status).length;
// The headline and the bar below it share one base: the everyday generics that link to a factory.
const base = summary.non_antibiotic_linked_count;
const unread = summary.non_antibiotic_api_unknown_count;
const pct = (100 * unread / base).toFixed(1);
const exact = geo.by_precision.facility_reported + geo.by_precision.street;
assert.equal(Number(pct), summary.non_antibiotic_api_unknown_pct);
assert.equal(everyday.length, base);
assert.equal(everydayWith("named"), base - unread);
assert.equal(everydayWith("notCheckedYet"), unread, "Some everyday labels have been read. Change the sentence on the home image and the home page.");
assert.equal(drugs.length, summary.total_products);
assert.equal(linked.length, summary.linked_products);
assert.equal(drugs.length - linked.length, summary.unlinked_products);
assert.equal(linked.filter((d) => makerStatus(d) === "named").length, summary.categories.all.api_named);
assert.equal(sites.length, geo.total_factories);
assert.deepEqual(geoFrom(sites).by_precision, geo.by_precision);
assert.equal(sites.filter(placedAt).length, geo.mapped_count);

const number = (n) => n.toLocaleString("en-US");
const escape = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const font = (file) => readFileSync(path.join(WEB, "node_modules/@fontsource" + file)).toString("base64");
const css = `
@font-face{font-family:Libre;src:url(data:font/woff2;base64,${font("-variable/libre-franklin/files/libre-franklin-latin-wght-normal.woff2")});font-weight:100 900}
@font-face{font-family:Plex;src:url(data:font/woff2;base64,${font("/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2")});font-weight:500}
*{box-sizing:border-box}
body{margin:0;background:white;color:#141413;font:500 25px/1.34 Libre;font-variant-numeric:tabular-nums;padding:0 54px 36px}
header,header strong,.legend,.bar,.row,.stat,.audit{display:flex;align-items:center}
header{justify-content:space-between;margin:0 -54px;padding:24px 54px;background:#141413;color:#fff;border-bottom:6px solid #e4f222}
header strong{font-size:31px;letter-spacing:-1.2px;gap:12px}
header svg{width:43px;height:43px}
.small,small{font:500 20px Plex;color:#57534e}
header span{font:500 20px Plex;color:#b8b3ad}
h1{font-size:64px;line-height:1.04;letter-spacing:-2px;margin:26px 0 0;font-weight:600}
.stat{gap:40px;margin:22px 0 24px;background:#141413;color:#fff;border-radius:16px;padding:20px 32px}
b{font-weight:600;letter-spacing:-.04em;line-height:1.03;display:inline-block}
.stat b{font-size:116px;border-bottom:8px solid #e4f222}
.stat div{font-size:25px;letter-spacing:-.4px}
.bar{height:18px;gap:3px;margin:14px 0 13px}
.bar i{height:100%}
.legend{justify-content:space-between;font-size:21px}
.legend span,.status{display:flex;align-items:center;gap:10px}
em{width:14px;height:14px;display:inline-block;border-radius:3px;background:var(--color)}
.row{display:grid;grid-template-columns:215px 405px 190px 1fr;height:58px;border-top:1px solid #e2ded9;font-size:23px}
.row.small{font-size:17px;border:0;height:38px;margin-top:16px}
.row strong{letter-spacing:-.4px;font-weight:600}
.row small{font-size:16px;margin-left:12px}
.search{background:#f4f2f0;padding:5px 13px;border-radius:30px;width:181px;display:flex;justify-content:space-between;align-items:center;font-size:21px}
.search span{color:#57534e}
.status{font-size:21px}
.country{justify-self:start;background:#f0f9ff;color:#075985;padding:4px 12px;border-radius:6px;font-size:21px}
.none{color:#57534e;font-size:21px}
.mark{border-radius:50%;margin-right:14px}
.mark.exact{background:#4338ca}
.mark.area{background:white;border:2.5px solid #0369a1}
.mark.none{background:none}
.cta{display:inline-block;margin-top:12px;font-size:25px;font-weight:600;letter-spacing:-.4px;background:#e4f222;color:#0c0a08;border-radius:30px;padding:8px 20px}
.map h1{margin-inline:-24px;text-align:center}
.world{position:absolute;right:25px;top:208px}
.metrics{margin-top:32px;width:385px;background:#f4f2f0;border-radius:16px;padding:24px 28px}
.metrics b{font-size:100px}
.metrics p{font-size:27px;font-weight:600;letter-spacing:-.6px;margin:4px 0 16px}
.metrics div{font-size:21px;color:#57534e;line-height:1.6}
.audit{gap:32px;margin:24px 0 28px;background:#141413;color:#fff;border-radius:16px;padding:20px 32px}
.audit b{font-size:44px;letter-spacing:-1.4px}
.audit svg{width:92px;height:102px}
.audit div{line-height:1.7}
.chips{display:flex;gap:14px;margin-top:20px}
.chips span{background:#f4f2f0;border-radius:30px;padding:8px 20px;font-size:24px;font-weight:600;letter-spacing:-.4px}
.audit p{margin:4px 0 0;font-size:24px;color:#b8b3ad}
`;
const logo = read("src/app/icon.svg").replace(/<rect width="32"[^>]*\/>/, "");
const frame = (body) => `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:">
<style>${css}</style><header><strong>${logo}RxFootprint</strong><span>rxfootprint.vercel.app</span></header>${body}`;
const colors = { named: "#4338ca", checkedNotNamed: "#57534e", notCheckedYet: "#a8a29e", unlinked: "#e2ded9" };
const dot = (color) => `<em style="--color:${color}"></em>`;
function bar(segments) {
  return `<div class="bar">${segments.map(([, n, color]) => `<i style="flex:${n};background:${color}"></i>`).join("")}</div>
  <div class="legend">${segments.map(([label, n, color]) => `<span>${dot(color)}${label} · ${number(n)}</span>`).join("")}</div>`;
}

const home = frame(`<h1>Who made the medicine<br>in your cabinet?</h1>
  <div class="stat"><b>${pct}%</b><div>of factory-linked everyday US prescription generics name no active-ingredient maker in ProPublica’s file. We have not read any of their FDA labels yet. A label may still name one.</div></div>
  <div class="small">ACTIVE INGREDIENT MAKER  /  THE SAME ${number(base)} FACTORY-LINKED EVERYDAY GENERICS</div>
  ${bar([[API_STATUS_LABEL.named, base - unread, colors.named], [API_STATUS_LABEL.notCheckedYet, unread, colors.notCheckedYet]])}`);

// The listings that the cabinet page itself offers for these searches.
const search = buildSearch(drugs);
const examples = ["Lipitor", "Metformin", "Zoloft", "Ozempic"].map((label) => CABINET_PRESETS.find((p) => p.label === label));
const sample = summarizeCabinet(examples.map((preset) => {
  const d = exampleListing(searchDrugs(search, preset.query), preset);
  assert.ok(d, `No example listing for ${preset.label}`);
  return d;
}), factories);
const cabinet = frame(`<h1>Check your medicine cabinet</h1>
  <div class="row small"><span>SEARCH</span><span>EXAMPLE PRODUCT · NDC</span><span>LINKED SITE</span><span>INGREDIENT MAKER</span></div>
  ${sample.perItem.map((item, i) => `<div class="row">
    <div class="search">${examples[i].label}<span>→</span></div>
    <div><strong>${escape(item.title)}</strong><small>${item.ndc}</small></div>
    <div class="${item.apiStatus === "unlinked" ? "none" : "country"}">${escape(item.countryList.join(", ") || "None on record")}</div>
    <div class="status">${dot(colors[item.makerStatus])}${API_STATUS_LABEL[item.makerStatus]}</div></div>`).join("")}
  <div class="small">Each row is the most prescribed plain listing for that search in 2025 US Medicaid data. The Lipitor and Zoloft searches show separate generic products.</div>
  <div class="cta">Build your own shareable card</div>`);

function world() {
  const { features } = JSON.parse(read("public/geo/world-50m.json"));
  const projection = geoNaturalEarth1().scale(132).translate([364, 233]);
  const draw = geoPath(projection).digits(1);
  // The local land rings are already split at the dateline. Project them without spherical re-clipping.
  const project = geoPath(geoTransform({
    point(lng, lat) { this.stream.point(...projection([lng, lat])); },
  })).digits(1);
  const land = features.filter((f) => f.properties.kind.startsWith("land")).map((f) => project(f)).join("");
  const dots = sites.filter(placedAt).map((f) => {
    const [x, y] = projection([f.lng, f.lat]);
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.5" fill="${isExact(f) ? "#4338ca" : "white"}" stroke="${isExact(f) ? "#4338ca" : "#0369a1"}"/>`;
  });
  return `<svg class="world" width="730" height="377">
    <path fill="none" stroke="#e2ded9" stroke-dasharray="5 6" d="${draw(features.find((f) => f.properties.kind === "graticule"))}"/>
    <path fill-rule="evenodd" fill="#e2ded9" stroke="#d2cecb" stroke-width=".6" d="${land}"/>${dots.join("")}</svg>`;
}
/** The marks that the points on the map wear. A site without coordinates has none. */
const mark = (kind) => `<em class="mark ${kind}"></em>`;
const map = frame(`<div class="map"><h1>The factories linked to US generic drugs</h1>${world()}
  <div class="metrics"><b>${number(geo.mapped_count)}</b><p>of ${number(sites.length)} sites mapped</p>
  <div>${mark("exact")}${number(exact)} at facility or street level<br>${mark("area")}${number(geo.by_precision.postal_or_city)} at postal or city level<br>${mark("none")}${number(geo.unlocated_count)} without coordinates</div></div></div>`);

const audit = frame(`<h1>Audit your hospital or clinic<br>formulary</h1>
  <div class="audit"><svg viewBox="0 0 100 110"><path d="M50 5 Q66 17 94 21 V49 Q94 83 50 105 Q6 83 6 49 V21 Q34 17 50 5Z" fill="none" stroke="#fff" stroke-width="6"/><path d="M30 53 L44 67 L72 38" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/></svg>
  <div><b>100% in your browser. Zero uploads.</b><p>Match NDCs to factory links and public environmental records.</p></div></div>
  <div class="small">REFERENCE INDEX &nbsp;/&nbsp; ${number(drugs.length)} US PRESCRIPTION PRODUCTS</div>
  <div class="chips">${[`${number(summary.linked_products)} factory-linked`, `${number(geo.total_factories)} sites`, `${number(summary.unlinked_products)} no factory link`, "CSV &amp; supplier letters"].map((text) => `<span>${text}</span>`).join("")}</div>`);

async function render() {
  const dir = path.join(WEB, "public/og");
  mkdirSync(dir, { recursive: true });
  const profile = mkdtempSync(path.join(tmpdir(), "rxfootprint-og-"));
  const chrome = spawn(CHROME, [
    "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check",
    "--disable-extensions", "--disable-breakpad", "--disable-crash-reporter", "--disable-background-networking", "--disable-component-update",
    "--disable-sync", "--mute-audio", "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"], detached: true });
  let ws;
  try {
    const endpoint = await new Promise((resolve, reject) => {
      let log = "";
      chrome.once("error", reject);
      chrome.once("exit", () => reject(new Error(log)));
      chrome.stderr.on("data", (chunk) => {
        log = (log + chunk).slice(-20000);
        const url = log.match(/DevTools listening on (ws:\/\/\S+)/)?.[1];
        if (url) resolve(url);
      });
      setTimeout(() => reject(new Error("Chrome startup timeout")), 30000).unref();
    });
    ws = new WebSocket(endpoint);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let id = 0;
    let sessionId;
    // Commands are serial. Ignore events and wait for this command's response.
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout: ${method}`)), 20000);
      ws.onmessage = ({ data }) => {
        const reply = JSON.parse(data);
        if (reply.id !== id) return;
        clearTimeout(timer);
        if (reply.error) reject(new Error(reply.error.message));
        else resolve(reply.result);
      };
      ws.send(JSON.stringify({ id: ++id, method, params, sessionId }));
    });
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    ({ sessionId } = await send("Target.attachToTarget", { targetId, flatten: true }));
    await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 630, deviceScaleFactor: 1, mobile: false });
    const { frameTree } = await send("Page.getFrameTree");
    for (const [name, html] of Object.entries({ home, cabinet, map, audit })) {
      await send("Page.setDocumentContent", { frameId: frameTree.frame.id, html });
      const { result } = await send("Runtime.evaluate", {
        expression: "document.fonts.ready.then(() => document.body.scrollHeight <= 630 && document.body.scrollWidth <= 1200 && [...document.fonts].every(f => f.status === 'loaded'))",
        awaitPromise: true,
      });
      assert.ok(result.value, `${name}: check font loading and layout bounds`);
      const png = Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64");
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
      writeFileSync(path.join(dir, name + ".png"), png);
      console.log(`${name}.png 1200×630 (${png.length} bytes)`);
    }
  } finally {
    ws?.close();
    if (chrome.pid) {
      try {
        process.kill(-chrome.pid, "SIGTERM");
        for (let i = 0; i < 50; i++) {
          await sleep(100);
          process.kill(-chrome.pid, 0);
        }
        process.kill(-chrome.pid, "SIGKILL");
      } catch (err) {
        if (err.code !== "ESRCH") throw err;
      }
    }
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

await render();
