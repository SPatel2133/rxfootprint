import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ErrorPage from "@/app/error";
import { PathwayDiagram } from "@/components/PathwayDiagram";
import { MILESTONES, PolicyTimeline } from "@/components/PolicyTimeline";
import { WatershedEvidence } from "@/components/WatershedEvidence";
import { WhoLevels } from "@/components/WhoLevels";
import { bibtex, datasetJsonLd, jsonLdText } from "../dataset";
import { validateDataset } from "../datasets";
import { GLOSSARY } from "../glossary";
import { pageMetadata } from "../metadata";
import { publicUrl } from "../site";

const html = (c: Parameters<typeof createElement>[0]) => renderToStaticMarkup(createElement(c as never));

describe("glossary", () => {
  it("covers the terms the pages promise, each with a unique anchor and its own caution", () => {
    const ids = GLOSSARY.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ["api-fdf", "fei", "duns", "anda", "te-codes", "pnec", "loq", "cetp", "zld", "dmr-npdes"]) expect(ids).toContain(id);
    for (const e of GLOSSARY) for (const s of [e.definition, e.here, e.source?.url]) expect(s).toBeTruthy();
  });

  it("has an entry behind every link to it", () => {
    const used = readdirSync("src/components", { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx")).flatMap((f) => [...readFileSync(`src/components/${f}`, "utf8").matchAll(/<Term id="([^"]+)"/g)].map((m) => m[1]!));
    expect(used.length).toBeGreaterThan(8);
    expect(used.filter((id) => !GLOSSARY.some((e) => e.id === id))).toEqual([]);
  });
});

it("states each WHO rule, and shows one rule where WHO sets one", () => {
  const text = html(WhoLevels).replace(/<[^>]+>/g, "");
  for (const s of [
    "Formulation", "Chemical synthesis", "Fermentation", "Discharge to land", "Resistance selection, PNECres", "Ecotoxicity, PNECeco", "Analytical LOQ", "Solid waste", "Zero liquid discharge",
    "EC ÷ 10 is below PNECres, after dilution", "EC is below PNECres before any dilution", "at least 99%", "80%", "WHO uses 100 for the sea",
  ]) expect(text).toContain(s);
  expect(text.match(/Both levels/g)).toHaveLength(4);
});

it("draws the whole pathway and says it in text for screen readers", () => {
  const out = html(PathwayDiagram);
  expect(out).toContain("10.1007/s40572-026-00565-3");
  const spoken = out.match(/id="pathway-text"[^>]*>([^<]*)/)![1]!;
  for (const s of ["API manufacturing", "Effluent containing API", "CETP / WWTP treatment", "groundwater and sediment", "1, AMR selection", "2, Ecological toxicity", "3, Human exposure"]) expect(spoken).toContain(s);
});

it("sources every milestone in date order, and does not oversell a proposal", () => {
  expect(MILESTONES.map((m) => m.dateTime)).toEqual(MILESTONES.map((m) => m.dateTime).toSorted());
  for (const m of MILESTONES) expect(m.source.url).toMatch(/^https:/);
  const out = html(PolicyTimeline);
  for (const s of ["23 Dec 2026", "24 Dec 2028", "By 24 Jun 2029", "It sets no wastewater limit", "not every antibiotic the NHS buys"]) expect(out).toContain(s);
});

it("cites the river study and the critique of thresholds", () => {
  const out = html(WatershedEvidence);
  for (const s of ["PMC8872717", "10.1016/j.socscimed.2026.119292", "1,052 sampling sites", "25.7% of sites"]) expect(out).toContain(s);
});

describe("dataset citation", () => {
  const source = { id: "x", name: "A </script><b>", url: "https://example.org", retrieved_at: "2026-12-25" };

  it("writes a BibTeX entry from the build date, without inventing an address", () => {
    const entry = bibtex({ generated_at: "2026-12-25T00:00:00Z" }, null);
    expect(entry).toMatch(/^@misc\{rxfootprint2026,/);
    expect(entry).toContain("version = {Data built 2026-12-25}");
    expect(entry).not.toMatch(/url|localhost|undefined|null/);
    expect(bibtex({}, "https://rx.example")).toContain("url     = {https://rx.example/hotspots#open-data}");
    expect(bibtex({ build_mode: "fda_only", generated_at: "2026-12-25" }, null)).toContain("FDA-only build");
  });

  it("describes the files as a schema.org Dataset that cannot break out of its script", () => {
    const data = datasetJsonLd({ generated_at: "2026-12-25", sources: [source, source] }, "https://rx.example", true);
    expect(data).toMatchObject({ "@type": "Dataset", dateModified: "2026-12-25", license: "https://rx.example/hotspots#reuse" });
    expect(data.isBasedOn).toHaveLength(1);
    expect(data.distribution[0]!.contentUrl).toBe("https://rx.example/data/datapackage.json");
    expect(jsonLdText(data)).not.toContain("</script>");
    expect(JSON.parse(jsonLdText(data))).toEqual(data);
    // Structured data must not point at files that are not there.
    for (const { contentUrl } of datasetJsonLd({}, "https://rx.example", false).distribution) expect(existsSync(`public/data/${contentUrl.split("/").at(-1)}`)).toBe(true);
  });

  it("takes the public address from the deployment, or admits it has none", () => {
    expect(publicUrl({ NEXT_PUBLIC_SITE_URL: "https://rx.example/path/" })).toBe("https://rx.example");
    expect(publicUrl({ VERCEL_PROJECT_PRODUCTION_URL: "rx.vercel.app" })).toBe("https://rx.vercel.app");
    for (const env of [{}, { NEXT_PUBLIC_SITE_URL: "not a url" }]) expect(publicUrl(env)).toBeNull();
  });
});

it("gives each page one canonical address and a preview that matches its title", () => {
  expect(pageMetadata("/audit", "Formulary audit", "d")).toMatchObject({
    title: "Formulary audit", alternates: { canonical: "/audit" }, openGraph: { url: "/audit", title: "Formulary audit · RxFootprint" },
  });
  expect(pageMetadata("/", null, "d")).not.toHaveProperty("title");
});

it("accepts a study region that no US product is linked to", () => {
  const pearl = { id: "pearl_river_delta", name: "Pearl River Delta", region: "Guangdong", country: "CN", lat: 22.8, lng: 113.5, summary: "", key_contaminants: [], studies: [] };
  expect(validateDataset("hotspots", [pearl])).toHaveLength(1);
  expect(validateDataset("hotspots", [{ ...pearl, factory_count: 0, ndc_count: 0, antibiotic_ndc_count: null }])).toHaveLength(1);
});

it("offers a way back after a crash, without showing the raw error", () => {
  const out = renderToStaticMarkup(createElement(ErrorPage, { error: Object.assign(new Error("secret detail"), { digest: "abc123" }), reset: () => {} }));
  for (const s of ["Try again", 'href="/"', "abc123"]) expect(out).toContain(s);
  expect(out).not.toContain("secret detail");
});
