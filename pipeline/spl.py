"""Versioned DailyMed label snapshots and product-specific establishment declarations."""

import hashlib
import json
import re
import xml.etree.ElementTree as ET
from collections import defaultdict
from datetime import datetime, timezone

if __package__:
    from . import sources as src
else:
    import sources as src

NS = {"": "urn:hl7-org:v3"}
URL = "https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/{}.xml"
REGRESSION = {
    "55150-208",
    "67184-1007",
    "65862-186",
    "50090-1648",
    "16571-412",
    "68180-405",
    "0409-7333",
    "0781-2613",
    "0781-1852",
    "63323-284",
    "0781-2176",
    "63187-989",
}
OPERATIONS = {
    "C82401": "API MANUFACTURE",
    "C43360": "MANUFACTURE",
    "C101510": "FDF MANUFACTURE",
    "C84731": "PACK",
    "C73606": "REPACK",
    "C73607": "RELABEL",
    "C25391": "ANALYSIS",
}
FDF = {"C43360", "C101510"}
API = {"C82401"}
REPACK = {"C73606", "C73607"}
LOT_NOTE = (
    "Label declarations list establishments registered for this product; "
    "they do not identify which factory made a specific bottle or lot."
)


def prioritized(products, links, flagged, bsi, sample):
    required = REGRESSION | set(sample)
    ids = {sid for n in required for sid in products[n]["_sets"]}
    if missing := sorted(n for n in required if not products[n]["_sets"]):
        raise ValueError(f"Missing required DailyMed SETIDs for {missing}")

    def priority(ndc):
        sites = links[ndc]
        return (
            not bsi.intersection(sites),
            not flagged.intersection(sites),
            not any(r["api_mfr"] == "TRUE" for r in sites.values()),
            -len(sites),
            ndc,
        )

    budget = len(ids) + 120
    for n in sorted((n for n, d in products.items() if d["is_antibiotic"]), key=priority):
        more = set(products[n]["_sets"]) - ids
        if len(ids) + len(more) <= budget:
            ids.update(more)
        if len(ids) == budget:
            break
    return ids


def header(raw):
    try:
        root = ET.fromstring(raw)
        sid = root.find("setId", NS).attrib["root"].lower()
        version = int(root.find("versionNumber", NS).attrib["value"])
        date = datetime.strptime(root.find("effectiveTime", NS).attrib["value"][:8], "%Y%m%d")
    except (ET.ParseError, AttributeError, KeyError) as error:
        raise ValueError("Malformed DailyMed label") from error
    return {
        "set_id": sid,
        "spl_version": version,
        "effective_date": date.date().isoformat(),
        "sha256": hashlib.sha256(raw).hexdigest(),
        "source_url": URL.format(sid),
    }


def acquire(ids, refresh=False):
    folder = src.CACHE / "spl"
    folder.mkdir(exist_ok=True, parents=True)
    path = folder / "manifest.json"
    manifest = json.loads(path.read_bytes()) if path.exists() else {}
    today = datetime.now(timezone.utc).date().isoformat()  # noqa: UP017 (Python 3.9)

    def parse(sid, raw):
        info = header(raw)
        if info["set_id"] != sid:
            raise ValueError("DailyMed SETID mismatch")
        return raw, dict(info, retrieved_at=today)

    def save(sid, value):
        raw, info = value
        temp = folder / (sid + ".part")
        temp.write_bytes(raw)
        temp.replace(folder / (sid + ".xml"))
        manifest[sid] = info
        src.checkpoint(path, manifest)

    def cached(sid):
        file = folder / (sid + ".xml")
        return (
            sid in manifest
            and file.exists()
            and hashlib.sha256(file.read_bytes()).hexdigest() == manifest[sid]["sha256"]
        )

    if not all(re.fullmatch(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", s) for s in ids):
        raise ValueError("Invalid DailyMed SETID")
    src.fetch_batch({s: URL.format(s) for s in sorted(ids) if refresh or not cached(s)}, parse, save)
    return {s: manifest[s] for s in sorted(ids)}


def attr(node, path, name="code"):
    child = node.find(path, NS)
    return child.get(name) if child is not None else None


def codes(node, path):
    return {
        c.get("code")
        for c in node.findall(path, NS)
        if c.get("codeSystem") == "2.16.840.1.113883.6.69" and c.get("code")
    }


def declarations(root, duns_index, sid):
    result = defaultdict(list)
    for entity in root.findall(".//assignedEntity", NS):
        acts = entity.findall("performance/actDefinition", NS)
        if not acts:
            continue
        orgs = entity.findall("assignedOrganization", NS)
        if len(orgs) != 1:
            continue
        org = orgs[0]
        ids = {
            i.get("extension")
            for i in org.findall("id", NS)
            if i.get("root") == "1.3.6.1.4.1.519.1" and re.fullmatch(r"\d{9}", i.get("extension", ""))
        }
        duns = next(iter(ids)) if len(ids) == 1 else None
        per_product = defaultdict(set)
        for act in acts:
            code = attr(act, "code")
            if code not in OPERATIONS or attr(act, "code", "codeSystem") != "2.16.840.1.113883.3.26.1.1":
                continue
            for ndc in codes(act, "product/manufacturedProduct/manufacturedMaterialKind/code"):
                per_product[ndc].add(code)
        for ndc, operations in per_product.items():
            ordered = [c for c in OPERATIONS if c in operations]
            result[ndc].append(
                {
                    "fei": duns_index.get(duns),
                    "duns": duns,
                    "firm_name": org.findtext("name", "", NS),
                    "operations": [OPERATIONS[c] for c in ordered],
                    "operation_codes": ordered,
                    "referenced_product_code": ndc,
                    "set_id": sid,
                }
            )
    return result


def product_identity(wrapper, product):
    # Pair each active ingredient UNII with its own numerator and denominator.
    ingredients = []
    for item in product.findall("ingredient", NS):
        if not item.get("classCode", "").startswith("ACT"):
            continue
        unii = attr(item, "ingredientSubstance/code")
        strength = tuple(
            attr(item, "quantity/" + part, key)
            for part in ("numerator", "denominator")
            for key in ("value", "unit")
        )
        if not unii or not all(strength):
            ingredients = []
            break
        ingredients.append((unii, strength))
    routes = sorted(
        {
            r.get("code")
            for r in wrapper.findall("consumedIn/substanceAdministration/routeCode", NS)
            if r.get("code")
        }
    )
    return {
        "application": attr(wrapper, "subjectOf/approval/id", "extension"),
        "ingredients": sorted(ingredients),
        "routes": routes,
        "form": attr(product, "formCode", "displayName"),
    }


def parse_label(raw, duns_index, info):
    root = ET.fromstring(raw)
    by_ndc = declarations(root, duns_index, info["set_id"])
    for wrapper in root.findall(".//subject/manufacturedProduct", NS):
        for product in wrapper.findall("manufacturedProduct", NS):
            for ndc in sorted(codes(product, "code")):
                yield (
                    ndc,
                    dict(
                        **info,
                        package_ndcs=sorted(codes(product, ".//containerPackagedProduct/code")),
                        identity=product_identity(wrapper, product),
                        sources=sorted(codes(product, "asEquivalentEntity/definingMaterialKind/code")),
                        declarations=by_ndc[ndc],
                    ),
                )


def operations(declared, fei=None):
    return {
        code
        for d in declared
        if d["fei"] and (fei is None or d["fei"] == fei)
        for code in d["operation_codes"]
    }


def repack_only(label):
    found = {code for d in label["declarations"] for code in d["operation_codes"]}
    return bool(found) and found <= REPACK


def evidence(ndc, labels, all_labels, application=None):
    # SETIDs are independent, even when version numbers look consecutive.
    first = labels[0]
    detail = {k: first[k] for k in ("retrieved_at", "source_url", "effective_date", "spl_version")}
    direct = [
        d
        for label in labels
        if not application or label["identity"]["application"] == application
        for d in label["declarations"]
    ]
    detail.update(
        ndc=ndc,
        set_ids=[label["set_id"] for label in labels],
        direct_declarations=direct,
        label_sets=[
            dict(
                {k: v for k, v in label.items() if k not in {"identity", "sources"}},
                application=label["identity"]["application"],
            )
            for label in labels
        ],
        source_ndc=None,
        source_traversal_status="not_applicable",
        source_discrepancy_note=None,
        source_declarations=[],
        lot_genealogy_note=LOT_NOTE,
    )
    if len(labels) > 1:
        detail.update(
            spl_version=None,
            effective_date=None,
            source_url=None,
            package_note="Multiple label sets. Check the package NDC before applying any declaration.",
        )
    if not direct or not all(repack_only(label) for label in labels):
        return detail
    sources = {s for label in labels for s in label["sources"]}
    if len(sources) != 1 or ndc in sources or len(labels) != 1:
        detail["source_traversal_status"] = "ambiguous" if sources else "unavailable"
        return detail
    source = detail["source_ndc"] = next(iter(sources))
    candidates = all_labels.get(source, [])
    if len(candidates) != 1:
        detail["source_traversal_status"] = "ambiguous" if candidates else "unavailable"
        return detail
    target = candidates[0]
    a, b = first["identity"], target["identity"]
    for k in ("application", "ingredients", "routes"):
        if not a[k] or a[k] != b[k]:
            detail.update(
                source_traversal_status="identity_mismatch",
                source_discrepancy_note=f"Missing or differing {k} on source {source}.",
            )
            return detail
    if not a["form"] or not b["form"]:
        detail["source_traversal_status"] = "unavailable"
        return detail
    detail.update(
        source_declarations=target["declarations"],
        source_set_id=target["set_id"],
        source_traversal_status="verified",
    )
    if a["form"] != b["form"]:
        detail.update(
            source_traversal_status="form_discrepancy",
            source_discrepancy_note=(
                f"Label dosage form {a['form']} differs from source {source} {b['form']} "
                f"({a['application']}, same active ingredients, strength and route)."
            ),
        )
    return detail


def established(detail):
    if not detail:
        return []
    return detail["direct_declarations"] + (
        detail["source_declarations"] if detail["source_traversal_status"] == "verified" else []
    )


def identity(detail, stage):
    if operations(established(detail)) & stage:
        return "documented"
    if (
        detail
        and detail["source_traversal_status"] == "form_discrepancy"
        and operations(detail["source_declarations"]) & stage
    ):
        return "partially_documented"
    return "unresolved"


def status(detail):
    if not detail:
        return "not_fetched"
    if detail["source_declarations"]:
        return "source_linked"
    if detail["source_traversal_status"] != "not_applicable":
        return "repack_only"
    return "direct_declared" if detail["direct_declarations"] else "no_operations"


def collect(products, links, factories, sample, refresh=False):
    ids = prioritized(
        products,
        links,
        {k for k, f in factories.items() if f["epa_violation_flag"]},
        {k for k, f in factories.items() if f["bsi_amr"]},
        sample,
    )
    duns_index = src.duns_index()
    labels = defaultdict(list)
    manifest = {}
    sets = {n: d["_sets"] for n, d in products.items()}

    def load(batch):
        for sid, info in acquire(batch, refresh).items():
            manifest[sid] = info
            raw = (src.CACHE / "spl" / (sid + ".xml")).read_bytes()
            for n, label in parse_label(raw, duns_index, info):
                if sid in sets.get(n, ()):
                    labels[n].append(label)

    load(ids)
    if missing := (set(sample) | REGRESSION) - labels.keys():
        raise ValueError(f"Required NDCs missing from SPL XML: {sorted(missing)}")
    sources = {
        s for group in labels.values() for label in group if repack_only(label) for s in label["sources"]
    }
    if sources - sets.keys():
        for row in src.ndc_directory():
            if (n := row["product_ndc"]) in sources and n not in products:
                sets.setdefault(n, set()).update(row.get("openfda", {}).get("spl_set_id", []))
    load({sid for n in sources for sid in sets.get(n, ())} - ids)
    records = {}
    for n, group in sorted(labels.items()):
        product = products.get(n, {})
        application = product.get("anda") or product.get("nda")
        records[n] = evidence(n, group, labels, application.replace("-", "") if application else None)
    return records, {
        "set_ids_fetched": len(manifest),
        "ndcs_covered": len(records),
        "direct_manufacture_ndcs": sum(
            bool(operations(d["direct_declarations"]) & (API | FDF)) for d in records.values()
        ),
        "source_linked_ndcs": sum(status(d) == "source_linked" for d in records.values()),
        "repack_only_ndcs": sum(status(d) == "repack_only" for d in records.values()),
        "source_url": "https://dailymed.nlm.nih.gov/dailymed/app-support-web-services.cfm",
        "retrieved_at": max(i["retrieved_at"] for i in manifest.values()),
    }
