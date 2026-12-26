import { isFdaOnly, type Mode } from "./buildMode";
import type { Meta } from "./types";

export interface LicenseTerms {
  id: string;
  source: string;
  /** The licence in a few words. */
  license: string;
  /** The terms in full: the build's own text where it has one that names the licence. */
  terms: string;
  url: string;
}

interface Known extends LicenseTerms {
  /** Names this source goes by in meta.data_licensing. */
  keys: string[];
  /** What the build's text must say to replace ours. An older build only says "respect each source's terms". */
  names: RegExp;
  /** Loaded by an FDA-only build too. */
  fdaOnly?: true;
}

const KNOWN: Known[] = [
  {
    id: "fda_epa", keys: ["fda_epa", "government"], names: /public domain/i, fdaOnly: true, source: "FDA, DailyMed, EPA and CMS", license: "Generally US public domain",
    terms: "US government data, generally in the public domain. Label text written by manufacturers may carry separate rights.", url: "https://www.usa.gov/government-works",
  },
  {
    id: "propublica", keys: ["propublica"], names: /CC BY-NC 4\.0/i, source: "ProPublica Rx Inspector", license: "CC BY-NC 4.0",
    terms: "Noncommercial use with attribution to ProPublica.", url: "https://creativecommons.org/licenses/by-nc/4.0/",
  },
  {
    id: "who", keys: ["who"], names: /CC BY-NC-SA 3\.0 IGO/i, source: "World Health Organization", license: "CC BY-NC-SA 3.0 IGO",
    terms: "WHO’s 2024 guidance, including its PNEC table: CC BY-NC-SA 3.0 IGO. Noncommercial use, with attribution, and adaptations under the same licence. WHO did not review or endorse this dataset.",
    url: "https://creativecommons.org/licenses/by-nc-sa/3.0/igo/",
  },
  {
    id: "amria", keys: ["amria"], names: /all rights reserved/i, source: "AMR Industry Alliance (AMRIA)", license: "All rights reserved",
    terms: "AMRIA’s PNEC table: all rights reserved. Referenced here for noncommercial research, with a link. Redistribution needs AMRIA’s permission.", url: "https://www.amrindustryalliance.org/",
  },
  {
    id: "bsi", keys: ["bsi"], names: /rights reserved/i, source: "BSI product directory", license: "Rights reserved by BSI",
    terms: "Facts on a reviewed set of certificates, each linked to BSI. The directory itself is not redistributed and stays under BSI’s own terms.", url: "https://www.bsigroup.com/",
  },
  {
    id: "atmf", keys: ["atmf", "access_to_medicine", "access_to_medicine_foundation", "amr_benchmark"], names: /foundation/i, source: "Access to Medicine Foundation", license: "The Foundation’s own terms",
    terms: "AMR Benchmark: short factual summaries with links to each report card. The reports stay under the Foundation’s own terms.", url: "https://accesstomedicinefoundation.org/",
  },
  {
    id: "indian_orders", keys: ["indian_orders"], names: /./, source: "Indian tribunal and pollution board orders", license: "Public records, linked",
    terms: "Facts summarized from public filings. The documents are linked, not redistributed.", url: "https://www.greentribunal.gov.in/",
  },
  {
    id: "health_canada_dpd", keys: ["health_canada_dpd", "canada"], names: /open government/i, source: "Health Canada, Drug Product Database", license: "Open Government Licence – Canada",
    terms: "Contains information licensed under the Open Government Licence – Canada.", url: "https://open.canada.ca/en/open-government-licence-canada",
  },
  {
    id: "health_canada_critical_list", keys: ["health_canada_critical_list", "canada_web"], names: /canada\.ca/i, source: "Health Canada, Critical and Vulnerable Drug List", license: "Canada.ca terms, noncommercial",
    terms: "A web page, not open data. Canada.ca terms allow noncommercial reproduction with attribution. Commercial use needs permission. The Open Government Licence does not cover it.",
    url: "https://www.canada.ca/en/transparency/terms.html",
  },
];

/** One row per source, under the terms the build states. A source this list does not know is still shown, word for word. */
export function licenseTerms(licensing: Meta["data_licensing"], mode?: Mode): LicenseTerms[] {
  const given = licensing ?? {};
  const known = KNOWN.filter((k) => !isFdaOnly(mode) || k.fdaOnly || k.keys.some((key) => given[key])).map(({ keys, names, fdaOnly: _, ...k }): LicenseTerms => {
    const text = keys.map((key) => given[key]?.trim()).find(Boolean);
    return { ...k, terms: text && names.test(text) ? text : k.terms };
  });
  const listed = new Set(KNOWN.flatMap((k) => k.keys));
  const others = Object.entries(given).filter(([key, terms]) => !listed.has(key) && terms.trim());
  return [...known, ...others.map(([key, terms]) => ({ id: key, source: key.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase()), license: "See terms", terms, url: "" }))];
}
