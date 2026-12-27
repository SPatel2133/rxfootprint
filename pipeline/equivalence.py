"""FDA Orange Book therapeutic equivalence groups and the more-documented options within them.

A group is one raw Orange Book heading: ingredient, dosage form and route, strength and a single
A-series code. The Orange Book, not the free-text NDC name or dosage form, decides what is
equivalent, so "TABLET" and "TABLET, FILM COATED" listings of one AB-rated drug share a group.
"""

import re
from collections import defaultdict

if __package__:
    from . import sources as src
else:
    import sources as src

# Best to worst documented, in the same order as web/src/lib/tiers.ts. A studied region is only
# context from the literature, so it never ranks below a site's own EPA compliance record.
TIERS = ("bsi_certified", "company_disclosed", "undisclosed", "hotspot_undisclosed", "epa_flagged")
A_CODE = re.compile(r"A[A-Z]\d*")
# AB for ordinary dosage forms, AP for injected solutions and powders. The code must match exactly.
OPTION_CODE = re.compile(r"AP|AB\d*")
MARKETED = {"RX", "OTC"}


def heading(text):
    """Uppercase, single spaces, without the "**Federal Register determination...**" footnotes."""
    return " ".join(text.split("**", 1)[0].upper().split())


def group_key(row):
    """Ingredient, form and route, and strength exactly as the Orange Book prints them."""
    return tuple(heading(row[k]) for k in ("Ingredient", "DF;Route", "Strength"))


def groups(rows):
    """Group ID by (application, normalized strength).

    None when rows disagree, including a withdrawn row at the same strength, or when the code is
    blank, not A-rated, or lists several reference products (such as "AB1,AB2"), which no single
    group can represent.
    """
    found = defaultdict(set)
    for row in rows:
        code = row["TE_Code"].strip().upper() if row["Type"] in MARKETED else ""
        found[src.orange_key(row)].add((*group_key(row), code))
    result = {}
    for key, values in found.items():
        if key[1] and len(values) == 1:
            (value,) = values
            if A_CODE.fullmatch(value[-1]):
                result[key] = "|".join(value)
    return result


def applicants(rows):
    """Marketed applications in each group. A multi-code product counts in every group it is rated for."""
    result = defaultdict(set)
    for row in rows:
        if row["Type"] in MARKETED:
            for code in row["TE_Code"].strip().upper().split(","):
                if A_CODE.fullmatch(code):
                    result["|".join((*group_key(row), code))].add(src.orange_key(row)[0])
    return dict(result)


def ob_group_id(d):
    return None if d.get("orange_book_discontinued") else d.get("ob_group_id")


def group_route(group):
    """The route in a group's "INJECTABLE;INJECTION" heading."""
    return group.split("|")[1].rpartition(";")[2]


def comparable(d):
    """The group used to offer options. Only AB and AP ratings are offered, as the interface says."""
    group = ob_group_id(d)
    return group if group and OPTION_CODE.fullmatch(group.rsplit("|", 1)[1]) else None


def application(d):
    return d.get("anda") or d.get("nda")


def independent(d, option):
    """Another labeler's copy of the same FDA application comes from the same source, so it is no alternative."""
    own, other = application(d), application(option)
    routes = d.get("route"), option.get("route")
    return (
        option["ndc"] != d["ndc"]
        and not (own and own == other)
        and (not all(routes) or src.routes_compatible(*routes))
    )


def options_overlap(options):
    if not options:
        return None
    feis = {site["fei"] for d in options for site in d["factories"] if site.get("fei")}
    return {
        "option_count": len(options),
        "distinct_andas": len({d["anda"] for d in options if d.get("anda")}),
        "distinct_factories": len(feis),
        "single_factory_concentration": len(feis) == 1,
    }


def qualifies(d, ordered=frozenset()):
    """The product's weakest site tier.

    None for non-antibiotics (no independent effluent standard exists outside antibiotics),
    or when any site is flagged, regional, under an order, or known only from an address or label text.
    """
    if not d.get("is_antibiotic"):
        return None
    sites = d["factories"]
    if not sites or any(
        f.get("epa_violation_flag")
        or f.get("hotspot_id")
        or f.get("unconfirmed_address_match")
        or f.get("prose_match_unconfirmed")
        or f.get("fei") in ordered
        for f in sites
    ):
        return None
    worst = max(TIERS.index(f["tier"]) for f in sites)
    return worst if worst <= TIERS.index("company_disclosed") else None


def alternatives(index, ordered=frozenset()):
    """List antibiotic equivalents whose every site is better documented. `ordered` holds FEIs with regulatory orders."""
    members = defaultdict(list)
    for d in index:
        d["has_more_documented_option"] = False
        d["more_documented_alternatives"] = []
        d["options_overlap"] = None
        if d.get("is_antibiotic") and (group := comparable(d)):
            members[group].append(d)
    for group in members.values():
        candidates = [(d, worst) for d in group if (worst := qualifies(d, ordered)) is not None]
        for d in group:
            options = [
                o for o, worst in candidates if worst < TIERS.index(d["best_tier"]) and independent(d, o)
            ]
            d["more_documented_alternatives"] = [o["ndc"] for o in options]
            d["options_overlap"] = options_overlap(options)
            d["has_more_documented_option"] = bool(options)


def labeler_ids(index):
    """One ID per labeler. FDA spells some names several ways, and some firms hold several labeler codes."""
    parent = {}

    def root(key):
        while parent.setdefault(key, key) != key:
            key = parent[key]
        return key

    for d in index:
        code, name = root(("code", d["ndc"].split("-")[0])), root(("name", src.firm(d["labeler"])))
        parent[max(code, name)] = min(code, name)
    return {d["ndc"]: root(("code", d["ndc"].split("-")[0])) for d in index}


def mark_shared_applications(index):
    """Count the labelers here selling each product's exact FDA application, its own labeler included.

    Several labels on one application lead back to one application holder, whatever the names on the box.
    """
    ids, labelers = labeler_ids(index), defaultdict(set)
    for d in index:
        if app := application(d):
            labelers[app].add(ids[d["ndc"]])
    for d in index:
        d["shared_anda_labeler_count"] = len(labelers.get(application(d), ())) or 1


def without_other_labeler(index):
    """AB- or AP-rated products with no equivalent from another labeler in this index."""
    labelers = defaultdict(set)
    for d in index:
        if group := comparable(d):
            labelers[group].add(d["labeler"])
    return [d for d in index if (group := comparable(d)) and labelers[group] == {d["labeler"]}]


def mark_other_applicants(index, applications):
    """Count marketed applications the Orange Book lists beyond ours, where the index holds no other labeler.

    Without this a gap in our index would read as a sole-source product.
    """
    for d in without_other_labeler(index):
        others = applications.get(d["ob_group_id"], set()) - {application(d)}
        if others:
            d["orange_book_other_applications"] = len(others)


def only_products(index):
    """Products that may be called the only one: no other labeler here and none in the Orange Book."""
    return [d for d in without_other_labeler(index) if not d.get("orange_book_other_applications")]
