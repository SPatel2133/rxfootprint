"""Public data acquisition and joins. No API keys or third party libraries."""

import csv
import io
import json
import math
import re
import time
import zipfile
from datetime import datetime, timezone
from decimal import Decimal, DecimalException
from fractions import Fraction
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


def historical_links():
    """ProPublica rows. A few FEIs carry leading zeros there and none in FDA's registrations."""
    return [dict(row, fei=row["fei"].lstrip("0")) for row in csv_rows("ndc.csv")]


def active_registrations():
    """Every non-excluded DECRS row, in file order, with a normalized FEI."""
    with zipfile.ZipFile(CACHE / "decrs.zip") as z:
        rows = z.read("drls_reg.txt").decode("cp1252").splitlines()
    if rows[0].split("\t")[5].strip() != "OPERATIONS":
        raise ValueError("Unexpected FDA DECRS layout")
    for line in rows[1:]:
        cols = [v.strip() for v in line.split("\t")]
        if len(cols) >= 14 and cols[0].isdigit() and cols[13] != "Y":
            yield str(int(cols[0])), cols, {op.strip() for op in cols[5].split(";") if op.strip()}


def registration_rows(keep_address=None):
    """Prefer the last manufacturing row. Preserve an address-specific match on the last active row."""
    last, plants, operations = {}, {}, {}
    for fei, cols, declared in active_registrations():
        last[fei] = cols
        operations.setdefault(fei, set()).update(declared)
        if declared & {"MANUFACTURE", "API MANUFACTURE"}:
            plants[fei] = cols
    for fei, cols in last.items():
        plant = plants.get(fei, cols)
        if plant is not cols and not (keep_address and keep_address(fei, cols[2], cols[3])):
            last[fei] = plant
        # Operations describe the FEI as a whole. Name, address and expiration stay on one row.
        last[fei][5] = "; ".join(sorted(operations[fei]))
    return last


def registrations(rows=None):
    # Never copy personal contact fields.
    if rows is None:
        rows = registration_rows()
    return {
        fei: (cols[2], cols[3], [op.strip() for op in cols[5].split(";") if op.strip()])
        for fei, cols in rows.items()
    }


def manufacturing_sites():
    """Only a declaration of MANUFACTURE can corroborate a finished-product label."""
    return {fei for fei, _, operations in active_registrations() if "MANUFACTURE" in operations}


def registration_expirations(rows=None):
    """ISO expiration date from the same row as the displayed address."""
    if rows is None:
        rows = registration_rows()
    result = {}
    for fei, cols in rows.items():
        found = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{4})", cols[4])
        result[fei] = f"{found[3]}-{int(found[1]):02}-{int(found[2]):02}" if found else None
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
        # Registry IDs are strings, so they never collide with the address keys. Reviewed matches use them.
        if registry_id := r.get("RegistryID"):
            matches[registry_id] = r
    return matches


def echo_match(index, name, street, city, state_zip):
    if not state_zip:
        return None
    row = index.get(epa_key(name, street, city, *state_zip))
    return echo_record(row, "EPA_ADDRESS_MATCH", "exact_city_name") if row else None


def echo_record(row, method, confidence):
    def number(field):
        value = row[field]
        if value in ("NA", "N/A", None, ""):
            return None
        return int(str(value).replace("$", "").replace(",", ""))

    rid = row["RegistryID"]
    data = provenance("echo.json", method)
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
        match_confidence=confidence,
        source_url="https://echo.epa.gov/detailed-facility-report?fid=" + rid,
    )
    return data


def normalized_strength(value):
    """Match equivalent FDA spellings without conflating amounts and concentrations."""
    if not value:
        return None
    # The Orange Book appends "**See ..." footnotes to some strengths.
    value = value.lower().split("**", 1)[0]
    # Match the whole grouped integer, never part of a decimal comma or malformed group.
    mass_unit = r"(?:gm?|mg|mcg|ug)\b"
    value = re.sub(
        rf"(?<![\d.,])[1-9]\d{{0,2}}(?:,\d{{3}})+(?=\s|$|\.\d|{mass_unit})",
        lambda match: match[0].replace(",", ""),
        value,
    )
    value = re.sub(r"\b(?:eq|base|tartrate)\b|/vial\b", "", value)
    value = re.sub(r"\s+", "", value).replace(";", "+")
    value = re.sub(r"/1(?![\d.a-z])", "", value)

    def milligrams(match):
        factor = {"g": 1000, "gm": 1000, "mg": 1, "mcg": "0.001", "ug": "0.001"}
        amount = Decimal(match[1]) * Decimal(factor[match[2]])
        return format(amount.normalize(), "f") + "mg"

    # Require the decimal point between digit runs to avoid retrying every possible split.
    return re.sub(rf"(?:^|(?<=\+))(\d+(?:\.\d+)?|\.\d+)({mass_unit})", milligrams, value)


PARENTERAL_ROUTE = re.compile(r"INTRA(?!NASAL|VAGINAL|UTERINE)|PARENTERAL|INJECTION|SUBCUTANEOUS|SUBCONJUNCTIVAL|EPIDURAL|INFILTRATION")
ROUTE_NAMES = {"AURICULAR (OTIC)": "OTIC", "RESPIRATORY (INHALATION)": "INHALATION"}


def route_classes(text):
    """Comparable routes from an NDC route list or an Orange Book route. All injected routes are one class."""
    parts = (" ".join(part.upper().split()) for part in re.split(r"[,;]", text or ""))
    return {"PARENTERAL" if PARENTERAL_ROUTE.search(p) else ROUTE_NAMES.get(p, p) for p in parts if p}


def routes_compatible(left, right):
    """An oral product never matches an injected one. An unknown route matches nothing."""
    return bool(route_classes(left) & route_classes(right))


# --- Injectable strengths ---------------------------------------------------
#
# The Orange Book lists a powder vial by its content ("EQ 1GM BASE/VIAL") and a solution by its
# concentration ("EQ 250MG BASE/ML"). The NDC Directory lists either one per reconstituted volume
# ("1 g/20mL", "500 mg/2mL", "50 mg/mL"). Both describe one application, so a strength is resolved
# only among that application's own rows, and only when a single row fits.

UNIT = {
    "g": ("mg", 1000), "gm": ("mg", 1000), "mg": ("mg", 1),
    "mcg": ("mg", Fraction(1, 1000)), "ug": ("mg", Fraction(1, 1000)),
    "ml": ("ml", 1), "l": ("ml", 1000),
    "[iu]": ("unit", 1), "[usp'u]": ("unit", 1), "units": ("unit", 1), "unit": ("unit", 1),
}
NUMBER = r"(\d[\d,]*(?:\.\d+)?|\.\d+)"
ORANGE_PART = re.compile(
    rf"(?:eq )?{NUMBER} ?(gm|g|mg|mcg|units)(?: base)?(?:/(vial|ml|{NUMBER} ?ml))?(?: \((?:eq )?{NUMBER} ?(?:mg|gm|mcg)(?: base)?/ml\))?"
)
NDC_PART = re.compile(rf"{NUMBER} (g|mg|ug|mcg|\[iu\]|\[usp'u\])/(?:{NUMBER}(?: ?(ml|l|g|mg))?|(ml|g|mg))")
CONTAINER = re.compile(rf"{NUMBER} (ml|l|g|mg) in 1 (?:vial|bag|bottle|syringe|ampule|container|cartridge)")
# Labels round the reconstituted volume: "330 mg/mL" in a 3 mL vial is the 1 g product.
ROUNDING = Fraction(2, 100)


def quantity(number, unit):
    kind, factor = UNIT[unit]
    return kind, Fraction(number.replace(",", "")) * factor


def orange_components(strength):
    """[(unit, amount, millilitres or None for a whole container)], or None when not plainly stated."""
    result = []
    for part in " ".join(strength.lower().split("**", 1)[0].split()).split(";"):
        found = ORANGE_PART.fullmatch(part.strip())
        if not found:
            return None
        kind, amount = quantity(found[1], found[2])
        per = found[3]
        volume = None if per in (None, "vial") else Fraction(1) if per == "ml" else Fraction(found[4].replace(",", ""))
        result.append((kind, amount, volume))
    return result


def ndc_components(active):
    """[(unit, amount, denominator unit or None, denominator)] for each active ingredient, or None."""
    result = []
    for item in active:
        found = NDC_PART.fullmatch((item.get("strength") or "").strip().lower())
        if not found:
            return None
        kind, amount = quantity(found[1], found[2])
        unit = found[4] or found[5]
        per, volume = quantity(found[3] or "1", unit) if unit else (None, Fraction(found[3].replace(",", "")))
        result.append((kind, amount, per, volume))
    return result or None


def container_sizes(packaging, unit):
    """Contents of the innermost container of each package, in mL or mg."""
    sizes = set()
    for package in packaging or ():
        inner = (package.get("description") or "").lower().rsplit(" / ", 1)[-1]
        if (found := CONTAINER.match(inner.strip())) and UNIT[found[2]][0] == unit:
            sizes.add(quantity(found[1], found[2])[1])
    return sizes


def same_ingredient_order(row, active):
    """Active ingredients in the Orange Book's order, or None when the names cannot be paired one to one."""
    names = [words(part)[:1] for part in row["Ingredient"].split(";")]
    listed = [words(item.get("name"))[:1] for item in active]
    if len(names) != len(listed) or len(set(map(tuple, listed))) != len(listed):
        return None
    if len(names) == 1:
        return list(active)
    if sorted(names) != sorted(listed):
        return None
    return [active[listed.index(name)] for name in names]


def container_matches(orange, listed, packaging):
    """Whether a listed strength is the Orange Book's amount per container or per millilitre."""
    if not orange or not listed or len(orange) != len(listed):
        return False
    denominators = {(per, volume) for _, _, per, volume in listed}
    if len(denominators) != 1 or any(o[0] != n[0] for o, n in zip(orange, listed)):
        return False
    ((per, volume),) = denominators
    # A denominator above 1 mL is itself a container ("1 g/20mL"). "50 mg/mL" needs the package volume.
    sizes = {volume} if per is None else container_sizes(packaging, per) | ({volume} if volume != 1 else set())

    def fits(size):
        for (_, amount, millilitres), (_, numerator, _, _) in zip(orange, listed):
            concentration = numerator / volume
            if millilitres is None:
                if size is None or abs(concentration * size - amount) > amount * ROUNDING:
                    return False
            # "250MG/50ML" is one bag size. "250MG/ML" leaves the vial size open.
            elif per != "ml" or concentration != amount / millilitres or millilitres not in (1, size):
                return False
        return True

    return any(map(fits, sizes or {None}))


def orange_applications(rows):
    """Injectable Orange Book rows by application, for resolving strengths the text match misses."""
    result = {}
    for row in rows:
        key = orange_key(row)
        entry = result.setdefault(key[0], {"keys": set(), "rows": []})
        entry["keys"].add(key)
        if route_classes(row["DF;Route"].rpartition(";")[2]) == {"PARENTERAL"}:
            entry["rows"].append((key, row, orange_components(row["Strength"])))
    return result


def product_key(app, strength, active=(), packaging=(), route=None, applications=None):
    """The Orange Book key for one listing: its text strength, or the only injectable row it can be."""
    key = (app, normalized_strength(strength))
    entry = (applications or {}).get(app)
    if not entry or key in entry["keys"] or "PARENTERAL" not in route_classes(route):
        return key
    found = set()
    for candidate, row, components in entry["rows"]:
        ordered = same_ingredient_order(row, active)
        if ordered and container_matches(components, ndc_components(ordered), packaging):
            found.add(candidate)
    return found.pop() if len(found) == 1 else key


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


def fetch_batch(urls, parse, save, *, workers=4, interval=0.35, deadline=None, partial=False):
    """Bounded public API acquisition with per-response validation and checkpoints."""
    from concurrent.futures import ThreadPoolExecutor, as_completed
    from http.client import HTTPException
    from threading import Lock
    from urllib.error import HTTPError

    lock = Lock()
    deadline = time.monotonic() + 240 if deadline is None else deadline
    next_start = 0

    def fetch(key, url):
        nonlocal next_start
        for attempt in range(3):
            with lock:
                if max(next_start, time.monotonic()) >= deadline:
                    raise TimeoutError("Batch time budget exhausted")
                time.sleep(max(0, next_start - time.monotonic()))
                next_start = time.monotonic() + interval
            try:
                request = Request(url, headers={"User-Agent": "RxFootprint/3 public data ETL"})
                with urlopen(request, timeout=max(1, min(18, deadline - time.monotonic()))) as response:
                    return parse(key, response.read())
            except (OSError, ValueError, HTTPException) as error:
                delay = 2 ** (attempt + 1)
                if isinstance(error, HTTPError):
                    if error.code in (429, 503):
                        retry = (error.headers or {}).get("Retry-After", "")
                        with lock:
                            pause = int(retry) if retry.isdigit() else 30
                            next_start = max(next_start, time.monotonic() + max(delay, pause))
                    elif 400 <= error.code < 500:
                        raise
                if attempt == 2 or time.monotonic() + delay >= deadline:
                    raise
                time.sleep(delay)

    failures = {}
    with ThreadPoolExecutor(max_workers=workers) as pool:
        jobs = {pool.submit(fetch, k, v): k for k, v in urls.items()}
        for job in as_completed(jobs):
            key = jobs[job]
            try:
                value = job.result()
            except (OSError, ValueError, HTTPException) as error:
                failures[key] = str(error)
                continue
            save(key, value)
    if failures and partial:
        print(
            f"{len(failures)} requests incomplete. Rerun to resume. First error: {next(iter(failures.values()))}",
            flush=True,
        )
    elif failures:
        raise RuntimeError(f"API results incomplete, rerun to resume: {failures}")


def checkpoint(path, data):
    temp = path.with_suffix(".part")
    temp.write_text(json.dumps(data, sort_keys=True, separators=(",", ":")))
    temp.replace(path)


def dmr_cache(registry_ids, refresh=False):
    path = CACHE / "epa_dmr.json"
    data = json.loads(path.read_bytes()) if path.exists() else {}
    today = datetime.now(timezone.utc).date().isoformat()  # noqa: UP017 (Python 3.9)
    base = "https://echodata.epa.gov/echo/"

    def parse(key, raw):
        result = json.loads(raw)["Results"]
        if key in registry_ids:
            if result.get("RegistryID") != key or "Permits" not in result:
                raise ValueError(result.get("Message"))
            permits = sorted({p["SourceID"] for p in result["Permits"] if p["EPASystem"] == "ICIS-NPDES"})
            return {"permits": permits, "retrieved_at": today}
        if result.get("SourceId") != key or result.get("Message") != "Success":
            raise ValueError(result.get("Message"))
        return {"chart": result, "retrieved_at": today}

    def save(key, value):
        data[key] = value
        checkpoint(path, data)

    for service in ("dfr_rest_services.get_dfr", "eff_rest_services.get_effluent_chart"):
        keys = (
            registry_ids
            if service.startswith("dfr")
            else {p for rid in registry_ids for p in data[rid]["permits"]}
        )
        urls = {k: f"{base}{service}?p_id={k}&output=JSON" for k in sorted(keys) if refresh or k not in data}
        fetch_batch(urls, parse, save)
    return data


def _dmr_float(value):
    """A finite Decimal can still overflow the JSON output's float representation."""
    if not value.is_finite() or not math.isfinite(result := float(value)):
        raise ValueError("Nonfinite EPA observation, limit or exceedance percentage")
    return result


def dmr_summary(cache, registry_id):
    """Separate DMR reporting failures, enforceable numeric events and action levels."""
    reviewed = set(
        Path(__file__).with_name("reviewed_non_antibiotic_parameters.txt").read_text().splitlines()
    )
    permits = cache[registry_id]["permits"]
    dates = [cache[registry_id]["retrieved_at"]]
    latest = {}
    windows = {}
    row_count = 0
    for permit in permits:
        chart = cache[permit]["chart"]
        if chart["RegistryId"] != registry_id or chart["SourceId"] != permit:
            raise ValueError(f"EPA permit/registry mismatch for {permit}")
        dates.append(cache[permit]["retrieved_at"])
        windows[permit] = [chart["StartDate"], chart["EndDate"]]
        for feature in chart["PermFeatures"]:
            for parameter in feature["Parameters"]:
                if parameter["ParameterDesc"] not in reviewed:
                    raise ValueError(
                        f"Review antibiotic monitoring before publishing {parameter['ParameterDesc']}"
                    )
                for row in parameter["DischargeMonitoringReports"]:
                    row_count += 1
                    # Each event can have several distinct limits, even for a single analyte.
                    key = permit, row["DMREventId"], row["LimitValueId"]
                    rank = (int(row["VersionNmbr"] or 0), int(row["NmbrOfSubmission"] or 0))
                    observation = (
                        feature["PermFeatureNmbr"],
                        parameter["ParameterDesc"],
                        parameter["MonitoringLocationDesc"],
                        row,
                    )
                    if key not in latest or rank > latest[key][0]:
                        latest[key] = rank, observation
                    elif rank == latest[key][0] and observation != latest[key][1]:
                        # A subsequent amendment can supersede a conflict at this rank.
                        latest[key] = rank, None

    overdue, numeric, actions = set(), {}, []
    for key, (rank, observation) in sorted(latest.items()):
        if observation is None:
            raise ValueError(f"Conflicting EPA DMR rows for {key} at rank {rank}")
        permit, _, _ = key
        outfall, parameter, location, row = observation
        violations = row["NPDESViolations"]
        for event in violations:
            if event["ViolationCode"] in {"D80", "D90"}:
                overdue.add(event["NPDESViolationId"])
        action = row["LimitTypeCode"] == "ALR"
        ids = [v["NPDESViolationId"] for v in violations if v["ViolationCode"] == "E90"]
        if not (action and row.get("ExceedencePct") or ids and row["LimitTypeCode"] == "ENF"):
            continue
        if row["LimitUnitCode"] == row["DMRUnitCode"]:
            measured, limit, unit = row["DMRValueNmbr"], row["LimitValueNmbr"], row["LimitUnitDesc"]
        else:
            measured, limit, unit = row["DMRValueStdUnits"], row["LimitValueStdUnits"], row["StdUnitDesc"]
        if measured is None or limit is None:
            raise ValueError("Missing numeric EPA observation or limit")
        try:
            measured, limit = Decimal(measured), Decimal(limit)
            measured_value, limit_value = _dmr_float(measured), _dmr_float(limit)
            pct = round(_dmr_float(abs(measured - limit) * 100 / abs(limit)), 1) if limit else None
        except DecimalException as exc:
            raise ValueError("Invalid numeric EPA observation, limit or exceedance percentage") from exc
        detail = {
            "permit_id": permit,
            "outfall": outfall,
            "parameter": parameter,
            "monitoring_location": location,
            "statistic": row["StatisticalBaseDesc"],
            "monitoring_date": datetime.strptime(row["MonitoringPeriodEndDate"], "%d-%b-%y")
            .date()
            .isoformat(),
            "measured_value": measured_value,
            "limit_value": limit_value,
            "unit": unit,
            "exceedance_pct": pct,
            "limit_type_code": row["LimitTypeCode"],
        }
        if action:
            actions.append(detail)
        else:
            for vid in ids:
                numeric[vid] = dict(detail, npdes_violation_id=vid, violation_code="E90")
    return {
        "permits_checked": permits,
        "reporting_windows": windows,
        "dmr_rows_reviewed": row_count,
        "numeric_exceedances": len(numeric),
        "overdue_report_violations": len(overdue),
        "action_level_results": len(actions),
        "action_level_details": actions,
        "antibiotic_parameters_monitored": 0,
        "antibiotic_monitoring_note": "Reviewed EPA NPDES parameters did not include antibiotic concentrations. "
        "Antibiotic effluent compliance remains unknown.",
        "top_numeric_exceedances": sorted(numeric.values(), key=lambda x: -(x["exceedance_pct"] or 0))[:10],
        "retrieved_at": min(dates),
    }


def duns_index():
    """An establishment DUNS (not the registrant DUNS) must identify exactly one active FEI."""
    mapping = {}
    with zipfile.ZipFile(CACHE / "decrs.zip") as z:
        rows = z.read("drls_reg.txt").decode("cp1252").splitlines()
    if rows[0].split("\t")[1].strip() != "DUNS_NUMBER":
        raise ValueError("Unexpected DECRS DUNS field")
    for line in rows[1:]:
        cols = [v.strip() for v in line.split("\t")]
        if len(cols) >= 14 and cols[13] != "Y" and cols[0].isdigit() and cols[1].isdigit():
            mapping.setdefault(cols[1].zfill(9), set()).add(str(int(cols[0])))
    return {duns: next(iter(feis)) for duns, feis in mapping.items() if len(feis) == 1}
