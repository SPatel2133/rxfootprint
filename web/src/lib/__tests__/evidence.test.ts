import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CertificateScope, EvidenceMatrix, MixedNotice } from "@/components/Evidence";
import { StudyContext } from "@/components/HotspotExplorer";
import { BenchmarkCallout } from "@/components/Leaderboard";
import { certificatesOf, certificateStandard, declaresApi, evidenceMatrix, mixedEvidence } from "../evidence";
import { FALLBACK } from "../fallbackData";
import type { Drug, EvidenceKey, Factory } from "../types";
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

describe("mixed evidence", () => {
  const disclosed = site({ fei: "1", tier: "company_disclosed" });
  const make = (...factories: Drug["factories"]) => drug({ ndc: "1111-1111", best_tier: "company_disclosed", factories });

  it("keeps a flagged or hotspot site visible behind a better sibling", () => {
    const html = renderToStaticMarkup(createElement(MixedNotice, { drug: make(disclosed, site({ fei: "2", tier: "epa_flagged" })) }));
    expect(html).toContain("Mixed / Conflicting site evidence");
    expect(html).toContain("1 of 2 linked sites has an EPA compliance flag: Factory 2.");
    expect(mixedEvidence(make(disclosed, site({ fei: "2", tier: "hotspot_undisclosed" }))).join(" ")).toMatch(/hotspot region: Factory 2.*regional context/);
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
  expect(mixedEvidence(d).join(" ")).toBe("The linked site has an EPA compliance flag: Hospira, Inc.");
});
