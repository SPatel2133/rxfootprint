import { describe, expect, it } from "vitest";
import { parseCsv } from "../csv";
import {
  blankRecord, DOMAINS, followUpRequest, mergeRegister, missingEvidence, parseRegister, recordFor, registerCsv, registerJson, registerProgress, RegisterError, updateEntry,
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

  const filled = (reference: string) => updateEntry(DOMAINS[1]!, blank, { ...complete(DOMAINS[1]!), reference }, TODAY).status;

  it.each([
    "KM 797867", "2025-11 SGS lab report #442", "https://dms.example.org/doc/12", "http://dms/evidence", "Lab-Report-2026.pdf", "Permit NY0258636",
    "DMS-101", "DMS-2024", "RPT/2025/14", "Certificate No. 4", "lab-report-14", "№ 4412", "797867", "石药 检测报告.pdf", "报告2025第14号", "ISO 14001 certificate EMS 612345",
    "  KM 797867\t",
  ])("accepts %j, which names a document", (reference) => {
    expect(filled(reference)).toBe("evidenced");
  });

  it.each([
    VAGUE, "Trust us", "All good", "See email", "n/a", "...", "https://", "100% compliant", "We comply since 2019", "All good as of 2026-11-02", "Letter of 2 Nov", "Confirmed Nov-2025",
    "ISO 14001 certified", "ISO/IEC 17025:2017 accredited", "Below 100 ng/L", "We hold 3 certificates",
  ])("keeps %j a claim even with a date and every point confirmed", (reference) => {
    expect(filled(reference)).toBe("claimed_not_evidenced");
  });

  it.each(["\u200B", "\0", "\u2060", "\uFEFF", "\u00AD", "\u202E", "\u3164", "\uD800", "KM\u200B 797867", "DMS-101\u202Efdp.exe", "DMS-101.pdf\nBcc: x"])(
    "keeps %j a claim, because part of it cannot be seen",
    (reference) => {
      expect(filled(reference)).toBe("claimed_not_evidenced");
    },
  );

  it("refuses an endless reference", () => {
    expect(filled(`https://dms.example.org/${"a".repeat(1_900)}`)).toBe("evidenced");
    expect(filled(`KM 797867 ${"A-".repeat(1_000_000)}`)).toBe("claimed_not_evidenced");
  });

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
    for (const reference of ["Trust us", "\u200B"]) {
      const r = record(Object.fromEntries(DOMAINS.map((d) => [d.key, { ...complete(d), reference }])));
      const loaded = parseRegister(registerJson([r], TODAY), TODAY);
      expect(registerProgress(loaded).evidenced).toBe(0);
      expect(followUpRequest(loaded[0]!, options, TODAY)).toContain("5 evidence items still open");
    }
  });

  it("refuses files it does not recognise, whole", () => {
    const file = (o: object) => JSON.stringify({ format: "rxfootprint-supplier-register", version: 1, suppliers: [], ...o });
    expect(() => parseRegister("{oops")).toThrow(/not valid JSON/);
    for (const bad of ["null", "[]", "{}", file({ format: "other" }), file({ suppliers: {} })]) expect(() => parseRegister(bad)).toThrow(/not a supplier register/);
    expect(() => parseRegister(file({ version: 2 }))).toThrow(/version 2/);
    for (const version of [{ toString: 0 }, { toString: 0, valueOf: 0 }, [{ toString: 0 }], "1", null, undefined]) {
      expect(() => parseRegister(file({ version })), JSON.stringify(version)).toThrow(RegisterError);
      expect(() => parseRegister(file({ version }))).toThrow(/an unknown version/);
    }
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

it("counts evidenced items, and nothing less, as progress", () => {
  const claimed = record({ sites: { status: "claimed_not_evidenced", reference: "DMS-1" } });
  claimed.entries.pnec = complete(DOMAINS.find((d) => d.key === "pnec")!);
  expect(registerProgress([everything(), claimed, blankRecord("b", "Beta")])).toEqual({ evidenced: 6, total: 15 });
  expect(registerProgress([])).toEqual({ evidenced: 0, total: 0 });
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

  it("keeps every single-line field on one line", () => {
    const forged = (s: string) => `${s}\r\nBcc: injected`;
    const r = { ...record({ sites: { status: "claimed_not_evidenced", reference: forged("Letter") } }), name: forged("Acme") };
    for (const recipient of [undefined, forged("Buyer")]) {
      const text = followUpRequest(r, { ...options, recipient, organization: forged("City Hospital"), contact: forged("Pharmacy") }, TODAY)!;
      expect(text).not.toMatch(/^\s*Bcc:/m);
      expect(text).not.toContain("\r");
      expect(text).toContain(`To: ${recipient ? "Buyer" : "Acme"} Bcc: injected\n`);
    }
    expect(followUpRequest({ ...r, name: "\r\n" }, options, TODAY)).toContain("To: [Recipient name]\n");
  });

  it("does not cite a reference that cannot be seen", () => {
    expect(followUpRequest(record({ sites: { status: "claimed_not_evidenced", reference: "\u200B" } }), options, TODAY)).not.toContain("You referred us to");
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
