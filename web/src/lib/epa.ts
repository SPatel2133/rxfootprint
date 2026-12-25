import { number, plural, usd } from "./format";
import type { EpaEcho } from "./types";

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
