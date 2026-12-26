"""Acquire BSI's public Antibiotic Manufacturing Standard directory.

    python3 pipeline/bsi.py [--refresh]

The result is a checked-in snapshot, bsi_directory.csv, which the build reads
offline. Scope and site decisions stay in reference_data.BSI_SITES, reviewed by
hand. A directory row on its own only ever establishes company-level presence.
"""

import argparse
import csv
import hashlib
import html
import re
import time
from collections import Counter
from pathlib import Path
from urllib.parse import quote, urlencode

if __package__:
    from . import sources as src
else:
    import sources as src

BASE = (
    "https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/"
    "validation-and-verification/"
)
STANDARD = "Antibiotic Manufacturing Standard"
SNAPSHOT = Path(__file__).with_name("bsi_directory.csv")
FIELDS = (
    "license",
    "product_id",
    "company",
    "model",
    "description",
    "manufactured_at",
    "standard_edition",
    "original_registration_date",
    "effective_date",
    "valid_until",
    "retrieved_at",
)
# Page order is unstable, so rows can repeat on one page and go missing from
# another. Country and company searches recover them. Terms cover parent and trade names.
COMPANY_QUERIES = (
    "Sandoz",
    "Teva",
    "Pliva",
    "GlaxoSmithKline",
    "GSK",
    "Pfizer",
    "Hospira",
    "Cipla",
    "Shionogi",
    "Viatris",
    "Mylan",
    "Aurobindo",
    "Eugia",
    "Apitoria",
    "Fresenius",
    "Labesfal",
    "Dobfar",
    "Qilu",
    "Sun Pharma",
    "Hikma",
    "Lupin",
    "Reddy",
    "Alkem",
    "Centrient",
)


# Each row has one registered country, so these partition the directory.
COUNTRIES = [
    "Algeria",
    "Australia",
    "Austria",
    "Bangladesh",
    "Belgium",
    "Brasil",
    "Canada",
    "China",
    "Croatia",
    "Denmark",
    "Egypt",
    "Finland",
    "France",
    "Germany",
    "Greece",
    "Hungary",
    "India",
    "Ireland",
    "Israel",
    "Italy",
    "Japan",
    "Netherlands",
    "Norway",
    "Pakistan",
    "Poland",
    "Portugal",
    "Romania",
    "Singapore",
    "Slovakia",
    "Slovenia",
    "South Africa",
    "Spain",
    "Sweden",
    "Switzerland",
    "Taiwan",
    "Turkey",
    "United Kingdom",
    "United States",
]


def card_text(fragment):
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", fragment)).split())


def parse_results(raw):
    """Return (reported total, rows) for one page of the product directory."""
    page = raw.decode("utf-8", errors="replace")
    total = re.search(r"Results\s+\d+\s*-\s*\d+\s+Of\s+(\d+)", page)
    rows = []
    for card in re.findall(r'(?s)<li class="cdc-card">(.*?View Certificate</a>)', page):
        link = re.search(r"product-directory-details/\?license=([^&\"]+)&(?:amp;)?productid=(\d+)", card)
        if not link or STANDARD not in card:
            continue
        name = re.search(r"(?s)<h2[^>]*>(.*?)</h2>", card)
        model = re.search(r"(?s)<li><strong>Model number:</strong>(.*?)</li>", card)
        rows.append(
            {
                "license": html.unescape(link[1]).replace("%20", " ").replace("+", " "),
                "product_id": link[2],
                "company": card_text(name[1]) if name else "",
                "model": card_text(model[1]) if model else "",
            }
        )
    return int(total[1]) if total else 0, rows


def lines(raw):
    page = re.sub(r"(?s)<(script|style)\b.*?</\1>", "", raw.decode("utf-8", errors="replace"))
    page = html.unescape(re.sub(r"<[^>]+>", "\n", page))
    return [" ".join(line.split()) for line in page.splitlines() if line.strip()]


def between(values, start, stops):
    """Collect lines after the one beginning with `start`, up to any stop line."""
    for i, line in enumerate(values):
        if line.startswith(start):
            found = [line[len(start) :].strip()]
            for following in values[i + 1 :]:
                if following.startswith(stops):
                    break
                found.append(following)
            return [x for x in found if x]
    return []


# BSI types this label by hand: "Manufactured at:", "Manufacturing location", "Manufcatured at:".
SITE_LABEL = re.compile(r"(?:manuf\w*|site|location)(?:\s+(?:at|by|site|location|address))*\s*:?", re.IGNORECASE)


def parse_detail(raw):
    """Contact names and email addresses on these pages are never returned."""
    text = lines(raw)
    edition = next((x for x in text if x.startswith("Minimizing risk")), "")
    table = text[text.index("Branded As") + 1 :] if "Branded As" in text else []
    footer = next((i for i, x in enumerate(table) if x.startswith(("Explore BSI", "All Products"))), None)
    table = table[:footer]
    label = next(((i, m) for i, x in enumerate(table) if (m := SITE_LABEL.match(x))), None)
    site = []
    if label:
        index, match = label
        site = [table[index][match.end() :].strip(), *table[index + 1 :]]
    elif "Kitemark advanced search" in text:
        # One page omits the label. Its address still starts with the client's name.
        client = text[text.index("Kitemark advanced search") + 1]
        site = table[table.index(client) :] if client in table else []
    return {
        "license": next(iter(between(text, "Certificate number:", ("Description",))), ""),
        "description": "; ".join(between(text, "Description:", ("Standard",))),
        "manufactured_at": ", ".join(x.rstrip(",") for x in site if x),
        "standard_edition": edition,
    }


def parse_certificate(raw):
    text = lines(raw)
    dates = between(text, "Original Registration Date", ("Related Sites",))
    dates = [x for x in dates if re.fullmatch(r"\d{4}-\d{2}-\d{2}", x)]
    if len(dates) != 4:
        raise ValueError("Unexpected BSI certificate dates")
    return {
        "license": next(iter(between(text, "Certificate Number:", ("Scope",))), ""),
        "original_registration_date": dates[0],
        "effective_date": dates[1],
        "valid_until": dates[3],
    }


def results_url(page=None, company=None, country=None):
    query = {"companyname": company} if company else {"standard": STANDARD}
    if country:
        query["country"] = country
    if page:
        query["currentPageIndex"] = page
    return BASE + "product-directory-results/?" + urlencode(query)


def detail_url(row):
    return BASE + f"product-directory-details/?license={quote(row['license'])}&productid={row['product_id']}"


def certificate_url(license_number):
    return BASE + "client-directory-certificate/" + quote(license_number)


def merge(pages):
    """Deduplicate on the certificate and product ID, never on the display name."""
    result = {}
    for rows in pages:
        for row in rows:
            old = result.setdefault((row["license"], row["product_id"]), row)
            if old != row:
                raise ValueError(f"Conflicting BSI directory rows for {row['license']}")
    return result


def acquire(refresh=False, seconds=1500):
    folder = src.CACHE / "bsi" / "directory"
    folder.mkdir(parents=True, exist_ok=True)
    deadline = time.monotonic() + seconds

    def fetch(urls, parse):
        """Reuse a cached page only when it still parses."""
        found = {}
        for key in list(urls):
            path = folder / (key + ".html")
            if path.exists() and not refresh:
                try:
                    found[key] = parse(key, path.read_bytes())[1]
                    del urls[key]
                except ValueError:
                    pass

        def save(key, value):
            temp = folder / (key + ".part")
            temp.write_bytes(value[0])
            temp.replace(folder / (key + ".html"))
            found[key] = value[1]

        if urls:
            src.fetch_batch(urls, parse, save, workers=4, interval=0.35, deadline=deadline)
        return found

    def results(key, raw):
        total, rows = parse_results(raw)
        if not total and key.startswith("standard-"):
            raise ValueError("Missing BSI directory total")
        return raw, (total, rows)

    total = fetch({"standard-0": results_url()}, results)["standard-0"][0]
    count = (total + 49) // 50
    pages = fetch({f"standard-{i}": results_url(i) for i in range(count)}, results)
    if {n for n, _ in pages.values()} != {total}:
        raise ValueError("BSI directory changed during pagination. Rerun with --refresh.")
    paginated = merge(rows for _, rows in pages.values())

    def searches(tag, names):
        urls = {}
        for name in names:
            key = f"{tag}-" + re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
            urls[key] = results_url(**{tag: name})
        first = fetch(dict(urls), results)
        more = {
            f"{key}-{i}": urls[key] + f"&currentPageIndex={i}"
            for key, (n, _) in first.items()
            for i in range(1, (n + 49) // 50)
        }
        return [rows for found in (first, fetch(more, results)) for _, rows in found.values()]

    listed = merge([paginated.values(), *searches("country", COUNTRIES)])
    names = {row["company"] for row in listed.values()}
    listed = merge([listed.values(), *searches("company", sorted(names | set(COMPANY_QUERIES)))])
    if len(listed) != total:
        raise ValueError(f"BSI reports {total} rows, found {len(listed)}. Add a country or company query.")

    def detail(key, raw):
        value = parse_detail(raw)
        if value["license"].replace(" ", "") != key.split("-")[1] or not value["manufactured_at"]:
            raise ValueError(f"Unexpected BSI product page {key}")
        return raw, value

    def certificate(key, raw):
        value = parse_certificate(raw)
        if value["license"].replace(" ", "") != key.split("-")[1]:
            raise ValueError(f"Unexpected BSI certificate page {key}")
        return raw, value

    details = fetch(
        {f"product-{k[0].replace(' ', '')}-{k[1]}": detail_url(row) for k, row in listed.items()}, detail
    )
    certificates = fetch(
        {f"certificate-{n.replace(' ', '')}": certificate_url(n) for n in {k[0] for k in listed}}, certificate
    )
    rows = []
    for (number, product), row in sorted(listed.items()):
        key = number.replace(" ", "")
        path = folder / f"product-{key}-{product}.html"
        rows.append(
            dict(
                row,
                **{k: v for k, v in details[path.stem].items() if k != "license"},
                **{k: v for k, v in certificates["certificate-" + key].items() if k != "license"},
                retrieved_at=time.strftime("%Y-%m-%d", time.gmtime(path.stat().st_mtime)),
            )
        )
    return total, len(paginated), rows


COUNTRY_ALIASES = {"Itlay": "Italy", "Brasil": "Brazil", "P.R. China": "China", "Telangana": "India"}


def site_country(row):
    """Country of the certified site, which can differ from the client's own."""
    found = [
        (match.start(), COUNTRY_ALIASES.get(name, name))
        for name in {*COUNTRIES, *COUNTRY_ALIASES}
        for match in re.finditer(r"\b" + re.escape(name) + r"\b", row["manufactured_at"])
    ]
    if not found:
        raise ValueError(f"Unknown country for {row['license']}: {row['manufactured_at']}")
    return max(found)[1]


def current(rows, day):
    """Rows whose certificate is in force on an ISO date."""
    return [r for r in rows if r["effective_date"] <= day <= r["valid_until"]]


def directory(path=SNAPSHOT):
    with path.open(encoding="utf-8", newline="") as file:
        rows = list(csv.DictReader(file))
    keys = Counter((r["license"], r["product_id"]) for r in rows)
    if not rows or tuple(rows[0]) != FIELDS or max(keys.values()) > 1:
        raise ValueError("Invalid BSI directory snapshot")
    return rows


def digest(path=SNAPSHOT):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true", help="Ignore cached BSI pages")
    args = parser.parse_args(argv)
    total, paginated, rows = acquire(args.refresh)
    temp = SNAPSHOT.with_suffix(".part")
    with temp.open("w", encoding="utf-8", newline="") as file:
        writer = csv.DictWriter(file, FIELDS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    temp.replace(SNAPSHOT)
    print(
        f"Directory reports {total} rows. Pagination gave {paginated} distinct, country and company searches "
        f"brought it to {len(rows)} rows and {len({r['license'] for r in rows})} certificates."
    )


if __name__ == "__main__":
    main()
