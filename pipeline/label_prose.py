"""Maker statements in a label's text, such as "Manufactured by: Lupin Limited, Goa 403722, India".

This is what the label says in prose, not an FDA establishment record. It names a company, sometimes
a town, and rarely one factory. Nothing here is matched to an FEI, and nothing here earns a tier.
"""

import re
from bisect import bisect_right

NS = "{urn:hl7-org:v3}"
ROLES = ("manufactured_by", "manufactured_for", "distributed_by")
NDC_SYSTEM = "2.16.840.1.113883.6.69"
PRODUCT_CODE = re.compile(r"(?<![\d-])\d{4,5}-\d{3,4}(?!\d)")
PANEL, INSTRUCTIONS = "51945-4", "59845-8"  # LOINC section codes
BREAKS = {"paragraph", "item", "title", "td", "th", "caption", "br", "list", "table", "tr"}
MAX_TEXT = 240
MAX_ROWS = 8  # Lines between two statements that belong together.

MADE = r"(?:manufactured|manufacured|manufacutred|mfd\.?|mfg\.?|manuf\.?|made)"
ALSO = r"(?:\s*(?:and|&|/|,)\s*(?:packaged|packed|distributed|marketed|tested|released|bottled)(?:\s+by)?)*"
ALSO_BY = r"(?:\s*(?:and|&|/|,)\s*(?:packaged|packed|distributed|marketed)\s+by\b)*"  # "Manufactured by, Packed by:"
PLACE = r"(?:\s+in\s+(?:the\s+)?\w+(?:\s\w+)?)?"  # "Manufactured In Canada By:"
ANCHOR = re.compile(
    rf"(?P<repack>\b(?:re-?packaged|re-?packed|re-?labell?ed)\b[^:]{{0,40}}?\b(?:by|for)\b)"
    rf"|(?P<manufactured_by>\b{MADE}{ALSO}{PLACE}\s*by\b{ALSO_BY}|\bmanufacturer\s*:)"
    rf"|(?P<manufactured_for>\b{MADE}{ALSO}{PLACE}\s*(?:exclusively\s+)?for\b)"
    r"|(?P<distributed_by>\b(?:(?:packaged|marketed|exported)\s*(?:and|&|/)\s*)?(?:distributed|dist\.?|marketed)(?:\s*(?:and|&|/)\s*(?:marketed|distributed))?\s*by\b|\bdistributor\s*:)",
    re.IGNORECASE,
)
# "Manufactured for: Camber Pharmaceuticals ... By: Hetero Labs Limited" names the maker last.
BARE_BY = re.compile(r"^by\s*:?\s+(?=[A-Z])|^by\s*:\s*|^by\s*:?\s*$", re.IGNORECASE)
# "Apotex Inc. Apotex Corp." under two headings whose columns were flattened into one line.
COMPANY = r"[A-Z][\w.&'’-]*(?: [\w.&'’-]+){0,5}?,? (?:Inc|Corp|LLC|Ltd|Limited|GmbH)\b\.?"
TWO_COMPANIES = re.compile(rf"({COMPANY})[,\s]+({COMPANY})")
# Flattened rows: "Toronto, Ontario Weston, FL / Canada 33326". A printed province in
# the first column and a ZIP in the second disambiguate the single country. Bound each
# field because labels can omit every separator between successive headings.
CANADA_FIRST = re.compile(
    r"[, ]{1,3}[^,\d]{1,50}, (?:Alberta|British Columbia|Manitoba|New Brunswick|Newfoundland and Labrador|"
    r"Nova Scotia|Ontario|Prince Edward Island|Qu[eé]bec|Saskatchewan|Northwest Territories|Nunavut|Yukon) "
    r"[^,\d]{1,50}, [A-Z ]{2,24},? Canada \d{5}\b",
    re.IGNORECASE,
)
MADE_IN = re.compile(r"\b(?:made|manufactured|product)\s+(?:in|of)\s+(?:the\s+)?([A-Z][A-Za-z.]*(?:\s+[A-Z][A-Za-z.]*)*)", re.IGNORECASE)
# Anything from here on is no longer the name or address.
STOP = re.compile(
    r"\b(?:rev(?:ised|ision)?\b\s*[:.\d]|revised\b|rev\s+[A-Z\d]|iss(?:ued)?\s*[:.\d]|rx\s+only|code\s*(?:no\.?)?\s*:|m\.?\s?l\.?\s*no|"
    r"for\s+(?:inquir\w*|more|further|additional|all|medical|product|customer)\b|to\s+report|call\b|contact\b|visit\b|questions\b|"
    r"this\s+(?:product|medication|patient|leaflet)|all\s+(?:other|brand|trade|registered)|"
    r"brands?\s+listed|trademarks?\b|store\b|keep\s+(?:out|this)|see\s+(?:the|usp|package)|dispense\b|ndc\b|"
    r"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{4}|\d{1,2}/\d{2,4}\b|www\.|https?:|"
    r"product\s*(?:no|code)|lot\s*(?:no|:)|exp\b|patent|copyright|telephone|tel\s*[:.]|phone|made\s+in|product\s+of|"
    r"us\s+license|item\s+(?:no|#)|package\s+label|principal\s+display|mfg\.?\s*(?:lic|$)|manufactured\s*$|by\s*:?\s*$)"
    r"|\(?\b\d{3}\)?[ -]\s?\d{3}-\d{4}\b|\b1-\d{3}-|\bbarcode\b|[©®™]",
    re.IGNORECASE,
)
COLON = re.compile(r"\s*:")
INVISIBLE = re.compile("[\u200b-\u200f\u2060\ufeff\xad]")
PRINT_CODE = re.compile(r"\d{4,} \[\d+\]|[A-Z]{0,4}[\d/-]*\d{3,}[A-Z\d/-]*|(?=.*\d)(?=.*[A-Z])[A-Z\d/-]{6,}")
# A logo replaces the name on some labels and leaves only "Lake Zurich, IL 60047".
TOWN = re.compile(r"[A-Z][A-Za-z .]+,? [A-Z]{2} \d{5}")
# Some labels spell the trademark sign as letters, or leave a print-shop field in the text.
MARK = re.compile(r"\s*\bTM\b|(?<=[A-Z]{3})TM\b|\s*\bSAPCODE\b")
NAME = re.compile(r"[A-Z0-9][\w.&'’()/-]*(?:[ ,]|$)")
NOT_NAMES = re.compile(
    r"(?:the|a|an|this|these|and|or|use|fermentation|synthesis|us|you|your|each|date|name|address|tablets?|capsules?)\b",
    re.IGNORECASE,
)
SENTENCE = re.compile(r"\b(?:is|are|was|were|has|have|should|may|can|will|must|contains?|supplied|available|indicated)\b")

COUNTRIES = {
    "Australia": "australia", "Austria": "austria", "Bangladesh": "bangladesh", "Belgium": "belgium",
    "Brazil": "brazil", "Bulgaria": "bulgaria", "Canada": "canada", "China": r"china|p\.? ?r\.? china", "Croatia": "croatia",
    "Cyprus": "cyprus", "Czech Republic": "czech republic|czechia", "Denmark": "denmark", "Finland": "finland",
    "France": "france", "Germany": "germany", "Greece": "greece", "Hungary": "hungary", "India": "india",
    "Ireland": "ireland", "Israel": "israel", "Italy": "italy", "Japan": "japan", "Jordan": "jordan",
    "Latvia": "latvia", "Lithuania": "lithuania", "Malta": "malta", "Mexico": "(?<!new )mexico", "Netherlands": "netherlands|holland",
    "Norway": "norway", "Pakistan": "pakistan", "Poland": "poland", "Portugal": "portugal", "Romania": "romania",
    "Saudi Arabia": "saudi arabia", "Singapore": "singapore", "Slovakia": "slovakia|slovak republic", "Slovenia": "slovenia", "South Africa": "south africa",
    "South Korea": "(?:south |republic of )?korea", "Spain": "spain", "Sweden": "sweden",
    "Switzerland": "switzerland", "Taiwan": r"taiwan(?:, r\.?o\.?c\.?)?", "Thailand": "thailand", "Turkey": "turkey|türkiye",
    "United Arab Emirates": "united arab emirates|u\\.?a\\.?e\\.?", "United Kingdom": "united kingdom|u\\.?k\\.?|england|scotland",
    "United States": r"united states(?: of america)?|u\.?s\.?a\.?", "Vietnam": "viet ?nam",
}
COUNTRY = {name: re.compile(rf"(?<![\w-])(?:{pattern})(?!\w)", re.IGNORECASE) for name, pattern in COUNTRIES.items()}


def countries(text):
    """Every country named, in order. "Pharmaceuticals USA, Inc." is a company name."""
    text = re.sub(r"\b(?:USA|U\.S\.A\.?|US|India|Canada|UK|Israel|Ireland)\b(?=,? (?:Inc|LLC|Ltd|Limited|Corp|LP|Pvt|Private|Co)\b)", "", text)
    return [name for _, name in sorted((m.end(), name) for name, pattern in COUNTRY.items() for m in pattern.finditer(text))]


def country(text):
    """The last country named, since addresses end with it."""
    found = countries(text)
    return found[-1] if found else None


def tag(node):
    return node.tag.rsplit("}", 1)[-1]


def words(cell):
    return " ".join("".join(cell.itertext()).split())


def is_heading(text):
    """A role heading and nothing else."""
    return bool((found := ANCHOR.match(text)) and not re.search(r"\w", text[found.end() :]))


def columns(table):
    """The cells of a table with role headings side by side, column by column. None for any other table.

    "Manufactured by: | Manufactured for:" over "Apotex Inc. | Apotex Corp." reads down, not across.
    """
    # The table's own rows. Rows of a table nested in a cell are read with that cell.
    groups = [[child] if tag(child) == "tr" else child for child in table if tag(child) in {"tr", "thead", "tbody", "tfoot"}]
    rows = [[cell for cell in row if tag(cell) in {"td", "th"}] for group in groups for row in group]
    for top, row in enumerate(rows):
        filled = [text for cell in row if (text := words(cell))]
        if len(filled) > 1 and all(map(is_heading, filled)):
            break
    else:
        return None
    if top + 1 == len(rows) or any(cell.get("rowspan", "1") != "1" for row in rows for cell in row):
        return None
    starts, below = [], []
    for row in rows[top:]:
        at = 0
        for cell in row:
            if row is rows[top]:
                starts.append(at)
                below.append([])
            below[bisect_right(starts, at) - 1].append(cell)
            span = cell.get("colspan", "1")
            at += int(span) if span.isdigit() else 1
    return [cell for group in (*rows[:top], *below) for cell in group]


def lines(text):
    """The visible lines of a section, broken where the label breaks them."""
    out = [""]

    def walk(node):
        block = tag(node) in BREAKS
        if tag(node) == "table" and (cells := columns(node)):
            for cell in cells:
                walk(cell)
            return
        if block:
            out.append("")
        out[-1] += node.text or ""
        for child in node:
            walk(child)
            out[-1] += child.tail or ""
        if block:
            out.append("")

    walk(text)
    return [line for raw in out if (line := " ".join(INVISIBLE.sub("", raw.replace("\xa0", " ")).split()))]


def anchors(line):
    """Role headings. Mid-line ones need a colon or a preceding sentence end, so ordinary prose never matches."""
    repack_end = None
    for match in ANCHOR.finditer(line):
        # "Repackaged By / Distributed By: X" describes the repackager twice.
        if repack_end is not None and not re.search(r"\w", line[repack_end : match.start()]):
            continue
        if match.lastgroup == "repack":
            repack_end = match.end()
        # lines() leaves single spaces, so two characters hold the last visible one.
        before = line[max(0, match.start() - 2) : match.start()].rstrip()
        if not before or before[-1] in ".;:)]|•*" or before[-1].isdigit() or COLON.match(line, match.end()):
            yield match.lastgroup, match.start(), match.end()


def valid(name):
    """A company name: capitalized, not a sentence, not left blank."""
    name = name.strip(" :;,.–-*•")
    return bool(
        len(re.findall(r"[^\W\d_]", name)) >= 3 and NAME.match(name) and not NOT_NAMES.match(name)
        and not SENTENCE.search(name) and not TOWN.match(name)
    )


def trim(text):
    text = MARK.sub("", text)
    if stop := STOP.search(text):
        text = text[: stop.start()]
    return text.strip(" :;,–-*•|")


def block(rows, start, offset):
    """Name and address after a heading, up to five short lines, ending at the next heading or notice."""
    parts, made_in = [], None
    for i in range(start, min(start + 7, len(rows))):
        row = rows[i][offset:] if i == start else rows[i]
        # Only the first one matters. Listing them all would take quadratic time on a line of headings.
        following = next((a for a in anchors(row) if i > start or a[1] > 0), None)
        cut = row[: following[1]] if following else row
        if found := MADE_IN.search(cut):
            made_in = made_in or country(found[1])
        kept = trim(cut)
        stopped = bool(STOP.search(cut))
        if i > start and parts and (len(cut) > 130 or SENTENCE.search(cut) or BARE_BY.match(cut)):
            break
        if parts and PRINT_CODE.fullmatch(kept):
            break
        if kept and kept not in parts:
            parts.append(kept)
        if following or (stopped and parts) or len(parts) >= 6:
            # "Made in India" often follows the address directly.
            if not following and not made_in and i + 1 < len(rows) and (found := MADE_IN.match(rows[i + 1])):
                made_in = country(found[1])
            break
    return parts, made_in


def join(parts):
    """One line, without a comma after "Sandoz GmbH for"."""
    return re.sub(r"\b(for|and|of),", r"\1", ", ".join(p.rstrip(",") for p in parts))


def statement(head, address, role, made_in, origin, name):
    return {
        "text": f"{head}: {address}" + (f" (made in {made_in})" if made_in else ""),
        "role": role,
        "country_mentioned": made_in or origin,
        "made_in": made_in,
        "name": re.sub(r"\W+", " ", name.split(",")[0]).strip().casefold(),
    }


def statements(rows):
    """Every well-formed maker statement in one section, in order."""
    result, unnamed, last = [], None, 0
    for i, row in enumerate(rows):
        for role, start, end in anchors(row):
            if role == "repack":
                unnamed, last = None, -MAX_ROWS
                continue
            parts, made_in = block(rows, i, end)
            head = row[start:end].rstrip(" :")
            if not parts:
                unnamed = role, head
                continue
            address = join(parts)
            pair, before, unnamed = unnamed and TWO_COMPANIES.match(address), unnamed, None
            if pair:
                # The headings and names stay in column order. A lone country is ambiguous
                # unless the other address fields establish which column it belongs to.
                tail = address[pair.end() :]
                places = countries(tail)
                canada_first = places == ["Canada"] and CANADA_FIRST.match(tail)
                for n, (r, h) in enumerate((before, (role, head))):
                    origin = places[n] if len(places) == 2 and r == "manufactured_by" else None
                    company = pair[n + 1]
                    if canada_first and n == 0 and r == "manufactured_by":
                        origin = "Canada"
                        company += ", Canada"
                    result.append(statement(h, company, r, made_in, origin, pair[n + 1]))
                last = i
                continue
            if not valid(parts[0]):
                continue
            # "Manufactured by Sandoz GmbH for Sandoz Inc., Princeton, NJ": the address is not the maker's.
            maker = re.split(r"\bfor\b", address, maxsplit=1, flags=re.IGNORECASE)[0]
            # A distributor's own address says nothing about where the drug was made.
            origin = country(head) or (country(maker) if role == "manufactured_by" else None)
            found = statement(head, address, role, made_in, origin, maker)
            # "Manufactured by: X. Manufactured for: Y. Made in China": the last line is about the product.
            if made_in and role != "manufactured_by" and result and i - last <= MAX_ROWS and not result[-1]["country_mentioned"]:
                result[-1].update(text=f"{result[-1]['text']} (made in {made_in})", country_mentioned=made_in, made_in=made_in)
            result.append(found)
            last = i
        if (by := BARE_BY.match(row)) and any(
            role == "manufactured_for" for line in rows[max(0, i - 5) : i] for role, *_ in anchors(line)
        ):
            parts, made_in = block(rows, i, by.end())
            if parts and valid(parts[0]):
                address = join(parts)
                result.append(statement("By", address, "manufactured_by", made_in, country(address), parts[0]))
                last = i
    return result


def section_name(section):
    code = section.find(NS + "code")
    name = code.get("displayName") if code is not None else None
    if not name:
        title = section.find(NS + "title")
        name = " ".join("".join(title.itertext()).split()) if title is not None else ""
    return re.sub(r"\s+section$", "", name.strip(), flags=re.IGNORECASE).capitalize()[:80] or "Unnamed section"


def same(left, right):
    """Two spellings of one company, such as "Lupin Limited" and "Lupin Ltd", or "Mayne Pharma" and "Maynepharma"."""
    if not left.split() or not right.split():
        return False
    short, long = sorted((left.split()[0], right.split()[0]), key=len)
    return short == long or len(short) >= 5 and long.startswith(short)


def sections(root):
    """Every maker statement on the label, with the section that holds it.

    `products` holds the codes a package panel prints, out of those the label covers. It is empty for any
    other text. `instructions` marks Instructions for Use, which can name the maker of a device.
    """
    covered = {c.get("code") for c in root.iter(NS + "code") if c.get("codeSystem") == NDC_SYSTEM}
    result = []
    for section in root.iter(NS + "section"):
        code = section.find(NS + "code")
        kind = code.get("code") if code is not None else None
        for text in section.findall(NS + "text"):
            rows = lines(text)
            if found := statements(rows):
                printed = {n for row in rows for n in PRODUCT_CODE.findall(row)} & covered if kind == PANEL else set()
                name = section_name(section)
                result.extend(dict(s, section=name, products=printed, instructions=kind == INSTRUCTIONS) for s in found)
    return result


def maker(root):
    return best(about(sections(root)))


def about(found, ndc=None):
    """The statements that can describe this product, or the whole label when no product is given.

    A shared label prints one panel per product, so another product's panel does not count. Instructions for
    Use that name none of the companies on the rest of the label belong to a device, such as a nebulizer.
    """
    if ndc:
        found = [s for s in found if not s["products"] or ndc in s["products"]] or found
    drug = [s for s in found if not s["instructions"]]
    if drug and not any(same(s["name"], d["name"]) for s in found if s["instructions"] for d in drug):
        return drug
    return found


def best(found):
    """The label's best maker statement, or None.

    "Manufactured by" outranks "Manufactured for", which outranks "Distributed by". When a label names
    different manufacturers, as kits and shared labels do, the text cannot say which made this product.
    """
    for role in ROLES:
        group = [s for s in found if s["role"] == role]
        if not group:
            continue
        if any(not same(group[0]["name"], s["name"]) for s in group):
            return None
        # Prefer the statement that also names a country.
        chosen = dict(next((s for s in group if s["country_mentioned"]), group[0]))
        if len(chosen["text"]) > MAX_TEXT:
            chosen["text"] = chosen["text"][: MAX_TEXT - 1].rsplit(" ", 1)[0].rstrip(",;") + "…"
        return {key: chosen[key] for key in ("text", "role", "country_mentioned", "section")}
    return None


def agreed(items):
    """One statement for a product with several current labels, or None when they name different makers."""
    items = [i for i in items if i]
    first = next((i for role in ROLES for i in items if i["role"] == role), None)
    if not first:
        return None
    names = {i["text"].split(": ", 1)[1].split(",")[0].casefold() for i in items if i["role"] == first["role"]}
    return first if all(same(min(names), n) for n in names) else None
