import { describe, expect, it } from "vitest";
import { doseMatches, readDoses, recordDoses } from "../doses";
import { buildNameIndex, matchName } from "../drugNames";
import { drug } from "./fixtures";

const make = (ndc: string, strength: string, dosage_form: string, generic_name = "amoxicillin") =>
  drug({ ndc, strength, dosage_form, generic_name, best_tier: "undisclosed" });

const index = buildNameIndex([
  make("cap-250", "250 mg", "CAPSULE"),
  make("cap-500", "500 mg", "CAPSULE"),
  make("susp-125", "125 mg/5mL", "POWDER, FOR SUSPENSION"),
  make("susp-250", "250 mg/5mL", "POWDER, FOR SUSPENSION"),
  make("susp-400", "400 mg/5mL", "POWDER, FOR SUSPENSION"),
  make("clav-tab", "875 mg + 125 mg", "TABLET, FILM COATED", "amoxicillin and clavulanate potassium"),
  make("clav-susp", "400 mg/5mL + 57 mg/5mL", "POWDER, FOR SUSPENSION", "amoxicillin and clavulanate potassium"),
  make("pip", "4 g/20mL + .5 g/20mL", "INJECTION, POWDER", "piperacillin and tazobactam"),
  make("levo", "50 ug", "TABLET", "levothyroxine sodium"),
  make("gent-cream", "1 mg/g", "CREAM", "gentamicin sulfate"),
  make("gent-inj", "40 mg/mL", "INJECTION, SOLUTION", "gentamicin sulfate"),
  make("dapto-350", "350 mg/7mL", "INJECTION, POWDER", "daptomycin"),
  make("dapto-500", "500 mg/10mL", "INJECTION, POWDER", "daptomycin"),
  make("pen-g", "5000000 [iU]", "INJECTION, POWDER", "penicillin g potassium"),
  make("amp-1", "1 g/g", "POWDER, FOR SOLUTION", "ampicillin"),
  make("amp-sulb", "2 g/3g + 1 g/3g", "INJECTION, POWDER, FOR SOLUTION", "ampicillin and sulbactam"),
  make("pen-v", "500 mg", "TABLET", "penicillin v potassium"),
]);
const find = (q: string) => matchName(q, index).drugs.map((d) => d.ndc);

describe("strengths in drug names", () => {
  it("never reads a volume as a mass", () => {
    expect(matchName("amoxicillin 5 mg", index)).toEqual({ drugs: [], reason: "Drug found, but not at that strength." });
    expect(find("amoxicillin 5 mg suspension")).toEqual([]);
    expect(find("amoxicillin 5 g")).toEqual([]);
    expect(doseMatches(readDoses("5 mg").doses[0]!, recordDoses("250 mg/5 mL")[0]!)).toBe(false);
  });

  it.each(["250 mg/5 mL", "250mg/5ml", "250 mg per 5 mL", "250 mg in 5 mL", "250/5 mL", "50 mg/mL", "0.25 g/5 mL"])("matches %s to the suspension only", (s) => {
    expect(find(`amoxicillin ${s}`)).toEqual(["susp-250"]);
  });

  it("does not match a concentration to a solid dose, or one concentration to another", () => {
    expect(find("amoxicillin 500 mg/5 mL")).toEqual([]);
    expect(find("amoxicillin 125 mg/mL")).toEqual([]);
    expect(find("amoxicillin 500 mg")).toEqual(["cap-500"]);
    expect(find("amoxicillin 500")).toEqual(["cap-500"]);
  });

  it("keeps every product a strength without a volume could mean", () => {
    expect(find("amoxicillin 250 mg")).toEqual(["cap-250", "susp-250"]);
    expect(find("daptomycin 500 mg")).toEqual(["dapto-500"]);
  });

  it("separates vials that share a concentration", () => {
    expect(find("daptomycin 350 mg/7 mL")).toEqual(["dapto-350"]);
    expect(find("daptomycin 50 mg/mL")).toEqual(["dapto-350", "dapto-500"]);
  });

  it("treats a pack volume as neither strength nor name", () => {
    expect(find("amoxicillin 250 mg/5 mL susp 100 mL")).toEqual(["susp-250"]);
  });

  it.each(["875-125 mg", "875/125 mg", "875 mg/125 mg", "875 mg + 125 mg", "0.875 g-125 mg"])("reads the combination %s", (s) => {
    expect(find(`amoxicillin-clavulanate ${s}`)).toEqual(["clav-tab"]);
  });

  it("shares a trailing volume across a combination", () => {
    expect(find("amox/clav 400-57 mg/5 mL")).toEqual(["clav-susp"]);
    expect(find("amox/clav 400 mg-57 mg/5 mL")).toEqual(["clav-susp"]);
    expect(find("amox/clav 400-5 mg")).toEqual([]);
    expect(find("piperacillin-tazobactam 4 g/0.5 g")).toEqual(["pip"]);
    expect(find("piperacillin-tazobactam 4-0.5 g")).toEqual(["pip"]);
  });

  it("converts mass units and percentages, and nothing else", () => {
    expect(find("levothyroxine 50 mcg")).toEqual(["levo"]);
    expect(find("levothyroxine 0.05 mg")).toEqual(["levo"]);
    expect(find("levothyroxine 50 mg")).toEqual([]);
    expect(find("gentamicin 0.1% cream")).toEqual(["gent-cream"]);
    expect(find("gentamicin 1 mg/g")).toEqual(["gent-cream"]);
    expect(find("gentamicin 1 mg")).toEqual([]);
    expect(find("gentamicin 40 mg/g")).toEqual([]);
    expect(find("penicillin G 5,000,000 units")).toEqual(["pen-g"]);
    expect(find("penicillin G 5,000,000 mg")).toEqual([]);
    expect(find("penicillin V 500 meq")).toEqual([]);
  });

  it("reads a powder's fill weight as packaging, but a cream's base as concentration", () => {
    expect(find("ampicillin 1 g")).toEqual(["amp-1"]);
    expect(find("ampicillin-sulbactam 2-1 g")).toEqual(["amp-sulb"]);
    // Orders give the sum of both parts. The label of this vial says "3 g" too. The inhibitor alone is never the strength.
    expect(find("ampicillin-sulbactam 3 g")).toEqual(["amp-sulb"]);
    expect(find("ampicillin-sulbactam 1 g")).toEqual([]);
  });

  it("reads FDA's bracketed units back", () => {
    expect(find("penicillin G 5000000 [iU]")).toEqual(["pen-g"]);
    expect(find("penicillin G 5000000 [USP'U]")).toEqual(["pen-g"]);
  });

  it("keeps the letter in penicillin G and V", () => {
    expect(find("penicillin G")).toEqual(["pen-g"]);
    expect(find("penicillin V 500 mg")).toEqual(["pen-v"]);
  });

  it("matches nothing when an amount is too large to hold, and never falls back to the name alone", () => {
    const five = buildNameIndex([make("five", "5 mg", "TABLET"), make("susp", "5 mg/5mL", "SUSPENSION")]);
    const at = (q: string) => matchName(`amoxicillin ${q}`, five);
    const [huge, nearly] = ["9".repeat(309), "9".repeat(308)];
    expect(at("5 mg").drugs.map((d) => d.ndc)).toEqual(["five", "susp"]);
    // The number itself overflows, the unit conversion does, or only one half of a strength does.
    for (const q of [`${huge} mg`, huge, `${huge}%`, `${nearly} kg`, `5 mg/${huge} mL`, `${nearly} mg/1 mL`, `5 mg ${huge} mg`, `5-${huge} mg`, `5 mg ${huge} mL`, `${nearly} L`]) {
      expect(at(q), q.replace(/9{9,}/, "9…")).toEqual({ drugs: [], reason: "Drug found, but not at that strength." });
    }
    // Nor does a record whose own strength overflows.
    expect(matchName("amoxicillin 5 mg", buildNameIndex([make("bad", `${huge} mg`, "TABLET")])).drugs).toEqual([]);
  });
});
