"""Maker statements in a label's text, such as "Manufactured by: Lupin Limited, Goa 403722, India".

This is what the label says in prose, not an FDA establishment record. It names a company, sometimes
a town, and rarely one factory. Nothing here is matched to an FEI, and nothing here earns a tier.
"""

import re

NS = "{urn:hl7-org:v3}"
ROLES = ("manufactured_by", "manufactured_for", "distributed_by")
BREAKS = {"paragraph", "item", "title", "td", "th", "caption", "br", "list", "table", "tr"}
MAX_TEXT = 240

MADE = r"(?:manufactured|manufacured|manufacutred|mfd\.?|mfg\.?|manuf\.?|made)"
ALSO = r"(?:\s*(?:and|&|/|,)\s*(?:packaged|packed|distributed|marketed|tested|released|bottled)(?:\s+by)?)*"
PLACE = r"(?:\s+in\s+(?:the\s+)?\w+(?:\s\w+)?)?"  # "Manufactured In Canada By:"
ANCHOR = re.compile(
    rf"(?P<repack>\b(?:re-?packaged|re-?packed|re-?labell?ed)\b[^:]{{0,40}}?\b(?:by|for)\b)"
    rf"|(?P<manufactured_by>\b{MADE}{ALSO}{PLACE}\s*by\b|\bmanufacturer\s*:)"
    rf"|(?P<manufactured_for>\b{MADE}{ALSO}{PLACE}\s*(?:exclusively\s+)?for\b)"
    r"|(?P<distributed_by>\b(?:(?:packaged|marketed|exported)\s*(?:and|&|/)\s*)?(?:distributed|dist\.?|marketed)(?:\s*(?:and|&|/)\s*(?:marketed|distributed))?\s*by\b)",
    re.IGNORECASE,
)
# "Manufactured for: Camber Pharmaceuticals ... By: Hetero Labs Limited" names the maker last.
BARE_BY = re.compile(r"^by\s*:?\s+(?=[A-Z])|^by\s*:\s*|^by\s*:?\s*$", re.IGNORECASE)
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


def country(text):
    """The last country named, since addresses end with it. "Pharmaceuticals USA, Inc." is a company name."""
    text = re.sub(r"\b(?:USA|U\.S\.A\.?|US|India|Canada|UK|Israel|Ireland)\b(?=,? (?:Inc|LLC|Ltd|Limited|Corp|LP|Pvt|Private|Co)\b)", "", text)
    found = [(m.end(), name) for name, pattern in COUNTRY.items() for m in pattern.finditer(text)]
    return max(found)[1] if found else None


def lines(text):
    """The visible lines of a section, broken where the label breaks them."""
    out = [""]

    def walk(node):
        block = node.tag.rsplit("}", 1)[-1] in BREAKS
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
        before, after = line[: match.start()].rstrip(), line[match.end() :]
        if not before or before[-1] in ".;:)]|•*" or re.match(r"\s*:", after) or re.search(r"\d$", before):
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
        following = [a for a in anchors(row) if i > start or a[1] > 0]
        cut = row[: following[0][1]] if following else row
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


def statements(rows):
    """Every well-formed maker statement in one section, in order."""
    result = []
    for i, row in enumerate(rows):
        for role, start, end in anchors(row):
            if role == "repack":
                continue
            parts, made_in = block(rows, i, end)
            if not parts or not valid(parts[0]):
                continue
            head = row[start:end]
            address = join(parts)
            # "Manufactured by Sandoz GmbH for Sandoz Inc., Princeton, NJ": the address is not the maker's.
            maker = re.split(r"\bfor\b", address, maxsplit=1, flags=re.IGNORECASE)[0]
            result.append(
                {
                    "text": f"{head.rstrip(' :')}: {address}" + (f" (made in {made_in})" if made_in else ""),
                    "role": role,
                    # A distributor's own address says nothing about where the drug was made.
                    "country_mentioned": made_in or country(head) or (country(maker) if role == "manufactured_by" else None),
                    "name": re.sub(r"\W+", " ", maker.split(",")[0]).strip().casefold(),
                }
            )
        if (by := BARE_BY.match(row)) and any(
            role == "manufactured_for" for line in rows[max(0, i - 5) : i] for role, *_ in anchors(line)
        ):
            parts, made_in = block(rows, i, by.end())
            if parts and valid(parts[0]):
                address = join(parts)
                result.append(
                    {
                        "text": f"By: {address}" + (f" (made in {made_in})" if made_in else ""),
                        "role": "manufactured_by",
                        "country_mentioned": made_in or country(address),
                        "name": re.sub(r"\W+", " ", parts[0].split(",")[0]).strip().casefold(),
                    }
                )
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
    """Every maker statement on the label, with the section that holds it."""
    return [
        dict(s, section=section_name(section))
        for section in root.iter(NS + "section")
        for text in section.findall(NS + "text")
        for s in statements(lines(text))
    ]


def maker(root):
    return best(sections(root))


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
