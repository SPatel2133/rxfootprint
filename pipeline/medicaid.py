"""National Medicaid outpatient volume by product NDC, from CMS State Drug Utilization Data.

CMS publishes one row per state, package, quarter and program, plus national totals under state
"XX". Only the "XX" rows are read. Adding the state rows would count every prescription twice.
Both programs count: fee-for-service (FFSU) and managed care (MCOU) are separate claims.
"""

import csv
import hashlib
import json
import math
import re
from collections import defaultdict
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.request import Request

if __package__:
    from . import reference_data as ref
    from . import sources as src
else:
    import reference_data as ref
    import sources as src

YEAR = 2025
URL = "https://download.medicaid.gov/data/sdud2025_updated11242026.csv"
FILE = "medicaid_sdud_2025.csv"
SOURCE_ID = "cms_medicaid_sdud"
NATIONAL = "XX"
SCOPE_NOTE = (
    "US Medicaid outpatient utilization (State=XX national totals, pre-rebate; "
    "does not measure inpatient hospital use)"
)
COLUMNS = {
    "State",
    "Labeler Code",
    "Product Code",
    "Year",
    "Suppression Used",
    "Number of Prescriptions",
    "Total Amount Reimbursed",
}


def ndc9(product_ndc):
    """The zero-padded labeler (5) and product (4) digits that every 11-digit billing NDC begins with."""
    match = re.fullmatch(r"(\d{4,5})-(\d{3,4})", product_ndc or "")
    return match[1].zfill(5) + match[2].zfill(4) if match else None


def number(text):
    try:
        value = float(text)
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) and value >= 0 else None


def aggregate(lines, year=YEAR):
    """National (prescriptions, reimbursed USD) by ndc9 across quarters, packages and both programs."""
    reader = csv.DictReader(lines)
    if not COLUMNS <= set(reader.fieldnames or ()):
        raise ValueError("Unexpected CMS State Drug Utilization Data layout")
    totals = defaultdict(lambda: [0, 0.0])
    for row in reader:
        if row["State"] != NATIONAL or row["Year"] != str(year):
            continue
        if row["Suppression Used"].strip().lower() != "false":
            continue  # CMS withholds counts under 11.
        rx, spend = number(row["Number of Prescriptions"]), number(row["Total Amount Reimbursed"])
        labeler, product = row["Labeler Code"].strip(), row["Product Code"].strip()
        if rx is None or spend is None or not (labeler + product).isdigit():
            continue
        total = totals[labeler.zfill(5) + product.zfill(4)]
        total[0] += round(rx)
        total[1] += spend
    return {key: (rx, round(spend)) for key, (rx, spend) in totals.items()}


def national(path):
    """Skip state rows before parsing. The file holds over five million of them."""
    marker = f",{NATIONAL},"
    with path.open(encoding="utf-8-sig", newline="") as file:
        yield next(file)
        yield from (line for line in file if marker in line)


def acquire(refresh=False):
    """Stream the half-gigabyte file to the cache. Returns False when it is unavailable."""
    path, note = src.CACHE / FILE, src.CACHE / (FILE + ".json")
    if path.exists() and note.exists() and not refresh:
        return True
    src.CACHE.mkdir(exist_ok=True)
    temp = path.with_suffix(".part")
    keep = path.exists() and not refresh  # Only the notes about a saved file are missing.
    try:
        print("Checking" if keep else "Fetching", URL, flush=True)
        request = Request(URL, headers={"User-Agent": "RxFootprint/6 public data ETL"}, method="HEAD" if keep else "GET")
        with src.urlopen(request, timeout=120) as response:
            modified = response.headers.get("Last-Modified")
            size = int(response.headers.get("Content-Length") or 0)
            if not keep:
                with temp.open("wb") as file:
                    while block := response.read(1 << 20):
                        file.write(block)
                if size and temp.stat().st_size != size:
                    raise ValueError("Truncated CMS download")
        source = path if keep else temp
        with source.open(encoding="utf-8-sig") as file:
            if not COLUMNS <= set(file.readline().strip().split(",")):
                raise ValueError("Unexpected CMS State Drug Utilization Data layout")
    except (OSError, ValueError) as error:
        temp.unlink(missing_ok=True)
        print(f"Medicaid volumes not refreshed: {error}", flush=True)
        return path.exists()
    if not keep:
        temp.replace(path)
    src.checkpoint(
        note,
        {
            "source_modified": parsedate_to_datetime(modified).date().isoformat() if modified else None,
            "retrieved_at": datetime.now(timezone.utc).date().isoformat(),  # noqa: UP017 (Python 3.9)
            "sha256": digest(path),
        },
    )
    return True


def digest(path):
    value = hashlib.sha256()
    with path.open("rb") as file:
        while block := file.read(1 << 20):
            value.update(block)
    return value.hexdigest()


def load(refresh=False):
    """National totals and provenance, or an empty mapping and None without the CMS file."""
    if not acquire(refresh):
        return {}, None
    path, note = src.CACHE / FILE, src.CACHE / (FILE + ".json")
    detail = json.loads(note.read_bytes()) if note.exists() else {}
    source = {
        "id": SOURCE_ID,
        "name": f"CMS Medicaid State Drug Utilization Data {YEAR}",
        "url": URL,
        "retrieved_at": detail.get("retrieved_at") or src.date_of(FILE),
        # Without a server date, the file name records the CMS update.
        "source_modified": detail.get("source_modified") or "2026-11-24",
        "sha256": detail.get("sha256") or digest(path),
    }
    return aggregate(national(path)), source


def join(products, totals):
    """Volume by product NDC. Two products that share a billing code get none, since rows cannot be split."""
    owners = defaultdict(set)
    for ndc in products:
        owners[ndc9(ndc)].add(ndc)
    return {
        ndc: totals[key]
        for key, group in owners.items()
        if key in totals and len(group) == 1
        for ndc in group
    }


def share(part, whole):
    return round(100 * part / whole, 1) if whole else 0.0


def summary(index, source):
    """Medicaid volume behind the indexed antibiotics, or None when CMS data was not loaded."""
    if not source:
        return None
    rows = [d for d in index if d["is_antibiotic"] and d["medicaid_rx_2025"] is not None]
    documented = {"has_bsi_certified", "has_company_disclosed"}
    silent = [d for d in rows if not documented & d["evidence_flags"].keys()]
    # The labeler may report publicly even where no source names the factory.
    unreported = [d for d in silent if ref.company(d["labeler"]) not in ref.QUANTIFIED]
    total = sum(d["medicaid_rx_2025"] for d in rows)
    api = sum(d["medicaid_rx_2025"] for d in rows if d["evidence_summary"]["api_identity"] == "documented")
    return {
        "year": YEAR,
        "source_url": source["url"],
        "source_modified": source["source_modified"],
        "scope_note": SCOPE_NOTE,
        "matched_antibiotic_ndcs": len(rows),
        "total_antibiotic_rx": total,
        "total_antibiotic_spend_usd": sum(d["medicaid_spend_2025"] for d in rows),
        # Kept under its earlier name for existing readers. The same figure as the next field.
        "undisclosed_rx_share_pct": share(sum(d["medicaid_rx_2025"] for d in silent), total),
        "undisclosed_rx_share_factory_only_pct": share(sum(d["medicaid_rx_2025"] for d in silent), total),
        "undisclosed_rx_share_with_labeler_pct": share(sum(d["medicaid_rx_2025"] for d in unreported), total),
        "undisclosed_spend_usd": sum(d["medicaid_spend_2025"] for d in silent),
        "undisclosed_basis": "Factory only: no linked site has a matching BSI certificate scope or a company that "
        "publishes compliance results. Products with no linked site are included. With labeler: the company named on "
        "the label does not publish them either. A labeler's reporting does not show who made the product.",
        "api_documented_rx_share_pct": share(api, total),
    }
