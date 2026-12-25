import { geoMercator, geoNaturalEarth1 } from "d3-geo";
import { INDIA, WORLD } from "./shapes";

type Point = [number, number] | null;

const world = geoNaturalEarth1()
  .scale(WORLD.scale)
  .translate([WORLD.translate[0], WORLD.translate[1]]);

const india = geoMercator()
  .center([INDIA.center[0], INDIA.center[1]])
  .scale(INDIA.scale)
  .translate([INDIA.width / 2, INDIA.height / 2]);

export const projectWorld = (lng: number, lat: number): Point => world([lng, lat]);

/** Null when the point falls outside the India panel. */
export function projectIndia(lng: number, lat: number): Point {
  const p = india([lng, lat]);
  if (!p) return null;
  const [x, y] = p;
  return x < 0 || y < 0 || x > INDIA.width || y > INDIA.height ? null : p;
}
