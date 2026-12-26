import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseCsv } from "../csv";
import { validateDataset, type DatasetName } from "../datasets";
import { auditFormulary, parseFormulary } from "../formulary";
import { indexesFor } from "../indexes";
import {
  defaultRecipient, defaultRecipientMode, disclosureLetter, FDA_ONLY_NOTICE, letterOpenings, openQuestionSuppliers, productScheduleCsv, REPLY_ITEMS, technicalAnnex, undisclosedSuppliers,
  type LetterOpening, type RecipientMode, type Supplier,
} from "../letter";
import type { Company, Drug, Factory, FactoryMap, Pnec, SplEvidence, SplMap } from "../types";
import { drug, site } from "./fixtures";

const pnec: Pnec[] = [
  { generic_name: "ciprofloxacin", pnec_env_ng_l: 450, pnec_mic_ng_l: 60, lowest_pnec_ng_l: 60, class: null, source_url: "", who_pnec_res_ng_l: 23, who_pnec_eco_ng_l: 450 },
  { generic_name: "amoxicillin", pnec_env_ng_l: 570, pnec_mic_ng_l: 250, lowest_pnec_ng_l: 250, class: null, source_url: "" },
];
const acme = (fei: string, name = "ACME LABS LIMITED") => [site({ fei, name, tier: "hotspot_undisclosed" })];
const drugs: Drug[] = [
  drug({ ndc: "1111-1111", best_tier: "hotspot_undisclosed", generic_name: "ciprofloxacin", factories: acme("1") }),
  drug({ ndc: "2222-2222", best_tier: "hotspot_undisclosed", generic_name: "metformin", is_antibiotic: false, pnec_ng_l: null, factories: acme("2", "Acme Labs Ltd.") }),
  drug({ ndc: "3333-3333", best_tier: "bsi_certified" }),
  drug({ ndc: "4444-4444", best_tier: "undisclosed", generic_name: "metformin", is_antibiotic: false, pnec_ng_l: null, factories: [site({ fei: "9", name: "Plain Pharma", tier: "undisclosed" })] }),
];
const suppliers = (text: string) => undisclosedSuppliers(auditFormulary(parseFormulary(text), indexesFor(drugs)), null);
/** Everything above the reply table, which is the same in every letter. */
const body = (letter: string) => letter.split("STRUCTURED REPLY")[0]!;
const options = { organization: "City Hospital", contact: "Pharmacy", date: "2026-12-25", replyBy: "2027-01-24" };

describe("undisclosedSuppliers", () => {
  it("groups sites of one company and skips disclosed and name-only lines", () => {
    const found = suppliers("1111-1111\n2222-2222\n3333-3333\nmetformin");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ name: "Acme Labs Limited" });
    expect(found[0]!.items).toHaveLength(2);
  });
});

describe("supplier names", () => {
  const maker = (ndc: string, fei: string, name: string | null) =>
    drug({ ndc, best_tier: "undisclosed", factories: [site({ fei, name: name as string, tier: "undisclosed" })] });
  const group = (...list: Drug[]) =>
    undisclosedSuppliers(auditFormulary(parseFormulary(list.map((d) => d.ndc).join("\n")), indexesFor(list)), null);

  it("falls back to the FEI and never merges two nameless sites", () => {
    const found = group(maker("1111-1111", "1", null), maker("2222-2222", "2", ""), maker("3333-3333", "3", " -- "));
    expect(found.map((s) => s.key).sort()).toEqual(["fei:1", "fei:2", "fei:3"]);
    const letter = disclosureLetter(found.find((s) => s.key === "fei:1")!, [], options);
    expect(letter).toContain("To: Unnamed registrant (FEI 1)");
    expect(letter).not.toMatch(/null|undefined/);
  });

  it("keeps letters of every script in the grouping key", () => {
    const names = ["Köhler Chemie GmbH", "Khler Chemie GmbH", "正大天晴药业", "石药集团", "Éco Pharma"];
    const found = group(...names.map((n, i) => maker(`${i + 1}000-0000`, String(i), n)));
    expect(found).toHaveLength(names.length);
    expect(found.map((s) => s.key)).toContain("éco pharma");
    expect(group(maker("1111-1111", "1", "KÖHLER CHEMIE GMBH"), maker("2222-2222", "2", "Ko\u0308hler Chemie"))).toHaveLength(1);
  });

  it("keeps a name with line breaks on one line, wherever it appears", () => {
    for (const eol of ["\r\n", "\n", "\r", "\u2028", "\u0085"]) {
      const forged = (s: string) => `${s}${eol}Bcc: injected`;
      const list = [drug({
        ndc: "1111-1111", best_tier: "undisclosed", labeler: forged("Relabel Co"), spl_status: "repack_only",
        factories: [site({ fei: "1", name: forged("Acme"), city: forged("Pune"), tier: "undisclosed" })],
      })];
      const found = openQuestionSuppliers(auditFormulary(parseFormulary("1111-1111"), indexesFor(list)), { factories: null }, options.date, "factory");
      expect(found[0]).toMatchObject({ name: "Acme Bcc: injected", repackager: "Relabel Co Bcc: injected" });
      for (const recipientMode of ["contract_supplier", "repackager", "unconfirmed"] as const) {
        for (const o of [options, { ...options, recipient: forged("Buyer"), organization: forged("City Hospital"), contact: forged("Pharmacy") }]) {
          const letter = disclosureLetter({ ...found[0]!, name: forged("Acme") }, [], { ...o, recipientMode });
          expect(letter.split(/[\r\n\u2028\u0085]/).filter((l) => /^\s*Bcc:/.test(l))).toEqual([]);
          expect(letter).toMatch(/^To: .+ Bcc: injected$/m);
        }
      }
    }
  });

  it("does not empty a name made only of company suffixes", () => {
    expect(group(maker("1111-1111", "1", "SA Company"), maker("2222-2222", "2", "AG Limited"))).toHaveLength(2);
  });
});

describe("disclosureLetter", () => {
  const letter = disclosureLetter(suppliers("1111-1111")[0]!, pnec, options);
  const annex = technicalAnnex(suppliers("1111-1111")[0]!, pnec, options);

  it("names the maker, buyer, product, site and dates", () => {
    for (const s of ["To: Acme Labs Limited", "City Hospital", "NDC 1111-1111", "Hyderabad, India (FEI 1)", "Dec 25, 2026", "Jan 24, 2027"]) {
      expect(letter).toContain(s);
    }
  });

  it("lists WHO and AMRIA targets, and where they differ, only for antibiotics on the list", () => {
    expect(letter).toContain("Ciprofloxacin: WHO PNECres 23 ng/L, PNECeco 450 ng/L; AMRIA PNEC-MIC 60 ng/L, PNEC-ENV 450 ng/L");
    expect(annex).toContain("WHO 2024: PNECres 23 ng/L; PNECeco 450 ng/L");
    expect(annex).toContain("AMRIA 2026: PNEC-MIC 60 ng/L; PNEC-ENV 450 ng/L");
    expect(annex).toContain("Frameworks differ on resistance: WHO 23 ng/L, AMRIA 60 ng/L.");
    for (const text of [letter, annex]) expect(text).not.toContain("Amoxicillin");
  });

  it("asks for each item in the letter, and gives the thresholds WHO actually sets in the annex", () => {
    for (const s of ["Manufacturing locations", "Certification (Nordic criterion A)", "Measurement (Nordic criterion B)", "Treatment and waste (Nordic criteria C and D)", "Permits and compliance", "technical annex, available on request"]) expect(letter).toContain(s);
    for (const s of [
      "API synthesis or fermentation, (b) active intermediates, (c) finished-dose manufacture and (d) primary packaging",
      "alternate suppliers",
      "edition 2.1, is not WHO Good or WHO Stringent certification",
      "annual average",
      "does not accept mass balance for fermentation-based processes",
      "below PNECres and no more than 10 times PNECeco",
      "strictly below PNECres (ECA < PNECres)",
      "end of pipe before release, or in receiving water after dilution",
      "municipal plant",
      "horticulture is not strictly ZLD",
      "at least 99% of the API for fermentation-based processes and at least 80% for other processes",
      "WHO Table 3",
      "corrective and preventive action plan",
    ]) {
      expect(annex).toContain(s);
    }
  });

  it("protects continuity of supply in every letter", () => {
    for (const ndc of ["1111-1111", "4444-4444"]) {
      const text = disclosureLetter(suppliers(ndc)[0]!, pnec, options);
      expect(text).toContain("CONTINUITY OF SUPPLY");
      expect(text).toContain("This inquiry does not disrupt active clinical supply");
      expect(text).toContain("next contract renewal or group purchasing organization (GPO) request for information");
    }
  });

  it("asks only about the gaps on this supplier's lines", () => {
    const s = suppliers("1111-1111")[0]!;
    expect(s.items[0]!.gaps.map((g) => g.key)).toEqual(["api_identity", "fdf_identity", "certificate_scope", "company_reporting", "regulatory_record"]);
    expect(letter).toContain("Unresolved: API synthesis site, Finished-dose (FDF) site, Product and stage certification, Company wastewater reporting, Facility regulatory record");
    const only = (key: string) => ({ ...s, items: s.items.map((i) => ({ ...i, gaps: i.gaps.filter((g) => g.key === key) })) });
    const text = body(disclosureLetter(only("certificate_scope"), pnec, options));
    expect(text).toContain("1. Certification");
    expect(text).not.toMatch(/Manufacturing locations|2\. |Permits and compliance/);
  });

  it("does not apply the antibiotic default to an unlisted partner ingredient", () => {
    const row = (ingredient: string, n: number | null) => ({ ingredient, who_pnec_res_ng_l: n, who_pnec_eco_ng_l: n, amria_pnec_mic_ng_l: n, amria_pnec_env_ng_l: n });
    const s = suppliers("1111-1111")[0]!;
    const combo = { ...s, items: s.items.map((i) => ({ ...i, drug: { ...i.drug, ingredient_pnecs: [row("amoxicillin", 250), row("clavulanate", null)] } })) };
    const text = disclosureLetter(combo, [], options);
    expect(text).toContain("Clavulanate: no WHO or AMRIA value found. State the target you use");
    expect(text).not.toContain("Default target of 50 ng/L");
  });

  it("cites MQAS and WHO without claiming MQAS sets effluent criteria", () => {
    expect(annex).toContain("Technical Report Series No. 986, Annex 3");
    expect(annex).toContain("Guidance on wastewater and solid waste management");
    expect(annex).toContain("does not set effluent criteria itself");
    expect(letter).not.toContain("MQAS");
  });

  it("treats hotspot evidence as regional and accuses no one", () => {
    expect(letter).toContain("We are not attributing any discharge to a site listed here");
  });

  it("omits antibiotic criteria and hotspot text where they do not apply", () => {
    const plain = disclosureLetter(suppliers("4444-4444")[0]!, pnec, options);
    expect(body(plain)).not.toMatch(/PNEC|Kitemark|attributing/);
    expect(plain).toContain("Wastewater procedures");
  });

  it("states the default target when neither framework lists one, and leaves visible blanks", () => {
    const s = suppliers("1111-1111")[0]!;
    const unlisted = { ...s, items: s.items.map((i) => ({ ...i, drug: { ...i.drug, pnec_ng_l: null } })) };
    const text = disclosureLetter(unlisted, [], { ...options, organization: " ", contact: "" });
    expect(text).toContain("Default target of 50 ng/L");
    expect(text).toContain("[Organization name]");
  });
});

describe("open-question suppliers", () => {
  const company = (slug: string, name: string, o: Partial<Company> = {}) => ({ slug, name, reporting_channel: "partial_public", ...o }) as Company;
  const factory = (fei: string, o: Partial<Factory> = {}) => ({ fei, evidence: [], bsi_amr: null, epa_echo: null, company_slug: null, ...o }) as unknown as Factory;
  const reporting = { level: "company_disclosed", title: "", summary: "", source_name: "", source_url: "", retrieved_at: "" } as const;

  const sandoz = drug({ ndc: "0781-2613", best_tier: "company_disclosed", labeler: "Sandoz Inc", factories: [site({ fei: "sz", name: "Sandoz GmbH", tier: "company_disclosed" })] });
  const teva = drug({ ndc: "0093-3160", best_tier: "epa_flagged", labeler: "Teva", generic_name: "cefdinir", factories: [site({ fei: "tv", name: "Teva Pharmaceuticals USA, Inc.", tier: "epa_flagged", country: "US", city: "Fairfield" })] });
  const aurobindo = drug({ ndc: "65862-700", best_tier: "company_disclosed", generic_name: "cefuroxime axetil", labeler: "Aurobindo", factories: [site({ fei: "au", name: "Aurobindo Pharma Limited", tier: "company_disclosed" })] });
  const silent = drug({ ndc: "70710-1457", best_tier: "undisclosed", generic_name: "azithromycin", factories: [site({ fei: "zy", name: "Quiet Labs", tier: "undisclosed" })] });
  const repacked = drug({ ndc: "50090-1648", best_tier: "undisclosed", generic_name: "ciprofloxacin", labeler: "A-S Medication Solutions", anda: "ANDA-076639", dosage_form: "TABLET", factories: [site({ fei: "un", name: "Unique Pharmaceutical Laboratories", tier: "undisclosed" })] });
  const all = [sandoz, teva, aurobindo, silent, repacked];

  const NOTE = "Reviewed EPA NPDES parameters did not include antibiotic concentrations. Antibiotic effluent compliance remains unknown.";
  const factories: FactoryMap = {
    sz: factory("sz", {
      company_slug: "sandoz", evidence: [reporting],
      bsi_amr: {
        certified: true, scope: "", source_url: "", verified_at: "",
        certificates: [{ number: "KM 787696", scope: "Covers enzymatic amoxicillin at Kundl", certified_stage: "api", standard_edition: "AMRIA 2.1 (May 2025)", valid_until: "2029-10-11" }],
      },
    }),
    tv: factory("tv", {
      company_slug: "teva", evidence: [reporting],
      epa_echo: {
        registry_id: "1", fac_name: "TEVA", cwa_qtrs_in_nc: 4, formal_actions_5yr: 0, penalties_5yr_usd: 0, match_confidence: "", source_url: "https://echo.epa.gov/x",
        dmr_summary: {
          permits_checked: ["NY0258636"], dmr_rows_reviewed: 3896, numeric_exceedances: 1, overdue_report_violations: 2, action_level_results: 1, antibiotic_monitoring_note: NOTE,
          top_numeric_exceedances: [{ permit_id: "NY0258636", outfall: "001", parameter: "Solids, total suspended", monitoring_date: "2024-06-30", measured_value: 32.8, limit_value: 10, unit: "mg/L", exceedance_pct: 228, npdes_violation_id: "3677031171", violation_code: "E90" }],
        },
      },
    }),
    au: factory("au", { company_slug: "aurobindo", evidence: [reporting] }),
    zy: factory("zy"),
    un: factory("un"),
  };
  const label: SplEvidence = {
    ndc: "50090-1648", set_ids: ["s1"], spl_version: 23, effective_date: "2025-04-04",
    direct_declarations: [{ fei: "1450743", firm_name: "A-S Medication Solutions", operations: ["REPACK", "RELABEL"], referenced_product_code: "50090-1648" }],
    source_ndc: "16571-412", source_traversal_status: "form_discrepancy", source_discrepancy_note: "Label dosage form TABLET differs from source 16571-412 TABLET, FILM COATED.",
    source_declarations: [{ fei: "un", firm_name: "Unique Pharmaceutical Laboratories", operations: ["MANUFACTURE"], referenced_product_code: "16571-412" }],
  };
  const spl: SplMap = { "50090-1648": label };
  const companies = [
    company("sandoz", "Sandoz"), company("aurobindo", "Aurobindo Pharma Limited", { public_disclosure_note: "Public own-site results." }),
    company("teva", "Teva Pharmaceutical Industries"), company("quiet", "Quiet Labs", { reporting_channel: "benchmark_only" }),
  ];
  const find = (list: Drug[], f: FactoryMap = factories) =>
    openQuestionSuppliers(auditFormulary(parseFormulary(list.map((d) => d.ndc).join("\n")), indexesFor(list)), { factories: f, spl, companies }, "2026-12-25", "factory");
  const only = (d: Drug, f?: FactoryMap) => find([d], f)[0]!;
  const write = (s: Supplier, recipientMode?: RecipientMode) => disclosureLetter(s, pnec, { ...options, recipientMode });

  const OPENINGS: [LetterOpening, Supplier, RegExp][] = [
    ["epa_flagged", only(teva), /Public US EPA ECHO records list 4 quarters \(CWA\) in noncompliance at a linked facility \(meeting RxFootprint's screening threshold; not an EPA agency designation\)/],
    ["partial_certificate", only(sandoz), /^According to public records compiled in RxFootprint \(reviewing 14 benchmarked companies and selected public BSI listings\), BSI's public directory lists a BSI certificate/m],
    ["company_disclosed", only(aurobindo), /there is public company-level reporting on antibiotic wastewater for Aurobindo Pharma Limited/],
    ["undisclosed", only(silent), /no current public company disclosure covers .* no BSI certificate is matched to them\. Those records are not a complete list of certificates/],
  ];
  const MODES: [RecipientMode, RegExp][] = [
    ["contract_supplier", /under contract\. Please coordinate one reply across the supply chain/],
    ["repackager", /ATTACHMENT: MANUFACTURER EVIDENCE REQUEST/],
    ["unconfirmed", /^\[DRAFT\. Before sending, confirm that this firm is your contractual counterparty/],
  ];

  it("covers every tier with an open question, not only undisclosed makers", () => {
    expect(find(all).map((s) => s.name).sort()).toEqual([
      "Aurobindo Pharma Limited", "Quiet Labs", "Sandoz GmbH", "Teva Pharmaceuticals USA, Inc.", "Unique Pharmaceutical Laboratories",
    ]);
  });

  it("writes to a certified site only while its certificate leaves a question", () => {
    const certified = drug({ ndc: "1111-1111", best_tier: "bsi_certified", factories: [site({ fei: "c", tier: "bsi_certified" })] });
    const held = (o: object) => ({ c: factory("c", { bsi_amr: { certified: true, scope: "amoxicillin", source_url: "", verified_at: "", certified_stage: "api_and_fdf", ...o } }) });
    expect(find([certified], held({ valid_until: "2029-01-01" }))).toEqual([]);
    for (const open of [{ valid_until: "2026-12-24" }, {}, { valid_until: "2029-01-01", certified_stage: "fdf" }]) expect(find([certified], held(open))).toHaveLength(1);
    expect(write(only(certified, held({ valid_until: "2026-12-24" })))).toContain("valid until Dec 24, 2026. Please send the current certificate");
  });

  for (const [opening, supplier, text] of OPENINGS) {
    for (const [mode, frame] of MODES) {
      it(`writes the ${opening} opening for a ${mode} recipient`, () => {
        expect(letterOpenings(supplier)[0]).toBe(opening);
        const letter = write(supplier, mode);
        expect(letter).toMatch(text);
        expect(letter).toMatch(frame);
        for (const [m, other] of MODES) if (m !== mode) expect(letter).not.toMatch(other);
        expect(letter).toContain("CONTINUITY OF SUPPLY");
        // The table closes the letter, with all five items.
        const table = letter.split("STRUCTURED REPLY")[1]!;
        REPLY_ITEMS.forEach(([item], i) => expect(table).toContain(`| ${i + 1}. ${item} |`));
        expect(table.trimEnd().split("\n").at(-1)).toMatch(/^\| 5\. Permits and actions .*\|$/);
        expect(letter).not.toMatch(/undefined|null|NaN|\n{3}/);
      });
    }
  }

  it("never tells a company that discloses that we found nothing", () => {
    for (const d of [sandoz, teva, aurobindo]) for (const [mode] of MODES) expect(write(only(d), mode)).not.toMatch(/found no .*(certification|disclosure)/i);
    expect(write(only(aurobindo))).toContain("Some results are published. Others reached the AMR Benchmark in confidence");
    expect(write(only(aurobindo))).not.toContain("Public own-site results.");
    // Even when the company list did not load.
    const bare = { ...only(aurobindo), company: null };
    expect(letterOpenings(bare)).toEqual(["company_disclosed"]);
  });

  it("tells a supplier about certificates its company holds elsewhere, and claims none for the sites listed", () => {
    const gsk = (o: Partial<Company>) => write({ ...only(silent), company: company("gsk", "GSK", { reporting_channel: "none_found", ...o }) });
    expect(gsk({ bsi_company_has_certified_sites: true, bsi_company_certificate_count: 6 })).toContain("BSI's directory lists 6 certificates for GSK. The records do not match them to the sites below");
    expect(gsk({ bsi_company_has_certified_sites: true })).toContain("BSI's directory lists certificates for GSK.");
    for (const o of [{}, { bsi_company_has_certified_sites: false, bsi_company_certificate_count: 0 }, { bsi_company_certificate_count: null }]) expect(gsk(o)).not.toContain("BSI's directory");
    // Sandoz has a matched certificate on this very list, so the sentence would be wrong.
    expect(write({ ...only(sandoz), company: company("sandoz", "Sandoz", { bsi_company_certificate_count: 9 }) })).not.toContain("BSI's directory");
  });

  it("does not call confidential Benchmark reporting public", () => {
    const quiet = write({ ...only(silent), company: companies[3] });
    expect(quiet).toContain("in confidence, which a buyer cannot check");
    expect(quiet).toContain("not a finding about any site");
  });

  it("keeps measured exceedances, late reports and action levels apart, and states the antibiotic limit", () => {
    const letter = write(only(teva));
    expect(letter).toContain("1 numeric limit exceedance (E90), 2 overdue monitoring report violations, 1 non-enforcement action-level result (ALR)");
    expect(letter).toContain("Solids, total suspended, Jun 30, 2024: measured 32.8 mg/L against a limit of 10 mg/L (228% over); permit NY0258636, outfall 001; NPDES violation ID 3677031171");
    expect(letter).toContain("An overdue report is a reporting violation, not a measured exceedance");
    expect(letter).toContain(NOTE);
    expect(letter).toContain("the cause, the corrective action and the date it was closed");
  });

  it("never reports a source an FDA-only build leaves out as searched and empty", () => {
    const bare = drug({ ndc: "0009-0760", best_tier: "undisclosed", pnec_ng_l: null, generic_name: "clindamycin", ingredient_pnecs: [], factories: [site({ fei: "zy", name: "Quiet Labs", tier: "undisclosed" })] });
    const flagged = { ...bare, ndc: "0009-0761", best_tier: "epa_flagged" as const, factories: [site({ fei: "e", name: "Flagged Labs", tier: "epa_flagged" })] };
    const fdaOnly = (s: Supplier, recipientMode: RecipientMode) => disclosureLetter(s, [], { ...options, recipientMode, buildMode: "fda_only" });
    const absent = /no certificate was found|found no|no WHO or AMRIA|not listed|nothing public|searched public sources|Default target|certification: unresolved|reporting: unresolved/i;
    for (const d of [bare, flagged]) {
      // The company list is empty in this build, so nothing here may lean on it.
      const s = { ...only(d, { zy: factory("zy"), e: factory("e") }), company: null };
      expect(letterOpenings(s, "fda_only")).toEqual(d === flagged ? ["epa_flagged", "fda_only"] : ["fda_only"]);
      for (const [mode] of MODES) {
        const letter = fdaOnly(s, mode);
        expect(letter).not.toMatch(absent);
        expect(letter.split(FDA_ONLY_NOTICE)).toHaveLength(2);
        expect(letter).toContain("Clindamycin: state the target you use and its source.");
        expect(letter).toContain("Not checked, source not in this build: Product and stage certification, Company wastewater reporting");
        // It still asks for what the build could not check.
        expect(letter).toMatch(/\d\. Certification \(Nordic criterion A/);
        expect(letter).not.toContain("target listed above");
      }
      // The same supplier in a full build, where the sources were searched. Also what a build without the field gets.
      for (const buildMode of ["full", undefined] as const) {
        const full = disclosureLetter(s, [], { ...options, buildMode });
        expect(full).toContain("Clindamycin: no WHO or AMRIA value found");
        expect(full).not.toContain("FDA-only");
      }
    }
    expect(FDA_ONLY_NOTICE).toBe(
      "This FDA-only build excludes third-party certification, Benchmark, and WHO/AMRIA PNEC tables; please provide applicable certificates and PNEC references directly.",
    );
  });

  it("dates AMRIA's PNEC table by its revision, not only by its file name", () => {
    const letter = technicalAnnex(only(silent), pnec, options);
    expect(letter).toContain("PNEC Table 1. June 2026 revision (February 2026 file).");
    expect(letter).toContain("AMR Industry Alliance, June 2026 revision [5]");
    expect(letter).not.toMatch(/Alliance, February 2026|PNEC Table 1\. February 2026/);
  });

  it("acknowledges a verified certificate and asks for the stage it leaves out", () => {
    const letter = write(only(sandoz));
    for (const s of ["KM 787696", "AMRIA 2.1 (May 2025)", "Valid until Oct 11, 2029", "Still open: finished-dose manufacture"]) expect(letter).toContain(s);
    expect(letter).not.toContain("Still open: active ingredient");
  });

  it("addresses the repackager by default and asks it to forward the maker's request", () => {
    const s = only(repacked);
    expect(defaultRecipientMode(s)).toBe("repackager");
    expect(defaultRecipient(s, "repackager")).toBe("A-S Medication Solutions");
    const letter = write(s);
    const [cover, attached] = letter.split("ATTACHMENT: MANUFACTURER EVIDENCE REQUEST") as [string, string];
    expect(cover).toContain("To: A-S Medication Solutions");
    expect(cover).toContain("Source product NDC: 16571-412, as named on your label. Please confirm");
    expect(cover).toContain("Application on record: ANDA-076639");
    expect(cover).toContain("TABLET, FILM COATED");
    expect(cover).toContain("forwarded the attached manufacturer evidence request");
    expect(cover).not.toContain("PNEC");
    expect(attached).toContain("For: Unique Pharmaceutical Laboratories");
    expect(attached).toContain("WHAT WE ARE ASKING FOR");
  });

  it("leaves other recipients unconfirmed until the buyer says otherwise", () => {
    expect(defaultRecipientMode(only(sandoz))).toBe("unconfirmed");
    // Picking the repackager letter by hand must not put words in the label's mouth.
    const manual = write(only(silent), "repackager");
    expect(manual).toContain("We understand that you repackage or relabel it. If that is wrong");
    expect(manual).not.toContain("The current FDA label declares repacking");
  });

  it("uses an edited recipient name, and shows a blank as a gap to fill", () => {
    expect(disclosureLetter(only(sandoz), pnec, { ...options, recipient: "City GPO" })).toContain("To: City GPO");
    expect(disclosureLetter(only(sandoz), pnec, { ...options, recipient: " " })).toContain("To: [Recipient name]");
  });

  it("keeps a repackaged product apart from the same maker's own", () => {
    const direct = drug({ ndc: "16571-412", best_tier: "undisclosed", generic_name: "ciprofloxacin", labeler: "Rising", factories: repacked.factories });
    const found = find([repacked, direct]);
    expect(found.map((s) => s.repackager)).toEqual(expect.arrayContaining(["A-S Medication Solutions", null]));
    expect(undisclosedSuppliers(auditFormulary(parseFormulary("50090-1648\n16571-412"), indexesFor([repacked, direct])), factories)).toHaveLength(1);
  });

  it("lists a product once, with every linked site and one line per declared establishment", () => {
    const two = drug({ ndc: "2222-3333", best_tier: "undisclosed", factories: ["1", "2"].map((fei) => site({ fei, name: "Twin Labs", tier: fei === "1" ? "undisclosed" : "epa_flagged" })) });
    const declared = (operations: string[]) => ({ fei: "1", firm_name: "Twin Labs", operations, referenced_product_code: "2222-3333" });
    const rows = auditFormulary(parseFormulary("2222-3333"), indexesFor([two]));
    const labels: SplMap = { "2222-3333": { ndc: "2222-3333", direct_declarations: [declared(["MANUFACTURE"]), declared(["MANUFACTURE", "PACK"])] } };
    const letter = body(write(openQuestionSuppliers(rows, { factories: {}, spl: labels }, "2026-12-25", "factory")[0]!, "contract_supplier"));
    expect(letter.match(/NDC 2222-3333/g)).toHaveLength(1);
    expect(letter.match(/Site on record/g)).toHaveLength(2);
    expect(letter).toContain("(FEI 1); the FDA label declares MANUFACTURE, PACK");
    expect(letter).toContain("(FEI 2); role not specified");
    expect(letter).toContain("Compliance flag: Facility regulatory record (FEI 2)");
  });
});

describe("length and order", () => {
  const maker = [site({ fei: "1", name: "Acme Labs", tier: "undisclosed" })];
  const many = Array.from({ length: 40 }, (_, i) => drug({ ndc: `1111-${1000 + i}`, best_tier: "undisclosed", generic_name: `drug${String(i).padStart(2, "0")}`, factories: maker }));
  const rows = (list: Drug[], units: (i: number) => number | string = () => "") =>
    auditFormulary(parseFormulary(`ndc,annual_units\n${list.map((d, i) => `${d.ndc},${units(i)}`).join("\n")}`), indexesFor(list));
  const first = (r: ReturnType<typeof rows>) => openQuestionSuppliers(r, { factories: null }, options.date, "factory")[0]!;

  it("lists five products by volume, counts the rest and puts them all in the schedule", () => {
    const s = first(rows(many, (i) => (i + 1) * 100));
    const letter = disclosureLetter(s, [], options);
    expect(letter).toContain("40 products at 1 site, all antibiotics.");
    expect(letter).toContain("First 5 by volume and open evidence. The other 35 are in the attached product schedule");
    expect([...letter.matchAll(/NDC (1111-\d+)/g)].map((m) => m[1])).toEqual(["1111-1039", "1111-1038", "1111-1037", "1111-1036", "1111-1035"]);
    expect(letter).toContain("4,000 units a year");
    expect(letter.length).toBeLessThan(6000);
    const [head, ...lines] = parseCsv(productScheduleCsv(s, [], {}));
    expect(lines).toHaveLength(40);
    const cell = (row: string[], c: string) => row[head!.indexOf(c)];
    expect([cell(lines[0]!, "priority"), cell(lines[0]!, "ndc"), cell(lines[0]!, "annual_units"), cell(lines[0]!, "api_identity")]).toEqual(["1", "1111-1039", "4000", "Unresolved"]);
    expect(head!.filter((h) => h.startsWith("reply_"))).toHaveLength(REPLY_ITEMS.length);
  });

  it("adds up the units of repeated lines", () => {
    const list = [many[0]!, many[0]!];
    expect(first(rows(list, (i) => (i + 1) * 10)).items).toMatchObject([{ units: 30, volume: 30 }]);
  });

  it("puts the supplier with the most antibiotic volume at stake first, and works from Medicaid volume when a list has no units", () => {
    const small = drug({ ndc: "2222-0001", best_tier: "undisclosed", medicaid_rx_2025: 10, factories: [site({ fei: "2", name: "Small Buy", tier: "undisclosed" })] });
    const big = drug({ ndc: "3333-0001", best_tier: "undisclosed", medicaid_rx_2025: 9000, factories: [site({ fei: "3", name: "Zeta Bulk", tier: "undisclosed" })] });
    const statin = drug({ ndc: "4444-0001", best_tier: "undisclosed", is_antibiotic: false, generic_name: "atorvastatin", factories: [site({ fei: "4", name: "Statin Co", tier: "undisclosed" })] });
    const names = (r: ReturnType<typeof rows>) => openQuestionSuppliers(r, { factories: null }, options.date, "factory").map((s) => s.name);
    expect(names(rows([small, statin, big], (i) => [5, 90000, 700][i]!))).toEqual(["Zeta Bulk", "Small Buy", "Statin Co"]);
    expect(names(rows([small, big]))).toEqual(["Zeta Bulk", "Small Buy"]);
    expect(disclosureLetter(first(rows([small, big])), [], options)).not.toContain("units a year");
  });
});

/** Runs on the committed dataset: the notes that leaked came from the pipeline, not from a fixture. */
describe("supplier letters from the real data", () => {
  const read = <K extends DatasetName>(n: K) => validateDataset(n, JSON.parse(readFileSync(`public/data/${n}.json`, "utf8")));
  const drugs = read("search_index");
  const factories = read("factories");
  const sources = { factories, spl: read("spl_evidence"), companies: read("companies") };
  const table = read("pnec_table");
  const MODES: RecipientMode[] = ["contract_supplier", "repackager", "unconfirmed"];
  const find = (list: Drug[]) => openQuestionSuppliers(auditFormulary(parseFormulary(list.map((d) => d.ndc).join("\n")), indexesFor(list)), sources, options.date, "factory");
  const write = (s: Supplier, recipientMode: RecipientMode) => disclosureLetter(s, table, { ...options, recipientMode });
  const pick = (...ndcs: string[]) => ndcs.map((ndc) => drugs.find((d) => d.ndc === ndc)!);
  const certificates = Object.values(factories).flatMap((f) => f.bsi_amr?.certificates ?? []);
  const INTERNAL = [
    "never certifies a product link", "Confirm the dosage form independently", "Reviewed oral forms only", "Stage provisional",
    ...new Set(certificates.flatMap((c) => c.stage_note ?? [])),
  ];
  const leaks = (letter: string) => INTERNAL.filter((t) => letter.toLowerCase().includes(t.toLowerCase()));

  it("details Sandoz's two relevant certificates and sums up the other 14 in one sentence", () => {
    // The data must still hold what leaked, or this proves nothing.
    expect(factories["3002806523"]!.bsi_amr!.certificates!.filter((c) => c.stage_note?.includes("never certifies a product link"))).toHaveLength(14);
    const [sandoz, ...others] = find(pick("0781-2613", "0781-1852"));
    expect(others).toEqual([]);
    for (const mode of MODES) {
      const letter = write(sandoz!, mode);
      expect(leaks(letter)).toEqual([]);
      expect([...new Set(letter.match(/KM \d+/g))].sort()).toEqual(["KM 787696", "KM 797867"]);
      expect(letter.split(
        "BSI's public directory lists 14 additional certificates at this address whose manufacturing stage was not specified in the public entry; please confirm which of them, if any, apply to the listed NDCs and stages.",
      )).toHaveLength(2);
      expect(letter).toContain("Stage: finished dose (FDF), as we read the public entry, which does not state one. Please confirm.");
    }
  });

  it("sums up certificates for products that are not on the letter", () => {
    const letter = write(find(pick("67184-1007")).find((s) => s.items.some((i) => i.site?.fei === "3009831352"))!, "unconfirmed");
    expect([...new Set(letter.match(/KM \d+/g))]).toEqual(["KM 844306"]);
    expect(letter).toContain("lists 6 additional certificates at this address whose public entries do not name the products below");
  });

  it("puts no internal review note in any letter, for every product at a certified site", () => {
    const certified = drugs.filter((d) => d.factories.some((f) => factories[f.fei]?.bsi_amr?.certified));
    expect(certified.length).toBeGreaterThan(70);
    // One at a time as well as together: which certificates are relevant depends on the products.
    for (const list of [certified, ...certified.map((d) => [d])]) {
      for (const s of find(list)) {
        for (const mode of MODES) {
          const letter = write(s, mode);
          expect(leaks(letter)).toEqual([]);
          // A certified link always shows the certificate behind it.
          if (s.items.some((i) => i.site!.tier === "bsi_certified")) expect(letter).toMatch(/^  - KM \d+/m);
        }
      }
    }
  });
});
