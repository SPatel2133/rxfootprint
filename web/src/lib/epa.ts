import { date, number, plural, usd } from "./format";
import type { DmrExceedance, DmrSummary, EpaEcho } from "./types";

const PROGRAMS: [RegExp, string][] = [
  [/\bCWA\b|clean water|NPDES/i, "Clean Water Act (CWA)"],
  [/\bRCRA\b|hazardous waste|resource conservation/i, "Hazardous Waste (RCRA)"],
  [/\bCAA\b|clean air/i, "Clean Air Act (CAA)"],
  [/\bSDWA\b|drinking water/i, "Safe Drinking Water Act (SDWA)"],
];

const programLabel = (raw: string): string => PROGRAMS.find(([pattern]) => pattern.test(raw))?.[1] ?? raw.trim();

/**
 * Programs with any finding on record, which is wider than our compliance flag:
 * one quarter is enough. An older build has no program list, so only the quarter
 * counts can name one. A formal action or a facility-wide significant
 * noncompliance flag alone does not say which program it came from.
 */
export function epaPrograms(e: EpaEcho): string[] {
  const listed = e.programs_flagged ?? [
    ...((e.cwa_qtrs_in_nc ?? 0) > 0 ? ["CWA"] : []),
    ...((e.rcra_qtrs_in_nc ?? 0) > 0 ? ["RCRA"] : []),
  ];
  return [...new Set(listed.map(programLabel).filter(Boolean))];
}

const SECTORS: Record<string, string> = {
  "325411": "API / Botanical",
  "325412": "Pharmaceutical Preparation",
  "325413": "In-Vitro Diagnostics",
  "325414": "Biological Products",
};

export const naicsLabel = (code: string): string => (SECTORS[code] ? `${code} ${SECTORS[code]}` : `NAICS ${code}`);

/** Pharmaceutical codes first. Sites often list warehouses and labs too. */
export function naicsSectors(e: EpaEcho): string[] {
  const codes = [...new Set((e.naics_codes ?? []).map((c) => c.trim()).filter(Boolean))];
  return codes.sort((a, b) => Number(b in SECTORS) - Number(a in SECTORS) || a.localeCompare(b)).map(naicsLabel);
}

/** Quarters are kept per program: the same quarter can count in both, so they are never added. */
export function epaQuarters(e: EpaEcho, min = 0): string | null {
  const known = [
    e.cwa_qtrs_in_nc != null && e.cwa_qtrs_in_nc >= min && `${plural(e.cwa_qtrs_in_nc, "quarter")} (CWA)`,
    e.rcra_qtrs_in_nc != null && e.rcra_qtrs_in_nc >= min && `${plural(e.rcra_qtrs_in_nc, "quarter")} (RCRA)`,
  ].filter(Boolean);
  return known.join(", ") || null;
}

export function epaActions(e: EpaEcho): string | null {
  if (e.formal_actions_5yr == null) return null;
  const penalties = (e.penalties_5yr_usd ?? 0) > 0 ? `, ${usd(e.penalties_5yr_usd!)} in penalties` : "";
  return `${number(e.formal_actions_5yr)} in the past five years${penalties}`;
}

const PROGRAMS_ONLY = /\s*These program records do not measure antibiotic discharge\.\s*$/;

/** What to know before using the counts. The closing sentence is dropped, because the page and the letters always say it themselves. */
export const caveatText = (e: EpaEcho): string | null => e.epa_caveat_note?.replace(PROGRAMS_ONLY, "").trim() || null;

/** The part about the counts, for a letter: how the record was matched stays on the page. */
export const countCaveat = (e: EpaEcho): string | null =>
  caveatText(e)?.replace(/EPA's display name is ".*?"\. The record that names this company is .*?\("[^"]*"\)\.\s*/, "").replace(/FDA lists other addresses under this FEI .*? made a product\.\s*/, "").trim() || null;

/** One line for a memo: program, then what put it there. */
export function epaSummary(e: EpaEcho): string {
  const quarters = epaQuarters(e, 1);
  return [
    epaPrograms(e).join(" and ") || "program not recorded",
    quarters && `${quarters} in noncompliance`,
    (e.formal_actions_5yr ?? 0) > 0 && `${plural(e.formal_actions_5yr!, "formal action")} in five years`,
    e.significant_noncompliance === true && "significant noncompliance",
  ].filter(Boolean).join("; ");
}

/** What the record lists, as the object of a sentence: "9 quarters (CWA) in noncompliance and 1 formal action in five years". */
export function epaEntries(e: EpaEcho): string {
  const quarters = epaQuarters(e, 1);
  const found = [
    quarters && `${quarters} in noncompliance`,
    (e.formal_actions_5yr ?? 0) > 0 && `${plural(e.formal_actions_5yr!, "formal action")} in five years`,
    e.significant_noncompliance === true && "current significant noncompliance",
  ].filter((t): t is string => typeof t === "string");
  return found.length > 0 ? found.join(" and ") : `entries under ${epaPrograms(e).join(" and ") || "a program the data does not name"}`;
}

const ANTIBIOTICS_UNKNOWN = "Antibiotic effluent compliance remains unknown.";
export const ANTIBIOTIC_MONITORING_NOTE = `Reviewed EPA NPDES parameters did not include antibiotic concentrations. ${ANTIBIOTICS_UNKNOWN}`;

export interface DmrFinding {
  key: "numeric" | "overdue" | "action_level";
  label: string;
  meaning: string;
  count: number;
  text: string;
}

export interface DmrView {
  permits: string[];
  /** Null when EPA returned no permit or no report rows, so nothing could be checked. */
  findings: DmrFinding[] | null;
  /** Why findings is null, for the reader. */
  unchecked: string | null;
  exceedances: DmrExceedance[];
  actionLevels: DmrExceedance[];
  /** "Oct 1, 2023 to Dec 18, 2026", when every permit was searched over the same dates. */
  period: string | null;
  /** Exceedances counted but not itemized in the data. */
  unlisted: number;
  reviewed: number | null;
  /** Must appear wherever any of the above does. */
  note: string;
}

/** An empty search is not a clean record, so it never reaches the reader as a zero. */
const checkable = (d: DmrSummary) =>
  d.permits_checked.length > 0 && (d.dmr_rows_reviewed !== 0 || d.numeric_exceedances + d.overdue_report_violations + d.action_level_results > 0);

function searchPeriod(d: DmrSummary): string | null {
  const windows = new Set(Object.values(d.reporting_windows ?? {}).map((w) => w.map((day) => date(day.replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, "$3-$1-$2"))).join(" to ")));
  return windows.size === 1 ? [...windows][0]! : null;
}

/**
 * Discharge monitoring results, with the three kinds of finding kept apart: only
 * a numeric exceedance is a measured breach of an enforceable limit. A zero is
 * worded as "none in the rows reviewed", because it says nothing about antibiotics.
 */
export function dmrView(e: EpaEcho): DmrView | null {
  const d = e.dmr_summary;
  if (!d) return null;
  const count = (n: number, one: string, many?: string) => (n > 0 ? plural(n, one, many) : "None in the reports reviewed");
  const exceedances = d.top_numeric_exceedances ?? [];
  return {
    permits: d.permits_checked,
    period: searchPeriod(d),
    actionLevels: d.action_level_details ?? [],
    unchecked: checkable(d)
      ? null
      : d.permits_checked.length === 0
        ? "No NPDES permit was found for this facility, so there were no reports to check. A site that sends wastewater to a municipal plant may hold none."
        : "EPA returned no monitoring reports under this site’s permits, so discharge against permit limits is unknown. Some permits, such as general stormwater permits, may not require reports.",
    findings: !checkable(d)
        ? null
        : [
            {
              key: "numeric", label: "Numeric limit exceedances (E90)", count: d.numeric_exceedances,
              text: count(d.numeric_exceedances, "exceedance"), meaning: "A measured value over an enforceable permit limit.",
            },
            {
              key: "overdue", label: "Overdue monitoring reports", count: d.overdue_report_violations,
              text: count(d.overdue_report_violations, "violation"), meaning: "A report was late or missing. This is not a measured exceedance.",
            },
            {
              key: "action_level", label: "Action-level results (ALR)", count: d.action_level_results,
              text: count(d.action_level_results, "result"), meaning: "Over an action level, which is not an enforceable limit. Not an enforcement finding.",
            },
          ],
    exceedances,
    unlisted: Math.max(0, d.numeric_exceedances - exceedances.length),
    reviewed: d.dmr_rows_reviewed ?? null,
    note: d.antibiotic_monitoring_note?.trim() || ((d.antibiotic_parameters_monitored ?? 0) > 0 ? ANTIBIOTICS_UNKNOWN : ANTIBIOTIC_MONITORING_NOTE),
  };
}

const quantity = (n: number | null, unit?: string | null) => (n == null ? "not recorded" : `${number(n)}${unit ? ` ${unit}` : ""}`);

/** "32.8 mg/L" against "10 mg/L", with the excess where EPA gives one. */
export const exceedanceValues = (x: DmrExceedance) => ({
  measured: quantity(x.measured_value, x.unit),
  limit: quantity(x.limit_value, x.unit),
  over: x.exceedance_pct == null ? null : `${number(Math.round(x.exceedance_pct))}% over`,
});

/** One result as a sentence fragment, for letters. */
export function exceedanceLine(x: DmrExceedance): string {
  const v = exceedanceValues(x);
  return [
    `${x.parameter}, ${date(x.monitoring_date)}: measured ${v.measured} against ${x.violation_code ? "a limit" : "an action level"} of ${v.limit}${v.over ? ` (${v.over})` : ""}`,
    `permit ${x.permit_id}${x.outfall ? `, outfall ${x.outfall}` : ""}`,
    x.npdes_violation_id && `NPDES violation ID ${x.npdes_violation_id}`,
  ].filter(Boolean).join("; ");
}

/** The three counts in one line, for letters and memos. Null when there was nothing to check. */
export function dmrCounts(e: EpaEcho): string | null {
  const d = e.dmr_summary;
  if (!d || !checkable(d)) return null;
  const found = [
    d.numeric_exceedances > 0 && plural(d.numeric_exceedances, "numeric limit exceedance (E90)", "numeric limit exceedances (E90)"),
    d.overdue_report_violations > 0 && plural(d.overdue_report_violations, "overdue monitoring report violation"),
    d.action_level_results > 0 && plural(d.action_level_results, "non-enforcement action-level result (ALR)", "non-enforcement action-level results (ALR)"),
  ].filter(Boolean);
  return found.join(", ") || "no exceedance, overdue report or action-level result in the reports reviewed";
}
