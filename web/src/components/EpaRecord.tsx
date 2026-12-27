import { caveatText, dmrView, epaActions, epaPrograms, epaQuarters, exceedanceValues, naicsSectors } from "@/lib/epa";
import { date, number, plural, titleCase } from "@/lib/format";
import type { DmrExceedance, EpaEcho } from "@/lib/types";
import { Fact, Source } from "./ui";

function Results({ rows, caption, limit, more = 0 }: { rows: DmrExceedance[]; caption: string; limit: string; more?: number }) {
  if (rows.length === 0) return null;
  return (
    <div tabIndex={0} role="region" aria-label={caption} className="mt-4 overflow-x-auto">
      <table className="w-full min-w-[440px] text-sm">
        <caption className="pb-1 text-left text-[13px] font-medium">
          {caption}
          {more > 0 && <span className="font-normal text-ink-2">. {number(more)} more in the EPA report</span>}
        </caption>
        <thead className="border-y border-line text-left text-[13px] text-ink-2">
          <tr>
            <th className="py-1.5 pr-3 font-normal">Pollutant</th>
            <th className="py-1.5 pr-3 font-normal">Date</th>
            <th className="py-1.5 pr-3 text-right font-normal">Measured</th>
            <th className="py-1.5 text-right font-normal">{limit}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line align-top">
          {rows.map((x, i) => {
            const v = exceedanceValues(x);
            return (
              <tr key={x.npdes_violation_id ?? i}>
                <th scope="row" className="py-2 pr-3 text-left font-normal">
                  {x.parameter}
                  <span className="block text-[13px] text-ink-2">
                    {x.permit_id}
                    {x.outfall && `, outfall ${x.outfall}`}
                    {x.npdes_violation_id && (
                      <span className="block">
                        Violation ID <span className="font-mono text-xs">{x.npdes_violation_id}</span>
                      </span>
                    )}
                  </span>
                </th>
                <td className="py-2 pr-3 whitespace-nowrap">{date(x.monitoring_date)}</td>
                <td className="py-2 pr-3 text-right whitespace-nowrap">
                  <span className="font-medium">{v.measured}</span>
                  {v.over && <span className="block text-[13px] text-ink-2">{v.over}</span>}
                </td>
                <td className="py-2 text-right whitespace-nowrap">{v.limit}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Monitoring results a site filed under its discharge permits. The antibiotic note is part of the data, never optional. */
export function DmrBreakdown({ echo }: { echo: EpaEcho }) {
  const dmr = dmrView(echo);
  if (!dmr) return null;
  return (
    <div className="mt-4 border-t border-line pt-3">
      <h6 className="text-sm font-semibold">Discharge monitoring reports (NPDES)</h6>
      {dmr.permits.length > 0 && (
        <p className="mt-0.5 text-sm text-ink-2">
          {dmr.permits.length === 1 ? "Permit" : "Permits"} checked: <span className="font-mono text-[13px]">{dmr.permits.join(", ")}</span>
          {dmr.period && `, ${dmr.period}`}
          {dmr.findings && dmr.reviewed !== null && `. ${plural(dmr.reviewed, "report row")} reviewed`}.
        </p>
      )}
      {dmr.unchecked && <p className="mt-1 text-sm">{dmr.unchecked}</p>}
      {dmr.findings && (
        <dl className="mt-2 divide-y divide-line border-y border-line text-sm">
          {dmr.findings.map((f) => (
            <div key={f.key} className="grid gap-x-4 py-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
              <dt>
                {f.label}
                <span className="block text-[13px] text-ink-2">{f.meaning}</span>
              </dt>
              <dd className={f.count === 0 ? "text-ink-2" : `font-medium ${f.key === "numeric" ? "text-rose-800" : ""}`}>{f.text}</dd>
            </div>
          ))}
        </dl>
      )}
      <Results rows={dmr.exceedances} caption="Numeric limit exceedances (E90)" limit="Limit" more={dmr.unlisted} />
      <Results rows={dmr.actionLevels} caption="Action-level results (ALR), not enforceable" limit="Action level" />
      <p className="mt-3 rounded-card border border-line bg-canvas p-3 text-sm font-medium">{dmr.note}</p>
      {echo.dmr_summary?.retrieved_at && <p className="mt-1 text-[13px] text-ink-2">Monitoring data retrieved {date(echo.dmr_summary.retrieved_at)}.</p>}
    </div>
  );
}

/** What EPA holds on one US site, split by program. Fields the data lacks are left out, not shown as zero. */
export function EpaRecord({ echo, flagged, siteFlagged = flagged, checked, title = "US EPA record" }: {
  echo: EpaEcho;
  flagged: boolean;
  /** The site meets our threshold. It can, while the product carries no flag because its tie to the site is unconfirmed. */
  siteFlagged?: boolean;
  /** ISO date the record was retrieved. */
  checked?: string;
  title?: string;
}) {
  const programs = epaPrograms(echo);
  const quarters = epaQuarters(echo);
  const actions = epaActions(echo);
  const sectors = naicsSectors(echo);
  const caveat = caveatText(echo);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <h5 className="text-sm font-semibold">{title}</h5>
        {echo.significant_noncompliance === true && (
          <span className="rounded-card border border-rose-200 bg-rose-50 px-1.5 text-xs leading-5 font-medium text-rose-800">
            Significant noncompliance (SNC)
          </span>
        )}
      </div>
      <dl className="mt-1">
        <Fact term="EPA findings">
          {programs.length > 0 && <span className="font-medium">{programs.join(", ")}</span>}
          {programs.length === 0 && (flagged ? "Flagged, but the data does not name the program. See the full report" : "None")}
          {!flagged && programs.length > 0 && (
            <span className="block text-[13px] text-ink-2">
              {siteFlagged ? "The site meets our threshold for a compliance flag. This product does not carry it, because its link to the site is unconfirmed." : "Below our threshold for a compliance flag."}
            </span>
          )}
        </Fact>
        {quarters && <Fact term="Noncompliance">{quarters}</Fact>}
        {actions && <Fact term="Formal actions">{actions}</Fact>}
        {/* Beside the counts, because it can change what they mean: one case filed twice, or a neighbour on the same campus. */}
        {caveat && (
          <Fact term="Read with care">
            <span className="font-medium">{caveat}</span>
          </Fact>
        )}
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
      <DmrBreakdown echo={echo} />
    </div>
  );
}
