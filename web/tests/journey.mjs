#!/usr/bin/env node
/**
 * Real-browser journey through the production build. No dependencies: it drives
 * headless Chrome over the DevTools protocol with Node's own WebSocket (Node 22+).
 *
 *   npm run build && npm run test:journey
 *
 *   --require-browser   fail, instead of skipping, when Chrome is not installed
 *   --shots <dir>       save a screenshot at each stage
 *   --only <text>       run only the steps whose name holds this text
 *   --live-tiles        draw real OpenFreeMap streets on /map, in place of the empty tiles this script serves
 *   CHROME_PATH         use this browser
 *
 * It starts its own server on a free port and its own Chrome with a throwaway
 * profile. On exit it stops those two process groups and nothing else.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const WEB = path.resolve(import.meta.dirname, "..");
const ROUTES = ["/", "/map", "/audit", "/leaderboard", "/hotspots", "/canada"];
const SIZES = [
  { name: "desktop", width: 1280, height: 900, mobile: false },
  { name: "mobile", width: 390, height: 844, mobile: true },
];
const STEP_TIMEOUT = 20_000;
/** Same window as EXPIRING_SOON_DAYS in src/lib/evidence.ts. */
const EXPIRING_SOON_DAYS = 30;
/** Largest layout shift a page may show while it loads. "Good" is 0.1. */
const MAX_CLS = 0.05;
/** Smallest side of a control on the hotspots and Canada pages, in CSS pixels. Links inside a sentence are exempt, as in WCAG 2.5.8. */
const MIN_TARGET = 32;
/** The first search result starts above this line on both screens, in CSS pixels. */
const FOLD = 800;

const args = process.argv.slice(2);
const shots = args.includes("--shots") ? args[args.indexOf("--shots") + 1] : null;
if (args.includes("--shots") && (!shots || shots.startsWith("--"))) {
  console.error("--shots needs a directory");
  process.exit(2);
}

const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;
const liveTiles = args.includes("--live-tiles");
/** The one outside host, and only for /map. */
const TILE_HOST = "https://tiles.openfreemap.org";

const CHROME = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].find((p) => p && existsSync(p));

if (!CHROME) {
  const required = args.includes("--require-browser");
  console.log(`${required ? "FAIL" : "SKIP"}: Chrome is not installed, so the browser journey did not run.`);
  process.exit(required ? 1 : 0);
}
if (typeof WebSocket === "undefined") {
  console.error("FAIL: this script needs Node 22 or later.");
  process.exit(1);
}
if (!existsSync(path.join(WEB, ".next/BUILD_ID"))) {
  console.error("FAIL: there is no production build. Run `npm run build` first.");
  process.exit(1);
}

const check = (ok, message) => {
  if (!ok) throw new Error(message);
};

// ---------- processes ----------

const children = [];

/** Each child leads its own process group, so stopping it also stops what it started (npx runs next in a child). */
function launch(name, command, argv, options = {}) {
  const child = spawn(command, argv, { stdio: ["ignore", "pipe", "pipe"], detached: true, ...options });
  const entry = { name, child, log: "", failed: null };
  const keep = (chunk) => (entry.log = (entry.log + chunk).slice(-20_000));
  child.stdout.on("data", keep);
  child.stderr.on("data", keep);
  child.on("error", (e) => (entry.failed = e.message));
  child.on("exit", (code, signal) => (entry.failed ??= `exited with ${signal ?? code}`));
  children.push(entry);
  return entry;
}

const signalGroup = ({ child }, signal) => {
  try {
    process.kill(-child.pid, signal); // negative: this child's group only
    return true;
  } catch {
    return false; // already gone
  }
};

async function stopAll() {
  const mine = children.splice(0).filter((c) => c.child.pid);
  for (const c of mine) signalGroup(c, "SIGTERM");
  for (const c of mine) {
    for (let i = 0; i < 50 && signalGroup(c, 0); i++) await sleep(100);
    signalGroup(c, "SIGKILL");
    // Something Chrome started may outlive it and hold these open, which would keep this script running.
    c.child.stdout.destroy();
    c.child.stderr.destroy();
    c.child.unref();
  }
}

async function until(what, probe, timeout = STEP_TIMEOUT) {
  const deadline = Date.now() + timeout;
  let last;
  for (;;) {
    try {
      last = await probe();
      if (last) return last;
    } catch (e) {
      if (e.fatal) throw e;
      last = e.message;
    }
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}${typeof last === "string" ? ` (${last})` : ""}`);
    await sleep(60);
  }
}

const alive = (entry) => {
  if (entry.failed) throw Object.assign(new Error(`${entry.name} ${entry.failed}\n${entry.log}`), { fatal: true });
};

const freePort = () =>
  new Promise((resolve, reject) => {
    const s = createServer().once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

// ---------- DevTools protocol ----------

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", () => reject(new Error("Could not connect to Chrome")), { once: true });
  });
  let nextId = 0;
  const pending = new Map();
  const handlers = new Map();
  ws.addEventListener("message", ({ data }) => {
    const m = JSON.parse(data);
    if (!m.id) return handlers.get(m.sessionId)?.(m.method, m.params);
    const p = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) p?.reject(new Error(`${p.method}: ${m.error.message}`));
    else p?.resolve(m.result);
  });
  ws.addEventListener("close", () => {
    for (const p of pending.values()) p.reject(new Error("Chrome closed the connection"));
    pending.clear();
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject, method });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  return { send, handlers, close: () => ws.close() };
}

/** Runs inside the page. Copies are captured here, so a run never touches the real clipboard. */
const PAGE_HELPERS = `(() => {
  Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { window.__copied = t; } } });
  window.__cls = 0;
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
  }).observe({ type: "layout-shift", buffered: true });
  const visible = (el) => el.getClientRects().length > 0;
  window.__find = (selector, text, root) =>
    [...((root ? document.querySelector(root) : document)?.querySelectorAll(selector) ?? [])].find((el) =>
      visible(el) && (text === null || el.textContent.trim().includes(text) || el.getAttribute("aria-label") === text));
})()`;

/** A fresh browser context per page: nothing is cached or remembered from the page before. */
async function openPage(cdp, origin, size, { scale = 1 } = {}) {
  const { browserContextId } = await cdp.send("Target.createBrowserContext");
  const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank", browserContextId });
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params) => cdp.send(method, params, sessionId);

  const problems = [];
  /** Set by a step that breaks a file on purpose. */
  let expected = null;
  const report = (text, url) => expected && (url ?? text).includes(expected) ? undefined : problems.push(text);
  const requests = new Map();
  let quietSince = Date.now();
  let dataLoaded = 0;
  const finished = (id) => {
    if (!requests.delete(id)) return;
    quietSince = Date.now();
  };
  /** "stub" answers for the tile host with a small style and empty tiles, so a run needs no network. "blocked" refuses it all, "broken" only the tiles. */
  let tiles = "stub";
  const tileRequests = [];
  const answerTiles = async (from, { requestId, request: { url } }) => {
    tileRequests.push(url);
    const say = (body, type) => cdp.send("Fetch.fulfillRequest", {
      requestId, responseCode: 200, body: Buffer.from(body).toString("base64"), responseHeaders: [{ name: "Content-Type", value: type }, { name: "Access-Control-Allow-Origin", value: "*" }],
    }, from);
    const isTile = url.endsWith(".pbf") && !url.includes("/fonts/");
    if (tiles === "live") return cdp.send("Fetch.continueRequest", { requestId }, from);
    if (tiles === "blocked" || (tiles === "broken" && isTile)) return cdp.send("Fetch.failRequest", { requestId, errorReason: "ConnectionRefused" }, from);
    if (url === `${TILE_HOST}/styles/positron`) {
      return say(JSON.stringify({
        version: 8, glyphs: `${TILE_HOST}/fonts/{fontstack}/{range}.pbf`, sources: { openmaptiles: { type: "vector", url: `${TILE_HOST}/planet` } },
        layers: [{ id: "background", type: "background" }, { id: "water", type: "fill", source: "openmaptiles", "source-layer": "water", paint: { "fill-color": "#ddd" } }],
      }), "application/json");
    }
    if (url === `${TILE_HOST}/planet`) return say(JSON.stringify({ tilejson: "3.0.0", tiles: [`${TILE_HOST}/planet/test/{z}/{x}/{y}.pbf`], minzoom: 0, maxzoom: 14 }), "application/json");
    return say("", "application/x-protobuf");
  };
  const catchTiles = (from) => cdp.send("Fetch.enable", { patterns: [{ urlPattern: `${TILE_HOST}/*` }] }, from);
  /** MapLibre loads its tiles in a worker, which is a target of its own. */
  const watchWorker = async ({ sessionId: worker }) => {
    cdp.handlers.set(worker, (method, p) => {
      if (method === "Fetch.requestPaused") answerTiles(worker, p).catch(() => {});
      else if (method === "Runtime.exceptionThrown") problems.push(`Uncaught in a worker: ${p.exceptionDetails.exception?.description ?? p.exceptionDetails.text}`);
      else if (method === "Runtime.consoleAPICalled" && p.type === "error") problems.push(`console.error in a worker: ${p.args.map((a) => a.value ?? a.description ?? a.type).join(" ")}`);
    });
    await Promise.all([catchTiles(worker), cdp.send("Runtime.enable", {}, worker)]).catch(() => {});
    await cdp.send("Runtime.runIfWaitingForDebugger", {}, worker).catch(() => {});
  };
  const isData = (url) => /\/data\/[^?]+\.json/.test(url ?? "");
  cdp.handlers.set(sessionId, (method, p) => {
    if (method === "Fetch.requestPaused") {
      answerTiles(sessionId, p).catch(() => {}); // the page may be gone
    } else if (method === "Target.attachedToTarget") {
      void watchWorker(p);
    } else if (method === "Runtime.exceptionThrown") {
      problems.push(`Uncaught: ${p.exceptionDetails.exception?.description ?? p.exceptionDetails.text}`);
    } else if (method === "Runtime.consoleAPICalled" && (p.type === "error" || p.type === "assert")) {
      problems.push(`console.${p.type}: ${p.args.map((a) => a.value ?? a.description ?? a.type).join(" ")}`);
    } else if (method === "Log.entryAdded" && p.entry.level === "error") {
      report(`Browser error: ${p.entry.text} ${p.entry.url ?? ""}`, p.entry.url);
    } else if (method === "Network.requestWillBeSent") {
      if (p.request.url.endsWith("/maplibre-gl-csp-worker.js")) return; // its end is reported to the worker
      requests.set(p.requestId, { url: p.request.url, loaderId: p.loaderId });
      quietSince = Date.now();
    } else if (method === "Network.responseReceived" && isData(p.response.url)) {
      if (p.response.status >= 400) problems.push(`Data request failed: ${p.response.status} ${p.response.url}`);
      else dataLoaded++;
    } else if (method === "Network.loadingFinished") {
      finished(p.requestId);
    } else if (method === "Network.loadingFailed") {
      const entry = requests.get(p.requestId);
      const url = entry?.url;
      if (isData(url)) report(`Data request failed: ${p.errorText} ${url}`, url);
      finished(p.requestId);
    }
  });

  await Promise.all(["Page.enable", "Runtime.enable", "Log.enable", "Network.enable"].map((m) => send(m)));
  await catchTiles(sessionId);
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
  await send("Emulation.setDeviceMetricsOverride", { width: size.width, height: size.height, deviceScaleFactor: scale, mobile: size.mobile });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: PAGE_HELPERS });

  const evaluate = async (fn, ...values) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", {
      expression: `(${fn})(${values.map((v) => JSON.stringify(v)).join(",")})`, returnByValue: true, awaitPromise: true, userGesture: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };

  const page = {
    size,
    evaluate,
    /** Makes one data file fail, and says so to the checks that would otherwise report it. */
    async breakFile(name) {
      expected = name;
      await send("Network.setBlockedURLs", { urls: [`*${name}*`] });
    },
    /** How the tile host answers from here on. Every address that the page asked of it is in tileRequests. */
    setTiles(mode) {
      tiles = mode;
      if (mode === "blocked" || mode === "broken") expected = TILE_HOST;
    },
    tileRequests,
    async clickAt(x, y) {
      for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 });
    },
    reduceMotion: () => send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] }),
    waitFor: (what, fn, ...values) => until(`${what} [${size.name}]`, () => evaluate(fn, ...values)),
    text: (selector = "body") => evaluate((s) => document.querySelector(s)?.textContent ?? "", selector),
    settled: () => until(
      `the network to go quiet [${size.name}] (left: ${[...requests.values()].map((r) => r.url).join(", ") || "none"})`,
      () => requests.size === 0 && dataLoaded > 0 && Date.now() - quietSince > 300,
    ),
    async goto(route) {
      // Leaving a page can drop its requests without a word from Chrome, so keep only entries from this navigation.
      const { errorText, loaderId } = await send("Page.navigate", { url: origin + route });
      check(!errorText, `Could not open ${route}: ${errorText}`);
      for (const [id, entry] of requests) {
        if (loaderId && entry.loaderId !== loaderId) requests.delete(id);
      }
      await page.waitFor(`${route} to load`, () => document.readyState === "complete");
      await page.settled();
    },
    /** A real mouse click at the middle of the element, which must not be covered by anything else. */
    async click(selector, { text = null, root = null } = {}) {
      const what = `${text ? `"${text}" ` : ""}${selector}`;
      await page.waitFor(what, (s, t, r) => {
        const el = window.__find(s, t, r);
        return Boolean(el && !el.disabled);
      }, selector, text, root);
      const at = await until(`${what} to be clickable [${size.name}]`, () =>
        evaluate(async (s, t, r) => {
          window.__find(s, t, r).scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
          const top = () => window.__find(s, t, r)?.getClientRects()[0]?.top;
          const from = top();
          await new Promise((done) => setTimeout(done, 50));
          if (from !== top()) return null; // still moving
          const el = window.__find(s, t, r);
          const b = el.getClientRects()[0];
          const x = b.left + b.width / 2;
          const y = b.top + b.height / 2;
          const hit = document.elementFromPoint(x, y);
          return hit && (el.contains(hit) || hit.contains(el)) ? { x, y } : null;
        }, selector, text, root));
      for (const type of ["mousePressed", "mouseReleased"]) {
        await send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
      }
    },
    async type(selector, value, root = null) {
      await page.click(selector, { root });
      await send("Input.insertText", { text: value });
    },
    async press(key) {
      const code = { Escape: 27, ArrowDown: 40, Enter: 13 }[key];
      for (const type of ["keyDown", "keyUp"]) {
        await send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code, ...(key === "Enter" && type === "keyDown" ? { text: "\r" } : {}) });
      }
    },
    /** For selects and date inputs, whose pickers are native UI outside the page. */
    async set(selector, value) {
      await page.waitFor(selector, (s) => Boolean(window.__find(s, null)), selector);
      await evaluate((s, v) => {
        const el = window.__find(s, null);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, v);
        el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
      }, selector, value);
    },
    /** Everything the reader must never see, checked at the end of each stage. */
    async clean(stage) {
      const fit = await evaluate(() => {
        const limit = window.innerWidth;
        const width = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
        const wide = width <= limit ? [] : [...document.querySelectorAll("body *")]
          .filter((el) => el.getBoundingClientRect().right > limit + 1)
          .slice(0, 3)
          .map((el) => `<${el.tagName.toLowerCase()} class="${String(el.className?.baseVal ?? el.className).slice(0, 80)}">`);
        return { limit, width, wide };
      });
      // A page that overflows on a phone can widen innerWidth itself, so that is checked too.
      check(fit.limit === size.width, `${stage}: innerWidth is ${fit.limit}, expected ${size.width}`);
      check(fit.width <= fit.limit, `${stage}: scrollWidth ${fit.width} is wider than ${fit.limit}. ${fit.wide.join(" ")}`);
      check(problems.length === 0, `${stage}:\n    ${problems.join("\n    ")}`);
    },
    capture: async ({ x, y, width, height }) => (await send("Page.captureScreenshot", { format: "png", clip: { x, y, width, height, scale: 1 } })).data,
    async shot(name) {
      if (!shots) return;
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      writeFileSync(path.join(shots, `${name}-${size.name}.png`), Buffer.from(data, "base64"));
    },
    /** For the map steps, which are drawn at two pixels per point. */
    async picture(name) {
      if (!shots) return;
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      writeFileSync(path.join(shots, `${size.name}-${name}.png`), Buffer.from(data, "base64"));
    },
    close: async () => {
      cdp.handlers.delete(sessionId);
      await cdp.send("Target.disposeBrowserContext", { browserContextId });
    },
  };
  return page;
}

// ---------- the journey ----------

const includesAll = (text, wanted, where) => {
  for (const w of wanted) check(text.includes(w), `${where} does not show "${w}"`);
};

async function visitRoute(page, route) {
  await page.goto(route);
  check((await page.text("main")).trim().length > 200, `${route} rendered almost nothing`);
  await page.clean(route);
  const cls = await page.evaluate(() => window.__cls);
  check(cls < MAX_CLS, `${route} moved while it loaded: CLS ${cls.toFixed(3)}, limit ${MAX_CLS}`);
  // US pages must not pay for the Canadian index, not even through a prefetched link.
  const canadian = await page.evaluate(() => performance.getEntriesByType("resource").filter((e) => e.name.includes("/data/canada/")).length);
  check((canadian > 0) === (route === "/canada"), `${route} made ${canadian} requests for Canadian data`);
  // The tile host is for /map alone, and even there only once the reader zooms in. The map library loads nowhere else.
  check(page.tileRequests.length === 0, `${route} asked the tile host for ${page.tileRequests[0]}`);
  const withMap = await page.evaluate(async () => {
    const urls = performance.getEntriesByType("resource").map((e) => e.name).filter((u) => /\.(js|css)(\?|$)/.test(u));
    const texts = await Promise.all(urls.map((u) => fetch(u).then((r) => r.text())));
    return urls.filter((_, i) => /maplibre/i.test(texts[i]));
  });
  check((withMap.length > 0) === (route === "/map"), `${route} loaded ${withMap.length} files with MapLibre in them. ${withMap.join(" ")}`);
  await checkNavigation(page, route);
  await page.shot(`route-${route.slice(1) || "home"}`);
}

/** Six links on one line, whole words, inside the screen. */
async function checkNavigation(page, route) {
  const links = await page.evaluate(() => [...document.querySelectorAll("header nav a")].map((a) => {
    const text = [...a.children].find((el) => el.getClientRects().length > 0);
    const b = text.getBoundingClientRect();
    return { text: text.textContent, left: b.left, right: b.right, lines: Math.round(b.height / parseFloat(getComputedStyle(text).lineHeight)), top: a.getBoundingClientRect().top, current: a.getAttribute("aria-current"), href: a.getAttribute("href") };
  }));
  check(links.length === 6 && links[1].href === "/map", `The menu is ${links.map((l) => l.text).join(", ")}`);
  for (const [i, l] of links.entries()) {
    check(l.lines === 1 && l.top === links[0].top, `"${l.text}" in the menu wraps`);
    check(l.left >= 0 && l.right <= page.size.width, `"${l.text}" in the menu leaves the screen`);
    check(i === 0 || l.left - links[i - 1].right >= 6, `"${l.text}" in the menu touches its neighbor`);
    check((l.current === "page") === (l.href === route), `The menu marks the wrong page on ${route}`);
  }
}

/** Visible controls below MIN_TARGET, each with its size. */
const smallControls = (page) =>
  page.evaluate((min) => [...document.querySelectorAll("button, select, input, textarea, summary, a.btn, nav a, [role=button]")]
    .filter((el) => el.getClientRects().length > 0 && !el.closest("footer, svg, .sr-only") && !el.classList.contains("sr-only"))
    .map((el) => ({ el, b: el.getBoundingClientRect() }))
    .filter(({ b }) => b.height < min || b.width < min)
    .map(({ el, b }) => `${el.textContent.trim().slice(0, 30) || el.getAttribute("aria-label")} (${Math.round(b.width)}×${Math.round(b.height)})`), MIN_TARGET);

/** The queries that used to find nothing, a typo, the NDC help and the worked example. */
async function searchLikeAPerson(page, unlinked) {
  await page.goto("/");
  check((await page.text("h1")).trim() === "Who made the medicine in your cabinet?", "The headline does not ask the page's question");
  check(/For [\d.]+% of everyday US prescription generics we could link to a factory/.test(await page.text("main")), "The everyday finding is missing under the headline");
  await page.waitFor("the antibiotic findings strip", (u) => document.querySelector("main").textContent.includes(u), unlinked);
  // The split of the unlinked products, and the label-text links inside the linked ones, read from the data.
  includesAll(await page.text("main"), [unlinked, "the only link is unconfirmed label text"], "The home page");
  const row = "section[aria-label='Results'] li > button";
  const results = (test) => page.waitFor(`results for ${test}`, (s, t) => {
    const rows = [...document.querySelectorAll(s)].map((r) => r.textContent.toLowerCase());
    return rows.length > 0 && rows.every((r) => new RegExp(t).test(r));
  }, row, test);
  await page.type("#q", "ciprofloxacin 500 mg");
  await results("cipro.*500 mg");
  await page.click("button", { text: "Clear search" });
  // The heading and the search panel give up their space, so the first answer needs no scrolling.
  await page.type("#q", "amoxicillin 500 mg");
  await results("amoxicillin.*500 mg");
  const firstResult = await page.evaluate((s) => {
    window.scrollTo({ top: 0, behavior: "instant" });
    return document.querySelector(s).getBoundingClientRect().top;
  }, row);
  check(firstResult > 0 && firstResult < FOLD, `The first result starts at y ${Math.round(firstResult)}, limit ${FOLD}`);
  await page.clean("First result");
  await page.shot("search-first-result");
  await page.click("button", { text: "Clear search" });
  await page.type("#q", "augmentin");
  await results("amoxicillin.*clav");
  await page.shot("search-augmentin");
  await page.click("button", { text: "Clear search" });
  await page.type("#q", "ciprofloxcin 500 mg");
  await page.waitFor("a spelling suggestion", () => document.querySelector("section[aria-label='Results']").textContent.includes("Did you mean"));
  await page.shot("search-typo");
  await page.click("section[aria-label='Results'] button", { text: "ciprofloxacin 500 mg" });
  await results("cipro.*500 mg");
  await page.click("button", { text: "Clear search" });
  await page.click("summary", { text: "Where do I find this on my bottle?" });
  await page.waitFor("the NDC help", () => Boolean(window.__find("h3", "Search by name, strength and form") && window.__find("dt", "FDA-listed, no factory on record")));
  await page.clean("NDC help");
  await page.shot("ndc-help");

  // The worked example opens a product whose label declares every linked site.
  await page.click("section[aria-label='Results'] button", { text: "Worked example" });
  await page.waitFor("the verdict", () => /\d of 5 evidence questions answered by public records/.test(document.querySelector("dialog[open] [aria-label=Verdict]")?.textContent ?? ""));
  await page.waitFor("the roles from the label", () => document.querySelector("dialog[open]").textContent.includes("The current FDA label declares this FEI for"));
  const drawer = await page.text("dialog[open]");
  includesAll(drawer, ["Label declares finished-dose site", "API maker undisclosed", "BSI"], "The worked example");
  const denied = await page.evaluate(() => [...document.querySelectorAll("dialog[open] [id^='site-']")].some((el) => el.textContent.includes("Not specified.")));
  check(!denied, "A site card says its role is not specified although the label above declares it");
  const site = "dialog[open] button[aria-controls^='site-']";
  const open = () => page.evaluate((s) => document.querySelectorAll(`${s}[aria-expanded=true]`).length, site);
  check((await open()) === 0, "A site card starts open");
  await page.click(site);
  check((await open()) === 1, "A site card did not open");
  await page.clean("Open site card");
  await page.click(site);
  check((await open()) === 0, "A site card did not fold");
  await page.clean("Worked example");
  await page.shot("worked-example");
}

async function exploreEverydayDrugs(page) {
  await page.goto("/");
  await page.waitFor("the 5-bar accountability chart", () => document.querySelector("[data-gap-chart='all']") !== null);
  await page.waitFor("the full everyday catalog to load", () => !document.querySelector("main").textContent.includes("loading full everyday catalog"));
  await page.clean("Everyday home");
  await page.shot("everyday-home");

  const catGroup = "[aria-label='Medicine cabinet category']";
  await page.click(`${catGroup} button`, { text: "Pain & fever" });
  await page.waitFor("Pain & fever chart", () => document.querySelector("[data-gap-chart='pain']") !== null);
  includesAll(await page.text("[data-gap-chart='pain']"), ["pain & fever", "Over-the-counter products", "not counted as undisclosed"], "Pain & fever gap chart");

  await page.click(`${catGroup} button`, { text: "Diabetes" });
  await page.waitFor("Diabetes chart", () => document.querySelector("[data-gap-chart='diabetes']") !== null);
  await page.click(`${catGroup} button`, { text: "Mental health" });
  await page.waitFor("Mental health chart", () => document.querySelector("[data-gap-chart='mental_health']") !== null);
  await page.click(`${catGroup} button`, { text: "All drugs" });
  await page.waitFor("All drugs chart", () => document.querySelector("[data-gap-chart='all']") !== null);

  await page.type("#q", "lipitor");
  const row = "section[aria-label='Results'] li > button";
  await page.waitFor("atorvastatin results for lipitor", (s) => {
    const rows = [...document.querySelectorAll(s)].map((r) => r.textContent.toLowerCase());
    return rows.length > 0 && rows.every((r) => r.includes("atorvastatin"));
  }, row);
  await page.click(row);
  await page.waitFor("the everyday drawer verdict", () => /\d of 3 evidence questions answered by public records/.test(document.querySelector("dialog[open] [aria-label=Verdict]")?.textContent ?? ""));
  includesAll(await page.text("dialog[open]"), [
    "of 3 evidence questions", "Label not read", "Antibiotic-only standards", "Does not apply",
    "No independent wastewater standard", "Not tested in this study",
  ], "Atorvastatin drawer");
  await page.clean("Lipitor drawer");
  await page.shot("everyday-drawer-lipitor");
  await page.press("Escape");
  await page.waitFor("Lipitor drawer to close", () => !document.querySelector("dialog[open]"));

  await page.click("button", { text: "Clear search" });
  await page.type("#q", "ibuprofen");
  await page.waitFor("ibuprofen results", (s) => {
    const rows = [...document.querySelectorAll(s)].map((r) => r.textContent.toLowerCase());
    return rows.length > 0 && rows.every((r) => r.includes("ibuprofen"));
  }, row);
  await page.click(row);
  await page.waitFor("EU surface-water standard in ibuprofen drawer", () => document.querySelector("dialog[open]")?.textContent.includes("0.14 µg/L") === true);
  includesAll(await page.text("dialog[open]"), [
    "0.14 µg/L", "not a factory discharge limit", "Directive (EU) 2026/805",
  ], "Ibuprofen drawer");
  await page.clean("Ibuprofen drawer");
  await page.shot("everyday-drawer-ibuprofen");
}

async function traceEverydayAndTri(page) {
  await page.goto("/map");
  await mapReady(page);
  await page.waitFor("the full everyday catalog on map", () => {
    const opt = [...document.querySelectorAll("select[aria-label='Filter by medicine category'] option")].find((o) => o.value === "pain");
    return Boolean(opt && /\(\d/.test(opt.textContent));
  });
  await page.type("#map-q", "ibuprofen");
  await page.waitFor("the ibuprofen bottle picker", () => document.querySelector("[data-product-picker] button") !== null);
  await page.click("[data-product-picker] li button");
  await page.waitFor("an ibuprofen drug trace", () => document.querySelector("[data-drug-trace]")?.textContent.toLowerCase().includes("ibuprofen") === true);
  await atRest(page);
  const tags = await page.evaluate(() => [...document.querySelectorAll(".map-trace-pin")].map((el) => el.textContent));
  for (const t of tags) check(!/BSI certified|Hotspot/i.test(t), `Non-antibiotic trace pin shows antibiotic tag: ${t}`);
  await page.clean("Ibuprofen trace");
  await page.picture("ibuprofen-trace");

  await page.click("button", { text: "Clear search" });
  await page.set("select[aria-label='Filter by environmental records held']", "tri_2025");
  await page.waitFor("12 TRI 2025 sites", () => document.querySelector("[data-panel=list] [role=status]")?.textContent.startsWith("12 sites") === true);
  await page.click(ROW);
  await page.waitFor("the TRI 2025 record in SiteInspector", () => document.querySelector("[data-site] [data-tri-record]") !== null);
  await atRest(page);
  includesAll(await page.text("[data-site] [data-tri-record]"), [
    "site-wide annual estimates", "On-site releases", "Off-site transfers (not releases)",
  ], "TRI SiteInspector record");
  await page.clean("TRI 2025 inspector");
  await page.picture("tri-inspector");
}

async function lookUpDrug(page) {
  await page.goto("/");
  await page.type("#q", "50090-1648");
  const row = "section[aria-label='Results'] li > button";
  await page.waitFor("one result for 50090-1648", (s) => {
    const rows = document.querySelectorAll(s);
    return rows.length === 1 && rows[0].textContent.includes("50090-1648");
  }, row);
  includesAll(await page.text(row), ["A-S Medication Solutions"], "The result row");
  check(!/WHO res|AMRIA|ng\/L/.test(await page.text(row)), "The result row repeats the discharge targets, which belong in the drawer");
  await page.click(row);
  await page.waitFor("the label declarations in the drawer", () => {
    const drawer = document.querySelector("dialog[open]");
    return drawer?.textContent.includes("Declared on FDA label") && !drawer.querySelector("[role=status]");
  });
  includesAll(await page.text("dialog[open]"), ["Label declarations", "WHO 2024", "AMRIA", "A-S Medication Solutions", "Target level in water", "The scale is logarithmic"], "The drawer");
  check(await page.evaluate(() => [...document.querySelectorAll("dialog[open] [role=img][aria-label^='On a log scale']")].some((el) => el.getBoundingClientRect().width > 200)), "The drawer does not draw the discharge target on its scale");
  await page.clean("Drug drawer");
  await page.shot("drawer");

  await page.press("Escape");
  await page.waitFor("Escape to close the drawer", () => !document.querySelector("dialog[open]") && !location.search.includes("ndc="));
  // The label file is cached by now, so the drawer must open complete, with no loading state in between.
  await page.evaluate(() => {
    window.__flashed = false;
    new MutationObserver(() => {
      if (document.querySelector("dialog[open] [role=status]")) window.__flashed = true;
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  await page.click(row);
  await page.waitFor("the drawer to reopen", () => document.querySelector("dialog[open]")?.textContent.includes("Declared on FDA label"));
  check(!(await page.evaluate(() => window.__flashed)), "The drawer showed a loading state for label data it already had");
  await page.clean("Reopened drawer");

  // Back closes the drawer and stays on the page, Forward opens it again, and the close button leaves nothing behind for Back.
  const open = () => Boolean(document.querySelector("dialog[open]")) && location.search.includes("ndc=50090-1648");
  const closed = () => !document.querySelector("dialog[open]") && location.pathname === "/" && !location.search.includes("ndc=");
  await page.waitFor("the product in the address", open);
  await page.evaluate(() => history.back());
  await page.waitFor("Back to close the drawer", closed);
  check((await page.evaluate(() => document.querySelector("#q").value)) === "50090-1648", "Back lost the search");
  await page.evaluate(() => history.forward());
  await page.waitFor("Forward to reopen the drawer", open);
  const before = await page.evaluate(() => history.length);
  await page.click("dialog[open] button", { text: "Close" });
  await page.waitFor("the close button to close the drawer", closed);
  check((await page.evaluate(() => history.length)) === before, "Closing the drawer added a history entry");

  await page.goto("/?ndc=50090-1648");
  await page.waitFor("a linked drawer", open);
  await page.press("Escape");
  await page.waitFor("Escape to close a linked drawer", closed);
  await page.clean("Drawer history");
}

async function searchMisses(page) {
  await page.goto("/?ndc=9999-9999");
  const notice = () => [...document.querySelectorAll("section[aria-label='Results'] [role=status]")].some((el) => el.textContent.includes("NDC not in this index") && el.textContent.includes("9999-9999"));
  await page.waitFor("the missing NDC notice", notice);
  check(!(await page.evaluate(() => document.querySelector("dialog[open]"))), "A missing NDC opened a drawer");
  await page.clean("Missing NDC");
  await page.shot("missing-ndc");
  await page.click("button", { text: "Dismiss" });
  await page.waitFor("the notice to go", () => !document.body.textContent.includes("NDC not in this index") && location.search === "");

  await page.type("#q", "zzzzqqq");
  await page.waitFor("the live region to say there are no results", () => document.querySelector("section[aria-label='Results'] [aria-live=polite]")?.textContent === "No results for zzzzqqq");
  await page.click("button", { text: "Clear search" });
  await page.waitFor("the live region to count results", () => /^[\d,]+ results$/.test(document.querySelector("section[aria-label='Results'] [aria-live=polite]")?.textContent ?? ""));
  await page.clean("No results");
}

/** Opens a term's note, which must fit on the screen and leave the page as it was. */
async function openTerm(page, text) {
  const before = await page.evaluate(() => location.href);
  await page.click("button.term", { text });
  await page.waitFor(`the meaning of ${text}`, () => {
    const b = window.__find("[role=note]", "Read full glossary →")?.getBoundingClientRect();
    return b && b.top >= 0 && b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight;
  });
  check((await page.evaluate(() => location.href)) === before, `The term "${text}" left the page`);
  await page.clean(`Term "${text}"`);
}

/** A code from the other country gets a link across the border, and never a guess. */
async function crossTheBorder(page) {
  const lookFor = async (route, input, code, link, href) => {
    await page.goto(route);
    await page.type(input, code);
    await page.waitFor(`${link} for ${code}`, (l, h) => window.__find("main a", l)?.getAttribute("href") === h, link, href);
  };
  await lookFor("/", "#q", "02292270", "Search Canada", "/canada?q=02292270");
  await page.clean("Canadian code on the US page");
  await page.shot("border-us");
  await page.click("main a", { text: "Search Canada" });
  await page.waitFor("the Canadian product", () => location.pathname === "/canada" && document.querySelector("[data-results] li > button")?.textContent.includes("DIN 02292270"));

  await lookFor("/canada", "#din-q", "0781-1852", "Search US", "/?q=0781-1852");
  check(!(await page.text("main")).includes("07811852"), "A US NDC was read as DIN 07811852");
  check(!(await page.evaluate(() => document.querySelector("[data-results] li > button"))), "A US NDC lists Canadian products");
  await page.clean("US code on the Canadian page");
  await page.shot("border-canada");
  await page.click("main a", { text: "Search US" });
  await page.waitFor("the US product", () => location.pathname === "/" && document.querySelector("section[aria-label='Results'] li > button")?.textContent.includes("0781-1852"));
  await page.clean("Across the border");
}

/** Site cards start closed, so what a reader must not miss has to stand on the closed header. */
async function readClosedCards(page, examples) {
  for (const { ndc, fei, text } of examples) {
    await page.goto(`/?ndc=${ndc}`);
    await page.waitFor(`"${text}" on the closed card of ${fei}`, (f, t) => {
      const card = document.querySelector(`dialog[open] button[aria-controls='site-${f}']`);
      return card?.getAttribute("aria-expanded") === "false" && Boolean(window.__find("span", t, `dialog[open] button[aria-controls='site-${f}']`));
    }, fei, text);
    await page.clean(`Closed card, ${text}`);
  }
}

async function readExplainers(page) {
  await page.goto("/");
  // The meaning opens beside the word, and the page stays where it is.
  await openTerm(page, "PNEC targets");
  await page.shot("term");
  await page.press("Escape");
  await page.waitFor("Escape to close the term", () => !document.querySelector("[role=note]"));
  await openTerm(page, "PNEC targets");
  await page.click("[role=note] a", { text: "Read full glossary →" });
  await page.waitFor("the PNEC entry on screen", () => {
    const top = document.getElementById("glossary-pnec")?.getBoundingClientRect().top;
    return location.pathname === "/hotspots" && top !== undefined && top >= 0 && top < innerHeight;
  });
  await page.settled();
  await page.waitFor("the PNEC entry to stay on screen once the regions load", () => {
    const top = document.getElementById("glossary-pnec").getBoundingClientRect().top;
    return document.querySelector("#regions article") && top >= 0 && top < innerHeight;
  });
  await page.shot("glossary");
  await page.type("input[aria-label='Find a term']", "quantification");
  await page.waitFor("the glossary filter", () => {
    const shown = [...document.querySelectorAll("[id^='glossary-']")].map((el) => el.id);
    return shown.includes("glossary-loq") && !shown.includes("glossary-anda");
  });
  const missing = await page.evaluate(() => [...document.querySelectorAll("nav[aria-label='On this page'] a")].map((a) => a.hash.slice(1)).filter((id) => !document.getElementById(id)));
  check(missing.length === 0, `The page menu points to nothing: ${missing.join(", ")}`);
  const small = [];
  for (const tab of ["Policy & Open Data", "Methods & Standards", "Regions"]) {
    await page.click("[role=tab]", { text: tab });
    await page.waitFor(`the ${tab} tab`, (t) => {
      const panels = [...document.querySelectorAll("[role=tabpanel]")].filter((p) => !p.hidden);
      return panels.length === 1 && document.getElementById(panels[0].getAttribute("aria-labelledby")).textContent === t;
    }, tab);
    small.push(...await smallControls(page));
    await page.clean(`${tab} tab`);
    await page.shot(`tab-${tab.split(" ")[0].toLowerCase()}`);
  }
  check(small.length === 0, `Controls smaller than ${MIN_TARGET}px: ${[...new Set(small)].join(", ")}`);
  // Every region has a button, and choosing one shows its own map and studies.
  const regions = await page.evaluate(() => [...document.querySelectorAll("[aria-label='Choose a hotspot'] button")].map((b) => b.firstElementChild.textContent));
  for (const name of regions) {
    await page.click("[aria-label='Choose a hotspot'] button", { text: name });
    await page.waitFor(`the ${name} studies`, (n) => document.querySelector("#regions article h2")?.textContent.startsWith(n), name);
    await page.shot(`region-${regions.indexOf(name)}`);
  }
  // An address with an anchor opens the tab that holds it, from inside the page and from outside.
  await page.evaluate(() => (location.hash = "#open-data"));
  await page.waitFor("the anchor to open its tab", () => document.getElementById("open-data").getClientRects().length > 0);
  await page.click("button", { text: "Copy BibTeX" });
  await page.waitFor("the citation to be copied", () => window.__copied?.startsWith("@misc{rxfootprint"));
  const broken = await page.evaluate(async () => {
    const links = [...document.querySelectorAll("#open-data a[download]")].map((a) => a.href);
    const status = await Promise.all(links.map((u) => fetch(u).then((r) => r.status)));
    return links.filter((_, i) => status[i] !== 200);
  });
  check(broken.length === 0, `Download links are broken: ${broken.join(", ")}`);
  await page.clean("Explainers");
  for (const id of ["pathway", "who-levels", "policy", "global-rivers", "open-data"]) {
    await page.goto("/leaderboard"); // a new page, so the hash is read on arrival and not as a change
    await page.goto(`/hotspots#${id}`);
    await page.waitFor(`#${id} on screen`, (i) => {
      const b = document.getElementById(i)?.getBoundingClientRect();
      return b && b.height > 0 && b.top >= 0 && b.top < innerHeight;
    }, id);
    await page.shot(`section-${id}`);
  }
  includesAll(await page.text("#policy"), ["121 antibiotics", "National Green Tribunal", "stays the tribunal’s order"], "The policy timeline");
}

/** Canada: a DIN that Excel shortened, the hospital list, a letter in both languages, and the tender questions. */
async function useCanada(page) {
  const small = [];
  const stage = async (name, shot) => {
    small.push(...await smallControls(page));
    await page.clean(`Canada, ${name}`);
    await page.shot(`canada-${shot}`);
  };
  const row = "[data-results] li > button";
  const drawer = "dialog[open]";
  await page.goto("/canada");
  await stage("DIN lookup", "lookup");

  await page.type("#din-q", "2292270");
  await page.waitFor("one result for 2292270", (s) => {
    const rows = document.querySelectorAll(s);
    return rows.length === 1 && rows[0].textContent.includes("DIN 02292270");
  }, row);
  includesAll(await page.text("[data-results]"), ["Restored leading zero(s) stripped by Excel", "SANDOZ CANADA", "Critical / Vulnerable list"], "The DIN result");
  await page.click(row);
  await page.waitFor("the discharge targets in the DIN drawer", (s) => document.querySelector(`${s} table`)?.textContent.includes("AMRIA 2026"), drawer);
  includesAll(await page.text(drawer), [
    "Canada’s public records do not name the factory for this DIN", "SANDOZ CANADA", "02292270", "WHO 2024", "PNEC-MIC", "Critical and Vulnerable Drug List", "Protect continuity of supply",
    "not necessarily the manufacturing site", "Not public in Canada",
  ], "The DIN drawer");
  check(!/more-documented|BSI-certified|leaderboard|safe to switch/i.test(await page.text(drawer)), "The DIN drawer makes a claim that Canadian records cannot support");
  includesAll(await page.text("section[aria-label='Corporate-level reporting']"), ["does not identify this DIN’s factory", "Sandoz", "Partly public"], "The corporate panel");
  check(await page.evaluate(() => document.querySelector("section[aria-label='Corporate-level reporting'] a")?.getAttribute("href") === "/leaderboard"), "The corporate panel does not link to the company list");
  await stage("DIN drawer", "drawer");
  await page.evaluate(() => document.querySelector("section[aria-label='Corporate-level reporting']").scrollIntoView({ block: "center" }));
  await page.shot("canada-corporate");
  await page.press("Escape");
  await page.waitFor("Escape to close the DIN drawer", () => !document.querySelector("dialog[open]") && !location.search.includes("din="));

  // Not on the critical list, and nobody else sells it. The first fact alone would read as "safe to disrupt".
  await page.click("button", { text: "Clear search" });
  await page.type("#din-q", "02304759");
  await page.waitFor("the sole owner of IV ciprofloxacin", (s) => document.querySelectorAll(s).length === 1 && document.querySelector(s).textContent.includes("02304759"), row);
  includesAll(await page.text(row), ["Not on Health Canada list", "Sole DIN owner — protect supply"], "The IV ciprofloxacin row");

  // Neither WHO nor AMRIA lists dalbavancin, so a research value stands apart with its method.
  await page.settled(); // the drawer's link prefetches its page, and leaving in the middle would lose count of it
  await page.goto("/canada?din=02480522");
  await page.waitFor("the research value for dalbavancin", () => document.querySelector("section[aria-label='Research value']")?.textContent.includes("conversion factor 0.004 (equal to dividing by 250); does not use an assessment factor"));
  check(!(await page.evaluate((s) => document.querySelector(`${s} table`), drawer)), "The research value sits in a table of WHO and AMRIA targets");
  await page.evaluate(() => document.querySelector("section[aria-label='Research value']").scrollIntoView({ block: "center" }));
  await stage("research value", "research-value");
  await page.press("Escape");
  await page.waitFor("Escape to close the dalbavancin drawer", () => !document.querySelector("dialog[open]"));

  // The same digits are a US NDC for metronidazole. In Canada they are another drug, outside this index.
  await page.type("#din-q", "02450860");
  await page.waitFor("02450860 to find nothing", (s) => !document.querySelector(s) && document.querySelector("[data-results]").textContent.includes("DIN 02450860 is not in this antibiotic index"), row);
  check(!/metronidazole/i.test(await page.text("[data-results]")), "A Canadian DIN was read as a US product code");
  await stage("DIN outside the index", "missing");

  await page.click("[role=tab]", { text: "DIN formulary audit" });
  await page.click("button", { text: "Load sample Canadian hospital formulary" });
  await page.waitFor("the sample Canadian audit", () => document.querySelector("#din-results")?.textContent.includes("Matched 18 of 18 lines"));
  includesAll(await page.text("#din-results"), [
    "Restored leading zeros on 2 DINs", "Read as DIN 02292270", "Read as DIN 00406716", "Publicly named manufacturing sites", "Not public in Canada, for any DIN from any company", "sole DIN owner", "Not on Health Canada list",
  ], "The Canadian audit");

  const letter = "#din-letters pre[aria-label^='Letter to']";
  const language = "#din-letters [aria-label='Letter language']";
  // Letters start with the largest owner by volume. Ask for the ceftriaxone owner instead.
  const sandoz = await page.evaluate(() => [...document.querySelectorAll("#din-letters select option")].find((o) => o.textContent.startsWith("SANDOZ CANADA"))?.value);
  check(sandoz, "The letters do not offer the DIN owner of 02292270");
  await page.set("#din-letters select", sandoz);
  await page.waitFor("the English letter", (s) => document.querySelector(s)?.textContent.includes("To: SANDOZ CANADA"), letter);
  includesAll(await page.text(letter), ["WHAT WE ARE ASKING FOR", "To: SANDOZ CANADA", "DIN 02292270", "2.3.S.2.1", "2.3.P.3.1", "CONTINUITY OF SUPPLY"], "The English letter");
  await page.click("button", { text: "Français", root: language });
  await page.waitFor("the French letter", (s) => {
    const el = document.querySelector(s);
    return el.lang === "fr-CA" && el.textContent.includes("CE QUE NOUS DEMANDONS");
  }, letter);
  includesAll(await page.text(letter), ["À : SANDOZ CANADA", "DIN 02292270", "2.3.S.2.1", "CONTINUITÉ DE L’APPROVISIONNEMENT"], "The French letter");
  await page.click("#din-letters button", { text: "Copy letter" });
  await page.waitFor("the French letter to be copied", () => window.__copied?.includes("Bonjour,") && !window.__copied.includes("\r"));
  await stage("DIN formulary audit", "audit");
  await page.click("button", { text: "English", root: language });
  await page.waitFor("the letter to return to English", (s) => document.querySelector(s).lang === "en-CA" && document.querySelector(s).textContent.includes("Hello,"), letter);

  // Replies from DIN owners have a register of their own, kept between visits.
  await page.click("summary", { text: "DIN Owner Follow-Up Register" });
  const followUp = "#din-register pre[aria-label^='Follow-up to']";
  await page.waitFor("the Canadian follow-up", (s) => document.querySelector(s)?.textContent.includes("5 evidence items still open"), followUp);
  check(!/\bFEI\b/.test(await page.text(followUp)), "The Canadian follow-up asks for a US facility ID");
  await page.set("#din-register [data-request] select", "refused");
  await page.waitFor("the refusal to reach the follow-up", (s) => document.querySelector(s).textContent.includes("Following up on our unanswered manufacturing evidence request dated"), followUp);
  check(await page.evaluate(() => /1 refusal or non-response on record/.test(document.querySelector("#din-register summary").textContent)), "The register does not count the refusal");
  check(await page.evaluate(() => localStorage.getItem("rxfootprint.register.canada")?.includes('"refused"') && localStorage.getItem("rxfootprint.register.us") === null), "The refusal was not saved in the Canadian register alone");
  await stage("DIN owner register", "register");

  await page.click("[role=tab]", { text: "GPO RFP insert & policy" });
  const insert = "article[aria-label='RFP insert']";
  await page.waitFor("the RFP insert", (s) => document.querySelector(s)?.getClientRects().length > 0, insert);
  includesAll(await page.text(insert), ["not endorsed by HealthPRO", "Manufacturing sites", "10 points in all", "Effluent verification", "No sole-source or clinically critical antibiotic", "Do not rank bidders on what is missing from public records"], "The RFP insert");
  await page.click("button", { text: "Français", root: "[aria-label='RFP insert language']" });
  await page.waitFor("the French RFP insert", (s) => document.querySelector(s).textContent.includes("non approuvé par HealthPRO"), insert);
  includesAll(await page.text("#water-evidence"), ["24.4 million antimicrobial prescriptions", "Drug and Health Product Inspections Database", "Do not divide this figure by a PNEC"], "The Canadian water evidence");
  await stage("GPO RFP insert and policy", "gpo");
  check(small.length === 0, `Controls smaller than ${MIN_TARGET}px: ${[...new Set(small)].join(", ")}`);
}

/** The company list: everyone in the file, the two kinds of review, and the filter for general reports. */
async function readCompanies(page) {
  const companies = readData("companies");
  const general = companies.filter((c) => c.reporting_channel === "general_esg_only").length;
  await page.goto("/leaderboard");
  const shown = (n) => [...document.querySelectorAll("main tbody button[aria-expanded], main ul > li > button[aria-expanded]")].filter((b) => b.getClientRects().length > 0).length === n;
  await page.waitFor(`all ${companies.length} companies`, shown, companies.length);
  includesAll(await page.text("main"), ["14 of 44 companies were reviewed against the AMR Benchmark", "rests on its 2018 edition", "0 of the other 30 publish results against antibiotic limits"], "The company list");
  await page.click("[aria-label='Filter companies'] button", { text: "General ESG only" });
  await page.waitFor(`the ${general} companies with general reports only`, shown, general);
  await page.type("input[aria-label='Find a company']", "J. B. Chemicals");
  await page.waitFor("one company", shown, 1);
  await page.click(page.size.mobile ? "main ul > li > button[aria-expanded]" : "main tbody button[aria-expanded]");
  await page.waitFor("the coverage note", () => /merged into Torrent Pharmaceuticals on 8 July 2026/.test(document.querySelector("main").textContent) && Boolean(window.__find("h3", "Which sites this covers")));
  includesAll(await page.text("main"), ["Claims zero liquid discharge (ZLD)", "A claim is not evidence that an antibiotic limit is met", "nothing here is a Benchmark assessment"], "The company record");
  const small = await smallControls(page);
  check(small.length === 0, `Controls smaller than ${MIN_TARGET}px: ${[...new Set(small)].join(", ")}`);
  await page.clean("Company list");
  await page.shot("companies");
}

/** The kinds of evidence that say least. Each has to carry its own limit on the page. */
async function readWeakEvidence(page, { text, lead, several }) {
  const site = "dialog[open] button[aria-controls^='site-']";
  await page.goto("/?ndc=0781-1852");
  await page.click(site);
  await page.waitFor("the EU register archive", () => {
    const section = document.querySelector("dialog[open] section[aria-label^='EEA E-PRTR historical archive']");
    return section?.getClientRects().length > 0 && section.textContent.includes("Historical archive (2007–2019). Tracks general industrial pollutants only; no antibiotic APIs are reported in E-PRTR.");
  });
  await page.evaluate(() => document.querySelector("dialog[open] section[aria-label^='EEA E-PRTR']").scrollIntoView({ block: "center" }));
  await page.clean("EU register archive");
  await page.shot("eprtr");

  await page.goto(`/?ndc=${text}`);
  await page.waitFor("the label-text tag", (s) => document.querySelector(s)?.textContent.includes("Unconfirmed label-text match"), site);
  await page.click(site);
  await page.waitFor("what a label-text link leaves out", () => document.querySelector("dialog[open]").textContent.includes("We attach no certificate, company reporting, EPA record or regulator’s order of this site to the product"));
  check(!/US EPA record|EPA compliance flag/.test(await page.text("dialog[open]")), "A label-text link shows an EPA record");
  await page.clean("Label-text link");
  await page.shot("label-text");

  for (const ndc of [lead, several]) {
    await page.goto(`/?ndc=${ndc}`);
    await page.waitFor(`the lead for ${ndc}`, () => document.querySelector("dialog[open] section[aria-label='Same-application lead'] li")?.textContent.includes("FEI"));
    const section = await page.text("dialog[open] section[aria-label='Same-application lead']");
    check(section.includes("not a direct NDC site link"), `The lead for ${ndc} reads as a link`);
    check(section.includes("names more than one finished-dose site") === (ndc === several), `The lead for ${ndc} is wrong about how many sites the application names`);
    await page.evaluate(() => document.querySelector("dialog[open] section[aria-label='Same-application lead']").scrollIntoView({ block: "center" }));
    await page.clean(`Same-application lead ${ndc}`);
    await page.shot(ndc === several ? "lead-several" : "lead");
  }
}

/** What a crawler, or a reader without JavaScript, gets. */
async function checkStaticHtml(origin) {
  for (const route of ROUTES) {
    const res = await fetch(origin + route);
    const html = await res.text();
    check(/<h1[^>]*>[^<]{20,}/.test(html), `${route} has no headline in its HTML`);
    check(new RegExp(`<link rel="canonical" href="https?://[^"/]+${route === "/" ? "/?" : route}"`).test(html), `${route} has no canonical address`);
    check(html.includes('property="og:title"'), `${route} has no link preview`);
    check(res.headers.get("permissions-policy") === "camera=(), microphone=(), geolocation=()", `${route} sends no Permissions-Policy`);
    // Live headers, and nothing of the map in the page or its scripts except on /map.
    const csp = Object.fromEntries((res.headers.get("content-security-policy") ?? "").split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1).join(" ")]));
    const map = route === "/map";
    check(csp["connect-src"] === (map ? `'self' ${TILE_HOST}` : "'self'"), `${route} sends connect-src ${csp["connect-src"]}`);
    check(csp["worker-src"] === (map ? "'self'" : "'none'"), `${route} sends worker-src ${csp["worker-src"]}`);
    check(!/blob:/.test(res.headers.get("content-security-policy")), `${route} allows blob: addresses`);
    const files = [...new Set(html.match(/\/_next\/static\/[^"'\\ ]+\.(?:js|css)/g) ?? [])];
    check(files.length > 0, `${route} names no scripts`);
    const texts = await Promise.all(files.map((f) => fetch(origin + f).then((r) => r.text())));
    const found = files.filter((_, i) => /maplibre-gl|maplibregl/i.test(texts[i]));
    check(found.length === 0, `${route} loads MapLibre with the page itself: ${found.join(", ")}`);
    if (!map) check(!/maplibre|openfreemap/i.test(html.replace(/OpenFreeMap street tiles/g, "").replace(/https:\/\/openfreemap\.org\//g, "").replace(/© OpenMapTiles.*?OpenStreetMap/g, "")) || route === "/hotspots", `${route} mentions the map library in its HTML`);
  }
  // The policy of the map belongs to that address alone, however it is written.
  for (const [route, open] of [["/map?fei=1", true], ["/map/", null], ["/map/x", false], ["/maps", false], ["/audit?next=/map", false], ["/data/meta.json", false], ["/_next/static/x.js", false]]) {
    const res = await fetch(origin + route, { redirect: "manual" });
    const sent = res.headers.get("content-security-policy") ?? "";
    if (open === null) check(res.status === 308 && new URL(res.headers.get("location"), origin).pathname === "/map", `${route} answers ${res.status} and does not lead to /map`);
    else check(sent.includes(TILE_HOST) === open && sent.includes("worker-src 'self'") === open && sent !== "", `${route} sends "${sent}"`);
  }
  const worker = await fetch(`${origin}/maplibre-gl-csp-worker.js`);
  check(worker.ok && worker.headers.get("content-security-policy").includes(`connect-src 'self' ${TILE_HOST}`), "The map worker does not carry the policy of /map");
  const home = await (await fetch(origin)).text();
  check(home.includes("Look up everyday US prescription drugs and antibiotics to see which factories"), "The home page introduction is missing from its HTML");
  const hotspots = await (await fetch(`${origin}/hotspots`)).text();
  const data = JSON.parse(hotspots.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)?.[1] ?? "{}");
  check(data["@type"] === "Dataset" && data.distribution.length > 0, "/hotspots has no Dataset structured data");
  check((await (await fetch(`${origin}/robots.txt`)).text()).includes("Sitemap:"), "robots.txt does not name the sitemap");
  const sitemap = await (await fetch(`${origin}/sitemap.xml`)).text();
  check(sitemap.match(/<loc>/g)?.length === ROUTES.length, "The sitemap does not list every page");
}

/** Each summary figure lists exactly the lines it counts, says so, and can be undone. */
async function filterByTile(page) {
  const lines = "#audit-results li > button[aria-controls^='line-']";
  const count = () => page.evaluate((s) => document.querySelectorAll(s).length, lines);
  const all = await count();
  const tiles = await page.evaluate(() => [...document.querySelectorAll("#audit-results [aria-label^='Summary'] button:enabled")].map((b) => ({ label: b.firstElementChild.textContent, n: Number(b.textContent.match(/(\d+) of \d+ lines/)[1]) })));
  check(tiles.some(({ n }) => n > 0 && n < all), "No summary figure narrows the list");
  for (const { label, n } of tiles) {
    await page.click("#audit-results [aria-label^='Summary'] button", { text: label });
    await page.waitFor(`the ${n} lines behind "${label}"`, (s, l, c) =>
      window.__find("#audit-results [aria-label^='Summary'] button", l)?.getAttribute("aria-pressed") === "true"
      && document.querySelectorAll(s).length === c
      && Boolean(window.__find("#audit-results [role=status]", `Showing ${c} ${c === 1 ? "line" : "lines"}`)), lines, label, n);
    if (label === tiles[0].label) {
      await page.clean("Filtered lines");
      await page.shot("audit-filtered");
    }
    await page.click("#audit-results [role=status] button", { text: "Clear filter" });
    await page.waitFor("the filter to clear", (s, c) => document.querySelectorAll(s).length === c && !window.__find("#audit-results [role=status]", "Showing"), lines, all);
  }
}

async function auditFormulary(page) {
  await page.goto("/audit");
  await page.click("button", { text: "Load Sample Hospital Formulary" });
  await page.waitFor("the sample audit", () => document.body.textContent.includes("Matched 25 of 25 lines"));
  const letter = "pre[aria-label^='Letter to']";
  await page.waitFor("a supplier letter", (s) => document.querySelector(s)?.textContent.includes("STRUCTURED REPLY"), letter);
  includesAll(await page.text(letter), ["WHAT WE ARE ASKING FOR", "CONTINUITY OF SUPPLY", "This inquiry does not disrupt active clinical supply", "mutual confidentiality (NDA)"], "The supplier letter");
  // The labeler view reaches every line, with or without a factory. The factory view says what it leaves out.
  includesAll(await page.text("#audit-letters"), ["Letters cover 25 of 25 audited lines"], "The letters");
  const groups = "#audit-letters fieldset";
  const suppliersIn = () => page.evaluate(() => [...document.querySelectorAll("#audit-letters label select option")].map((o) => o.textContent).join("|"));
  const labelers = await suppliersIn();
  await page.click("button", { text: "Linked factory", root: groups });
  // Apart from the list below, so a timeout says whether the press or the letters went missing.
  await page.waitFor("the factory view to be chosen", (g) => window.__find("button", "Linked factory", g)?.getAttribute("aria-pressed") === "true", groups);
  await page.waitFor("the letters by factory", (before) => [...document.querySelectorAll("#audit-letters label select option")].map((o) => o.textContent).join("|") !== before, labelers);
  await page.click("button", { text: "Awarded labeler", root: groups });
  await page.waitFor("the letters by labeler", (before) => [...document.querySelectorAll("#audit-letters label select option")].map((o) => o.textContent).join("|") === before, labelers);

  includesAll(await page.text("#audit-results"), ["EPA / regulatory flag", "of formulary volume", "Comparable, no more-documented option", "Not comparable (missing TE / unlinked)"], "The audit summary");
  await filterByTile(page);
  await openTerm(page, "PNEC");
  check(await page.evaluate(() => window.__find("[role=note] a", "Read full glossary →").target === "_blank"), "The glossary link on the audit page would drop the reader's list");
  await page.press("Escape");
  await page.waitFor("the term to close", () => !document.querySelector("[role=note]"));
  check((await page.text(letter)).length < 8000, "The letter is longer than a page or two");
  check(await page.evaluate(() => Boolean(window.__find("button", "Download product schedule (.csv)"))), "A supplier with several products has no product schedule");
  if (page.size.mobile) {
    const bar = "nav[aria-label='Audit sections']";
    for (const [name, id] of [["Letters", "audit-letters"], ["Register", "audit-register"], ["Results", "audit-results"]]) {
      await page.click(`${bar} button`, { text: name });
      await page.waitFor(`${name} on screen`, (i, b, n) => {
        const top = document.getElementById(i).getBoundingClientRect().top;
        return top >= 0 && top < innerHeight / 2 && document.querySelector(`${b} [aria-current]`)?.textContent === n;
      }, id, bar, name);
      const covered = await page.evaluate((b) => document.querySelector(b).getBoundingClientRect().top < document.querySelector("header").getBoundingClientRect().bottom - 1, bar);
      check(!covered, "The header covers the section switcher");
      await page.shot(`switcher-${name.toLowerCase()}`);
    }
    await page.evaluate(() => (document.getElementById("audit-register").open = false));
  }
  await page.click("button", { text: "Copy P&T brief" });
  await page.waitFor("the brief to be copied", () => window.__copied?.includes("Matched 25 of 25 formulary lines"));
  await page.clean("Audit results");
  await page.shot("audit");

  // Back must close the drawer here too: leaving the page would drop the reader's list.
  await page.click("button[aria-controls]");
  await page.waitFor("the checks before any change", () => /active drug shortages/.test(document.querySelector("section[aria-label='Check before any change']")?.textContent ?? ""));
  await page.click("button", { text: "Factory and evidence" });
  await page.waitFor("the drawer over the audit", () => Boolean(document.querySelector("dialog[open]")));
  check(await page.evaluate(() => location.search === ""), "The audit put a product from the reader's list in the address");
  await page.evaluate(() => history.back());
  await page.waitFor("Back to return to the audit", () => !document.querySelector("dialog[open]") && location.pathname === "/audit" && document.body.textContent.includes("Matched 25 of 25 lines"));
  await page.click("button[aria-controls]");

  // Follow-up register
  const followUp = "pre[aria-label^='Follow-up to']";
  await page.click("summary", { text: "Supplier Follow-Up Register" });
  await page.waitFor("the follow-up request", (s) => document.querySelector(s)?.textContent.includes("5 evidence items still open"), followUp);
  for (const name of ["Export Register CSV", "Export JSON", "Import JSON", "Clear register", "Copy Follow-Up"]) {
    check(await page.evaluate((n) => Boolean(window.__find("button", n)), name), `The register has no visible "${name}" button`);
  }
  const progress = () => page.evaluate(() => window.__find("summary", "Supplier Follow-Up Register").textContent.match(/(\d[\d,]*) of [\d,]+ items evidenced/)?.[1]);
  check((await progress()) === "0", "A new register should have 0 items evidenced");
  const before = await page.text(followUp);
  check(!before.includes("Answered, but we still need the evidence"), "An untouched register already lists a claim");

  await page.set("select[aria-label='Certificate status']", "claimed_not_evidenced");
  await page.waitFor("the claim to reach the follow-up", (s) => document.querySelector(s).textContent.includes("Answered, but we still need the evidence"), followUp);
  const item = "[data-domain='certificate']";
  await page.type("input[placeholder^='File name']", "KM-TEST-1.pdf", item);
  await page.waitFor("the reference to reach the follow-up", (s) => document.querySelector(s).textContent.includes("You referred us to: KM-TEST-1.pdf"), followUp);
  check(await page.evaluate(() => document.querySelector("select[aria-label='Certificate status'] option[value=evidenced]").disabled), "An incomplete item can be marked evidenced");

  await page.set(`${item} input[type=date]`, "2026-01-15");
  const points = await page.evaluate((s) => [...document.querySelectorAll(`${s} label:has(input[type=checkbox])`)].map((l) => l.textContent), item);
  for (const text of points) await page.click("label", { text, root: item });
  await page.waitFor("the item to be complete", () => !document.querySelector("select[aria-label='Certificate status'] option[value=evidenced]").disabled);
  await page.set("select[aria-label='Certificate status']", "evidenced");
  await page.waitFor("the evidenced item to leave the follow-up", (s) => {
    const text = document.querySelector(s).textContent;
    return text.includes("4 evidence items still open") && !text.includes("KM-TEST-1.pdf");
  }, followUp);
  check((await progress()) === "1", "The register did not count the evidenced item");
  await page.click("button", { text: "Copy Follow-Up" });
  await page.waitFor("the follow-up to be copied", () => window.__copied?.includes("4 evidence items still open"));
  await page.clean("Follow-Up Register");
  await page.shot("register");

  // The work is still there after a reload, and clearing it asks first.
  await page.goto("/audit");
  await page.click("button", { text: "Load Sample Hospital Formulary" });
  await page.waitFor("the register to come back", () => /1 of [\d,]+ items evidenced/.test(window.__find("summary", "Supplier Follow-Up Register")?.textContent ?? ""));
  await page.click("summary", { text: "Supplier Follow-Up Register" });
  await page.click("button", { text: "Clear register" });
  await page.click("button", { text: "Yes, clear it" });
  await page.waitFor("an empty register", () => /0 of [\d,]+ items evidenced/.test(window.__find("summary", "Supplier Follow-Up Register").textContent) && localStorage.getItem("rxfootprint.register.us") === null);
  await page.clean("Cleared register");

  if (!page.size.mobile) {
    // Arrow keys move through the suppliers, and Enter opens one.
    const table = "[aria-label='Register by supplier'] tbody";
    await page.evaluate((s) => document.querySelector(`${s} button[tabindex="0"]`).focus(), table);
    const start = await page.evaluate(() => document.activeElement.textContent);
    await page.press("ArrowDown");
    const next = await page.evaluate(() => document.activeElement.textContent);
    check(next !== start, "ArrowDown did not move to another supplier");
    await page.press("Enter");
    await page.waitFor(`${next} to be selected`, (n, s) => document.querySelector(`${s} [aria-current]`)?.textContent === n, next, table);
    await page.waitFor(`the follow-up to switch to ${next}`, (n) => document.querySelector("pre[aria-label^='Follow-up to']")?.getAttribute("aria-label") === `Follow-up to ${n}`, next);
    await page.clean("Keyboard selection");
  }
}

/** A wholesaler export: a title row, item numbers, and NDCs that Excel stripped of their zeros. */
async function auditWholesaler(page) {
  await page.goto("/audit");
  await page.type("#list", "City Hospital\n\nItem #,National Drug Code,Description,Annual Qty\n1000234,781261301,AMOXICILLIN 500MG CAP #100,12800\n1000235,93316005,CEFDINIR 300 MG CAP,2100\n1000236,,amoxicillin 500 mg capsule #30,40\n");
  await page.click("button", { text: "Run audit" });
  await page.waitFor("all three lines to match", () => document.body.textContent.includes("Matched 3 of 3 lines"));
  includesAll(await page.text("#audit-results"), ["Restored leading zero(s) stripped by Excel", "0781-2613", "line 4", "line 6", "Header on row 3"], "The wholesaler audit");
  // The wrong column finds nothing. The right one brings the lines back.
  const ndc = "section[aria-label='Column mapping'] select";
  await page.set(ndc, "0");
  await page.waitFor("the audit to run again on the chosen column", () => document.body.textContent.includes("Matched 0 of 3 lines"));
  await page.clean("Column mapping");
  await page.shot("column-mapping");
  await page.click("button", { text: "Detect again" });
  await page.waitFor("the lines to match again", () => document.body.textContent.includes("Matched 3 of 3 lines"));
}

/** Contract terms in the hospital's list: the renewal comes first, and mixed units are not added up. */
async function auditContracts(page) {
  const soon = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
  await page.goto("/audit");
  await page.type("#list", `ndc,annual_units,contract_number,award_tier,contract_expiry,unit_price,unit_of_measure\n0781-2613,99000,GPO-OLD,Tier 2,2031-01-01,4.10,bottle\n0409-1207,12,GPO-SOON,Tier 1,${soon},9.80,carton\n`);
  await page.click("button", { text: "Run audit" });
  await page.waitFor("both lines to match", () => document.body.textContent.includes("Matched 2 of 2 lines"));
  includesAll(await page.text("#audit-results"), ["Your quantities use different units of measure: bottle, carton", "Contract GPO-SOON", "Renewal window (<180 days)", "Contract columns (5 of 5 found)"], "The contract audit");
  check(!/% of formulary volume/.test(await page.text("#audit-results")), "Cartons and bottles were added up");
  await page.waitFor("the letter for the contract up for renewal", () => document.querySelector("pre[aria-label^='Letter to']")?.textContent.includes("under contract GPO-SOON"));
  await page.click("summary", { text: "Supplier Follow-Up Register" });
  await page.waitFor("the contract in the register", (d) => [...document.querySelectorAll("#audit-register [data-request] input")].map((i) => i.value).join("|").includes(`GPO-SOON|${d}`), soon);
  await page.clean("Contract columns");
  await page.shot("contracts");
}

/** The letters read well without the company file, so the page has to say that it is missing. */
async function auditWithoutCompanies(page) {
  await page.breakFile("companies.json");
  await page.goto("/audit");
  await page.click("button", { text: "Load Sample Hospital Formulary" });
  await page.waitFor("the warning about company summaries", () =>
    [...document.querySelectorAll("[role=alert]")].some((el) => el.textContent.includes("Company disclosure summaries could not be loaded — letters omit corporate reporting context")));
  check(!/pipeline/i.test(await page.text("main")), "An error message speaks to developers");
  await page.shot("no-companies");
}

const readData = (n) => JSON.parse(readFileSync(path.join(WEB, `public/data/${n}.json`), "utf8"));

/** One product for each kind of weak evidence, and how the home page counts the unlinked ones. */
function weakExamples() {
  const drugs = readData("search_index");
  const leads = drugs.filter((d) => d.anda_leads);
  const none = drugs.filter((d) => d.is_antibiotic && d.factories.length === 0).length;
  return {
    text: drugs.find((d) => d.factories.some((f) => f.prose_match_unconfirmed)).ndc,
    lead: leads.find((d) => !d.anda_leads.multi_site).ndc,
    several: leads.find((d) => d.anda_leads.multi_site).ndc,
    unlinked: `${none} with no factory on record (${leads.length} with a same-application lead, ${none - leads.length} with no lead)`,
  };
}

/** A product whose linked site holds a certificate near or past its end date. Read from the data, so a refresh cannot break the test. */
function expiringExample() {
  const read = (n) => JSON.parse(readFileSync(path.join(WEB, `public/data/${n}.json`), "utf8"));
  const factories = read("factories");
  const cutoff = new Date(Date.now() + (EXPIRING_SOON_DAYS - 1) * 86_400_000).toISOString().slice(0, 10);
  for (const drug of read("search_index")) {
    for (const { fei } of drug.factories) {
      const bsi = factories[fei]?.bsi_amr;
      const found = bsi?.certified && (bsi.certificates ?? []).find((c) => c.valid_until && c.valid_until.slice(0, 10) <= cutoff);
      if (found) return { ndc: drug.ndc, number: found.number };
    }
  }
  return null;
}

/** One product for each warning that a closed card must show. Read from the data too. */
function warningExamples() {
  const read = (n) => JSON.parse(readFileSync(path.join(WEB, `public/data/${n}.json`), "utf8"));
  const factories = read("factories");
  const cutoff = new Date(Date.now() + (EXPIRING_SOON_DAYS - 1) * 86_400_000).toISOString().slice(0, 10);
  const wanted = {
    "EPA Compliance Flag": (f) => f.epa_violation_flag,
    // An order is never shown for a site matched only by an unconfirmed address.
    "Indian regulator": (f, site) => !f.unconfirmed_address_match && site?.regulatory_orders?.length > 0,
    "verify renewal": (f, site, drug) => drug.is_antibiotic && (site?.bsi_amr?.certificates ?? []).some((c) => c.valid_until && c.valid_until.slice(0, 10) <= cutoff && c.valid_until.slice(0, 10) >= new Date().toISOString().slice(0, 10)),
    // No certificate at the site so much as mentions the drug.
    "Certificate names other drugs": (f, site, drug) => drug.is_antibiotic && site?.bsi_amr?.certified && site.bsi_amr.certificates?.length > 0
      && !JSON.stringify(site.bsi_amr.certificates).toLowerCase().includes(drug.generic_name.toLowerCase().split(/[^a-z]+/)[0]),
  };
  const found = [];
  for (const [text, test] of Object.entries(wanted)) {
    search: for (const drug of read("search_index")) {
      for (const f of drug.factories) {
        if (!test(f, factories[f.fei], drug)) continue;
        found.push({ ndc: drug.ndc, fei: f.fei, text });
        break search;
      }
    }
  }
  return found;
}

async function checkExpiry(page, { ndc, number }) {
  const BADGE = "Expires .{6,14} — verify renewal|Expired — renewal unverified";
  await page.goto(`/?ndc=${ndc}`);
  await page.waitFor(`the ${number} warning in the drawer`, (b, n) => {
    const text = document.querySelector("dialog[open] [aria-label='Certificates that need a renewal check']")?.textContent;
    return text && new RegExp(b).test(text) && text.includes(n);
  }, BADGE, number);
  await page.clean("Expiry in the drawer");
  await page.shot("expiry-drawer");

  await page.goto("/audit");
  await page.type("#list", ndc);
  await page.click("button", { text: "Run audit" });
  await page.click("button[aria-controls='line-1']");
  await page.waitFor(`the ${number} warning in the audit line`, (b, n) => {
    const text = document.querySelector("#line-1")?.textContent ?? "";
    return new RegExp(b).test(text) && text.includes(n);
  }, BADGE, number);
  await page.shot("expiry-audit");
  await page.waitFor("the renewal question in a letter", (n) => {
    const text = document.querySelector("pre[aria-label^='Letter to']")?.textContent ?? "";
    return text.includes(`Certificate renewal. ${n}`) && text.includes("Has the certificate been renewed?");
  }, number);
  await page.click("button", { text: "Copy P&T brief" });
  await page.waitFor("the renewal question in the brief", (n) =>
    window.__copied?.includes("Certificate renewals to confirm") && window.__copied.includes(n) && window.__copied.includes("Has the certificate been renewed?"), number);
  await page.clean("Expiry in the audit");
}

// ---------- the factory map ----------

const FRAME = "[data-map=globe]";
const ROW = "[data-panel]:not([hidden]) [data-row]";
/** Drawn, and drawn over the whole frame. */
async function mapReady(page) {
  await page.waitFor("the globe to be drawn", (s) => document.querySelector(s)?.dataset.ready === "true", FRAME);
  const [canvas, frame] = await page.evaluate((s) => [`${s} canvas`, s].map((q) => { const b = document.querySelector(q).getBoundingClientRect(); return [b.width, b.height]; }), FRAME);
  check(canvas[0] === frame[0] && canvas[1] === frame[1] && canvas[1] > 300, `The globe is ${canvas.join("×")} in a frame of ${frame.join("×")}`);
}
const atRest = async (page) => {
  let last = null;
  await until(`the map to come to rest [${page.size.name}]`, async () => {
    const now = await page.evaluate((s) => { const d = document.querySelector(s).dataset; return `${d.zoom} ${d.lat} ${d.lng} ${d.street}${d.moving === "true" ? " loading" : ""}`; }, FRAME);
    const same = now === last && !now.includes("loading");
    last = now;
    if (!same) await sleep(700);
    return same;
  });
  return page.evaluate((s) => ({ ...document.querySelector(s).dataset }), FRAME);
};
const summaryText = (page) => page.evaluate(() => document.querySelector("[data-panel=list] [role=status]").textContent);

/** Colors on a small area of the screen, as the reader sees it, each with its share. The page itself reads the picture, so this needs no decoder. */
async function colorsAt(page, clip) {
  const data = await page.capture(clip);
  return page.evaluate(async (src) => {
    const img = new Image();
    img.src = `data:image/png;base64,${src}`;
    await img.decode();
    const c = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height }).getContext("2d");
    c.drawImage(img, 0, 0);
    const { data: px } = c.getImageData(0, 0, img.width, img.height);
    const seen = {};
    for (let i = 0; i < px.length; i += 4) { const k = `${px[i]},${px[i + 1]},${px[i + 2]}`; seen[k] = (seen[k] ?? 0) + 4 / px.length; }
    return seen;
  }, data);
}
const OCEAN = "220,229,238";
const LAND = "255,255,255";

/** Where a point is on the screen. From about zoom 6 the globe is drawn flat, in web Mercator. */
async function pointOnScreen(page, { lat, lng }) {
  const view = await atRest(page);
  const box = await page.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }, FRAME);
  const world = 512 * 2 ** Number(view.zoom);
  const y = (l) => (0.5 - Math.log(Math.tan(Math.PI / 4 + (l * Math.PI) / 360)) / (2 * Math.PI)) * world;
  return { x: box.x + ((lng - Number(view.lng)) / 360) * world, y: box.y + y(lat) - y(Number(view.lat)) };
}

/** What the map steps look for. Read from the data, so a refresh cannot break them. */
function mapExamples() {
  const factories = readData("factories");
  const { geo_summary: geo } = readData("meta");
  const n = (x) => x.toLocaleString("en-US");
  const near = (f) => Math.abs(f.lat - 17.53) < 0.25 && Math.abs(f.lng - 78.24) < 0.3;
  const groups = Object.values(Object.groupBy(Object.values(factories).filter((f) => f.lat !== null && near(f)), (f) => `${f.lat},${f.lng}`));
  const isText = (l) => l.prose_match_unconfirmed || l.linkage_method === "SPL_PROSE_UNIQUE_FEI";
  const drugs = readData("search_index");
  const linked = drugs.find((d) => new Set(d.factories.map((f) => f.fei)).size >= 3 && d.factories.filter((f) => factories[f.fei]?.lat != null).length >= 2);
  return {
    counts: [`${n(geo.mapped_count)} of ${n(geo.total_factories)} sites placed`, `${n(geo.by_precision.facility_reported + geo.by_precision.street)} to facility or street level`, `${n(geo.unlocated_count)} unmapped`],
    total: geo.total_factories, unlocated: geo.unlocated_count,
    shared: groups.sort((a, b) => b.length - a.length)[0],
    product: { ndc: linked.ndc, name: linked.generic_name, feis: [...new Set(linked.factories.map((f) => f.fei))] },
    text: drugs.find((d) => d.factories.length > 0 && d.factories.every(isText)).ndc,
    flagged: Object.values(factories).find((f) => f.epa_violation_flag && ["facility_reported", "street"].includes(f.geo_precision)),
    census: Object.values(factories).find((f) => f.geo_source === "us_census" && drugs.some((d) => d.factories.some((l) => l.fei === f.fei))),
    unmapped: Object.values(factories).find((f) => f.geo_precision === "unlocated" && f.address),
  };
}

async function exploreGlobe(page, x) {
  await page.goto("/map");
  await mapReady(page);
  includesAll(await page.text("[data-count]"), x.counts, "The heading");
  includesAll(await page.text("main"), ["Undisclosed is a gap in the record, not proof of pollution.", "Street map tiles load from OpenFreeMap when zoomed in; searches stay in your browser."], "The legend");
  check((await summaryText(page)).startsWith(`${x.total} sites`), "The list does not hold every site");
  const box = await page.evaluate((s, r) => {
    window.scrollTo({ top: 0, behavior: "instant" });
    const b = document.querySelector("section[aria-label=Map]").getBoundingClientRect();
    const row = document.querySelector(r).getBoundingClientRect();
    return { width: b.width, height: b.height, bottom: b.bottom, row: row.top, rowEnd: row.bottom, rail: document.querySelector("[data-panel=list]").getBoundingClientRect().width };
  }, FRAME, ROW);
  if (page.size.mobile) {
    check(Math.abs(box.height - 380) <= 10, `The map is ${box.height} high`);
    check(box.row > box.bottom && box.rowEnd <= FOLD, `The first site ends at y ${Math.round(box.rowEnd)}, limit ${FOLD}`);
  } else {
    check(Math.abs(box.width - 776) <= 4 && Math.abs(box.height - 660) <= 10 && box.rail === 352, `The map is ${box.width}×${box.height} beside a rail of ${box.rail}`);
  }
  // Land and sea are there, and the Arctic is sea: a ring that wraps the pole the wrong way paints it white.
  const at = await page.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); const d = document.querySelector(s).dataset; return { x: b.x, y: b.y, width: b.width, height: b.height, zoom: Number(d.zoom), lat: Number(d.lat) }; }, FRAME);
  const globe = await colorsAt(page, at);
  check(globe[OCEAN] > 0.12 && globe[LAND] > 0.1, `The globe shows ${Math.round((globe[OCEAN] ?? 0) * 100)}% sea and ${Math.round((globe[LAND] ?? 0) * 100)}% land`);
  // The pole through the same camera as MapLibre's: a sphere of radius r, seen from d above its surface, d being the camera's distance for a 36.87 degree view.
  const r = (512 * 2 ** at.zoom) / (2 * Math.PI * Math.cos((at.lat * Math.PI) / 180));
  const d = at.height / 2 / Math.tan((36.87 * Math.PI) / 360);
  const away = ((90 - at.lat) * Math.PI) / 180;
  const up = (d * r * Math.sin(away)) / (d + r * (1 - Math.cos(away)));
  const pole = await colorsAt(page, { x: at.x + at.width / 2 - 5, y: at.y + at.height / 2 - up - 2, width: 10, height: 5 });
  check((pole[LAND] ?? 0) < 0.05 && pole[OCEAN] > 0.5, `The North Pole is drawn as ${JSON.stringify(pole)}`);
  check(page.tileRequests.length === 0, "The globe asked for street tiles before anyone zoomed in");
  await page.clean("The globe");
  await page.picture("globe");

  // Every link out of the map is a plain one, so the next page gets its own policy.
  await page.evaluate(() => (window.__sameDocument = true));
  await page.click("header nav a", { text: "Audit" });
  await page.waitFor("the audit page in a document of its own", () => location.pathname === "/audit" && document.readyState === "complete" && window.__sameDocument === undefined);
  await page.settled();
  const reached = await page.evaluate((u) => fetch(u).then(() => true, () => false), `${TILE_HOST}/planet`);
  check(!reached && page.tileRequests.length === 0, "/audit can reach the tile host");
}

/** No name of a study region is cut by the edge of the map, at rest and on the way. */
async function regionNamesFit(page, wanted = null) {
  const names = await page.evaluate((s) => {
    const frame = document.querySelector(s).getBoundingClientRect();
    return [...document.querySelectorAll(".map-region > span")].filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility === "visible").map((el) => {
      const range = document.createRange();
      range.selectNodeContents(el); // the words themselves, also where they leave their box
      const b = range.getBoundingClientRect();
      return { name: el.textContent, side: el.parentElement.dataset.side, fits: b.left >= frame.left && b.right <= frame.right && b.top >= frame.top && b.bottom <= frame.bottom, at: [b.left, b.right, frame.left, frame.right].map(Math.round) };
    });
  }, FRAME);
  for (const n of names) check(n.fits, `"${n.name}" (${n.side}) runs from ${n.at[0]} to ${n.at[1]} on a map from ${n.at[2]} to ${n.at[3]}`);
  if (wanted) check(names.some((n) => n.name.includes(wanted)), `The map does not name ${wanted}`);
}

/** Search, filters, the unmapped list and the shortcuts. */
async function filterMap(page, x) {
  await page.goto("/map");
  await mapReady(page);
  await page.type("#map-q", "amoxicillin");
  await page.waitFor("the sites for amoxicillin", (n) => {
    const text = document.querySelector("[data-panel=list] [role=status]").textContent;
    return /^[\d,]+ sites? for “amoxicillin”/.test(text) && parseInt(text.replace(",", ""), 10) < n;
  }, x.total);
  await atRest(page);
  check(page.tileRequests.length === 0, "A search alone asked for street tiles");
  check(await page.evaluate(() => location.search === "" && location.hash === "#drug=amoxicillin"), "The search is not in the address, or not after a hash");
  await page.clean("Filtered map");
  await page.picture("drug-filter");
  await page.click("button", { text: "Clear search" });
  await page.waitFor("every site to come back", (n) => document.querySelector("[data-panel=list] [role=status]").textContent.startsWith(`${n} sites`), x.total);
  await page.set("select[aria-label='Filter by how closely the place is known']", "unlocated");
  await page.waitFor("the unmapped sites", (n) => document.querySelector("[data-panel=list] [role=status]").textContent === `${n} sites`, x.unlocated);
  const bare = await page.evaluate((r) => [...document.querySelectorAll(r)].filter((el) => !/No address|did not resolve/.test(el.textContent)).length, ROW);
  check(bare === 0, `${bare} unmapped sites give no reason`);
  await page.set("select[aria-label='Filter by how closely the place is known']", "");
  await page.set("select[aria-label='Filter by what is on record']", "epa_flagged");
  await page.waitFor("the flagged sites", (r) => [...document.querySelectorAll(r)].every((el) => el.textContent.includes("EPA compliance flag")), ROW);
  await page.set("select[aria-label='Filter by what is on record']", "");
  for (const hub of ["Baddi", "Ahmedabad", "Jinan", "Northern Italy", "New Jersey", "Global"]) {
    await page.click("[aria-label='Go to'] button", { text: hub });
    await page.waitFor(`${hub} to be chosen`, (h) => window.__find("[aria-label='Go to'] button", h).getAttribute("aria-pressed") === "true", hub);
    const view = await atRest(page);
    if (hub !== "Global") check(view.street === "ready", `${hub} has no streets`);
    await regionNamesFit(page, hub === "Baddi" ? "Baddi" : null);
    check(hub === "Global" ? Number(view.zoom) < 3 : Number(view.zoom) >= 7 && Number(view.zoom) <= 9, `${hub} is shown at zoom ${view.zoom}`);
    check(await page.evaluate((r) => document.querySelectorAll(r).length > 0, ROW), `No site is listed for ${hub}`);
  }
  await page.clean("Shortcuts");
}

/** ?ndc= shows the sites of one product, and the drawer on the home page leads there. */
async function followMapLinks(page, x) {
  await page.goto(`/?ndc=${x.product.ndc}`);
  await page.waitFor("the inline mini-map in the drawer", () => Boolean(document.querySelector("dialog[open] [data-mini-map='ready'] svg circle[data-mini-fei]")));
  await page.click("dialog[open] a", { text: "View sites on map" });
  await page.waitFor("the map for the product", (n) => location.pathname === "/map" && location.search === `?ndc=${n}`, x.product.ndc);
  await mapReady(page);
  await page.waitFor("the sites of the product", (r, n) => document.querySelectorAll(r).length === n, ROW, x.product.feis.length);
  const rows = await page.evaluate((r) => [...document.querySelectorAll(r)].map((el) => el.dataset.row).sort(), ROW);
  check(JSON.stringify(rows) === JSON.stringify([...x.product.feis].sort()), `/map?ndc= lists ${rows}`);
  await page.waitFor("the drug trace card", (n) => document.querySelector(`[data-drug-trace="${n}"]`) !== null, x.product.ndc);
  await atRest(page);
  await page.clean("Product link");
  await page.picture("ndc-link");

  // Trace a multi-continent drug (vancomycin 63323-284) with callout pins and stepper.
  await page.goto("/map?ndc=63323-284");
  await mapReady(page);
  await page.waitFor("vancomycin trace card", () => document.querySelector('[data-drug-trace="63323-284"]')?.textContent.includes("API site declared") === true);
  await page.waitFor("vancomycin sites", (r) => document.querySelectorAll(r).length === 5, ROW);
  await atRest(page);
  await sleep(300);
  const pins = await page.evaluate((s) => {
    const frame = document.querySelector(s).getBoundingClientRect();
    const visible = [...document.querySelectorAll(".map-trace-pin")].filter((el) => getComputedStyle(el).visibility === "visible");
    return visible.map((el) => {
      const b = el.getBoundingClientRect();
      return { text: el.textContent, fits: b.left >= frame.left && b.right <= frame.right && b.top >= frame.top && b.bottom <= frame.bottom };
    });
  }, FRAME);
  for (const p of pins) check(p.fits, `Trace pin "${p.text}" leaves the map frame`);
  await page.click(ROW);
  await page.waitFor("the trace stepper", () => document.querySelector("[data-trace-stepper]")?.textContent.includes("Site 1 of 5"));
  await page.click("[data-trace-stepper] button", { text: "Next" });
  await page.waitFor("the next site in the trace", () => document.querySelector("[data-trace-stepper]")?.textContent.includes("Site 2 of 5"));
  await page.clean("Drug trace stepper");

  // Searching a drug name shows the bottle picker, and picking one isolates that NDC.
  await page.goto("/map");
  await mapReady(page);
  await page.type("#map-q", "amoxicillin");
  await page.waitFor("the bottle picker", () => document.querySelector("[data-product-picker] button") !== null);
  await page.click("[data-product-picker] li button");
  await page.waitFor("an isolated drug trace", () => document.querySelector("[data-drug-trace]") !== null);
  await page.clean("Bottle picker trace");

  // Clicking Trace beside a linked drug inside SiteInspector switches to that drug's sites.
  await page.goto(`/map?fei=${x.census.fei}`);
  await page.waitFor("the products of the site", () => Boolean(document.querySelector("[data-site] button[aria-label^='Trace ']")));
  await page.click("[data-site] button[aria-label^='Trace ']");
  await page.waitFor("the list filtered by traced drug", () => document.querySelector("[data-panel=list]:not([hidden])") !== null && document.querySelector("#map-q").value.length > 0);
  await page.clean("Bidirectional trace from site");

  // A link that only label text supports stays marked as unconfirmed.
  await page.goto(`/map?ndc=${x.text}`);
  await page.waitFor("the unconfirmed tag", (r) => { const rows = [...document.querySelectorAll(r)]; return rows.length > 0 && rows.length < 10 && rows.every((el) => el.textContent.includes("Unconfirmed label-text match")); }, ROW);
  // One site, to street level.
  await page.goto(`/map?fei=${x.census.fei}`);
  await page.waitFor("the record of the site", (f) => document.querySelector("[data-site]")?.dataset.site === f, x.census.fei);
  await mapReady(page);
  await page.waitFor("street level", (s) => Number(document.querySelector(s).dataset.zoom) >= 14, FRAME);
  check(Number((await atRest(page)).zoom) <= 15, "A site is shown closer than its point allows");
  includesAll(await page.text("[data-site]"), ["Street address range, not a rooftop"], "The record");
  await page.waitFor("the products of the site", () => Boolean(document.querySelector("[data-site] a[href^='/?q=']")));
  await page.clean("Site link");
  // No point, no flight, and a reason.
  await page.goto(`/map?fei=${x.unmapped.fei}`);
  await page.waitFor("the reason there is no point", () => document.querySelector("[data-site]")?.textContent.includes("did not resolve to one consistent place"));
  await mapReady(page);
  check(Number((await atRest(page)).zoom) < 3, "The map moved for a site that has no point");
  await page.clean("Unmapped site link");
}

/** From the audit, the map opens in a new tab and the product stays out of the request, because it came from the reader's list. */
async function mapFromAudit(page, x) {
  await page.goto("/audit");
  await page.type("#list", x.product.ndc);
  await page.click("button", { text: "Run audit" });
  await page.click("button[aria-controls='line-1']");
  await page.click("#line-1 button", { text: "Factory and evidence" });
  await page.waitFor("the map link in the drawer", () => Boolean(window.__find("dialog[open] a", "View sites on map")));
  const link = await page.evaluate(() => { const a = window.__find("dialog[open] a", "View sites on map"); return `${a.getAttribute("href")} ${a.target}`; });
  check(link === `/map#ndc=${x.product.ndc} _blank`, `The audit links to the map as ${link}`);
  await page.clean("Map link on the audit page");
  await page.goto(`/map#ndc=${x.product.ndc}`);
  await page.waitFor("the sites of the product", (r, n) => document.querySelectorAll(r).length === n, ROW, x.product.feis.length);
}

/** A point that stands for several sites opens a list of them, and each opens its record. */
async function openSharedPoint(page, x) {
  await page.goto("/map");
  await mapReady(page);
  await page.click("[aria-label='Go to'] button", { text: "Patancheru" });
  await page.waitFor("the streets", (s) => document.querySelector(s).dataset.street === "ready", FRAME);
  await atRest(page);
  await page.evaluate(() => document.querySelector("section[aria-label=Map]").scrollIntoView({ block: "center", behavior: "instant" }));
  const { x: left, y: top } = await pointOnScreen(page, x.shared[0]);
  await page.clickAt(left, top);
  const title = `${x.shared.length} sites share this location`;
  await page.waitFor("the sites at the shared point", (t) => document.querySelector("[data-panel=picker] h2")?.textContent === t, title);
  const rows = await page.evaluate((r) => [...document.querySelectorAll(r)].map((el) => el.dataset.row).sort(), ROW);
  check(JSON.stringify(rows) === JSON.stringify(x.shared.map((f) => f.fei).sort()), `The shared point lists ${rows}`);
  await page.clean("Shared point");
  await regionNamesFit(page, "Patancheru");
  await page.picture("shared-point");
  await page.click(ROW);
  await page.waitFor("a record from the list", (f) => document.querySelector("[data-site]")?.dataset.site === f, await page.evaluate((r) => document.querySelector(r)?.dataset.row ?? document.querySelector("[data-site]").dataset.site, ROW));
  includesAll(await page.text("[data-site]"), ["Observed sample discrepancy, not a containment guarantee", title], "The record");
  check(Number((await atRest(page)).zoom) <= 9.01, "A town's point is shown closer than it is known");
  await page.click("[data-site] button", { text: "Back to" });
  await page.waitFor("the shared point again", (t) => document.querySelector("[data-panel=picker] h2")?.textContent === t, title);
  await page.clean("Back at the shared point");
  if (!page.size.mobile) return;
  // The map over the whole screen, and back.
  await page.click("button", { text: "Expand map" });
  await page.waitFor("the map to fill the screen", (w, h) => { const b = document.querySelector("section[aria-label=Map]").getBoundingClientRect(); return b.width === w && b.height === h; }, page.size.width, page.size.height);
  await sleep(500);
  await page.clean("Expanded map");
  await regionNamesFit(page, "Patancheru");
  await page.picture("expanded");
  await page.press("Escape");
  await page.waitFor("the map to shrink", () => document.querySelector("section[aria-label=Map]").getBoundingClientRect().height < 400);
  await page.clean("Closed map");
}

async function inspectSites(page, x) {
  await page.goto(`/map?fei=${x.flagged.fei}`);
  await page.waitFor("the EPA record", () => document.querySelector("[data-site]")?.textContent.includes("EPA Compliance Flag"));
  await mapReady(page);
  await page.waitFor("the products", () => Boolean(document.querySelector("[data-site] a[href^='/?q=']")));
  const next = await page.evaluate(() => [...document.querySelectorAll("main a[href^='/']")].map((a) => a.getAttribute("href")));
  check(next.length > 0, "The record leads to no products");
  await page.waitFor("the streets", (s) => document.querySelector(s).dataset.street === "ready", FRAME);
  await atRest(page);
  if (liveTiles) await sleep(4000); // labels and icons
  await page.clean("Record");
  await page.picture("inspector");
  if (page.size.mobile) return;
  await page.goto(`/map?fei=${x.census.fei}`);
  await page.waitFor("street level", (s) => Number(document.querySelector(s)?.dataset.zoom) >= 14, FRAME);
  await atRest(page);
  if (liveTiles) await sleep(4000);
  await page.clean("Street level");
  await page.picture("street");
}

/** Without the tile host the globe and the list still work, no closer than the bundled map can show. */
async function loseStreets(page, x, how) {
  page.setTiles(how);
  await page.reduceMotion();
  await page.goto(`/map?fei=${x.census.fei}`);
  const NOTICE = "Street map unavailable — globe and site positions still work.";
  await page.waitFor("the notice", (n) => document.querySelector("section[aria-label=Map]").textContent.includes(n), NOTICE);
  await mapReady(page);
  check(Number((await atRest(page)).zoom) <= 5, "The map is closer than the bundled land allows");
  for (let i = 0; i < 2; i++) await page.click("button[aria-label='Zoom in']");
  await page.waitFor("the notice to stay", (n) => document.querySelector("section[aria-label=Map]").textContent.includes(n), NOTICE);
  check(Number((await atRest(page)).zoom) <= 5, "The map zooms past the bundled land");
  await page.clean("No street map");
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.picture(`tiles-${how}`);
  page.setTiles("stub");
  await page.click("button", { text: "Try again" });
  await page.waitFor("the streets to come back", (s, n) => document.querySelector(s).dataset.street === "ready" && !document.querySelector("section[aria-label=Map]").textContent.includes(n), FRAME, NOTICE);
  await page.clean("Streets again");
}

/** In a browser that has no WebGL at all. */
async function useFlatMap(page, x) {
  await page.goto("/map");
  await page.waitFor("the flat map", (n) => document.querySelectorAll("[data-map=flat] circle[data-fei]").length === n, x.total - x.unlocated);
  check((await summaryText(page)).startsWith(`${x.total} sites`), "The flat map comes without the full list");
  await page.clean("Flat map");
  await page.picture("fallback");
  await page.type("#map-q", x.product.ndc);
  await page.waitFor("the other sites to fade", (n) => { const full = [...document.querySelectorAll("[data-map=flat] circle")].filter((c) => c.getAttribute("opacity") === "1"); return full.length > 0 && full.length <= n; }, x.product.feis.length);
  await page.click(ROW);
  await page.waitFor("a record", () => Boolean(document.querySelector("[data-site]")));
  check(!(await page.evaluate(() => window.__find("[data-site] button", "Zoom to site"))), "The flat map offers to zoom");
  await page.clean("Record beside the flat map");
}

async function main() {
  if (shots) mkdirSync(shots, { recursive: true });
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const profile = mkdtempSync(path.join(tmpdir(), "rxfootprint-journey-"));
  process.once("exit", () => rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })); // also after Ctrl-C
  const failures = [];
  try {
    const srv = launch("next start", "npx", ["next", "start", "-p", String(port), "-H", "127.0.0.1"], { cwd: WEB });
    const browse = async (name, dir, ...flags) => {
      const chrome = launch(name, CHROME, [
      "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${path.join(profile, dir)}`, "--no-first-run", "--no-default-browser-check",
      "--disable-extensions", "--disable-breakpad", "--disable-crash-reporter", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--mute-audio", ...flags, "about:blank",
      ]);
      return connect(await until(`${name} to start`, () => {
        alive(chrome);
        return chrome.log.match(/DevTools listening on (ws:\/\/\S+)/)?.[1];
      }, 30_000));
    };
    // The software renderer lets the globe run on a machine with no GPU.
    const cdp = await browse("Chrome", "main", "--enable-unsafe-swiftshader");
    await until("the server to start", async () => {
      alive(srv);
      return (await fetch(origin)).ok;
    }, 60_000);

    const step = async (name, size, run, { browser = cdp, scale } = {}) => {
      if (only && !name.includes(only)) return;
      const started = Date.now();
      let page;
      try {
        page = await openPage(browser, origin, size, { scale });
        if (liveTiles) page.setTiles("live");
        await run(page);
        console.log(`  ok    ${name} [${size.width}×${size.height}] ${Date.now() - started} ms`);
      } catch (e) {
        failures.push(name);
        console.log(`  FAIL  ${name} [${size.width}×${size.height}]\n    ${e.message}`);
        await page?.shot(`failed-${failures.length}`).catch(() => {});
      } finally {
        await page?.close().catch(() => {});
      }
    };

    try {
      await checkStaticHtml(origin);
      console.log("  ok    prerendered HTML, metadata and headers");
    } catch (e) {
      failures.push("prerendered HTML");
      console.log(`  FAIL  prerendered HTML, metadata and headers\n    ${e.message}`);
    }

    const expiring = expiringExample();
    const warnings = warningExamples();
    const weak = weakExamples();
    console.log(`  info  closed-card warnings with an example in the data: ${warnings.map((w) => `${w.text} (${w.ndc})`).join(", ") || "none"}`);
    for (const size of SIZES) {
      for (const route of ROUTES) await step(`visit ${route}`, size, (p) => visitRoute(p, route));
      await step("look up 50090-1648 and read its label", size, lookUpDrug);
      await step("search the way people type", size, (p) => searchLikeAPerson(p, weak.unlinked));
      await step("explore everyday drugs and categories", size, exploreEverydayDrugs);
      await step("read the company list", size, readCompanies);
      await step("see what weak evidence leaves open", size, (p) => readWeakEvidence(p, weak));
      await step("search for what is not there", size, searchMisses);
      await step("follow a code across the border", size, crossTheBorder);
      await step("see every warning on closed site cards", size, (p) => readClosedCards(p, warnings));
      await step("follow a term to the explainers", size, readExplainers);
      await step("audit the sample formulary and follow up", size, auditFormulary);
      await step("audit a wholesaler export and correct a column", size, auditWholesaler);
      await step("audit a list with contract terms", size, auditContracts);
      await step("audit while the company file is down", size, auditWithoutCompanies);
      await step("look up a DIN, audit in two languages and open the RFP insert", size, useCanada);
      if (expiring) await step(`warn that ${expiring.number} needs renewal`, size, (p) => checkExpiry(p, expiring));
    }
    const x = mapExamples();
    const bare = await browse("Chrome without WebGL", "bare", "--disable-gpu", "--disable-3d-apis", "--disable-software-rasterizer");
    for (const size of SIZES) {
      const map = (name, run, options) => step(`map: ${name}`, size, (p) => run(p, x), { scale: 2, ...options });
      await map("see the globe and leave it", exploreGlobe);
      await map("search, filter and jump", filterMap);
      await map("follow links to a product and to a site", followMapLinks);
      await map("follow a link from the audit", mapFromAudit);
      await map("open a point that several sites share", openSharedPoint);
      await map("read a site at street level", inspectSites);
      await map("trace everyday drug and inspect TRI 2025", traceEverydayAndTri);
      await map("carry on with the tile host blocked", (p) => loseStreets(p, x, "blocked"));
      await map("carry on when only the tiles fail", (p) => loseStreets(p, x, "broken"));
      await map("use the flat map without WebGL", useFlatMap, { browser: bare });
    }
    bare.close();
    if (!expiring) console.log("  skip  certificate renewal warning: no certificate in the data is near its end date");
    cdp.close();
    alive(srv);
  } finally {
    await stopAll();
  }
  return failures.length;
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => void stopAll().finally(() => process.exit(1)));
}

try {
  const failed = await main();
  console.log(failed ? `\nFAIL: ${failed} step(s) failed.` : "\nPASS: the browser journey is clean.");
  process.exitCode = failed ? 1 : 0;
} catch (e) {
  console.error(`FAIL: ${e.message}`);
  process.exitCode = 1;
}
