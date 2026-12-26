import { Scale } from "lucide-react";
import { date } from "@/lib/format";
import { DESTINATION_LABEL, ORDER_CAVEAT, orderDate, orderType, penaltyText } from "@/lib/orders";
import type { Factory } from "@/lib/types";
import { Fact, Source } from "./ui";

/** Orders from India's National Green Tribunal and state pollution boards at one site, with what became of each. */
export function RegulatoryOrders({ factory, title = "Indian regulator’s orders" }: { factory: Factory | null | undefined; title?: string }) {
  const orders = factory?.regulatory_orders ?? [];
  if (orders.length === 0) return null;
  return (
    <section aria-label={title}>
      <h5 className="flex items-center gap-1.5 text-sm font-semibold">
        <Scale className="size-4 shrink-0" aria-hidden="true" />
        {title}
      </h5>
      <p className="mt-1 text-sm font-medium">{ORDER_CAVEAT}</p>
      <ul className="mt-2 space-y-4">
        {orders.map((o) => {
          const penalty = penaltyText(o);
          return (
            <li key={`${o.case_id}-${o.order_date}`} className="text-sm">
              <p className="font-medium">
                {o.case_id}, {o.authority}
              </p>
              <p className="mt-0.5 text-ink-2">{o.finding_summary}</p>
              <dl className="mt-1">
                <Fact term="Order">{[orderType(o), orderDate(o)].filter(Boolean).join(", ")}</Fact>
                <Fact term="Status">{o.status || "Not recorded"}</Fact>
                <Fact term="Appeal">{o.appeal_status || "Not recorded"}</Fact>
                {penalty && <Fact term="Penalty">{penalty}</Fact>}
                {o.match_basis && <Fact term="Matched by">{o.match_basis}</Fact>}
                <Fact term="Source">
                  <Source href={o.source_url}>Order document</Source>
                  {o.last_checked && <span className="text-ink-2">, checked {date(o.last_checked)}</span>}
                  {o.document_sha256 && <span className="mt-0.5 block font-mono text-xs break-all text-ink-2">SHA-256 {o.document_sha256}</span>}
                </Fact>
              </dl>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Where the site's wastewater goes, where a source says so. */
export function WastewaterDestination({ factory }: { factory: Factory | null | undefined }) {
  const w = factory?.wastewater_destination;
  if (!w) return null;
  return (
    <Fact term="Wastewater goes to">
      <span className="font-medium">{w.facility_name ?? DESTINATION_LABEL[w.type] ?? DESTINATION_LABEL.unknown}</span>
      {w.facility_name && w.type === "shared_cetp" && <span className="text-ink-2">, a shared effluent treatment plant (CETP)</span>}
      {w.facility_name && w.type === "industrial_park_wwtp" && <span className="text-ink-2">, an industrial park or municipal wastewater plant</span>}
      <span className="mt-0.5 block text-[13px] text-ink-2">
        {w.source_note}
        {(w.type === "shared_cetp" || w.type === "industrial_park_wwtp") && " A shared plant mixes water from many factories, so a result there cannot be assigned to this one."}
      </span>
      {w.source_url && (
        <span className="mt-0.5 block">
          <Source href={w.source_url}>{w.source_name ?? "Source document"}</Source>
          {w.retrieved_at && <span className="text-ink-2">, checked {date(w.retrieved_at)}</span>}
        </span>
      )}
    </Fact>
  );
}
