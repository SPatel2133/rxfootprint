import { describe, expect, it } from "vitest";
import { parseCsv } from "../csv";
import {
  blankRecord, DOMAINS, followUpRequest, mergeRegister, missingEvidence, parseRegister, recordFor, registerCsv, registerJson, updateEntry,
  type DomainInfo, type RegisterDomain, type RegisterEntry, type SupplierRecord,
} from "../register";

const TODAY = "2026-12-25";
const VAGUE = "We comply with CPCB norms and are an AMRIA member.";
const blank = blankRecord("acme", "Acme Labs").entries.sites;
const complete = (d: DomainInfo): RegisterEntry => ({
  ...blank, status: "evidenced", reference: "DMS-101.pdf", documentDate: "2026-11-02", confirmed: d.points.map((p) => p.key),
});
const record = (o: Partial<Record<RegisterDomain, Partial<RegisterEntry>>> = {}): SupplierRecord => {
  const r = blankRecord("acme", "Acme Labs");
  for (const [k, e] of Object.entries(o)) r.entries[k as RegisterDomain] = { ...r.entries[k as RegisterDomain], ...e };
  return r;
};
const everything = () => record(Object.fromEntries(DOMAINS.map((d) => [d.key, complete(d)])));
const options = { organization: "City Hospital", contact: "Pharmacy", replyBy: "2027-01-24" };

describe("evidence gates", () => {
  it("covers the five domains", () => {
    expect(DOMAINS.map((d) => d.label)).toEqual(["Sites", "Certificate", "PNEC", "Result & LOQ", "Regulatory"]);
  });

  for (const d of DOMAINS) {
    it(`accepts ${d.label} only with a reference, a date and every point`, () => {
      expect(updateEntry(d, blank, complete(d), TODAY).status).toBe("evidenced");
      const incomplete: Partial<RegisterEntry>[] = [
        { reference: "  " }, { documentDate: "" }, { documentDate: "last year" }, { documentDate: "2026-02-30" }, { documentDate: "2026-12-26" },
        ...d.points.map((p) => ({ confirmed: d.points.map((x) => x.key).filter((k) => k !== p.key) })),
      ];
      for (const o of incomplete) expect(updateEntry(d, complete(d), o, TODAY).status, JSON.stringify(o)).toBe("claimed_not_evidenced");
    });

    it(`keeps a vague reply on ${d.label} a claim, wherever it is typed`, () => {
      for (const o of [{ note: VAGUE }, { reference: VAGUE }, { reference: VAGUE, documentDate: "2026-11-02", note: VAGUE }]) {
        const e = updateEntry(d, blank, { status: "evidenced", ...o }, TODAY);
        expect(e.status).toBe("claimed_not_evidenced");
        expect(missingEvidence(d, e, TODAY)).toEqual(expect.arrayContaining(d.points.map((p) => p.label)));
      }
    });
  }

  it("leaves the other statuses to the reviewer", () => {
    expect(updateEntry(DOMAINS[0]!, blank, { note: VAGUE }, TODAY).status).toBe("not_answered");
    expect(updateEntry(DOMAINS[0]!, complete(DOMAINS[0]!), { status: "claimed_not_evidenced" }, TODAY).status).toBe("claimed_not_evidenced");
  });
});

describe("CSV export", () => {
  it("writes five rows per supplier with no score", () => {
    const [head, ...rows] = parseCsv(registerCsv([everything(), blankRecord("b", "Beta")], TODAY));
    expect(rows).toHaveLength(10);
    expect(rows[0]).toEqual(expect.arrayContaining(["Acme Labs", "Sites", "Evidenced", "DMS-101.pdf", "2026-11-02"]));
    expect(rows[5]![head!.indexOf("still_missing")]).toContain("an evidence reference");
    expect(head!.join()).not.toMatch(/score|rank|grade/);
  });

  it("neutralises formulas in every field a person can type", () => {
    const attack = '=HYPERLINK("http://x","y")';
    const r = { ...record({ sites: { reference: attack, note: `ok\n${attack}`, nextAction: "+1+1", documentDate: "@SUM(A1)" } }), name: "-2+3" };
    const cells = parseCsv(registerCsv([r], TODAY)).slice(1).flat();
    expect(cells.filter((c) => /(^|[\r\n;\t])\s*[=+\-@]/.test(c))).toEqual([]);
    expect(cells).toContain(`'${attack}`);
  });
});

describe("saved register", () => {
  it("survives a round trip", () => {
    const records = [everything(), record({ pnec: { status: "claimed_not_evidenced", note: 'Line 1\n"quoted", 石药 =1', nextAction: "Call" } })];
    expect(parseRegister(registerJson(records, TODAY), TODAY)).toEqual(records);
    expect(parseRegister(`\uFEFF${registerJson(records, TODAY)}`, TODAY)).toEqual(records);
  });

  it("checks a hand-edited status again", () => {
    const forged = registerJson([record({ certificate: { status: "evidenced", note: VAGUE } })], TODAY);
    expect(parseRegister(forged, TODAY)[0]!.entries.certificate.status).toBe("claimed_not_evidenced");
  });

  it("refuses files it does not recognise, whole", () => {
    const file = (o: object) => JSON.stringify({ format: "rxfootprint-supplier-register", version: 1, suppliers: [], ...o });
    expect(() => parseRegister("{oops")).toThrow(/not valid JSON/);
    for (const bad of ["null", "[]", "{}", file({ format: "other" }), file({ suppliers: {} })]) expect(() => parseRegister(bad)).toThrow(/not a supplier register/);
    expect(() => parseRegister(file({ version: 2 }))).toThrow(/version 2/);
    expect(() => parseRegister(file({ suppliers: [blankRecord("a", "A"), { key: "b" }] }))).toThrow(/Supplier 2 .* Nothing was loaded/);
    expect(() => parseRegister(file({ suppliers: [{ key: "a", name: "A", entries: { sites: { status: "great" } } }] }))).toThrow(/unknown status/);
    expect(() => parseRegister(file({ suppliers: [{ key: "a", name: "A", entries: { sites: { status: "evidenced", note: 4 } } }] }))).toThrow(/unreadable "note"/);
  });

  it("merges by supplier, and an empty saved record never wipes work", () => {
    const current = { acme: everything(), beta: blankRecord("beta", "Beta") };
    const merged = mergeRegister(current, [blankRecord("acme", "Acme Labs"), { ...record({ sites: { note: "New" } }), key: "beta" }, blankRecord("c", "C")]);
    expect(merged.acme).toEqual(everything());
    expect(merged.beta!.entries.sites.note).toBe("New");
    expect(Object.keys(merged)).toEqual(["acme", "beta", "c"]);
    expect(recordFor({}, "constructor", "Constructor").entries.sites.status).toBe("not_answered");
  });
});

describe("follow-up request", () => {
  it("lists only what is open, in two groups", () => {
    const r = everything();
    r.entries.pnec = blank;
    r.entries.result = { ...blank, status: "claimed_not_evidenced", reference: "Letter of 2 Nov", documentDate: "2026-11-02", confirmed: ["result"], note: "Weak answer", nextAction: "Escalate to GPO" };
    const text = followUpRequest(r, options, TODAY)!;
    expect(text).toContain("Follow-up: 2 evidence items still open");
    expect(text).toMatch(/Not yet answered:\n\n1\. PNEC\./);
    expect(text).toMatch(/still need the evidence:\n\n2\. Result & LOQ\. You referred us to: Letter of 2 Nov, dated Nov 2, 2026\./);
    expect(text).toContain("the limit of quantification (LOQ); dilution factor");
    expect(text).not.toContain("a numeric result and the method");
    expect(text).not.toMatch(/\d\. (Sites|Certificate|Regulatory)/);
    expect(text).toContain("Jan 24, 2027");
  });

  it("keeps the reviewer's notes private", () => {
    const text = followUpRequest(record({ sites: { status: "claimed_not_evidenced", note: "Evasive", nextAction: "Escalate" } }), options, TODAY)!;
    expect(text).not.toMatch(/Evasive|Escalate/);
  });

  it("asks for all five on an untouched record, and for nothing once all are evidenced", () => {
    expect(followUpRequest(blankRecord("a", "A"), options, TODAY)!.match(/^\d\. /gm)).toHaveLength(5);
    expect(followUpRequest(everything(), options, TODAY)).toBeNull();
  });
});
