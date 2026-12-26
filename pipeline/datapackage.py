"""Describe the published files as a Frictionless Data Package v2 (https://datapackage.org)."""

import csv
import hashlib
import json
import re

PROFILE = "https://datapackage.org/profiles/2.0/datapackage.json"
TABLE_SCHEMA = "https://datapackage.org/profiles/2.0/tableschema.json"
VERSION = "6.0.0"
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
    "title": "Creative Commons Attribution-NonCommercial-ShareAlike 3.0 IGO (WHO 2024 guidance)",
}
LICENSES = {"government": GOVERNMENT, "propublica": PROPUBLICA, "who": WHO}

# file: title, description, layout, licenses, source IDs in meta.json
FILES = {
    "meta.json": (
        "Build metadata",
        "Counts, label coverage, sources with checksums, licensing and shared notices.",
        "object",
        ("government", "propublica", "who"),
        None,
    ),
    "search_index.json": (
        "Searchable products",
        (
            "Every active FDA-listed prescription antibiotic and selected high-volume drugs, with linked factories, "
            "evidence tiers, Orange Book groups, Medicaid volume and discharge targets. Unset optional flags are left out."
        ),
        "rows",
        ("government", "propublica", "who"),
        ("openfda_ndc", "propublica_rx_inspector", "dailymed_spl", "orange_book", "who_pnec", "amria_pnec", "bsi_directory", "cms_medicaid_sdud"),
    ),
    "factories.json": (
        "Factories",
        (
            "Establishments keyed by FDA Establishment Identifier (FEI), with registration, EPA, BSI and regional evidence, "
            "and Indian pollution board orders."
        ),
        "keyed by fei",
        ("government", "propublica"),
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
        ("propublica", "government"),
        ("amr_benchmark", "amria_membership", "bsi_directory", "who_pqp", "propublica_rx_inspector"),
    ),
    "hotspots.json": (
        "Regional studies",
        "Published measurements for three manufacturing regions. Regional context only, never attributed to a factory.",
        "rows",
        ("who", "propublica"),
        None,
    ),
    "pnec_table.json": (
        "Discharge targets",
        "Predicted no-effect concentrations (PNECs) in ng/L from WHO 2024 Annex 1 and AMR Industry Alliance Table 1.",
        "rows",
        ("who",),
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
# These describe results that the government-only build leaves empty.
REFERENCE_FILES = {"companies.json", "hotspots.json", "pnec_table.json"}
DESCRIPTIONS = {
    "ndc": "FDA product NDC (labeler and product segments)",
    "fei": "FDA Establishment Identifier",
    "best_tier": "Strongest evidence tier among the linked factories",
    "tier": "Evidence tier for this establishment",
    "factories": "Linked establishments. linkage_method DAILYMED_SPL marks sites added from the current label",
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
    "more_documented_alternatives": "AB-rated equivalents whose every linked site is better documented",
    "label_prose_maker": "Maker named in the label text. An unverified statement, never a site link",
    "regulatory_orders": "Orders matched by hand from Indian tribunal filings. Permit compliance, not antibiotic measurements",
    "wastewater_destination": "Where a filing says the site sends its wastewater",
    "disclosure_gap_pct": "Share of antibiotic product-to-site links without a matching BSI scope",
    "direct_declarations": "Operations declared on this product's own label",
    "source_declarations": "Operations on the label of the repackager's source product",
    "studies": "Published regional measurements",
    "annual_units": "Illustrative volume, not a real purchase quantity",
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


def fields(records):
    names = dict.fromkeys(name for row in records for name in row)
    return [
        dict(
            name=name,
            type=field_type([row.get(name) for row in records]),
            **({"description": DESCRIPTIONS[name]} if name in DESCRIPTIONS else {}),
        )
        for name in names
    ]


def resource(path, sources, fda_only):
    title, description, layout, licenses, ids = FILES[path.name]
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
        if path.name in REFERENCE_FILES:
            description = "Empty in a government-only build."
    used = [s for s in sources if ids is None or s["id"] in ids]
    return {
        "name": path.stem.replace("_", "-"),
        "path": path.name,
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
            "fields": fields(records) or [{"name": "id", "type": "any"}],
            "missingValues": [""],
        },
        "licenses": [LICENSES[key] for key in licenses],
        "sources": [{"title": s["name"], "path": s["url"]} for s in used],
    }


def descriptor(folder, meta):
    fda_only = meta["build_mode"] == "fda_only"
    sources = [s for s in meta["sources"] if s["url"].startswith("https://")]
    return {
        "$schema": PROFILE,
        "profile": PROFILE,  # The v1 name for $schema, kept for older readers.
        "name": "rxfootprint-government" if fda_only else "rxfootprint",
        "title": "RxFootprint: antibiotic products, factories and environmental evidence",
        "description": "Links US drug products to manufacturing sites and to public evidence on antibiotic "
        "discharge. Each resource lists the licenses of its inputs. Where several apply, meet all of them.",
        "version": VERSION,
        "created": meta["generated_at"],
        "keywords": ["antimicrobial resistance", "antibiotics", "pharmaceutical manufacturing", "NDC", "FEI", "PNEC"],
        "contributors": [{"title": "RxFootprint contributors", "roles": ["creator"]}],
        "licenses": [LICENSES[key] for key in (("government",) if fda_only else LICENSES)],
        "sources": [{"title": s["name"], "path": s["url"]} for s in sources],
        "resources": [resource(folder / name, sources, fda_only) for name in FILES],
    }


def write(folder, meta):
    """Run last. Every hash describes the file as published."""
    text = json.dumps(descriptor(folder, meta), indent=1, ensure_ascii=False, allow_nan=False)
    (folder / FILENAME).write_text(text + "\n", encoding="utf-8")
