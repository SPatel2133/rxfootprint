import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateDataset } from "../datasets";
import { decodeEveryday, validateEverydayPayload } from "../everyday";
import { clipRing, geodesic, prepareRing, rotator, shortWay, toVec } from "../geo/globe";
import { GLOBE_LAND } from "../geo/globeLand";
import { buildSpecimens, sitePoints } from "../specimens";

const read = (n: string): unknown => JSON.parse(readFileSync(`public/data/${n}.json`, "utf8"));
const factories = validateDataset("factories", read("factories"));
const catalog = [...validateDataset("search_index", read("search_index")), ...decodeEveryday(validateEverydayPayload(read("everyday")), factories)];
const specimens = buildSpecimens(catalog, factories);
const get = (id: string) => specimens.find((s) => s.id === id)!;
const row = (id: string, label: RegExp) => get(id).rows.find((r) => label.test(r.label))!;

describe("the specimens on the home page", () => {
  it("are all there, in the order of the links, with four rows each", () => {
    expect(specimens.map((s) => s.trigger)).toEqual(["Vancomycin", "Ibuprofen", "Lipitor", "Ozempic", "Tylenol", "Ceftriaxone"]);
    for (const s of specimens) expect(s.rows.map((r) => r.label.replace(/sites$/, "site")), s.id).toEqual(["Bottle label", "Linked site", "Active ingredient", "Wastewater"]);
  });

  it("name every record against a linked site, apart from the wastewater row", () => {
    expect(get("vancomycin").siteNotes).toEqual([expect.stringContaining("EPA screening threshold (not an EPA designation)")]);
    expect(get("ibuprofen").siteNotes).toEqual([expect.stringContaining("Indian pollution-board order on file for a linked site (not a wastewater measurement)")]);
    expect(get("ceftriaxone").siteNotes).toEqual([expect.stringMatching(/^BSI certificate at 1 of 2 linked sites/)]);
    for (const s of specimens) expect(row(s.id, /Wastewater/).value).toBe(s.id === "tylenol" ? "Not covered" : "None found in the sources we checked");
  });

  it("never pass a product off as the brand, or an unread label as a blank one", () => {
    expect(get("lipitor").caveat).toMatch(/^Not Lipitor itself\. .+ does not make products interchangeable\.$/);
    expect(get("tylenol").ndc).toBeNull();
    expect(get("tylenol").caveat).toBe("Tylenol is sold over the counter, which this index doesn’t cover. None of these 394 products is Tylenol.");
    expect(row("ozempic", /Linked/).value).toBe("No factory on record");
    for (const id of ["ibuprofen", "lipitor", "ozempic"]) expect(row(id, /ingredient/).value).toBe("Not checked yet");
    expect(row("vancomycin", /ingredient/).value).toBe("Maker named");
    expect(row("ceftriaxone", /ingredient/).value).toBe("Checked, not named");
    expect(JSON.stringify(specimens).replaceAll("not undisclosed", "")).not.toMatch(/undisclosed|safer|equivalent/i);
  });

  it("draw only mapped sites, and an arc only from abroad", () => {
    expect(row("vancomycin", /Linked/).value).toBe(`5 linked · ${get("vancomycin").mapped} mapped · 3 countries`);
    expect(get("vancomycin").pins.some((p) => p.foreign)).toBe(true);
    expect(get("vancomycin").pins.filter((p) => !p.foreign).every((p) => p.lon < -60)).toBe(true);
    expect(get("ozempic").pins).toEqual([]);
    const points = sitePoints(factories);
    expect(points.length).toBeGreaterThan(550);
    expect(points.every(([lon, lat]) => Math.abs(lon) <= 180 && Math.abs(lat) <= 90)).toBe(true);
  });
});

describe("the canvas globe", () => {
  const land = GLOBE_LAND.map(prepareRing);

  it("holds small, whole land shapes and stays off the map library", () => {
    expect(GLOBE_LAND.length).toBeGreaterThan(80);
    expect(readFileSync("src/lib/geo/globeLand.ts").length).toBeLessThan(45_000);
    for (const f of ["src/components/HeroGlobe.tsx", "src/components/HomePlate.tsx", "src/components/SpecimenLedger.tsx", "src/lib/geo/globe.ts", "src/lib/specimens.ts"]) expect(readFileSync(f, "utf8"), f).not.toMatch(/maplibre/i);
  });

  it("puts the point under the viewer in the middle, and east to the right", () => {
    const turn = rotator({ lat: 20, lon: 70 });
    const [x, y, z] = turn(toVec(20, 70));
    expect([x, y, z].map((n) => +n.toFixed(6) + 0)).toEqual([0, 0, 1]);
    expect(turn(toVec(20, 80))[0]).toBeGreaterThan(0);
    expect(turn(toVec(30, 70))[1]).toBeGreaterThan(0);
  });

  it("never draws a chord across the sphere, from any side", () => {
    for (let lon = -180; lon < 180; lon += 30) {
      for (const lat of [-60, -20, 0, 32, 70]) {
        const turn = rotator({ lat, lon });
        for (const ring of land) {
          const clipped = clipRing(ring, turn);
          clipped.forEach((p, i) => {
            const q = clipped[(i + 1) % clipped.length]!;
            expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(1 + 1e-9);
            const onRim = [p, q].every((e) => Math.hypot(e.x, e.y) > 1 - 1e-9);
            // Along the rim a step is short. A longer edge between two rim points would cut across the disc.
            if (onRim && Math.hypot(p.x - q.x, p.y - q.y) > 0.2) throw new Error(`A chord at ${lat}, ${lon}`);
          });
        }
      }
    }
  });

  it("leaves a ring on the near side as it is, and drops one on the far side", () => {
    const ring = prepareRing([[0, 0], [10, 0], [10, 10]]);
    expect(clipRing(ring, rotator({ lat: 0, lon: 0 }))).toHaveLength(3);
    expect(clipRing(ring, rotator({ lat: 0, lon: 180 }))).toHaveLength(0);
  });

  it("follows the great circle and turns the short way", () => {
    const arc = geodesic(toVec(17, 78), toVec(39.8, -98.5));
    expect(arc.every(({ at }) => Math.abs(Math.hypot(...at) - 1) < 1e-9)).toBe(true);
    expect([arc[0]!.lift, arc[32]!.lift]).toEqual([0, 1]);
    expect([shortWay(170, -170), shortWay(-170, 170), shortWay(10, 30)]).toEqual([20, -20, 20]);
  });
});
