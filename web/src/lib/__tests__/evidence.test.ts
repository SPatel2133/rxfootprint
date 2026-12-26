import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CertificateScope, EvidenceMatrix, MixedNotice, PnecTargets } from "@/components/Evidence";
import { Metrics } from "@/components/Auditor";
import { ResultRow } from "@/components/DrugLookup";
import { LabelDeclarations, LotNote } from "@/components/LabelDeclarations";
import { StudyContext } from "@/components/HotspotExplorer";
import { BenchmarkCallout } from "@/components/Leaderboard";
import { supplyReason } from "../alternatives";
import { parseCsv } from "../csv";
import { certificatesOf, certificateStandard, declaresApi, evidenceMatrix, mixedEvidence, mixedLabel, operationsOf, rowStatusLabel } from "../evidence";
import { auditFormulary, auditReportCsv, parseFormulary, summarise } from "../formulary";
import { indexesFor } from "../indexes";
import { filtersFor } from "../search";
import { bsiScope, productTierLabel, tierInfo } from "../tiers";
import { FALLBACK } from "../fallbackData";
import { declarationTexts, isRepackaged, isRepackLabel, LOT_NOTE, operationNames } from "../spl";
import type { Drug, EvidenceKey, Factory, SplEvidence, SplMap } from "../types";
import { drug, site } from "./fixtures";

const status = (d: Drug, key: EvidenceKey, factories = {}) => evidenceMatrix(d, factories).find((r) => r.key === key)!;

describe("evidence matrix", () => {
  it("never infers an API maker from registered operations", () => {
    const registered = site({ fei: "1", tier: "undisclosed", product_role_declaration: "unspecified", site_registered_operations: ["API MANUFACTURE"] });
    const d = drug({ ndc: "1111-1111", best_tier: "undisclosed", factories: [registered] });
    expect(declaresApi(registered)).toBe(false);
    expect(status(d, "api_identity").status).toBe("unresolved");
    expect(status(d, "fdf_identity").status).toBe("unresolved");
  });

  it("documents the API site only when the product record declares it", () => {
    const api = site({ fei: "1", name: "Acme API", tier: "undisclosed", product_role_declaration: "api_only_declared" });
    const d = drug({ ndc: "1111-1111", best_tier: "undisclosed", factories: [api, site({ fei: "2", tier: "undisclosed" })] });
    expect(status(d, "api_identity")).toMatchObject({ status: "documented", detail: expect.stringContaining("Acme API") });
  });

  it("uses the pipeline's status and does not call Benchmark-only reporting public", () => {
    const d = drug({ ndc: "1111-1111", best_tier: "undisclosed", evidence_summary: { company_reporting: "partially_documented" } });
    expect(status(d, "company_reporting")).toMatchObject({ status: "partially_documented", detail: expect.stringMatching(/confidentially.*cannot check it in public/) });
  });

  it("names every flagged site", () => {
    const d = drug({ ndc: "1111-1111", best_tier: "company_disclosed", factories: [site({ fei: "1", tier: "company_disclosed" }), site({ fei: "2", tier: "epa_flagged" })] });
    expect(status(d, "regulatory_record")).toMatchObject({ status: "compliance_flag", detail: expect.stringContaining("Factory 2") });
  });

  it("renders all five questions with a status in words", () => {
    const html = renderToStaticMarkup(createElement(EvidenceMatrix, { drug: drug({ ndc: "1111-1111", best_tier: "undisclosed" }), factories: null }));
    expect(html.match(/<dt/g)).toHaveLength(5);
    expect(html).toContain("Unresolved");
    expect(html).toContain("Table A6.1");
  });
});

describe("FDA-only build", () => {
  const bare = drug({ ndc: "0009-0760", best_tier: "undisclosed", pnec_ng_l: null, ingredient_pnecs: [], factories: [site({ fei: "1", tier: "undisclosed" })] });
  const text = <P extends object>(type: React.FunctionComponent<P>, props: P) => renderToStaticMarkup(createElement(type, props));
  const searched = /found no|none found|nothing public|not listed|no public|unresolved|reviewed BSI set|Neither WHO/i;

  it("marks certification and company reporting as not checked, and still reports EPA and label facts", () => {
    const rows = evidenceMatrix(bare, {}, { buildMode: "fda_only" });
    const row = (key: EvidenceKey) => rows.find((r) => r.key === key)!;
    for (const key of ["certificate_scope", "company_reporting"] as const) {
      expect(rowStatusLabel(row(key))).toBe("Not checked");
      expect(row(key).detail).toMatch(/^This FDA-only build does not load .* so this was not checked/);
    }
    expect(rowStatusLabel(row("regulatory_record"))).toBe("Unresolved");
    expect(rowStatusLabel(row("fdf_identity"))).toBe("Unresolved");
    // The pipeline writes its usual status even here. It must not win.
    const given = { ...bare, evidence_summary: { certificate_scope: "unresolved", company_reporting: "unresolved" } as const };
    expect(evidenceMatrix(given, {}, { buildMode: "fda_only" }).filter((r) => r.unchecked)).toHaveLength(2);
    for (const buildMode of ["full", undefined] as const) expect(evidenceMatrix(bare, {}, { buildMode }).some((r) => r.unchecked)).toBe(false);
  });

  it("credits a declared API maker to the label, not to ProPublica, and only once", () => {
    const api = { ...bare, factories: [site({ fei: "1", name: "Acme API", tier: "undisclosed", product_role_declaration: "api_only_declared" })] };
    const spl: SplMap = { [bare.ndc]: { ndc: bare.ndc, set_ids: ["s"], direct_declarations: [{ fei: "1", firm_name: "Acme API", operations: ["API MANUFACTURE"], referenced_product_code: bare.ndc }] } };
    const detail = (o: object) => evidenceMatrix(api, {}, { buildMode: "fda_only", ...o })[0]!.detail;
    expect(detail({})).toContain("DailyMed label data declares Acme API");
    expect(detail({ spl }).match(/Acme API/g)).toHaveLength(1);
    expect(detail({}) + detail({ spl })).not.toContain("ProPublica");
  });

  it("says so in the badge, scope, matrix, targets, search row and audit tiles", () => {
    expect(tierInfo("undisclosed", "fda_only").label).toBe("Disclosure not checked");
    expect(tierInfo("undisclosed").label).toBe("Undisclosed");
    expect(tierInfo("epa_flagged", "fda_only")).toBe(tierInfo("epa_flagged"));
    expect(productTierLabel(bare, "undisclosed", {}, "fda_only")).toBe("Disclosure not checked");
    expect(bsiScope(bare, {}, "fda_only")).toBe("not_checked");
    expect(supplyReason(bare, "no_documented_option", "fda_only")).toMatch(/cannot say whether a more-documented option exists/);

    const matrix = text(EvidenceMatrix, { drug: bare, factories: {}, buildMode: "fda_only" });
    expect(matrix.match(/Not checked/g)).toHaveLength(2);
    expect(text(PnecTargets, { drug: bare, table: [], buildMode: "fda_only" })).toContain("does not load discharge targets");
    // A row carries no target at all, so it can neither deny one nor pass one off as a measurement.
    expect(text(ResultRow, { drug: bare, factories: {}, onOpen: () => {} })).not.toMatch(/PNEC|ng\/L|WHO|AMRIA/);

    const rows = auditFormulary(parseFormulary(bare.ndc), indexesFor([bare]));
    const tiles = text(Metrics, { s: summarise(rows), epaFlagged: 0, buildMode: "fda_only" });
    expect(tiles.match(/Not checked/g)).toHaveLength(4);
    for (const html of [tiles, text(PnecTargets, { drug: bare, table: [], buildMode: "fda_only" })]) expect(html).not.toMatch(searched);
    expect(text(Metrics, { s: summarise(rows), epaFlagged: 0 })).toContain("not in our reviewed BSI set");
  });

  it("does not export a blank or a zero for a source it left out", () => {
    const rows = auditFormulary(parseFormulary(bare.ndc), indexesFor([bare]));
    const csv = (mode?: "fda_only") => parseCsv(auditReportCsv(rows, {}, "2026-12-25", {}, mode));
    const [head, line] = csv("fda_only");
    const cell = (name: string) => line![head!.indexOf(name)];
    for (const c of ["hotspot_linked", "amria_2026_lowest_pnec_ng_l", "who_2024_pnec_res_ng_l", "who_2024_pnec_eco_ng_l", "more_documented_option_count"]) expect(cell(c)).toBe("not checked in this build");
    expect([cell("certificate_scope"), cell("company_reporting")]).toEqual(["Not checked", "Not checked"]);
    expect([cell("accountability_tier"), cell("bsi_scope_status")]).toEqual(["Disclosure not checked", "not_checked"]);
    expect(csv().join()).not.toMatch(/not checked/i);
  });

  it("offers no filter that could only come back empty", () => {
    expect(filtersFor("fda_only").map((f) => f.id)).toEqual(["all", "antibiotics", "epa"]);
    expect(filtersFor(undefined)).toHaveLength(6);
  });
});

it("says a product is outside our reviewed BSI set, not that no certificate exists", () => {
  const { detail } = status(drug({ ndc: "1111-1111", best_tier: "undisclosed" }), "certificate_scope");
  expect(detail).toMatch(/Not in our reviewed BSI set.*not a complete list/);
  expect(tierInfo("undisclosed").meaning).toMatch(/not in our reviewed BSI set/);
});

describe("mixed evidence", () => {
  const disclosed = site({ fei: "1", tier: "company_disclosed" });
  const make = (...factories: Drug["factories"]) => drug({ ndc: "1111-1111", best_tier: "company_disclosed", factories });

  it("keeps a flagged or hotspot site visible behind a better sibling", () => {
    const html = renderToStaticMarkup(createElement(MixedNotice, { drug: make(disclosed, site({ fei: "2", tier: "epa_flagged" })) }));
    expect(html).toContain("1 of 2 sites has an EPA compliance flag</p>");
    expect(html).toContain("1 of 2 linked sites has an EPA compliance flag from public ECHO records: Factory 2.");
    expect(mixedEvidence(make(disclosed, site({ fei: "2", tier: "hotspot_undisclosed" }))).join(" ")).toMatch(/hotspot region: Factory 2.*regional context/);
  });

  it("puts the disagreement in numbers, and always has words for it", () => {
    const flagged = site({ fei: "2", tier: "epa_flagged" });
    expect(mixedLabel(make(disclosed, flagged, { ...flagged, fei: "3" }))).toBe("2 of 3 sites have an EPA compliance flag");
    expect(mixedLabel(make(disclosed, site({ fei: "2", tier: "undisclosed" })))).toBe("1 of 2 sites is certified or company disclosed");
    expect(mixedLabel(make({ ...disclosed, epa_violation_flag: true }))).toBe("Linked site has an EPA compliance flag");
    expect(mixedLabel(make({ ...disclosed, hotspot_id: "x" }))).toBe("Linked site is in a study region");
    const pipeline = { ...make(disclosed, { ...disclosed, fei: "2" }), evidence_summary: { has_conflicting_evidence: true } };
    expect(mixedEvidence(pipeline)).not.toEqual([]);
    expect(mixedLabel(pipeline)).toBe("Evidence differs across sites");
    expect(mixedLabel(make(disclosed))).toBeNull();
  });

  it("shows a flag or hotspot link hidden by the site's own tier", () => {
    expect(mixedEvidence(make({ ...disclosed, epa_violation_flag: true }))).not.toEqual([]);
    expect(mixedEvidence(make({ ...disclosed, hotspot_id: "x" }))).not.toEqual([]);
  });

  it("honours the pipeline's flag and stays silent when sites agree", () => {
    expect(mixedEvidence({ ...make(disclosed), evidence_summary: { has_conflicting_evidence: true } })).not.toEqual([]);
    expect(mixedEvidence(make(disclosed, { ...disclosed, fei: "2" }))).toEqual([]);
  });
});

describe("BSI certificates", () => {
  const factory = (bsi_amr: Partial<Factory["bsi_amr"]>) =>
    ({ evidence: [], bsi_amr: { certified: true, scope: "Covers amikacin", source_url: "", verified_at: "", ...bsi_amr } }) as unknown as Factory;

  it("states each certificate's own edition, stage and address caveat", () => {
    const html = renderToStaticMarkup(
      createElement(CertificateScope, {
        asOf: "2026-12-25",
        link: site({ fei: "1", tier: "bsi_certified" }),
        factory: factory({
          certificates: [
            { number: "KM 1", scope: "Covers A", standard_version: "AMRIA 2.1 (May 2025)", certified_stage: "api" },
            { number: "KM 2", scope: "Covers B", standard_version: "AMRIA June 2022", certified_stage: "fdf", address_ambiguity_note: "Two addresses." },
          ],
        }),
      }),
    );
    expect(html).toContain("AMRIA 2.1 (May 2025) certification — not WHO Good or WHO Stringent certification (WHO 2024 Box 5)");
    expect(html).toContain("AMRIA June 2022 certification — not WHO Good");
    expect(html).toContain("Stage covered: Active ingredient (API)");
    expect(html).toContain("Two addresses.");
  });

  it("puts the certificate that names the drug first, and folds the rest away with their number", () => {
    const three = factory({ certificates: [{ number: "KM 1", scope: "Covers cefazolin" }, { number: "KM 2", scope: "Covers amoxicillin" }, { number: "KM 3", scope: "Covers meropenem", valid_until: "2026-12-30" }] as never });
    const render = (d: Drug) =>
      renderToStaticMarkup(createElement(CertificateScope, { drug: d, asOf: "2026-12-25", link: site({ fei: "1", tier: "bsi_certified" }), factory: three })).replace(/<(?!\/?details)[^>]+>/g, "");
    const html = render(drug({ ndc: "1111-1111", best_tier: "bsi_certified" }));
    expect(html.indexOf("KM 2")).toBeLessThan(html.indexOf("<details"));
    for (const n of ["KM 1", "KM 3"]) expect(html.indexOf(n)).toBeGreaterThan(html.indexOf("<details"));
    expect(html).toContain("Show 2 other certificates at this site");
    expect(html).toContain("1 of them needs a renewal check");
    const none = render(drug({ ndc: "1111-1111", best_tier: "bsi_certified", generic_name: "tobramycin" }));
    expect(none).toContain("No certificate at this site names this drug.");
    expect(none).toContain("Show 3 other certificates at this site");
  });

  it("does not assume an edition for older records", () => {
    const [c] = certificatesOf(factory({}));
    expect(certificateStandard(c!)).toContain("edition not recorded");
    expect(certificatesOf(factory({ certified: false }))).toEqual([]);
  });
});

it("shows study conditions with both thresholds and no ratio", () => {
  const html = renderToStaticMarkup(createElement(StudyContext, { s: FALLBACK.hotspots[0]!.studies[0]! }));
  for (const s of ["2006", "Shared PETL treatment plant effluent", "31,000,000 ng/L (31 mg/L)", "WHO 2024 PNEC_res", "23 ng/L", "AMRIA 2026 PNEC-MIC", "60 ng/L"]) {
    expect(html).toContain(s);
  }
  expect(html).not.toMatch(/times|higher than/);
  expect(renderToStaticMarkup(createElement(StudyContext, { s: { citation: "", finding: "", url: "" } }))).toBe("");
});

it("reports the Benchmark's own denominators and treats receiving-water testing as established", () => {
  const html = renderToStaticMarkup(createElement(BenchmarkCallout, { b: FALLBACK.meta.benchmark_2026_context! }));
  for (const s of ["10 of 17", "7 of 17", "8 of 17", "3 of 17", "0 of 17", "Aurobindo, GSK, Sandoz", "established method", "in confidence"]) expect(html).toContain(s);
});

it("does not double the period after a firm name that ends in one", () => {
  const d = drug({ ndc: "0409-1207", best_tier: "epa_flagged", factories: [site({ fei: "h", tier: "epa_flagged", name: "HOSPIRA, INC." })], evidence_flags: { has_conflicting_evidence: true } });
  expect(mixedEvidence(d).join(" ")).toBe("The linked site has an EPA compliance flag from public ECHO records: Hospira, Inc.");
});

it("reads site registrations from the factory record once links stop carrying them", () => {
  const link = site({ fei: "1", tier: "undisclosed" });
  const f = { registered_operations: ["MANUFACTURE"] } as Factory;
  expect(operationsOf(link, f)).toEqual(["MANUFACTURE"]);
  expect(operationsOf({ ...link, site_registered_operations: ["PACK"] }, f)).toEqual(["PACK"]);
  expect(operationsOf(link, null)).toBeNull();
});

describe("FDA label declarations", () => {
  const label = (ndc: string, o: Partial<SplEvidence>): SplMap => ({
    [ndc]: { ndc, set_ids: ["bf1d3433-9e3f-40a0-8bff-c8ceaa8bab7c"], spl_version: 10, effective_date: "2025-07-16", direct_declarations: [], ...o },
  });
  const row = (d: Drug, key: EvidenceKey, spl: SplMap | null) => evidenceMatrix(d, {}, { spl }).find((r) => r.key === key)!;
  const render = (d: Drug, spl: SplMap) =>
    renderToStaticMarkup(createElement("div", null, createElement(LabelDeclarations, { drug: d, evidence: spl[d.ndc] ?? null }), createElement(LotNote)));

  const unresolved = { api_identity: "unresolved", fdf_identity: "unresolved" } as const;
  const meropenem = drug({ ndc: "55150-208", best_tier: "company_disclosed", evidence_summary: unresolved });
  const direct = label("55150-208", {
    direct_declarations: [{ fei: "3009883410", firm_name: "EUGIA PHARMA SPECIALITIES LIMITED", operations: ["API MANUFACTURE", "MANUFACTURE", "PACK"], referenced_product_code: "55150-208" }],
  });

  it("documents both identities from the label, with version and date", () => {
    expect(row(meropenem, "fdf_identity", direct)).toMatchObject({
      status: "documented", detail: expect.stringContaining("The FDA label (DailyMed SPL, version 10, effective Jul 16, 2025) declares Eugia Pharma Specialities Limited for manufacture."),
    });
    expect(row(meropenem, "api_identity", direct).status).toBe("documented");
    expect(row(meropenem, "fdf_identity", null).status).toBe("unresolved");
    const html = render(meropenem, direct);
    for (const s of ["Declared on FDA label (DailyMed SPL)", "API MANUFACTURE", "PACK", "FEI 3009883410", "/spls/bf1d3433-9e3f-40a0-8bff-c8ceaa8bab7c.xml", "Jul 16, 2025", LOT_NOTE]) expect(html).toContain(s);
  });

  it("shows labeling (C84732) beside the other operations, whether it arrives as a name or a code", () => {
    const codes = ["C82401", "C43360", "C101510", "C84731", "C84732", "C73606", "C73607", "C25391"];
    const all = ["API MANUFACTURE", "MANUFACTURE", "FDF MANUFACTURE", "PACK", "LABEL", "REPACK", "RELABEL", "ANALYSIS"];
    expect(operationNames({ operations: codes })).toEqual(all);
    expect(operationNames({ operations: all, operation_codes: codes })).toEqual(all);
    expect(operationNames({ operations: ["label"] })).toEqual(["LABEL"]);
    // Neither step makes a product, so neither may turn into evidence of a maker or a repackager.
    const steps = { fei: "2", firm_name: "Steris", operations: ["C84382"], operation_codes: ["C84382", "C84386"], referenced_product_code: "55150-208" };
    expect(operationNames(steps)).toEqual(["STERILIZE", "PARTICLE SIZE REDUCTION"]);
    const treated = label("55150-208", { direct_declarations: [steps] });
    expect(isRepackLabel(treated["55150-208"]!)).toBe(false);
    for (const key of ["api_identity", "fdf_identity"] as const) expect(row(meropenem, key, treated).status).toBe("unresolved");

    const qilu = { fei: "1", firm_name: "Qilu", operations: ["MANUFACTURE", "PACK"], operation_codes: ["C43360", "C84731", "C84732"], referenced_product_code: "55150-208" };
    const labeled = label("55150-208", { direct_declarations: [qilu] });
    expect(declarationTexts([qilu])).toEqual(["Qilu (FEI 1): MANUFACTURE, PACK, LABEL"]);
    const html = render(meropenem, labeled);
    expect(html).toContain(">LABEL</li>");
    expect(html).not.toContain("C84732");
  });

  it("does not take labeling for relabeling or for manufacture", () => {
    const only = label("55150-208", { direct_declarations: [{ fei: "1", firm_name: "Qilu", operations: ["LABEL"], operation_codes: ["C84732"], referenced_product_code: "55150-208" }] });
    expect(isRepackLabel(only["55150-208"]!)).toBe(false);
    expect(row(meropenem, "fdf_identity", only).status).toBe("unresolved");
  });

  it("follows the pipeline's status and says so when the label detail has not loaded", () => {
    const d = { ...meropenem, evidence_summary: { fdf_identity: "documented" } as const };
    expect(row(d, "fdf_identity", null)).toMatchObject({ status: "documented", detail: expect.stringContaining("has not loaded") });
  });

  it("ignores an operation declared for another product on the same label", () => {
    const other = label("55150-208", { direct_declarations: [{ fei: "1", firm_name: "Acme", operations: ["MANUFACTURE"], referenced_product_code: "55150-209" }] });
    expect(row(meropenem, "fdf_identity", other).status).toBe("unresolved");
    expect(render(meropenem, other)).not.toContain("Acme");
  });

  const cipro = drug({ ndc: "50090-1648", best_tier: "undisclosed", evidence_summary: unresolved });
  const note = "Label dosage form TABLET differs from source 16571-412 TABLET, FILM COATED.";
  const repacked = label("50090-1648", {
    direct_declarations: [{ fei: "1450743", firm_name: "A-S Medication Solutions", operations: ["REPACK", "RELABEL"], referenced_product_code: "50090-1648" }],
    source_ndc: "16571-412", source_traversal_status: "form_discrepancy", source_discrepancy_note: note,
    source_declarations: [{ fei: "3003053502", firm_name: "Unique Pharmaceutical Laboratories", operations: ["MANUFACTURE"], referenced_product_code: "16571-412" }],
  });

  it("shows a repackager's source one step away, with the form mismatch", () => {
    expect(row(cipro, "fdf_identity", repacked)).toMatchObject({
      status: "partially_documented", detail: expect.stringMatching(/label of source product 16571-412 declares Unique.*own label does not.*TABLET, FILM COATED/),
    });
    const html = render(cipro, repacked);
    for (const s of ["It names no manufacturing site", "Source product", "The two labels differ.", note]) expect(html).toContain(s);
    expect(isRepackaged(cipro, repacked)).toBe(true);
    expect(isRepackaged(meropenem, direct)).toBe(false);
    expect(isRepackaged({ ...cipro, spl_status: "repack_only" }, null)).toBe(true);
  });

  it("does not promote a repackager to manufacturer", () => {
    const alone = label("50090-1648", { direct_declarations: repacked["50090-1648"]!.direct_declarations });
    expect(row(cipro, "fdf_identity", alone)).toMatchObject({ status: "unresolved", detail: expect.stringContaining("names no manufacturing site") });
  });

  it("keeps several current labels apart, each with its own packages", () => {
    const qilu = { fei: "3009831352", firm_name: "Qilu Antibiotics", operations: ["API MANUFACTURE"], referenced_product_code: "0409-7333", set_id: "b" };
    const d = drug({ ndc: "0409-7333", best_tier: "undisclosed" });
    const two = label("0409-7333", {
      set_ids: ["a", "b"], spl_version: null, effective_date: null, direct_declarations: [qilu],
      label_sets: [
        { set_id: "a", spl_version: 21, effective_date: "2026-01-22", package_ndcs: ["0409-7333-04"], declarations: [] },
        { set_id: "b", spl_version: 20, effective_date: "2022-03-09", package_ndcs: ["0409-7333-49"], declarations: [qilu] },
      ],
    });
    expect(row(d, "api_identity", two).detail).toContain("1 of 2 FDA labels for this NDC (DailyMed SPL, version 20, effective Mar 9, 2022) declares Qilu Antibiotics for API manufacture.");
    const html = render(d, two);
    for (const s of ["2 current labels", "0409-7333-04", "0409-7333-49", "declares no establishment operation for NDC 0409-7333"]) expect(html).toContain(s);
    expect(html).not.toContain("Not counted for this product");
    const other = { ...qilu, firm_name: "Other Firm", set_id: "c" };
    const three = { "0409-7333": { ...two["0409-7333"]!, label_sets: [...two["0409-7333"]!.label_sets!, { set_id: "c", application: "ANDA999", declarations: [other] }] } };
    expect(render(d, three)).toContain("Not counted for this product.</span> This label is filed under a different FDA application (ANDA999)");
    expect(row(d, "api_identity", three).detail).not.toContain("Other Firm");
  });

  it("does not let a historical link override the pipeline, or pass it off as the current label", () => {
    const linked = { ...meropenem, factories: [site({ fei: "1", name: "Old API", tier: "undisclosed", product_role_declaration: "api_only_declared", api_mfr: true })] };
    expect(row(linked, "api_identity", null)).toMatchObject({ status: "unresolved", detail: expect.stringMatching(/Historical FDA label data \(ProPublica\) declares Old API.*not confirmed/) });
  });

  it("tells an unread label from one that declares nothing", () => {
    expect(render({ ...meropenem, spl_status: "not_fetched" }, {})).toContain("have not retrieved");
    expect(render(meropenem, {})).toContain("have not retrieved");
    expect(render({ ...meropenem, spl_status: "no_operations" }, {})).toContain("declares no establishment operation");
  });
});
