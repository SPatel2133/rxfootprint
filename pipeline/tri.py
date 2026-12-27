"""US EPA Toxics Release Inventory (TRI) 2025 site-wide records.

Normal and offline builds read the committed pipeline/tri_snapshot.json file so clean
clones reproduce byte-identically without network access. Run `python3 -m pipeline.tri`
to refresh the snapshot from EPA's official 2025 US bulk CSV (which contains no contact PII).
"""

import argparse
import csv
import hashlib
import json
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request

if __package__:
    from . import sources as src
else:
    import sources as src

YEAR = 2025
SOURCE_ID = "epa_tri"
URL = f"https://data.epa.gov/efservice/downloads/tri/mv_tri_basic_download/{YEAR}_US/csv"
CACHE_FILE = f"tri_{YEAR}_us.csv"
SNAPSHOT = Path(__file__).with_name("tri_snapshot.json")
GRAMS_TO_LB = 0.00220462262185
CAVEAT = (
    f"US EPA TRI {YEAR} site-wide annual estimates (not drug-specific measurements, exposure, "
    "or risk; no TRI filing does not mean zero releases)."
)
OFF_SITE_NOTE = (
    "Off-site transfers include recycling, energy recovery, and treatment and are not releases."
)
REQUIRED_COLUMNS = {
    "1. YEAR",
    "2. TRIFD",
    "3. FRS ID",
    "4. FACILITY NAME",
    "37. CHEMICAL",
    "40. CAS#",
    "51. UNIT OF MEASURE",
    "52. 5.1 - FUGITIVE AIR",
    "53. 5.2 - STACK AIR",
    "54. 5.3 - WATER",
    "66. ON-SITE RELEASE TOTAL",
    "69. POTW - TOTAL TRANSFERS",
    "89. OFF-SITE RELEASE TOTAL",
    "107. 6.2 - TOTAL TRANSFER",
}


def _pounds(raw_value, unit):
    text = (raw_value or "").strip()
    if not text:
        return 0.0
    value = float(text)
    if value < 0:
        return 0.0
    if (unit or "").strip().lower() == "grams":
        return value * GRAMS_TO_LB
    return value


def _round(value):
    return round(value, 1) if value else 0.0


def aggregate_rows(rows, target_frs_ids, *, retrieved_at):
    """Aggregate EPA TRI basic CSV rows strictly matching FRS registry IDs."""
    by_frs = defaultdict(list)
    for row in rows:
        frs = (row.get("3. FRS ID") or "").strip()
        if not frs or frs not in target_frs_ids:
            continue
        year_text = (row.get("1. YEAR") or "").strip()
        if year_text and int(year_text) != YEAR:
            continue
        unit = row.get("51. UNIT OF MEASURE")
        air = _pounds(row.get("52. 5.1 - FUGITIVE AIR"), unit) + _pounds(row.get("53. 5.2 - STACK AIR"), unit)
        water = _pounds(row.get("54. 5.3 - WATER"), unit)
        on_site = _pounds(row.get("66. ON-SITE RELEASE TOTAL"), unit)
        potw = _pounds(row.get("69. POTW - TOTAL TRANSFERS"), unit)
        off_release = _pounds(row.get("89. OFF-SITE RELEASE TOTAL"), unit)
        off_transfer = _pounds(row.get("107. 6.2 - TOTAL TRANSFER"), unit)
        by_frs[frs].append(
            {
                "trifd": (row.get("2. TRIFD") or "").strip(),
                "facility_name": (row.get("4. FACILITY NAME") or "").strip(),
                "chemical": (row.get("37. CHEMICAL") or "").strip(),
                "cas": (row.get("40. CAS#") or "").strip() or None,
                "air": air,
                "water": water,
                "other": max(0.0, on_site - air - water),
                "on_site": on_site,
                "potw": potw,
                "off_release": off_release,
                "off_transfer": off_transfer,
            }
        )

    facilities = {}
    for frs in sorted(by_frs):
        entries = by_frs[frs]
        trifd = entries[0]["trifd"]
        facility_name = entries[0]["facility_name"]
        chem_totals = defaultdict(
            lambda: {
                "chemical": "",
                "cas": None,
                "on_site_air_lb": 0.0,
                "on_site_water_lb": 0.0,
                "on_site_total_lb": 0.0,
                "potw_transfer_lb": 0.0,
                "off_site_transfer_lb": 0.0,
            }
        )
        air_tot = water_tot = other_tot = on_site_tot = potw_tot = off_rel_tot = off_trans_tot = 0.0
        for e in entries:
            air_tot += e["air"]
            water_tot += e["water"]
            other_tot += e["other"]
            on_site_tot += e["on_site"]
            potw_tot += e["potw"]
            off_rel_tot += e["off_release"]
            off_trans_tot += e["off_transfer"]
            c = chem_totals[e["chemical"]]
            c["chemical"] = e["chemical"]
            c["cas"] = e["cas"]
            c["on_site_air_lb"] += e["air"]
            c["on_site_water_lb"] += e["water"]
            c["on_site_total_lb"] += e["on_site"]
            c["potw_transfer_lb"] += e["potw"]
            c["off_site_transfer_lb"] += e["off_transfer"]

        chemicals = sorted(
            chem_totals.values(),
            key=lambda c: (-(c["on_site_total_lb"] + c["potw_transfer_lb"]), -c["off_site_transfer_lb"], c["chemical"]),
        )[:10]
        for c in chemicals:
            for k in ("on_site_air_lb", "on_site_water_lb", "on_site_total_lb", "potw_transfer_lb", "off_site_transfer_lb"):
                c[k] = _round(c[k])

        facilities[frs] = {
            "trifd": trifd,
            "facility_name": facility_name,
            "reporting_year": YEAR,
            "chemical_count": len(chem_totals),
            "on_site_air_lb": _round(air_tot),
            "on_site_water_lb": _round(water_tot),
            "on_site_other_lb": _round(other_tot),
            "on_site_total_lb": _round(on_site_tot),
            "potw_transfer_lb": _round(potw_tot),
            "off_site_transfer_lb": _round(off_trans_tot),
            "off_site_release_lb": _round(off_rel_tot),
            "chemicals": chemicals,
            "caveat": CAVEAT,
            "source_url": f"https://enviro.epa.gov/triexplorer/release_fac_profile?TRIFID={trifd}",
            "retrieved_at": retrieved_at,
        }
    return facilities


def read_snapshot(path=SNAPSHOT):
    if not path.exists():
        return {"reporting_year": YEAR, "source_url": URL, "retrieved_at": None, "sha256": None, "facilities": {}}
    return json.loads(path.read_bytes())


def attach(factories, snapshot=None):
    """Attach tri_2025 site-wide records to factories matching EPA FRS IDs without altering tier or flags."""
    snap = snapshot if snapshot is not None else read_snapshot()
    by_frs = snap.get("facilities") or {}
    matched = 0
    for f in factories.values():
        echo = f.get("epa_echo")
        rid = echo.get("registry_id") if echo else None
        if rid and rid in by_frs:
            f["tri_2025"] = by_frs[rid]
            matched += 1
    return matched


def source_entry(snapshot=None):
    snap = snapshot if snapshot is not None else read_snapshot()
    count = len(snap.get("facilities") or {})
    return {
        "id": SOURCE_ID,
        "name": f"US EPA Toxics Release Inventory ({YEAR})",
        "url": snap.get("source_url") or URL,
        "retrieved_at": snap.get("retrieved_at") or "2026-12-26",
        "coverage": (
            f"{count} EPA-matched US factories reporting {YEAR} TRI basic data (exact FRS ID join). "
            "Site-wide annual estimates, not drug-specific measurements. " + OFF_SITE_NOTE
        ),
        **({"sha256": snap["sha256"]} if snap.get("sha256") else {}),
    }


def _sha256_file(path):
    digest = hashlib.sha256()
    with path.open("rb") as fh:
        while chunk := fh.read(1 << 20):
            digest.update(chunk)
    return digest.hexdigest()


def build_snapshot(csv_path, factories_path, out_path=SNAPSHOT):
    """Rebuild pipeline/tri_snapshot.json from an EPA TRI basic CSV file and factories.json."""
    factories = json.loads(Path(factories_path).read_bytes())
    target_frs = {
        str(f["epa_echo"]["registry_id"]).strip()
        for f in factories.values()
        if f.get("epa_echo") and f["epa_echo"].get("registry_id")
    }
    retrieved_at = datetime.now(timezone.utc).date().isoformat()  # noqa: UP017 (Python 3.9)
    with Path(csv_path).open(encoding="utf-8-sig", errors="replace", newline="") as fh:
        reader = csv.DictReader(fh)
        if not REQUIRED_COLUMNS <= set(reader.fieldnames or ()):
            raise ValueError("Unexpected EPA TRI basic CSV layout")
        records = aggregate_rows(reader, target_frs, retrieved_at=retrieved_at)
    payload = {
        "reporting_year": YEAR,
        "source_url": URL,
        "retrieved_at": retrieved_at,
        "sha256": _sha256_file(Path(csv_path)),
        "facilities": records,
    }
    Path(out_path).write_text(json.dumps(payload, indent=2, sort_keys=True, ensure_ascii=False) + "\n", encoding="utf-8")
    return payload


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--csv", type=Path, default=src.CACHE / CACHE_FILE, help="Path to EPA TRI 2025 US bulk CSV")
    parser.add_argument(
        "--factories",
        type=Path,
        default=Path(__file__).resolve().parents[1] / "web/public/data/factories.json",
        help="Path to factories.json with EPA FRS registry IDs",
    )
    parser.add_argument("--download", action="store_true", help="Download the bulk CSV into --csv first")
    args = parser.parse_args(argv)
    if args.download or not args.csv.exists():
        args.csv.parent.mkdir(parents=True, exist_ok=True)
        temp = args.csv.with_suffix(".part")
        req = Request(URL, headers={"User-Agent": "RxFootprint/10 public data ETL"})
        with src.urlopen(req, timeout=180) as response, temp.open("wb") as out:
            while chunk := response.read(1 << 20):
                out.write(chunk)
        temp.replace(args.csv)
    snap = build_snapshot(args.csv, args.factories)
    print(f"Wrote {len(snap['facilities'])} TRI {YEAR} facility records to {SNAPSHOT}")


if __name__ == "__main__":
    main()
