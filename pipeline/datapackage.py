"""Describe the published files as a Frictionless Data Package v2 (https://datapackage.org)."""

import csv
import hashlib
import json
import re

if __package__:
    from . import communities
else:
    import communities

PROFILE = "https://datapackage.org/profiles/2.0/datapackage.json"
TABLE_SCHEMA = "https://datapackage.org/profiles/2.0/tableschema.json"
VERSION = "10.0.0"
KNEIS_SOURCE = "Kneis et al. (2025), ISME Journal"
KNEIS_URL = "https://pmc.ncbi.nlm.nih.gov/articles/PMC12395333/"
FILENAME = "datapackage.json"

GOVERNMENT = {
    "name": "other-pd",
    "path": "https://www.usa.gov/government-works",
    "title": "US government data (FDA, DailyMed, EPA, Census, CMS), generally US public domain. "
    "Label text written by manufacturers may carry separate rights.",
}
PROPUBLICA = {
    "name": "CC-BY-NC-4.0",
    "path": "https://creativecommons.org/licenses/by-nc/4.0/",
    "title": "Creative Commons Attribution-NonCommercial 4.0 (ProPublica Rx Inspector data)",
}
WHO = {
    "name": "CC-BY-NC-SA-3.0-IGO",
    "path": "https://creativecommons.org/licenses/by-nc-sa/3.0/igo/",
    "title": "Creative Commons Attribution-NonCommercial-ShareAlike 3.0 IGO (WHO 2024 guidance, Annex 1)",
}
CANADA = {
    "name": "OGL-Canada-2.0",
    "path": "https://open.canada.ca/en/open-government-licence-canada",
    "title": "Open Government Licence - Canada (Health Canada Drug Product Database). "
    "Contains information licensed under the Open Government Licence - Canada.",
}
CANADA_WEB = {
    "name": "Canada.ca-terms",
    "path": "https://www.canada.ca/en/transparency/terms.html",
    "title": "Canada.ca web terms: noncommercial reproduction with attribution, permission needed for commercial use "
    "(Health Canada Critical and Vulnerable Drug List page). Not covered by the Open Government Licence.",
}
AMRIA = {
    "name": "AMRIA-all-rights-reserved",
    "path": "https://www.amrindustryalliance.org/wp-content/uploads/2026/02/PNEC-Table-1-AMRIA-Feb-2026.pdf",
    "title": "AMRIA PNEC table: all rights reserved by AMR Industry Alliance, referenced for noncommercial research "
    "with link — permission required for redistribution",
}
BSI = {
    "name": "BSI-all-rights-reserved",
    "path": "https://www.bsigroup.com/",
    "title": "BSI product directory: rights reserved by BSI. Facts on a small reviewed set of certificates, each "
    "linked to BSI's own page. The directory is not redistributed.",
}
ATMF = {
    "name": "ATMF-terms",
    "path": "https://accesstomedicinefoundation.org/",
    "title": "Access to Medicine Foundation AMR Benchmark: subject to the Foundation's terms. Short factual summaries "
    "with links to each report card.",
}
EEA = {
    "name": "CC-BY-4.0",
    "path": "https://www.eea.europa.eu/en/legal-notice",
    "title": "Creative Commons Attribution 4.0. European Environment Agency, Industrial Reporting (E-PRTR) version 4, March "
    "2021, from an archived copy. Includes 14 historical facility coordinates.",
}
KNEIS = {
    "name": "CC-BY-4.0",
    "path": KNEIS_URL,
    "title": "Creative Commons Attribution 4.0 (Kneis et al. 2025, The ISME Journal, doi:10.1093/ismejo/wraf172)",
}
WILKINSON = {
    "name": "CC-BY-4.0",
    "path": "https://doi.org/10.1073/pnas.2113947119",
    "title": "Creative Commons Attribution 4.0 (Wilkinson et al. 2022, PNAS, doi:10.1073/pnas.2113947119)",
}
LICENSES = {
    "government": GOVERNMENT,
    "propublica": PROPUBLICA,
    "who": WHO,
    "amria": AMRIA,
    "bsi": BSI,
    "atmf": ATMF,
    "eea": EEA,
    "geonames": {"name": "CC-BY-4.0", "path": "https://www.geonames.org/",
                 "title": "GeoNames CC BY 4.0. Selected localities and aggregated postal coordinates."},
    "osm": {"name": "ODbL-1.0", "path": "https://www.openstreetmap.org/copyright",
            "title": "© OpenStreetMap contributors. Selected site, street and locality points."},
    "india_post": {
        "name": "India-Post-GIS",
        "path": "https://github.com/purushottammohanty/indiapost-gis",
        "title": "India Post GIS via DataMeet and Purushottam Mohanty. Check upstream reuse terms.",
    },
    "wilkinson": WILKINSON,
    "canada": CANADA,
    "canada_web": CANADA_WEB,
    "kneis": KNEIS,
}
CANADIAN = {"canada", "canada_web", "kneis"}
# Published in meta.json as data_licensing, beside the US government entry. None of it is covered by the MIT licence.
THIRD_PARTY_TERMS = {
    "propublica": "ProPublica rx-inspector-data, CC BY-NC 4.0. Noncommercial use with attribution to ProPublica and "
    "https://projects.propublica.org/rx-inspector/",
    "who": "WHO 2024 guidance, Annex 1: CC BY-NC-SA 3.0 IGO (NonCommercial, ShareAlike). Attribute WHO and share "
    "adaptations under the same licence. WHO did not review or endorse this dataset.",
    "amria": AMRIA["title"] + ". " + AMRIA["path"],
    "bsi": BSI["title"],
    "atmf": ATMF["title"],
    "indian_orders": "Facts summarized from a public National Green Tribunal filing. The document is linked, not redistributed.",
    "wastewater_destinations": "Routing facts from public documents of Indian and Chinese authorities. The documents are "
    "linked, not redistributed.",
    "company_reports": "Company sustainability reports: rights reserved by each company. Short factual summaries, and a few "
    "short quotations with links.",
    "geonames": "GeoNames, https://www.geonames.org/ (CC BY 4.0). Selected places and postal means.",
    "osm": "© OpenStreetMap contributors, ODbL 1.0. https://www.openstreetmap.org/copyright",
    "india_post": "India Post GIS offices and PIN boundaries via DataMeet and Purushottam Mohanty. "
    "The mirror specifies no separate licence. Check upstream terms before reuse. "
    "https://github.com/purushottammohanty/indiapost-gis",
    "eea_eprtr": "European Environment Agency, Industrial Reporting (E-PRTR) version 4, March 2021, archived copy. CC BY 4.0. "
    "Attribute the EEA. The figures are historical (2007–2019).",
    "kneis_2025": "Kneis et al. (2025), The ISME Journal, doi:10.1093/ismejo/wraf172. CC BY 4.0. Used in canada/drugs.json only.",
    "wilkinson_2022": "Wilkinson et al. (2022), PNAS, doi:10.1073/pnas.2113947119. CC BY 4.0. River measurements in "
    "communities.json.",
    "health_canada_dpd": "Health Canada Drug Product Database. Contains information licensed under the Open Government "
    "Licence – Canada.",
    "health_canada_critical_list": "Health Canada Critical and Vulnerable Drug List web page. Canada.ca default terms: "
    "noncommercial reproduction with attribution. Commercial use needs permission. Not under the Open Government Licence.",
    "epa_tri": "US EPA Toxics Release Inventory (TRI) 2025 bulk basic file. Federal public data; EPA general disclaimers "
    "mention noncommercial, scientific, and educational use (https://www.epa.gov/web-policies-and-procedures/epa-disclaimers). "
    "Figures are site-wide annual estimates, not drug-specific measurements.",
}

# file: title, description, layout, licenses, source IDs in meta.json
FILES = {
    "meta.json": (
        "Build metadata",
        "Counts, label coverage, sources with checksums, licensing and shared notices.",
        "object",
        ("government", "propublica", "who", "amria", "bsi", "atmf"),
        None,
    ),
    "search_index.json": (
        "Searchable products",
        (
            "Every active FDA-listed prescription antibiotic and the 21 frozen high-volume drug groups, with linked factories, "
            "evidence tiers, Orange Book groups, Medicaid volume and discharge targets. Unset optional flags are left out."
        ),
        "rows",
        ("government", "propublica", "who", "amria", "bsi", "atmf"),
        ("openfda_ndc", "propublica_rx_inspector", "dailymed_spl", "orange_book", "who_pnec", "amria_pnec", "bsi_directory", "cms_medicaid_sdud"),
    ),
    "everyday.json": (
        "Everyday prescription products (compact columnar)",
        (
            "Remaining linked non-antibiotic US prescription generics plus top high-volume unlinked prescription products "
            "by 2025 CMS Medicaid volume, encoded as a lossless columnar payload. Factory name and location fields live in "
            "factories.json and join by fei. Antibiotic-only standards do not apply to these products."
        ),
        "object",
        ("government", "propublica"),
        ("openfda_ndc", "propublica_rx_inspector", "orange_book", "cms_medicaid_sdud"),
    ),
    "factories.json": (
        "Factories",
        (
            "Establishments keyed by FDA Establishment Identifier (FEI), with registration status, EPA ECHO and TRI 2025, BSI and regional evidence, "
            "Indian pollution board orders, reviewed wastewater routing and the EU pollutant register's archive (2007–2019). Coordinates range from reported facilities to locality proxies."
        ),
        "keyed by fei",
        ("government", "propublica", "bsi", "atmf", "who", "amria", "eea", "geonames", "osm", "india_post"),
        (
            "fda_decrs", "propublica_rx_inspector", "dailymed_spl", "epa_echo", "epa_tri", "bsi_directory", "ngt_oa_24_2023", "eea_eprtr",
            "us_census", "epa_frs", "geonames", "osm", "india_post",
            "wastewater_3005430968", "wastewater_3003802432", "wastewater_3009831352", "wastewater_2000021110",
        ),
    ),
    "spl_evidence.json": (
        "DailyMed label declarations",
        "Establishments and operations declared on current drug labels, and the maker named in the label text, keyed by product NDC.",
        "keyed by ndc",
        ("government",),
        ("dailymed_spl", "fda_decrs"),
    ),
    "companies.json": (
        "Companies",
        ("Company-level disclosure, certificates and product link counts for 44 companies, 14 of them reviewed against the AMR "
        "Benchmark. Company evidence never certifies a site or product."),
        "rows",
        ("propublica", "government", "atmf", "bsi", "amria", "who"),
        ("amr_benchmark", "amria_membership", "bsi_directory", "who_pqp", "propublica_rx_inspector"),
    ),
    "hotspots.json": (
        "Regional studies",
        "Published measurements for three manufacturing regions. Regional context only, never attributed to a factory.",
        "rows",
        ("who", "amria", "propublica"),
        # Named, so that papers cited only in communities.json are not credited here.
        (
            "propublica_rx_inspector", "openfda_ndc", "fda_decrs", "dailymed_spl", "who_pnec", "amria_pnec",
            "patancheru_bollaram", "baddi_himachal", "pearl_river_delta",
        ),
    ),
    "communities.json": (
        "Community evidence",
        (
            "Reviewed evidence for places beyond the three regions in hotspots.json: water studies near drug manufacturing, "
            "mixed urban basins, EPA solvent cleanups, river surveys and US state permit records. evidence_kind says which. "
            "Never attributed to a factory, and it sets no tier or flag. Records of kind regulatory_records hold permit and "
            "release counts, not drug-residue measurements or evidence of an affected community."
        ),
        "rows",
        ("government", "propublica", "who", "amria", "wilkinson"),
        (
            "propublica_rx_inspector", "openfda_ndc", "fda_decrs", "dailymed_spl", "epa_echo", "epa_tri", "us_census",
            "who_pnec", "amria_pnec", *(s["id"] for s in communities.sources()),
        ),
    ),
    "pnec_table.json": (
        "Discharge targets",
(
            "Predicted no-effect concentrations (PNECs) in ng/L from two sources with different terms. "
            "WHO Annex 1: CC BY-NC-SA 3.0 IGO. AMRIA PNEC table: all rights reserved by AMR Industry Alliance, referenced for "
            "noncommercial research with link — permission required for redistribution. Fields named amria_*, pnec_env_ng_l, "
            "pnec_mic_ng_l and lowest_pnec_ng_l hold AMRIA values. Fields named who_* hold WHO values."
        ),
        "rows",
        ("who", "amria"),
        ("who_pnec", "amria_pnec"),
    ),
    "sample_formulary.csv": (
        "Sample formulary",
        "Real product codes with illustrative annual volumes.",
        "rows",
        ("government", "propublica"),
        ("openfda_ndc", "propublica_rx_inspector"),
    ),
}
# Written by pipeline.canada. Source IDs are the ones in canada_sources().
CANADA_FILES = {
    "canada/drugs.json": (
        "Canadian antibiotic DINs",
        (
            "Marketed human antibiotics in Health Canada's Drug Product Database, keyed by DIN, with the DIN owner, "
            "ingredients, Critical and Vulnerable Drug List flag, matching names in pnec_table.json, and how many DIN "
            "owners hold the same ingredient, strength, form and route. Some carry the owner's company-level reporting, and four "
            "ingredients a separate target from Kneis et al. (2025). "
            "Canada publishes no factory for a DIN, so there is none here."
        ),
        "rows",
        ("canada", "canada_web", "kneis", "atmf"),
        ("hc_dpd", "hc_cvdl", "kneis_2025"),
    ),
    "canada/meta.json": (
        "Canadian build metadata",
        "Extract date, counts, list-matching method, sources and hand-reviewed transparency notices.",
        "object",
        ("canada", "canada_web", "kneis"),
        ("hc_dpd", "hc_cvdl", "kneis_2025"),
    ),
    "canada/sample_formulary.csv": (
        "Sample Canadian formulary",
        "Real DINs with illustrative annual volumes. Two lack their leading zeros on purpose, as spreadsheets often save them.",
        "rows",
        ("canada",),
        ("hc_dpd",),
    ),
}
# These describe results that the government-only build leaves empty.
REFERENCE_FILES = {"communities.json", "companies.json", "hotspots.json", "pnec_table.json"}
DESCRIPTIONS = {
    "ndc": "FDA product NDC (labeler and product segments)",
    "fei": "FDA Establishment Identifier",
    "best_tier": "Strongest evidence tier among the linked factories",
    "tier": "Evidence tier for this establishment",
    "factories": (
        "Linked establishments. DAILYMED_SPL marks sites the current label names by ID, DAILYMED_SPL_SOURCE those its "
        "verified source label names, and DAILYMED_SPL_SOURCE_2HOP those the source's own source names. "
        "unconfirmed_address_match marks a site known only from an address match, and prose_match_unconfirmed one known only "
        "from the maker and place printed on the label. Neither sets an EPA or regional flag"
    ),
    "has_more_documented_option": "Whether more_documented_alternatives lists anything. Missing means no",
    "anda_leads": "For products with no linked site: finished-dose sites that another labeler's product under the same FDA "
    "application declares. Not this product's site, and never counted as a link",
    "has_regulatory_order": "A site tied to the product by ID has an Indian tribunal or board order. Missing means none matched",
    "hotspot_linked": "A site tied to the product by ID is in a studied region, or a filing says it sends wastewater to a shared plant in one",
    "shared_anda_labeler_count": "Labelers in this index selling this product's exact FDA application, its own labeler included",
    "registration_active": "Listed in FDA's current registration file with an expiration date not yet passed at build time",
    "registration_expiration_date": "Expiration date in FDA's registration file. Null when the site is not listed there",
    "registered_factories": "Linked sites with a current FDA registration",
    "unregistered_factories": "Linked sites without one, known from historical links",
    "public_quantitative_reporting": "Whether the company itself publishes compliance results against antibiotic limits",
    "reporting_channel": "Where the company describes antibiotic wastewater controls. general_esg_only means general "
    "environmental reporting with no antibiotic discharge results",
    "amr_benchmark_2026_assessed": "True for the 14 companies reviewed against the Access to Medicine Foundation's AMR "
    "Benchmark. Lupin and Dr. Reddy's rest on its 2018 edition",
    "zld_claimed": "Whether the company claims zero liquid discharge at any site. Never evidence that an antibiotic target is "
    "met. Null where not recorded",
    "facility_coverage_note": "Which linked sites the company's statements do or do not cover",
    "verification_quote": "Text copied word for word from the company's report. Null where only a summary exists",
    "parent_disclosure_unconfirmed": "The parent publishes results, but nothing read shows they cover this site, so it gets "
    "no company tier. Missing means not applicable",
    "lat": "WGS84 latitude in degrees, null when unlocated. Always read geo_precision.",
    "lng": "WGS84 longitude in degrees, null when unlocated.",
    "geo_precision": "facility_reported (registry), street (approximate), postal_or_city (area only) or unlocated.",
    "geo_source": "Source of the selected point. Null for absent, stale or rejected coordinates.",
    "geo_summary": "Factory counts and audit distances in km. Sample reference discrepancies are not confidence radii.",
    "eprtr_archive": "EU pollutant register archive, 2007–2019. General industrial pollutants only, no antibiotics. Sets no "
    "tier or flag",
    "epa_echo": "EPA compliance record. epa_caveat_note explains matches that need care. The programs do not measure "
    "antibiotic discharge",
    "tri_2025": "US EPA Toxics Release Inventory (2025) site-wide annual estimates joined strictly by EPA FRS ID. "
    "Off-site transfers are not releases. Never alters tier or compliance flags",
    "category": "Everyday therapeutic category ID (pain, heart, cholesterol, diabetes, mental_health, nerve, hormones, "
    "stomach, breathing, antibiotics, or other)",
    "everyday_summary": "Combined everyday US prescription coverage and accountability-gap counts across search_index.json "
    "and everyday.json, plus exact excluded OTC listing counts",
    "source_chain": "Source products followed to reach the label that names the maker, in order",
    "prose_site_match": "The one FDA-registered factory the label's printed maker and place match. Not a declaration by ID",
    "spl_status": "What the current DailyMed label declares",
    "pnec_ng_l": "Lowest AMR Industry Alliance target among the ingredients, ng/L",
    "who_pnec_res_ng_l": "WHO 2024 target for resistance selection, ng/L",
    "who_pnec_eco_ng_l": "WHO 2024 target for ecological effects, ng/L",
    "bsi_amr": "Reviewed BSI certificates matched to this establishment by name and address",
    "bsi_company_has_certified_sites": "Whether BSI's directory lists a current certificate for the company anywhere",
    "bsi_company_certificate_count": "Current BSI certificates held by the company worldwide",
    "ob_group_id": "Orange Book group: ingredient, form and route, strength and A-series code. Null when FDA gives no single rating",
    "orange_book_other_applications": "Other marketed applications in the group, given where this index holds no other labeler",
    "site_link_status": "linked, or unlinked_fda_listed when no source ties the listing to an establishment",
    "medicaid_rx_2025": "National Medicaid outpatient prescriptions, 2025. Missing when CMS reports none or withholds the count",
    "medicaid_spend_2025": "National Medicaid outpatient reimbursement before rebates, 2025, USD",
    "brand_name": "Proprietary name, when it differs from the generic name",
    "more_documented_alternatives": "AB- or AP-rated equivalents under another FDA application, with the same route, whose every linked site is tied by ID and better documented",
    "label_prose_maker": "Maker named in the label text. An unverified statement, never a site link",
    "regulatory_orders": "Orders matched by hand from Indian tribunal filings. Permit compliance, not antibiotic measurements",
    "wastewater_destination": "Where a public document says the site sends its wastewater",
    "direct_declarations": "Operations declared on this product's own label",
    "source_declarations": "Operations on the label of the repackager's source product",
    "studies": "Published regional measurements",
    "evidence_kind": "What the record rests on: manufacturing_watershed, manufacturing_effluent, mixed_watershed, "
    "regulatory_cleanup (industrial solvents), mixed_river_burden or regulatory_records (permit and release records only)",
    "coord_basis": "What the map point stands for. Usually an area marker, never a discharge point. Null when there is no point",
    "feis": "FDA establishments in the area. Listing one does not attribute any measurement to it. Empty when the evidence is "
    "linked to no factory",
    "basis_reviewed": "Whether the full_text or only the abstract of the source was read",
    "cumulative_mean_ng_l": "Mean across sites of all measured drugs added together, ng/L. Not one drug, so never compare it "
    "with a discharge target",
    "cumulative_max_ng_l": "Highest site total of all measured drugs added together, ng/L. Not one drug, so never compare it "
    "with a discharge target",
    "wilkinson_rank": "Rank by mean cumulative concentration among the 137 areas in Wilkinson et al. (2022)",
    "annual_units": "Illustrative volume, not a real purchase quantity",
}
CANADA_DESCRIPTIONS = {
    "din": "Drug Identification Number, eight digits. Store it as text. The sample leaves two unpadded on purpose",
    "drug_code": "Health Canada's internal product code, used in dpd_url",
    "din_owner": "Holder of the DIN. Not necessarily the manufacturer",
    "din_owner_city": "Address of the DIN owner. Not a manufacturing site",
    "din_owner_province": "Address of the DIN owner. Not a manufacturing site",
    "din_owner_country": "Address of the DIN owner. Not a manufacturing site",
    "ingredients": "Active ingredients with strength. pnec_key is null when neither WHO nor AMRIA gives a target",
    "pnec_keys": "Matching generic_name values in pnec_table.json",
    "literature_pnec": "Kneis et al. (2025) resistance target for four ingredients with no WHO or AMRIA value. Not comparable "
    "with either",
    "corporate_context": "Company-level reporting of the DIN owner's group. Never identifies the factory",
    "is_systemic_j01": "Whether the product has an ATC J01 code (antibacterials for systemic use)",
    "critical_vulnerable": "Ingredient and route match Health Canada's Critical and Vulnerable Drug List. Not a sign of a current shortage",
    "group_din_owner_count": "DIN owners with a marketed product of the same ingredients, strength, dosage form and route",
    "sole_din_owner_in_group": "True when that count is one. It does not show how many makers supply the owner",
    "site_link_status": "Always not_public_in_canada",
}


def field_type(values):
    values = [v for v in values if v is not None]
    if not values:
        return "any"
    if all(isinstance(v, bool) for v in values):
        return "boolean"
    if any(isinstance(v, bool) for v in values):
        return "any"
    for kind, name in ((int, "integer"), ((int, float), "number"), (list, "array"), (dict, "object")):
        if all(isinstance(v, kind) for v in values):
            return name
    if all(isinstance(v, str) for v in values):
        return "date" if all(re.fullmatch(r"\d{4}-\d{2}-\d{2}", v) for v in values) else "string"
    return "any"


def fields(records, descriptions):
    names = dict.fromkeys(name for row in records for name in row)
    return [
        dict(
            name=name,
            type=field_type([row.get(name) for row in records]),
            **({"description": descriptions[name]} if name in descriptions else {}),
        )
        for name in names
    ]


def canada_sources(folder):
    meta = json.loads((folder / "canada/meta.json").read_bytes())
    return [
        {"id": "hc_dpd", "name": "Health Canada Drug Product Database extract", "url": meta["dpd_source_url"]},
        {
            "id": "hc_cvdl",
            "name": "Health Canada Critical and Vulnerable Drug List",
            "url": meta["critical_list_source_url"],
        },
        {"id": "kneis_2025", "name": KNEIS_SOURCE, "url": KNEIS_URL},
    ]


def resource(folder, name, sources, fda_only):
    canadian = name in CANADA_FILES
    title, description, layout, licenses, ids = (CANADA_FILES if canadian else FILES)[name]
    path = folder / name
    raw = path.read_bytes()
    if path.suffix == ".csv":
        records = list(csv.DictReader(raw.decode().splitlines()))
        for row in records:
            row["annual_units"] = int(row["annual_units"])
    else:
        data = json.loads(raw)
        records = data if layout == "rows" else [data] if layout == "object" else list(data.values())
    if fda_only:
        licenses = ("government",)
        if name in REFERENCE_FILES:
            description = "Empty in a government-only build."
    used = [s for s in sources if ids is None or s["id"] in ids]
    return {
        "name": name.removesuffix(path.suffix).replace("_", "-").replace("/", "-"),
        "path": name,
        "title": title,
        "description": description,
        # Tabular tools can load arrays of records. The other files are nested JSON.
        **({"type": "table"} if layout == "rows" and records else {}),
        "format": path.suffix[1:],
        "mediatype": "text/csv" if path.suffix == ".csv" else "application/json",
        "encoding": "utf-8",
        "bytes": len(raw),
        "hash": "sha256:" + hashlib.sha256(raw).hexdigest(),
        "layout": layout,
        "record_count": data.get("n", 0) if name == "everyday.json" else len(records),
        "schema": {
            "$schema": TABLE_SCHEMA,
            # The profile requires at least one field, even for an empty table.
            "fields": fields(records, {**DESCRIPTIONS, **CANADA_DESCRIPTIONS} if canadian else DESCRIPTIONS) or [{"name": "id", "type": "any"}],
            "missingValues": [""],
        },
        "licenses": [LICENSES[key] for key in licenses],
        "sources": [{"title": s["name"], "path": s["url"]} for s in used],
    }


def descriptor(folder, meta):
    fda_only = meta["build_mode"] == "fda_only"
    sources = [s for s in meta["sources"] if s["url"].startswith("https://")]
    licenses = [k for k in (("government",) if fda_only else LICENSES) if k not in CANADIAN]
    resources = [resource(folder, name, sources, fda_only) for name in FILES]
    # A build into another folder, and the US government-only build, hold no Canadian files.
    if not fda_only and (folder / "canada").is_dir():
        canadian = canada_sources(folder)
        resources += [resource(folder, name, canadian, fda_only) for name in CANADA_FILES]
        sources += canadian
        licenses += ["canada", "canada_web", "kneis"]
    return {
        "$schema": PROFILE,
        "profile": PROFILE,  # The v1 name for $schema, kept for older readers.
        "name": "rxfootprint-government" if fda_only else "rxfootprint",
        "title": "RxFootprint: everyday US prescription drugs, factories and environmental evidence",
        "description": "Links everyday US prescription drug products and antibiotics to manufacturing sites and to public environmental evidence. "
        + ("The canada/ files list Canadian DINs, for which no factory is public. " if "canada" in licenses else "")
        + "Each resource lists the licenses of its inputs. Where several apply, meet all of them.",
        "version": VERSION,
        "created": meta["generated_at"],
        "keywords": ["pharmaceutical manufacturing", "environmental accountability", "antimicrobial resistance", "antibiotics", "EPA TRI", "NDC", "FEI", "PNEC"],
        "contributors": [{"title": "RxFootprint contributors", "roles": ["creator"]}],
        "licenses": [LICENSES[key] for key in licenses],
        "sources": [{"title": s["name"], "path": s["url"]} for s in sources],
        "resources": resources,
    }


def write(folder, meta):
    """Run last, after the US or the Canadian build. Every hash describes the file as published."""
    text = json.dumps(descriptor(folder, meta), indent=1, ensure_ascii=False, allow_nan=False)
    (folder / FILENAME).write_text(text + "\n", encoding="utf-8")
