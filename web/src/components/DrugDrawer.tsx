"use client";

import { ArrowRight, ChevronDown, Flag, Scale, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { applicationText, DOCUMENTATION_NOTE, findAlternatives, OPTIONS_NOT_COMPARED, supplyStatus, type Alternative } from "@/lib/alternatives";
import { drugBrandHint, ownBrandName, RELATED_NAME_NOTE, relatedBrands, routeText } from "@/lib/brands";
import { displayStrength } from "@/lib/brandTerms";
import { cabinetPath, drugTweetText, MAX_CABINET_ITEMS, parseCabinetParam, storeCabinet, storedCabinet, withProduct } from "@/lib/cabinet";
import { isFdaOnly, type Mode } from "@/lib/buildMode";
import { communitiesByFei, EVIDENCE_KIND_LABEL, isPlaceStudy } from "@/lib/communities";
import { dataOf, useDataset } from "@/lib/data";
import {
  certificatesFor, certificatesOf, evidenceMatrix, evidenceVerdict, expiryAsOf, isFlagged, linkCaveat, operationsOf, plainAnswer, SAFETY_LINE, siteExpiryWarnings, siteRole, type SiteRole,
} from "@/lib/evidence";
import { date, number, place, plural, siteName, titleCase, usd } from "@/lib/format";
import { indexesFor } from "@/lib/indexes";
import { companyCertificates } from "@/lib/leaderboard";
import { orderedSites } from "@/lib/orders";
import { renderDrugCard } from "@/lib/shareCard";
import { apiDeclarations, declaredOnLabel, splFor } from "@/lib/spl";
import {
  CERTIFIED_ELSEWHERE, GAP_MEANING, holdsBsiCertificate, isLabelTextLink, LABEL_TEXT_MEANING, LABEL_TEXT_TAG, outsideBsiScope, PARENT_ONLY_TAG, parentOnlyText, siteTierMeaning,
} from "@/lib/tiers";
import { useDrawerFocus } from "@/lib/useDrawerFocus";
import type { Community, Company, Drug, Factory, FactoryLink, FactoryMap, Source as DataSource, SplMap } from "@/lib/types";
import { DrugMiniMap } from "./DrugMiniMap";
import { EverydayContextPanel } from "./EverydayContextPanel";
import { CertificateScope, ChangeChecks, EvidenceMatrix, ExpiryBadge, ExpiryNotice, MixedNotice, OverlapNote, PnecTargets, SharedApplicationBadge, SupplySafeguard } from "./Evidence";
import { EpaRecord } from "./EpaRecord";
import { EVERYDAY_OVERSIGHT_NOTE } from "@/lib/everydayContext";
import { LabelDeclarations, LabelProse, LotNote } from "./LabelDeclarations";
import { RegulatoryOrders, WastewaterDestination } from "./Orders";
import { CopyLink, PostToX, SaveCard, ShareCard } from "./ShareControls";
import { MapLink } from "./SiteLink";
import { AndaLead, EprtrArchive, TriRecord } from "./SiteRecords";
import { Term } from "./Term";
import { CLINICAL_NOTE, Fact, LevelTag, LoadError, RecordStatusBadge, ScopeNote, Skeleton, Source, TierBadge } from "./ui";

const LINKAGE: Record<string, string> = {
  SPL_DUNS_FEI:
    "The drug's FDA label lists the establishment by its DUNS number, and that number maps to this FDA facility ID.",
  DAILYMED_SPL:
    "The drug's current DailyMed SPL label declares this establishment by DUNS number for this NDC, mapped to its FDA facility ID.",
  DAILYMED_SPL_SOURCE:
    "This label names the product it was repacked from. That source product's label declares this establishment by DUNS number, mapped to its FDA facility ID.",
  DAILYMED_SPL_SOURCE_2HOP:
    "This label names a source product, and that product's label names a source of its own. The label at the end of that chain declares this establishment by DUNS number, mapped to its FDA facility ID.",
  SPL_PROSE_UNIQUE_FEI:
    "A label prints this maker's name and place as text. They match one FDA-registered facility, and no establishment ID confirms it.",
  ADDRESS_MATCH:
    "The maker's name and address on the FDA label were matched to a registered facility. This is less certain than an ID match.",
  WHO_PQP: "Matched through the WHO Prequalification listing.",
  EPA_ADDRESS_MATCH: "Matched to an EPA facility record by address.",
};

/** What the record says this site did for this product. It reads the same declarations as the matrix above it. */
export function RoleText({ role, labelState, labelRead = true, labelNamesOthers, apiKnown, fdaOnly }: {
  role: SiteRole;
  labelState: "loading" | "error" | "ready";
  /** We hold the product's own label. */
  labelRead?: boolean;
  /** The label declares operations for this product, all at other facilities. */
  labelNamesOthers: boolean;
  /** Some record names who made the active ingredient. */
  apiKnown: boolean;
  fdaOnly: boolean;
}) {
  const history = `as declared in ${fdaOnly ? "DailyMed label data" : "historical FDA label data"}`;
  if (role.operations.length > 0) {
    const makes = [role.makesApi && "active ingredient (API) maker", role.makesFdf && "finished-dose manufacturer"].filter(Boolean).join(" and ");
    return (
      <>
        <span className="font-medium first-letter:uppercase inline-block">{makes || "no manufacture declared here"}.</span>{" "}
        {role.basis === "label" ? "The current FDA label declares" : "The label of the source product declares"} this FEI for{" "}
        <span className="font-mono text-xs">{role.operations.join(", ")}</span>.
        {role.makesApi && !role.operations.includes("API MANUFACTURE") && ` It is also the API maker ${history}.`}
        {!apiKnown && " The site that made the active ingredient is unresolved."}
      </>
    );
  }
  if (role.basis === "history") {
    return (
      <>
        <span className="font-medium">Active ingredient (API) maker,</span> {history}.
        {labelState === "ready" && !labelRead && " We hold no current label for this product, so we could not confirm it."}
      </>
    );
  }
  if (labelState === "loading") return <>Checking the FDA label…</>;
  return (
    <>
      <span className="font-medium">Not specified.</span>{" "}
      {labelState === "error"
        ? "The label declarations did not load, so they were not checked."
        : labelNamesOthers
          ? "The current label declares other facilities for this product, not this one. Only a historical record links it."
          : "This record links the site to the product but not to an operation."}
      {!apiKnown && " The site that made the active ingredient is unresolved."}
    </>
  );
}

/** Has a point on the factory map. */
const isPlaced = (f: Factory | undefined): boolean => f?.lat != null && f.geo_precision !== undefined && f.geo_precision !== "unlocated";

const WARNING = "inline-flex items-center gap-1.5 rounded-card border px-2 py-0.5 text-[13px] leading-5 font-medium";

/** What a reader must see before opening a site: findings on record, and the limits of its certificates. */
function SiteWarnings({ drug, link, factory, outsideScope, asOf }: { drug?: Drug; link: FactoryLink; factory: Factory | null; outsideScope: boolean; asOf: string }) {
  // orderedSites leaves out a site tied to the product only by an unconfirmed address.
  const orders = orderedSites([link], factory && { [link.fei]: factory }).length > 0 ? (factory?.regulatory_orders?.length ?? 0) : 0;
  const certificates = drug ? certificatesFor(drug, factory) : null;
  const otherDrugs = certificates ? certificates.naming.length === 0 && certificates.other.length > 0 : outsideScope && link.tier === "bsi_certified";
  const items = [
    isFlagged(link) && link.tier !== "epa_flagged" && (
      <span key="epa" className={`${WARNING} border-rose-200 bg-rose-50 text-rose-800`}>
        <Flag className="size-3.5 shrink-0" aria-hidden="true" /> EPA compliance flag
      </span>
    ),
    orders > 0 && (
      <span key="orders" className={`${WARNING} border-rose-200 bg-rose-50 text-rose-800`}>
        <Scale className="size-3.5 shrink-0" aria-hidden="true" /> {plural(orders, "Indian regulator’s order", "Indian regulators’ orders")}
      </span>
    ),
    ...siteExpiryWarnings(link, factory, asOf).map((w) => <ExpiryBadge key={w.certificate.number} status={w.status} label={w.label} />),
    otherDrugs && (
      <span key="scope" className={`${WARNING} border-amber-300 bg-amber-50 text-amber-950`}>
        Certificate names other drugs
      </span>
    ),
    link.unconfirmed_address_match && (
      <span key="address" className={`${WARNING} border-amber-300 bg-amber-50 text-amber-950`}>
        Unconfirmed address match
      </span>
    ),
    isLabelTextLink(link) && (
      <span key="text" className={`${WARNING} border-amber-300 bg-amber-50 text-amber-950`}>
        {LABEL_TEXT_TAG}
      </span>
    ),
  ].filter(Boolean);
  return items.length > 0 && <span className="mt-2 flex flex-wrap gap-1.5">{items}</span>;
}

/** Exported for tests, which check that a certified site is never told it holds no certificate. */
export function SitePanel({
  drug,
  link,
  factory: site,
  loading,
  source,
  outsideScope,
  role,
  startOpen = false,
  asOf,
  company,
  buildMode,
  communities = [],
}: {
  /** Sorts the site's certificates into those that name this product's drug and the rest. */
  drug?: Drug;
  /** The company behind the site, where we reviewed one. */
  company: Company | null;
  buildMode: Mode;
  /** Records of places that list this site. */
  communities?: Community[];
  /** ISO date that certificate expiry is judged on. */
  asOf: string;
  /** The finished sentence about what the site did. */
  role: React.ReactNode;
  startOpen?: boolean;
  outsideScope: boolean;
  link: FactoryLink;
  factory: Factory | null;
  loading: boolean;
  source: DataSource | undefined;
}) {
  // A label-text link shows where the site is and nothing else. Its records would read as facts about this product.
  const textLink = isLabelTextLink(link);
  const factory = textLink ? null : site;
  const echo = factory?.epa_echo;
  // The EPA entry gets its own block below, split by program.
  const epaEvidence = echo && factory.evidence.find((e) => e.source_url === echo.source_url);
  const evidence = factory?.evidence.filter((e) => e !== epaEvidence) ?? [];
  const operations = operationsOf(link, factory);
  const fdaOnly = isFdaOnly(buildMode);
  const isAntibiotic = drug ? drug.is_antibiotic : true;
  const certificates = isAntibiotic ? certificatesOf(factory).length : 0;
  const held = isAntibiotic && certificates === 0 ? companyCertificates(company) : null;
  const orders = factory?.regulatory_orders?.length ?? 0;
  // An unconfirmed link ties no place to the product.
  const places = textLink || link.unconfirmed_address_match ? [] : communities.filter((c) => isPlaceStudy(c) && c.id !== link.hotspot_id);
  const [open, setOpen] = useState(startOpen);
  const id = `site-${link.fei}`;
  const summary = [certificates > 0 && plural(certificates, "BSI certificate"), link.hotspot_id && "Study region", factory?.tri_2025 && "EPA TRI 2025", factory?.eprtr_archive && "EU register archive"].filter((t): t is string => typeof t === "string");
  return (
    <li className="card">
      <h4>
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="block w-full rounded-card p-4 text-left font-normal hover:bg-canvas focus-visible:-outline-offset-2">
          <span className="flex items-start justify-between gap-3">
            <span className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-3 gap-y-2">
              <span>
                <span className="block font-semibold">{siteName(link)}</span>
                <span className="block text-sm text-ink-2">{place(link)}</span>
              </span>
              {isAntibiotic ? <TierBadge tier={link.tier} /> : drug && <RecordStatusBadge drug={{ ...drug, factories: [link] }} factories={factory ? { [link.fei]: factory } : {}} />}
            </span>
            <ChevronDown className={`mt-0.5 size-4 shrink-0 text-ink-2 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
          </span>
          {isAntibiotic && <SiteWarnings drug={drug} link={link} factory={factory} outsideScope={outsideScope} asOf={asOf} />}
          {!open && summary.length > 0 && <span className="mt-2 block text-[13px] text-ink-2">{summary.join(" · ")}</span>}
        </button>
      </h4>
      {/* Closed panels stay in the page, so the button always points at something. */}
      <div id={id} hidden={!open}>
        <div className="px-4 pb-4">
          <p className="text-sm text-ink-2">{textLink ? LABEL_TEXT_MEANING : isAntibiotic ? siteTierMeaning(link.tier, factory, buildMode) : EVERYDAY_OVERSIGHT_NOTE}</p>
          {isAntibiotic && outsideScope && link.tier === "bsi_certified" && (
            <p className="mt-2 text-sm font-medium">The certificates we found for this site do not name this drug.</p>
          )}

          <dl className="mt-3 border-t border-line pt-2">
            {site?.address && (
              <Fact term="Address">
                {[site.address, site.city, site.region].filter((x) => x !== null).map(titleCase).join(", ")}
                {isPlaced(site) && <MapLink fei={site.fei} className="link block w-fit">Show on map</MapLink>}
              </Fact>
            )}
            <Fact term={<Term id="fei">FDA facility ID</Term>}>
              <span className="font-mono text-[13px]">{link.fei}</span>
            </Fact>
            <Fact term="Role for this NDC">{role}</Fact>
            {operations && (
              <Fact term="Site registration (DECRS)">
                {operations.length > 0 ? operations.map((o) => titleCase(o).replace(/\bApi\b/g, "API")).join(", ") : "None listed in FDA’s current registration file"}
                <span className="mt-0.5 block text-[13px] text-ink-2">
                  Site capabilities registered with FDA — does not establish which operations this site performed for this
                  specific NDC.
                </span>
              </Fact>
            )}
            {factory && (
              <Fact term="Also linked to">
                {plural(factory.ndc_count, "product")} in the dataset, {number(factory.antibiotic_ndc_count)} of them antibiotics
              </Fact>
            )}
            {factory?.parent_disclosure_unconfirmed && (
              <Fact term={PARENT_ONLY_TAG}>
                {parentOnlyText(company?.name)}
                {factory.ownership_source?.source_url && (
                  <span className="block">
                    <Source href={factory.ownership_source.source_url}>{factory.ownership_source.source_name ?? "Ownership source"}</Source>
                  </span>
                )}
              </Fact>
            )}
            {factory && company && held && held.count !== 0 && (
              <Fact term={<Term id="bsi-set">Company certificates</Term>}>
                BSI’s directory lists {held.count === null ? "certificates" : plural(held.count, "certificate")} for {company.name}. We have not matched{" "}
                {held.count === 1 ? "it" : "any of them"} to this site.
              </Fact>
            )}
            <WastewaterDestination factory={factory} />
            <Fact term="How we linked it">
              {LINKAGE[link.linkage_method] ?? "See the methods page."}{" "}
              <span className="font-mono text-xs text-ink-2">{link.linkage_method}</span>
              {link.unconfirmed_address_match && (
                <span className="mt-1 block font-medium text-amber-900">
                  Unconfirmed address match.{link.address_match_contradicted ? " The label’s own text names another place." : ""}{" "}
                  {link.bsi_certified
                    ? "Label text names the same manufacturer, so the site’s certificate is retained on this product, but this link carries no regulatory or EPA entry and never supports an option."
                    : "We pass on no certificate, order or EPA entry of this site to the product, and it never supports an option."}
                </span>
              )}
              {link.prose_via_source_ndc && (
                <span className="mt-1 block">
                  The text is on the label of source product <span className="font-mono text-[13px]">{link.prose_via_source_ndc}</span>.
                </span>
              )}
              {source && (
                <span className="mt-1 block">
                  <Source href={source.url}>{source.name}</Source>
                  <span className="text-ink-2">, retrieved {date(source.retrieved_at)}</span>
                </span>
              )}
            </Fact>
          </dl>
          {isAntibiotic && <CertificateScope drug={drug} link={link} factory={factory} asOf={asOf} />}
        </div>

        {!textLink && <div className="border-t border-line p-4">
          <h5 className="text-sm font-semibold">Evidence</h5>
          {loading ? (
            <div role="status" className="mt-3 space-y-2">
              <span className="sr-only">Loading evidence</span>
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-full" />
            </div>
          ) : (isAntibiotic ? evidence : evidence.filter((e) => e.level === "facility_verified" && !/BSI Kitemark/i.test(e.title))).length > 0 ? (
            <ul className="mt-3 space-y-4">
              {(isAntibiotic ? evidence : evidence.filter((e) => e.level === "facility_verified" && !/BSI Kitemark/i.test(e.title))).map((e, i) => (
                <li key={i} className="text-sm">
                  <LevelTag level={e.level} />
                  <p className="mt-1.5 font-medium">{e.title}</p>
                  <p className="mt-0.5 text-ink-2">{e.summary}</p>
                  <p className="mt-1">
                    <Source href={e.source_url}>{e.source_name}</Source>
                    <span className="text-ink-2">, checked {date(e.retrieved_at)}</span>
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-ink-2">
              {!isAntibiotic
                ? `${echo || factory?.tri_2025 ? "" : "No US EPA record is matched to this site. "}${EVERYDAY_OVERSIGHT_NOTE}`
                : fdaOnly
                  ? `${echo ? "" : "No US EPA record is matched to this site. "}This build does not load certification or company disclosure, so neither was checked.`
                  : holdsBsiCertificate(factory)
                    ? `${CERTIFIED_ELSEWHERE} We found no public disclosure by the company.`
                    : `This site is not in our reviewed BSI set, and we found no public disclosure${echo || orders > 0 ? "" : " or enforcement record"} for it.`}{" "}
              {isAntibiotic && GAP_MEANING}
            </p>
          )}
          {echo && (
            <div className="mt-4 border-t border-line pt-3">
              <EpaRecord echo={echo} flagged={isFlagged(link)} siteFlagged={isFlagged(link) || factory.epa_violation_flag === true} checked={epaEvidence?.retrieved_at} />
            </div>
          )}
          {factory?.tri_2025 && (
            <div className="mt-4 border-t border-line pt-3">
              <TriRecord tri={factory.tri_2025} />
            </div>
          )}
          {orders > 0 && (
            <div className="mt-4 border-t border-line pt-3">
              <RegulatoryOrders factory={factory} />
            </div>
          )}
          {factory?.eprtr_archive && (
            <div className="mt-4 border-t border-line pt-3">
              <EprtrArchive archive={factory.eprtr_archive} />
            </div>
          )}
          {link.hotspot_id && (
            <p className="mt-3 text-sm">
              <Link href={`/hotspots#${link.hotspot_id}`} className="link">
                See the regional studies for this area
              </Link>
            </p>
          )}
          {places.length > 0 && (
            <ul data-site-communities className="mt-3 space-y-1.5 text-sm">
              {places.map((c) => (
                <li key={c.id}>
                  <Link href={`/hotspots#${c.id}`} className="link">{c.name}</Link>{" "}
                  <span className="text-ink-2">· {EVIDENCE_KIND_LABEL[c.evidence_kind]}. It describes the area, not this site.</span>
                </li>
              ))}
            </ul>
          )}
        </div>}
      </div>
    </li>
  );
}

/** The cabinet on the page that opened the drawer. */
interface OpenCabinet { holds: (ndc: string) => boolean; full: boolean; add: (drug: Drug) => void }

/** Adds to the cabinet this tab holds. On /audit it opens a new tab, as MapLink does, so the reader keeps their list. */
function AddToCabinet({ drug, cabinet }: { drug: Drug; cabinet?: OpenCabinet }) {
  const audit = usePathname() === "/audit";
  if (audit) {
    return (
      <a href={cabinetPath([{ ndc: drug.ndc, example: false }])} target="_blank" rel="noreferrer" className="btn px-3">
        Add to cabinet<span className="sr-only"> (opens in a new tab)</span>
      </a>
    );
  }
  if (cabinet?.holds(drug.ndc)) return null;
  const held = parseCabinetParam(storedCabinet());
  const next = withProduct(held, drug.ndc);
  if (cabinet ? cabinet.full : next.length > MAX_CABINET_ITEMS) {
    const full = `Your cabinet is full (${MAX_CABINET_ITEMS} products)`;
    return cabinet ? <span className="text-[13px] text-ink-2">{full}</span> : <Link href={cabinetPath(held)} prefetch={false} className="btn px-3">{full}</Link>;
  }
  return cabinet
    ? <button type="button" className="btn px-3" onClick={() => cabinet.add(drug)}>Add to cabinet</button>
    : <Link href={cabinetPath(next)} prefetch={false} className="btn px-3" onClick={() => storeCabinet(next)}>Add to cabinet</Link>;
}

/** The card, the link and the post name one product, and only a press sends anything. */
function ShareRecord({ drug, factories, spl, ready, cabinet }: { drug: Drug; factories: FactoryMap | null; spl: SplMap | null; ready: boolean; cabinet?: OpenCabinet }) {
  const path = usePathname();
  const url = `${window.location.origin}/?ndc=${encodeURIComponent(drug.ndc)}`;
  const card = { disabled: !ready, filename: `rxfootprint-${drug.ndc}.png`, draw: (canvas: HTMLCanvasElement) => renderDrugCard(canvas, { drug, factories, spl }), className: "btn px-3" };
  const text = drugTweetText(drug, factories, url);
  return (
    <section aria-labelledby="share-record" data-share-record className="flex flex-wrap items-center gap-2">
      <h3 id="share-record" className="basis-full text-sm font-semibold">Share this record</h3>
      <SaveCard {...card}>Download card (PNG)</SaveCard>
      <ShareCard {...card} text={text} />
      <CopyLink url={url} className="btn px-3" />
      <PostToX text={text} className="btn px-3" />
      <AddToCabinet drug={drug} cabinet={cabinet} />
      {(path === "/audit" || path === "/cabinet") && (
        <p data-share-privacy className="basis-full text-[13px] text-ink-2">
          “Copy link” and “Post to X” share this product code as <span className="font-mono">?ndc=</span>, which our server receives when someone opens the link.
          {path === "/audit" && <> “Add to cabinet” uses <span className="font-mono">#items=</span>, which stays in the browser, so nothing is sent to the server.</>}
        </p>
      )}
    </section>
  );
}

export function AlternativeList({ items, factories, onSelect }: {
  items: Alternative[];
  factories: FactoryMap | null;
  onSelect: (d: Drug) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 5);
  return (
    <>
      <ul className="card divide-y divide-line">
        {shown.map(({ drug: d, allSites }) => (
          <li key={d.ndc}>
            <button type="button" onClick={() => onSelect(d)} className="block w-full p-3 text-left text-sm hover:bg-canvas">
              <span className="flex flex-wrap items-start justify-between gap-2">
                <span>
                  <span className="font-medium">{d.labeler}</span>
                  <span className="ml-2 font-mono text-[13px] text-ink-2">{d.ndc}</span>
                </span>
                <span>
                  <TierBadge tier={d.best_tier} />
                  <ScopeNote outside={outsideBsiScope(d, factories)} />
                </span>
              </span>
              <span className="mt-1 block text-ink-2">
                Linked to {[...new Set(d.factories.filter((f) => f.tier === d.best_tier).map((f) => `${siteName(f)}, ${place(f)}`))].join("; ")}
                {!allSites && ". Other linked sites are company disclosed"}
              </span>
              <span className="mt-1 block text-ink-2">
                Orange Book {d.te_code}, same code as this product
              </span>
            </button>
          </li>
        ))}
      </ul>
      {items.length > shown.length && (
        <button type="button" className="btn mt-3" onClick={() => setAll(true)}>
          Show all {items.length}
        </button>
      )}
    </>
  );
}

export function DrugDrawer({ drug, drugs, cabinet, onSelect, onClose }: {
  drug: Drug | null;
  drugs: Drug[];
  /** Given on /cabinet, where a product joins the list on the page. */
  cabinet?: OpenCabinet;
  onSelect: (d: Drug) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const factories = useDataset("factories", drug !== null);
  const pnec = dataOf(useDataset("pnec_table", drug?.is_antibiotic === true).state);
  const meta = dataOf(useDataset("meta").state);
  const spl = useDataset("spl_evidence", drug !== null);
  const communities = dataOf(useDataset("communities", drug !== null).state);
  const placesByFei = useMemo(() => communitiesByFei(communities), [communities]);
  const factoryMap = dataOf(factories.state);
  const splMap = dataOf(spl.state);
  const label = drug && splFor(splMap, drug.ndc);
  const asOf = expiryAsOf(meta?.generated_at);
  const companyOf = (fei: string) => {
    const slug = factoryMap?.[fei]?.company_slug;
    return (slug && companies?.find((c) => c.slug === slug)) || null;
  };
  const buildMode = meta?.build_mode;
  const fdaOnly = isFdaOnly(buildMode);
  const companies = dataOf(useDataset("companies", drug !== null).state);
  const linkSource = (f: FactoryLink) =>
    meta?.sources.find((s) => s.id === (f.source_id ?? (fdaOnly || isLabelTextLink(f) ? "dailymed_spl" : "propublica_rx_inspector")));
  const { alternatives, supply, equivalents } = useMemo(() => {
    const { equivalents } = indexesFor(drugs, factoryMap);
    return drug
      ? { alternatives: findAlternatives(drug, equivalents), supply: supplyStatus(drug, equivalents), equivalents }
      : { alternatives: [], supply: "not_comparable" as const, equivalents };
  }, [drug, drugs, factoryMap]);
  const rows = drug && evidenceMatrix(drug, factoryMap, { spl: splMap, buildMode });
  const verdict = rows && evidenceVerdict(drug, rows, splMap);
  const caveat = drug && linkCaveat(drug);
  const ready = factories.state.status !== "loading" && spl.state.status !== "loading";
  const roles = drug?.factories.map((f) => siteRole(drug, f, splMap)) ?? [];
  const apiKnown = roles.some((x) => x.makesApi) || drug?.evidence_summary?.api_identity === "documented" || Boolean(label && (apiDeclarations(label).length > 0 || apiDeclarations(label, "source").length > 0));

  const title = useRef<HTMLHeadingElement>(null);
  useDrawerFocus(ref, title, drug, drug && `[data-ndc="${CSS.escape(drug.ndc)}"]`, "#q, #list");

  return (
    <dialog
      ref={ref}
      className="drawer"
      aria-labelledby="drawer-title"
      // This event also follows a close that came from the page itself, and can arrive after the drawer has opened again.
      onClose={() => drug && !ref.current?.open && onClose()}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
    >
      {drug && (
        <div className="min-h-full">
          <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-line bg-surface px-4 py-4 sm:px-6">
            <div className="min-w-0">
              <h2 ref={title} id="drawer-title" tabIndex={-1} className="text-[26px] outline-none first-letter:uppercase">
                {drug.generic_name}
              </h2>
              {ownBrandName(drug) && <p data-own-brand className="text-sm font-medium">Sold as {ownBrandName(drug)}</p>}
              <p data-form className="mt-0.5 text-sm text-ink-2">
                {[displayStrength(drug.strength), drug.dosage_form?.toLowerCase()].filter(Boolean).join(" ")}
                <span className="font-medium text-ink"> · {routeText(drug.route)}</span>
              </p>
              {drugBrandHint(drug) && <p data-brand-hint className="text-[13px] text-ink-2">{drugBrandHint(drug)} (this listing is not sold under it)</p>}
            </div>
            <button type="button" aria-label="Close" className="btn size-10 shrink-0 px-0" onClick={() => ref.current?.close()}>
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-8 px-4 py-6 sm:px-6">
            <section aria-label="Verdict" className="rounded-card border border-ink bg-canvas p-4" aria-busy={!ready}>
              <p className="min-h-12 text-base leading-snug sm:text-lg font-semibold">{ready ? plainAnswer(drug, rows!, splMap) : "Reading the evidence…"}</p>
              <p className="mt-2 text-sm">{SAFETY_LINE}</p>
              {caveat && <p className="mt-2 text-sm font-medium text-amber-900">{caveat}</p>}
              <p className="mt-3 min-h-10 border-t border-line pt-2 text-[13px] text-ink-2">
                {ready && `${verdict!.headline}. ${verdict!.points.join("; ").replace(/^./, (c) => c.toUpperCase())}.`}
              </p>
            </section>

            <ShareRecord key={drug.ndc} drug={drug} factories={factoryMap} spl={splMap} ready={ready} cabinet={cabinet} />

            <section aria-label="Label and maker">
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                <div>
                  <p className="text-sm text-ink-2">The bottle says</p>
                  <p className="font-semibold">{drug.labeler}</p>
                </div>
                <ArrowRight className="size-5 text-ink-2" aria-hidden="true" />
                <div>
                  <p className="text-sm text-ink-2">{drug.factories[0] && isLabelTextLink(drug.factories[0]) ? "Label text points to" : "FDA data links it to"}</p>
                  <p className="font-semibold">
                    {drug.factories[0] ? siteName(drug.factories[0]) : drug.site_link_status === "unlinked_fda_listed" ? "No factory on record" : "No factory link found"}
                    {drug.factories.length > 1 && (
                      <span className="font-normal text-ink-2"> and {plural(drug.factories.length - 1, "other site")}</span>
                    )}
                  </p>
                  {drug.factories[0] && <p className="text-sm text-ink-2">{place(drug.factories[0])}</p>}
                  {drug.anda_leads && <p className="text-sm text-ink-2">Same-application lead only, below</p>}
                </div>
              </div>
              <dl className="mt-4 border-t border-line pt-2 empty:hidden">
                {(drug.brand_name || drug.brand_or_product_name) && <Fact term="Product name">{drug.brand_name || drug.brand_or_product_name}</Fact>}
                {relatedBrands(drug).length > 0 && (
                  <Fact term="Related brand names">
                    {relatedBrands(drug).join(", ")}
                    <span className="block text-[13px] text-ink-2">
                      FDA lists {relatedBrands(drug).length > 1 ? "these brands" : "this brand"} with the same ingredient, route, form and strength. {RELATED_NAME_NOTE}
                    </span>
                  </Fact>
                )}
                {drug.medicaid_rx_2025 != null && (
                  <Fact term="US Medicaid use">
                    {plural(drug.medicaid_rx_2025, "prescription")}
                    {drug.medicaid_spend_2025 != null && `, ${usd(drug.medicaid_spend_2025)}`}
                    <span className="block text-[13px] text-ink-2">2025 US Medicaid outpatient volume (pre-rebate). It leaves out hospitals and every other payer.</span>
                  </Fact>
                )}
              </dl>
              <details className="group mt-1">
                <summary className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium underline decoration-line-strong underline-offset-[3px] hover:decoration-ink">
                  Product codes
                  <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
                </summary>
                <dl>
                  <Fact term="NDC">
                    <span className="font-mono text-[13px]">{drug.ndc}</span>
                  </Fact>
                  <Fact term="Route">{drug.route ? titleCase(drug.route) : "Not listed"}</Fact>
                  {drug.dosage_form && <Fact term="Dosage form">{titleCase(drug.dosage_form)}</Fact>}
                  {applicationText(drug) && <Fact term={<Term id="anda">FDA application</Term>}>{applicationText(drug)}</Fact>}
                  <Fact term={<Term id="te-codes">Orange Book code</Term>}>{drug.te_code ?? (drug.orange_book_discontinued ? "None. Listed as discontinued" : "None found")}</Fact>
                </dl>
              </details>
              <div className="mt-4 space-y-4 empty:hidden">
                <SharedApplicationBadge drug={drug} index={equivalents} />
                <ExpiryNotice drug={drug} factories={factoryMap} asOf={asOf} />
                <MixedNotice drug={drug} />
              </div>
            </section>

            <DrugMiniMap drug={drug} factories={factoryMap} loading={factories.state.status === "loading"} />

            <section>
              <h3 className="mb-3 text-xl font-serif font-normal">What public records show</h3>
              <EvidenceMatrix drug={drug} factories={factoryMap} spl={splMap} buildMode={buildMode} />
            </section>

            <section>
              <h3 className="text-xl font-serif font-normal">Label declarations</h3>
              <p className="mt-1 mb-3 text-sm text-ink-2">
                Operations that the FDA label on DailyMed declares for this product. They are separate from the linked sites below.
              </p>
              {spl.state.status === "error" ? (
                <LoadError what="the label declarations" message={spl.state.message} onRetry={spl.retry} />
              ) : spl.state.status === "loading" ? (
                <div role="status">
                  <span className="sr-only">Loading label declarations</span>
                  <Skeleton className="h-24 w-full" />
                </div>
              ) : (
                <>
                  <LabelDeclarations drug={drug} evidence={label} />
                  {label?.label_prose_maker && <LabelProse maker={label.label_prose_maker} match={label.prose_site_match} />}
                </>
              )}
              <LotNote />
            </section>

            {drug.is_antibiotic ? (
              <section>
                <h3 className="mb-3 text-xl font-serif font-normal">
                  Discharge targets (<Term id="pnec">PNEC</Term>)
                </h3>
                <PnecTargets drug={drug} table={pnec} buildMode={buildMode} />
              </section>
            ) : (
              <EverydayContextPanel genericName={drug.generic_name} />
            )}

            <section>
              <h3 className="text-xl font-serif font-normal">
                {drug.factories.length === 1 ? "Linked factory" : drug.factories.length === 0 ? "Linked factories" : `Linked factories (${drug.factories.length})`}
              </h3>
              {drug.factories.length > 0 && (
                <p className="mt-1 text-sm text-ink-2">
                  {fdaOnly
                    ? "Sites that this product’s DailyMed label declares, matched to FDA registrations. Only EPA records attach to them in this build."
                    : drug.factories.every(isLabelTextLink)
                      ? "An unconfirmed match between the text on a label and one FDA registration. Nothing on that site’s record attaches to this product."
                      : "Links between this product and FDA-registered sites, from ProPublica’s historical data or the current label. Certificates, company reporting and EPA records attach to these sites."}
                </p>
              )}
              {factories.state.status === "error" && (
                <div className="mt-3">
                  <LoadError what="the factory evidence" message={factories.state.message} onRetry={factories.retry} />
                </div>
              )}
              {drug.factories.length === 0 ? (
                <>
                  <p className="mt-2 text-sm text-ink-2">
                    {drug.site_link_status === "unlinked_fda_listed"
                      ? "FDA lists this product as marketed, but no public source we hold ties it to a registered facility. Any maker named in the label’s text is shown above and is not verified."
                      : "FDA label data does not connect this product to a registered facility."}
                  </p>
                  <AndaLead leads={drug.anda_leads} factories={factoryMap} reliability={meta?.anda_leads_note?.split(/(?<=\.)\s+/).at(-1)} />
                </>
              ) : (
                <ul className="mt-3 space-y-3">
                  {drug.factories.map((f, i) => (
                    <SitePanel
                      key={`${drug.ndc}-${f.fei}`}
                      drug={drug}
                      link={f}
                      factory={factoryMap?.[f.fei] ?? null}
                      loading={factories.state.status === "loading"}
                      source={linkSource(f)}
                      asOf={asOf}
                      buildMode={buildMode}
                      company={companyOf(f.fei)}
                      communities={placesByFei.get(f.fei)}
                      role={isLabelTextLink(f) ? (
                        <>
                          <span className="font-medium">Not declared.</span> The text names a maker, but no label declares an operation at this facility by ID. The site that made the active ingredient is unresolved.
                        </>
                      ) : (
                        <RoleText
                          role={roles[i]!}
                          labelState={spl.state.status}
                          labelRead={label !== null}
                          labelNamesOthers={label !== null && declaredOnLabel(label) && roles[i]!.basis === "none"}
                          apiKnown={apiKnown}
                          fdaOnly={fdaOnly}
                        />
                      )}
                      outsideScope={outsideBsiScope(drug, factoryMap)}
                    />
                  ))}
                </ul>
              )}
            </section>

            {drug.is_antibiotic ? (
              <section>
                <h3 className="text-xl font-serif font-normal">Equivalents with more public evidence</h3>
                <p className="mt-1 mb-3 text-sm text-ink-2">{fdaOnly ? OPTIONS_NOT_COMPARED : DOCUMENTATION_NOTE}</p>
                {alternatives.length > 0 ? (
                  <>
                    <p className="mb-3 text-sm text-ink-2">
                      Same drug, form, strength, route and FDA equivalence code, under a different FDA application, linked only to more fully documented sites. A
                      certificate may not cover every product from a site.
                    </p>
                    <OverlapNote items={alternatives} />
                    <AlternativeList key={drug.ndc} items={alternatives} factories={factoryMap} onSelect={onSelect} />
                  </>
                ) : (
                  <SupplySafeguard drug={drug} status={supply} index={equivalents} />
                )}
                <div className="mt-4">
                  <ChangeChecks drug={drug} meta={meta} />
                </div>
                <p className="mt-4 rounded-card border border-line bg-canvas p-3 text-sm">{CLINICAL_NOTE}</p>
              </section>
            ) : (
              <section>
                <h3 className="text-xl font-serif font-normal">No independent wastewater standard</h3>
                <div className="card mt-2 border-l-4 border-l-ink p-4 text-sm">
                  <p className="font-medium">{EVERYDAY_OVERSIGHT_NOTE}</p>
                  <p className="mt-1.5 text-ink-2">
                    We do not offer “more-documented” alternatives for non-antibiotic drugs because we found no independent manufacturing effluent certification for them, and antibiotic company disclosures do not cover other medicines.
                  </p>
                </div>
                <p className="mt-4 rounded-card border border-line bg-canvas p-3 text-sm">{CLINICAL_NOTE}</p>
              </section>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
