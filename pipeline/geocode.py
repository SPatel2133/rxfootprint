"""Validate the pinned map offline, or rebuild it from a full build with --refresh."""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import math
import re
import statistics
import unicodedata
import urllib.request
import zipfile
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

if __package__:
    from . import sources
else:
    import sources

ROOT = Path(__file__).resolve().parent
DATA = ROOT.parent / "web/public/data"
CACHE = ROOT / ".cache/geo"
SNAPSHOT = ROOT / "factory_coords.json"
CENSUS = "https://geocoding.geo.census.gov/geocoder/locations/addressbatch"
GEONAMES = "https://download.geonames.org/export/"
WORLD = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson"
IRELAND = "https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/IRL/ADM0/geoBoundaries-IRL-ADM0_simplified.geojson"
STATES = "https://raw.githubusercontent.com/uscensusbureau/citysdk/master/v2/GeoJSON/500k/2022/state.json"
EMPTY = {"lat": None, "lng": None, "geo_precision": "unlocated", "geo_source": None}
LEVELS = {
    "epa_echo": ("facility",),
    "eea_eprtr": ("facility",),
    "us_census": ("street",),
    "reviewed_site": ("street", "village", "city"),
    "geonames_postal": ("postal",),
    "geonames_city": ("city",),
}


def read(path):
    return json.loads(path.read_bytes())


def dump(path, records):
    lines = [
        json.dumps(k) + ":" + json.dumps(v, ensure_ascii=False, allow_nan=False)
        for k, v in sorted(records.items())
    ]
    path.write_bytes(("{\n" + ",\n".join(lines) + "\n}\n").encode())


def fingerprint(f):
    return hashlib.sha256(
        json.dumps(
            [f["name"], f["registered_address"], f["country"]], ensure_ascii=False, separators=(",", ":")
        ).encode()
    ).hexdigest()


def distance(a, b):
    x, y, u, v = map(math.radians, (*a, *b))
    h = math.sin((x - u) / 2) ** 2 + math.cos(x) * math.cos(u) * math.sin((y - v) / 2) ** 2
    return 12742.0 * math.asin(min(1, math.sqrt(h)))


def point(row):
    return row["lat"], row["lng"]


def precision(level):
    return {None: "unlocated", "facility": "facility_reported", "street": "street"}.get(
        level, "postal_or_city"
    )


def record(f, note, source=None, level=None, xy=(None, None), key=None, query=None, retrieved=None):
    lat, lng = (round(float(x), 6) if x is not None else None for x in xy)
    return {
        "address_sha256": fingerprint(f),
        "lat": lat,
        "lng": lng,
        "geo_precision": precision(level),
        "geo_source": source,
        "locality_level": level,
        "query": query or f["registered_address"],
        "retrieved_at": retrieved or date.today().isoformat(),
        "source_id": key,
        "review_note": note,
    }


def fetch(name, url, replay, body=None, headers=None):
    path = CACHE / name
    if replay and not path.exists():
        raise FileNotFoundError(f"Missing cached geocoding input {name}. Run --refresh.")
    if not replay:
        req = urllib.request.Request(
            url, data=body, headers={"User-Agent": "RxFootprint/9.0", **(headers or {})}
        )
        with urllib.request.urlopen(req, timeout=180) as resp:
            data = resp.read()
        path.write_bytes(data)
    return path


def echo_rows(query, name, replay):
    info = read(fetch(name + ".query", sources.EPA + "get_facilities?" + query + "&output=JSON", replay))[
        "Results"
    ]
    count = int(info["QueryRows"])
    rows = {}
    for page in range(1, (count + 4999) // 5000 + 1):
        url = (
            sources.EPA
            + f"get_qid?qid={info['QueryID']}&output=JSON&qcolumns=1,2,3,4,5,6,19,20&pageno={page}&responseset=5000"
        )
        data = read(fetch(f"{name}.{page}.json", url, replay))["Results"]
        for row in data["Facilities"]:
            rows[row["RegistryID"]] = row
    if len(rows) != count:
        raise ValueError("Incomplete ECHO geocoding response")
    return rows


def echo(factories, replay):
    query = "p_ncs=" + ",".join(sources.ECHO_NAICS)
    bulk = echo_rows(query, "bulk", replay)
    result = {}
    for i, f in factories.items():
        if not f["epa_echo"]:
            continue
        e = f["epa_echo"]
        rid = e["registry_id"]
        q = query if rid in bulk else "p_frs=" + rid
        row = bulk[rid] if rid in bulk else echo_rows(q, rid, replay)[rid]
        if row["FacState"] != state_zip(f)[0]:
            raise ValueError(f"EPA state changed for {i}")
        note = e.get("epa_caveat_note") or "FRS registry point. May represent the wider complex."
        if row["FacZip"][:5] != state_zip(f)[1] or norm(row["FacCity"]) != norm(f["city"]):
            note += f" FRS lists {row['FacStreet']}, {row['FacCity']} {row['FacZip']}. FDA lists {f['city']} {state_zip(f)[1]}."
        result[i] = record(f, note, "epa_echo", "facility", (row["FacLat"], row["FacLong"]), rid, q)
    return result


def state_zip(f):
    return sources.address_parts(f["registered_address"])[3]


def us_row(f):
    s = f["address"]
    state, code = state_zip(f)
    if state == "PR":
        s = re.sub(r"^(?:Rd|State Road|Road|ROUTE|Carr) #?", "CARR ", s, flags=re.IGNORECASE).replace(",", "")
        s = s.replace("Ste 100 ", "")
    else:
        s = re.sub(r"^Unit-II, |^\d+, \d+, ", "", s)
        s = re.sub(r"^One ", "1 ", s)
        s = re.sub(r", (NE|NW|SE|SW)\b", r" \1", s)
        s = re.split(r",| (?:Suite|STE|BLG|BLDG|UNIT|Building|#)\b", s, flags=re.IGNORECASE)[0]
        s = re.sub(r"^(\d+)[A-Z] ", r"\1 ", s)
        s = re.sub(r"^([NESW]) (\d+) ", r"\1\2 ", s)
    return [f["fei"], s, f["city"], state, code]


def census_batch(rows, replay):
    stream = io.StringIO()
    csv.writer(stream).writerows(rows)
    payload = stream.getvalue().encode()
    boundary = "RxFootprintBatch"
    body = (
        b'--RxFootprintBatch\r\nContent-Disposition: form-data; name="benchmark"\r\n\r\nPublic_AR_Current\r\n'
        b'--RxFootprintBatch\r\nContent-Disposition: form-data; name="addressFile"; filename="batch.csv"\r\n'
        b"Content-Type: text/csv\r\n\r\n" + payload + b"\r\n--RxFootprintBatch--\r\n"
    )
    path = fetch(
        "batch-" + hashlib.sha256(payload).hexdigest()[:16] + ".csv",
        CENSUS,
        replay,
        body,
        {"Content-Type": "multipart/form-data; boundary=" + boundary},
    )
    results = {r[0]: r for r in csv.reader(path.read_text(encoding="utf-8-sig").splitlines()) if r}
    if set(results) != {r[0] for r in rows}:
        raise ValueError("Census batch incomplete")
    return results


def jurisdiction(f):
    return "US-" + state_zip(f)[0] if f["country"] == "US" else f["country"]


def boundaries(replay):
    areas = {}
    for filename, url, field in [
        ("ne_10m_admin_0_countries.geojson", WORLD, "ISO_A2_EH"),
        ("state.json", STATES, "STUSPS"),
        ("ireland.geojson", IRELAND, None),
    ]:
        for item in read(fetch(filename, url, replay))["features"]:
            geo = item["geometry"]
            code = item["properties"][field] if field else "IE-OSI"
            polygons = geo["coordinates"] if geo["type"] == "MultiPolygon" else [geo["coordinates"]]
            rows = []
            for poly in polygons:
                ys = [p[1] for p in poly[0]]
                rows.append((min(ys), max(ys), poly))
            areas.setdefault(("US-" if field == "STUSPS" else "") + code, []).extend(rows)
    return areas


def span(areas, code, xy):
    """Return the containing horizontal land interval at precisely this latitude.
    Even/odd crossing across outer and inner rings excludes holes. Retaining just
    this slice lets a clean checkout check the joined points without 20MB of GIS data.
    """
    lat, lng = xy
    for south, north, poly in areas.get(code, ()):
        if not south <= lat <= north:
            continue
        crossings = []
        for ring in poly:
            x, y = ring[-1][:2]
            for vertex in ring:
                u, v = vertex[:2]
                if (y > lat) != (v > lat):
                    crossings.append(x + (lat - y) * (u - x) / (v - y))
                x, y = u, v
        crossings.sort()
        for west, east in zip(crossings[::2], crossings[1::2]):
            if west <= lng <= east:
                return [code, lat, round(west, 7), round(east, 7)]
    return None


def in_bounds(f, r):
    lat, lng = point(r)
    edge = r.get("land_interval")
    return (
        type(lat) is float
        and type(lng) is float
        and -90 <= lat <= 90
        and -180 <= lng <= 180
        and isinstance(edge, list)
        and len(edge) == 4
        and edge[:2] == [jurisdiction(f), lat]
        and edge[2] <= lng <= edge[3]
    )


def census(factories, replay):
    batch = [us_row(f) for f in factories.values()]
    if not batch:
        return {}
    matches = census_batch(batch, replay)
    result = {}
    reviews = read(ROOT / "census_review.json")
    for row in batch:
        i, _street, _city, state, code = row
        hit = matches[i]
        f = factories[i]
        query = ", ".join(row[1:])
        note = "No Census address match."
        if hit[2] == "Match":
            _road, _town, st, zip_code = hit[4].rsplit(", ", 3)
            # Only individually reviewed non-exact results, locked to both
            # submitted and returned address. Reject suffix and directional conflicts.
            same = hit[3] == "Exact" and st == state and zip_code == code
            extra = reviews.get(i) if hit[3] == "Non_Exact" else None
            note = "Census candidate rejected: " + hit[4]
            if st == state and (same or (extra and extra[:2] == [query, hit[4]])):
                lng, lat = hit[5].split(",")
                note = (
                    ("Exact street match." if same else extra[2])
                    + " TIGER range interpolation, not a rooftop. "
                    + hit[4]
                )
                result[i] = record(f, note, "us_census", "street", (lat, lng), hit[6], query)
                continue
        result[i] = record(f, note, query=query)
    return result


def norm(s):
    return re.sub("[^a-z0-9]", "", unicodedata.normalize("NFKD", s or "").lower())


def locality(f, *, comparison=False):
    s = f["city"] or ""
    if not s and f["country"] == "IE" and "," in f["registered_address"]:
        s = f["registered_address"].split(",")[1].strip()
    if f["country"] == "IN" and (
        re.search(r"\b(dist(rict)?|dt)\b", s, re.IGNORECASE)
        or re.search(
            r"\b(vill(?:age)?|taluka|tehsil|mandal|dist(?:rict)?|taluk)\b|\(v\)", f["address"], re.IGNORECASE
        )
    ):
        return ""
    # A short taluka/village label or an SEZ often leaves the district in
    # the city field. Keep the old city comparison as a veto, never a fallback.
    if f["country"] == "IN" and not comparison and re.search(
        r"\b(vil|tal|ta|dt|pharmez|sez|special economic zone)\b", f["address"], re.IGNORECASE
    ):
        return ""
    if f["country"] == "CN":
        s = re.sub(r"\s+City$", "", s, flags=re.IGNORECASE)
    return norm(s)


def postal_code(f):
    country = f["country"]
    parts = f["registered_address"].replace("Korea, South", "South Korea").rsplit(",", 2)
    if len(parts) < 2:
        return ""
    text = parts[-2].strip().upper()
    if country == "IN":
        m = re.search(r"\b([1-9][0-9]{2}[ -]?[0-9]{3})$", text)
    elif country == "CA":
        m = re.search(r"([A-Z]\d[A-Z]) ?\d[A-Z]\d$", text)
    elif country == "GB":
        m = re.search(r"([A-Z]{1,2}\d[A-Z0-9]?) \d[A-Z]{2}$", text)
    elif country == "IE":
        m = re.search(r"([A-Z][0-9A-Z]{2}) ?[A-Z0-9]{4}$", text)
    else:
        m = re.search(r"(\d[\d -]{2,9})$", text)
    return norm(m[1]) if m else ""


def region(s):
    value = norm(re.sub(r" (Province|State)$", "", s or "", flags=re.IGNORECASE))
    return {
        "gj": "gujarat",
        "gujrat": "gujarat",
        "tg": "telangana",
        "ts": "telangana",
        "mh": "maharashtra",
        "ap": "andhrapradesh",
        "hp": "himachalpradesh",
        "telengana": "telangana",
        "tn": "tamilnadu",
        "ka": "karnataka",
        "ga": "goa",
        "qc": "quebec",
        "on": "ontario",
        "daman": "dadraandnagarhavelianddamananddiu",
        "damandiu": "dadraandnagarhavelianddamananddiu",
        "damananddiu": "dadraandnagarhavelianddamananddiu",
        "dadranagarhavelianddamandiu": "dadraandnagarhavelianddamananddiu",
        "unionterritoryofdadraandnagarhavelianddamananddiu": "dadraandnagarhavelianddamananddiu",
    }.get(value, value)


def geonames(factories, replay, pins):
    wanted = {(f["country"], name) for f in factories.values() if (name := locality(f, comparison=True))}
    codes = {(f["country"], postal_code(f)) for f in factories.values() if postal_code(f)}
    cities, postal = defaultdict(list), defaultdict(list)
    admins = fetch("admin1CodesASCII.txt", GEONAMES + "dump/admin1CodesASCII.txt", replay)
    areas = {
        r[0]: region(r[2]) for r in csv.reader(admins.read_text(encoding="utf8").splitlines(), delimiter="\t")
    }
    for name, folder in [("cities1000", "dump"), ("allCountries", "zip")]:
        path = fetch(name + ".zip", GEONAMES + folder + "/" + name + ".zip", replay)
        with zipfile.ZipFile(path) as archive, archive.open(name + ".txt") as fh:
            for line in fh:
                r = line.decode().rstrip("\n").split("\t")
                if name == "cities1000":
                    for city in {norm(r[1]), norm(r[2])}:
                        k = (r[8], city)
                        if k in wanted:
                            cities[k].append(
                                (r[0], areas.get(r[8] + "." + r[10]), (float(r[4]), float(r[5])))
                            )
                else:
                    k = (r[0], norm(r[1]))
                    if k in codes and r[9] and r[10]:
                        postal[k].append((region(r[3]), (float(r[9]), float(r[10]))))
    return {i: resolve(f, cities, postal, pins) for i, f in factories.items()}


def cluster(points):
    center = tuple(statistics.mean(axis) for axis in zip(*points))
    return center if all(distance(p, center) <= 25 for p in points) else None


def resolve(f, cities, postal, pins=None):
    c = f["country"]
    admin = region(f["region"])
    name = locality(f, comparison=True)
    code = postal_code(f)
    strict = c in {"IN", "CN", "CA"}
    choices = cities.get((c, name), []) if name else []
    if len(choices) > 1 or (strict and admin):
        choices = [r for r in choices if admin and r[1] == admin]
    city = choices[0] if len(choices) == 1 else None
    group = postal.get((c, code), [])
    if strict and admin and any(a and a != admin for a, p in group):
        if c == "IN":
            return record(f, "Indian postal state conflicts with the registration.")
        group = []
    center = cluster([p for a, p in group]) if group else None
    # Indian registrations often give the district in the city field. The district
    # town cannot veto a compact cluster strictly inside the registered PIN area.
    inside = c == "IN" and center and span(pins or {}, code, center)
    if center and city and not inside and distance(center, city[2]) > 25:
        return record(f, "Postal and city coordinates disagree by more than 25 km.")
    if c == "CN":
        # Several PINs resolve to the same municipality centre. Never promote
        # them to postal accuracy. Outlying towns can be another city away.
        if re.search(
            r"changshou|laogang|feixian|xukou|cixi|songjiang|linhai zone|mashan|miyun|shunyi|teda",
            f["address"],
            re.IGNORECASE,
        ):
            return record(f, "Outlying locality. Prefecture centre would be misleading.")
        if city and center and distance(center, city[2]) < 0.1:
            center = None
    if center:
        return record(
            f,
            f"Mean of {len(group)} postal entries, each within 25 km. Area only.",
            "geonames_postal",
            "postal",
            center,
            c + "-" + code.upper(),
        )
    if city and locality(f):
        return record(
            f,
            "Unique populated place after region screening. City only.",
            "geonames_city",
            "city",
            city[2],
            city[0],
        )
    return record(
        f, "Postal cluster exceeds 25 km." if group else "No reliable postal or unambiguous populated place."
    )


INDIA_POST = "https://github.com/purushottammohanty/indiapost-gis/tree/main/_clean#"
OSM = "https://www.openstreetmap.org/"
# Individually reviewed villages, estates and towns for PINs whose GeoNames entries
# sit on a taluka or district placeholder. The key names the locality, then the
# registered PINs, state, address pattern, point, level, source and review note.
# They are area proxies, never plots, and face the same PIN and land checks.
HUBS = {
    "Matoda": (
        "382213", "gujarat", r"matoda|pharmez", (22.8838171, 72.3995579), "village", OSM + "node/6759428796",
        "Matoda station, Sanand taluka, for the village and the PHARMEZ zone. 1.3 km from India Post's Matoda B.O.",
    ),
    "Changodar": (
        "382213 382210", "gujarat", r"changodar", (22.9293, 72.4477), "village", INDIA_POST + "WEG02765",
        "Changodar post office, Sanand taluka. India Post now lists it under 382213.",
    ),
    "Moraiya": (
        "382213 382210", "gujarat", r"moraiya", (22.9177514, 72.4241344), "village", INDIA_POST + "FID-23801",
        "Moraiya village post office, Sanand taluka. India Post now lists it under 382213.",
    ),
    "Vasna Chacharvadi": (
        "382213", "gujarat", r"chacharwadi", (22.8778137, 72.4245885), "village", INDIA_POST + "FID-23809",
        "Vasna Chacharvadi village post office, Sanand taluka.",
    ),
    "Charal": (
        "382110", "gujarat", r"charal", (22.9722913, 72.2412006), "village", INDIA_POST + "FID-24280",
        "Charal village post office (Charel B.O.), Sanand taluka. GIDC Sanand-II plot unresolved.",
    ),
    "Pipan": (
        "382110", "gujarat", r"\bpipan\b", (22.9472072, 72.3771292), "village", INDIA_POST + "FID-23798",
        "Pipan village post office (Pimpan B.O.), Sanand taluka.",
    ),
    "Rajoda": (
        "382220", "gujarat", r"village rajoda", (22.8501834, 72.3850976), "village", INDIA_POST + "FID-23596",
        "Rajoda village post office, Bavla taluka.",
    ),
    "Lodariyal": (
        "382220", "gujarat", r"lodariyal", (22.8814733, 72.3594357), "village", OSM + "way/138436208",
        "Lodariyal substation, named for the village. Village scale only.",
    ),
    "Dholka": (
        "382225", "gujarat", r"trasad road, dholka", (22.72732, 72.44128), "city",
        "https://www.geonames.org/1272733/", "Dholka town for Trasad Road. Plot unresolved.",
    ),
    "Valthera": (
        "382225", "gujarat", r"valthera", (22.691525, 72.3568758), "village", OSM + "way/1416336951",
        "Valthera substation, named for the village in Dholka taluka. Village scale only.",
    ),
    "Bileshwarpura": (
        "382729", "gujarat", r"bileshwarpura", (23.2963718, 72.4387883), "village", OSM + "node/8035718375",
        "Bileshvarpura health subcentre, Kalol taluka. Village scale only.",
    ),
    "Bachupally": (
        "500090", "telangana", r"bachupally", (17.5410548, 78.3635484), "village", OSM + "node/2002214372",
        "Bachupally locality, 2.1 km outside the 500090 polygon. India Post lists Bachupally B.O. under this PIN.",
    ),
    "Gandimaisamma": (
        "500043", "telangana", r"gandimaisamma cross roads", (17.5750754, 78.4235767), "village",
        OSM + "node/571350232", "Gandimaisamma locality at the crossroads named by FDA.",
    ),
    "Gagillapur": (
        "500043", "telangana", r"gagillapur village", (17.6212215, 78.3799263), "village",
        INDIA_POST + "FID-21215", "Gagillapur village post office, 0.5 km outside the PIN polygon.",
    ),
    "Panelav": (
        "389350", "gujarat", r"panelav", (22.4524032, 73.4675154), "village", OSM + "way/548676257",
        "Mapped Panelav pharmaceutical plant, Halol taluka. Operator not verified, so village scale only.",
    ),
    "Ujeti": (
        "389350", "gujarat", r"ujeti", (22.4348418, 73.4386891), "village", INDIA_POST + "FID-26946",
        "Ujeti village post office, Halol taluka.",
    ),
    "Kunja": (
        "173025", "himachalpradesh", r"village kunja, rampur ghat road, opp\. dental college",
        (30.4474875, 77.644785), "village", OSM + "node/6993508901",
        "Dental college on Rampur Ghat Road, which FDA places opposite the site. Locality scale only.",
    ),
    "Mandideep": (
        "462046", "madhyapradesh", r"mandideep", (23.0965633, 77.5144525), "city", OSM + "node/1109069206",
        "Mandideep town. Industrial Area No. 2 plot unresolved.",
    ),
    "Veerasandra": (
        "560100", "karnataka", r"veerasandra industrial", (12.8416835, 77.6816122), "village",
        OSM + "way/38754602", "Veerasandra Industrial Estate bounds centre. Plot unresolved.",
    ),
    "Electronics City": (
        "560100", "karnataka", r"hosur road, electronics city", (12.8436448, 77.6686835), "village",
        OSM + "node/12123440858", "Electronic City locality. The 20th kilometre on Hosur Road is unresolved.",
    ),
    "Bilekahalli": (
        "560076", "karnataka", r"bilekahalli", (12.8979703, 77.6085699), "village", OSM + "node/9851225174",
        "Bilekahalli locality by Bannerghatta Road.",
    ),
    "Bommasandra": (
        "560099 560105", "karnataka", r"bommasandra", (12.81774, 77.68415), "village",
        "https://www.geonames.org/6695468/",
        "Bommasandra Industrial Area by Jigani Link Road. Industrial locality only.",
    ),
    "Madkaim": (
        "403404", "goa", r"madkaim industrial estate", (15.4188283, 73.9511096), "village",
        OSM + "node/11007901225", "Madkai Industrial Estate, Ponda taluka.",
    ),
    "Waluj": (
        "431136", "maharashtra", r"midc.*waluj", (19.8435844, 75.222357), "village", OSM + "node/4496621189",
        "Waluj MIDC industrial area. Individual plots unresolved.",
    ),
    "Jawaharlal Nehru Pharma City": (
        "531019", "andhrapradesh", r"pharma ?city|\bjnpc\b", (17.66314, 83.09286), "village",
        INDIA_POST + "WEG01402", "Jawaharlal Nehru Pharmacity post office, inside the estate.",
    ),
    "Jeedimetla": (
        "500055", "telangana", r"ida, jeedimetla", (17.52069, 78.44467), "village", INDIA_POST + "WEG12036",
        "IDA Jeedimetla post office in the APIIC estate.",
    ),
    "Additional Ambernath": (
        "421506", "maharashtra", r"additional ambernath", (19.18819, 73.19144), "village",
        INDIA_POST + "WEG06272", "Additional Ambernath post office in the MIDC estate.",
    ),
    "Jarod": (
        "391510", "gujarat", r"\bjarod\b", (22.43878, 73.33408), "village", INDIA_POST + "WEG14805",
        "Jarod village post office, Waghodia taluka.",
    ),
}


def hub(f):
    """Return a reviewed locality named in this address and PIN, never when two match."""
    code, state = postal_code(f), region(f["region"])
    found = [
        {**record(f, note, "reviewed_site", level, xy, url), "hub": name}
        for name, (pins, area, words, xy, level, url, note) in HUBS.items()
        if f["country"] == "IN"
        and code in pins.split()
        and state in {area, ""}
        and re.search(words, f["registered_address"], re.IGNORECASE)
    ]
    return found[0] if len(found) == 1 else None


INDIA = "https://raw.githubusercontent.com/purushottammohanty/indiapost-gis/main/_clean/ind_pincode_boundaries_clean.zip"


def pin_areas(replay):
    """Independent screen for tightly clustered but displaced GeoNames PINs."""
    areas = defaultdict(list)
    path = fetch("pinbounds.zip", INDIA, replay)
    with zipfile.ZipFile(path) as archive, archive.open(archive.namelist()[0]) as stream:
        for line in stream:
            if not line.startswith(b'{ "type": "Feature"'):
                continue
            feature = json.loads(line.strip().rstrip(b","))
            geo = feature["geometry"]
            if geo:
                polys = geo["coordinates"] if geo["type"] == "MultiPolygon" else [geo["coordinates"]]
                for poly in polys:
                    areas[str(feature["properties"]["Pincode"])].append((-90, 90, poly))
    if not areas:
        raise ValueError("India PIN boundaries missing")
    return areas


def pin_evidence(areas, code, xy):
    """Retain the containing PIN slice or the nearest qualifying outer vertex."""
    edge = span(areas, code, xy)
    if edge:
        return {"interval": edge}
    vertices = ((lat, lng) for _, _, poly in areas.get(code, ()) for lng, lat in poly[0])
    closest = min(vertices, key=lambda p: distance(xy, p), default=None)
    if closest and distance(xy, closest) <= 5:
        return {"pin": code, "vertex": list(closest)}
    return None


def near_pin(areas, code, xy):
    return pin_evidence(areas, code, xy) is not None


def verified_pin(f, r):
    code = postal_code(f)
    proof = r.get("pin_check")
    if not code or not isinstance(proof, dict):
        return False
    edge = proof.get("interval")
    if isinstance(edge, list) and len(edge) == 4:
        return edge[:2] == [code, r["lat"]] and edge[2] <= r["lng"] <= edge[3]
    vertex = proof.get("vertex")
    return (
        proof.get("pin") == code and isinstance(vertex, list) and len(vertex) == 2
        and all(type(x) in (float, int) and abs(x) <= limit for x, limit in zip(vertex, (90, 180)))
        and distance(point(r), vertex) <= 5
    )


def refresh(factories, replay=False):
    CACHE.mkdir(parents=True, exist_ok=True)
    areas = boundaries(replay)
    pins = pin_areas(replay)
    active = {i: f for i, f in factories.items() if f["registration_active"] and f["registered_address"]}
    result = {
        i: record(f, "Inactive registration without a current mappable address.")
        for i, f in factories.items()
        if i not in active
    }
    result.update(echo(active, replay))
    result.update(
        census({i: f for i, f in active.items() if f["country"] == "US" and i not in result}, replay)
    )
    for a in read(ROOT / "eprtr_archive.json"):
        i = a["fei"]
        f = active.get(i)
        if f and (a["fda_name"], a["fda_address"], a["facility_id"]) == (
            f["name"],
            f["registered_address"],
            f.get("eprtr_archive", {}).get("facility_id"),
        ):
            result[i] = record(
                f,
                "EEA v4 historical facility (2007–2019). " + (a["site_note"] or ""),
                "eea_eprtr",
                "facility",
                point(a),
                a["facility_id"],
                retrieved="2026-12-26",
            )
    # Single-site reviews live in the snapshot itself, shared ones in HUBS. Never carry one
    # forward to a new address, or silently replace a priority site with a PIN.
    prior = read(SNAPSHOT)
    for i, f in active.items():
        if i in result:
            continue
        old = prior.get(i, {})
        if old.get("address_sha256") == fingerprint(f) and (
            old.get("review_hold") or (old["geo_source"] == "reviewed_site" and not old.get("hub"))
        ):
            result[i] = old
        elif f["hotspot_id"] or f["bsi_amr"] or f.get("regulatory_orders"):
            raise ValueError(f"Coordinate review required for {i}")
    for i, r in geonames({i: f for i, f in active.items() if i not in result}, replay, pins).items():
        f = factories[i]
        located = r["geo_source"] and (f["country"] != "IN" or near_pin(pins, postal_code(f), point(r)))
        result[i] = r if located else hub(f) or r
    markers = {h["id"]: point(h) for h in read(DATA / "hotspots.json")}
    for i, r in result.items():
        f = factories[i]
        if not r["geo_source"]:
            continue
        xy = point(r)
        edge = span(areas, jurisdiction(f), xy)
        if not edge and f["country"] == "IE":
            edge = span(areas, "IE-OSI", xy)
            if edge:
                edge[0] = "IE"
                r["coastal_check"] = "Ordnance Survey Ireland 2024 via geoBoundaries IRL ADM0"
        if xy in markers.values():
            raise ValueError(f"Reused basin marker for {i}")
        if f["hotspot_id"] and distance(xy, markers[f["hotspot_id"]]) > 25 and not r.get("basin_exception"):
            raise ValueError(f"Review basin distance for {i}")
        if not edge:
            if r["geo_source"] in {"epa_echo", "eea_eprtr", "reviewed_site"}:
                raise ValueError(f"Reported site outside expected jurisdiction: {i}")
            result[i] = record(f, "Candidate outside land polygon. No offshore or coastal override.")
        else:
            if f["country"] == "IN":
                proof = pin_evidence(pins, postal_code(f), xy)
                if not proof:
                    result[i] = record(f, "No corroborating India Post PIN boundary within 5 km.")
                    continue
                r["pin_check"] = proof
            r["land_interval"] = edge
    return result


def lookup(f, snapshot, fda_only=False):
    r = snapshot.get(f["fei"])
    if not f["registration_active"] or not f["registered_address"]:
        return EMPTY.copy(), False
    if not r or r.get("address_sha256") != fingerprint(f):
        return EMPTY.copy(), True
    source = r["geo_source"]
    if not source or (fda_only and source not in {"epa_echo", "us_census"}):
        return EMPTY.copy(), False
    if (
        r["locality_level"] not in LEVELS.get(source, ())
        or r["geo_precision"] != precision(r["locality_level"])
        or not in_bounds(f, r)
        or (f["country"] == "IN" and not verified_pin(f, r))
        or (source in {"epa_echo", "us_census"} and f["country"] != "US")
        or (source == "epa_echo" and r["source_id"] != (f.get("epa_echo") or {}).get("registry_id"))
        or (source == "eea_eprtr" and r["source_id"] != f.get("eprtr_archive", {}).get("facility_id"))
    ):
        return EMPTY.copy(), True
    return {k: r[k] for k in EMPTY}, False


def summarize(factories, snapshot, fda_only=False):
    stale = missing = 0
    for f in factories.values():
        fields, invalid = lookup(f, snapshot, fda_only)
        f.update(fields)
        if invalid and f["fei"] not in snapshot:
            missing += 1
        else:
            stale += invalid
    by_precision = Counter(f["geo_precision"] for f in factories.values())
    by_source = Counter(f["geo_source"] for f in factories.values() if f["geo_source"])
    return {
        "total_factories": len(factories),
        "mapped_count": sum(by_source.values()),
        "unlocated_count": by_precision["unlocated"],
        "by_precision": {k: by_precision.get(k, 0) for k in ("facility_reported", "postal_or_city", "street", "unlocated")},
        "by_source": dict(sorted(by_source.items())),
        "stale_count": stale,
        "missing_count": missing,
        "method_error_km": errors(snapshot, fda_only),
        "source_error_km": errors(snapshot, fda_only, by_source=True),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument(
        "--refresh",
        action="store_true",
        help="Download and validate new inputs, retaining address-pinned reviews",
    )
    group.add_argument("--replay", action="store_true", help="Rebuild from cached downloads without network access")
    args = parser.parse_args()
    factories = read(DATA / "factories.json")
    if args.refresh or args.replay:
        if read(DATA / "meta.json")["build_mode"] != "full":
            parser.error("A full build must precede refresh")
        snapshot = refresh(factories, args.replay)
        dump(SNAPSHOT, snapshot)
    print(json.dumps(summarize(factories, read(SNAPSHOT)), indent=2))


def attribution(snapshot, fda_only):
    items = [
        (
            "epa_frs",
            "EPA ECHO FRS facility coordinates",
            sources.EPA + "get_facilities",
            "Registry points for matched US facilities, US public domain.",
        ),
        ("us_census", "US Census Batch Geocoder", CENSUS, "TIGER street interpolation, US public domain."),
    ]
    if not fda_only:
        items.extend(
            [
                (
                    "geonames",
                    "GeoNames",
                    "https://www.geonames.org/",
                    "cities1000, reviewed localities and postal means. CC BY 4.0.",
                ),
                (
                    "osm",
                    "© OpenStreetMap contributors",
                    "https://www.openstreetmap.org/copyright",
                    "Reviewed locations, ODbL 1.0.",
                ),
                (
                    "india_post",
                    "India Post GIS via DataMeet and Purushottam Mohanty",
                    "https://github.com/purushottammohanty/indiapost-gis",
                    "Reviewed post office locality proxies and PIN boundary checks.",
                ),
            ]
        )
    retrieved = max(r["retrieved_at"] for r in snapshot.values())
    return [{"id": k, "name": n, "url": u, "coverage": c, "retrieved_at": retrieved} for k, n, u, c in items]


def stats(values):
    return {
        "n": len(values),
        "median": round(statistics.median(values), 3),
        "p90": round(sorted(values)[math.ceil(0.9 * len(values)) - 1], 3),
    }


def errors(snapshot, fda_only=False, *, by_source=False):
    """Do not reuse an audited distance if a point or registration changed."""
    groups = defaultdict(list)
    for i, control in read(ROOT / "geocode_audit.json").items():
        row = snapshot.get(i)
        if not row or [row["address_sha256"], row["geo_source"], *point(row)] != control["audited"]:
            continue
        if fda_only and row["geo_source"] != "epa_echo":
            continue
        group = row["geo_precision"]
        if group == "postal_or_city":
            group = "postal" if row["locality_level"] == "postal" else "city"
        groups[row["geo_source"] if by_source else group].append(distance(point(row), control["reference"]))
    return {group: stats(d) for group, d in sorted(groups.items())}


if __name__ == "__main__":
    main()
