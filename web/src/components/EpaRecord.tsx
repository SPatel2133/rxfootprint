import { epaActions, epaPrograms, epaQuarters, naicsSectors } from "@/lib/epa";
import { date, titleCase } from "@/lib/format";
import type { EpaEcho } from "@/lib/types";
import { Fact, Source } from "./ui";

/** What EPA holds on one US site, split by program. Fields the data lacks are left out, not shown as zero. */
export function EpaRecord({ echo, flagged, checked, title = "US EPA record" }: {
  echo: EpaEcho;
  flagged: boolean;
  /** ISO date the record was retrieved. */
  checked?: string;
  title?: string;
}) {
  const programs = epaPrograms(echo);
  const quarters = epaQuarters(echo);
  const actions = epaActions(echo);
  const sectors = naicsSectors(echo);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <h5 className="text-sm font-semibold">{title}</h5>
        {echo.significant_noncompliance === true && (
          <span className="rounded border border-rose-200 bg-rose-50 px-1.5 text-xs leading-5 font-medium text-rose-800">
            Significant noncompliance (SNC)
          </span>
        )}
      </div>
      <dl className="mt-1">
        <Fact term="EPA findings">
          {programs.length > 0 && <span className="font-medium">{programs.join(", ")}</span>}
          {programs.length === 0 && (flagged ? "Flagged, but the data does not name the program. See the full report" : "None")}
          {!flagged && programs.length > 0 && <span className="block text-[13px] text-ink-2">Below our threshold for a compliance flag.</span>}
        </Fact>
        {quarters && <Fact term="Noncompliance">{quarters}</Fact>}
        {actions && <Fact term="Formal actions">{actions}</Fact>}
        {sectors.length > 0 && (
          <Fact term="NAICS sector">
            {sectors.join(", ")}
            <span className="block text-[13px] text-ink-2">Describes the facility, not its role for this NDC.</span>
          </Fact>
        )}
        <Fact term="EPA name">{titleCase(echo.fac_name)}</Fact>
      </dl>
      <p className="mt-1 text-sm">
        <Source href={echo.source_url}>EPA ECHO Detailed Facility Report</Source>
        {checked && <span className="text-ink-2">, checked {date(checked)}</span>}
      </p>
      <p className="mt-1 text-[13px] text-ink-2">These program records do not measure antibiotic discharge.</p>
    </div>
  );
}
