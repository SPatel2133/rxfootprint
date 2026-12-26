import { hasOrders } from "./alternatives";
import { date, number } from "./format";
import { isLabelTextLink } from "./tiers";
import type { Factory, FactoryLink, FactoryMap, RegulatoryOrder } from "./types";

/**
 * Orders from India's National Green Tribunal (NGT) and state pollution boards.
 * They concern permits and consents. None of them measures an antibiotic, so
 * every place that shows one also shows this sentence.
 */
export const ORDER_CAVEAT = "Permit/consent breach — not an antibiotic effluent measurement";

const sentence = (text: string) => text.trim().replace(/\.?$/, ".");

/** "environmental_compensation" as a reader would say it. */
export const orderType = (o: RegulatoryOrder): string => o.order_type.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());

export const orderDate = (o: RegulatoryOrder): string => (o.order_date ? date(o.order_date) : "date not recorded");

export const penaltyText = (o: RegulatoryOrder): string | null =>
  o.penalty_inr_lakh == null ? null : `₹${number(o.penalty_inr_lakh)} lakh (₹${number(Math.round(o.penalty_inr_lakh * 100_000))})`;

/** "Not recorded" says that we do not know, and never that there was no appeal. */
export const statusText = (o: RegulatoryOrder): string => `Status: ${sentence(o.status || "not recorded")} Appeal: ${sentence(o.appeal_status || "not recorded")}`;

const heading = (o: RegulatoryOrder) => `${o.case_id}, ${o.authority}, ${orderDate(o)}.`;

/** The whole record on one line, for the report and the product schedule. */
export const orderText = (o: RegulatoryOrder): string => `${heading(o)} ${sentence(o.finding_summary)} ${statusText(o)} ${ORDER_CAVEAT}. ${o.source_url}`;

/** The same without the caveat and link, which a letter gives once for the group. Nothing is shortened: a later sentence can be the one that clears the site. */
export const orderSummary = (o: RegulatoryOrder): string => `${heading(o)} ${sentence(o.finding_summary)} ${statusText(o)}`;

export const DESTINATION_LABEL = { shared_cetp: "Shared effluent treatment plant (CETP)", industrial_park_wwtp: "Industrial park wastewater plant", on_site: "Treated on site", unknown: "Not known" } as const;

export function destinationText(f: Factory | null | undefined): string | null {
  const w = f?.wastewater_destination;
  if (!w) return null;
  return [DESTINATION_LABEL[w.type] ?? DESTINATION_LABEL.unknown, w.facility_name].filter(Boolean).join(": ");
}

/** An order is never passed on to a product whose only tie to the site is an unconfirmed address or text on a label. */
export const orderedSites = (links: FactoryLink[], factories: FactoryMap | null): FactoryLink[] => links.filter((f) => !f.unconfirmed_address_match && !isLabelTextLink(f) && hasOrders(factories?.[f.fei]));
