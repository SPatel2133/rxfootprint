"""Seeded, offline property checks. Run python3 tests/fuzz_rxfootprint.py 42."""

import argparse
import json
import random
import sys
from collections import Counter
from decimal import Decimal, InvalidOperation
from fractions import Fraction
from pathlib import Path
from xml.etree import ElementTree
from xml.etree.ElementTree import ParseError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pipeline import (
    categories,
    equivalence,
    everyday,
    geocode,
    label_prose,
    medicaid,
    sources,
    spl,
    tri,
)
from pipeline import who_rules as who

ROUNDS = 400
DAY = "2026-12-25"
SID = "11111111-2222-3333-4444-555555555555"
REJECTIONS = (ValueError, TypeError, InvalidOperation)


def check(condition, detail):
    if not condition:
        raise AssertionError(detail)


def screen(case):
    name, level, destination, process, treatment, point, loq, value = case
    options = {
        "ingredient": name,
        "level": level,
        "destination": destination,
        "process": process,
        "treatment": treatment,
        "sample_point": point,
        "method": "ECA",
        "loq_ng_l": loq,
    }
    res, eco = who.WHO_PNEC[name]
    res = res or 50
    eco = eco or res
    factor = {"sea": 100, "inland": 10, "land": 1, "horticulture": 1}[destination]
    if factor > 1 and point == "before_wwtp" and level == "good":
        factor *= 10
    ceiling = min(eco * factor, res if level == "stringent" else res * factor)
    # A sufficiently sensitive method at a valid sampling point must pass below both ceilings.
    for x in (0, ceiling - Decimal("0.001"), ceiling, ceiling + 1):
        result = who.evaluate_effluent(concentration_ng_l=x, **dict(options, loq_ng_l=1))
        check(result.passed == (x < ceiling), (x, ceiling, result))
    good, strict = [
        who.evaluate_effluent(concentration_ng_l=value, **dict(options, level=t))
        for t in ("good", "stringent")
    ]
    check(not strict.passed or (good.passed and loq < res), (strict, good))
    check(
        not who.evaluate_effluent(
            concentration_ng_l=0, **dict(options, level="stringent", loq_ng_l=res)
        ).passed,
        "LOQ equality passed",
    )
    for t in ("good", "stringent"):
        result = who.evaluate_effluent(
            concentration_ng_l=0, **dict(options, level=t, method="ECM", process="fermentation")
        )
        check(not result.passed, result)
    for dest in ("land", "horticulture", "internal_reuse"):
        check(
            who.evaluate_zld(dest, contained_until_removed=True, verified=True) == (dest == "internal_reuse"),
            dest,
        )


def rq(case):
    result = who.amria_industry_rq(**case)
    volume = sum(case[k] for k in ("site_l", "municipal_l", "receiving_l"))
    exact = Fraction(case["loss_to_water_g"] * 10**9, volume * case["pnec_ng_l"])
    for field in ("onsite_removal", "municipal_removal"):
        exact *= 1 - Fraction(case[field])
    check(
        result.is_finite()
        and result >= 0
        and (result < 1) == (exact < 1)
        and abs(Fraction(result) - exact) <= exact * Fraction(1, 10**24),
        (result, exact),
    )
    diluted = who.amria_industry_rq(**dict(case, receiving_l=case["receiving_l"] + 1))
    check(0 <= diluted <= result, (result, diluted))


def reject(case):
    func, args = case
    try:
        result = getattr(who, func)(**args)
    except REJECTIONS:
        return
    check(hasattr(result, "passed") and not result.passed, result)


def label(rng):
    ndcs = [f"{rng.randrange(10000, 99999)}-{i:03}" for i in range(rng.randint(2, 5))]
    codes = rng.sample(["C43360", "C82401", "C73606", "C73607", "C25391"], len(ndcs))
    ambiguous = rng.choice([True, False])
    ids = "".join(
        f'<id root="1.3.6.1.4.1.519.1" extension="{i}"/>'
        for i in (["123456789", "987654321"] if ambiguous else ["123456789"])
    )
    acts, products = [], []
    for ndc, code in zip(ndcs, codes):
        ref = f'<code code="{ndc}" codeSystem="2.16.840.1.113883.6.69"/>'
        products.append(
            f"<subject><manufacturedProduct><manufacturedProduct>{ref}"
            "</manufacturedProduct></manufacturedProduct></subject>"
        )
        display = rng.choice(["manufacture", "RePaCk", "ANALYSIS", "製造"])
        acts.append(
            f'<performance><actDefinition><code code="{code}" displayName="{display}" '
            'codeSystem="2.16.840.1.113883.3.26.1.1"/><product><manufacturedProduct>'
            f"<manufacturedMaterialKind>{ref}</manufacturedMaterialKind></manufacturedProduct>"
            "</product></actDefinition></performance>"
        )
    acts += [acts[0], acts[0].replace(codes[0], "C00000")]
    rng.shuffle(acts)
    rng.shuffle(products)
    xml = (
        f'<document xmlns="urn:hl7-org:v3"><setId root="{SID}"/><versionNumber value="2"/>'
        '<effectiveTime value="20260228"/><assignedEntity><assignedOrganization>'
        f"{ids}<name>Δ</name></assignedOrganization>{''.join(acts)}</assignedEntity>"
        f"{''.join(products)}</document>"
    )
    return xml, dict(zip(ndcs, codes)), ambiguous


INDEX = {"123456789": "1", "987654321": "2"}


def products(case):
    xml, expected, ambiguous = case
    raw = xml.encode()
    found = list(spl.parse_label(raw, INDEX, spl.header(raw)))
    check(sorted(n for n, _ in found) == sorted(expected), "product set changed")
    for ndc, item in found:
        declarations = item["declarations"]
        (d,) = declarations
        code = expected[ndc]
        check(
            d["referenced_product_code"] == ndc
            and d["operation_codes"] == [code]
            and d["operations"] == [spl.OPERATIONS[code]],
            d,
        )
        check(d["fei"] == (None if ambiguous else "1"), d)
        check(spl.operations(declarations) == (set() if ambiguous else {code}), d)


def bounded_entities(case):
    # Same branching structure as a billion-laughs document, capped at 64 leaves.
    # A parser may reject DTDs or accept the bounded expansion. No product may change.
    xml, expected, ambiguous = case
    declarations = ['<!ENTITY a "ha">']
    for parent, child in zip("abcdef", "bcdefg"):
        declarations.append(f'<!ENTITY {child} "&{parent};&{parent};">')
    raw = "<!DOCTYPE document [" + "".join(declarations) + "]>" + xml.replace("Δ", "&g;")
    try:
        products((raw, expected, ambiguous))
    except (ParseError, ValueError) as error:
        # Only a parser rejection is acceptable, not a failure unpacking an empty result.
        if isinstance(error, ValueError) and "Malformed DailyMed" not in str(error):
            raise


def malformed(xml):
    raw = xml.encode()
    try:
        info = spl.header(raw)
    except (ValueError, ParseError):
        pass
    else:
        raise AssertionError(info)
    # parse_label is lazy. Exercise it independently even after header rejects.
    try:
        records = list(spl.parse_label(raw, INDEX, {"set_id": SID}))
    except (ValueError, ParseError):
        return
    check(not records, "untrusted declarations emitted")


def address(case):
    raw, name, street, city, zipcode = case
    check(len(sources.address_parts(raw)) == 4, "address shape")
    key = sources.epa_key(name, street, city, "NY", zipcode)
    check(key == sources.epa_key(name, street, city, "NY", zipcode[:5]), key)
    full = f"{street}, Buffalo, New York (NY) {zipcode}, US"
    parsed = sources.address_parts(full)
    check(parsed == (street, "Buffalo", "New York", ("NY", zipcode[:5])), parsed)
    row = {
        "FacName": "Lab Inc",
        "FacStreet": street,
        "FacCity": "Buffalo",
        "FacState": "NY",
        "FacZip": zipcode,
    }
    canonical = sources.epa_key("Lab", street.replace("Street", "St"), "buffalo", "NY", zipcode)
    check(sources.echo_index([row])[canonical] == row, canonical)
    check(sources.echo_index([row, dict(row, RegistryID="2")])[canonical] is None, canonical)


def strength(case):
    n, unit, noise = case
    mg = Decimal(n) * {"g": 1000, "ug": Decimal(".001"), "mcg": Decimal(".001"), "mg": 1}[unit]
    expected = format(mg.normalize(), "f") + "mg"
    key = sources.normalized_strength
    check(key(f"{n} {unit}") == expected, expected)
    check(key(f"{n}{unit}/5mL") == expected + "/5ml", expected)
    check(key(f"{n}{unit}/5mL") != key(f"{n}{unit}"), "concentration collapsed")
    result = key(noise)
    check(result is None or isinstance(result, str), result)


def grouped(amount):
    compact, spaced = f"{amount:,}mg", f"{amount:,} mg"
    keys = [sources.normalized_strength(s) for s in (compact, spaced, f"{amount}mg")]
    check(len(set(keys)) == 1, keys)


def row(event, kind, value="20", version="1", submission="1"):
    return {
        "DMREventId": event,
        "LimitValueId": "1",
        "VersionNmbr": version,
        "NmbrOfSubmission": submission,
        "LimitTypeCode": kind,
        "ExceedencePct": "100",
        "DMRValueNmbr": value,
        "LimitValueNmbr": "10",
        "LimitUnitCode": "1",
        "DMRUnitCode": "1",
        "LimitUnitDesc": "mg/L",
        "StatisticalBaseDesc": "Daily",
        "MonitoringPeriodEndDate": "30-Jun-24",
        "NPDESViolations": [{"NPDESViolationId": event, "ViolationCode": "E90"}],
    }


def summarize(rows):
    parameter = {
        "ParameterDesc": "BOD, 5-day, 20 deg. C",
        "MonitoringLocationDesc": "Outlet",
        "DischargeMonitoringReports": rows,
    }
    chart = {
        "RegistryId": "R",
        "SourceId": "P",
        "StartDate": DAY,
        "EndDate": DAY,
        "PermFeatures": [{"PermFeatureNmbr": "001", "Parameters": [parameter]}],
    }
    cache = {"R": {"permits": ["P"], "retrieved_at": DAY}, "P": {"chart": chart, "retrieved_at": DAY}}
    return sources.dmr_summary(cache, "R")


def amendments(rows):
    summary = summarize(rows)
    check(
        summary["numeric_exceedances"] == summary["action_level_results"] == 1
        and summary["dmr_rows_reviewed"] == len(rows)
        and [d["npdes_violation_id"] for d in summary["top_numeric_exceedances"]] == ["live"],
        summary,
    )


def tie(rows):
    def outcome(items):
        try:
            s = summarize(items)
        except ValueError:
            return "rejected"
        return s["numeric_exceedances"], s["action_level_results"]

    a, b = outcome(rows), outcome(rows[::-1])
    check(a == b, (a, b))


def finite(rows):
    try:
        s = summarize(rows)
    except REJECTIONS:
        return
    json.dumps(s, allow_nan=False)


def orange_groups(case):
    rows, held = case
    groups = equivalence.groups(rows)
    listed = equivalence.applicants(rows)
    for (application, _), group in groups.items():
        code = group.split("|")[-1]
        check(equivalence.A_CODE.fullmatch(code), group)
        check(application in listed[group], (application, group))
    check(equivalence.groups(rows[::-1]) == groups, "row order changed a group")
    index = [
        {
            "ndc": str(i),
            "labeler": labeler,
            "ob_group_id": groups.get(key),
            "anda": key[0],
            "best_tier": tier,
            "route": route,
            "factories": [{"fei": str(site), "tier": tier, **({"unconfirmed_address_match": True} if guess else {})}]
            if site
            else [],
        }
        for i, (key, labeler, tier, site, route, guess) in enumerate(held)
    ]
    ordered = {"3"}
    equivalence.alternatives(index, ordered)
    by_ndc = {d["ndc"]: d for d in index}
    for d in index:
        for ndc in d["more_documented_alternatives"]:
            o = by_ndc[ndc]
            check(d["ob_group_id"] and o["ob_group_id"] == d["ob_group_id"] and o is not d, (d, o))
            check(o["factories"] and o["factories"][0]["fei"] not in ordered, o)
            check(o["anda"] != d["anda"], (d, o))
            check(not o["factories"][0].get("unconfirmed_address_match"), o)
            check(sources.routes_compatible(d["route"], o["route"]), (d, o))
            check(equivalence.TIERS.index(o["best_tier"]) < equivalence.TIERS.index(d["best_tier"]), (d, o))
    equivalence.mark_other_applicants(index, listed)
    for d in equivalence.only_products(index):
        others = {x["labeler"] for x in index if x["ob_group_id"] == d["ob_group_id"]} - {d["labeler"]}
        check(not others and listed[d["ob_group_id"]] == {d["anda"]}, d)


def vials(case):
    """A vial or bag strength resolves to its own Orange Book row or to none, never to another size."""
    amounts, chosen, volume, style, listed_size = case
    rows = [
        {"Ingredient": "X", "DF;Route": "INJECTABLE;INJECTION", "Strength": f"EQ {a}MG BASE/VIAL", "Appl_Type": "A", "Appl_No": "1"}
        for a in amounts
    ]
    wanted = sources.orange_key(rows[amounts.index(chosen)])
    text = f"{chosen} mg/{volume}mL" if style == "total" else f"{Decimal(chosen) / volume} mg/mL"
    packaging = [{"description": f"10 VIAL in 1 CARTON  / {volume} mL in 1 VIAL"}] if listed_size else []
    found = sources.product_key(
        "ANDA-1", text, [{"name": "x", "strength": text}], packaging, "INTRAVENOUS", sources.orange_applications(rows)
    )
    resolved = found in {sources.orange_key(r) for r in rows}
    check(found == wanted or not resolved, (case, found))
    # A stated container always identifies the row. A bare concentration never does.
    check(resolved == (listed_size or style == "total"), (case, found))


def medicaid_totals(rows):
    head = "State,Labeler Code,Product Code,Year,Suppression Used,Number of Prescriptions,Total Amount Reimbursed"
    totals = medicaid.aggregate([head, *(",".join(r) for r in rows)])
    expected = Counter()
    for state, labeler, product, year, suppressed, rx, _ in rows:
        if state == "XX" and year == "2025" and suppressed == "false" and rx.isdigit():
            expected[labeler + product] += int(rx)
    check({k: rx for k, (rx, _) in totals.items() if rx} == {k: v for k, v in expected.items() if v}, totals)


def prose(case):
    paragraphs, name, role = case
    body = "".join(f"<paragraph>{p}</paragraph>" for p in paragraphs)
    root = ElementTree.fromstring(f'<document xmlns="urn:hl7-org:v3"><section><text>{body}</text></section></document>')
    found = label_prose.maker(root)
    if name is None:
        check(found is None, found)
    else:
        check(found and found["role"] == role and name in found["text"], (found, name))


GOVERNMENT = {"epa_echo", "us_census"}
GEO_PAIRS = {(geocode.precision(level), source) for source, levels in geocode.LEVELS.items() for level in levels}


def located(fields):
    """Check one published coordinate block and say whether it has a point."""
    check(set(fields) == set(geocode.EMPTY), fields)
    if fields["geo_precision"] == "unlocated":
        check(fields == geocode.EMPTY, fields)
        return False
    check((fields["geo_precision"], fields["geo_source"]) in GEO_PAIRS, fields)
    for key, limit in (("lat", 90), ("lng", 180)):
        check(type(fields[key]) is float and -limit <= fields[key] <= limit, fields)
    return True


def coordinates(case):
    """Published points survive only while the registration and the evidence still agree."""
    site, row, field, corrupt = case
    fei = site["fei"]
    fields, stale = geocode.lookup(site, {fei: row})
    check(not stale and fields == {k: site[k] for k in geocode.EMPTY}, fields)
    mapped = located(fields)
    public, _ = geocode.lookup(site, {fei: row}, True)
    check(public == (fields if fields["geo_source"] in GOVERNMENT else geocode.EMPTY), public)
    check(geocode.lookup(site, {})[0] == geocode.EMPTY, "missing row kept a point")
    check(geocode.lookup(dict(site, registration_active=False), {fei: row}) == (geocode.EMPTY, False), "inactive")
    if site["registered_address"]:
        changed = dict(site, **{field: (site[field] or "") + "x"})
        check(geocode.fingerprint(changed) != row["address_sha256"], field)
        check(geocode.lookup(changed, {fei: row}) == (geocode.EMPTY, True), "stale point kept")
        check(changed["registered_address"] or not mapped, "point without an address")
    if mapped:
        check(geocode.lookup(site, {fei: {**row, **corrupt}}) == (geocode.EMPTY, True), corrupt)


def india_proof(case):
    """No Indian point, reviewed or automatic, is published without its own PIN evidence."""
    site, row, delta = case
    code = geocode.postal_code(site)
    check(code and row["geo_precision"] == "postal_or_city" and geocode.verified_pin(site, row), row)
    proof = row["pin_check"]
    if "interval" in proof:
        name, lat, west, east = proof["interval"]
        broken = [[name, lat + delta, west, east], [name, lat, east + delta, east + 2 * delta], ["000000", lat, west, east], []]
        broken = [{"interval": edge} for edge in broken]
    else:
        lat, lng = proof["vertex"]
        broken = [dict(proof, pin="000000"), dict(proof, vertex=[lat + 1, lng]), dict(proof, vertex=[lat]), {"vertex": [lat, lng]}]
    for bad in (None, {}, "yes", *broken):
        result = geocode.lookup(site, {site["fei"]: dict(row, pin_check=bad)})
        check(result == (geocode.EMPTY, True), (bad, result))


def hubs(case):
    """A reviewed locality needs its own name, PIN and state in the registration."""
    site, name, wrong = case
    pins, _state, _words, xy, level, url, _note = geocode.HUBS[name]
    row = geocode.hub(site)
    check(row and row["hub"] == name and geocode.point(row) == tuple(round(x, 6) for x in xy), row)
    check((row["geo_precision"], row["geo_source"], row["source_id"]) == ("postal_or_city", "reviewed_site", url), row)
    check(level in {"village", "city"} and geocode.postal_code(site) in pins.split(), name)
    code = geocode.postal_code(site)
    # FDA sometimes writes the PIN with a space, so only its last three digits are swapped.
    head, tail = site["registered_address"].rsplit(code[3:], 1)
    for changed in (
        dict(site, registered_address=head + wrong + tail),
        dict(site, region="Assam"),
        dict(site, country="US"),
        dict(site, registered_address=f"Plot 1, Elsewhere, {code}, India (IND)"),
    ):
        check(geocode.hub(changed) is None, changed)


def square(center, half):
    lat, lng = center
    ring = [[lng + x * half, lat + y * half] for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1))]
    return (-90, 90, [ring])


def district(case):
    """The PIN polygon can overrule a district town. It never excuses a dispersed or conflicting cluster."""
    center, offsets, away, inside, state = case
    site = {
        "fei": "1", "name": "A", "country": "IN", "region": "Gujarat", "city": "Anytown",
        "address": "Plot 1", "registered_address": "Plot 1, Anytown, Gujarat 382213, India (IND)",
    }
    points = [(center[0] + a, center[1] + b) for a, b in offsets]
    # Worked out here rather than with geocode.cluster, so a looser limit there fails.
    middle = tuple(sum(axis) / len(points) for axis in zip(*points))
    compact = all(geocode.distance(p, middle) <= 25 for p in points)
    town = (center[0] + away, center[1])
    pins = {"382213": [square(center if inside else (center[0] - 3, center[1]), 1)]}
    cities = {("IN", "anytown"): [("9", "gujarat", town)]}
    row = geocode.resolve(site, cities, {("IN", "382213"): [(state, p) for p in points]}, pins)
    if state != "gujarat":
        check(row["lat"] is None and "state conflicts" in row["review_note"], row)
    elif not compact:
        check(row["geo_source"] != "geonames_postal", row)
    elif inside or geocode.distance(middle, town) <= 25:
        check(row["geo_source"] == "geonames_postal" and row["geo_precision"] == "postal_or_city", row)
    else:
        check(row["lat"] is None and "disagree" in row["review_note"], row)


def polygon(case):
    """Saved PIN evidence validates offline exactly when the point is inside or within 5 km."""
    center, half, xy = case
    xy = tuple(round(x, 6) for x in xy)
    areas = {"382213": [square(center, half)]}
    proof = geocode.pin_evidence(areas, "382213", xy)
    within = all(abs(a - b) < half for a, b in zip(center, xy))
    corners = [(center[0] + y * half, center[1] + x * half) for x in (-1, 1) for y in (-1, 1)]
    near = min(geocode.distance(xy, p) for p in corners) <= 5
    check(bool(proof) == (within or near), (proof, within, near))
    site = {"country": "IN", "registered_address": "Plot 1, District, Gujarat 382213, India (IND)"}
    row = {"lat": xy[0], "lng": xy[1], "pin_check": proof}
    check(geocode.verified_pin(site, row) == bool(proof), proof)
    check(not geocode.verified_pin(dict(site, registered_address="Plot 1, District, Gujarat 382214, India (IND)"), row), proof)


def everyday_roundtrip(case):
    """everyday.encode/decode roundtrips cleanly and keeps non-antibiotic defaults intact."""
    records, facs = case
    payload = everyday.encode(records, facs)
    check(payload["version"] == 1 and payload["n"] == len(records), payload)
    decoded = everyday.decode(payload, facs)
    check(len(decoded) == len(records), (len(decoded), len(records)))
    for orig, got in zip(records, decoded):
        for k in ("ndc", "generic_name", "labeler", "category", "best_tier", "spl_status", "site_link_status"):
            check(got.get(k) == orig.get(k), (k, orig.get(k), got.get(k)))
        for k in everyday.OMIT_FALSE_OR_NULL:
            expected = orig.get(k)
            if expected in (None, False):
                check(k not in got or got[k] in (None, False), (k, got.get(k)))
            else:
                check(got.get(k) == expected, (k, expected, got.get(k)))
        check(got["is_antibiotic"] is False and got["pnec_ng_l"] is None, got)
        check(got["more_documented_alternatives"] == [] and got["has_more_documented_option"] is False, got)
        check([f["fei"] for f in got["factories"]] == [f["fei"] for f in orig["factories"]], got["factories"])
        for of, gf in zip(orig["factories"], got["factories"]):
            for k in (*everyday.SITE_FIELDS, "tier", "linkage_method"):
                check(gf.get(k) == of.get(k), (k, of.get(k), gf.get(k)))


def category_check(case):
    """categories.classify is deterministic, valid, and gives antibiotics priority."""
    name, ingredients, classes, is_ab = case
    first = categories.classify(name, ingredients, classes, is_ab)
    second = categories.classify(name, ingredients, classes, is_ab)
    check(first == second, (first, second))
    check(first in categories.CATEGORY_LABELS, first)
    if is_ab:
        check(first == "antibiotics", first)


def non_ab_options_check(case):
    """Non-antibiotics never receive environmental alternatives even against certified equivalents."""
    group, tier, te_code = case
    target = {
        "ndc": "0001-0001", "is_antibiotic": False, "ob_group_id": group, "te_code": te_code,
        "anda": "ANDA-1", "best_tier": "undisclosed", "factories": [{"fei": "1", "tier": "undisclosed"}],
    }
    cand = {
        "ndc": "0002-0002", "is_antibiotic": False, "ob_group_id": group, "te_code": te_code,
        "anda": "ANDA-2", "best_tier": tier, "factories": [{"fei": "2", "tier": tier}],
    }
    equivalence.alternatives([target, cand])
    check(target["has_more_documented_option"] is False and target["more_documented_alternatives"] == [], target)


def tri_check(case):
    """TRI aggregation converts grams accurately, separates off-site transfers, and strips PII."""
    rows, target, expected_air, expected_transfer = case
    out = tri.aggregate_rows(rows, {target}, retrieved_at=DAY)
    check(set(out) <= {target}, set(out))
    if not out:
        return
    rec = out[target]
    for k in (
        "on_site_air_lb", "on_site_water_lb", "on_site_other_lb", "on_site_total_lb",
        "potw_transfer_lb", "off_site_transfer_lb", "off_site_release_lb",
    ):
        check(rec[k] >= 0, (k, rec[k]))
    check(abs(rec["on_site_air_lb"] - round(expected_air, 1)) <= 0.2, (rec["on_site_air_lb"], expected_air))
    check(abs(rec["off_site_transfer_lb"] - round(expected_transfer, 1)) <= 0.2, (rec["off_site_transfer_lb"], expected_transfer))
    check(rec["on_site_total_lb"] <= rec["on_site_air_lb"] + rec["on_site_water_lb"] + rec["on_site_other_lb"] + 0.5, rec)
    blob = json.dumps(rec).lower()
    for pii in ("contact", "email", "phone", "secret@"):
        check(pii not in blob, pii)


def main(seed):
    rng = random.Random(seed)
    counts, failures = Counter(), Counter()

    def run(group, case, test):
        counts[group] += 1
        try:
            test(case)
        except Exception as exc:  # noqa: BLE001 - report every counterexample and continue
            failures[group] += 1
            print(
                json.dumps(
                    {
                        "seed": seed,
                        "group": group,
                        "trial": counts[group],
                        "input": repr(case),
                        "error": f"{type(exc).__name__}: {exc}",
                    }
                )
            )

    names = sorted(who.WHO_PNEC)
    bad = [-1, float("nan"), float("inf"), -float("inf"), "NaN", "Inf", "x", "1\0", "−1", ""]
    noise = ["", None, "0", "NaN", "12\0 mg", "µg", "中, Łódź, Z, Ω", "  " * 32768, "9" * 2048, "中" * 65536]
    base = {
        "ingredient": "ciprofloxacin",
        "concentration_ng_l": 1,
        "level": "good",
        "process": "formulation",
        "method": "ECA",
        "loq_ng_l": 1,
    }
    factories, snapshot = geocode.read(geocode.DATA / "factories.json"), geocode.read(geocode.SNAPSHOT)
    feis = sorted(factories)
    indian = [k for k in feis if factories[k]["country"] == "IN" and factories[k]["geo_source"]]
    reviewed = [k for k in feis if snapshot[k].get("hub")]
    corruptions = [
        *({key: value} for key in ("lat", "lng") for value in (float("nan"), float("inf"), 181.0, -181.0, "1.0", None, 0)),
        {"lat": 90.5},
        {"geo_precision": "rooftop"},
        {"geo_precision": "unlocated"},
        {"geo_source": "nominatim"},
        {"locality_level": "rooftop"},
        {"locality_level": None},
        {"land_interval": None},
        {"land_interval": ["ZZ", 0.0, -180, 180]},
    ]
    for i in range(ROUNDS):
        fei = rng.choice(feis)
        field = rng.choice(["name", "registered_address", "country"])
        run("coordinates", (factories[fei], snapshot[fei], field, rng.choice(corruptions)), coordinates)
        fei = rng.choice(indian)
        run("India PIN", (factories[fei], snapshot[fei], rng.uniform(0.01, 2)), india_proof)
        fei = rng.choice(reviewed)
        run("India hub", (factories[fei], snapshot[fei]["hub"], str(rng.randrange(900, 999))), hubs)
        center = rng.uniform(9, 33), rng.uniform(70, 92)
        spread = rng.choice([0, 0.05, 0.6])
        offsets = [(rng.uniform(-spread, spread), rng.uniform(-spread, spread)) for _ in range(rng.randint(1, 8))]
        state = rng.choice(["gujarat", "gujarat", "gujarat", "maharashtra"])
        run("India district", (center, offsets, rng.uniform(-0.9, 0.9), rng.random() < 0.5, state), district)
        half = rng.uniform(0.02, 0.5)
        xy = tuple(x + rng.uniform(-1.4, 1.4) * half for x in center)
        run("PIN polygon", (center, half, xy), polygon)
        name = rng.choice(names)
        res = who.WHO_PNEC[name][0] or 50
        treatment = rng.choice(["in_house", "industrial_cetp", "municipal"])
        run(
            "WHO",
            (
                name,
                rng.choice(["good", "stringent"]),
                rng.choice(["land", "horticulture", "inland", "sea"]),
                rng.choice(sorted(who.PROCESSES)),
                treatment,
                "before_wwtp" if treatment == "municipal" else "outlet",
                rng.choice([1, res - 1, res, res + 1, res * 10]),
                rng.randrange(0, res * 2),
            ),
            screen,
        )
        args = {
            "loss_to_water_g": rng.randint(0, 1000),
            "site_l": rng.randint(1, 10**6),
            "municipal_l": rng.randrange(10**6),
            "receiving_l": rng.randrange(10**9),
            "pnec_ng_l": res,
            "onsite_removal": Decimal(rng.randrange(101)) / 100,
            "municipal_removal": Decimal(rng.randrange(101)) / 100,
        }
        run("RQ", args, rq)
        if i % 10 == 0:
            # All three sides of RQ = 1 with a common daily flow.
            for delta in (-1, 0, 1):
                run(
                    "RQ",
                    dict(
                        args,
                        loss_to_water_g=res,
                        site_l=10**9 + delta,
                        municipal_l=0,
                        receiving_l=0,
                        onsite_removal=0,
                        municipal_removal=0,
                    ),
                    rq,
                )
        for func, inputs, fields in [
            ("evaluate_effluent", base, ["concentration_ng_l", "loq_ng_l", "reaction_efficiency"]),
            ("amria_industry_rq", args, list(args)),
        ]:
            field = rng.choice(fields)
            run("invalid", (func, dict(inputs, **{field: rng.choice(bad)})), reject)
        if i % 10 == 0:
            run(
                "string number",
                ("evaluate_effluent", dict(base, concentration_ng_l=str(rng.randrange(10)))),
                reject,
            )
            run(
                "string proof",
                (
                    "evaluate_effluent",
                    dict(
                        base,
                        process="chemical_synthesis",
                        method="ECM",
                        reaction_efficiency=0.5,
                        documented_efficiency=rng.choice(["false", "0", "no"]),
                    ),
                ),
                reject,
            )

        xml, expected, ambiguous = label(rng)
        run("SPL", (xml, expected, ambiguous), products)
        if i % 10 == 0:
            run("bounded entities", (xml, expected, ambiguous), bounded_entities)
        # Bound expansion: use a recursive entity cycle and a truncated nested-entity tree.
        broken = [
            xml[: rng.randrange(1, len(xml))],
            xml.replace(' xmlns="urn:hl7-org:v3"', ""),
            xml.replace("Δ", "\0"),
            xml.replace("Δ", "&missing;"),
            '<!DOCTYPE document [<!ENTITY a "&b;&b;"><!ENTITY b "&a;&a;">]>' + xml.replace("Δ", "&a;"),
            '<!DOCTYPE document [<!ENTITY a "ha"><!ENTITY b "&a;&a;&a;">]>' + xml.replace("Δ", "&b;&c;"),
        ]
        run("XML reject", broken[i % len(broken)], malformed)
        run(
            "address",
            (
                rng.choice(noise),
                rng.choice(noise),
                f"{rng.randrange(9999)} Main Street",
                rng.choice(noise),
                f"{rng.randrange(100000):05}-1234",
            ),
            address,
        )
        run(
            "strength",
            (rng.randrange(10000), rng.choice(["ug", "mcg", "g", "mg"]), rng.choice(noise)),
            strength,
        )
        if i % 10 == 0:
            run("grouped strength", 1000 * rng.randint(1, 99), grouped)
        orange = [
            {
                "Ingredient": rng.choice(["A", "B"]),
                "DF;Route": rng.choice(["TABLET;ORAL", "CAPSULE;ORAL"]),
                "Strength": rng.choice(["500MG", "EQ 500MG BASE", "500MG **Federal Register**", "250MG"]),
                "TE_Code": rng.choice(["AB", "AB", "AB1", "AB2", "AB1,AB2", "AP", "BX", ""]),
                "Type": rng.choice(["RX", "RX", "RX", "OTC", "DISCN"]),
                "Appl_Type": rng.choice("AN"),
                "Appl_No": str(rng.randint(1, 6)),
            }
            for _ in range(rng.randint(1, 12))
        ]
        held = [
            (
                sources.orange_key(rng.choice(orange)),
                rng.choice("XYZ"),
                rng.choice(equivalence.TIERS),
                rng.randint(0, 5),
                rng.choice(["ORAL", "ORAL", "INTRAVENOUS", "ORAL, PARENTERAL"]),
                rng.random() < 0.2,
            )
            for _ in range(rng.randint(1, 8))
        ]
        run("Orange Book", (orange, held), orange_groups)
        amounts = rng.sample([250, 500, 750, 1000, 1250, 2000, 5000, 10000], rng.randint(1, 5))
        run(
            "vial strength",
            (amounts, rng.choice(amounts), rng.choice([2, 4, 5, 10, 20, 50]), rng.choice(["total", "per mL"]), rng.random() < 0.5),
            vials,
        )
        rows = [
            (
                rng.choice(["XX", "XX", "NY", "CA"]),
                rng.choice(["00093", "55150"]),
                rng.choice(["3147", "0208"]),
                rng.choice(["2025", "2025", "2024"]),
                rng.choice(["false", "false", "true"]),
                rng.choice(["11", "000000250", "", "nan", "-3", "n/a"]),
                "10.00",
            )
            for _ in range(rng.randint(1, 20))
        ]
        run("Medicaid", rows, medicaid_totals)
        company = rng.choice(["Lupin Limited", "Aurobindo Pharma Limited", "HIKMA FARMACÊUTICA (PORTUGAL), S.A."])
        head, role = rng.choice(
            [
                ("Manufactured by:", "manufactured_by"),
                ("Mfd. for", "manufactured_for"),
                ("Distributed By:", "distributed_by"),
                ("Distributor:", "distributed_by"),
            ]
        )
        filler = [
            "A decision should be made by a physician.",
            "Counts were made for each patient.",
            "Repackaged and Distributed By:",
            "Glucose tests (manufactured by Miles, Inc.) can give false results.",
            "Produced by fermentation.",
        ]
        text = rng.sample(filler, rng.randint(0, 3))
        named = rng.random() < 0.7
        if named:
            text += [head, company, "Revised: 01/2025"] if rng.random() < 0.5 else [f"{head} {company}<br/>Rev. 2"]
        run("label prose", (text, company if named else None, role), prose)
        rank = rng.randint(2, 10)
        newest = dict(row("old", "ENF", "1", str(rank), "2"), NPDESViolations=[], ExceedencePct=None)
        rows = [
            row("old", "ENF", version=str(rank - 1), submission="9"),
            row("old", "ENF", version=str(rank)),
            newest,
            row("live", "ENF"),
            row("alarm", "ALR"),
        ]
        rows += rng.choices(rows, k=rng.randint(1, 6))
        rng.shuffle(rows)
        run("DMR", rows, amendments)
        if i % 10 == 0:
            conflict = row(str(rank), "ENF")
            cleared = dict(conflict, NPDESViolations=[], DMRValueNmbr="1", ExceedencePct=None)
            run("DMR tie", [conflict, cleared], tie)
            run("DMR finite", [row(str(rank), "ENF", rng.choice(["NaN", "Infinity", "1e400"]))], finite)

        # v10.0.0 everyday catalog, category classifier, non-antibiotic option gate, and TRI aggregation.
        fac_keys = feis[:5]
        sample_facs = {k: {s: factories[k][s] for s in everyday.SITE_FIELDS} for k in fac_keys}
        batch = []
        for j in range(rng.randint(0, 6)):
            linked = rng.random() < 0.75
            links = []
            if linked:
                for fk in rng.sample(fac_keys, rng.randint(1, min(3, len(fac_keys)))):
                    links.append({
                        "fei": fk,
                        **sample_facs[fk],
                        "tier": rng.choice(("undisclosed", "epa_flagged")),
                        "linkage_method": rng.choice(("SPL_DUNS_FEI", "ADDRESS_MATCH")),
                        "api_mfr": rng.random() < 0.1,
                        "bsi_certified": False,
                    })
            batch.append({
                "ndc": f"{1000 + j:04d}-{rng.randrange(1000, 9999)}",
                "generic_name": rng.choice(["ibuprofen", "metformin hydrochloride", "atorvastatin calcium", "sertraline"]),
                "brand_or_product_name": rng.choice([None, "Advil", "Glucophage"]),
                "brand_name": rng.choice([None, "Advil"]),
                "labeler": rng.choice(["Acme Pharma", "Generic Corp"]),
                "dosage_form": rng.choice(["TABLET", "CAPSULE", None]),
                "route": rng.choice(["ORAL", None]),
                "strength": rng.choice(["500 mg", "20 mg", None]),
                "category": rng.choice(tuple(categories.ALL_CATEGORIES)),
                "te_code": rng.choice([None, "AB", "AB1"]),
                "ob_group_id": rng.choice([None, "GRP|TABLET;ORAL|500MG|AB"]),
                "orange_book_discontinued": rng.random() < 0.2,
                "anda": rng.choice([None, "ANDA-123456"]),
                "nda": rng.choice([None, "NDA-012345"]),
                "best_tier": "epa_flagged" if any(x["tier"] == "epa_flagged" for x in links) else "undisclosed",
                "spl_status": rng.choice(["not_fetched", "direct_match"]),
                "site_link_status": "linked" if links else "unlinked_fda_listed",
                "api_site_declared": rng.random() < 0.05,
                "has_regulatory_order": rng.random() < 0.05,
                "medicaid_rx_2025": rng.choice([None, rng.randint(1, 500000)]),
                "medicaid_spend_2025": rng.choice([None, round(rng.uniform(10, 900000), 2)]),
                "shared_anda_labeler_count": rng.randint(0, 5),
                "evidence_summary": {"api_identity": "unresolved", "certificate_scope": "not_applicable"},
                "evidence_flags": [],
                "factories": links,
            })
        run("everyday roundtrip", (batch, sample_facs), everyday_roundtrip)
        run(
            "category classify",
            (
                rng.choice(["Ibuprofen", "Atorvastatin calcium", "Metformin", "Amoxicillin", "Unknownium", ""]),
                rng.sample(["aspirin", "lisinopril", "gabapentin", "levothyroxine", "omeprazole", "albuterol"], rng.randint(0, 2)),
                rng.sample(["NSAID", "SSRI", "Proton Pump Inhibitor", "Statin", ""], rng.randint(0, 2)),
                rng.random() < 0.2,
            ),
            category_check,
        )
        run(
            "non-ab option gate",
            ("METFORMIN|TABLET;ORAL|500MG|AB", rng.choice(["bsi_certified", "company_disclosed", "undisclosed"]), rng.choice(["AB", "AB1", "AP"])),
            non_ab_options_check,
        )
        target_frs = "110000000001"
        tri_rows = []
        exp_air = 0.0
        exp_trans = 0.0
        for j in range(rng.randint(0, 5)):
            frs = target_frs if rng.random() < 0.7 else "119999999999"
            unit = rng.choice(["Pounds", "Grams"])
            fug = rng.choice(["", "0", str(rng.randint(-5, 1000))])
            stk = str(rng.randint(0, 500))
            wat = str(rng.randint(0, 200))
            trans = str(rng.randint(0, 50000))
            air_val = (max(0.0, float(fug)) if fug else 0.0) + float(stk)
            if unit == "Grams":
                air_val *= tri.GRAMS_TO_LB
                tr_val = float(trans) * tri.GRAMS_TO_LB
            else:
                tr_val = float(trans)
            on_site = air_val + (float(wat) * (tri.GRAMS_TO_LB if unit == "Grams" else 1.0))
            if frs == target_frs:
                exp_air += air_val
                exp_trans += tr_val
            tri_rows.append({
                "1. YEAR": str(tri.YEAR),
                "2. TRIFD": "12345TESTF",
                "3. FRS ID": frs,
                "4. FACILITY NAME": "Test Plant",
                "37. CHEMICAL": rng.choice(["METHANOL", "TOLUENE", "AMMONIA"]),
                "40. CAS#": "67-56-1",
                "51. UNIT OF MEASURE": unit,
                "52. 5.1 - FUGITIVE AIR": fug,
                "53. 5.2 - STACK AIR": stk,
                "54. 5.3 - WATER": wat,
                "66. ON-SITE RELEASE TOTAL": str(round(on_site / (tri.GRAMS_TO_LB if unit == "Grams" else 1.0), 4)),
                "69. POTW - TOTAL TRANSFERS": "10",
                "89. OFF-SITE RELEASE TOTAL": "0",
                "107. 6.2 - TOTAL TRANSFER": trans,
                "PUBLIC CONTACT NAME": "Jane Doe",
                "EMAIL ADDRESS": "secret@example.invalid",
                "PHONE NUMBER": "555-0100",
            })
        run("TRI aggregate", (tri_rows, target_frs, exp_air, exp_trans), tri_check)
    print(json.dumps({"seed": seed, "trials": sum(counts.values()), "counts": counts, "failures": failures}))
    return int(bool(failures))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("seed", type=int)
    sys.exit(main(parser.parse_args().seed))
