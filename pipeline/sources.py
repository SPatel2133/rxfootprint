"""Public data acquisition and joins. No API keys or third party libraries."""

import csv
import io
import json
import re
import time
import zipfile
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from urllib.request import Request, urlopen

CACHE = Path(__file__).resolve().parent / ".cache"
EPA = "https://echodata.epa.gov/echo/echo_rest_services."
ECHO_NAICS = ("325411", "325412")
# Column IDs from echo_rest_services.metadata?output=JSON. Keep the required
# snapshot schema and the get_qid request in sync.
ECHO_COLUMNS = {
    "FacName": 1,
    "FacStreet": 2,
    "FacCity": 3,
    "FacState": 4,
    "FacZip": 5,
    "RegistryID": 6,
    "FacNAICSCodes": 17,
    "FacSNCFlg": 36,
    "FacFormalActionCount": 56,
    "CAAFormalActionCount": 58,
    "CWAFormalActionCount": 59,
    "RCRAFormalActionCount": 60,
    "SDWAFormalActionCount": 61,
    "FacTotalPenalties": 62,
    "CAAQtrsWithNC": 114,
    "CAAHpvFlag": 115,
    "CWAQtrsWithNC": 125,
    "CWASNCFlag": 126,
    "RCRAQtrsWithNC": 135,
    "RCRASNCFlag": 136,
    "SDWASNCFlag": 137,
    "SDWAQtrsWithNC": 186,
}
ECHO_SNC = {"CAA": "CAAHpvFlag", "CWA": "CWASNCFlag", "RCRA": "RCRASNCFlag", "SDWA": "SDWASNCFlag"}
FILES = {
    "ndc.csv": (
        "propublica_rx_inspector",
        "ProPublica Rx Inspector",
        "https://raw.githubusercontent.com/propublica/rx-inspector-data/main/ndc_fei.csv",
    ),
    "ndc.zip": (
        "openfda_ndc",
        "FDA NDC Directory",
        "https://download.open.fda.gov/drug/ndc/drug-ndc-0001-of-0001.json.zip",
    ),
    "decrs.zip": ("fda_decrs", "FDA DECRS", "https://www.accessdata.fda.gov/cder/drls_reg.zip"),
    "orange.zip": ("orange_book", "FDA Orange Book", "https://www.fda.gov/media/76860/download"),
    "who.csv": (
        "who_pqp",
        "WHO Prequalification — finished products",
        "https://extranet.who.int/prequal/medicines/prequalified/finished-pharmaceutical-products/export?page&_format=csv",
    ),
    "echo.json": (
        "epa_echo",
        "US EPA ECHO",
        EPA + f"get_facilities?p_ncs={','.join(ECHO_NAICS)}&output=JSON",
    ),
}


def download(url):
    with urlopen(Request(url, headers={"User-Agent": "RxFootprint/1.0 public data ETL"}), timeout=120) as r:
        return r.read()


def echo_naics(row):
    codes = set(re.findall(r"\b\d{6}\b", row["FacNAICSCodes"] or ""))
    return [code for code in ECHO_NAICS if code in codes]


def complete_echo(rows):
    if not isinstance(rows, list):
        return False
    ids, exclusive = set(), set()
    for row in rows:
        if not isinstance(row, dict) or not ECHO_COLUMNS.keys() <= row.keys():
            return False
        rid = row["RegistryID"]
        if not isinstance(rid, str) or not rid or rid in ids or not isinstance(row["FacNAICSCodes"], str):
            return False
        codes = echo_naics(row)
        if not codes:
            return False
        ids.add(rid)
        if len(codes) == 1:
            exclusive.add(codes[0])
    # A single-industry export can also contain facilities with both codes.
    return exclusive == set(ECHO_NAICS)


def echo_export(url):
    result = json.loads(download(url))["Results"]
    count = int(result["QueryRows"])
    rows = []
    columns = ",".join(map(str, ECHO_COLUMNS.values()))
    for page in range(1, (count + 4999) // 5000 + 1):
        page_url = (
            EPA + f"get_qid?qid={result['QueryID']}&output=JSON"
            f"&qcolumns={columns}&pageno={page}&responseset=5000"
        )
        data = json.loads(download(page_url))["Results"]
        if int(data["QueryRows"]) != count:
            raise ValueError("ECHO query ID changed")
        rows.extend(data["Facilities"])
    if len(rows) != count or not complete_echo(rows):
        raise ValueError("Incomplete ECHO response")
    return json.dumps(rows).encode()


def acquire(name, refresh=False):
    path = CACHE / name
    if not refresh and path.exists():
        if name != "echo.json":
            return
        try:
            if complete_echo(json.loads(path.read_bytes())):
                return
        except ValueError:
            pass  # Replace a truncated snapshot only after validating its replacement.
    CACHE.mkdir(exist_ok=True)
    url = FILES[name][2]
    print("Fetching", url, flush=True)
    for attempt in range(3):
        try:
            buf = echo_export(url) if name == "echo.json" else download(url)
            if name.endswith(".zip") and not zipfile.is_zipfile(io.BytesIO(buf)):
                raise ValueError("Expected ZIP")
            if name.endswith(".csv") and b"," not in buf.split(b"\n", 1)[0]:
                raise ValueError("Expected CSV")
            temp = path.with_suffix(path.suffix + ".part")
            temp.write_bytes(buf)
            temp.replace(path)
            return
        except (OSError, KeyError, ValueError):
            if attempt == 2:
                raise
            time.sleep(2**attempt)


def date_of(name):
    return datetime.fromtimestamp((CACHE / name).stat().st_mtime, timezone.utc).date().isoformat()  # noqa: UP017 (Python 3.9)


def provenance(name, method):
    return {
        "source_name": FILES[name][1],
        "source_url": FILES[name][2],
        "retrieved_at": date_of(name),
        "linkage_method": method,
    }


def csv_rows(name):
    with (CACHE / name).open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def registrations():
    with zipfile.ZipFile(CACHE / "decrs.zip") as z:
        rows = z.read("drls_reg.txt").decode("cp1252").splitlines()
    if rows[0].split("\t")[5].strip() != "OPERATIONS":
        raise ValueError("Unexpected FDA DECRS layout")
    result = {}
    for line in rows[1:]:
        cols = [v.strip() for v in line.split("\t")]
        if len(cols) < 14 or not cols[0].isdigit() or cols[13] == "Y":
            continue
        # Never copy personal contact fields.
        operations = [op.strip() for op in cols[5].split(";") if op.strip()]
        result[str(int(cols[0]))] = (cols[2], cols[3], operations)
    return result


def address_parts(raw):
    if not raw:
        return None, None, None, None
    # FDA formats addresses from the right as city, region postal, country.
    normalized = raw.replace("Korea, South (KOR)", "South Korea (KOR)")
    normalized = re.sub(r",\s*,", ",", normalized)
    parts = [i.strip() for i in normalized.rsplit(",", 3)]
    if len(parts) != 4:
        return raw, None, None, None
    street, city, region, _ = parts
    us = re.fullmatch(r"(.+?) \(([A-Z]{2})\) (\d{5})(?:-\d+)?", region)
    if us:
        return street.rstrip(","), city, us[1], (us[2], us[3])
    region = re.sub(r"(?:^|\s)(?:[A-Z]{1,3}-)?\d[\d -]*$", "", region).strip()
    region = re.sub(
        r"(?:^|\s)(?:[A-Z]\d[A-Z] ?\d[A-Z]\d|[A-Z]{1,2}\d[\dA-Z]? [A-Z0-9]{3,4}|\d{4} [A-Z]{2}|[A-Z]\d{4})$",
        "",
        region,
    ).strip(" -")
    if region in {"NA", "/", "P.O. Box", "City of", "Select State"} or any(c.isdigit() for c in region):
        region = None
    if city.startswith("Austria ") and " or " in street:
        # Registration lists two places. Keep the full address, not a guessed city.
        return raw, None, None, None
    return street.rstrip(","), city or None, region or None, None


def words(s):
    return re.findall(r"[a-z0-9]+", (s or "").lower())


def firm(s):
    tokens = words(s)
    while tokens and tokens[-1] in {
        "inc",
        "incorporated",
        "llc",
        "corp",
        "corporation",
        "co",
        "company",
        "ltd",
        "lp",
    }:
        tokens.pop()
    return tuple(tokens)


STREET = {
    "street": "st",
    "road": "rd",
    "avenue": "ave",
    "boulevard": "blvd",
    "highway": "hwy",
    "lane": "ln",
    "drive": "dr",
    "court": "ct",
    "place": "pl",
    "parkway": "pkwy",
    "north": "n",
    "east": "e",
    "west": "w",
    "south": "s",
    "route": "rte",
    "suite": "ste",
}


def epa_key(name, street, city, state, zipcode):
    return (
        firm(name),
        tuple(STREET.get(w, w) for w in words(street)),
        tuple(words(city)),
        state,
        (zipcode or "")[:5],
    )


def echo_index(rows):
    matches = {}
    for r in rows:
        key = epa_key(*(r["Fac" + k] for k in ("Name", "Street", "City", "State", "Zip")))
        if all(key):
            matches[key] = r if key not in matches else None  # ambiguous
    return matches


def echo_match(index, name, street, city, state_zip):
    if not state_zip:
        return None
    row = index.get(epa_key(name, street, city, *state_zip))
    if not row:
        return None

    def number(field):
        value = row[field]
        if value in ("NA", "N/A", None, ""):
            return None
        return int(str(value).replace("$", "").replace(",", ""))

    rid = row["RegistryID"]
    data = provenance("echo.json", "EPA_ADDRESS_MATCH")
    data.update(
        registry_id=rid,
        fac_name=row["FacName"],
        naics_codes=echo_naics(row),
        # Facility-wide actions cannot establish which program was involved.
        programs_flagged=[
            program
            for program, snc in ECHO_SNC.items()
            if (number(program + "QtrsWithNC") or 0) > 0
            or row[snc] == "Y"
            or (number(program + "FormalActionCount") or 0) > 0
        ],
        significant_noncompliance={"Y": True, "N": False}.get(row.get("FacSNCFlg")),
        cwa_qtrs_in_nc=number("CWAQtrsWithNC"),
        rcra_qtrs_in_nc=number("RCRAQtrsWithNC"),
        formal_actions_5yr=number("FacFormalActionCount"),
        penalties_5yr_usd=number("FacTotalPenalties"),
        match_confidence="exact_city_name",
        source_url="https://echo.epa.gov/detailed-facility-report?fid=" + rid,
    )
    return data


def normalized_strength(value):
    """Match equivalent FDA spellings without conflating amounts and concentrations."""
    if not value:
        return None
    # The Orange Book appends "**See ..." footnotes to some strengths.
    value = value.lower().split("**", 1)[0]
    value = re.sub(r"(?<=\d),(?=\d{3}\b)", "", value)
    value = re.sub(r"\b(?:eq|base|tartrate)\b|/vial\b", "", value)
    value = re.sub(r"\s+", "", value).replace(";", "+")
    value = re.sub(r"/1(?![\d.a-z])", "", value)

    def milligrams(match):
        factor = {"g": 1000, "gm": 1000, "mg": 1, "mcg": "0.001", "ug": "0.001"}
        amount = Decimal(match[1]) * Decimal(factor[match[2]])
        return format(amount.normalize(), "f") + "mg"

    return re.sub(r"(?:^|(?<=\+))(\d*\.?\d+)(gm?|mg|mcg|ug)\b", milligrams, value)


def orange_rows():
    with zipfile.ZipFile(CACHE / "orange.zip") as z:
        rows = z.read("products.txt").decode("cp1252").splitlines()
    return list(csv.DictReader(rows, delimiter="~"))


def orange_key(row):
    app = {"A": "ANDA-", "N": "NDA-"}[row["Appl_Type"]] + row["Appl_No"]
    return app, normalized_strength(row["Strength"])


def te_codes(rows=None):
    """Reject conflicts, including mixed marketed/withdrawn rows at the same strength."""
    ratings = {}
    for row in orange_rows() if rows is None else rows:
        code = row["TE_Code"].strip() if row["Type"] in {"RX", "OTC"} else ""
        ratings.setdefault(orange_key(row), set()).add((row["DF;Route"], code))
    result = {}
    for key, values in ratings.items():
        if key[1] and len(values) == 1:
            _, code = next(iter(values))
            if code:
                result[key] = code
    return result


def discontinued_keys(rows):
    """A fully discontinued application is excluded even if FDA strength text differs."""
    active, retired = set(), set()
    for row in rows:
        if row["Type"] == "DISCN":
            retired.add(orange_key(row))
        elif row["Type"] in {"RX", "OTC"}:
            active.add(orange_key(row))
    inactive_apps = {app for app, _ in retired} - {app for app, _ in active}
    return (retired - active) | {(app, None) for app in inactive_apps}


def ndc_directory():
    # Stream objects to avoid expanding the entire directory into RAM.
    with zipfile.ZipFile(CACHE / "ndc.zip") as z:
        filename = next(n for n in z.namelist() if n.endswith(".json"))
        with z.open(filename) as f:
            record = []
            for line in f:
                if line == b"    {\n":
                    record = [line]
                elif record:
                    record.append(line)
                    if line.rstrip() == b"    }" or line.rstrip() == b"    },":
                        yield json.loads(b"".join(record).rstrip().rstrip(b","))
                        record = []
