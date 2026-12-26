import { toCsv } from "./csv";
import { identifiesDocument, stripInvisible } from "./documentReference";
import { date, isoDay, oneLine } from "./format";

/**
 * Supplier follow-up register. Records what a supplier sent for five evidence
 * domains. The reviewer decides what a document says: this file only checks that
 * the record is complete, and never reads or scores the reply text.
 */
export type RegisterStatus = "not_answered" | "refused" | "claimed_confidential" | "claimed_not_evidenced" | "evidenced";
export const REGISTER_STATUSES: RegisterStatus[] = ["not_answered", "refused", "claimed_confidential", "claimed_not_evidenced", "evidenced"];

export const REGISTER_STATUS_LABEL: Record<RegisterStatus, string> = {
  not_answered: "Not answered",
  refused: "Refused",
  claimed_confidential: "Claimed confidential",
  claimed_not_evidenced: "Claimed, not evidenced",
  evidenced: "Evidenced",
};

/** Where the request itself stands. A firm that was never asked and one that will not answer are different records. */
export type RequestStatus = "not_contacted" | "sent" | "no_response" | "refused" | "claimed_confidential" | "replied";
export const REQUEST_STATUSES: RequestStatus[] = ["not_contacted", "sent", "no_response", "refused", "claimed_confidential", "replied"];

export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = {
  not_contacted: "Not yet contacted",
  sent: "Sent, awaiting reply",
  no_response: "No response",
  refused: "Refused to answer",
  claimed_confidential: "Claimed confidential",
  replied: "Replied",
};

/** Canadian records name no FEI, so the same five domains ask for other documents there. */
export type Market = "us" | "canada";

export type RegisterDomain = "sites" | "certificate" | "pnec" | "result" | "regulatory";

export interface DomainInfo {
  key: RegisterDomain;
  label: string;
  /** What is asked for again when the item is still open. */
  ask: string;
  /** Facts the document itself must state. The reviewer ticks each one. All are needed for "evidenced". */
  points: { key: string; label: string }[];
}

export const DOMAINS: DomainInfo[] = [
  {
    key: "sites", label: "Sites",
    ask: "The name, address and FEI of every site, with the stage each one performs.",
    points: [
      { key: "identity", label: "name, address and FEI of each site" },
      { key: "stages", label: "the stage each site performs, including API and finished dose" },
    ],
  },
  {
    key: "certificate", label: "Certificate",
    ask: "The certificate, with its number, standard and edition, the products and stages it covers, and its expiry date.",
    points: [
      { key: "number", label: "certificate number, standard and edition" },
      { key: "scope", label: "our products, dosage forms and stages in its scope" },
      { key: "expiry", label: "an expiry date that has not passed" },
    ],
  },
  {
    key: "pnec", label: "PNEC",
    ask: "The PNEC target used for each antibiotic and its source, for both API and finished-dose manufacture.",
    points: [
      { key: "value", label: "a numeric PNEC target and its source" },
      { key: "stages", label: "which target applies to API and to finished dose" },
    ],
  },
  {
    key: "result", label: "Result & LOQ",
    ask: "The measured or calculated result, the method (ECA or ECM), LOQ, dilution factor, and sampling point and date.",
    points: [
      { key: "result", label: "a numeric result and the method (ECA or ECM)" },
      { key: "loq", label: "the limit of quantification (LOQ)" },
      { key: "sampling", label: "dilution factor, sampling point and sampling date" },
    ],
  },
  {
    key: "regulatory", label: "Regulatory",
    ask: "Current environmental permits, any open action or exceedance, its cause and the date it was closed.",
    points: [
      { key: "permits", label: "current permit numbers" },
      { key: "actions", label: "open actions and exceedances, or a statement that there are none" },
      { key: "closure", label: "cause and closure date for each, where any exist" },
    ],
  },
];

const CANADIAN: Partial<Record<RegisterDomain, Pick<DomainInfo, "ask" | "points">>> = {
  sites: {
    ask: "The name and street address of every site in CPID sections 2.3.S.2.1 (API) and 2.3.P.3.1 (finished dose), with the matching Drug Establishment Licence (DEL) annex entries.",
    points: [
      { key: "identity", label: "name and street address of each site" },
      { key: "stages", label: "the stage each site performs, with its DEL foreign building annex entry" },
    ],
  },
  regulatory: {
    ask: "The Drug Establishment Licence listing and environmental permits for each site, any open action or exceedance, its cause and the date it was closed.",
    points: [
      { key: "permits", label: "current licence and permit numbers" },
      { key: "actions", label: "open actions and exceedances, or a statement that there are none" },
      { key: "closure", label: "cause and closure date for each, where any exist" },
    ],
  },
};
const CANADIAN_DOMAINS = DOMAINS.map((d): DomainInfo => ({ ...d, ...CANADIAN[d.key] }));

/** Same keys in both markets, so a saved record means the same thing in each. */
export const domainsFor = (market: Market = "us"): DomainInfo[] => (market === "canada" ? CANADIAN_DOMAINS : DOMAINS);

export interface RegisterEntry {
  status: RegisterStatus;
  /** File name, document number or link in the hospital's own system. */
  reference: string;
  /** ISO date printed on the document. */
  documentDate: string;
  /** Keys of the points the reviewer found stated in the document. */
  confirmed: string[];
  note: string;
  nextAction: string;
}

export interface SupplierRecord {
  key: string;
  name: string;
  status: RequestStatus;
  /** ISO dates, or blank. */
  sentDate: string;
  dueDate: string;
  contractRef: string;
  contractExpiry: string;
  entries: Record<RegisterDomain, RegisterEntry>;
}

/** The parts of a record that are about the request and not about one document. */
export type RequestDetails = Pick<SupplierRecord, "status" | "sentDate" | "dueDate" | "contractRef" | "contractExpiry">;

export type Register = Record<string, SupplierRecord>;

const blankEntry = (): RegisterEntry => ({ status: "not_answered", reference: "", documentDate: "", confirmed: [], note: "", nextAction: "" });

const eachDomain = (make: (d: DomainInfo) => RegisterEntry) =>
  Object.fromEntries(DOMAINS.map((d) => [d.key, make(d)])) as Record<RegisterDomain, RegisterEntry>;

const blankDetails = (): RequestDetails => ({ status: "not_contacted", sentDate: "", dueDate: "", contractRef: "", contractExpiry: "" });

export const blankRecord = (key: string, name: string, details: Partial<RequestDetails> = {}): SupplierRecord => ({ key, name, ...blankDetails(), ...details, entries: eachDomain(blankEntry) });

/** Asked, past its date, and not answered. */
export const isOverdue = (r: SupplierRecord, today = isoDay()): boolean => r.status === "sent" && isIsoDate(r.dueDate) && r.dueDate < today;

const isIsoDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);

/**
 * What an entry still lacks before it can count as evidenced: a reference to one
 * document, its date, and every point confirmed. A general assurance names no
 * document, so it stays a claim even when the rest is filled in.
 */
export function missingEvidence(domain: DomainInfo, e: RegisterEntry, today = isoDay()): string[] {
  return [
    !identifiesDocument(e.reference) && "an evidence reference that names one document (file name, document number or link)",
    (!isIsoDate(e.documentDate) || e.documentDate > today) && "the document date, no later than today",
    ...domain.points.map((p) => !e.confirmed.includes(p.key) && p.label),
  ].filter((m): m is string => typeof m === "string");
}

/** Applies a change. "Evidenced" holds only while nothing is missing; otherwise the entry stays a claim. */
export function updateEntry(domain: DomainInfo, entry: RegisterEntry, patch: Partial<RegisterEntry>, today = isoDay()): RegisterEntry {
  const next = { ...entry, ...patch };
  return next.status === "evidenced" && missingEvidence(domain, next, today).length > 0 ? { ...next, status: "claimed_not_evidenced" } : next;
}

export function registerCsv(records: SupplierRecord[], today = isoDay(), market: Market = "us"): string {
  return toCsv([
    ["supplier", "evidence_domain", "status", "evidence_reference", "document_date", "points_confirmed", "still_missing", "reviewer_note", "next_action", "request_status", "sent_date", "due_date", "contract_reference", "contract_expiry", "exported_on"],
    ...records.flatMap((r) =>
      domainsFor(market).map((d) => {
        const e = r.entries[d.key];
        return [
          r.name, d.label, REGISTER_STATUS_LABEL[e.status], e.reference, e.documentDate,
          d.points.filter((p) => e.confirmed.includes(p.key)).map((p) => p.label).join(" | "),
          e.status === "evidenced" ? "" : missingEvidence(d, e, today).join(" | "),
          e.note, e.nextAction, REQUEST_STATUS_LABEL[r.status], r.sentDate, r.dueDate, r.contractRef, r.contractExpiry, today,
        ];
      }),
    ),
  ]);
}

const FORMAT = "rxfootprint-supplier-register";
const VERSION = 1;
export const MAX_REGISTER_BYTES = 5_000_000;

export const registerJson = (records: SupplierRecord[], savedOn = isoDay()): string =>
  `${JSON.stringify({ format: FORMAT, version: VERSION, saved_on: savedOn, suppliers: records }, null, 2)}\n`;

export class RegisterError extends Error {}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Reads a saved register. Rejects a file it does not recognize rather than
 * loading part of it, and checks every "evidenced" entry again, because the file
 * may have been edited by hand.
 */
export function parseRegister(content: string, today = isoDay()): SupplierRecord[] {
  let file: unknown;
  try {
    file = JSON.parse(content.replace(/^\uFEFF/, ""));
  } catch {
    throw new RegisterError("That file is not valid JSON. Choose a register saved from this page.");
  }
  if (!isObject(file) || file.format !== FORMAT || !Array.isArray(file.suppliers)) {
    throw new RegisterError("That file is not a supplier register saved from this page.");
  }
  if (file.version !== VERSION) {
    // Only a number is quoted back. Formatting anything else could throw or show whatever the file holds.
    const found = typeof file.version === "number" ? `version ${file.version}` : "an unknown version";
    throw new RegisterError(`That register uses ${found}. This page reads version ${VERSION}.`);
  }

  return file.suppliers.map((s: unknown, i) => {
    const where = `Supplier ${i + 1}`;
    if (!isObject(s) || typeof s.key !== "string" || !s.key || typeof s.name !== "string" || !isObject(s.entries)) {
      throw new RegisterError(`${where} in that file is incomplete. Nothing was loaded.`);
    }
    const entries = s.entries;
    // Files saved before v7 hold none of these, and still load.
    const detail = (k: keyof RequestDetails, blank = "") => {
      const v = s[k] ?? blank;
      if (typeof v !== "string") throw new RegisterError(`${where} has an unreadable "${k}". Nothing was loaded.`);
      return v;
    };
    const sent = detail("status", "not_contacted") as RequestStatus;
    if (!REQUEST_STATUSES.includes(sent)) throw new RegisterError(`${where} has an unknown request status. Nothing was loaded.`);
    return {
      key: s.key,
      name: s.name,
      status: sent, sentDate: detail("sentDate"), dueDate: detail("dueDate"), contractRef: detail("contractRef"), contractExpiry: detail("contractExpiry"),
      entries: eachDomain((d) => {
        const e = entries[d.key];
        if (e === undefined) return blankEntry();
        const text = (k: string) => {
          const v = isObject(e) ? (e[k] ?? "") : null;
          if (typeof v !== "string") throw new RegisterError(`${where}, ${d.label}, has an unreadable "${k}". Nothing was loaded.`);
          return v;
        };
        const status = text("status") as RegisterStatus;
        if (!REGISTER_STATUSES.includes(status)) throw new RegisterError(`${where}, ${d.label}, has an unknown status. Nothing was loaded.`);
        const confirmed = isObject(e) && Array.isArray(e.confirmed) ? e.confirmed : [];
        return updateEntry(d, blankEntry(), {
          status, reference: text("reference"), documentDate: text("documentDate"), note: text("note"), nextAction: text("nextAction"),
          confirmed: d.points.map((p) => p.key).filter((k) => confirmed.includes(k)),
        }, today);
      }),
    };
  });
}

const untouched = (r: SupplierRecord) =>
  r.status === "not_contacted" && !r.sentDate && !r.dueDate && !r.contractRef && !r.contractExpiry &&
  DOMAINS.every(({ key }) => {
    const e = r.entries[key];
    return e.status === "not_answered" && !e.reference && !e.documentDate && !e.note && !e.nextAction && e.confirmed.length === 0;
  });

/** Loaded suppliers replace the ones already open under the same key. A saved file lists every supplier, so its empty records never do. */
export const mergeRegister = (current: Register, loaded: SupplierRecord[]): Register =>
  Object.fromEntries([
    ...Object.entries(current),
    ...loaded.filter((r) => !untouched(r) || !Object.hasOwn(current, r.key)).map((r) => [r.key, r] as const),
  ]);

export interface FollowUpOptions {
  organization: string;
  contact: string;
  recipient?: string;
  /** ISO date. */
  replyBy: string;
  market?: Market;
}

/** Thanks nobody for an answer that never came. */
function followUpOpening(r: SupplierRecord): string {
  const dated = isIsoDate(r.sentDate) ? ` dated ${date(r.sentDate)}` : "";
  const request = `manufacturing evidence request${dated}`;
  if (r.status === "sent" || r.status === "no_response") return `Following up on our unanswered ${request}.`;
  if (r.status === "refused") return `Following up on our unanswered ${request}. We have recorded that your firm declined to answer. Please reconsider, or send us the reason in writing.`;
  if (r.status === "claimed_confidential") return `Following up on our ${request}. You told us that the information is confidential. We offer standard mutual confidentiality (NDA) handling, so please name each item you claim and answer the rest.`;
  const answered = r.status === "replied" || DOMAINS.some(({ key }) => ["claimed_not_evidenced", "evidenced"].includes(r.entries[key].status));
  return answered ? `Thank you for your reply to our ${request}.` : `This follows our ${request}.`;
}

/**
 * A short email listing only what is still open. Reviewer notes and next actions
 * are internal, so they are never included. Null when nothing is open.
 */
export function followUpRequest(record: SupplierRecord, o: FollowUpOptions, today = isoDay()): string | null {
  const open = domainsFor(o.market).map((d) => ({ d, e: record.entries[d.key] })).filter(({ e }) => e.status !== "evidenced");
  if (open.length === 0) return null;
  const organization = oneLine(o.organization) || "[Organization name]";
  const unanswered = open.filter(({ e }) => e.status === "not_answered");
  const claimed = open.filter(({ e }) => e.status === "claimed_not_evidenced");
  const refused = open.filter(({ e }) => e.status === "refused");
  const confidential = open.filter(({ e }) => e.status === "claimed_confidential");
  let n = 0;
  return [
    `Subject: Follow-up: ${open.length === 1 ? "1 evidence item" : `${open.length} evidence items`} still open`,
    `To: ${oneLine(o.recipient ?? "") || oneLine(record.name) || "[Recipient name]"}`,
    `${followUpOpening(record)} ${open.length === 1 ? "One item is" : `${open.length} items are`} still open.`,
    unanswered.length > 0 && `Not yet answered:\n\n${unanswered.map(({ d }) => `${++n}. ${d.label}. ${d.ask}`).join("\n")}`,
    claimed.length > 0 &&
      `Answered, but we still need the evidence:\n\n${claimed
        .map(({ d, e }) => {
          const missing = missingEvidence(d, e, today);
          const reference = oneLine(stripInvisible(e.reference));
          const cited = reference ? ` You referred us to: ${reference}${isIsoDate(e.documentDate) ? `, dated ${date(e.documentDate)}` : ""}.` : "";
          const facts = d.points.filter((p) => missing.includes(p.label)).map((p) => p.label);
          return `${++n}. ${d.label}.${cited} Please send ${reference ? "a document" : "the dated document"} that states ${(facts.length > 0 ? facts : d.points.map((p) => p.label)).join("; ")}.`;
        })
        .join("\n")}`,
    refused.length > 0 && `You declined to answer. Please reconsider, or give the reason in writing:\n\n${refused.map(({ d }) => `${++n}. ${d.label}. ${d.ask}`).join("\n")}`,
    confidential.length > 0 &&
      `You claimed confidentiality. We offer standard mutual confidentiality (NDA) handling, so please send these under it, and name the exact part you claim:\n\n${confidential.map(({ d }) => `${++n}. ${d.label}. ${d.ask}`).join("\n")}`,
    `Please reply by ${date(o.replyBy)}. If you cannot supply an item, tell us when you can. This inquiry does not disrupt active clinical supply. Responses and non-responses are recorded in our P&T Committee and contract-renewal dossier.`,
    `${oneLine(o.contact) || "[Name, title, email]"}\n${organization}`,
  ].filter((s) => typeof s === "string").join("\n\n") + "\n";
}

/** How many of the five items are evidenced, over every supplier given. */
export const registerProgress = (records: SupplierRecord[]): { evidenced: number; total: number } => ({
  evidenced: records.reduce((n, r) => n + DOMAINS.filter((d) => r.entries[d.key].status === "evidenced").length, 0),
  total: records.length * DOMAINS.length,
});

/** Contract details from the hospital's list fill in only what nobody has recorded yet. */
export function recordFor(register: Register, key: string, name: string, contract: Partial<Pick<RequestDetails, "contractRef" | "contractExpiry">> = {}): SupplierRecord {
  const r = Object.hasOwn(register, key) ? register[key]! : blankRecord(key, name);
  return { ...r, contractRef: r.contractRef || (contract.contractRef ?? ""), contractExpiry: r.contractExpiry || (contract.contractExpiry ?? "") };
}
