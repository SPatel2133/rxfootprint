import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { RegisterPanel } from "@/components/RegisterPanel";
import { parseCsv } from "../csv";
import {
  blankRecord, DOMAINS, domainsFor, followUpRequest, isOverdue, mergeRegister, parseRegister, recordFor, registerCsv, registerJson, REQUEST_STATUSES, updateEntry, type SupplierRecord,
} from "../register";
import { createRegisterStore, STORAGE_KEY, type RegisterStorage } from "../registerStore";

const TODAY = "2026-12-26";
const options = { organization: "City Hospital", contact: "Pharmacy", replyBy: "2027-01-24" };
const memory = (): RegisterStorage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
};
const refused: SupplierRecord = blankRecord("labeler:acme", "Acme", { status: "refused", sentDate: "2026-11-01", dueDate: "2026-12-01", contractRef: "GPO-1", contractExpiry: "2027-03-01" });

describe("request status", () => {
  it("tells refusal, confidentiality and silence from a firm that was never asked", () => {
    expect(REQUEST_STATUSES).toEqual(expect.arrayContaining(["not_contacted", "sent", "no_response", "refused", "claimed_confidential"]));
    const [head, row] = parseCsv(registerCsv([refused], TODAY));
    const cell = (c: string) => row![head!.indexOf(c)];
    expect(["request_status", "sent_date", "due_date", "contract_reference", "contract_expiry"].map(cell)).toEqual(["Refused to answer", "2026-11-01", "2026-12-01", "GPO-1", "2027-03-01"]);
    expect(parseCsv(registerCsv([blankRecord("b", "B")], TODAY))[1]).toContain("Not yet contacted");
  });

  it("keeps both on a single item too, without ever counting them as evidence", () => {
    const d = DOMAINS[0]!;
    for (const status of ["refused", "claimed_confidential"] as const) {
      const e = updateEntry(d, blankRecord("a", "A").entries.sites, { status }, TODAY);
      expect(e.status).toBe(status);
      const r = blankRecord("a", "A");
      r.entries.sites = e;
      expect(parseRegister(registerJson([r]), TODAY)).toEqual([r]);
      expect(followUpRequest(r, options, TODAY)).toMatch(status === "refused" ? /You declined to answer[\s\S]*Sites\./ : /mutual confidentiality \(NDA\) handling[\s\S]*Sites\./);
    }
  });

  it("thanks nobody for an answer that never came", () => {
    for (const status of ["sent", "no_response", "refused"] as const) {
      const letter = followUpRequest({ ...refused, status }, options, TODAY)!;
      expect(letter).toContain("Following up on our unanswered manufacturing evidence request dated Nov 1, 2026.");
      expect(letter).not.toMatch(/thank you/i);
    }
    expect(followUpRequest(blankRecord("a", "A"), options, TODAY)).not.toMatch(/thank you/i);
    expect(followUpRequest({ ...refused, status: "claimed_confidential" }, options, TODAY)).toContain("You told us that the information is confidential");
    expect(followUpRequest({ ...refused, status: "replied" }, options, TODAY)).toContain("Thank you for your reply");
    expect(followUpRequest(refused, options, TODAY)).toContain("Responses and non-responses are recorded in our P&T Committee and contract-renewal dossier");
  });

  it("knows when a reply is overdue", () => {
    expect(isOverdue({ ...refused, status: "sent" }, TODAY)).toBe(true);
    expect(isOverdue({ ...refused, status: "sent", dueDate: TODAY }, TODAY)).toBe(false);
    expect(isOverdue(refused, TODAY)).toBe(false);
  });

  it("reads files saved before these fields existed, and refuses a status it does not know", () => {
    const old = JSON.parse(registerJson([blankRecord("a", "A")]));
    for (const k of ["status", "sentDate", "dueDate", "contractRef", "contractExpiry"]) delete old.suppliers[0][k];
    expect(parseRegister(JSON.stringify(old), TODAY)).toEqual([blankRecord("a", "A")]);
    old.suppliers[0].status = "angry";
    expect(() => parseRegister(JSON.stringify(old))).toThrow(/unknown request status/);
    old.suppliers[0].status = 4;
    expect(() => parseRegister(JSON.stringify(old))).toThrow(/unreadable "status"/);
  });

  it("does not let an empty saved record wipe a refusal, and fills contract details only into a blank", () => {
    expect(mergeRegister({ [refused.key]: refused }, [blankRecord(refused.key, "Acme")])[refused.key]).toEqual(refused);
    expect(recordFor({}, "x", "X", { contractRef: "G9", contractExpiry: "2027-01-01" })).toMatchObject({ contractRef: "G9", contractExpiry: "2027-01-01" });
    expect(recordFor({ [refused.key]: refused }, refused.key, "Acme", { contractRef: "G9" }).contractRef).toBe("GPO-1");
  });
});

describe("register storage", () => {
  it("survives a new visit, and keeps the two markets apart", () => {
    const storage = memory();
    const us = createRegisterStore("us", () => storage);
    us.update({ [refused.key]: refused });
    expect(us.read()).toMatchObject({ saved: true, register: { [refused.key]: refused } });
    expect([...storage.data.keys()]).toEqual([STORAGE_KEY.us]);
    expect(createRegisterStore("us", () => storage).read().register).toEqual({ [refused.key]: refused });
    expect(createRegisterStore("canada", () => storage).read().register).toEqual({});
    expect(STORAGE_KEY.us).not.toBe(STORAGE_KEY.canada);
  });

  it("clears its own records and nothing else", () => {
    const storage = memory();
    const [us, canada] = [createRegisterStore("us", () => storage), createRegisterStore("canada", () => storage)];
    us.update({ [refused.key]: refused });
    canada.update({ [refused.key]: refused });
    us.clear();
    expect(us.read().register).toEqual({});
    expect([...storage.data.keys()]).toEqual([STORAGE_KEY.canada]);
  });

  it("works without storage, and says that nothing is kept", () => {
    const broken: RegisterStorage = {
      getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); }, removeItem: () => { throw new Error("blocked"); },
    };
    for (const storage of [() => null, () => broken]) {
      const store = createRegisterStore("us", storage);
      const heard = vi.fn();
      const stop = store.subscribe(heard);
      expect(store.read().register).toEqual({});
      store.update({ [refused.key]: refused });
      expect(store.read()).toMatchObject({ saved: false, register: { [refused.key]: refused } });
      expect(heard).toHaveBeenCalledTimes(1);
      stop();
      expect(() => store.clear()).not.toThrow();
    }
  });

  it("checks a stored record again, and leaves one it cannot read where it is", () => {
    const storage = memory();
    const forged = structuredClone(refused);
    forged.entries.sites.status = "evidenced";
    storage.setItem(STORAGE_KEY.us, registerJson([forged]));
    expect(createRegisterStore("us", () => storage).read().register[refused.key]!.entries.sites.status).toBe("claimed_not_evidenced");
    storage.setItem(STORAGE_KEY.us, "{oops");
    expect(createRegisterStore("us", () => storage).read()).toMatchObject({ register: {}, unreadable: true });
    expect(storage.getItem(STORAGE_KEY.us)).toBe("{oops");
  });

  it("holds suppliers named after object internals", () => {
    const storage = memory();
    const store = createRegisterStore("us", () => storage);
    for (const key of ["__proto__", "constructor"]) store.update({ ...store.read().register, [key]: { ...refused, key } });
    expect(Object.keys(createRegisterStore("us", () => storage).read().register).sort()).toEqual(["__proto__", "constructor"]);
  });
});

describe("the Canadian register", () => {
  it("asks for CPID and DEL evidence, never for a US facility ID", () => {
    expect(domainsFor("canada").map((d) => d.key)).toEqual(DOMAINS.map((d) => d.key));
    const letter = followUpRequest({ ...refused, status: "no_response" }, { ...options, market: "canada" }, TODAY)!;
    expect(letter).toMatch(/2\.3\.S\.2\.1.*2\.3\.P\.3\.1/);
    expect(letter).not.toMatch(/\bFEI\b/);
    expect(followUpRequest(refused, options, TODAY)).toMatch(/\bFEI\b/);
  });

  it("is a panel of its own on the page", () => {
    const panel = (market: "us" | "canada") =>
      renderToStaticMarkup(createElement(RegisterPanel, { market, suppliers: [{ key: "A", name: "SANDOZ CANADA" }], selected: "A", onSelect: () => {}, followUp: options }));
    expect(panel("canada")).toContain('id="din-register"');
    expect(panel("canada")).toContain("DIN Owner Follow-Up Register");
    expect(panel("us")).toContain('id="audit-register"');
  });
});
