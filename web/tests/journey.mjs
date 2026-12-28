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
const ROUTES = ["/", "/cabinet", "/map", "/audit", "/leaderboard", "/hotspots", "/canada"];
const SIZES = [
  { name: "desktop", width: 1280, height: 900, mobile: false },
  { name: "mobile", width: 390, height: 844, mobile: true },
];
const STEP_TIMEOUT = 20_000;
/** Same window as EXPIRING_SOON_DAYS in src/lib/evidence.ts. */
const EXPIRING_SOON_DAYS = 30;
/** Largest layout shift a page may show while it loads. "Good" is 0.1. */
const MAX_CLS = 0.05;
/** The narrowest phone, for the pages that people open from a shared link. */
const SMALL = { name: "small", width: 320, height: 568, mobile: true };
/** Link previews. The other pages use the home page's image. */
const OG_IMAGES = { "/": "/og/home.png", "/cabinet": "/og/cabinet.png", "/map": "/og/map.png", "/audit": "/og/audit.png" };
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
  /** Every address, header and body the page sent, as the server gets it. Chrome keeps what stands after "#" to itself. */
  const sent = [];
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
      sent.push(JSON.stringify([p.request.url, p.request.headers, p.request.postData ?? ""]));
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
    /** Makes data files answer with an error, as a server in trouble does, until answerAgain. */
    async refuseFiles(names, status = 503) {
      const { identifier } = await send("Page.addScriptToEvaluateOnNewDocument", {
        source: `{ const get = window.fetch; window.__refuse = true; window.fetch = (u, o) => window.__refuse && ${JSON.stringify(names)}.some((n) => String(u?.url ?? u).includes(n)) ? Promise.resolve(new Response("", { status: ${status} })) : get(u, o); }`,
      });
      return () => send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
    },
    answerAgain: () => evaluate(() => { window.__refuse = false; }),
    /** Holds one data file back, so that what the page says in the meantime can be read. */
    async delayFile(name, ms) {
      const { identifier } = await send("Page.addScriptToEvaluateOnNewDocument", {
        source: `{ const get = window.fetch; window.fetch = (u, o) => String(u?.url ?? u).includes(${JSON.stringify(name)}) ? new Promise((go) => setTimeout(go, ${ms})).then(() => get(u, o)) : get(u, o); }`,
      });
      return () => send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
    },
    async repairFile() {
      await send("Network.setBlockedURLs", { urls: [] });
    },
    /** A narrower phone, for one step. */
    async narrow(width) {
      await send("Emulation.setDeviceMetricsOverride", { width, height: size.height, deviceScaleFactor: scale, mobile: true });
    },
    /** How the tile host answers from here on. Every address that the page asked of it is in tileRequests. */
    setTiles(mode) {
      tiles = mode;
      if (mode === "blocked" || mode === "broken") expected = TILE_HOST;
    },
    tileRequests,
    sent,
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
      const code = { Escape: 27, ArrowDown: 40, Enter: 13, Tab: 9 }[key];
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

/**
 * Follows a link to another part of the same page. After a press that names itself in the address, Next.js writes that address
 * once more, about 2 ms later, and undoes a hash set in between. No reader is that quick, but this script is.
 */
async function followHash(page, hash) {
  await sleep(100);
  await page.evaluate((h) => { location.hash = h; }, hash);
}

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
  const withMap = await mapLibraryFiles(page);
  check((withMap.length > 0) === (route === "/map"), `${route} loaded ${withMap.length} files with MapLibre in them. ${withMap.join(" ")}`);
  if (route === "/") await checkHeroGlobe(page);
  await checkNavigation(page, route);
  await page.shot(`route-${route.slice(1) || "home"}`);
}

/** The scripts and styles on the page that hold MapLibre. Their names are hashes, so this reads what is in them. */
const mapLibraryFiles = (page) => page.evaluate(async () => {
  const urls = performance.getEntriesByType("resource").map((e) => e.name).filter((u) => /\.(js|css)(\?|$)/.test(u));
  const texts = await Promise.all(urls.map((u) => fetch(u).then((r) => r.text())));
  return urls.filter((_, i) => /maplibre/i.test(texts[i]));
});

/** The home page's globe is drawn on a plain canvas, so it must be there although no map library is. */
async function checkHeroGlobe(page) {
  const globe = () => page.evaluate(() => {
    const all = document.querySelectorAll("canvas[data-hero-globe]");
    const c = all[0];
    if (!c || !c.width || !c.height) return { count: all.length, width: 0, height: 0, inked: false };
    const { width, height } = c.getBoundingClientRect();
    // The middle of the canvas lies on the globe, which is opaque once it has been drawn.
    return { count: all.length, width, height, inked: c.getContext("2d").getImageData(c.width >> 1, c.height >> 1, 1, 1).data[3] === 255 };
  });
  await until(`the hero globe to be drawn [${page.size.name}]`, async () => (await globe()).inked);
  const { count, width, height } = await globe();
  check(count === 1, `The home page has ${count} hero globes`);
  check(width > 100 && height > 100, `The hero globe is ${Math.round(width)}×${Math.round(height)}, which is too small to read`);
}

/** Seven links on one line, whole words, inside the screen. */
async function checkNavigation(page, route) {
  const links = await page.evaluate(() => [...document.querySelectorAll("header nav a")].map((a) => {
    const text = [...a.children].find((el) => el.getClientRects().length > 0);
    const b = text.getBoundingClientRect();
    return { text: text.textContent, left: b.left, right: b.right, lines: Math.round(b.height / parseFloat(getComputedStyle(text).lineHeight)), top: a.getBoundingClientRect().top, current: a.getAttribute("aria-current"), href: a.getAttribute("href") };
  }));
  check(links.length === 7 && links[2].href === "/map", `The menu is ${links.map((l) => l.text).join(", ")}`);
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

/** From a misspelled brand to a bottle, without ever being told that the bottle is that brand. */
async function searchByBrand(page) {
  const row = "section[aria-label='Results'] li > button";
  const live = () => page.evaluate(() => document.querySelector("section[aria-label='Results'] [aria-live=polite]").textContent);
  const top = (s) => page.evaluate((q) => { window.scrollTo({ top: 0, behavior: "instant" }); return document.querySelector(q)?.getBoundingClientRect().top; }, s);
  await page.goto("/");
  const box = await top("#q");
  // The box stands under the dateline, the title and the deck, in the plate that also holds the globe. All of that is above the middle of the screen.
  check(box < 420, `The search box starts at y ${Math.round(box)}`);
  await page.waitFor("the everyday drugs", () => !document.querySelector("main").textContent.includes("loading full everyday catalog"));
  const first = await page.evaluate((s) => [...document.querySelectorAll(s)].slice(0, 25).map((r) => r.textContent.toLowerCase()), row);
  check(["albuterol", "gabapentin", "amoxicillin"].some((n) => first.some((t) => t.includes(n))), "The open list does not start with drugs that many people take");
  check(first.every((t) => /oral|inhalation|topical|nasal|ophthalmic|intra|subcutaneous|transdermal|vaginal|sublingual|not listed/.test(t)), "A row leaves out its route");

  await page.type("#q", "tynalol");
  await page.waitFor("the correction", () => Boolean(window.__find("section[aria-label='Results'] button.chip", "tylenol")));
  check((await live()) === "No results for tynalol", "The live region misreports a misspelling");
  await page.shot("brand-tynalol");
  await page.click("section[aria-label='Results'] button.chip", { text: "tylenol" });
  await page.waitFor("the brand banner", () => document.querySelector("[data-brand-bridge]")?.textContent.includes("None of these 394 products is Tylenol."));
  const banner = await page.text("[data-brand-bridge]");
  includesAll(banner, ["14 contain acetaminophen in another route or form (injection)", "380 combine acetaminophen with other ingredients", "sold over the counter", "A shared ingredient does not make products interchangeable", "Don’t switch"], "The brand banner");
  check(!/\b(alternatives?|equivalents?|generic for|same as)\b/i.test(banner), "The brand banner claims a match");
  includesAll(await live(), ["394 results", "None of these 394 products is Tylenol", "Don’t switch"], "The live region");
  const rows = await page.evaluate((s) => [...document.querySelectorAll(s)].map((r) => r.textContent), row);
  check(rows.slice(0, 14).every((t) => t.includes("intravenous") && t.includes("injection, not how FDA lists Tylenol")), "The vials do not say that they are injections");
  check(rows.slice(14).every((t) => t.includes("Combination containing acetaminophen")), "A combination does not say that it is one");
  check(rows.every((t) => !/Related brand name|Ofirmev/.test(t)), "A product of another kind is given a brand name");
  const at = await top(row);
  check(at > 0 && at < FOLD, `The first brand result starts at y ${Math.round(at)}, limit ${FOLD}`);
  await page.clean("Brand search");
  await page.shot("brand-tylenol");

  // A strength that Tylenol comes in, and that we do not hold, gets no "we have it".
  await page.click("button", { text: "Clear search" });
  await page.type("#q", "tylenol 500 mg");
  await page.click("[data-brand-missing] button", { text: "Search prescription acetaminophen listings" });
  await page.waitFor("the ingredient", (s) => document.querySelector("#q").value === "acetaminophen" && document.querySelector(s) !== null, row);
  await page.click("button", { text: "Clear search" });
  await page.type("#q", "tylenol 500 mg");
  await page.waitFor("the empty list", () => document.querySelector("[data-brand-missing]") !== null);
  check(!/We have it|See tylenol/i.test(await page.text("section[aria-label='Results']")), "The page says that it holds Tylenol");

  await page.click("button", { text: "Clear search" });
  await page.type("#q", "ozempic");
  await page.waitFor("the Ozempic counts", () => document.querySelector("[data-brand-bridge]")?.textContent.includes("3 of 10 products are sold as Ozempic. 7 are sold under other brand names (Wegovy, Rybelsus)."));
  await page.shot("brand-ozempic");
  await page.click("button", { text: "Clear search" });
  await page.type("#q", "allegra");
  await page.waitFor("a brand we hold nothing for", () => document.querySelector("[data-brand-missing]")?.textContent.includes("sold over the counter"));
  check(!/allergan|allegis/i.test(await page.text("section[aria-label='Results']")), "A search for Allegra leads to a company");

  // A related name in the drawer is a name, and says what it is not. The focus goes to the product and comes back to its row.
  await page.click("button", { text: "Clear search" });
  await page.type("#q", "atorvastatin calcium");
  await page.waitFor("a related name", (s) => document.querySelector(s)?.textContent.includes("Related brand name: Lipitor"), row);
  await page.shot("brand-atorvastatin");
  for (const how of ["Escape", "Close", "backdrop"]) {
    await page.click(row);
    await page.waitFor("the related name in the drawer", () => document.querySelector("dialog[open] [data-brand-hint]")?.textContent.startsWith("Related brand name: Lipitor"));
    check(await page.evaluate(() => document.activeElement?.id === "drawer-title"), "The drawer opens with the focus elsewhere than on its title");
    includesAll(await page.text("dialog[open]"), ["not sold under it", "Do not switch between products because of a shared ingredient", "· oral"], "The drawer");
    if (how === "Escape") {
      await page.clean("Related name in the drawer");
      await page.shot("brand-drawer");
      await page.press("Escape");
    } else if (how === "Close") await page.click("dialog[open] button", { text: "Close" });
    else await page.evaluate(() => document.querySelector("dialog[open]").click());
    await page.waitFor(`the focus back on the row after ${how}`, (s) => !document.querySelector("dialog[open]") && document.activeElement === document.querySelector(s), row);
  }

  // More rows, with the focus on the first new one.
  await page.click("button", { text: "Show more" });
  await page.waitFor("the focus on the first new row", (s) => document.activeElement === document.querySelectorAll(s)[25], row);
  check(/^Showing 75 of [\d,]+ products$/.test(await live()), `The live region says "${await live()}" after more rows`);

  await page.goto("/?ndc=50090-1648");
  await page.waitFor("a linked drawer", () => document.activeElement?.id === "drawer-title");
  await page.press("Escape");
  await page.waitFor("the focus on the search box after a linked drawer", () => !document.querySelector("dialog[open]") && document.activeElement?.id === "q");
  await page.clean("Focus");
}

/** When half the catalog fails to load, no page may say that a drug is not there. */
async function loseEverydayDrugs(page, file) {
  await page.breakFile(file);
  await page.goto("/?q=gabapentin");
  const failed = () => document.querySelector("[data-everyday-error] [role=alert]")?.textContent.includes("Could not load the everyday drug catalog");
  await page.waitFor("the notice on the lookup", failed);
  const text = await page.text("section[aria-label='Results']");
  check(!/Nothing matches|No results|did you mean/i.test(text), `The lookup calls an incomplete search finished: ${text.slice(0, 200)}`);
  check(text.includes("The everyday drug catalog did not load, so this search is incomplete."), "The live region does not say that the search is incomplete");
  await page.shot(`lost-${file.split(".")[0]}`);
  await page.goto("/audit");
  await page.type("#list", "gabapentin 300 mg capsule\namoxicillin 500 mg capsule");
  await page.click("button", { text: "Run audit" });
  await page.waitFor("the notice on the audit", failed);
  await page.click("button[aria-controls='line-1']");
  const audit = await page.text("#audit-results");
  check(audit.includes("Not checked — everyday drug catalog failed to load.") && !audit.includes("Drug name not found"), "The audit calls a drug unknown that it could not look up");
  if (file.startsWith("factories")) return page.clean("Lost factory file");
  await page.goto("/map#drug=gabapentin");
  await page.waitFor("the notice on the map", failed);
  const list = await page.text("[data-panel=list]");
  check(list.includes("Incomplete: the everyday drug catalog did not load.") && !/\b0 sites|No site matches/.test(list), "The map counts sites for a search it could not finish");
  await page.clean("Lost everyday file");
  // Trying again brings everything back, with no reload.
  await page.goto("/?q=gabapentin");
  await page.waitFor("the notice again", failed);
  await page.repairFile();
  await page.click("[data-everyday-error] button", { text: "Try again" });
  await page.waitFor("gabapentin after a retry", () => !document.querySelector("[data-everyday-error]") && document.querySelector("section[aria-label='Results'] li > button")?.textContent.toLowerCase().includes("gabapentin"));
}

/** Counts of half a catalog are not counts, so none is shown or spoken before the rest is here. */
async function waitForEverydayDrugs(page) {
  const undo = await page.delayFile("everyday.json", 3000);
  await page.goto("/?q=augmentin");
  await page.waitFor("the note that more is coming", () => document.querySelector("[data-brand-partial]")?.textContent.includes("Loading the rest of the everyday catalog…"));
  const early = await page.evaluate(() => ({ bridge: document.querySelector("[data-brand-bridge]") !== null, live: document.querySelector("section[aria-label='Results'] [aria-live=polite]").textContent }));
  check(!early.bridge && /so far\. Loading the rest of the everyday catalog…$/.test(early.live), `The page counts too early and says "${early.live}"`);
  await page.waitFor("the final counts", () => document.querySelector("[data-brand-bridge]") !== null && document.querySelector("[data-brand-partial]") === null);
  await page.goto("/?q=gabapentin");
  await page.waitFor("the loading notice", () => document.querySelector("[data-still-loading]") !== null);
  const live = await page.evaluate(() => document.querySelector("section[aria-label='Results'] [aria-live=polite]").textContent);
  check(live === "Still loading everyday drugs…", `The live region says "${live}" while the catalog loads`);
  await page.waitFor("gabapentin", () => document.querySelector("section[aria-label='Results'] li > button")?.textContent.toLowerCase().includes("gabapentin"));
  await undo();
  await page.clean("Slow catalog");
}

/** The same trouble as an HTTP 503: the audit and its file, the map, and one press to get everything back. */
async function refuseEverydayDrugs(page) {
  let undo = await page.refuseFiles(["/data/everyday.json"]);
  await page.goto("/audit");
  await page.type("#list", "metformin 850 mg tablet\nLipitor 10 mg\nLipitor 80 mg\nSynthroid 25 mcg");
  await page.click("button", { text: "Run audit" });
  await page.waitFor("the lines marked as not checked", () => (document.querySelector("#audit-results")?.textContent.match(/Not checked — everyday drug catalog failed to load\./g) ?? []).length === 3);
  const audit = await page.text("#audit-results");
  check(!/Drug found, but not|not (found )?in this index/.test(audit), "The audit gives a reason for a name that it did not look up");
  check(await page.evaluate(() => document.querySelector("[data-partial]")?.closest("button").textContent.includes("Lipitor 10 mg")), "The half answer for Lipitor 10 mg is not marked as partial");
  await page.evaluate(() => { const make = URL.createObjectURL; URL.createObjectURL = (b) => { b.text().then((t) => (window.__file = t)); return make.call(URL, b); }; HTMLAnchorElement.prototype.click = () => {}; });
  await page.click("button", { text: "Download audit report (CSV)" });
  await page.waitFor("the audit file", () => typeof window.__file === "string");
  const file = await page.evaluate(() => window.__file);
  check((file.match(/Not checked — everyday drug catalog failed to load\./g) ?? []).length === 3 && /Lipitor 10 mg.*Partial match — everyday drug catalog failed to load; additional products may be missing\./.test(file), "The file does not say what was not checked");
  check(!/Drug found, but not/.test(file), "The file gives a reason for a name that was not looked up");
  await page.shot("audit-503");
  await page.clean("Audit with half the catalog");

  await page.goto("/map#drug=lipitor");
  await page.waitFor("the notice on the map", () => document.querySelector("[data-everyday-error]") !== null);
  check(!/None of these|is a brand name for/.test(await page.text("[data-panel=list]")), "The map counts brands in half the catalog");
  await page.goto("/map");
  await page.waitFor("the notice on the map", () => document.querySelector("[data-everyday-error]") !== null);
  await page.set("select[aria-label='Filter by medicine category']", "heart");
  await page.waitFor("no sites for a category that nobody can tell", () => document.querySelector("[data-panel=list] [role=status]").textContent === "Incomplete: the everyday drug catalog did not load." && document.querySelectorAll("[data-panel=list] [data-row]").length === 0);
  await undo();

  // The drug index alone: a category with no search must say so, and one press must bring its sites back.
  undo = await page.refuseFiles(["/data/search_index.json"]);
  await page.goto("/hotspots"); // a new address after the hash alone would not load the page again
  await page.goto("/map");
  await page.waitFor("the sites", () => document.querySelector("[data-panel=list] [data-row]") !== null);
  await page.set("select[aria-label='Filter by medicine category']", "heart");
  await page.waitFor("the notice that the category cannot be checked", () => document.querySelector("[data-panel=list] [role=status]")?.textContent === "Incomplete: the drug index did not load." && document.querySelector("[data-panel=list] [role=alert][data-cause*='search_index.json']")?.textContent.includes("so this category cannot be checked"));
  check(!/\b0 sites|No site matches/.test(await page.text("[data-panel=list]")), "The map counts sites for a category it could not check");
  await page.answerAgain();
  await page.click("[data-panel=list] [role=alert][data-cause*='search_index.json'] button", { text: "Try again" });
  await page.waitFor("the sites of the category after one press", () => !document.querySelector("[role=alert][data-cause]") && /^[1-9]\d* sites?/.test(document.querySelector("[data-panel=list] [role=status]")?.textContent) && document.querySelector("[data-panel=list] [data-row]") !== null);
  await undo();

  undo = await page.refuseFiles(["/data/factories.json"]);
  await page.goto("/map");
  await page.waitFor("the map to say that the sites did not load", () => document.querySelector("[data-panel=list] [role=status]")?.textContent === "Could not load the sites");
  await undo();

  undo = await page.refuseFiles(["/data/everyday.json", "/data/factories.json"]);
  await page.goto("/?q=gabapentin");
  await page.waitFor("the notice for both files", () => document.querySelector("[data-everyday-error]") !== null);
  await page.answerAgain();
  await page.click("[data-everyday-error] button", { text: "Try again" });
  await page.waitFor("everything back after one press", () => !document.querySelector("[data-everyday-error]") && document.querySelector("section[aria-label='Results'] li > button")?.textContent.toLowerCase().includes("gabapentin"));
  await undo();
  await page.clean("Two files back");
}

/** The drug index and the factory records down together: whichever notice the reader presses, one press asks for every file that failed. */
async function recoverTogether(page) {
  const undo = await page.refuseFiles(["/data/search_index.json", "/data/factories.json"]);
  const notice = (file) => `[role=alert][data-cause*="${file}"]`;
  const press = async (file) => {
    await page.answerAgain();
    await page.click(`${notice(file)} button`, { text: "Try again" });
  };
  const down = (...files) => page.waitFor(`a notice for ${files.join(" and ")}`, (all) => all.every((s) => document.querySelector(s)), files.map(notice));

  await page.goto("/?q=gabapentin");
  await down("search_index.json");
  await press("search_index.json");
  // Gabapentin is an everyday drug, so it is listed only once the index, the everyday catalog and the factories are all here.
  await page.waitFor("the lookup after one press", () => !document.querySelector("[role=alert][data-cause]") && document.querySelector("section[aria-label='Results'] li > button")?.textContent.toLowerCase().includes("gabapentin"));

  await page.goto("/audit");
  await page.type("#list", "gabapentin 300 mg capsule");
  await page.click("button", { text: "Run audit" });
  await down("search_index.json");
  await press("search_index.json");
  await page.waitFor("the audit after one press", () => !document.querySelector("[role=alert][data-cause]") && document.querySelector("#audit-results")?.textContent.includes("Matched 1 of 1 line"));

  for (const file of ["search_index.json", "factories.json"]) {
    await page.goto("/hotspots"); // a new address after the hash alone would not load the page again
    await page.goto("/map#drug=gabapentin");
    await down("search_index.json", "factories.json");
    await press(file);
    await page.waitFor(`the map after one press on the notice for ${file}`, () => !document.querySelector("[role=alert][data-cause]") && /^[1-9]\d* sites? for “gabapentin”/.test(document.querySelector("[data-panel=list] [role=status]")?.textContent) && document.querySelector("[data-panel=list] [data-row]") !== null);
  }

  // With no search the map asks for the products only once it has the sites, so they must follow the same press.
  await page.goto("/hotspots");
  await page.goto("/map");
  await down("factories.json");
  await press("factories.json");
  await page.waitFor("the sites after one press", () => !document.querySelector("[role=alert][data-cause]") && document.querySelector("[data-panel=list] [data-row]") !== null);
  await page.set("select[aria-label='Filter by medicine category']", "heart");
  await page.waitFor("the sites of a category, which need every product", () => !document.querySelector("[role=alert][data-cause]") && /^[1-9]\d* sites?/.test(document.querySelector("[data-panel=list] [role=status]")?.textContent));
  await undo();
  await page.clean("Index and factories back");
}

// ---------- the medicine cabinet and what a reader can share ----------

/** Metformin and sertraline with a linked site, and vancomycin, whose sites are on three continents. */
const CABINET = ["50742-634", "23155-759", "63323-284"];
const PREVIEW = "[data-cabinet-share] img";

/** No request may carry a product of the cabinet or the word that introduces them. */
function nothingSent(page, ndcs, where) {
  const leak = page.sent.find((r) => /items=|items%3D/.test(r) || ndcs.some((ndc) => r.includes(ndc)));
  check(!leak, `${where} sent the cabinet to the server: ${leak}`);
}

/** Keeps what the page would save, and saves nothing to disk. */
const catchDownloads = (page) => page.evaluate(() => {
  const make = URL.createObjectURL;
  window.__saved = [];
  URL.createObjectURL = (b) => { window.__blob = b; return make.call(URL, b); };
  HTMLAnchorElement.prototype.click = function () { window.__saved.push({ name: this.download, blob: window.__blob }); };
});
/** The last card saved, read back as a picture. */
const savedCard = (page) => page.evaluate(async () => {
  const { name, blob } = window.__saved.at(-1);
  const { width, height } = await createImageBitmap(blob);
  return `${name} ${blob.type} ${width}×${height}`;
});
async function saveCard(page, selector, text, name) {
  await catchDownloads(page);
  await page.click(selector, { text });
  await page.waitFor("the card to be saved", () => [...document.querySelectorAll("[data-card-status]")].some((el) => el.textContent === "Card saved"));
  check((await savedCard(page)) === `${name} image/png 2400×1350`, `The card was saved as ${await savedCard(page)}`);
}
async function copyLink(page, selector, text, path) {
  await page.click(selector, { text });
  await page.waitFor("the copied link", () => [...document.querySelectorAll("[data-copy-status]")].some((el) => el.textContent === "Copied"));
  check(await page.evaluate((p) => window.__copied === location.origin + p, path), `"${text}" copied ${await page.evaluate(() => window.__copied)}`);
}
/** The post holds its link once, and says nothing that would send a reader to another medicine. */
async function checkPost(page, root, path) {
  const post = await page.evaluate((r) => { const a = window.__find("a", "Post to X", r); return { href: a.href, target: a.target, rel: a.rel, origin: location.origin }; }, root);
  const url = new URL(post.href);
  const tweet = url.searchParams.get("text");
  check(/^https:\/\/(twitter|x)\.com\/intent\/tweet\?/.test(post.href) && post.target === "_blank" && post.rel === "noopener noreferrer", `Post to X is ${JSON.stringify(post)}`);
  check(tweet.endsWith(` ${post.origin}${path}`) && tweet.split("http").length === 2 && !url.searchParams.has("url"), `The post does not hold its link once: ${tweet}`);
  check(!/undisclosed|equivalent|alternative|safer/i.test(tweet) && tweet.includes("Don't stop or switch a medicine over this."), `The post says ${tweet}`);
  includesAll(await page.text(root), ["Save the card, then attach it."], "The share controls");
}
/** The products stay after the hash, and the page never moves them into the part of the address that a server reads. An example starts with "~". */
const cabinetAt = (page, items) => page.waitFor(`the cabinet ${items}`, (list) =>
  location.pathname === "/cabinet" && location.search === "" && location.hash === (list && `#items=${list}`)
  && [...document.querySelectorAll("[data-cabinet-items] [data-ndc]")].map((el) => el.dataset.ndc).join() === list.replaceAll("~", ""), items.join());
const cabinetTitle = (page, title) => page.waitFor(`the title "${title}"`, (t) => [...document.querySelectorAll("h2")].some((h) => h.textContent.startsWith(t)), title);
const previewDrawn = (page) => page.waitFor("the card preview", (s) => {
  const img = document.querySelector(s);
  return img?.src.startsWith("data:image/png;base64,") && img.complete && img.naturalWidth === 2400 && img.naturalHeight === 1350;
}, PREVIEW);

/** From an empty page to a card worth posting, and never from an example to "this is your bottle". */
async function buildCabinet(page) {
  await page.goto("/cabinet");
  includesAll(await page.text("main"), ["Check your medicine cabinet", "Over-the-counter drugs and many brand-name drugs are not covered", "Nothing here yet", "A gap in public records proves neither pollution nor clean operations.", "Not medical advice. Do not change or stop a medicine based on this."], "The empty cabinet");
  await page.shot("cabinet-empty");
  // An example with no factory says how many of its kind have one, and never leaves a dead end.
  for (const [preset, wanted] of [["Lipitor", /links no factory to this listing\. It does link \d+ of these \d+ products\. Pick your bottle’s company below\./], ["Ozempic", /ProPublica’s file covers generics, and links no factory to this product\./]]) {
    await page.click("[aria-label='Quick add'] button", { text: preset });
    await page.waitFor(`the note on ${preset}`, (source) => new RegExp(source).test(document.querySelector("[data-example-unlinked]")?.textContent), wanted.source);
    await page.click("[aria-label='Quick add'] button", { text: preset });
  }
  await page.click("[aria-label='Quick add'] button", { text: "Metformin" });
  await page.waitFor("the example", () => document.querySelector("[data-example]") !== null && document.querySelector("#q").value === "Metformin");
  includesAll(await page.text("[data-example]"), ["Example prescription listing. Pick your bottle’s company to match yours.", "· oral"], "The example");
  const example = await page.text("[data-example] .font-mono");
  await page.clean("Preset picker");
  await page.shot("cabinet-preset");
  await page.click("[data-example] button", { text: "Add example listing" });
  await cabinetAt(page, [`~${example}`]);
  await cabinetTitle(page, "Your cabinet");
  await previewDrawn(page);
  includesAll(await page.text("[data-cabinet-limits]"), ["Includes 1 example listing, not matched to a bottle."], "The cabinet with an example");
  check(await page.evaluate(() => document.activeElement?.tagName === "H2" && document.querySelector("[data-example-item]") !== null), "The focus is lost after adding, or the example is not marked as one");

  await page.type("#q", "Tylenol");
  await page.waitFor("the note on over-the-counter products", () => document.querySelector("[data-picker] [data-brand-bridge]")?.textContent.includes("None of these 394 products is Tylenol."));
  includesAll(await page.text("[data-picker]"), ["sold over the counter, which this index doesn’t cover", "A shared ingredient does not make products interchangeable", "injection, not how FDA lists Tylenol"], "The search for Tylenol");
  includesAll(await page.text("[data-picker-status]"), ["394 results", "None of these 394 products is Tylenol"], "The live region");
  check(!(await page.evaluate(() => Boolean(document.querySelector("[data-example]")))), "Tylenol gets an example listing");
  await page.clean("Tylenol in the picker");
  await page.shot("cabinet-tylenol");
  await page.click("button", { text: "Clear search" });
  await page.type("#q", "tylenol 500 mg");
  await page.waitFor("the brand that is not here", () => document.querySelector("[data-brand-missing]")?.textContent.includes("sold over the counter"));
  await page.click("button", { text: "Clear search" });

  await page.type("#q", "23155-759");
  await page.waitFor("one match for the NDC", () => document.querySelectorAll("[data-picker] li").length === 1);
  await page.click("[data-picker] li button", { text: "Add" });
  await cabinetAt(page, [`~${example}`, "23155-759"]);
  await previewDrawn(page);
  includesAll(await page.text("[data-cabinet-stats]"), ["2 of 2", "None found in the sources we checked", "0 with no factory on record"], "The counts");
  includesAll(await page.text("[data-maker-bar]"), ["Named:", "Checked, not named:", "Not checked yet:"], "The maker bar");
  check(!/undisclosed/i.test(await page.text("main")), "The cabinet calls an unread label undisclosed");
  const small = await smallControls(page);
  check(small.length === 0, `Controls smaller than ${MIN_TARGET}px: ${small.join(", ")}`);
  await page.clean("Two products");
  await page.shot("cabinet-two");
  await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: "center" }), PREVIEW);
  await page.shot("cabinet-share");

  const path = `/cabinet#items=~${example},23155-759`;
  await saveCard(page, "[data-cabinet-share] button", "Download X card (PNG)", "rxfootprint-medicine-cabinet.png");
  await copyLink(page, "[data-cabinet-share] button", "Copy share link", path);
  await checkPost(page, "[data-cabinet-share]", path);
  const post = await page.evaluate(() => new URL(window.__find("a", "Post to X", "[data-cabinet-share]").href).searchParams.get("text"));
  includesAll(post, ["2 of 2 products linked", "Includes 1 example listing, not matched to a bottle."], "The post");
  check(/^(Factories linked to this medicine cabinet|Linked factories): [A-Z]/.test(post), `The post does not lead with countries: ${post}`);

  // The drawer opens over the cabinet, and one Back leaves both the page and its products as they were.
  await page.click("[data-cabinet-items] [data-ndc='23155-759']");
  await page.waitFor("the drawer", () => document.activeElement?.id === "drawer-title");
  check(!(await page.evaluate(() => window.__find("dialog[open] a, dialog[open] button", "Add to cabinet"))), "The drawer offers to add a product to a new cabinet from inside this one");
  await page.press("Escape");
  await page.waitFor("the focus back on the product", () => !document.querySelector("dialog[open]") && document.activeElement?.dataset.ndc === "23155-759");
  await cabinetAt(page, [`~${example}`, "23155-759"]);
  await page.click("[data-cabinet-items] button[aria-label^='Remove ']");
  await cabinetAt(page, ["23155-759"]);
  // The menu and a reload lead back to the cabinet of this tab, and it is still the reader's own.
  await page.click("header nav a", { text: "Cabinet" });
  await cabinetAt(page, ["23155-759"]);
  await page.click("header nav a", { text: "Lookup" });
  await page.waitFor("the lookup", () => location.pathname === "/" && document.querySelector("#q") !== null);
  await page.click("header nav a", { text: "Cabinet" });
  await cabinetAt(page, ["23155-759"]);
  await cabinetTitle(page, "Your cabinet");
  await page.click("button", { text: "Remove all" });
  await page.waitFor("an empty cabinet", () => location.hash === "" && document.querySelector("[data-cabinet-empty]") !== null && sessionStorage.getItem("rxfootprint:cabinet") === null);
  nothingSent(page, [example, "23155-759"], "Building a cabinet");
  await page.clean("Cabinet from the menu");
}

/** A shared link shows its products, says nothing too early, and leads to the map. */
async function openSharedCabinet(page) {
  const undo = await page.delayFile("everyday.json", 2500);
  const items = `${[...CABINET, "99999-9999"]},junk`;
  await page.goto(`/cabinet#items=${items}`);
  await cabinetTitle(page, "Shared medicine cabinet");
  check(!(await page.evaluate(() => document.querySelector("[data-cabinet-empty]"))), "A shared cabinet opens as an empty one");
  await page.waitFor("the loading note", () => document.querySelector("[data-still-loading]")?.textContent.includes("Still loading everyday drugs…"));
  check(await page.evaluate(() => !document.querySelector("[data-absent]") && !document.querySelector("[data-cabinet-share]") && !document.querySelector("[data-cabinet-stats]")), "The page counts, shares or gives up on a product before every product is here");
  await page.type("#q", "gabapentin");
  await page.waitFor("the search to wait", () => document.querySelector("[data-picker-status]").textContent === "Still loading everyday drugs…");
  check(!/No results|Nothing matches/.test(await page.text("main")), "The search gives up before every product is here");
  await page.click("button", { text: "Clear search" });
  await page.waitFor("the products", () => document.querySelectorAll("[data-cabinet-items] [data-ndc]").length === 3);
  await undo();
  await previewDrawn(page);
  check((await page.text("[data-absent]")).includes("99999-9999: not in this index."), "A code we do not hold is dropped without a word");
  includesAll(await page.text("[data-unusable]"), ["Ignored unrecognized product code(s) in the link."], "The notice on an entry that is no code");
  await page.click("[data-unusable] button", { text: "Dismiss" });
  await page.waitFor("the notice to go", () => !document.querySelector("[data-unusable]"));
  check(await page.evaluate((list) => location.hash === `#items=${list}` && location.search === "", items), "The page rewrote the shared address");
  includesAll(await page.text("[data-cabinet-stats]"), ["3 of 3"], "The counts leave the unknown code out");
  await page.clean("Shared cabinet");
  await page.shot("cabinet-shared");

  const href = await page.evaluate(() => window.__find("[data-cabinet-share] a", "Trace on 3D globe")?.getAttribute("href"));
  check(/^\/map#feis=\d+(,\d+)+&unconfirmed=[\d,]*$/.test(href), `The globe link is ${href}`);
  nothingSent(page, CABINET, "A shared cabinet");
  await page.evaluate(() => (window.__sameDocument = true));
  await page.click("[data-cabinet-share] a", { text: "Trace on 3D globe" });
  await page.waitFor("the map in a document of its own", (h) => location.pathname + location.hash === h && window.__sameDocument === undefined, href);
  await page.settled();
  const feis = href.match(/\d{4,}/g);
  check(!page.sent.some((r) => r.includes("feis=") || feis.every((f) => r.includes(f))), "The map sent the cabinet's factories to the server");

  // A cabinet of the reader's own begins empty, and nothing of the shared one stays behind.
  await page.goto(`/cabinet#items=${CABINET[0]}`);
  await cabinetTitle(page, "Shared medicine cabinet");
  await page.click("[data-shared-cabinet] button", { text: "Check your own medicines" });
  await page.waitFor("an empty cabinet and the search box", () => location.hash === "" && document.querySelector("[data-cabinet-empty]") !== null && document.activeElement?.id === "q" && sessionStorage.length === 0);
  await cabinetTitle(page, "Your cabinet");

  // A change makes a shared cabinet the reader's own.
  await page.goto("/");
  await page.goto(`/cabinet#items=${CABINET.slice(0, 2)}`);
  await cabinetTitle(page, "Shared medicine cabinet");
  await page.click("[data-cabinet-items] button[aria-label^='Remove ']");
  await cabinetAt(page, [CABINET[1]]);
  await cabinetTitle(page, "Your cabinet");
  await page.click("button", { text: "Remove all" });

  // Older links named the products in the part that a server reads. They move behind the hash at once.
  await page.goto("/");
  await page.goto(`/cabinet?items=${CABINET[0]}`);
  await cabinetAt(page, [CABINET[0]]);
  await page.goto("/");
  await page.goto("/cabinet#items=junk");
  await page.waitFor("the notice on a link with nothing in it", () => document.querySelector("[data-unusable]")?.textContent.includes("Ignored unrecognized product code(s) in the link.") && document.querySelector("[data-cabinet-empty]") !== null);
  await page.clean("Older and broken links");
}

/** An error 503 is not an empty search, and not an unknown product. One press brings everything back. */
async function refuseCabinet(page) {
  for (const names of [["/data/everyday.json"], ["/data/factories.json"], ["/data/everyday.json", "/data/factories.json"], ["/data/search_index.json", "/data/factories.json"]]) {
    const undo = await page.refuseFiles(names);
    await page.goto("/hotspots"); // a new address after the hash alone would not load the page again
    await page.goto(`/cabinet#items=${CABINET}`);
    await page.waitFor(`the notice for ${names}`, () => document.querySelector("[data-everyday-error] [role=alert]")?.textContent.includes("Could not load"));
    await page.type("#q", "gabapentin");
    await page.waitFor("the search to say that it is incomplete", () => document.querySelector("[data-picker-status]").textContent.startsWith("This search is incomplete"));
    const text = await page.text("main");
    check(!/No results|Nothing matches|not in this index/i.test(text), `With ${names} down, the page calls an incomplete search finished`);
    check(await page.evaluate(() => !document.querySelector("[data-cabinet-share]") && !document.querySelector("[data-cabinet-stats]")), "The page shares counts of half a catalog");
    await page.shot(`cabinet-503-${names.length}`);
    await page.clean("Cabinet with a file down");
    await page.click("button", { text: "Clear search" });
    await page.answerAgain();
    await page.click("[data-everyday-error] button", { text: "Try again" });
    await page.waitFor("the cabinet after one press", () => !document.querySelector("[data-everyday-error]") && document.querySelectorAll("[data-cabinet-items] [data-ndc]").length === 3 && document.querySelector("[data-cabinet-share]") !== null);
    await undo();
  }
  await page.clean("Cabinet back");
}

/** The share controls of one product, on the lookup and on the audit, which must not tell the server what is on the list. */
async function shareRecord(page) {
  const bar = "dialog[open] [data-share-record]";
  await page.goto(`/?q=metformin&ndc=${CABINET[0]}`);
  await page.waitFor("the share controls", (s) => ["Download card (PNG)", "Copy link", "Post to X", "Add to cabinet"].every((t) => window.__find(`${s} button:not(:disabled), ${s} a`, t)), bar);
  const order = await page.evaluate((s) => Boolean(document.querySelector("dialog[open] [aria-label=Verdict]").compareDocumentPosition(document.querySelector(s)) & Node.DOCUMENT_POSITION_FOLLOWING), bar);
  check(order, "The share controls stand above the verdict and its warning");
  await saveCard(page, `${bar} button`, "Download card (PNG)", `rxfootprint-${CABINET[0]}.png`);
  await copyLink(page, `${bar} button`, "Copy link", `/?ndc=${CABINET[0]}`);
  await checkPost(page, bar, `/?ndc=${CABINET[0]}`);
  await page.clean("Share controls");
  await page.shot("share-record");
  // Where the clipboard refuses, the link can be copied by hand.
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("refused")); });
  await page.click(`${bar} button`, { text: "Copy link" });
  await page.waitFor("the link to copy by hand", (s, p) => document.querySelector(`${s} input`)?.value === location.origin + p, bar, `/?ndc=${CABINET[0]}`);
  const early = () => page.evaluate(() => performance.getEntriesByType("resource").map((e) => e.name).filter((u) => u.includes("items=")));
  check((await early()).length === 0, `The page fetched ${await early()} before anyone asked`);
  await page.click(`${bar} a`, { text: "Add to cabinet" });
  await cabinetAt(page, [CABINET[0]]);
  await cabinetTitle(page, "Your cabinet");
  // A second product joins the first. It does not replace it.
  await page.click("header nav a", { text: "Lookup" });
  await page.waitFor("the lookup", () => location.pathname === "/" && document.querySelector("#q") !== null);
  await page.type("#q", "59651-362");
  await page.click("section[aria-label='Results'] [data-ndc='59651-362']");
  includesAll(await page.text("section[aria-label='Results'] [data-ndc='59651-362']"), ["Indian pollution-board order at a linked site"], "The lookup");
  await page.waitFor("the order on the site card in the drawer", () => document.querySelector("dialog[open] button[aria-controls^='site-'] [data-site-flag='indian_order']") !== null);
  await page.shot("order-drawer");
  await page.click(`${bar} a`, { text: "Add to cabinet" });
  await cabinetAt(page, [CABINET[0], "59651-362"]);
  await cabinetTitle(page, "Your cabinet");
  includesAll(await page.text("[data-cabinet-items] [data-ndc='59651-362']"), ["Indian pollution-board order at a linked site"], "The cabinet");
  await page.clean("Added from the drawer");

  await page.goto("/audit");
  await page.type("#list", CABINET[0]);
  await page.click("button", { text: "Run audit" });
  await page.click("button[aria-controls='line-1']");
  await page.click("#line-1 button", { text: "Factory and evidence" });
  await page.waitFor("the share controls on the audit", (s) => Boolean(window.__find(`${s} a`, "Add to cabinet")), bar);
  const link = await page.evaluate((s) => { const a = window.__find(`${s} a`, "Add to cabinet"); return `${a.getAttribute("href")} ${a.target}`; }, bar);
  check(link === `/cabinet#items=${CABINET[0]} _blank`, `The audit links to the cabinet as ${link}`);
  includesAll(await page.text("[data-share-privacy]"), ["share this product code as ?ndc=", "“Add to cabinet” uses #items=", "nothing is sent to the server"], "The note on the audit");
  await page.clean("Share controls on the audit");
}

/** What a reader types when it is not a drug, and filters that fit the category. */
async function searchForOtherThings(page) {
  await page.goto("/");
  await page.waitFor("the everyday drugs", () => !document.querySelector("main").textContent.includes("loading full everyday catalog"));
  await page.type("#q", "walgreens");
  await page.waitFor("the pharmacy note", () => document.querySelector("[data-pharmacy]")?.textContent.includes("That’s a pharmacy, not the manufacturer."));
  await page.click("button", { text: "Clear search" });
  await page.type("#q", "blood pressure");
  await page.click("button[data-condition]", { text: "Browse Heart & BP medicines" });
  await page.waitFor("the category", () => document.querySelector("#q").value === "" && document.querySelector("[data-gap-chart='heart']") !== null);
  const filters = () => page.evaluate(() => [...document.querySelectorAll("[aria-label='Filter results'] button")].map((b) => b.textContent));
  check((await filters()).join() === "All,EPA compliance flag", `Heart & BP offers the filters ${await filters()}`);
  await page.click("[aria-label='Medicine cabinet category'] button", { text: "All drugs" });
  await page.click("[aria-label='Filter results'] button", { text: "BSI certified" });
  await page.click("[aria-label='Medicine cabinet category'] button", { text: "Diabetes" });
  await page.waitFor("the filter to reset", () => window.__find("[aria-label='Filter results'] button", "All").getAttribute("aria-pressed") === "true" && !location.search.includes("filter="));
  await page.clean("Categories and filters");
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
    "of 3 evidence questions", "Not checked yet", "Antibiotic-only standards", "Does not apply",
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

/** The suggestions and the filters by keyboard and on a narrow screen, and a brand on the map. */
async function useMapControls(page) {
  await page.goto("/map");
  await mapReady(page);
  includesAll(await page.evaluate(() => document.querySelector("main").innerText), [page.size.mobile ? "(279 in the US)" : "279 of the 306 close points are in the US, and none is in India"], "The map");
  await page.waitFor("the everyday drugs", () => /\(\d/.test([...document.querySelectorAll("select[aria-label='Filter by medicine category'] option")].find((o) => o.value === "pain")?.textContent ?? ""));
  if (page.size.mobile) {
    const seen = await page.evaluate(() => [...document.querySelectorAll("main select")].map((el) => el.getBoundingClientRect()).filter((b) => b.left >= 0 && b.right <= innerWidth).length);
    check(seen >= 2, `${seen} of the filters fit on the screen`);
    await page.click("#map-q");
    await page.press("Tab");
    await page.waitFor("the focus on a suggestion", () => document.activeElement?.textContent === "Advil (ibuprofen)");
    const closedOnBox = () => document.activeElement?.id === "map-q" && !document.querySelector("main").textContent.includes("Trace a drug’s factories");
    await page.press("Escape");
    await page.waitFor("Escape to close the suggestions and leave the focus in the box", closedOnBox);
    await page.evaluate(() => document.activeElement.blur());
    await page.click("#map-q");
    await page.press("Tab");
    await page.waitFor("the focus on a suggestion again", () => document.activeElement?.textContent === "Advil (ibuprofen)");
    await page.press("Enter");
    await page.waitFor("Enter to leave the focus in the box", closedOnBox);
  } else await page.click("[aria-label='Quick drug traces'] button", { text: "Advil" });
  await page.waitFor("what the brand stands for", () => document.querySelector("[data-brand-note]")?.textContent.includes("Advil is a brand name for ibuprofen. None of these 239 products is Advil."));
  includesAll(await page.text("[data-brand-note]"), ["Don’t switch"], "The brand note");
  const picker = await page.text("[data-product-picker]");
  includesAll(picker, ["· oral", "not sold as Advil"], "The bottle picker");
  await page.click("[data-product-picker] button", { text: "Show more" });
  check(await page.evaluate(() => window.__find("[data-product-picker] a", "See all in drug lookup →")?.getAttribute("href")) === "/?q=advil", "The capped picker leads nowhere");
  const zoom = await page.evaluate(() => ["Zoom in", "Zoom out", "Reset globe view"].map((n) => document.querySelector(`button[aria-label='${n}']`)?.tabIndex));
  check(zoom.every((t) => t === 0), `The map buttons have the tab order ${zoom}`);
  await atRest(page);
  await page.clean("Map controls");
  await page.picture("brand-trace");
  // A maker on record is not a certificate, so it does not wear the green of one.
  await page.goto("/map?ndc=51655-869");
  await page.waitFor("the trace of amlodipine", () => document.querySelector("[data-drug-trace='51655-869']")?.textContent.includes("API site declared"));
  const green = await page.evaluate(() => document.querySelector("[data-drug-trace]").innerHTML.match(/(?:emerald|green)-\d+/)?.[0] ?? null);
  check(green === null, `A non-antibiotic trace uses ${green}`);
  if (!page.size.mobile) return;
  for (const width of [320, 390]) {
    await page.narrow(width);
    await page.goto("/map");
    await mapReady(page);
    for (const name of ["Filter by what is on record", "Filter by how closely the place is known", "Filter by medicine category", "Filter by environmental records held"]) {
      await page.evaluate((n) => document.querySelector(`select[aria-label='${n}']`).focus(), name);
      const b = await page.evaluate(() => { const x = document.activeElement.getBoundingClientRect(); return [Math.round(x.left), Math.round(x.right), innerWidth]; });
      check(b[0] >= 0 && b[1] <= b[2], `At ${width}, "${name}" has the focus from ${b[0]} to ${b[1]}`);
    }
  }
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
  const regions = await page.evaluate(() => [...document.querySelectorAll("[aria-label='Choose a place'] button")].map((b) => b.firstElementChild.textContent));
  check(regions.length > 0, "The list of places has no buttons, so none was tried");
  check(regions.length === atlasPlaces().length, `The list holds ${regions.length} places, and the data ${atlasPlaces().length}`);
  for (const name of regions) {
    await page.click("[aria-label='Choose a place'] button", { text: name });
    await page.waitFor(`the ${name} studies`, (n) => document.querySelector("#regions article h2")?.textContent.startsWith(n), name);
    await page.shot(`region-${regions.indexOf(name)}`);
  }
  // An address with an anchor opens the tab that holds it, from inside the page and from outside.
  await followHash(page, "#open-data");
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

/** The two reference tabs on the narrowest phone, where a long address in the reuse terms once ran off the page. */
async function readReferenceTabs(page) {
  await page.goto("/hotspots");
  for (const tab of ["Methods & Standards", "Policy & Open Data"]) {
    await page.click("[role=tab]", { text: tab });
    await page.waitFor(`the reuse terms on the ${tab} tab`, (t) => {
      const panel = [...document.querySelectorAll("[role=tabpanel]")].find((p) => !p.hidden);
      return document.getElementById(panel.getAttribute("aria-labelledby")).textContent === t && panel.querySelector("[data-license]") !== null;
    }, tab);
    await page.settled();
    const { width, cut } = await page.evaluate(() => ({
      width: document.body.scrollWidth,
      cut: [...document.querySelectorAll("[data-license], [data-license] *")].filter((el) => el.getBoundingClientRect().right > 320).map((el) => el.textContent.slice(0, 60)),
    }));
    check(width <= 320, `${tab}: the page is ${width}px wide on a 320px phone`);
    check(cut.length === 0, `${tab}: reuse terms run off the page: ${cut.join(", ")}`);
    await page.clean(`${tab} tab`);
    await page.shot(`reference-${tab.split(" ")[0].toLowerCase()}`);
  }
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
  check(await page.evaluate(() => document.activeElement?.id === "din-drawer-title"), "The DIN drawer opens with the focus elsewhere than on its title");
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
  await page.waitFor("the focus back on the DIN row", (s) => document.activeElement === document.querySelector(s), row);

  // Not on the critical list, and nobody else sells it. The first fact alone would read as "safe to disrupt".
  await page.click("button", { text: "Clear search" });
  await page.type("#din-q", "02304759");
  await page.waitFor("the sole owner of IV ciprofloxacin", (s) => document.querySelectorAll(s).length === 1 && document.querySelector(s).textContent.includes("02304759"), row);
  includesAll(await page.text(row), ["Not on Health Canada list", "Sole DIN owner — protect supply"], "The IV ciprofloxacin row");

  // Neither WHO nor AMRIA lists dalbavancin, so a research value stands apart with its method.
  await page.settled(); // the drawer's link prefetches its page, and leaving in the middle would lose count of it
  await page.goto("/canada?din=02480522");
  await page.waitFor("the focus on the title of a linked DIN drawer", () => document.activeElement?.id === "din-drawer-title");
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
  // The lookup row says so before anyone opens the drawer. Both sites of this product rest on an address.
  const row = "section[aria-label='Results'] [data-ndc='29300-397']";
  await page.goto("/");
  await page.type("#q", "29300-397");
  await page.waitFor("the row for 29300-397", (s) => document.querySelector(s) !== null, row);
  includesAll(await page.text(row), ["Unichem Laboratories", "Unconfirmed address matches"], "The lookup row");
  await page.evaluate((s) => document.querySelector(`${s} [data-unconfirmed-address]`).scrollIntoView({ block: "center", behavior: "instant" }), row);
  await page.clean("Unconfirmed address on the lookup");
  await page.shot("lookup-address");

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
    const meta = (name) => html.match(new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`))?.[1] ?? "";
    const image = OG_IMAGES[route] ?? "/og/home.png";
    check(meta("twitter:card") === "summary_large_image", `${route} has the X card "${meta("twitter:card")}"`);
    check(meta("og:image").endsWith(image) && meta("twitter:image").endsWith(image), `${route} previews ${meta("og:image")} and ${meta("twitter:image")}`);
    const png = Buffer.from(await (await fetch(origin + image)).arrayBuffer());
    check(png.subarray(1, 4).toString() === "PNG" && png.readUInt32BE(16) === 1200 && png.readUInt32BE(20) === 630, `${image} is not a 1200×630 PNG`);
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
  check(home.includes("Look up a US prescription drug to see which factories FDA data links to it") && /data-hero-finding/.test(home) && home.includes("Over-the-counter drugs and many brand-name drugs are not covered"), "The home page introduction, scope or finding is missing from its HTML");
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
  includesAll(await page.text("main"), ["It is not proof of pollution, and not proof of clean operations.", "Rough guide from a small check", "Street map tiles load from OpenFreeMap when zoomed in; searches stay in your browser."], "The legend");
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

const ARC_NOTE = "Dashed arcs join linked sites outside the US to a point in the US. A site may make the dose, the ingredient, or have no stated role. They are not shipping routes.";

/** What the arcs are is on the first screen in full, once, with the globe beside or below it. */
async function arcNoteInView(page) {
  const seen = await page.evaluate(() => {
    const inside = (b) => b.top >= 0 && b.left >= 0 && b.bottom <= innerHeight && b.right <= innerWidth;
    const map = document.querySelector("section[aria-label=Map]").getBoundingClientRect();
    const notes = [...document.querySelectorAll("main [data-arc-note]")].filter((el) => el.checkVisibility()).map((el) => ({ text: el.textContent.trim(), box: el.getBoundingClientRect() }));
    return {
      visible: notes.length, scrolled: scrollY, map: Math.min(map.bottom, innerHeight) - Math.max(map.top, 0), wide: document.documentElement.scrollWidth - innerWidth,
      whole: notes.filter((n) => inside(n.box)).map((n) => n.text), at: notes.map((n) => `${n.box.top.toFixed(2)}–${n.box.bottom.toFixed(2)}`).join(", "),
    };
  });
  check(seen.visible === 1, `The page shows the note on the arcs ${seen.visible} times: y ${seen.at || "none"}`);
  check(seen.scrolled === 0 && seen.whole.length === 1 && seen.whole[0] === ARC_NOTE, `The note on the arcs is not on the first screen once and in full: y ${seen.at || "none"}, scrolled ${seen.scrolled}`);
  check(seen.map >= 200 && seen.wide <= 0, `Beside the note on the arcs, ${Math.round(seen.map)} px of the globe show and the page is ${seen.wide} px too wide`);
  await page.picture("arc-note");
}

/** Nothing in the bar over the globe is cut off, and it names the drug, in full from 390 px. A long place name stays inside its pin. */
async function traceLabelsFit(page, name) {
  const wrong = await page.evaluate((name) => {
    const inside = (el, box) => { const a = el.getBoundingClientRect(), b = box.getBoundingClientRect(); return a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom; };
    const map = document.querySelector("section[aria-label=Map]");
    const bar = map.querySelector("[data-trace-bar]");
    const label = bar.querySelector("[data-trace-name]");
    const out = [];
    if (label.textContent !== name || label.clientWidth < 120 || (innerWidth >= 390 && label.scrollHeight > label.clientHeight + 1)) out.push(`the drug name "${label.textContent}" is cut to ${label.clientWidth}×${label.clientHeight} px`);
    for (const el of [bar, ...bar.querySelectorAll("button"), window.__find("button", "Expand map")]) if (el?.checkVisibility() && !inside(el, map)) out.push(`"${el.textContent}" leaves the map`);
    if (bar.getBoundingClientRect().bottom - map.getBoundingClientRect().top > 48) out.push("the bar reaches into the space for pins");
    for (const el of bar.children) if (el.checkVisibility() && !inside(el, bar)) out.push(`"${el.textContent}" leaves the bar`);
    for (const pin of map.querySelectorAll(".map-trace-pin")) for (const el of pin.children) if (!inside(el, pin)) out.push(`"${el.textContent}" leaves its pin`);
    return out;
  }, name);
  check(wrong.length === 0, `On the globe, ${wrong.join("; ")}`);
}

/** A cabinet on the globe: its sites, its arcs to the US, its link and its card. */
async function traceCabinet(page, x) {
  await page.goto("/map");
  await mapReady(page);
  check((await atRest(page)).arcs === "0" && !(await page.evaluate(() => window.__find("button", "Save trace card (PNG)"))), "The map draws arcs or offers a trace card with nothing to trace");
  const { feis } = x.product;
  const trace = `/map#feis=${feis}&unconfirmed=${feis[0]}`;
  await page.goto("/");
  await page.goto(trace);
  await mapReady(page);
  await page.waitFor("the cabinet banner", (n) => new RegExp(`Showing \\d+ of ${n} factories from your medicine cabinet`).test(document.querySelector("[data-cabinet-trace]")?.textContent), feis.length);
  const foreign = feis.filter((f) => { const s = readData("factories")[f]; return s.lat !== null && s.country !== "US"; }).length;
  check(foreign > 0 && Number((await atRest(page)).arcs) === foreign, `The globe draws ${(await atRest(page)).arcs} arcs for ${foreign} foreign sites`);
  await arcNoteInView(page);
  includesAll(await page.text("[data-trace-unconfirmed]"), ["1 of these links is unconfirmed."], "The cabinet trace");
  await copyLink(page, "[data-cabinet-trace] button", "Copy map link", trace);
  await saveCard(page, "[data-cabinet-trace] button", "Save trace card (PNG)", "rxfootprint-map-trace-medicine-cabinet.png");
  check(!page.sent.some((r) => r.includes("feis=")), "The map sent the cabinet's factories to the server");
  await page.clean("Cabinet on the map");
  await page.picture("cabinet-trace");
  // An older link moves behind the hash, and does not claim that every link in it is confirmed.
  await page.goto(`/map?feis=${feis}`);
  await page.waitFor("the older link to move", (h) => location.pathname + location.search + location.hash === h, `/map#feis=${feis}`);
  includesAll(await page.text("[data-trace-unconfirmed]"), ["Some of these links may be unconfirmed."], "An older cabinet trace");
  await page.goto(`/map?ndc=${x.product.ndc}`);
  await page.waitFor("the product trace", () => Boolean(window.__find("[data-drug-trace] button", "Save trace card (PNG)")));
  await mapReady(page);
  await arcNoteInView(page);
  await traceLabelsFit(page, x.product.name);
  await saveCard(page, "[data-drug-trace] button", "Save trace card (PNG)", `rxfootprint-map-trace-${x.product.ndc}.png`);
  await page.clean("Trace card");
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

// ---------- the documented places ----------

/** The kinds of evidence behind each filter tab. Written out here, so that a change in the app has to be made twice. */
const ATLAS_TABS = {
  manufacturing: ["antibiotic_hotspot", "manufacturing_watershed", "manufacturing_effluent"], mixed: ["mixed_watershed"], cleanup: ["regulatory_cleanup"], rivers: ["mixed_river_burden"], records: ["regulatory_records"],
};
const CONTINENTS = { Europe: ["HR", "IT"], Asia: ["CN", "IN", "BD", "PK", "JO"], Africa: ["ET", "TN", "KE", "NG"], "North America": ["US", "MX"], "South America": ["BO"] };
const SAVA = "sava_zapresic";
/** Metronidazole from a plant that the Sava record lists. */
const SAVA_NDC = "0245-0860";
const SAVA_FEI = "3002807904";

const atlasPlaces = () => [...readData("hotspots").map((h) => ({ ...h, evidence_kind: "antibiotic_hotspot" })), ...readData("communities")];
const onMap = (places) => places.filter((p) => p.lat !== null && p.lng !== null);
const pinsShown = (page) => page.evaluate(() => [...document.querySelectorAll("[data-atlas] svg [data-place]")].map((g) => g.dataset.place));
const waitForPins = (page, n) => page.waitFor(`${n} markers on the atlas`, (want) => document.querySelectorAll("[data-atlas] svg [data-place]").length === want && !document.querySelector("[data-atlas]").textContent.includes("Loading"), n);
const recordOpen = (page, id) => page.waitFor(`the record of ${id}`, (i) => document.querySelector("#regions article")?.id === i, id);
const sameSet = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

/** Nothing of the globe may come with the atlas: no request, no script and no canvas. */
async function noMapLibrary(page, where) {
  const asked = page.sent.map((r) => JSON.parse(r)[0]).filter((u) => /maplibre|openfreemap/i.test(u));
  check(asked.length === 0 && page.tileRequests.length === 0, `${where} asked for ${asked[0] ?? page.tileRequests[0]}`);
  const files = await mapLibraryFiles(page);
  check(files.length === 0, `${where} loaded MapLibre in ${files.join(", ")}`);
  check(await page.evaluate(() => !document.querySelector("[data-atlas] canvas, .maplibregl-map")), `${where} draws the atlas with something other than SVG`);
}

/** Every place with a point has a marker, every tab counts what it shows, and both agree with the data. */
async function exploreAtlas(page) {
  const all = atlasPlaces();
  const pinned = onMap(all);
  check(pinned.length === 34 && all.length === 35, `The data holds ${pinned.length} places with a point among ${all.length}, expected 34 of 35`);
  await page.goto("/hotspots");
  await waitForPins(page, 34);
  const markers = await page.evaluate(() => [...document.querySelectorAll("[data-atlas] svg [data-place]")].map((g) => ({ id: g.dataset.place, role: g.getAttribute("role"), tab: g.getAttribute("tabindex"), kind: g.getAttribute("aria-label").split(". ").at(-1), drawn: g.getBoundingClientRect().width > 0 })));
  check(sameSet(markers.map((m) => m.id), pinned.map((p) => p.id)), "The markers are not the places of the data");
  check(markers.every((m) => m.role === "button" && m.tab === "0" && m.drawn), "A marker cannot be reached, or is not drawn");
  check(new Set(markers.map((m) => m.kind)).size === new Set(pinned.map((p) => p.evidence_kind)).size && new Set(markers.map((m) => m.kind)).size >= 6, "The markers do not name every kind of evidence");
  for (const [name, countries] of Object.entries(CONTINENTS)) check(pinned.some((p) => countries.includes(p.country) && markers.some((m) => m.id === p.id)), `No marker stands in ${name}`);
  const atlas = await page.text("[data-atlas]");
  includesAll(atlas, ["35 documented places · 15 countries", "A marker shows an area, not a source of pollution."], "The atlas");
  const { name } = all.find((p) => p.id === "us_pharma_wwtps");
  includesAll(atlas, [`“${name}” has no pin, because the studies do not name the sampled plants.`], "The note on the place without a point");

  const list = "[aria-label='Choose a place'] button";
  const tab = async (id, places) => {
    await page.click(`[data-filter=${id}]`);
    await page.waitFor(`the ${places.length} places under ${id}`, (f, s, n) => {
      const pressed = [...document.querySelectorAll("[data-filter][aria-pressed=true]")];
      return pressed.length === 1 && pressed[0].dataset.filter === f && document.querySelectorAll(s).length === n;
    }, id, list, places.length);
    check((await page.text(`[data-filter=${id}] .font-mono`)) === String(places.length), `The ${id} tab counts ${await page.text(`[data-filter=${id}] .font-mono`)} places, and the data ${places.length}`);
    check(sameSet(await pinsShown(page), onMap(places).map((p) => p.id)), `The ${id} tab shows other markers than its places`);
    const open = await page.evaluate(() => { const a = document.querySelector("#regions article"); return { id: a.id, kind: a.dataset.kind }; });
    check(places.some((p) => p.id === open.id && p.evidence_kind === open.kind), `The ${id} tab leaves ${open.id} open, which it hides`);
    check((await page.text("[data-atlas-count]")) === "35 documented places · 15 countries", "A filter changes the total");
  };
  check((await page.evaluate(() => [...document.querySelectorAll("[data-filter]")].map((b) => b.dataset.filter).join())) === ["all", ...Object.keys(ATLAS_TABS)].join(), "The filter tabs are not All and the five categories");
  for (const [id, kinds] of Object.entries(ATLAS_TABS)) {
    const places = all.filter((p) => kinds.includes(p.evidence_kind));
    check(places.length > 0, `The data has no place for ${id}`);
    await tab(id, places);
    await page.clean(`${id} tab of the atlas`);
  }
  await tab("all", all);

  // A marker opens its record and names it in the address, by pointer and by keyboard.
  await page.click("[data-atlas] [data-place=bo_la_paz]");
  await recordOpen(page, "bo_la_paz");
  check(await page.evaluate(() => location.hash === "#bo_la_paz" && document.querySelector("[data-place=bo_la_paz]").getAttribute("aria-pressed") === "true"), "The chosen marker is not in the address, or is not marked");
  await page.evaluate(() => document.querySelector("[data-atlas] [data-place=ke_nairobi]").focus());
  await page.press("Enter");
  await recordOpen(page, "ke_nairobi");
  const small = await smallControls(page);
  check(small.length === 0, `Controls smaller than ${MIN_TARGET}px: ${[...new Set(small)].join(", ")}`);
  await noMapLibrary(page, "The atlas");
  await page.clean("Atlas");
  await page.shot("atlas");
}

/** A link names one place. It opens on that record, with the limits of its kind above the figures. */
async function openPlaceLinks(page) {
  const arrive = async (id) => {
    await page.goto("/leaderboard"); // a new page, so the hash is read on arrival and not as a change
    await page.goto(`/hotspots#${id}`);
    await recordOpen(page, id);
    await page.waitFor(`the record of ${id} on screen`, () => { const { top, bottom } = document.querySelector("#regions article").getBoundingClientRect(); return top < innerHeight * 0.75 && bottom > 0; });
    await page.waitFor(`the marker of ${id}`, (i) => document.querySelector(`[data-atlas] [data-place='${i}']`)?.getAttribute("aria-pressed") === "true", id);
    await page.clean(`/hotspots#${id}`);
    await page.shot(`place-${id}`);
    return { note: await page.text("#regions article [data-scope-note]"), text: await page.text("#regions article"), trace: await page.evaluate(() => document.querySelector("#regions article [data-region-trace]")?.getAttribute("href") ?? null) };
  };
  const listed = (id) => readData("communities").find((c) => c.id === id);

  const sava = await arrive(SAVA);
  includesAll(sava.note, ["no result can be attributed to one listed factory"], "The note on the Sava");
  check(sava.trace === `/map#feis=${sava.trace?.match(/feis=([\d,]+)/)?.[1]}&unconfirmed=&place=${SAVA}` && sameSet(sava.trace.match(/feis=([\d,]+)/)[1].split(","), listed(SAVA).feis), `The Sava record leads to ${sava.trace}`);

  const karst = await arrive("pr_barceloneta_karst");
  includesAll(karst.note, ["industrial solvents, not drug residues", "Check each record for site history and current status."], "The note on Barceloneta");
  includesAll(karst.text, ["The linked site has no known map point, so the globe cannot show it.", "They do not measure medicines."], "The Barceloneta record");
  check(karst.trace === null, `The Barceloneta record offers a trace that has nothing to show: ${karst.trace}`);

  const lahore = await arrive("pk_lahore");
  includesAll(lahore.note.toLowerCase(), ["not linked to any factory"], "The note on Lahore");
  includesAll(await page.text("#regions article [data-place-stats]"), ["#1", "of 137 areas surveyed"], "The Lahore figures");
  includesAll(lahore.text, ["Highest single drug: Paracetamol", "No discharge target exists for a total of many drugs, so we compare it with none."], "The Lahore record");
  check(!/PNEC/.test(lahore.text), "The Lahore record sets a discharge target beside paracetamol, which has none");
  check(lahore.trace === null && !/FDA-registered factories|US products linked here|Factories we place/.test(lahore.text), "The Lahore record counts or traces factories");

  const jersey = await arrive("us_nj");
  includesAll(jersey.note, ["not a water study", "a compliance flag is not proof of harm to neighbors"], "The note on New Jersey");
  includesAll(await page.text("#regions article [data-place-stats]"), ["FDA-registered factories", "with an EPA compliance flag"], "The New Jersey figures");

  // A link to a place that the filter hides wins over the filter. One that the filter shows leaves it alone.
  const pressed = () => page.evaluate(() => document.querySelector("[data-filter][aria-pressed=true]").dataset.filter);
  await page.click("[data-filter=rivers]");
  await page.waitFor("the river surveys", () => document.querySelector("#regions article").dataset.kind === "mixed_river_burden");
  await followHash(page, "#in_delhi");
  await recordOpen(page, "in_delhi");
  check((await pressed()) === "rivers", "A link to a river survey clears the filter for river surveys");
  await followHash(page, "#pr_caguas");
  await recordOpen(page, "pr_caguas");
  await waitForPins(page, 34);
  check((await pressed()) === "all", "A link to a hidden place leaves the filter on");
  await noMapLibrary(page, "The place records");
  await page.clean("Links between places");
}

/** Without the community file the three antibiotic regions stay, the page says what is missing, and one press brings the rest. */
async function loseCommunities(page) {
  const three = readData("hotspots").map((h) => h.id);
  const notice = "#regions [role=alert][data-cause*='communities.json']";
  let undo = await page.refuseFiles(["/data/communities.json"]);
  await page.goto("/hotspots");
  await page.waitFor("the notice", (s) => document.querySelector(s)?.textContent.includes("Could not load the other studied places and permit records."), notice);
  await waitForPins(page, three.length);
  check(sameSet(await pinsShown(page), three), "The three antibiotic regions are not the ones on the map");
  includesAll(await page.text("[data-atlas]"), ["3 documented places", "Incomplete: some places did not load."], "The atlas with a file down");
  check(await page.evaluate(() => ["mixed", "cleanup", "rivers", "records"].every((f) => document.querySelector(`[data-filter=${f}]`).disabled)), "A tab with nothing behind it can be pressed");
  check((await page.text("#regions article")).length > 200, "No record is open with a file down");
  await page.clean("Atlas with a file down");
  await page.shot("atlas-503");
  await page.answerAgain();
  await page.click(`${notice} button`, { text: "Try again" });
  await waitForPins(page, 34);
  check(await page.evaluate((s) => !document.querySelector(s), notice) && !(await page.text("[data-atlas]")).includes("Incomplete"), "The notice stays after the places came back");
  await undo();
  await page.clean("Atlas back");

  // A build from before the file existed answers 404. That is no fault to report, and it must not bring in the sample data.
  undo = await page.refuseFiles(["/data/communities.json"], 404);
  await page.goto("/leaderboard");
  await page.goto("/hotspots#pk_lahore"); // names a place that this build does not have
  await waitForPins(page, three.length);
  check(sameSet(await pinsShown(page), three) && await page.evaluate(() => !document.querySelector("#regions [role=alert]") && Boolean(document.querySelector("#regions article h2"))), "An older build without the file breaks the page");
  await page.clean("Atlas of an older build");
  await undo();
}

/** The places near a cabinet's factories: context below the counts, and never a condition for them. */
async function readCabinetPlaces(page) {
  const section = "[data-cabinet-communities]";
  const ready = async (ndc) => {
    await page.waitFor("the product", (n) => document.querySelector(`[data-cabinet-items] [data-ndc='${n}']`) !== null, ndc);
    await previewDrawn(page);
    includesAll(await page.text("[data-cabinet-stats]"), ["1 of 1"], "The counts");
  };
  await page.goto(`/cabinet#items=${SAVA_NDC}`);
  await ready(SAVA_NDC);
  await page.waitFor("the places", (s) => document.querySelector(s) !== null, section);
  includesAll(await page.text(section), ["Regional water studies and EPA cleanups describe an area, not emissions from any single factory listed on your bottle.", "Sava River", "Water near drug manufacturing", "1 linked factory in this area"], "The places in the cabinet");
  check((await page.evaluate((s) => [...document.querySelectorAll(`${s} a`)].map((a) => a.getAttribute("href")).join(), section)) === `/hotspots#${SAVA}`, "The cabinet does not link to the Sava record alone");
  await page.clean("Places in the cabinet");
  await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: "center" }), section);
  await page.shot("cabinet-places");
  await page.click(`${section} a`, { text: "Sava River" });
  await recordOpen(page, SAVA);
  nothingSent(page, [SAVA_NDC], "The places in the cabinet");

  // A link that nothing confirms ties no place to the reader's medicine.
  const studied = new Set(readData("communities").filter((c) => !["regulatory_records", "mixed_river_burden"].includes(c.evidence_kind)).flatMap((c) => c.feis));
  const weak = readData("search_index").find((d) => d.factories.length > 0 && d.factories.some((f) => studied.has(f.fei)) && d.factories.every((f) => f.unconfirmed_address_match || f.prose_match_unconfirmed));
  check(weak, "The data has no unconfirmed link into a studied place, so that rule was not tried");
  await page.goto(`/cabinet#items=${weak.ndc}`);
  await ready(weak.ndc);
  await page.settled();
  check(await page.evaluate((s) => !document.querySelector(s), section), `An unconfirmed link ties ${weak.ndc} to a studied place`);

  for (const status of [503, 404]) {
    const undo = await page.refuseFiles(["/data/communities.json"], status);
    await page.goto("/leaderboard"); // a new address after the hash alone would not load the page again
    await page.goto(`/cabinet#items=${SAVA_NDC}`);
    await ready(SAVA_NDC);
    await page.settled();
    check(await page.evaluate((s) => !document.querySelector(s) && !document.querySelector("main [role=alert]") && Boolean(document.querySelector("[data-cabinet-share]")), section), `With a ${status} for the places, the cabinet shows them, or shows an error`);
    await page.clean(`Cabinet with a ${status} for the places`);
    await undo();
  }
}

/** The same places on a site's card in the drawer and on its record on the map. */
async function readSitePlaces(page) {
  const places = (root) => page.waitFor(`the places on the site in ${root}`, (r, id) => {
    const el = document.querySelector(`${r} [data-site-communities]`);
    return el?.querySelector(`a[href='/hotspots#${id}']`) && el.textContent.includes("It describes the area, not this site.");
  }, root, SAVA);
  await page.goto(`/?ndc=${SAVA_NDC}`);
  await page.click(`dialog[open] button[aria-controls='site-${SAVA_FEI}']`);
  await places(`dialog[open] #site-${SAVA_FEI}`);
  await page.clean("Places in the drawer");
  await page.goto(`/map?fei=${SAVA_FEI}`);
  await places("[data-site]");
  await mapReady(page);
  await page.clean("Places on the site record");
}

/** From a region to its sites on the globe. The map names the region only while every site in the link is on its record. */
async function traceRegion(page) {
  await page.goto(`/hotspots#${SAVA}`);
  await recordOpen(page, SAVA);
  await page.waitFor("the trace button", () => document.querySelector("[data-region-trace]") !== null);
  const href = await page.evaluate(() => document.querySelector("[data-region-trace]").getAttribute("href"));
  await page.click("[data-region-trace]");
  await page.waitFor("the map of the region", (h) => location.pathname + location.hash === h && document.querySelector("[data-trace-region]") !== null, href);
  await page.settled();
  await mapReady(page);
  includesAll(await page.text("[data-cabinet-trace]"), ["Showing 3 of 3 factories listed under Sava River", "Being in the area is context, not a finding against a site."], "The region trace");
  check(!/medicine cabinet/i.test(await page.text("[data-cabinet-trace]")), "The region trace speaks of a medicine cabinet");
  check((await page.evaluate(() => document.querySelector("[data-trace-region] a").getAttribute("href"))) === `/hotspots#${SAVA}`, "The region trace does not lead back to its record");
  check(!page.sent.some((r) => r.includes("feis=")), "The trace sent its factories to the server");
  await page.clean("Region on the map");
  await page.picture("region-trace");

  // Someone else's site, another region, a river survey, and a site that does not exist.
  const foreign = readData("communities").find((c) => c.id === "dhaka_gazipur_narayanganj").feis[0];
  const feis = href.match(/feis=([\d,]+)/)[1];
  for (const [list, place] of [[`${feis},${foreign}`, SAVA], [foreign, SAVA], [feis, "dhaka_gazipur_narayanganj"], [feis, "pk_lahore"], [`${feis},99999999999`, SAVA], [feis, "constructor"]]) {
    await page.goto("/leaderboard");
    await page.goto(`/map#feis=${list}&unconfirmed=&place=${place}`);
    await page.waitFor(`the edited link to ${place}`, () => /Showing \d+ of \d+ factories/.test(document.querySelector("[data-cabinet-trace]")?.textContent));
    await page.waitFor("the community records", (s) => Number(document.querySelector(s)?.dataset.communities) > 0, FRAME); // the name could only come after them
    const text = await page.text("[data-cabinet-trace]");
    check(text.includes("factories from this link") && !/listed under/.test(text) && !(await page.evaluate(() => document.querySelector("[data-trace-region]"))), `An edited link ties ${list} to ${place}: ${text}`);
  }
  await page.clean("Edited region links");
}

/** The six shortcuts that came with the community records, and the rings around their places. */
async function jumpToNewHubs(page) {
  await page.goto("/map");
  await mapReady(page);
  const rings = onMap(readData("communities")).filter((c) => c.evidence_kind !== "regulatory_records").length;
  await page.waitFor(`${rings} places on the globe`, (s, n) => document.querySelector(s).dataset.communities === String(n), FRAME, rings);
  await page.clean("Map with the places");
  for (const hub of ["Puerto Rico", "Dhaka", "Taizhou", "Shijiazhuang", "Bengaluru", "Zagreb / Sava"]) {
    await page.click("[aria-label='Go to'] button", { text: hub });
    await page.waitFor(`${hub} to be chosen`, (h) => window.__find("[aria-label='Go to'] button", h).getAttribute("aria-pressed") === "true", hub);
    const view = await atRest(page);
    check(Number(view.zoom) >= 7 && Number(view.zoom) <= 9 && view.street === "ready", `${hub} is shown at zoom ${view.zoom} with streets ${view.street}`);
    check(await page.evaluate((r) => document.querySelectorAll(r).length > 0, ROW), `No site is listed for ${hub}`);
    await page.clean(`${hub} on the map`);
  }
  await page.picture("hub-zagreb");
  // Beside the sites of one everyday medicine a ring would read as a finding about it.
  await page.goto(`/map?ndc=${CABINET[0]}`);
  await page.waitFor("the product trace", () => document.querySelector("[data-drug-trace]") !== null);
  await mapReady(page);
  await page.waitFor("the rings to go", (s) => document.querySelector(s).dataset.communities === "0", FRAME);
  await page.clean("Everyday trace without rings");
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
      await step("search by a brand and keep it apart from its ingredient", size, searchByBrand);
      await step("wait for the everyday catalog without counting early", size, waitForEverydayDrugs);
      await step("lose the everyday catalog and get it back", size, (p) => loseEverydayDrugs(p, "everyday.json"));
      await step("lose the factory file that the everyday catalog needs", size, (p) => loseEverydayDrugs(p, "factories.json"));
      await step("meet an error 503 on the audit, the map and the lookup", size, refuseEverydayDrugs);
      await step("get the drug index and the factory records back with one press", size, recoverTogether);
      await step("search for a pharmacy and a condition", size, searchForOtherThings);
      await step("explore everyday drugs and categories", size, exploreEverydayDrugs);
      await step("build a medicine cabinet and share it", size, buildCabinet);
      await step("open a shared cabinet and trace it", size, openSharedCabinet);
      await step("meet an error 503 on the cabinet", size, refuseCabinet);
      await step("share one record and add it to a cabinet", size, shareRecord);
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
      await step("explore the atlas of documented places", size, exploreAtlas);
      await step("open links to single places", size, openPlaceLinks);
      await step("lose the community records and get them back", size, loseCommunities);
      await step("see the places near a cabinet's factories", size, readCabinetPlaces);
      if (expiring) await step(`warn that ${expiring.number} needs renewal`, size, (p) => checkExpiry(p, expiring));
    }
    await step("visit /cabinet", SMALL, (p) => visitRoute(p, "/cabinet"));
    await step("build a medicine cabinet and share it", SMALL, buildCabinet);
    await step("open a shared cabinet and trace it", SMALL, openSharedCabinet);
    await step("meet an error 503 on the cabinet", SMALL, refuseCabinet);
    await step("share one record and add it to a cabinet", SMALL, shareRecord);
    await step("explore the atlas of documented places", SMALL, exploreAtlas);
    await step("open links to single places", SMALL, openPlaceLinks);
    await step("read the methods and the open data", SMALL, readReferenceTabs);
    const x = mapExamples();
    const bare = await browse("Chrome without WebGL", "bare", "--disable-gpu", "--disable-3d-apis", "--disable-software-rasterizer");
    for (const size of SIZES) {
      const map = (name, run, options) => step(`map: ${name}`, size, (p) => run(p, x), { scale: 2, ...options });
      await map("see the globe and leave it", exploreGlobe);
      await map("search, filter and jump", filterMap);
      await map("follow links to a product and to a site", followMapLinks);
      await map("trace a medicine cabinet and save its card", traceCabinet);
      await map("follow a link from the audit", mapFromAudit);
      await map("open a point that several sites share", openSharedPoint);
      await map("read a site at street level", inspectSites);
      await map("use the controls and trace a brand", useMapControls);
      await map("trace everyday drug and inspect TRI 2025", traceEverydayAndTri);
      await map("carry on with the tile host blocked", (p) => loseStreets(p, x, "blocked"));
      await map("carry on when only the tiles fail", (p) => loseStreets(p, x, "broken"));
      await map("see the places on a site's card and record", readSitePlaces);
      await map("trace a region from the atlas, and not from an edited link", traceRegion);
      await map("jump to the new hubs", jumpToNewHubs);
      await map("use the flat map without WebGL", useFlatMap, { browser: bare });
    }
    await step("map: trace a medicine cabinet and save its card", SMALL, (p) => traceCabinet(p, x), { scale: 2 });
    await step("map: jump to the new hubs", SMALL, jumpToNewHubs, { scale: 2 });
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
