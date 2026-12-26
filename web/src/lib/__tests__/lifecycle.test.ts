import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CertificateScope, ExpiryNotice } from "@/components/Evidence";
import { buildExecutiveBrief } from "../brief";
import { certificateGaps, certificateLifecycle, expiryAsOf, expiryLabel, expiryWarnings } from "../evidence";
import { auditFormulary, parseFormulary, summarise } from "../formulary";
import { indexesFor } from "../indexes";
import { disclosureLetter, openQuestionSuppliers, supplierExpiryWarnings } from "../letter";
import type { BsiAmr, BsiCertificate, Drug, FactoryMap } from "../types";
import { drug, site } from "./fixtures";

const TODAY = "2026-12-25";
const SOON = "Expires Jan 9, 2027 — verify renewal";
const EXPIRED = "Expired — renewal unverified";

const cert = (o: Partial<BsiCertificate> = {}): BsiCertificate => ({
  number: "KM 788566", scope: "KM 788566 covers ciprofloxacin hydrochloride tablets at Waluj.", certified_stage: "api_and_fdf", valid_until: "2027-01-09", ...o,
});
const factoriesWith = (...certificates: BsiCertificate[]): FactoryMap =>
  ({ waluj: { fei: "waluj", evidence: [], bsi_amr: { certified: true, scope: "", source_url: "", verified_at: "", certificates } as BsiAmr } }) as unknown as FactoryMap;

const waluj = [site({ fei: "waluj", name: "Mylan Laboratories Limited", city: "Aurangabad", tier: "bsi_certified" })];
const cipro = drug({ ndc: "1111-1111", best_tier: "bsi_certified", generic_name: "ciprofloxacin", factories: waluj });
const statin = drug({ ndc: "2222-2222", best_tier: "bsi_certified", generic_name: "atorvastatin", is_antibiotic: false, factories: waluj });

const audit = (list: Drug[]) => auditFormulary(parseFormulary(list.map((d) => d.ndc).join("\n")), indexesFor(list));
const suppliers = (list: Drug[], factories: FactoryMap) => openQuestionSuppliers(audit(list), { factories }, TODAY);
const letter = (list: Drug[], factories: FactoryMap) =>
  disclosureLetter(suppliers(list, factories)[0]!, [], { organization: "City Hospital", contact: "Pharmacy", date: TODAY, replyBy: "2027-01-24" });
const brief = (list: Drug[], factories: FactoryMap | null, dates: { preparedOn?: string; dataGeneratedAt?: string } = { preparedOn: TODAY }) => {
  const rows = audit(list);
  return buildExecutiveBrief({ rows, summary: summarise(rows), ...dates }, factories);
};

describe("certificate lifecycle", () => {
  it("falls back to the date when the pipeline gives no status", () => {
    const status = (valid_until: string | null) => certificateLifecycle({ valid_until }, TODAY);
    expect(status("2027-01-09")).toEqual({ status: "expiring_soon", days: 15 });
    // Valid through the last day itself, and the window matches the pipeline's 30 days.
    expect(status("2026-12-25")).toEqual({ status: "expiring_soon", days: 0 });
    expect(status("2026-12-24")).toEqual({ status: "expired", days: -1 });
    expect(status("2027-01-24")!.status).toBe("expiring_soon");
    expect(status("2027-01-25")!.status).toBe("active");
    for (const unknown of [null, "", "not stated"]) expect(status(unknown)).toBeNull();
  });

  it("uses the pipeline's status, but never lets an old build hide a date that has since passed", () => {
    expect(certificateLifecycle({ lifecycle_status: "expired" }, TODAY)).toEqual({ status: "expired", days: null });
    expect(certificateLifecycle({ lifecycle_status: "expiring_soon", days_until_expiry: 15 }, TODAY)).toEqual({ status: "expiring_soon", days: 15 });
    const built = { valid_until: "2027-01-09", lifecycle_status: "expiring_soon", days_until_expiry: 15 } as const;
    expect(certificateLifecycle(built, "2027-01-10")).toEqual({ status: "expired", days: -1 });
    expect(certificateLifecycle({ valid_until: "2027-06-01", lifecycle_status: "active" }, "2027-05-20")!.status).toBe("expiring_soon");
    expect(certificateLifecycle({ lifecycle_status: "suspended" as never }, TODAY)).toBeNull();
  });

  it("judges expiry on today, or on the data's date when the clock is behind it", () => {
    expect(expiryAsOf("2026-12-25T00:00:00Z", "2027-02-01")).toBe("2027-02-01");
    expect(expiryAsOf("2026-12-25T00:00:00Z", "2020-01-01")).toBe("2026-12-25");
    expect(expiryAsOf(undefined, "2026-12-25")).toBe("2026-12-25");
  });

  it("words the badge, and leaves an active certificate without one", () => {
    expect(expiryLabel(cert(), TODAY)).toBe(SOON);
    expect(expiryLabel(cert({ valid_until: "2026-12-01" }), TODAY)).toBe(EXPIRED);
    expect(expiryLabel(cert({ valid_until: null, lifecycle_status: "expiring_soon" }), TODAY)).toBe("Expires soon — verify renewal");
    expect(expiryLabel(cert({ valid_until: "2029-10-11" }), TODAY)).toBeNull();
    expect(certificateGaps(cert(), TODAY)).toEqual(["expiring_soon"]);
    expect(certificateGaps(cert({ valid_until: "2029-10-11" }), TODAY)).toEqual([]);
  });
});

describe("drawer and audit row", () => {
  const notice = (d: Drug, f: FactoryMap | null) => renderToStaticMarkup(createElement(ExpiryNotice, { drug: d, factories: f, asOf: TODAY }));

  it("shows amber for expiring and rose for expired", () => {
    expect(notice(cipro, factoriesWith(cert()))).toMatch(new RegExp(`amber.*${SOON}.*KM 788566`));
    expect(notice(cipro, factoriesWith(cert({ valid_until: "2026-12-01" })))).toMatch(new RegExp(`rose.*${EXPIRED}`));
    expect(notice(cipro, factoriesWith(cert({ valid_until: "2029-10-11" })))).toBe("");
    expect(notice(cipro, null)).toBe("");
  });

  it("says when the certificate is not for this product, judged one certificate at a time", () => {
    const factories = factoriesWith(cert(), cert({ number: "KM 2", scope: "KM 2 covers pretomanid tablets." }), cert({ number: "KM 3", valid_until: "2029-10-11" }));
    expect(expiryWarnings(cipro, factories, TODAY).map((w) => [w.certificate.number, w.coversDrug])).toEqual([["KM 788566", true], ["KM 2", false]]);
    expect(notice(statin, factoriesWith(cert()))).toContain("It names other drugs, not this one.");
    expect(notice(cipro, factoriesWith(cert()))).not.toContain("other drugs");
  });

  it("marks the certificate itself, with the days left", () => {
    const html = renderToStaticMarkup(createElement(CertificateScope, { link: waluj[0]!, factory: factoriesWith(cert({ effective_date: "2025-06-18" })).waluj!, asOf: TODAY }));
    expect(html).toContain(SOON);
    expect(html).toContain("Effective Jun 18, 2025, valid until Jan 9, 2027 (15 days left)");
  });
});

describe("supplier letter", () => {
  const ASK = "Has the certificate been renewed?";

  it("asks for renewal when a certificate is about to run out, even if nothing else about it is open", () => {
    const text = letter([cipro], factoriesWith(cert()));
    expect(text).toContain("Valid until Jan 9, 2027. That is soon, so please confirm renewal.");
    expect(text).toMatch(/\d\. Certificate renewal\. KM 788566 at Mylan Laboratories Limited, Aurangabad, India runs out on Jan 9, 2027\. Has the certificate been renewed\?/);
    expect(suppliers([cipro], factoriesWith(cert()))[0]!.items).toHaveLength(1);
  });

  it("asks for renewal when it has already expired", () => {
    const text = letter([cipro], factoriesWith(cert({ valid_until: "2026-12-01", lifecycle_status: "expired" })));
    expect(text).toContain("ran out on Dec 1, 2026. Has the certificate been renewed?");
    expect(letter([cipro], factoriesWith(cert({ valid_until: null, lifecycle_status: "expired" })))).toMatch(/Our record says it has expired\. [\s\S]*KM 788566 .* has expired\. Has the/);
  });

  it("asks once per certificate, and for non-antibiotics from the same site too", () => {
    const text = letter([cipro, statin], factoriesWith(cert(), cert({ number: "KM 2" }), cert({ number: "KM 3", valid_until: "2029-10-11" })));
    expect(text.split(ASK)).toHaveLength(2);
    expect(text).toMatch(/Certificate renewal\. KM 788566 .* and KM 2 .*For each one: Has the/);
    expect(text).not.toMatch(/Certificate renewal\..*KM 3/);
    expect(letter([statin], factoriesWith(cert()))).toContain(ASK);
    expect(supplierExpiryWarnings(suppliers([cipro, statin], factoriesWith(cert()))[0]!, TODAY)).toHaveLength(1);
  });

  it("does not ask while the certificate has time left", () => {
    expect(letter([cipro], factoriesWith(cert({ valid_until: "2029-10-11", certified_stage: "fdf" })))).not.toMatch(/Certificate renewal|confirm renewal/);
  });
});

describe("P&T brief", () => {
  it("lists the certificate, its lines and the question to ask", () => {
    const text = brief([cipro, statin], factoriesWith(cert()));
    expect(text).toContain(`- **KM 788566**, Mylan Laboratories Limited, Aurangabad, India: ${SOON}. The site is linked to lines 1, 2. The certificate names the drug on line 1 only.`);
    expect(text).toContain("Ask the supplier: Has the certificate been renewed?");
    expect(text).not.toMatch(/undefined|null|NaN|\n{3}/);
    expect(brief([statin], factoriesWith(cert()))).toContain("The certificate names other drugs, not these products.");
    expect(brief([cipro], factoriesWith(cert({ valid_until: "2026-12-01" })))).toContain(EXPIRED);
  });

  it("uses the data's date when no prepared date is given, and stays silent otherwise", () => {
    expect(brief([cipro], factoriesWith(cert()), { dataGeneratedAt: "2026-12-25T00:00:00Z" })).toContain(SOON);
    for (const quiet of [brief([cipro], factoriesWith(cert({ valid_until: "2029-10-11" }))), brief([cipro], null), brief([cipro], factoriesWith(cert()), {})]) {
      expect(quiet).not.toContain("Certificate renewals to confirm");
    }
  });
});
