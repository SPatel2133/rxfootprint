"""Describe the published files as a Frictionless Data Package v2 (https://datapackage.org)."""

import csv
import hashlib
import json
import re

PROFILE = "https://datapackage.org/profiles/2.0/datapackage.json"
TABLE_SCHEMA = "https://datapackage.org/profiles/2.0/tableschema.json"
VERSION = "7.0.0"
FILENAME = "datapackage.json"

GOVERNMENT = {
    "name": "other-pd",
    "path": "https://www.usa.gov/government-works",
    "title": "US government data (FDA, DailyMed, EPA, CMS), generally US public domain. "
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
LICENSES = {
    "government": GOVERNMENT,
    "propublica": PROPUBLICA,
    "who": WHO,
    "amria": AMRIA,
    "bsi": BSI,
    "atmf": ATMF,
    "canada": CANADA,
    "canada_web": CANADA_WEB,
}
CANADIAN = {"canada", "canada_web"}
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
    "health_canada_dpd": "Health Canada Drug Product Database. Contains information licensed under the Open Government "
    "Licence – Canada.",
    "health_canada_critical_list": "Health Canada Critical and Vulnerable Drug List web page. Canada.ca default terms: "
    "noncommercial reproduction with attribution. Commercial use needs permission. Not under the Open Government Licence.",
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
            "Every active FDA-listed prescription antibiotic and selected high-volume drugs, with linked factories, "
            "evidence tiers, Orange Book groups, Medicaid volume and discharge targets. Unset optional flags are left out."
        ),
        "rows",
        ("government", "propublica", "who", "amria", "bsi", "atmf"),
        ("openfda_ndc", "propublica_rx_inspector", "dailymed_spl", "orange_book", "who_pnec", "amria_pnec", "bsi_directory", "cms_medicaid_sdud"),
    ),
    "factories.json": (
        "Factories",
        (
            "Establishments keyed by FDA Establishment Identifier (FEI), with registration status, EPA, BSI and regional evidence, "
            "and Indian pollution board orders."
        ),
        "keyed by fei",
        ("government", "propublica", "bsi", "atmf", "who", "amria"),
        ("fda_decrs", "propublica_rx_inspector", "dailymed_spl", "epa_echo", "bsi_directory", "ngt_oa_24_2023"),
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
        "Company-level disclosure, certificates and product link counts. Company evidence never certifies a site or product.",
        "rows",
        ("propublica", "government", "atmf", "bsi", "amria", "who"),
        ("amr_benchmark", "amria_membership", "bsi_directory", "who_pqp", "propublica_rx_inspector"),
    ),
    "hotspots.json": (
        "Regional studies",
        "Published measurements for three manufacturing regions. Regional context only, never attributed to a factory.",
        "rows",
        ("who", "amria", "propublica"),
        None,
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
            "owners hold the same ingredient, strength, form and route. "
            "Canada publishes no factory for a DIN, so there is none here."
        ),
        "rows",
        ("canada", "canada_web"),
        ("hc_dpd", "hc_cvdl"),
    ),
    "canada/meta.json": (
        "Canadian build metadata",
        "Extract date, counts, list-matching method, sources and hand-reviewed transparency notices.",
        "object",
        ("canada", "canada_web"),
        ("hc_dpd", "hc_cvdl"),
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
REFERENCE_FILES = {"companies.json", "hotspots.json", "pnec_table.json"}
DESCRIPTIONS = {
    "ndc": "FDA product NDC (labeler and product segments)",
    "fei": "FDA Establishment Identifier",
    "best_tier": "Strongest evidence tier among the linked factories",
    "tier": "Evidence tier for this establishment",
    "factories": (
        "Linked establishments. DAILYMED_SPL marks sites the current label names by ID, DAILYMED_SPL_SOURCE those its "
        "verified source label names. unconfirmed_address_match marks a site known only from an address match, which sets no "
        "EPA or regional flag"
    ),
    "has_more_documented_option": "Whether more_documented_alternatives lists anything. Missing means no",
    "has_regulatory_order": "A site tied to the product by ID has an Indian tribunal or board order. Missing means none matched",
    "hotspot_linked": "A site tied to the product by ID is in a studied region, or a filing says it sends wastewater to a shared plant in one",
    "shared_anda_labeler_count": "Labelers in this index selling this product's exact FDA application, its own labeler included",
    "registration_active": "Listed in FDA's current registration file with an expiration date not yet passed at build time",
    "registration_expiration_date": "Expiration date in FDA's registration file. Null when the site is not listed there",
    "registered_factories": "Linked sites with a current FDA registration",
    "unregistered_factories": "Linked sites without one, known from historical links",
    "public_quantitative_reporting": "Whether the company itself publishes compliance results against antibiotic limits",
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
    "wastewater_destination": "Where a filing says the site sends its wastewater",
    "direct_declarations": "Operations declared on this product's own label",
    "source_declarations": "Operations on the label of the repackager's source product",
    "studies": "Published regional measurements",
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
        "record_count": len(records),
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
        licenses += ["canada", "canada_web"]
    return {
        "$schema": PROFILE,
        "profile": PROFILE,  # The v1 name for $schema, kept for older readers.
        "name": "rxfootprint-government" if fda_only else "rxfootprint",
        "title": "RxFootprint: antibiotic products, factories and environmental evidence",
        "description": "Links US drug products to manufacturing sites and to public evidence on antibiotic discharge. "
        + ("The canada/ files list Canadian DINs, for which no factory is public. " if "canada" in licenses else "")
        + "Each resource lists the licenses of its inputs. Where several apply, meet all of them.",
        "version": VERSION,
        "created": meta["generated_at"],
        "keywords": ["antimicrobial resistance", "antibiotics", "pharmaceutical manufacturing", "NDC", "FEI", "PNEC"],
        "contributors": [{"title": "RxFootprint contributors", "roles": ["creator"]}],
        "licenses": [LICENSES[key] for key in licenses],
        "sources": [{"title": s["name"], "path": s["url"]} for s in sources],
        "resources": resources,
    }


def write(folder, meta):
    """Run last, after the US or the Canadian build. Every hash describes the file as published."""
    text = json.dumps(descriptor(folder, meta), indent=1, ensure_ascii=False, allow_nan=False)
    (folder / FILENAME).write_text(text + "\n", encoding="utf-8")
