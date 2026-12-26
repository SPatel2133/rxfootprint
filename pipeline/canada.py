"""Build the RxFootprint Canada files from Health Canada's Drug Product Database.

Run ``python3 -m pipeline.canada`` (add ``--refresh`` to download both sources again).

Canada publishes who holds each Drug Identification Number (DIN), never where the
drug is made. These files therefore carry a DIN owner, sometimes that owner's
company-level reporting, and no factory, inspection or certification field. ``FORBIDDEN`` is checked on every build.
"""

import argparse
import csv
import html
import io
import json
import re
import sys
import unicodedata
import zipfile
from collections import defaultdict
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path

from . import datapackage
from . import reference_data as ref
from . import sources as src

VERSION = datapackage.VERSION
DATA = Path(__file__).resolve().parents[1] / "web/public/data"
OUT = DATA / "canada"
DPD_URL = "https://www.canada.ca/content/dam/hc-sc/documents/services/drug-product-database/allfiles.zip"
DPD_CACHE = "hc_dpd_allfiles.zip"
DPD_INFO = "https://health-products.canada.ca/dpd-bdpp/info?lang=eng&code="
CVDL_URL = (
    "https://www.canada.ca/en/health-canada/services/drugs-health-products/drug-products/"
    "drug-shortages/critical-vulnerable-list.html"
)
CVDL_CACHE = "hc_critical_vulnerable_list.html"
SITE_LINK_STATUS = "not_public_in_canada"
ANTIMYCOBACTERIAL = "J04"
FORBIDDEN = {
    "factory_feis",
    "factories",
    "fei",
    "bsi_certified",
    "best_tier",
    "more_documented_alternatives",
    "manufacturer",
}

# DPD table: expected column count. The extract has no header row, so a changed
# layout must stop the build instead of shifting values into the wrong field.
TABLES = {
    "drug": 14,
    "status": 7,
    "ingred": 15,
    "comp": 18,
    "form": 4,
    "route": 4,
    "ther": 4,
    "schedule": 3,
}

# Words that name a salt, ester or hydrate of an active ingredient, or a DPD
# form of one. "procaine" is absent on purpose: penicillin G procaine has its own PNEC.
SALTS = {
    "sodium", "potassium", "calcium", "magnesium", "zinc", "silver", "disodium", "hydrochloride",
    "dihydrochloride", "phosphate", "sulfate", "sulphate", "palmitate", "2-palmitate", "axetil", "proxetil",
    "pivoxil", "medocaril", "mofetil", "monohydrate", "dihydrate", "trihydrate", "pentahydrate",
    "hemihydrate", "sesquihydrate", "hydrate", "anhydrous", "hemiethanolate", "hyclate", "lactobionate",
    "stearate", "ethylsuccinate", "estolate", "succinate", "tromethamine", "meglumine", "benzathine",
    "mesylate", "acetate", "undecylenate",
}
# Names Health Canada uses for ingredients that pnec_table.json spells differently.
# Colistimethate follows the DPD itself, which files it as "COLISTIN (COLISTIMETHATE SODIUM)".
CANADIAN_ALIASES = {
    "framycetin": "framycetine",
    "fusidate": "fusidic acid",
    "colistimethate": "colistin",
    "rifampin": "rifampicin",
    "penicillin g": "benzylpenicillin",
    "penicillin v": "phenoxymethylpenicillin",
    "cefalexin": "cephalexin",
    "sulphamethoxazole": "sulfamethoxazole",
    "sulphadiazine": "sulfadiazine",
}
ALIASES = {**ref.ALIASES, **CANADIAN_ALIASES}

PARENTERAL = {
    "INTRAVENOUS",
    "INTRAMUSCULAR",
    "SUBCUTANEOUS",
    "INTRATHECAL",
    "INTRAPERITONEAL",
    "INTRAPLEURAL",
    "INTRA-ARTICULAR",
    "INTRAVENTRICULAR",
    "PARENTERAL",
}
# Used only when the official page cannot be downloaded or no longer holds a
# readable table. Copied from the table at CVDL_URL, antibacterial entries only.
CURATED_CHECKED_AT = "2026-12-25"
CURATED_MODIFIED = "2026-04-13"
CURATED_CVDL = [
    ("amikacin", "parenteral"),
    ("amoxicillin", "oral"),
    ("ampicillin", "parenteral"),
    ("azithromycin", "parenteral"),
    ("cefazolin", "parenteral"),
    ("cefotaxime", "parenteral"),
    ("ceftazidime", "parenteral"),
    ("ceftobiprole", "parenteral"),
    ("ceftriaxone", "parenteral"),
    ("cefuroxime", "parenteral"),
    ("ciprofloxacin", "oral"),
    ("clindamycin", "parenteral"),
    ("cloxacillin", "parenteral"),
    ("colistin", "parenteral"),
    ("daptomycin", "parenteral"),
    ("ertapenem", "parenteral"),
    ("ethambutol", "oral"),
    ("isoniazid", "oral"),
    ("levofloxacin", "parenteral"),
    ("linezolid", "parenteral"),
    ("meropenem", "parenteral"),
    ("metronidazole", "parenteral"),
    ("penicillin G", "parenteral"),
    ("piperacillin and tazobactam", "parenteral"),
    ("pyrazinamide", "oral"),
    ("rifampin", "oral"),
    ("sulfamethoxazole and trimethoprim", "parenteral"),
    ("tigecycline", "parenteral"),
    ("vancomycin", "parenteral"),
]


# DIN owner as Health Canada writes it, matched exactly, to a company in companies.json. Checked 2026-12-26
# against each parent's subsidiary list, or because the owner carries the company's own name. Other owners
# stay unmatched. Novartis Canada is Novartis, not Sandoz.
CORPORATE_OWNERS = {
    "SANDOZ CANADA INCORPORATED": "sandoz",
    "TEVA CANADA LIMITED": "teva",
    "AURO PHARMA INC": "aurobindo",
    "EUGIA PHARMA INC.": "aurobindo",
    "FRESENIUS KABI CANADA LTD": "fresenius-kabi",
    "TARO PHARMACEUTICALS INC": "sun-pharma",  # Renamed Sun Pharma Canada Inc. on 1 April 2025.
    "SUN PHARMA CANADA INC": "sun-pharma",
    "HIKMA CANADA LIMITED": "hikma",
    "PFIZER CANADA ULC": "pfizer",
    "BGP PHARMA ULC": "viatris",
    "GLAXOSMITHKLINE INC": "gsk",
    "LUPIN PHARMA CANADA LIMITED": "lupin",
    "DR REDDY'S LABORATORIES LTD": "dr-reddys",
}
CORPORATE_NOTE = "Company-level reporting only — does not identify this DIN's factory."

# Kneis et al. (2025) targets for ingredients that have neither a WHO nor an AMRIA value. The method uses a much
# smaller factor than either, so these never join pnec_keys, a comparison or a ranking.
LITERATURE_PNEC = {
    "dalbavancin": (4.4, "standard", "Based on 23 species."),
    "delafloxacin": (
        0.94, "standard", "Based on 29 species. The lowest MIC sat at the bottom of the test scale and was extrapolated.",
    ),
    "rifabutin": (17, "high", "High uncertainty: only 2 organisms were tested, counted as 1 valid species."),
    "pyrazinamide": (1100, "high", "High uncertainty: only 1 organism, M. tuberculosis, was tested."),
}
LITERATURE_METHOD = (
    "Derived via Kneis et al. (2025) conversion factor 0.004 (equal to dividing by 250); does not use an assessment "
    "factor and is not directly comparable to WHO 2024 or AMRIA targets."
)


def warn(message):
    print(f"canada: {message}", file=sys.stderr)


# --- Sources ---------------------------------------------------------------


def cached(name, url, check, refresh=False):
    """Return a valid cached copy's path, downloading when it is absent or refreshed."""
    path = src.CACHE / name
    if path.exists() and not refresh:
        return path
    try:
        raw = src.download(url)
        check(raw)
    except (OSError, ValueError, zipfile.BadZipFile) as error:
        if not path.exists():
            raise
        warn(f"refresh failed for {url} ({error}). Using the cached copy.")
        return path
    src.CACHE.mkdir(parents=True, exist_ok=True)
    partial = path.with_name(path.name + ".part")
    partial.write_bytes(raw)
    partial.replace(path)
    return path


def read_dpd(raw):
    """Parse the extract into {table: rows} plus the date Health Canada built it."""
    tables = {}
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        names = set(archive.namelist())
        missing = sorted(f"{t}.txt" for t in TABLES if f"{t}.txt" not in names)
        if missing:
            raise ValueError(f"DPD extract lacks {', '.join(missing)}")
        for table, width in TABLES.items():
            text = archive.read(f"{table}.txt").decode("utf-8-sig")
            rows = [[c.strip() for c in r] for r in csv.reader(io.StringIO(text, newline="")) if r]
            if any(len(r) != width for r in rows):
                raise ValueError(f"DPD {table}.txt no longer has {width} columns")
            tables[table] = rows
        built = max(archive.getinfo(f"{t}.txt").date_time[:3] for t in TABLES)
    return tables, date(*built).isoformat()


def parse_cvdl(page):
    """Return [(ingredient, route)] and the page's modified date from the official table."""
    entries = []
    for row in re.findall(r"<tr\b[^>]*>(.*?)</tr>", page, re.DOTALL | re.IGNORECASE):
        cells = [
            " ".join(html.unescape(re.sub(r"<[^>]+>", " ", c)).split())
            for c in re.findall(r"<td\b[^>]*>(.*?)</td>", row, re.DOTALL | re.IGNORECASE)
        ]
        if len(cells) == 2 and all(cells):
            entries.append(tuple(cells))
    modified = re.search(r"<gcds-date-modified>\s*(\d{4}-\d\d-\d\d)", page)
    return entries, modified and modified[1]


def check_cvdl(raw):
    entries, _ = parse_cvdl(raw.decode("utf-8", "replace"))
    if len(entries) < 100 or not any(name.lower() == "ceftriaxone" for name, _ in entries):
        raise ValueError("Critical and Vulnerable Drug List table not found on the page")
    return entries


def critical_list(refresh=False):
    try:
        path = cached(CVDL_CACHE, CVDL_URL, check_cvdl, refresh)
        raw = path.read_bytes()
        entries = check_cvdl(raw)
        return {
            "entries": entries,
            "basis": "official_page_table",
            "modified": parse_cvdl(raw.decode("utf-8", "replace"))[1],
            "checked_at": date.fromtimestamp(path.stat().st_mtime).isoformat(),
        }
    except (OSError, ValueError) as error:
        warn(f"{error}. Using the curated Critical and Vulnerable Drug List of {CURATED_CHECKED_AT}.")
        return {
            "entries": CURATED_CVDL,
            "basis": "curated_snapshot",
            "modified": CURATED_MODIFIED,
            "checked_at": CURATED_CHECKED_AT,
        }


# --- Matching --------------------------------------------------------------


def fold(text):
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return " ".join(text.lower().split())


def canonical(name, keys=frozenset()):
    """Reduce a DPD ingredient name to its active moiety, spelled as in the PNEC table.

    The DPD writes "BASE (SALT)" or a bare name. Names match whole, never as a
    substring, so a new ingredient cannot inherit another one's limit.
    """
    match = re.fullmatch(r"(.+?)\s*\((.+)\)", fold(name))
    options = [match[1], match[2]] if match else [fold(name)]
    reduced = []
    for option in options:
        bare = " ".join(w for w in option.split() if w not in SALTS) or option
        reduced.append(ALIASES.get(bare, bare))
        for candidate in (option, ALIASES.get(option), reduced[-1]):
            if candidate in keys:
                return candidate
    return reduced[0]


def pnec_key(name, keys):
    found = canonical(name, keys)
    return found if found in keys else None


def critical_index(entries, keys):
    """Index the list by (set of ingredients, route), as Health Canada defines each entry."""
    index = {}
    for label, routes in entries:
        plain = re.sub(r"\s*\([^)]*\)", "", label)
        parts = frozenset(canonical(p, keys) for p in re.split(r",\s*(?:and\s+)?|\s+and\s+", plain) if p)
        for route in re.split(r"\s*,\s*", routes.lower()):
            index[parts, route] = label
    return index


def critical_match(ingredients, routes, index, keys):
    """A combination product matches only an entry naming the same combination."""
    names = frozenset(canonical(i, keys) for i in ingredients)
    kinds = [
        kind
        for kind, present in (("parenteral", routes & PARENTERAL), ("oral", "ORAL" in routes))
        if present and (names, kind) in index
    ]
    return (index[names, kinds[0]], kinds[0]) if kinds else None


# --- Records ---------------------------------------------------------------


def corporate_context(owner):
    slug = CORPORATE_OWNERS.get(owner)
    if not slug:
        return None
    return {
        "company_slug": slug,
        "company_name": ref.COMPANIES[slug][0],
        "reporting_channel": ref.COMPANIES[slug][4],
        "public_quantitative_reporting": slug in ref.QUANTIFIED,
        "note": CORPORATE_NOTE,
    }


def literature_pnec(ingredients, keys):
    """The Kneis value for a single-ingredient product with no WHO or AMRIA target."""
    name = canonical(ingredients[0]["name"], keys) if len(ingredients) == 1 else None
    if name not in LITERATURE_PNEC or name in keys:
        return None
    value, uncertainty, note = LITERATURE_PNEC[name]
    return {
        "ingredient": name,
        "pnec_res_ng_l": value,
        "source": datapackage.KNEIS_SOURCE,
        "source_url": datapackage.KNEIS_URL,
        "uncertainty": uncertainty,
        "uncertainty_note": note,
        "method_note": LITERATURE_METHOD,
    }


def marketed_human(tables):
    """{drug_code: drug row} for human products whose current status is MARKETED."""
    current = {r[0] for r in tables["status"] if r[1] == "Y" and r[2].upper() == "MARKETED"}
    return {r[0]: r for r in tables["drug"] if r[2].upper() == "HUMAN" and r[0] in current}


def valid_din(din):
    return isinstance(din, str) and len(din) == 8 and din.isascii() and din.isdigit()


def build_records(tables, keys, entries):
    keys = frozenset(keys)
    index = critical_index(entries, keys)
    products = marketed_human(tables)
    joined = {}
    for table in ("ingred", "comp", "form", "route", "ther", "schedule"):
        joined[table] = defaultdict(list)
        for row in tables[table]:
            if row[0] in products:
                joined[table][row[0]].append(row)

    def values(table, code, column):
        return sorted({r[column] for r in joined[table][code] if r[column]})

    records = []
    for code, drug in products.items():
        ingredients = [
            {
                "name": r[2],
                "strength": r[4],
                "strength_unit": r[5],
                "dosage_value": r[7],
                "dosage_unit": r[9],
                "pnec_key": pnec_key(r[2], keys),
            }
            for r in joined["ingred"][code]
        ]
        matched = sorted({i["pnec_key"] for i in ingredients if i["pnec_key"]})
        # A product can hold several ATC rows. A systemic antibacterial code leads.
        atc = sorted(
            {(r[1], r[2]) for r in joined["ther"][code] if r[1]},
            key=lambda x: (not x[0].startswith("J01"), x),
        )
        atc_code, atc_name = atc[0] if atc else ("", "")
        systemic = atc_code.startswith("J01")
        routes = values("route", code, 2)
        critical = critical_match([i["name"] for i in ingredients], set(routes), index, keys)
        # Tuberculosis drugs have their own ATC group and mostly no PNEC, so neither test above finds them.
        # The critical list also names antivirals and antifungals, which stay out.
        if not (systemic or matched or any(code.startswith(ANTIMYCOBACTERIAL) for code, _ in atc)):
            continue
        din = drug[3].zfill(8)
        if not valid_din(din):
            raise ValueError(f"DPD drug code {code} has an invalid DIN: {drug[3]!r}")
        owner = next((r for r in joined["comp"][code] if r[4].upper() == "DIN_OWNER"), None)
        if owner is None:
            raise ValueError(f"DIN {din} has no DIN owner")
        records.append(
            {
                "din": din,
                "drug_code": int(code),
                "brand_name": drug[4],
                "din_owner": owner[3],
                "din_owner_city": owner[11],
                "din_owner_province": owner[12],
                "din_owner_country": owner[13],
                "atc_code": atc_code,
                "atc_name": atc_name,
                "schedule": "; ".join(v.title() for v in values("schedule", code, 1)),
                "dosage_form": "; ".join(values("form", code, 2)),
                "route": "; ".join(routes),
                "ingredients": ingredients,
                "pnec_keys": matched,
                "literature_pnec": literature_pnec(ingredients, keys),
                "corporate_context": corporate_context(owner[3]),
                "is_systemic_j01": systemic,
                "critical_vulnerable": bool(critical),
                "critical_vulnerable_note": (
                    f"Listed on Health Canada Critical and Vulnerable Drug List ({critical[0]}, {critical[1]})"
                    if critical
                    else None
                ),
                "site_link_status": SITE_LINK_STATUS,
                "dpd_url": f"{DPD_INFO}{code}",
            }
        )
    mark_din_owners(records, keys)
    records.sort(key=lambda r: r["din"])
    check_records(records, keys)
    return records


CONTAINERS = {"", "VIAL", "CONTAINER", "BAG", "BOTTLE", "SYRINGE", "AMPOULE"}


def amount(ingredient):
    """One strength for the DPD's several spellings, such as "0.5 G/VIAL" and "500 MG/VIAL", or "0.3 %" and "0.3 %/W/V"."""
    unit, per = ingredient["strength_unit"].upper(), ingredient["dosage_unit"].upper()
    try:
        number = Decimal(ingredient["strength"].replace(",", ""))
        volume = Decimal(ingredient["dosage_value"].replace(",", "") or 1)
    except InvalidOperation:
        return ingredient["strength"], unit, ingredient["dosage_value"], per
    if unit in {"G", "MCG"}:
        number, unit = number * (1000 if unit == "G" else Decimal("0.001")), "MG"
    if "%" in unit:
        unit, per = "%", ""
    elif per == "ML" and volume:
        number /= volume
    elif per in CONTAINERS:
        per = ""
    return format(round(number, 6).normalize(), "f"), unit, per


def interchange_group(record, keys):
    """Ingredients with strength, dosage form and route, for counting owners. Injected routes count as one."""
    form = record["dosage_form"].upper()
    return (
        frozenset((canonical(i["name"], keys), amount(i)) for i in record["ingredients"]),
        "SOLUTION" if form == "LIQUID" else form,
        frozenset(src.route_classes(record["route"])),
    )


def mark_din_owners(records, keys):
    owners = defaultdict(set)
    for r in records:
        owners[interchange_group(r, keys)].add(r["din_owner"].casefold())
    for r in records:
        count = len(owners[interchange_group(r, keys)])
        r.update(sole_din_owner_in_group=count == 1, group_din_owner_count=count)


def check_records(records, keys):
    if len({r["din"] for r in records}) != len(records):
        raise ValueError("Duplicate DIN in the Canadian index")
    for r in records:
        nested = [*r["ingredients"], r["corporate_context"] or {}, r["literature_pnec"] or {}]
        leaked = FORBIDDEN & (set(r) | {k for part in nested for k in part})
        if leaked:
            raise ValueError(f"DIN {r['din']} carries a field Canada does not publish: {sorted(leaked)}")
        if not valid_din(r["din"]) or r["site_link_status"] != SITE_LINK_STATUS:
            raise ValueError(f"DIN {r['din']!r} breaks the Canadian record contract")
        if not set(r["pnec_keys"]) <= set(keys):
            raise ValueError(f"DIN {r['din']} has an unknown PNEC key")


def build_meta(tables, records, extract_date, critical, now=None):
    products = marketed_human(tables)
    prescription = {r[0] for r in tables["schedule"] if r[1].upper() == "PRESCRIPTION"}
    systemic = [r for r in records if r["is_systemic_j01"]]
    flagged = [r for r in records if r["critical_vulnerable"]]
    return {
        "generated_at": (now or datetime.now(timezone.utc)).isoformat(timespec="seconds"),  # noqa: UP017 (Python 3.9)
        "version": VERSION,
        "dpd_extract_date": extract_date,
        "dpd_source_url": DPD_URL,
        "dpd_license": "Open Government Licence - Canada",
        "critical_list_license": datapackage.THIRD_PARTY_TERMS["health_canada_critical_list"],
        "critical_list_source_url": CVDL_URL,
        "critical_list_checked_at": critical["checked_at"],
        "critical_list_modified": critical["modified"],
        "critical_list_basis": critical["basis"],
        "critical_list_match_method": (
            "Same set of active ingredients (salts removed) and same route group as a list entry. "
            "Combination products match only an entry naming that combination. "
            "Health Canada lists ingredients and routes, not DINs."
        ),
        "critical_list_entries_matched": sorted(
            {re.search(r"\((.+)\)$", r["critical_vulnerable_note"])[1] for r in flagged}
        ),
        "counts": {
            "total_marketed_human_dins": len(products),
            "total_marketed_rx_human_dins": len(prescription & products.keys()),
            "indexed_antibiotic_dins": len(records),
            "systemic_j01_dins": len(systemic),
            "j01_with_pnec": sum(bool(r["pnec_keys"]) for r in systemic),
            "unique_din_owners": len({r["din_owner"] for r in records}),
            "critical_vulnerable_dins": len(flagged),
            "sole_din_owner_dins": sum(r["sole_din_owner_in_group"] for r in records),
            "corporate_context_dins": sum(bool(r["corporate_context"]) for r in records),
            "corporate_context_owners": len({r["din_owner"] for r in records if r["corporate_context"]}),
            "literature_pnec_dins": sum(bool(r["literature_pnec"]) for r in records),
            "leading_zero_dins": sum(r["din"].startswith("0") for r in records),
        },
        "corporate_context_note": (
            "13 DIN owners are matched by exact name to a company in companies.json. " + CORPORATE_NOTE + " "
            "Owner counts use Health Canada's own names. Taro and Sun Pharma Canada are now one company, and Auro and Eugia "
            "share a parent, so the counts can overstate independent suppliers."
        ),
        "literature_pnec_source": {
            "name": datapackage.KNEIS_SOURCE,
            "url": datapackage.KNEIS_URL,
            "doi": "10.1093/ismejo/wraf172",
            "license": "CC BY 4.0",
            "method_note": LITERATURE_METHOD,
        },
        # Reviewed by hand. These notices have no machine-readable source.
        "transparency_status": {
            "del_database_status": (
                "Temporarily offline as of 18 December 2026 (Health Canada notice); "
                "initial inspection deficiencies discontinued 21 October 2026"
            ),
            "del_checked_at": "2026-12-25",
            "del_source_url": (
                "https://www.canada.ca/en/health-canada/services/"
                "inspecting-monitoring-drug-health-products/drug-health-product-inspections.html"
            ),
            "npri_antibiotic_count": 0,
            "npri_note": (
                "ECCC NPRI removed tetracycline hydrochloride for 2016; "
                "no antibiotics are currently reportable under NPRI"
            ),
            "npri_source_url": (
                "https://www.canada.ca/en/environment-climate-change/services/"
                "national-pollutant-release-inventory/public-consultations/proposals-changes/"
                "proposed-substances-deletions-2016.html"
            ),
            "carss_2024_retail_rx": 24400000,
            "carss_source_url": "https://health-infobase.canada.ca/carss/amu-community-sector.html",
        },
        "sample_formulary_note": (
            "Real marketed DINs with illustrative annual units. "
            "Two DINs lack their leading zeros on purpose, as spreadsheets often save them."
        ),
    }


def strength_label(record):
    parts = []
    for i in record["ingredients"]:
        part = f"{i['strength']} {i['strength_unit']}".strip()
        if i["dosage_unit"]:
            part += f"/{i['dosage_value']} {i['dosage_unit']}".replace("/ ", "/")
        parts.append(part)
    return " + ".join(parts)


# DIN as a hospital spreadsheet might hold it, then illustrative annual units.
SAMPLE = [
    ("2292270", 18500),
    ("406716", 12800),
    ("02108127", 9400),
    ("02402084", 7200),
    ("02462893", 4100),
    ("02409356", 260),
    ("02467496", 850),
    ("02291924", 320),
    ("02139375", 6300),
    ("02220288", 1900),
    ("02367424", 3600),
    ("02244849", 140),
    ("02238830", 2200),
    ("02437120", 1150),
    ("02126710", 2700),
    ("02529459", 480),
    ("02353326", 5300),
    ("02470462", 1650),
]


def sample_csv(records):
    by_din = {r["din"]: r for r in records}
    stream = io.StringIO()
    writer = csv.writer(stream, lineterminator="\n")
    writer.writerow(["din", "drug_name", "annual_units"])
    for din, units in SAMPLE:
        record = by_din.get(din.zfill(8))
        if record is None:
            raise ValueError(f"Sample DIN {din} is no longer indexed. Replace it in SAMPLE.")
        writer.writerow([din, f"{record['brand_name']} {strength_label(record)}", units])
    return stream.getvalue()


def dump(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n"


def build(refresh=False, out=OUT):
    keys = {r["generic_name"] for r in json.loads((DATA / "pnec_table.json").read_bytes())}
    raw = cached(DPD_CACHE, DPD_URL, read_dpd, refresh).read_bytes()
    tables, extract_date = read_dpd(raw)
    critical = critical_list(refresh)
    records = build_records(tables, keys, critical["entries"])
    meta = build_meta(tables, records, extract_date, critical)
    # Render everything first so a failure leaves the published files untouched.
    files = {
        "drugs.json": dump(records),
        "meta.json": json.dumps(meta, ensure_ascii=False, indent=2) + "\n",
        "sample_formulary.csv": sample_csv(records),
    }
    out.mkdir(parents=True, exist_ok=True)
    for name, text in files.items():
        # Bytes keep "\n" on every platform. write_text() takes no newline argument before Python 3.10.
        (out / name).write_bytes(text.encode("utf-8"))
    return records, meta


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--refresh", action="store_true", help="download both Health Canada sources again")
    args = parser.parse_args(argv)
    _, meta = build(args.refresh)
    # The descriptor holds a checksum of every published file, these three included.
    datapackage.write(DATA, json.loads((DATA / "meta.json").read_bytes()))
    print(json.dumps({"extract": meta["dpd_extract_date"], **meta["counts"]}, indent=2))


if __name__ == "__main__":
    main()
