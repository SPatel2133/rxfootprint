"use client";

import { useEffect, useMemo, useRef } from "react";
import { clipRing, geodesic, prepareRing, rotator, shortWay, toVec, type Vec, type View } from "@/lib/geo/globe";
import { GLOBE_LAND } from "@/lib/geo/globeLand";
import { US_MARKET_POINT } from "@/lib/map";
import type { SpecimenPin } from "@/lib/specimens";

/** Flat inks. A canvas cannot read the tokens in globals.css. */
const INK = {
  ocean: "#16181c", land: "#252930", coast: "#5a6069", graticule: "rgba(243,239,230,0.07)", rim: "rgba(243,239,230,0.32)",
  site: "rgba(243,239,230,0.42)", arc: "#dc5135", us: "#f3efe6", leader: "rgba(243,239,230,0.55)", plate: "#101113", label: "#f3efe6",
};
const GLIDE_MS = 850;
const LABEL_HEIGHT = 16;
const LABEL_FONT = '500 10px "IBM Plex Mono", ui-monospace, monospace';
/** Where a label may stand from its pin, in the order they are tried. */
const LABEL_PLACES = [[-14, 24], [16, -20], [-14, -22], [16, 24], [16, -42], [-14, 46], [16, 46], [-14, -44]] as const;

const LAND = GLOBE_LAND.map(prepareRing);
const range = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
const GRATICULE: Vec[][] = [
  ...range(-60, 60, 30).map((lat) => range(-180, 180, 3).map((lon) => toVec(lat, lon))),
  ...range(-180, 150, 30).map((lon) => range(-84, 84, 3).map((lat) => toVec(lat, lon))),
];
const US = toVec(US_MARKET_POINT[1], US_MARKET_POINT[0]);

interface Scene { sites: Vec[]; pins: (SpecimenPin & { at: Vec })[]; arcs: { at: Vec; lift: number }[][] }
interface Box { x: number; y: number; w: number }

function draw(ctx: CanvasRenderingContext2D, w: number, h: number, view: View, { sites, pins, arcs }: Scene) {
  ctx.clearRect(0, 0, w, h);
  const r = Math.min(w, h) * 0.44;
  const [cx, cy] = [w / 2, h / 2];
  const turn = rotator(view);
  const px = (x: number) => cx + x * r;
  const py = (y: number) => cy - y * r;
  const disc = (x: number, y: number, size: number) => {
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
  };
  /** Breaks wherever `shown` says that a point is behind the globe. */
  const line = (points: { x: number; y: number; shown: boolean }[]) => {
    ctx.beginPath();
    let on = false;
    for (const p of points) {
      if (p.shown) ctx[on ? "lineTo" : "moveTo"](p.x, p.y);
      on = p.shown;
    }
    ctx.stroke();
  };

  ctx.fillStyle = INK.ocean;
  disc(cx, cy, r);
  ctx.fill();

  ctx.strokeStyle = INK.graticule;
  ctx.lineWidth = 0.6;
  for (const g of GRATICULE) line(g.map((v) => { const [x, y, z] = turn(v); return { x: px(x), y: py(y), shown: z > 0 }; }));

  ctx.fillStyle = INK.land;
  ctx.strokeStyle = INK.coast;
  ctx.lineWidth = 0.7;
  for (const ring of LAND) {
    const shape = clipRing(ring, turn);
    if (shape.length < 3) continue;
    ctx.beginPath();
    shape.forEach((p, i) => ctx[i === 0 ? "moveTo" : "lineTo"](px(p.x), py(p.y)));
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    shape.forEach((p, i) => {
      if (!p.coast) return;
      const q = shape[(i + 1) % shape.length]!;
      ctx.moveTo(px(p.x), py(p.y));
      ctx.lineTo(px(q.x), py(q.y));
    });
    ctx.stroke();
  }

  ctx.fillStyle = INK.site;
  for (const v of sites) {
    const [x, y, z] = turn(v);
    if (z <= 0.03) continue;
    disc(px(x), py(y), 1.2);
    ctx.fill();
  }

  ctx.strokeStyle = INK.rim;
  ctx.lineWidth = 0.9;
  disc(cx, cy, r);
  ctx.stroke();

  // Over the rim an arc stands clear of the globe, so it stays in sight there until it dips behind.
  ctx.strokeStyle = INK.arc;
  ctx.lineWidth = 1.4;
  ctx.setLineDash([4, 3]);
  for (const arc of arcs) {
    line(arc.map(({ at, lift }) => {
      const [x, y, z] = turn(at);
      const up = 1 + 0.13 * lift;
      return { x: px(x * up), y: py(y * up), shown: z > 0 || Math.hypot(x, y) * up > 1 };
    }));
  }
  ctx.setLineDash([]);

  const taken: Box[] = [];
  ctx.font = LABEL_FONT;
  const label = (text: string, x: number, y: number) => {
    const width = ctx.measureText(text).width + 8;
    const boxes = LABEL_PLACES.map(([dx, dy]) => ({ x: dx < 0 ? x + dx - width : x + dx, y: y + dy - LABEL_HEIGHT / 2, w: width, tip: [x + dx, y + dy] as const }));
    const box = boxes.find((b) => b.x >= 1 && b.x + b.w <= w - 1 && b.y >= 1 && b.y + LABEL_HEIGHT <= h - 1
      && !taken.some((t) => b.x < t.x + t.w + 3 && t.x < b.x + b.w + 3 && Math.abs(b.y - t.y) < LABEL_HEIGHT + 2));
    if (!box) return;
    taken.push(box);
    ctx.strokeStyle = INK.leader;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(...box.tip);
    ctx.stroke();
    ctx.fillStyle = INK.plate;
    ctx.fillRect(box.x, box.y, box.w, LABEL_HEIGHT);
    ctx.fillStyle = INK.label;
    ctx.fillText(text, box.x + 4, box.y + 11.5);
  };
  const mark = (x: number, y: number, size: number, ink: string) => {
    ctx.fillStyle = ink;
    ctx.strokeStyle = INK.ocean;
    ctx.lineWidth = 1.2;
    disc(x, y, size);
    ctx.fill();
    ctx.stroke();
  };

  const shown = pins.map((p) => ({ ...p, seen: turn(p.at) })).filter((p) => p.seen[2] > 0.02).map((p) => ({ ...p, x: px(p.seen[0]), y: py(p.seen[1]) }));
  const [ux, uy, uz] = turn(US);
  const usShown = arcs.length > 0 && uz > 0.02;
  // The marks keep clear of every label, so they are placed first and drawn last.
  for (const p of shown) taken.push({ x: p.x - 4, y: p.y - LABEL_HEIGHT / 2, w: 8 });
  for (const p of shown) label(p.label, p.x, p.y);
  if (usShown) label("US MARKET", px(ux), py(uy));
  for (const p of shown) {
    mark(p.x, p.y, 3.8, p.foreign ? INK.arc : INK.us);
    if (p.exact) continue;
    ctx.strokeStyle = p.foreign ? INK.arc : INK.us;
    ctx.lineWidth = 0.9;
    disc(p.x, p.y, 7.2);
    ctx.stroke();
  }
  if (usShown) mark(px(ux), py(uy), 3.2, INK.us);
}

/**
 * The home page's globe: a flat plate on a 2D canvas, with real coastlines, every
 * mapped site, and the linked sites of one product. It loads no map library and
 * no tiles. The ledger below says in words what it shows.
 */
export function HeroGlobe({ sites, pins, view, label }: {
  /** Every mapped site as [lon, lat]. */
  sites: readonly (readonly [number, number])[];
  pins: SpecimenPin[];
  /** Where the globe turns to for these pins. */
  view: View;
  label: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const globe = useRef<{ show: (scene: Scene) => void; stepTo: (view: View) => void } | null>(null);
  const start = useRef(view);
  const siteVecs = useMemo(() => sites.map(([lon, lat]) => toVec(lat, lon)), [sites]);
  const scene = useMemo<Scene>(() => {
    const placed = pins.map((p) => ({ ...p, at: toVec(p.lat, p.lon) }));
    return { sites: siteVecs, pins: placed, arcs: placed.filter((p) => p.foreign).map((p) => geodesic(p.at, US)) };
  }, [siteVecs, pins]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    let now: View = { ...start.current };
    let current: Scene | null = null;
    let [width, height, frame] = [0, 0, 0];
    let held: { x: number; y: number } | null = null;

    const paint = () => {
      if (current && width > 10 && height > 10) draw(ctx, width, height, now, current);
    };
    const stop = () => cancelAnimationFrame(frame);
    const stepTo = (to: View) => {
      stop();
      const from = { ...now };
      const [turnLon, turnLat] = [shortWay(from.lon, to.lon), to.lat - from.lat];
      if (width === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches || Math.abs(turnLon) + Math.abs(turnLat) < 0.1) {
        now = { ...to };
        paint();
        return;
      }
      const began = performance.now();
      const tick = (t: number) => {
        const part = Math.min(1, Math.max(0, t - began) / GLIDE_MS);
        const eased = 1 - (1 - part) ** 3;
        now = { lat: from.lat + turnLat * eased, lon: from.lon + turnLon * eased };
        paint();
        if (part < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };
    globe.current = { show: (s) => { current = s; paint(); }, stepTo };

    const size = new ResizeObserver(() => {
      const [w, h] = [el.clientWidth, el.clientHeight];
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      [width, height] = [w, h];
      el.width = Math.max(1, Math.round(w * dpr));
      el.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paint();
    });
    size.observe(el);
    void document.fonts?.load(LABEL_FONT).then(paint, () => {});

    const down = (e: PointerEvent) => {
      if (e.button !== 0) return;
      stop();
      held = { x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!held) return;
      const [dx, dy] = [e.clientX - held.x, e.clientY - held.y];
      held = { x: e.clientX, y: e.clientY };
      now = { lon: now.lon - dx * 0.35, lat: Math.max(-65, Math.min(70, now.lat + dy * 0.3)) };
      paint();
    };
    const up = () => { held = null; };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    return () => {
      stop();
      size.disconnect();
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      globe.current = null;
    };
  }, []);

  useEffect(() => globe.current?.show(scene), [scene]);
  useEffect(() => globe.current?.stepTo(view), [view]);

  // A finger moves the globe sideways and still scrolls the page up and down.
  return <canvas ref={canvas} data-hero-globe role="img" aria-label={label} className="block size-full cursor-grab touch-pan-y active:cursor-grabbing" />;
}
