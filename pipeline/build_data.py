"""Build RxFootprint static data from cached or refreshed public sources."""

import argparse
import csv
import hashlib
import json
import re
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from pathlib import Path

if __package__:
    from . import bsi, datapackage, spl
    from . import reference_data as ref
    from . import sources as src
else:
    import bsi
    import datapackage
    import reference_data as ref
    import sources as src
    import spl

OUT = Path(__file__).resolve().parents[1] / "web/public/data"
BUDGET = 5_500_000
TIERS = ("bsi_certified", "company_disclosed", "undisclosed", "epa_flagged", "hotspot_undisclosed")
AMR = "Access to Medicine Foundation AMR Benchmark"
PNEC = "AMR Industry Alliance Table 1"
REGIONAL = "Regional evidence only. These findings cannot be attributed to a particular factory."
ANTIBIOTIC = re.compile(
    r"\b(?:"
    + "|".join(
        map(
            re.escape,
            sorted(
                set(ref.PNEC) | set(ref.WHO_PNEC) | set(ref.ALIASES) | set(ref.EXTRA), key=len, reverse=True
            ),
        )
    )
    + r")\b",
    re.IGNORECASE,
)


def reviewed(name, url, method):
    return {"source_name": name, "source_url": url, "retrieved_at": ref.REVIEWED, "linkage_method": method}


def minimum(*values):
    return min((v for v in values if v is not None), default=None)


def pnecs():
    rows = []
    for name in sorted(ref.PNEC.keys() | ref.WHO_PNEC.keys()):
        env, mic, cls = ref.PNEC.get(name, (None, None, ref.WHO_CLASSES.get(name)))
        res, eco = ref.WHO_PNEC.get(name, (None, None))
        lowest = minimum(res, eco)
        endpoint = None
        if lowest is not None:
            endpoint = "both" if res == eco else "resistance" if res == lowest else "ecological"
        notes = []
        for w, a, left, right in ((res, mic, "res", "MIC"), (eco, env, "eco", "ENV")):
            if w is not None and a is not None and w != a:
                comparison = "stricter" if w < a else "higher"
                notes.append(
                    f"WHO 2024 PNEC_{left} ({w} ng/L) is {comparison} than AMRIA Feb 2026 PNEC-{right} ({a} ng/L)."
                )
        source = (PNEC, ref.PNEC_URL) if name in ref.PNEC else ("WHO 2024 Annex 1", ref.WHO_URL)
        rows.append(
            dict(
                generic_name=name,
                pnec_env_ng_l=env,
                pnec_mic_ng_l=mic,
                lowest_pnec_ng_l=minimum(env, mic),
                **{"class": cls},
                mic_default=mic == 50,
                amria_pnec_env_ng_l=env,
                amria_pnec_mic_ng_l=mic,
                who_pnec_res_ng_l=res,
                who_pnec_eco_ng_l=eco,
                who_lowest_ng_l=lowest,
                who_governing_endpoint=endpoint,
                who_source_url=ref.WHO_URL if name in ref.WHO_PNEC else None,
                frameworks_diverge=bool(notes),
                divergence_note=" ".join(notes) or None,
                **reviewed(*source, "ACTIVE_INGREDIENT"),
            )
        )
    return rows


def ingredient_targets(ingredients, generic):
    # Preserve unlisted co-ingredients explicitly, including inhibitors. Never
    # substitute one active ingredient's limit for another's missing endpoint.
    names = {}
    for raw in ingredients or [generic]:
        matches = ANTIBIOTIC.findall(raw)
        for name in matches or [ref.BSI_ALIASES.get(raw, raw)]:
            names[ref.ALIASES.get(name, name)] = None
            if name == "cefpodoxime proxetil":
                names["cefpodoxime"] = None  # Annex 1 footnote a: assess both.
    result = []
    for name in names:
        res, eco = ref.WHO_PNEC.get(name, (None, None))
        env, mic, _ = ref.PNEC.get(name, (None, None, None))
        result.append(
            {
                "ingredient": name,
                "who_pnec_res_ng_l": res,
                "who_pnec_eco_ng_l": eco,
                "amria_pnec_mic_ng_l": mic,
                "amria_pnec_env_ng_l": env,
            }
        )
    return result


def drug_info(row, codes, limits, discontinued=frozenset(), *, fda_only=False):
    name = " ".join(row.get("generic_name", "").lower().split())
    active = row.get("active_ingredients", [])
    ingredients = [x["name"].lower() for x in active]
    strength = (
        " + ".join(re.sub(r"/1$", "", x["strength"].strip()) for x in active)
        if (active and all(x.get("strength") for x in active))
        else None
    )
    classes = row.get("pharm_class", [])
    matches = (
        set()
        if fda_only
        else {ref.ALIASES.get(m, m) for m in ANTIBIOTIC.findall(" ".join(ingredients) or name)}
    )
    ab = bool(
        matches
        or any(re.search("antibacterial|antimycobacterial|antimicrobial", c, re.IGNORECASE) for c in classes)
    )
    # Component-level target only, never combine concentrations across compounds.
    targets = ingredient_targets(ingredients, name) if ab and not fda_only else []
    hits = sorted({t["ingredient"] for t in targets} & limits.keys(), key=lambda n: (limits[n], n))
    app = re.fullmatch(r"(ANDA|NDA|BLA)(\d+)", row.get("application_number", ""))
    app = app[1] + "-" + app[2] if app else None
    key = (app, src.normalized_strength(strength))
    retired = key in discontinued or (app, None) in discontinued
    return dict(
        ndc=row["product_ndc"],
        generic_name=name,
        brand_or_product_name=row.get("brand_name"),
        labeler=row["labeler_name"],
        dosage_form=row.get("dosage_form"),
        route=", ".join(
            sorted({" ".join(route.upper().split()) for route in row.get("route", []) if route.strip()})
        )
        or None,
        strength=strength,
        is_antibiotic=ab,
        ingredient_pnecs=targets,
        who_pnec_res_ng_l=minimum(*(t["who_pnec_res_ng_l"] for t in targets)),
        who_pnec_eco_ng_l=minimum(*(t["who_pnec_eco_ng_l"] for t in targets)),
        pnec_ng_l=limits[hits[0]] if hits else None,
        **({"pnec_ingredient": hits[0]} if hits and (len(active) > 1 or hits[0] not in name) else {}),
        _volume=None
        if fda_only
        else next(
            (v for v in ref.COMMON if any(i == v or i.startswith(v + " ") for i in ingredients)),
            None,
        ),
        _ingredients=ingredients,
        _finished=row.get("finished", False),
        te_code=None if retired else codes.get(key),
        **({"orange_book_discontinued": True} if retired else {}),
        anda=app if app and app.startswith("ANDA") else None,
        **({"nda": app} if app and app.startswith("NDA") else {}),
        marketing_category=row["marketing_category"],
        pharm_class=classes,
    )


def directory(links=None):
    fda_only = links is None
    orange = src.orange_rows()
    codes = src.te_codes(orange)
    discontinued = src.discontinued_keys(orange)
    limits = (
        {}
        if fda_only
        else {
            row["generic_name"]: row["lowest_pnec_ng_l"]
            for row in pnecs()
            if row["lowest_pnec_ng_l"] is not None
        }
    )
    exact, products, priorities = set(), {}, {}
    sets = defaultdict(set)
    for r in src.ndc_directory():
        ndc = r["product_ndc"]
        app = r.get("application_number", "")
        if fda_only:
            if not r.get("finished") or not re.fullmatch(r"(?:ANDA|NDA)\d+", app):
                continue
        elif ndc not in links:
            continue
        exact.add(ndc)
        if not r.get("generic_name") or not r.get("labeler_name"):
            continue
        applications = () if fda_only else links[ndc]
        if app.startswith(("ANDA", "NDA", "BLA")) and applications and app not in applications:
            continue  # potential NDC reuse
        sets[ndc].update(r.get("openfda", {}).get("spl_set_id", []))
        priority = (
            app in applications,
            r.get("finished", False),
            not r.get("marketing_end_date"),
            r.get("listing_expiration_date", ""),
            r.get("marketing_start_date", ""),
            r.get("spl_id", ""),
        )
        if ndc not in products or priorities[ndc] < priority:
            priorities[ndc] = priority
            products[ndc] = drug_info(r, codes, limits, discontinued, fda_only=fda_only)
    if fda_only:
        products = {n: d for n, d in products.items() if d["is_antibiotic"]}
    elif len(products) < 5000:
        raise ValueError("Unexpected NDC directory layout or insufficient overlap")
    for n, d in products.items():
        d["_sets"] = sets[n]
    return products, len(exact)


def epa_flag(epa):
    # Do not add quarters across programs. The same quarter may occur in both.
    return (
        (epa["formal_actions_5yr"] or 0) > 0
        or epa["significant_noncompliance"] is True
        or max(epa["cwa_qtrs_in_nc"] or 0, epa["rcra_qtrs_in_nc"] or 0) >= 3
    )


def utc_today():
    return datetime.now(timezone.utc).date()  # noqa: UP017 (Python 3.9)


def lifecycle(valid_until, build_date):
    days = (date.fromisoformat(valid_until) - build_date).days if valid_until else None
    status = "active"
    if days is not None:
        status = "expired" if days < 0 else "expiring_soon" if days <= 30 else "active"
    return {"lifecycle_status": status, "days_until_expiry": days}


def bsi_record(fei, country, name, raw, build_date=None):
    build_date = build_date or utc_today()
    site = ref.BSI_SITES.get(fei)
    if not site or site[:3] != (country, name, raw):
        return None
    certificates = []
    for entry in site[3]:
        ingredients = sorted({i for product in entry["products"] for i in product})
        certificates.append(
            dict(
                entry,
                license=entry["number"],
                standard_version=entry["standard_edition"],
                certificate_url=ref.BSI_UK
                + "client-directory-certificate/"
                + entry["number"].replace(" ", "%20")
                + "/",
                not_who_certified=True,
                who_note=ref.BSI_NOTICE,
                address_ambiguity_note=entry.get("address_ambiguity_note"),
                certified_ingredients=ingredients,
                **lifecycle(entry["valid_until"], build_date),
                **reviewed("BSI", entry["url"], "BSI_SITE_ADDRESS"),
            )
        )
    stages = {c["certified_stage"] for c in certificates if c["certified_stage"]}
    # The site reports the next renewal among current scopes, or its last lapse.
    current = [c for c in certificates if c["effective_date"] <= build_date.isoformat() <= c["valid_until"]]
    upcoming = [c for c in certificates if c["valid_until"] >= build_date.isoformat()]
    renewal = (
        min(current or upcoming, key=lambda c: c["valid_until"])
        if upcoming
        else max(certificates, key=lambda c: c["valid_until"])
    )
    return dict(
        certified=bool(current),
        effective_date=renewal["effective_date"],
        valid_until=renewal["valid_until"],
        **lifecycle(renewal["valid_until"], build_date),
        standard_edition=certificates[0]["standard_edition"],
        dosage_form_scope=" ".join(dict.fromkeys(c["dosage_form_scope"] for c in certificates)),
        stage_scope=sorted(stages),
        license=", ".join(c["license"] for c in certificates),
        standard_version=certificates[0]["standard_version"],
        # Null when BSI leaves every stage unstated.
        certified_stage="api_and_fdf" if len(stages) > 1 else next(iter(stages), None),
        certified_products_note=" ".join(c["certified_products_note"] for c in certificates),
        not_who_certified=True,
        who_note=ref.BSI_NOTICE,
        address_ambiguity_note=certificates[0]["address_ambiguity_note"],
        scope=" ".join(c["scope"] for c in certificates),
        certified_ingredients=sorted({i for c in certificates for i in c["certified_ingredients"]}),
        certificates=certificates,
        verified_at=ref.REVIEWED,
        **reviewed("BSI", certificates[0]["url"], "BSI_SITE_ADDRESS"),
    )


def matching_certificates(drug, site, api_only=False):
    """Certificates whose complete ingredient list, form and route cover the product."""
    if not site["bsi_amr"] or not drug["is_antibiotic"]:
        return []
    active = {" ".join(i.casefold().split()) for i in drug["_ingredients"]}
    ingredients = {ref.BSI_ALIASES.get(i, i) for i in active}
    return [
        c
        for c in site["bsi_amr"]["certificates"]
        if not (api_only and c["certified_stage"] == "fdf")
        and not (c.get("route") and c["route"] != drug.get("route"))
        and ("routes" not in c or drug.get("route") in c["routes"])
        and ("dosage_forms" not in c or drug["dosage_form"] in c["dosage_forms"])
        and any(ingredients == set(product) for product in c["products"])
    ]


def matching_certificate(drug, site, api_only=False, declared=frozenset(), as_of=None):
    """The certificate that applies, or failing that the first covering the product at another stage."""
    found = matching_certificates(drug, site, api_only)
    return next((c for c in found if cert_applies(drug, c, api_only, declared, as_of)), next(iter(found), None))


def cert_applies(drug, cert, api_only, declared, as_of=None):
    if not cert or cert["address_ambiguity_note"] or cert.get("lifecycle_status") == "expired":
        return False
    if not cert["effective_date"] <= (as_of or utc_today().isoformat()) <= cert["valid_until"]:
        return False
    if cert["stage_scope"] == "api":
        return bool(declared & spl.API)
    # An FDF product scope match does not assert the label identifies its manufacturer.
    return (
        cert["stage_scope"] == "fdf"
        and drug["_finished"]
        and not api_only
        and (bool(declared & spl.FDF) or (not declared and not cert.get("requires_declaration")))
    )


def bsi_match(drug, site, api_only=False, declared=frozenset()):
    cert = matching_certificate(drug, site, api_only, declared)
    return cert_applies(drug, cert, api_only, declared)


def scope_detail(cert):
    if not cert:
        return None
    return " ".join(
        filter(
            None,
            (
                f"{cert['license']} ({cert['standard_version']}, {(cert['certified_stage'] or 'stage not stated').upper()})",
                cert["certified_products_note"],
                cert["address_ambiguity_note"],
                ref.BSI_NOTICE,
            ),
        )
    )


def factory(row, registration, echo, build_date=None, fda_only=False):
    fei, country = row["fei"], row["country"]
    name, raw, operations = registration or (row["registrant"], None, [])
    street, city, region, state_zip = src.address_parts(raw)
    slug = None if fda_only else ref.company(name)
    hot = None if fda_only else ref.hotspot(country, raw)
    epa = src.echo_match(echo, name, street, city, state_zip) if country == "US" else None
    evidence, flagged = [], False
    tier = "hotspot_undisclosed" if hot else "undisclosed"
    if hot:
        for citation, finding, url, *_ in ref.HOTSPOTS[hot][-1]:
            evidence.append(
                dict(
                    level="regional_hotspot_context",
                    title=citation,
                    summary=finding + " " + REGIONAL,
                    **reviewed(citation, url, "DECRS_LOCALITY"),
                )
            )
    if slug and ref.COMPANIES[slug][4] in ref.PUBLIC_CHANNELS:
        tier = "company_disclosed"
        evidence.append(
            dict(
                level=tier,
                title="Company wastewater reporting",
                summary=ref.COMPANIES[slug][6] + " Company-level evidence only.",
                **reviewed(AMR, ref.COMPANIES[slug][5], "COMPANY_NAME"),
            )
        )
    if epa:
        flagged = epa_flag(epa)
        if flagged:
            tier = "epa_flagged"
        metrics = [
            f"{epa[k]} {desc}"
            for k, desc in (
                ("formal_actions_5yr", "formal actions in five years"),
                ("cwa_qtrs_in_nc", "CWA quarters in noncompliance"),
                ("rcra_qtrs_in_nc", "RCRA quarters in noncompliance"),
            )
            if epa[k] is not None
        ]
        if epa["significant_noncompliance"]:
            metrics.append("current significant noncompliance")
        evidence.append(
            dict(
                level="facility_verified",
                title="EPA ECHO facility record",
                summary=", ".join(metrics) + ". These program records do not measure antibiotic discharge.",
                **{
                    k: epa[k]
                    for k in (
                        "source_name",
                        "source_url",
                        "retrieved_at",
                        "linkage_method",
                    )
                },
            )
        )
    certified = None if fda_only else bsi_record(fei, country, name, raw, build_date)
    if certified:
        for c in certified["certificates"]:
            evidence.append(
                dict(
                    level="facility_verified",
                    title="BSI Kitemark™ for Minimized Risk of AMR " + c["number"],
                    summary=c["scope"],
                    **reviewed("BSI", c["url"], "BSI_SITE_ADDRESS"),
                )
            )
    parent = None if fda_only else ref.subsidiary(name)
    return dict(
        fei=fei,
        name=name,
        company_slug=slug,
        **({"ownership_source": reviewed(parent[2], parent[3], "SUBSIDIARY_NAME")} if parent else {}),
        address=street,
        city=city,
        region=region,
        registered_address=raw,
        registered_operations=operations,
        country=country,
        lat=None,
        lng=None,
        tier=tier,
        bsi_amr=certified,
        epa_echo=epa,
        epa_violation_flag=flagged,
        hotspot_id=hot,
        who_pqp_count=0,
        evidence=evidence,
        **(src.provenance("decrs.zip", "FEI") if raw else src.provenance("ndc.csv", row["linkage_method"])),
    )


def volume_group(d):
    if not all(d[k] for k in ("generic_name", "dosage_form", "strength")):
        return None
    s = re.sub(r"(?<=\d),(?=\d{3}\b)", "", d["strength"].lower())
    s = re.sub(r"/1(?![\d.a-z])", "", re.sub(r"\s+", "", s))
    return tuple(" ".join(d[k].lower().split()) for k in ("generic_name", "dosage_form")) + (s,)


def equivalence(d):
    group = volume_group(d)
    if not group or not d.get("route") or not d.get("te_code"):
        return None
    return (*group, " ".join(d["route"].upper().split()), d["te_code"])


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


def alternatives(index):
    groups = defaultdict(list)
    for d in index:
        key = equivalence(d)
        code = d["te_code"] or ""
        d["has_cleaner_alternative"] = False
        d["more_documented_alternatives"] = []
        d["options_overlap"] = None
        # Multi-reference ratings must match in full, including the suffixes.
        if key and not d.get("orange_book_discontinued") and re.fullmatch(r"AB\d*(?:,AB\d*)*", code):
            groups[key].append(d)
    for group in groups.values():
        candidates = []
        for other in group:
            sites = other["factories"]
            if not sites or any(f.get("epa_violation_flag") or f.get("hotspot_id") for f in sites):
                continue
            worst = max(TIERS.index(f["tier"]) for f in sites)
            if worst <= TIERS.index("company_disclosed"):
                candidates.append((other, worst))
        for d in group:
            options = [
                o for o, worst in candidates if o["ndc"] != d["ndc"] and worst < TIERS.index(d["best_tier"])
            ]
            d["more_documented_alternatives"] = [o["ndc"] for o in options]
            d["options_overlap"] = options_overlap(options)
            d["has_cleaner_alternative"] = bool(options)
    for d in index:
        if "evidence_summary" in d:
            d["evidence_summary"] = dict(
                d["evidence_summary"], sole_source_or_no_documented_option=not d["has_cleaner_alternative"]
            )


def certificate_scope(sites, verified_stages, finished, label=None):
    if not any(s.get("bsi_scope_detail") for s in sites):
        return "unresolved"
    for site in sites:
        # A declaration at another FEI cannot validate this site's API certificate.
        # A finished product can match FDF scope without identifying its FDF maker.
        stage = verified_stages.get(site["fei"])
        if site["api_mfr"] or (
            stage == "api" and spl.operations(spl.established(label), site["fei"]) & spl.API
        ):
            covered = stage in {"api", "api_and_fdf"}
        else:
            covered = finished and stage in {"fdf", "api_and_fdf"}
        if not covered:
            return "partially_documented"
    return "documented"


def evidence(sites, factories, verified_stages, finished, label):
    records = [factories[s["fei"]] for s in sites]
    api = any(s["api_mfr"] for s in sites)
    certified = any(s["bsi_certified"] for s in sites)
    channels = [ref.COMPANIES[f["company_slug"]][4] if f["company_slug"] else None for f in records]
    reported = any(c in ref.PUBLIC_CHANNELS for c in channels)
    flagged = any(s["epa_violation_flag"] for s in sites)
    hot = any(s["hotspot_id"] for s in sites)
    # The individual facts can coexist even where the displayed tier is overridden.
    conflict = (certified or reported) and (flagged or hot)
    flags = {
        "has_bsi_certified": certified,
        "has_company_disclosed": reported,
        "has_undisclosed": any(s["tier"] in {"undisclosed", "hotspot_undisclosed"} for s in sites),
        "has_epa_flag": flagged,
        "has_hotspot_context": hot,
        "has_conflicting_evidence": conflict,
    }
    summary = {
        "api_identity": spl.identity(label, spl.API),
        "fdf_identity": spl.identity(label, spl.FDF),
        "certificate_scope": certificate_scope(sites, verified_stages, finished, label),
        "company_reporting": "documented"
        if all(c == "public" for c in channels)
        else "partially_documented"
        if reported or "benchmark_only" in channels
        else "unresolved",
        "regulatory_record": "compliance_flag"
        if flagged
        else "documented"
        if all(f["epa_echo"] for f in records)
        else "unresolved",
        **({"has_conflicting_evidence": True} if conflict else {}),
        "sole_source_or_no_documented_option": True,
    }
    return {
        "api_site_declared": api,
        "evidence_summary": summary,
        "evidence_flags": {k: v for k, v in flags.items() if v},
    }


def compact(x):
    return json.dumps(x, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()


def search(products, links, factories, labels, build_date=None, fda_only=False):
    # Freeze the 21 complete v2 high-volume groups. A smaller serialization
    # should neither alter the procurement universe nor split reference groups.
    if not fda_only:
        with Path(__file__).with_name("volume_groups.csv").open() as file:
            volume_groups = {tuple(row.values()) for row in csv.DictReader(file)}
    as_of = (build_date or utc_today()).isoformat()
    by_class, priority, classes = defaultdict(list), {}, {}
    for ndc, d in sorted(products.items()):
        name = d["generic_name"]
        drug = (
            None
            if fda_only
            else d["_volume"] or next((n for n in ref.COMMON if re.search(r"\b" + n + r"\b", name)), None)
        )
        if not d["is_antibiotic"] and (not drug or volume_group(d) not in volume_groups):
            continue
        sites = []
        label = labels.get(ndc)
        verified_stages = {}
        for fei, row in sorted(links[ndc].items()):
            f = factories[fei]
            api = row["api_mfr"] == "TRUE"
            declared = spl.operations(spl.established(label), fei)
            cert = matching_certificate(d, f, api, declared, as_of)
            certified = cert_applies(d, cert, api, declared, as_of)
            if certified:
                verified_stages[fei] = cert["certified_stage"]
            sites.append(
                dict(
                    **{
                        k: f[k]
                        for k in (
                            "fei",
                            "name",
                            "country",
                            "city",
                            "region",
                            "epa_violation_flag",
                            "hotspot_id",
                        )
                    },
                    api_mfr=api,
                    **(
                        {"product_role_declaration": "api_only_declared"}
                        if api and not declared & spl.FDF
                        else {}
                    ),
                    **({"source_id": "dailymed_spl"} if row.get("source_id") == "dailymed_spl" else {}),
                    **({"bsi_scope_detail": scope_detail(cert)} if cert else {}),
                    linkage_method=row["linkage_method"],
                    tier="bsi_certified" if certified else f["tier"],
                    bsi_certified=certified,
                )
            )
        record = dict(
            **d,
            factories=sites,
            **evidence(sites, factories, verified_stages, d["_finished"], label),
            spl_status=spl.status(label),
            best_tier=min((s["tier"] for s in sites), key=TIERS.index),
            has_cleaner_alternative=False,
        )
        record.pop("_sets")
        record.pop("_volume")
        record.pop("_finished")
        record.pop("_ingredients")
        key = tuple(record.pop("pharm_class"))
        record["pharm_class_id"] = classes.setdefault(key, len(classes))
        group = "antibiotics" if d["is_antibiotic"] else drug
        by_class[group].append(record)
    records = []
    for group, block in by_class.items():
        priority[group] = len(block)
        records.extend(block)
    alternatives(records)
    return records, priority, list(classes)


# DECRS ends each address with an ISO alpha-3 code. Keep unknowns unresolved.
COUNTRY_CODES = (
    "USA:US CHN:CN IND:IN DEU:DE CAN:CA FRA:FR ITA:IT KOR:KR GBR:GB JPN:JP ESP:ES CHE:CH "
    "MEX:MX IRL:IE TWN:TW NLD:NL BEL:BE ISR:IL AUS:AU DNK:DK SGP:SG TUR:TR AUT:AT SWE:SE "
    "BRA:BR CZE:CZ HKG:HK POL:PL PRT:PT FIN:FI ARG:AR MYS:MY SVN:SI NZL:NZ THA:TH HUN:HU "
    "BGD:BD GRC:GR ZAF:ZA COL:CO NOR:NO DOM:DO MLT:MT PAK:PK VNM:VN ROU:RO ARE:AE SVK:SK "
    "BGR:BG IDN:ID PHL:PH JOR:JO EGY:EG CRI:CR LTU:LT ISL:IS LVA:LV MAC:MO HRV:HR EST:EE "
)
COUNTRIES = dict(pair.split(":") for pair in COUNTRY_CODES.split())


def add_label_links(products, labels, links, factories, supplied, registrations, epa, build_date, fda_only):
    """Add every site the product's own label declares as an API or finished-dose maker.

    A site needs a unique establishment DUNS in DECRS. Packing, labeling, testing, milling and
    sterilizing alone never add one. Historical rows keep their original linkage. In government-only
    mode verified source labels count too, because the whole graph comes from label operations.
    """
    added = []
    for n, product in sorted(products.items()):
        if n not in labels:
            continue
        declarations = spl.established(labels[n]) if fda_only else labels[n]["direct_declarations"]
        for fei in sorted({d["fei"] for d in declarations if d["fei"]}):
            if fei in links.get(n, {}) or fei not in registrations:
                continue
            ops = spl.operations(declarations, fei)
            if not fda_only and not ops & (spl.API | spl.FDF):
                continue
            registration = registrations[fei]
            code = re.search(r"\(([A-Z]{3})\)$", registration[1])
            row = {
                "ndc": n,
                "fei": fei,
                "country": COUNTRIES.get(code[1]) if code else None,
                "api_mfr": "TRUE" if ops & spl.API else "FALSE",
                "linkage_method": "DAILYMED_SPL",
                "source_id": "dailymed_spl",
            }
            if fei not in factories:
                factories[fei] = factory(row, registration, epa, build_date, fda_only)
            supplied[fei].add(n)
            links[n][fei] = row
            added.append(row)
    return added


def assemble(refresh=False, *, fda_only=False, build_date=None, spl_seconds=240):
    build_date = build_date or utc_today()
    rows = [] if fda_only else src.csv_rows("ndc.csv")
    registrations = src.registrations()
    echo = json.loads((src.CACHE / "echo.json").read_bytes())
    epa = src.echo_index(echo)
    applications, links, supplied = defaultdict(set), defaultdict(dict), defaultdict(set)
    factories = {}
    for r in rows:
        ndc, fei = r["ndc"], r["fei"]
        if fei not in factories:
            factories[fei] = factory(r, registrations.get(fei), epa, build_date)
        applications[ndc].update(r[k].replace("-", "") for k in ("anda", "nda", "bla") if r[k])
        supplied[fei].add(ndc)
        # A blank role is unspecified. Keep positive declarations, then prefer
        # direct identifiers within a role.
        old = links[ndc].get(fei)
        if not old or (
            r["api_mfr"] != "TRUE",
            r["linkage_method"] != "SPL_DUNS_FEI",
        ) < (
            old["api_mfr"] != "TRUE",
            old["linkage_method"] != "SPL_DUNS_FEI",
        ):
            links[ndc][fei] = r
    products, exact = directory(None if fda_only else applications)
    sample = None if fda_only else dict(SAMPLE)
    labels, spl_coverage = spl.collect(products, links, factories, sample, refresh, spl_seconds)
    rows.extend(
        add_label_links(products, labels, links, factories, supplied, registrations, epa, build_date, fda_only)
    )
    if fda_only:
        products = {n: products[n] for n in links}

    antibiotics = {n for n, d in products.items() if d["is_antibiotic"]}
    for fei, f in factories.items():
        f.update(
            ndc_count=len(supplied[fei]),
            antibiotic_ndc_count=len(supplied[fei] & antibiotics),
            api_mfr_count=sum(links[n][fei]["api_mfr"] == "TRUE" for n in supplied[fei]),
        )
    flagged = [f["epa_echo"] for f in factories.values() if f["epa_violation_flag"]]
    cache = src.dmr_cache({e["registry_id"] for e in flagged}, refresh)
    for e in flagged:
        e["dmr_summary"] = src.dmr_summary(cache, e["registry_id"])
    index, groups, classes = search(products, links, factories, labels, build_date, fda_only)
    print(len(index), len(compact(index)), groups, flush=True)
    return (
        rows,
        links,
        factories,
        supplied,
        products,
        exact,
        antibiotics,
        index,
        groups,
        len(echo),
        classes,
        labels,
        spl_coverage,
    )


def company_presence(slug, name, build_date, matched, unconfirmed):
    """What BSI's whole directory lists for a company. Never evidence for a site or product."""
    everything = {r["license"] for r in ref.BSI_ROWS}
    held = [r for r in bsi.current(ref.BSI_ROWS, build_date.isoformat()) if ref.bsi_company(r["company"]) == slug]
    numbers = {r["license"] for r in held}
    if held:
        countries = sorted({bsi.site_country(r) for r in held})
        plural = "" if len(numbers) == 1 else "s"
        note = (
            f"BSI's directory lists {len(numbers)} current certificate{plural} for {name} or its subsidiaries, "
            f"covering sites in {', '.join(countries)}. "
            f"{len(numbers & matched)} matched to a US-linked site by exact name and address. "
            + (
                f"{len(numbers & unconfirmed)} at a US-linked address where the match is not fully confirmed. "
                if numbers & unconfirmed
                else ""
            )
            + "This is company-level evidence and certifies no product by itself."
        )
    else:
        note = (
            f"No current certificate for {name} was found among the {len(everything)} in BSI's directory. "
            "Certificates held under an unrelated company name would not be recognized."
        )
    return {
        "bsi_company_has_certified_sites": bool(held),
        "bsi_company_certificate_count": len(numbers),
        "bsi_company_sites_note": note,
        "bsi_company_source": bsi_directory_source("COMPANY_NAME"),
    }


def bsi_directory_source(method):
    return {
        "source_name": "BSI product directory",
        "source_url": bsi.results_url(),
        "retrieved_at": max(r["retrieved_at"] for r in ref.BSI_ROWS),
        "linkage_method": method,
    }


def companies(factories, supplied, ab, index, who, build_date=None):
    build_date = build_date or utc_today()
    products = {d["ndc"]: d for d in index}
    matches = {(d["ndc"], s["fei"]) for d in index for s in d["factories"] if s["bsi_certified"]}
    result = []
    recorded = [c for f in factories.values() if f["bsi_amr"] for c in f["bsi_amr"]["certificates"]]
    unconfirmed = {c["number"] for c in recorded if c["address_ambiguity_note"]}
    matched = {c["number"] for c in recorded} - unconfirmed
    applicants = Counter(ref.company(x["Applicant"]) for x in who)
    for slug, (name, hq, _, member, channel, url, note) in ref.COMPANIES.items():
        sites = [f for f in factories.values() if f["company_slug"] == slug]
        ndcs = set().union(*(supplied[s["fei"]] for s in sites))
        certified = sum(bool(s["bsi_amr"] and s["bsi_amr"]["certified"]) for s in sites)
        antibiotic_links = [(n, site) for site in sites for n in supplied[site["fei"]] & ab]
        covered = sum((n, site["fei"]) in matches for n, site in antibiotic_links)
        names = Counter(products[n]["generic_name"] for n in sorted(ab & ndcs))
        result.append(
            dict(
                slug=slug,
                name=name,
                hq_country=hq,
                total_ndcs=len(ndcs),
                antibiotic_ndcs=len(ndcs & ab),
                total_factories=len(sites),
                bsi_certified_factories=certified,
                hotspot_factories=sum(bool(s["hotspot_id"]) for s in sites),
                epa_flagged_factories=sum(s["epa_violation_flag"] for s in sites),
                **company_presence(slug, name, build_date, matched, unconfirmed),
                who_pqp_products=applicants[slug],
                amria_member=member,
                amr_benchmark_disclosure=(
                    "partial"
                    if channel in ref.PUBLIC_CHANNELS
                    else "historical_only"
                    if channel == "historical_only"
                    else "undisclosed"
                ),
                reporting_channel=channel,
                public_disclosure_note=note,
                amr_benchmark_summary=note,
                amr_benchmark_url=url,
                antibiotic_factory_links=len(antibiotic_links),
                bsi_certified_antibiotic_links=covered,
                disclosure_gap_pct=(
                    round(
                        100 * (len(antibiotic_links) - covered) / len(antibiotic_links),
                        1,
                    )
                    if antibiotic_links
                    else None
                ),
                sample_antibiotics=[v for v, _ in names.most_common(5)],
                who_source=src.provenance("who.csv", "WHO_PQP_APPLICANT"),
                amria_source=(
                    reviewed(
                        "Viatris sustainability FAQ",
                        ref.VIATRIS_AMRIA,
                        "COMPANY_STATEMENT",
                    )
                    if slug == "viatris"
                    else reviewed("AMR Industry Alliance", ref.MEMBERS, "MEMBER_DIRECTORY")
                ),
                **(
                    {"amria_note": "Viatris reports being a founding member and active board member."}
                    if slug == "viatris"
                    else {}
                ),
                **reviewed(AMR, url, "COMPANY_NAME"),
            )
        )
    return sorted(
        result,
        key=lambda x: (
            x["disclosure_gap_pct"] is None,
            -(x["disclosure_gap_pct"] or 0),
            -x["antibiotic_ndcs"],
            x["slug"],
        ),
    )


def hotspots(factories, supplied, ab):
    result = []
    for slug, (name, region, country, lat, lng, summary, key, studies) in ref.HOTSPOTS.items():
        sites = [k for k, v in factories.items() if v["hotspot_id"] == slug]
        ndcs = set().union(*(supplied[fei] for fei in sites))
        papers = [
            dict(
                citation=cite,
                finding=finding,
                url=url,
                sampling_year=year,
                matrix=matrix,
                location=location,
                measured_api=api,
                measured_ng_l=amount,
                who_pnec_res_ng_l=ref.WHO_PNEC[api.lower()][0] if api else None,
                amria_pnec_mic_ng_l=ref.PNEC[api.lower()][1] if api else None,
                who_pnec_eco_ng_l=ref.WHO_PNEC[api.lower()][1] if api else None,
                amria_pnec_env_ng_l=ref.PNEC[api.lower()][0] if api else None,
                **reviewed(cite, url, "REGIONAL_STUDY"),
            )
            for cite, finding, url, year, matrix, location, api, amount in studies
        ]
        result.append(
            dict(
                id=slug,
                name=name,
                region=region,
                country=country,
                lat=lat,
                lng=lng,
                factory_count=len(sites),
                ndc_count=len(ndcs),
                antibiotic_ndc_count=len(ndcs & ab),
                summary=summary + " " + REGIONAL,
                key_contaminants=key,
                studies=papers,
                **reviewed(studies[0][0], studies[0][2], "DECRS_LOCALITY"),
            )
        )
    return result


# Real NDCs, illustrative annual volumes only. Fail if the selection becomes stale.
SAMPLE = [
    ("0781-1852", 9500),
    ("0781-2613", 12800),
    ("0143-9939", 8400),
    ("70710-1457", 650),
    ("42708-088", 5300),
    ("59651-784", 7600),
    ("0093-3160", 2100),
    ("67184-1007", 18500),
    ("65862-700", 2250),
    ("0143-9803", 6100),
    ("55111-280", 3800),
    ("43598-413", 900),
    ("62559-830", 420),
    ("70771-1046", 8700),
    ("55150-208", 5400),
    ("0409-1207", 1600),
    ("35369-0501", 11800),
    ("65862-186", 2700),
    ("61971-120", 4900),
    ("72189-179", 1350),
    ("33342-141", 21700),
    ("23155-878", 14700),
    ("33342-394", 6100),
    ("59651-608", 23900),
    ("69584-022", 16900),
]


def reviewed_sources(hot):
    for key, name, url, description in [
        (
            "amria_pnec",
            PNEC,
            ref.PNEC_URL,
            f"{len(ref.PNEC)} compound targets in ng/L. Combinations show the lowest listed ingredient target.",
        ),
        (
            "who_pnec",
            "WHO 2024 Annex 1 Table A1.1",
            ref.WHO_URL,
            f"{len(ref.WHO_PNEC)} entries. Resistance and ecology targets in ng/L. Missing endpoints remain unknown.",
        ),
        (
            "bsi_directory",
            "BSI Antibiotic Manufacturing Standard directory",
            bsi.results_url(),
            (f"{len(ref.BSI_ROWS)} listings on {len({r['license'] for r in ref.BSI_ROWS})} certificates. "
            f"{len(ref.BSI_SITES)} sites match an FDA registration by name and address. "
            "Other listings count at company level only."),
        ),
        (
            "amr_benchmark",
            AMR,
            ref.BENCHMARK_CONTEXT["source_url"],
            "Company evidence. Individual report cards and historical exceptions are linked in each company record.",
        ),
        (
            "amria_membership",
            "AMRIA members",
            ref.MEMBERS,
            "Directory listings alone never confer a disclosure tier.",
        ),
        (
            "volume",
            "ClinCalc DrugStats",
            ref.VOLUME,
            "US prescription ranking from 2024 MEPS. Selected complete generic, form and strength groups supplement all matched antibiotics.",
        ),
        *((x["id"], x["name"], x["source_url"], REGIONAL) for x in hot),
    ]:
        yield {"id": key, "name": name, "url": url, "coverage": description, "retrieved_at": ref.REVIEWED}


def bsi_directory_review(factories):
    """Every directory certificate is matched to an FEI, reviewed and rejected, or simply unlinked."""
    numbers = {r["license"] for r in ref.BSI_ROWS}
    matched = {c["number"]: fei for fei, site in ref.BSI_SITES.items() for c in site[3]}
    rejected = {n for row in ref.BSI_NOT_MATCHED for n in row["licenses"]}
    return {
        "directory_rows": len(ref.BSI_ROWS),
        "directory_certificates": len(numbers),
        "certificates_matched_to_fei": len(matched),
        "certificates_on_linked_sites": sum(fei in factories for fei in matched.values()),
        "certificates_reviewed_not_matched": len(rejected),
        "certificates_without_linked_site": len(numbers - matched.keys() - rejected),
        "reviewed_not_matched": ref.BSI_NOT_MATCHED,
        "sha256": bsi.digest(),
        **bsi_directory_source("BSI_SITE_ADDRESS"),
    }


def build(refresh=False, *, fda_only=False, out=OUT, spl_seconds=240):
    build_date = utc_today()
    files = ("ndc.zip", "decrs.zip", "orange.zip", "echo.json") if fda_only else tuple(src.FILES)
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(lambda name: src.acquire(name, refresh), files))
    (
        rows,
        links,
        factories,
        supplied,
        drugs,
        exact,
        ab,
        index,
        groups,
        epa_size,
        classes,
        labels,
        spl_coverage,
    ) = assemble(refresh, fda_only=fda_only, build_date=build_date, spl_seconds=spl_seconds)
    if fda_only:
        who, co, hot, pn = [], [], [], []
    else:
        who = src.csv_rows("who.csv")
        if not who or not who[0].get("WHO Reference Number"):
            raise ValueError("Invalid WHO FPP export")
        co = companies(factories, supplied, ab, index, who, build_date)
        hot = hotspots(factories, supplied, ab)
        pn = pnecs()
    fs = list(factories.values())
    api_rows = [r for r in rows if r["api_mfr"] == "TRUE"]
    api_ndcs = {r["ndc"] for r in api_rows}
    label_links = sum(r.get("source_id") == "dailymed_spl" for r in rows)
    counts = {
        "dailymed_links": label_links,
        "dailymed_link_factories": len({r["fei"] for r in rows if r.get("source_id") == "dailymed_spl"}),
        "explicit_api_links": len(api_rows),
        "explicit_api_ndcs": len(api_ndcs),
        "explicit_api_antibiotic_ndcs": len(api_ndcs & ab),
        "total_drugs": len(links),
        "total_ndc_factory_links": len(rows),
        "total_factories": len(fs),
        "total_antibiotic_drugs": len(ab),
        "bsi_certified_factories": sum(bool(f["bsi_amr"] and f["bsi_amr"]["certified"]) for f in fs),
        "epa_matched_us_factories": sum(bool(f["epa_echo"]) for f in fs),
        "epa_flagged_factories": sum(f["epa_violation_flag"] for f in fs),
        "hotspot_linked_factories": sum(bool(f["hotspot_id"]) for f in fs),
        "who_pqp_entries": len(who),
        "unique_ndc_fei_pairs": sum(map(len, links.values())),
        "decrs_matched_factories": sum(bool(f["registered_address"]) for f in fs),
        "ndc_directory_hits": exact,
        "matched_drugs": len(drugs),
        "indexed_drugs": len(index),
        "orange_book_codes": sum(bool(d["te_code"]) for d in drugs.values()),
        "indexed_discontinued": sum(bool(d.get("orange_book_discontinued")) for d in index),
        "indexed_bsi_links": sum(s["bsi_certified"] for d in index for s in d["factories"]),
        "indexed_te_codes": sum(bool(d["te_code"]) for d in index),
        "indexed_with_alternative": sum(d["has_cleaner_alternative"] for d in index),
    }
    coverage = {
        "ndc.csv": f"{len(rows) - label_links:,} source rows across {len(links):,} NDCs. Duplicate FEI pairs consolidated.",
        "ndc.zip": f"{exact:,} NDC hits, {len(drugs):,} retained after identity and application checks. {len(index):,} searchable.",
        "decrs.zip": f"{counts['decrs_matched_factories']} current registrations matched by FEI. Missing addresses remain unknown.",
        "orange.zip": f"{counts['orange_book_codes']:,} products with one unambiguous marketed code at the same application and strength.",
        "who.csv": f"{len(who)} finished-product entries including alternative listings. Applicant counts only. No site IDs in this export.",
        "echo.json": (
            f"{epa_size:,} unique EPA registry IDs across NAICS {' and '.join(src.ECHO_NAICS)} screened "
            "by exact normalized firm, street, city, state and ZIP. Facility flags require formal action, "
            "current SNC or at least three noncompliant quarters in CWA or RCRA. Program lists include "
            "any noncompliant quarter, current SNC/HPV or formal action specific to that program."
        ),
    }
    sources = [
        {
            "id": key,
            "name": title,
            "url": url,
            "retrieved_at": src.date_of(file),
            "coverage": coverage[file],
            "sha256": hashlib.sha256((src.CACHE / file).read_bytes()).hexdigest(),
        }
        for file in files
        for key, title, url in [src.FILES[file]]
    ]
    if spl_coverage["retrieved_at"]:
        sources.append(
            {
                "id": "dailymed_spl",
                "name": "DailyMed SPL XML",
                "url": spl_coverage["source_url"],
                "retrieved_at": spl_coverage["retrieved_at"],
                "coverage": f"{spl_coverage['set_ids_fetched']:,} SETIDs. {label_links:,} additional NDC–FEI links where the label declares API or finished-dose manufacture and DECRS gives one FEI for the DUNS.",
            }
        )
    if not fda_only:
        sources.extend(reviewed_sources(hot))
    meta = {
        "generated_at": build_date.isoformat() + "T00:00:00Z",
        "build_mode": "fda_only" if fda_only else "full",
        "spl_coverage": spl_coverage,
        "search_index_source": src.provenance("ndc.zip", "PRODUCT_NDC"),
        "data_licensing": {
            "fda_epa": "US government data generally in the public domain. Third-party label content may have separate rights.",
        },
        "counts": counts,
        "sources": sources,
        "index_groups": groups,
        "pharm_classes": classes,
        "clinical_notice": "Consult a clinician or pharmacist before switching or stopping medication. Check route, release and FDA equivalence.",
        "sample_note": "Annual units are illustrative. NDCs and product names are from the index.",
    }
    if fda_only:
        meta["supply_note"] = (
            "Finished NDA/ANDA products with an FDA antibacterial, antimicrobial or antimycobacterial "
            "class and a resolved DailyMed establishment. Coverage depends on available label snapshots."
        )
    else:
        meta["data_licensing"].update({
            "who": "Publicly available WHO publications and data. Respect each source's licence and attribution terms.",
            "propublica": "ProPublica rx-inspector-data, CC BY-NC 4.0. Noncommercial use with attribution to ProPublica and https://projects.propublica.org/rx-inspector/",
        })
        meta.update({
            "benchmark_2026_context": ref.BENCHMARK_CONTEXT,
            "supply_note": "An empty list of more-documented options does not establish sole sourcing. Verify availability, shortages and continuity of supply before procurement changes (WHO §6).",
            "global_context_note": ref.GLOBAL_CONTEXT_NOTE,
            "global_context_studies": [
                dict(study, **reviewed(study["citation"], study["url"], "GLOBAL_CONTEXT"))
                for study in ref.GLOBAL_CONTEXT_STUDIES
            ],
            "bsi_directory_review": bsi_directory_review(factories),
            "bsi_coverage": "Only verified public certificates matched to FDA FEIs are included at site level. "
            "This is not an exhaustive global audit of pharmaceutical plants. "
            "A drug link requires a matching ingredient scope and location. " + ref.BSI_NOTICE,
            "disclosure_gap_basis": "Percentage of antibiotic NDC–FEI links without a verified BSI scope match. "
            "Null when there are no antibiotic links.",
        })
    results = {
        "meta": meta,
        "spl_evidence": spl.browser_records(labels),
        "factories": factories,
        "companies": co,
        "hotspots": hot,
        "search_index": index,
        "pnec_table": pn,
    }
    by_ndc = {d["ndc"]: d for d in index}
    sample = [(d["ndc"], 100) for d in index if d["strength"]][:25] if fda_only else SAMPLE
    if not ab.issubset(by_ndc) or len(compact(index)) > BUDGET or not all(n in by_ndc for n, _ in sample):
        raise ValueError("Review browser budget or sample NDCs before publishing")
    out.mkdir(parents=True, exist_ok=True)
    for key, value in results.items():
        (out / (key + ".json")).write_bytes(compact(value))
    with (out / "sample_formulary.csv").open("w", newline="", encoding="utf-8") as file:
        writer = csv.writer(file)
        writer.writerow(("ndc", "drug_name", "annual_units"))
        for ndc, units in sample:
            d = by_ndc[ndc]
            writer.writerow((ndc, d["generic_name"] + " " + d["strength"], units))
    datapackage.write(out, meta)
    print(json.dumps({"counts": counts, "spl_coverage": spl_coverage}, indent=2))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--refresh",
        action="store_true",
        help="Download fresh bulk inputs instead of using local snapshots",
    )
    parser.add_argument("--fda-only", action="store_true", help="Use only FDA, DailyMed and EPA inputs")
    parser.add_argument("--out", type=Path, default=OUT, help="Destination for the generated dataset")
    parser.add_argument(
        "--spl-seconds",
        type=int,
        default=240,
        help="DailyMed time budget (0 for cache only)",
    )
    args = parser.parse_args(argv)
    if args.spl_seconds < 0:
        parser.error("--spl-seconds must be nonnegative")
    build(
        refresh=args.refresh,
        fda_only=args.fda_only,
        out=args.out,
        spl_seconds=args.spl_seconds,
    )


if __name__ == "__main__":
    main()
