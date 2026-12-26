"""Versioned DailyMed label snapshots and product-specific establishment declarations."""

import hashlib
import json
import re
import time
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from datetime import datetime, timezone

if __package__:
    from . import label_prose, prose_sites
    from . import sources as src
else:
    import label_prose
    import prose_sites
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
# Current DailyMed labels that openFDA's NDC directory gives no set ID for, found by NDC on 2026-12-26. Used
# only while the directory gives none, and fetched like any other label.
KNOWN_SETS = {
    "0187-5198": "66ab38ea-5cea-47be-97f2-486517999fb0",
    **dict.fromkeys(
        ("0338-0122", "0338-0124", "0338-3551", "0338-3552", "0338-3580", "0338-3581", "0338-3582", "0338-3583"),
        "99e523d8-9bde-43cb-8434-497015e5dcbd",
    ),
    **dict.fromkeys(("0781-3431", "0781-3433"), "a287cdf4-47a8-459f-8890-86181af5e836"),
    "50090-8228": "929535f9-0e9d-41bb-a091-91568e8ecb13",
    "50090-8229": "2c3d750b-bcc2-4b9d-bc9f-47cc043d4bb6",
    "70518-2735": "c4249216-b919-488f-b925-a0cbd680c564",
    "70518-4890": "b96f6b74-2a68-4a1e-bf67-663653e27827",
    "99207-300": "78c329f9-f0c9-486d-9e54-0123699fb9e1",
    # Source products that repackagers name. Most have left the directory.
    "0009-0728": "05a75685-0af5-407c-ac57-e380c882b49d",
    "69452-171": "859bb02c-a4bc-46fa-9fc9-def1219b5dfb",
    "10135-691": "ab4e9054-348c-4e7b-ae04-1163ac9a15f9",
    "17478-070": "a0353c10-48c9-4d2a-8047-56ea68ace956",
    "17478-283": "877ab1fd-6c0e-42f6-9522-f5efaa96018d",
    "17478-284": "a357d23d-1f10-44ce-a2fa-a6a5e03e7739",
    "17478-290": "c91db5e0-f6b8-40d7-b307-b24073b9705e",
    "17478-519": "7ae6355d-aaa3-48e4-a3d5-50f7ca8dfe08",
    "17478-703": "507c7308-6526-40d7-b8aa-3ca7b5d8cc17",
    **dict.fromkeys(("43547-688", "43547-689"), "b6dcfcef-d4ec-4463-a6b5-192cd8c7c0c3"),
    "43598-208": "58a20183-4eb6-438e-bd1e-a74f4645bb0d",
    "70518-2190": "102c62ca-da20-4866-84a8-e3513824af4a",
    "72603-192": "7c98c671-aefa-48c3-971a-001f16aa72a8",
    "80005-161": "91479d92-3bf3-4eb3-81bd-8ce4956d4347",
}
# FDA's complete SPL business operation list, checked 2026-12-25. Codes are NCI
# Thesaurus concepts. FDA business operation *qualifiers* (for example C106643,
# "Manufactures human prescription drug products") are a separate list.
OPERATIONS_URL = "https://www.fda.gov/industry/structured-product-labeling-resources/business-operation"
OPERATIONS = {
    "C82401": "API MANUFACTURE",
    "C43360": "MANUFACTURE",
    "C101510": "FDF MANUFACTURE",
    "C84731": "PACK",
    "C84732": "LABEL",
    "C73606": "REPACK",
    "C73607": "RELABEL",
    "C84382": "STERILIZE",
    "C84386": "PARTICLE SIZE REDUCTION",
    "C25391": "ANALYSIS",
    "C101509": "API/FDF ANALYTICAL TESTING",
    "C101511": "CLINICAL BIOEQUIVALENCE OR BIOAVAILABILITY STUDY",
    "C101512": "IN VITRO BIOEQUIVALENCE OR BIOANALYTICAL TESTING",
    "C70827": "SALVAGE",
    "C91403": "POSITRON EMISSION TOMOGRAPHY DRUG PRODUCTION",
    "C125710": "TRANSFILL",
    "C112113": "HUMAN DRUG COMPOUNDING OUTSOURCING FACILITY",
    "C201565": "DISTRIBUTE",
    "C73608": "DISTRIBUTES DRUG PRODUCTS UNDER OWN PRIVATE LABEL",
    "C73599": "IMPORT",
    "C73330": "UNITED STATES AGENT",
    "C118411": "WHOLESALE DRUG DISTRIBUTOR",
    "C118412": "THIRD-PARTY LOGISTICS PROVIDER",
    "C175317": "SIP FOREIGN SELLER",
    "C84635": "MEDICATED ANIMAL FEED MANUFACTURE",
    "C228514": "ANIMAL DRUG COMPOUNDING IN 503B HUMAN DRUG OUTSOURCING FACILITY",
    "C228515": "ANIMAL DRUG COMPOUNDING - OTHER (NOT EXEMPT FROM REGISTRATION)",
    "C228516": "PRODUCES DRUGS FOR FOOD-PRODUCING ANIMALS",
    "C228517": "ONLY PRODUCES DRUGS FOR NON-FOOD-PRODUCING ANIMALS",
    "C228518": "COMPOUNDS PATIENT-SPECIFIC PRESCRIPTIONS FOR ANIMALS",
    "C228519": "COMPOUNDS ANIMAL DRUGS FOR OFFICE STOCK (NON-PATIENT SPECIFIC COMPOUNDING)",
    "C228520": "DISPENSES OR TRANSFERS COMPOUNDED ANIMAL DRUGS TO THIRD PARTIES",
}
OPERATION_SYSTEM = "2.16.840.1.113883.3.26.1.1"
FDF = {"C43360", "C101510"}
API = {"C82401"}
MAKING = API | FDF
REPACK = {"C73606", "C73607"}
# Applying a label to repacked goods is part of repacking. On its own it proves neither
# repacking nor manufacture. Sterilizing and milling are processing steps, never either.
REPACK_SUPPORT = REPACK | {"C84732"}
LOT_NOTE = (
    "Label declarations list establishments registered for this product; "
    "they do not identify which factory made a specific bottle or lot."
)


def prioritized(products, links, flagged, bsi, sample, volume=None):
    """Label order when time is short: regression checks, linked products, then unlinked by Medicaid volume."""
    volume = volume or {}
    # Known sets come early, so a short first build still reads the labels the directory misses.
    required = REGRESSION | set(sample) | (KNOWN_SETS.keys() & products.keys())
    ids = dict.fromkeys(sorted({sid for n in required for sid in products[n]["_sets"]}))
    if missing := sorted(n for n in required if not products[n]["_sets"]):
        raise ValueError(f"Missing required DailyMed SETIDs for {missing}")

    def priority(ndc):
        sites = links.get(ndc, {})
        return (
            not sites,
            not bsi.intersection(sites),
            not flagged.intersection(sites),
            not any(r["api_mfr"] == "TRUE" for r in sites.values()),
            -len(sites),
            -volume.get(ndc, (0, 0))[0],
            ndc,
        )

    for n in sorted((n for n, d in products.items() if d["is_antibiotic"]), key=priority):
        ids.update(dict.fromkeys(sorted(products[n]["_sets"])))
    return list(ids)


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


def acquire(ids, refresh=False, deadline=None):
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
        available.add(sid)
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
    available = {sid for sid in ids if cached(sid)}
    # Fill gaps before rechecking saved labels, oldest first, so a time limit never costs coverage.
    queue = [s for s in ids if s not in available]
    if refresh:
        queue += sorted((s for s in ids if s in available), key=lambda s: manifest[s]["retrieved_at"])
    urls = {s: URL.format(s) for s in queue}
    if urls and (deadline is None or time.monotonic() < deadline):
        src.fetch_batch(urls, parse, save, workers=6, interval=0.1, deadline=deadline, partial=True)
    return {s: manifest[s] for s in sorted(available)}


def attr(node, path, name="code"):
    child = node.find(path, NS)
    return child.get(name) if child is not None else None


def codes(node, path):
    return {
        c.get("code")
        for c in node.findall(path, NS)
        if c.get("codeSystem") == "2.16.840.1.113883.6.69" and c.get("code")
    }


def declarations(root, duns_index, sid, unknown=None):
    """Operations by product NDC. Codes outside FDA's list go to `unknown`, never into evidence."""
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
            if code not in OPERATIONS or attr(act, "code", "codeSystem") != OPERATION_SYSTEM:
                if unknown is not None:
                    key = code or "missing", attr(act, "code", "displayName"), attr(act, "code", "codeSystem")
                    unknown[key].add(sid)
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


def parse_label(raw, duns_index, info, unknown=None):
    root = ET.fromstring(raw)
    by_ndc = declarations(root, duns_index, info["set_id"], unknown)
    statements = label_prose.sections(root)
    # Every maker on the label, so a second plant anywhere on it blocks a match to one factory.
    makers = sorted({s["text"] for s in statements if s["role"] == "manufactured_by"})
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
                        prose=label_prose.best(label_prose.about(statements, ndc)),
                        makers=makers,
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
    return bool(found & REPACK) and found <= REPACK_SUPPORT


def makes(label):
    return any(MAKING & set(d["operation_codes"]) for d in label["declarations"])


def amounts(ingredients):
    """Ingredient identity with "1 g/1" and "1.0 g/1" read as one amount. None when a number does not parse."""
    try:
        return sorted(
            (unii, round(float(value) / float(per), 8), unit.lower(), per_unit.lower())
            for unii, (value, unit, per, per_unit) in ingredients
        )
    except (ValueError, ZeroDivisionError):
        return None


def same_product(a, b):
    """Application, ingredients with strength, route and dosage form all present and equal."""
    return bool(
        all(a[k] and a[k] == b[k] for k in ("application", "routes", "form"))
        and a["ingredients"]
        and b["ingredients"]
        and amounts(a["ingredients"])
        and amounts(a["ingredients"]) == amounts(b["ingredients"])
    )


MAX_HOPS = 2


def trace(ndc, labels, all_labels):
    """Follow a label with no making operation to its source, and that source to its own, two hops at most.

    Returns the source NDCs in order and the last label reached, or None when any step has several labels or
    sources, a missing label, a loop or a different product. The last label may still name no maker.
    """
    chain = []
    while True:
        if len(labels) != 1:
            return None
        label = labels[0]
        sources = set(label["sources"])
        if makes(label) or not sources:
            return (chain, label) if chain else None
        if len(sources) != 1 or len(chain) == MAX_HOPS:
            return None
        source = next(iter(sources))
        labels = all_labels.get(source, [])
        if source in {ndc, *chain} or len(labels) != 1 or not same_product(label["identity"], labels[0]["identity"]):
            return None
        chain.append(source)


def recovered(ndc, labels, all_labels):
    """Fields for a product with no other link: its source's makers, or the one factory its label text names."""
    found = trace(ndc, labels, all_labels)
    if found and makes(found[1]):
        chain, target = found
        declared = {code for label in labels for d in label["declarations"] for code in d["operation_codes"]}
        return {
            # The product whose label names the maker. The chain shows how it was reached.
            "source_ndc": chain[-1],
            "source_chain": chain,
            "source_set_id": target["set_id"],
            "source_declarations": target["declarations"],
            "source_traversal_status": "verified",
            "source_discrepancy_note": None,
            "repack_operation_declared": bool(declared & REPACK),
        }
    if any(map(makes, labels)):
        return {}
    for source in [None, *(found[0] if found else ())]:
        group = all_labels[source] if source else labels
        site = prose_sites.match(
            label_prose.agreed([label["prose"] for label in group]), [text for label in group for text in label["makers"]]
        )
        if site:
            return {"prose_site_match": dict(site, via_source_ndc=source)}
    return {}


def evidence(ndc, labels, all_labels, application=None):
    # SETIDs are independent, even when version numbers look consecutive.
    first = labels[0]
    detail = {k: first[k] for k in ("retrieved_at", "source_url", "effective_date", "spl_version")}
    own = [l for l in labels if not application or l["identity"]["application"] == application]
    direct = [d for label in own for d in label["declarations"]]
    detail.update(
        ndc=ndc,
        set_ids=[label["set_id"] for label in labels],
        direct_declarations=direct,
        label_sets=[
            dict(
                {k: v for k, v in label.items() if k not in {"identity", "sources", "prose", "makers"}},
                application=label["identity"]["application"],
            )
            for label in labels
        ],
        source_ndc=None,
        source_traversal_status="not_applicable",
        source_discrepancy_note=None,
        source_declarations=[],
        lot_genealogy_note=LOT_NOTE,
        # What the label's text says. Never an establishment link, and never read by the tier rules.
        label_prose_maker=label_prose.agreed([label.get("prose") for label in own]),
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


def names_maker(declared, stage):
    """The label names an establishment for this stage, whether or not its DUNS resolves to one FEI."""
    return any(d["firm_name"] and stage & set(d["operation_codes"]) for d in declared)


def identity(detail, stage):
    if names_maker(established(detail), stage):
        return "documented"
    if (
        detail
        and detail["source_traversal_status"] == "form_discrepancy"
        and names_maker(detail["source_declarations"], stage)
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


def browser_records(records):
    """Store single labels once unless their declarations differ from the product's."""
    for detail in records.values():
        detail.pop("lot_genealogy_note", None)  # Shared notice in metadata and browser.
        for key in ("source_ndc", "source_discrepancy_note"):
            if detail.get(key) is None:
                detail.pop(key, None)
        labels = detail["label_sets"]
        if len(labels) == 1 and labels[0]["declarations"] == detail["direct_declarations"]:
            detail.update({k: labels[0][k] for k in ("application", "sha256", "package_ndcs")})
            del detail["label_sets"]
    return records


def operation_counts(records):
    """Product NDCs whose own label declares each operation, for auditing the code list."""
    found = Counter(
        code
        for d in records.values()
        for code in {c for x in d["direct_declarations"] for c in x["operation_codes"]}
    )
    return {OPERATIONS[c]: found[c] for c in OPERATIONS if found[c]}


def collect(products, links, factories, sample, refresh=False, seconds=240, volume=None):
    # FDA-only builds have no historical links or curated sample to rank by.
    ids = (
        sorted({s for d in products.values() for s in d["_sets"]})
        if sample is None
        else prioritized(
            products,
            links,
            {k for k, f in factories.items() if f["epa_violation_flag"]},
            {k for k, f in factories.items() if f["bsi_amr"]},
            sample,
            volume,
        )
    )
    deadline = time.monotonic() + seconds
    duns_index = src.duns_index()
    labels = defaultdict(list)
    manifest = {}
    unknown = defaultdict(set)
    sets = {n: d["_sets"] for n, d in products.items()}

    def load(batch):
        for sid, info in acquire(batch, refresh, deadline).items():
            manifest[sid] = info
            raw = (src.CACHE / "spl" / (sid + ".xml")).read_bytes()
            for n, label in parse_label(raw, duns_index, info, unknown):
                if sid in sets.get(n, ()) and all(sid != x["set_id"] for x in labels[n]):
                    labels[n].append(label)

    load(ids)
    # Antibiotics that nothing links yet. Their labels are followed further than a declared repackager's.
    unlinked = {n for n, d in products.items() if d["is_antibiotic"] and not links.get(n)}
    requested, frontier = set(ids), unlinked
    for hop in range(MAX_HOPS):
        frontier = {
            s for n in frontier for label in labels.get(n, ()) if not makes(label) for s in label["sources"]
        }
        sources = frontier | (
            {s for group in labels.values() for label in group if repack_only(label) for s in label["sources"]}
            if hop == 0
            else set()
        )
        if sources - sets.keys():
            listed = defaultdict(set)
            for row in src.ndc_directory():
                if (n := row["product_ndc"]) in sources and n not in products:
                    listed[n].update(row.get("openfda", {}).get("spl_set_id", []))
            for n in sources - sets.keys():
                if found := listed[n] or ({KNOWN_SETS[n]} if n in KNOWN_SETS else set()):
                    sets[n] = found
        # A set already read for another product is read again, since its label for this one was passed over.
        extra = {sid for n in sources if n not in labels for sid in sets.get(n, ())}
        requested |= extra
        if extra:
            load(sorted(extra))
    # Never treat an incomplete set of source labels as unambiguous.
    complete = {n: group for n, group in labels.items() if sets[n] == {x["set_id"] for x in group}}
    records = {}
    for n, group in sorted(labels.items()):
        product = products.get(n, {})
        application = product.get("anda") or product.get("nda")
        records[n] = evidence(
            n,
            group,
            complete if n in complete else {},
            application.replace("-", "") if application else None,
        )
        # A maker already declared by ID needs no recovery.
        if n in unlinked and n in complete and not operations(established(records[n])) & MAKING:
            records[n].update(recovered(n, group, complete))
    antibiotics = {n for n, d in products.items() if d["is_antibiotic"]}
    targets = {sid for n in antibiotics for sid in sets[n]}
    covered = len(antibiotics & records.keys())
    return records, {
        "set_ids_requested": len(requested),
        "set_ids_fetched": len(manifest),
        "set_ids_matched": len({s for d in records.values() for s in d["set_ids"]}),
        "antibiotic_set_ids": len(targets),
        "antibiotic_set_ids_fetched": len(targets & manifest.keys()),
        "antibiotic_ndcs": len(antibiotics),
        "antibiotic_ndcs_covered": covered,
        "antibiotic_coverage_pct": round(covered * 100 / len(antibiotics), 2) if antibiotics else None,
        "antibiotic_set_id_coverage_pct": (
            round(len(targets & manifest.keys()) * 100 / len(targets), 2) if targets else None
        ),
        "operation_codes_recognized": len(OPERATIONS),
        "operation_codes_source_url": OPERATIONS_URL,
        "operation_code_labels": operation_counts(records),
        "unknown_operation_codes": [
            {"code": code, "display_name": name, "code_system": system, "set_ids": len(found)}
            for (code, name, system), found in sorted(unknown.items(), key=lambda x: tuple(map(str, x[0])))
        ],
        "lot_genealogy_note": LOT_NOTE,
        "ndcs_covered": len(records),
        "direct_manufacture_ndcs": sum(
            bool(operations(d["direct_declarations"]) & (API | FDF)) for d in records.values()
        ),
        "source_linked_ndcs": sum(status(d) == "source_linked" for d in records.values()),
        "repack_only_ndcs": sum(status(d) == "repack_only" for d in records.values()),
        "label_prose_maker_ndcs": sum(bool(d["label_prose_maker"]) for d in records.values()),
        "source_url": "https://dailymed.nlm.nih.gov/dailymed/app-support-web-services.cfm",
        "retrieved_at": max((i["retrieved_at"] for i in manifest.values()), default=None),
    }
