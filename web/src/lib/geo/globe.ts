/** The geometry of the home page's canvas globe. An orthographic view, with no map library. */

export type Vec = readonly [number, number, number];
/** Where the viewer stands, in degrees. */
export interface View { lat: number; lon: number }
/** A point on the unit disc. `coast` says whether the edge from here to the next point is a real shore, and not the horizon or a cut in the data. */
export interface EdgePoint { x: number; y: number; coast: boolean }
/** One corner of a land ring, with its place on the sphere. */
export interface RingPoint { at: Vec; seam: boolean }

const RAD = Math.PI / 180;
/** Radians between two points along the horizon. */
const LIMB_STEP = 4 * RAD;

export function toVec(lat: number, lon: number): Vec {
  const [p, l] = [lat * RAD, lon * RAD];
  return [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)];
}

/** Turns the sphere for a view: x to the right, y up, z toward the viewer. */
export function rotator({ lat, lon }: View): (v: Vec) => Vec {
  const [cosLon, sinLon, cosLat, sinLat] = [Math.cos(lon * RAD), Math.sin(lon * RAD), Math.cos(lat * RAD), Math.sin(lat * RAD)];
  return ([x, y, z]) => {
    const toward = x * cosLon + y * sinLon;
    return [y * cosLon - x * sinLon, z * cosLat - toward * sinLat, toward * cosLat + z * sinLat];
  };
}

/** Marks the edges that the data cuts along the antimeridian and at the pole, which are no shore. */
export function prepareRing(ring: readonly (readonly [number, number])[]): RingPoint[] {
  return ring.map(([lon, lat], i) => {
    const [nextLon, nextLat] = ring[(i + 1) % ring.length]!;
    return { at: toVec(lat, lon), seam: (Math.abs(lon) >= 180 && Math.abs(nextLon) >= 180) || (lat <= -90 && nextLat <= -90) };
  });
}

/**
 * Sutherland–Hodgman against the horizon (z >= 0). Where a ring leaves the near
 * side and comes back, the gap is closed along the rim, so no chord cuts across
 * the sphere.
 */
export function clipRing(ring: readonly RingPoint[], turn: (v: Vec) => Vec): EdgePoint[] {
  const seen = ring.map((p) => turn(p.at));
  const out: (EdgePoint & { leaves?: boolean })[] = [];
  seen.forEach((a, i) => {
    const b = seen[(i + 1) % seen.length]!;
    const [near, nextNear] = [a[2] >= 0, b[2] >= 0];
    if (near) out.push({ x: a[0], y: a[1], coast: !ring[i]!.seam });
    if (near === nextNear) return;
    const t = a[2] / (a[2] - b[2]);
    const [x, y] = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
    const length = Math.hypot(x, y) || 1;
    out.push({ x: x / length, y: y / length, coast: !near && !ring[i]!.seam, leaves: near });
  });
  return out.flatMap(({ leaves, ...p }, i) => {
    if (!leaves) return [p];
    const back = out[(i + 1) % out.length]!;
    const from = Math.atan2(p.y, p.x);
    const sweep = Math.atan2(Math.sin(Math.atan2(back.y, back.x) - from), Math.cos(Math.atan2(back.y, back.x) - from));
    const steps = Math.floor(Math.abs(sweep) / LIMB_STEP);
    return [p, ...Array.from({ length: steps }, (_, k) => {
      const angle = from + (sweep * (k + 1)) / (steps + 1);
      return { x: Math.cos(angle), y: Math.sin(angle), coast: false };
    })];
  });
}

/** The great circle between two places. `lift` rises from 0 at both ends to 1 in the middle. */
export function geodesic(a: Vec, b: Vec, steps = 64): { at: Vec; lift: number }[] {
  const angle = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  const sin = Math.sin(angle);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const [p, q] = sin < 1e-4 ? [1, 0] : [Math.sin((1 - t) * angle) / sin, Math.sin(t * angle) / sin];
    return { at: [p * a[0] + q * b[0], p * a[1] + q * b[1], p * a[2] + q * b[2]], lift: Math.sin(Math.PI * t) };
  });
}

/** Degrees to turn from one longitude to another, the short way round. */
export const shortWay = (from: number, to: number): number => ((((to - from + 180) % 360) + 360) % 360) - 180;
