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
@font-face{font-family:"IBM Plex Mono";src:url(data:font/woff2;base64,${font("/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2")});font-weight:500}
:root{
  --coal:#101113;--ivory:#F3EFE6;--ash:#A8A298;--press:#DC5135;
  --paper:#F6F3EC;--parchment:#EDE8DD;--rule:#D5CEC1;--ink:#141311;--muted:#544F46;
  --serif:Georgia,"Times New Roman",serif;--mono:"IBM Plex Mono",monospace;
}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:500 23px/1.38 Libre,sans-serif;font-variant-numeric:tabular-nums}
header{background:var(--coal);color:var(--ivory);border-bottom:6px solid var(--press);padding:0 52px}
.masthead,.masthead strong,.legend,.legend span,.status,.search{display:flex;align-items:center}
.masthead{height:80px;justify-content:space-between;border-bottom:2px solid #373532;font:500 20px var(--mono);color:var(--ash)}
.masthead strong{gap:13px;color:var(--ivory);font:500 24px var(--mono);letter-spacing:.12em}
.masthead svg{width:40px;height:40px}
h1{font:400 59px/1.1 var(--serif);letter-spacing:-.025em;margin:0;padding:19px 0 28px;white-space:nowrap}
main{margin:30px 52px 0}
.kicker{font:500 18px/1.3 var(--mono);text-transform:uppercase;letter-spacing:.05em;color:var(--muted)}
.panel{background:var(--parchment);border:2px solid var(--rule);border-radius:2px}
.finding{display:grid;grid-template-columns:350px 1fr;align-items:center;padding:36px 30px;margin-bottom:36px}
b{font:400 112px/1 var(--serif);letter-spacing:-.04em}
.finding div{border-left:2px solid var(--rule);padding-left:32px}
p{margin:8px 0 0;font-size:21px;color:var(--muted)}
.bar{display:flex;height:22px;border:2px solid var(--ink);margin:16px 0}
.legend,.search{justify-content:space-between}
.legend span,.status{gap:12px}
em{width:15px;height:15px;display:inline-block;background:var(--color)}
.row{display:grid;grid-template-columns:202px 430px 190px 1fr;align-items:center;height:56px;border-bottom:2px solid var(--rule);font-size:21px;white-space:nowrap}
.row.kicker{height:40px;font-size:17px;border-color:var(--ink);padding-bottom:9px}
.row strong{font-weight:600}
.row small{font:500 17px var(--mono);color:var(--muted);margin-left:12px}
.search{padding:0 14px;margin-right:24px;height:42px}
.search span,.none{color:var(--muted)}
.caption{margin-top:16px;font-size:19px}
.cta{display:inline-block;margin-top:14px;color:var(--ink);border-bottom:2px solid var(--ink);padding-bottom:3px}
.map{display:grid;grid-template-columns:380px 1fr;gap:24px}
.world{background:var(--coal);border-radius:2px}
.metrics{padding:24px}
.metrics b{display:block;margin:8px 0 14px}
.metrics div{font-size:20px;border-top:2px solid var(--rule);padding:10px 0}
.metrics div:last-child{padding-bottom:0}
.mark{border-radius:50%;margin-right:12px}
.mark.exact{background:var(--press)}
.mark.area{border:2px solid var(--ink)}
.audit strong{font:400 40px/1.2 var(--serif);letter-spacing:-.02em}
.index{display:grid;grid-template-columns:repeat(3,1fr);margin-top:14px;padding-top:15px;border-top:2px solid var(--ink)}
.index div+div{border-left:2px solid var(--rule);padding-left:32px}
.index b{display:block;font-size:58px;margin-bottom:6px}
`;
const logo = read("src/app/icon.svg").replace(/<rect width="32"[^>]*\/>/, "").replaceAll("#fff", "currentColor");
const frame = (title, body) => `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:">
<style>${css}</style><header><div class="masthead"><strong>${logo}RXFOOTPRINT</strong><span>rxfootprint.vercel.app</span></div>
<h1>${title}</h1></header><main>${body}</main>`;
const colors = { named: "var(--ink)", checkedNotNamed: "var(--muted)", notCheckedYet: "var(--ash)" };
const dot = (color) => `<em style="--color:${color}"></em>`;
function bar(segments) {
  return `<div class="bar">${segments.map(([, n, color]) => `<i style="flex:${n};background:${color}"></i>`).join("")}</div>
  <div class="legend">${segments.map(([label, n, color]) => `<span>${dot(color)}${label} · ${number(n)}</span>`).join("")}</div>`;
}

const home = frame("Who made the medicine in your cabinet?", `
  <div class="panel finding"><b>${pct}%</b><div>of factory-linked everyday US prescription generics name no active-ingredient maker in ProPublica’s file.
    <p>We have not read any of their FDA labels yet. A label may still name one.</p></div></div>
  <div class="kicker">Active ingredient maker &nbsp;/&nbsp; ${number(base)} factory-linked everyday generics</div>
  ${bar([[API_STATUS_LABEL.named, base - unread, colors.named], [API_STATUS_LABEL.notCheckedYet, unread, colors.notCheckedYet]])}`);

// The listings that the cabinet page itself offers for these searches.
const search = buildSearch(drugs);
const examples = ["Lipitor", "Metformin", "Zoloft", "Ozempic"].map((label) => CABINET_PRESETS.find((p) => p.label === label));
const sample = summarizeCabinet(examples.map((preset) => {
  const d = exampleListing(searchDrugs(search, preset.query), preset);
  assert.ok(d, `No example listing for ${preset.label}`);
  return d;
}), factories);
const cabinet = frame("Check your medicine cabinet", `
  <div class="row kicker"><span>Search</span><span>Example product · NDC</span><span>Linked site</span><span>Ingredient maker</span></div>
  ${sample.perItem.map((item, i) => `<div class="row">
    <div class="panel search">${examples[i].label}<span>→</span></div>
    <div><strong>${escape(item.title)}</strong><small>${item.ndc}</small></div>
    <div class="${item.apiStatus === "unlinked" ? "none" : ""}">${escape(item.countryList.join(", ") || "None on record")}</div>
    <div class="status">${dot(colors[item.makerStatus])}${API_STATUS_LABEL[item.makerStatus]}</div></div>`).join("")}
  <p class="caption">Each row is the most prescribed plain listing for that search in 2025 US Medicaid data. The Lipitor and Zoloft searches show separate generic products.</p>
  <div class="kicker cta">Build your own shareable card →</div>`);

function world() {
  const { features } = JSON.parse(read("public/geo/world-50m.json"));
  const projection = geoNaturalEarth1().fitExtent([[12, 12], [680, 358]], { type: "Sphere" });
  const draw = geoPath(projection).digits(1);
  // The local land rings are already split at the dateline. Project them without spherical re-clipping.
  const project = geoPath(geoTransform({
    point(lng, lat) { this.stream.point(...projection([lng, lat])); },
  })).digits(1);
  const land = features.filter((f) => f.properties.kind.startsWith("land")).map((f) => project(f)).join("");
  const dots = sites.filter(placedAt).map((f) => {
    const [x, y] = projection([f.lng, f.lat]);
    const mark = isExact(f) ? 'fill="var(--press)" stroke="var(--press)"' : 'fill="var(--coal)" stroke="var(--ivory)"';
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.5" ${mark}/>`;
  });
  return `<svg class="world" width="692" height="370">
    <path fill="none" stroke="#32343A" d="${draw(features.find((f) => f.properties.kind === "graticule"))}"/>
    <path fill-rule="evenodd" fill="#252930" stroke="#5A6069" stroke-width=".6" d="${land}"/>${dots.join("")}</svg>`;
}
const map = frame("The factories linked to US generic drugs", `<div class="map">
  <div class="metrics panel"><span class="kicker">Sites mapped</span><b>${number(geo.mapped_count)}<span style="font-size:42px"> / ${number(sites.length)}</span></b>
  <div><em class="mark exact"></em>${number(exact)} at facility or street level</div>
  <div><em class="mark area"></em>${number(geo.by_precision.postal_or_city)} at postal or city level</div>
  <div><em class="mark"></em>${number(geo.unlocated_count)} without coordinates</div></div>${world()}</div>`);

const audit = frame("Audit your hospital or clinic formulary", `
  <div class="panel finding audit"><b>100%</b><div><strong>In your browser. Zero uploads.</strong>
  <p>Match NDCs to factory links and public environmental records. Export a CSV and supplier letters.</p></div></div>
  <div class="kicker">Reference index &nbsp;/&nbsp; ${number(drugs.length)} US prescription products</div>
  <div class="index">
    <div><b>${number(summary.linked_products)}</b>factory-linked products</div>
    <div><b>${number(geo.total_factories)}</b>distinct sites</div>
    <div><b>${number(summary.unlinked_products)}</b>products without a link</div>
  </div>`);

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
        expression: `document.fonts.ready.then(() => ({
          height: document.body.scrollHeight,
          width: document.body.scrollWidth,
          loaded: [...document.fonts].every(f => f.status === "loaded"),
          overflow: [...document.body.querySelectorAll("*")].filter(el =>
            el instanceof HTMLElement && el.clientWidth && el.scrollWidth > el.clientWidth
          ).map(el => el.className || el.tagName)
        }))`,
        returnByValue: true,
        awaitPromise: true,
      });
      const { height, width, loaded, overflow } = result.value;
      assert.ok(loaded, `${name}: fonts failed to load`);
      assert.ok(height <= 630 && width <= 1200, `${name}: body ${width}×${height} exceeds viewport`);
      assert.deepEqual(overflow, [], `${name}: overflowing elements`);
      const png = Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64");
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
      writeFileSync(path.join(dir, name + ".png"), png);
      console.log(`${name}.png 1200×630 (body ${width}×${height}, ${png.length} bytes)`);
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
