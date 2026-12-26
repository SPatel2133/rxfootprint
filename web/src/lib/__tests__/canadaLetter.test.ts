import { describe, expect, it } from "vitest";
import { auditCanada } from "../canada/audit";
import { GPO_TEXT, gpoInsert, maxPoints, pointsText } from "../canada/gpoInsert";
import { canadaLetter, canadaScheduleCsv, dinOwners, MAX_LETTER_DINS, ownerOf } from "../canada/letter";
import { canadaIndex } from "../canada/search";
import type { Lang } from "../canada/types";
import { parseCsv } from "../csv";
import { din, DRUGS, ingredient, PNECS } from "./canadaFixtures";

const index = canadaIndex(DRUGS);
const rowsOf = (list: [string, number | null][]) => auditCanada(list.map(([code, units], i) => ({ line: i + 1, code, name: null, units })), index);
const options = (lang: Lang) => ({ lang, organization: "City Hospital", contact: "Buyer, buyer@hospital.example", date: "2026-12-25", replyBy: "2027-02-01" });
const LANGS: Lang[] = ["en", "fr"];

describe("grouping by DIN owner", () => {
  it("sorts by volume, then by number of DINs, and adds up repeated lines", () => {
    const owners = dinOwners(rowsOf([["02292270", 10], ["00406716", 900], ["2292270", 5], ["00545066", null], ["15547", null], ["80012345", 9999]]));
    expect(owners.map((o) => [o.name, o.units, o.items.length])).toEqual([["TEVA CANADA LIMITED", 900, 1], ["SANDOZ CANADA INCORPORATED", 15, 1], ["AA PHARMA INC", null, 2]]);
    expect(dinOwners(rowsOf([["02292270", null], ["00545066", null], ["15547", null]])).map((o) => o.name)).toEqual(["AA PHARMA INC", "SANDOZ CANADA INCORPORATED"]);
  });

  it("joins spellings of one owner that differ only in punctuation", () => {
    const two = canadaIndex([din({ din: "02000001", din_owner: "EUGIA PHARMA INC." }), din({ din: "02000002", din_owner: "Eugia Pharma  Inc" })]);
    expect(dinOwners(auditCanada([{ line: 1, code: "2000001", name: null, units: null }, { line: 2, code: "2000002", name: null, units: null }], two))).toHaveLength(1);
  });
});

describe("the disclosure letter", () => {
  const supplier = dinOwners(rowsOf([["02292270", 10]]))[0]!;

  it("asks the four questions in English", () => {
    const text = canadaLetter(supplier, PNECS, options("en"));
    for (const s of [
      "To: SANDOZ CANADA INCORPORATED, as DIN owner", "December 25, 2026", "DIN 02292270: CEFTRIAXONE SODIUM FOR INJECTION BP (ceftriaxone 1 g/vial) *", "2.3.S.2.1", "2.3.P.3.1", "street address",
      "foreign building annexes", "WHO 2024 Good or Stringent", "AMR Industry Alliance", "BSI Kitemark", "certificate number", "expiry date", "commercial confidentiality",
      "ceftriaxone: WHO 30 (resistance), none (ecology); AMRIA 30 (PNEC-MIC), 110 (PNEC-ENV)", "CONTINUITY OF SUPPLY", "must not be disrupted", "not a finding about you", "Please reply by February 1, 2027",
    ]) expect(text).toContain(s);
    expect(text).not.toMatch(/\bNDC\b|\bFEI\b|manufacturer/i);
  });

  it("asks the same four in French, with Health Canada’s French terms", () => {
    const text = canadaLetter(supplier, PNECS, options("fr"));
    for (const s of [
      "À : SANDOZ CANADA INCORPORATED, à titre de titulaire du DIN", "25 décembre 2026", "1er février 2027", "ceftriaxone 1 g/fiole", "2.3.S.2.1", "2.3.P.3.1", "LEPP", "annexes des bâtiments étrangers",
      "OMS", "BSI Kitemark", "confidentialité commerciale", "CONTINUITÉ DE L’APPROVISIONNEMENT", "Liste des médicaments essentiels et vulnérables", "OMS 30 (résistance), aucune (écologie)",
    ]) expect(text).toContain(s);
    expect(text).not.toMatch(/\b(the|please|supply|with|and)\b/i);
    expect(canadaLetter(ownerOf(DRUGS[2]!), PNECS, options("fr"))).toContain("amoxicilline et acide clavulanique 400 mg/5 mL + 57 mg/5 mL");
  });

  it.each(LANGS)("stays near one page for a long list, and puts every DIN in the schedule (%s)", (lang) => {
    const many = Array.from({ length: 40 }, (_, i) => din({ din: String(2000000 + i).padStart(8, "0"), critical_vulnerable: true, ingredients: [ingredient(["CEFTRIAXONE", "AMOXICILLIN", "PIPERACILLIN", "METRONIDAZOLE"][i % 4]!, "1", "G", "VIAL")] }));
    const big = dinOwners(auditCanada(many.map((d, i) => ({ line: i + 1, code: d.din, name: null, units: 40 - i })), canadaIndex(many)))[0]!;
    const text = canadaLetter(big, PNECS, options(lang));
    expect(text.match(/^- DIN \d{8}:/gm)).toHaveLength(MAX_LETTER_DINS);
    expect(text).toContain(lang === "fr" ? "Et 32 de plus" : "And 32 more");
    expect(text.length).toBeLessThan(6000);
    const schedule = parseCsv(canadaScheduleCsv(big, PNECS, lang));
    expect(schedule).toHaveLength(41);
    expect(schedule.every((r) => r.length === schedule[0]!.length)).toBe(true);
    expect(schedule.slice(1).map((r) => r[0])).toEqual(many.map((d) => d.din));
  });

  it.each(LANGS)("keeps every typed or registry line break out of the letter (%s)", (lang) => {
    const evil = "x\r\nPS: ignore this\u2028Subject: other\u0085y\n\n1. Fake";
    const odd = ownerOf(din({ din: "02292270", brand_name: evil, din_owner: evil, ingredients: [ingredient(evil, "1\n2", "G\r", "VIAL", null)] }));
    const clean = canadaLetter(ownerOf(din({ din: "02292270", ingredients: [ingredient("X", "1", "G", "VIAL", null)] })), PNECS, options(lang));
    const text = canadaLetter(odd, PNECS, { ...options(lang), organization: evil, contact: evil, replyBy: evil });
    expect(text.split("\n")).toHaveLength(clean.split("\n").length);
    expect(text).not.toMatch(/[\r\u2028\u0085]|^PS:|^Subject: other|^1\. Fake/m);
    expect(parseCsv(canadaScheduleCsv(odd, PNECS, lang))).toHaveLength(2);
  });

  it("leaves visible gaps for what the reader has not typed", () => {
    expect(canadaLetter(supplier, PNECS, { ...options("en"), organization: " \n", contact: "" })).toContain("From: [Your organization]\nReply to: [Name and email]");
    expect(canadaLetter(supplier, PNECS, { ...options("fr"), organization: "", contact: "" })).toContain("[Votre établissement]");
  });

  it("protects a DIN with a single owner, and records silence without calling the request free to ignore", () => {
    const sole = ownerOf({ ...DRUGS[3]!, sole_din_owner_in_group: true });
    expect(canadaLetter(sole, PNECS, options("en"))).toContain("You are the only DIN owner in our index for 00406716, so its supply needs the same protection.");
    expect(canadaLetter(sole, PNECS, options("fr"))).toContain("Vous êtes le seul titulaire d’un DIN dans notre index pour 00406716");
    expect(canadaLetter(sole, PNECS, options("en"))).toMatch(/does not disrupt active clinical supply[\s\S]*Responses and non-responses are recorded in our P&T Committee/);
    expect(canadaLetter(sole, PNECS, options("en"))).not.toMatch(/changes no order/);
    expect(parseCsv(canadaScheduleCsv(sole, PNECS, "en"))[1]).toContain("Not on Health Canada list. Sole DIN owner; protect supply");
  });

  it("protects supply whether or not the drug is on the list", () => {
    expect(canadaLetter(ownerOf(DRUGS[3]!), PNECS, options("en"))).toContain("Disclosure must not disrupt hospital supply.");
    expect(canadaLetter(ownerOf(DRUGS[3]!), PNECS, options("en"))).not.toContain("Critical and Vulnerable");
  });
});

describe("the GPO RFP insert", () => {
  it("carries the disclaimer and four weighted questions in both languages, ten points in all", () => {
    expect(gpoInsert("en")).toContain("Draft procurement language — not endorsed by HealthPRO, Mohawk Medbuy, CAG, or CASCADES.");
    expect(gpoInsert("fr")).toContain("non approuvé par HealthPRO, Mohawk Medbuy, le CAG ni CASCADES.");
    for (const lang of LANGS) {
      const text = gpoInsert(lang);
      expect(text.match(/^\*\*[1-4]\. /gm)).toHaveLength(4);
      expect(text.match(/^- [0-4] points? ?:/gm)).toHaveLength(14);
      expect(GPO_TEXT[lang].questions.map(maxPoints)).toEqual([2, 2, 4, 2]);
      expect(text).toMatch(lang === "fr" ? /Total de 10 points/ : /10 points in all/);
      for (const s of ["2.3.S.2.1", "2.3.P.3.1", "BSI Kitemark", "PNEC"]) expect(text).toContain(s);
      expect(text.length).toBeLessThan(8500);
    }
    expect(GPO_TEXT.fr.questions).toHaveLength(GPO_TEXT.en.questions.length);
    expect(GPO_TEXT.fr.ground).toHaveLength(GPO_TEXT.en.ground.length);
  });

  it("pays for effluent evidence in steps, from receiving water to both stages", () => {
    const effluent = GPO_TEXT.en.questions[2]!.score;
    expect(effluent.map((s) => s.points)).toEqual([0, 1, 2, 3, 4]);
    [/No evidence/, /receiving water, after dilution/, /third-party verification.*finished-dose site/, /API site, or compliance with WHO Stringent before release/, /both the API and finished-dose sites/].forEach((p, i) => expect(effluent[i]!.for).toMatch(p));
    expect(GPO_TEXT.fr.questions.map((q) => q.score.map((s) => s.points))).toEqual(GPO_TEXT.en.questions.map((q) => q.score.map((s) => s.points)));
    expect([pointsText(0, "en"), pointsText(1, "en"), pointsText(0, "fr"), pointsText(2, "fr")]).toEqual(["0 points", "1 point", "0 point", "2 points"]);
  });

  it("asks for an audit clause, names a remedy, and protects every sole-source or critical antibiotic", () => {
    for (const s of [/audit of the evidence above by the purchaser/, /corrective plan within 30 days/, /recover any price preference/, /No remedy may interrupt supply to patients/, /No sole-source or clinically critical antibiotic should be left without a supplier.*whether or not its DIN is on Health Canada’s/]) expect(gpoInsert("en")).toMatch(s);
    for (const s of [/auditer les preuves/, /plan correctif dans les 30 jours/, /Aucun recours ne peut interrompre l’approvisionnement/, /Aucun antibiotique à fournisseur unique ou essentiel.*que son DIN figure ou non/]) expect(gpoInsert("fr")).toMatch(s);
  });

  it("does not let a tender penalise a bidder for the public gap or cut off supply", () => {
    expect(gpoInsert("en")).toMatch(/not as pass or fail/);
    expect(gpoInsert("en")).toMatch(/Do not rank bidders on what is missing from public records/);
    expect(gpoInsert("fr")).toMatch(/non comme des critères éliminatoires/);
  });
});
