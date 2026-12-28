"""Build RxFootprint static data from cached or refreshed public sources."""

import argparse
import csv
import gzip
import hashlib
import json
import re
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from pathlib import Path

if __package__:
    from . import (
        categories,
        communities,
        datapackage,
        equivalence,
        everyday,
        geocode,
        indian_orders,
        label_prose,
        medicaid,
        prose_sites,
        quality,
        reviewed_sites,
        spl,
        summaries,
        tri,
    )
    from . import reference_data as ref
    from . import sources as src
    from .equivalence import TIERS, alternatives
    from .summaries import AMR, PNEC, REGIONAL, reviewed
else:
    import categories
    import communities
    import datapackage
    import equivalence
    import everyday
    import geocode
    import indian_orders
    import label_prose
    import medicaid
    import prose_sites
    import quality
    import reference_data as ref
    import reviewed_sites
    import sources as src
    import spl
    import summaries
    import tri
    from equivalence import TIERS, alternatives
    from summaries import AMR, PNEC, REGIONAL, reviewed

OUT = Path(__file__).resolve().parents[1] / "web/public/data"
BUDGET = 7_000_000
EVERYDAY_BUDGET = 6_000_000
EVERYDAY_GZIP_BUDGET = 750_000
UNLINKED_TARGET_SHARE = 0.90
UNLINKED_MAX = 600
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


def drug_info(row, codes, limits, discontinued=frozenset(), groups=None, applications=None, *, fda_only=False):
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
    route = (
        ", ".join(sorted({" ".join(route.upper().split()) for route in row.get("route", []) if route.strip()}))
        or None
    )
    key = src.product_key(app, strength, active, row.get("packaging"), route, applications)
    group = (groups or {}).get(key)
    # Two azithromycin suspensions are listed as "PARENTERAL" under an oral application.
    if group and route and not src.routes_compatible(route, equivalence.group_route(group)):
        group = None
    retired = key in discontinued or (app, None) in discontinued
    brand = " ".join((row.get("brand_name") or "").split())
    return dict(
        ndc=row["product_ndc"],
        generic_name=name,
        brand_or_product_name=row.get("brand_name"),
        brand_name=brand if brand and brand.lower() != name else None,
        labeler=row["labeler_name"],
        dosage_form=row.get("dosage_form"),
        route=route,
        strength=strength,
        is_antibiotic=ab,
        **({} if ab else {"category": categories.classify(name, ingredients, classes, ab)}),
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
        ob_group_id=None if retired else group,
        **({"orange_book_discontinued": True} if retired else {}),
        anda=app if app and app.startswith("ANDA") else None,
        **({"nda": app} if app and app.startswith("NDA") else {}),
        marketing_category=row["marketing_category"],
        pharm_class=classes,
    )


def listed(row, build_date):
    """An active, finished human prescription listing. FDA drops lapsed listings, but end dates can pass."""
    today = build_date.strftime("%Y%m%d")
    return (
        row.get("product_type", "HUMAN PRESCRIPTION DRUG") == "HUMAN PRESCRIPTION DRUG"
        and bool(row.get("finished"))
        and (row.get("marketing_end_date") or "99991231") >= today
    )


def active_otc(row, build_date):
    """An active, finished human over-the-counter listing (outside ProPublica's prescription file)."""
    today = build_date.strftime("%Y%m%d")
    return (
        row.get("product_type") == "HUMAN OTC DRUG"
        and bool(row.get("finished"))
        and (row.get("marketing_end_date") or "99991231") >= today
    )


def directory(links=None, build_date=None, *, include_everyday=False):
    """Products with historical links, plus every active antibiotic in the FDA directory.

    Returns the products, the number of linked NDCs found, and linked NDCs that FDA now lists
    under another application. When include_everyday is True, also returns active finished
    non-antibiotic Rx listings not in `links` and exact active OTC listing counts by category.
    """
    fda_only, build_date = links is None, build_date or utc_today()
    links = links or {}
    orange = src.orange_rows()
    codes = src.te_codes(orange)
    groups = equivalence.groups(orange)
    applied = src.orange_applications(orange)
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
    exact, linked, others = set(), {}, {}
    otc_seen = {}
    sets = defaultdict(set)

    def keep(target, r, applications):
        """The best listing for each NDC."""
        ndc, app = r["product_ndc"], r.get("application_number", "")
        priority = (
            app in applications,
            r.get("finished", False),
            not r.get("marketing_end_date"),
            r.get("listing_expiration_date", ""),
            r.get("marketing_start_date", ""),
            r.get("spl_id", ""),
        )
        if ndc not in target or target[ndc][0] < priority:
            target[ndc] = priority, drug_info(
                r, codes, limits, discontinued, groups, applied, fda_only=fda_only
            )

    for r in src.ndc_directory():
        ndc = r["product_ndc"]
        app = r.get("application_number", "")
        if include_everyday and active_otc(r, build_date) and ndc not in otc_seen:
            otc_name = " ".join(r.get("generic_name", "").lower().split())
            otc_ing = [x.get("name", "").lower() for x in r.get("active_ingredients", [])]
            otc_seen[ndc] = categories.classify(otc_name, otc_ing, r.get("pharm_class", []), False)
        applications = links.get(ndc, ())
        if ndc in links:
            exact.add(ndc)
        if not r.get("generic_name") or not r.get("labeler_name"):
            continue
        reused = bool(applications) and app.startswith(("ANDA", "NDA", "BLA")) and app not in applications
        if ndc in links and not reused:
            keep(linked, r, applications)
        elif listed(r, build_date):
            keep(others, r, ())
        else:
            continue
        sets[ndc, reused].update(r.get("openfda", {}).get("spl_set_id", []))
    products = {n: d for n, (_, d) in linked.items()}
    if links and len(products) < 5000:
        raise ValueError("Unexpected NDC directory layout or insufficient overlap")
    extra_rx = (
        {n: d for n, (_, d) in others.items() if not d["is_antibiotic"] and n not in products}
        if include_everyday
        else {}
    )
    others = {n: d for n, (_, d) in others.items() if d["is_antibiotic"] and n not in products}
    relisted = {n for n in others if n in links}
    for n, d in products.items():
        d["_sets"] = sets[n, False]
    for n, d in others.items():
        d["_sets"] = sets[n, n in relisted]
    for n, sid in spl.KNOWN_SETS.items():
        d = products.get(n) or others.get(n)
        if d and not d["_sets"]:
            d["_sets"] = {sid}
    if not include_everyday:
        return {**products, **others}, len(exact) or len(others), relisted
    otc_counts = {"all": len(otc_seen)}
    for cat in categories.ALL_CATEGORIES:
        otc_counts[cat] = sum(1 for c in otc_seen.values() if c == cat)
    return {**products, **others}, len(exact) or len(others), relisted, extra_rx, otc_counts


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


def factory(row, registration, echo, build_date=None, fda_only=False, expires=None):
    fei, country = row["fei"], row["country"]
    name, raw, operations = registration or (row["registrant"], None, [])
    street, city, region, state_zip = src.address_parts(raw)
    slug = None if fda_only else ref.company(name)
    hot = None if fda_only else ref.hotspot(country, raw)
    epa = None
    if country == "US":
        epa = src.echo_match(echo, name, street, city, state_zip)
        epa = dict(epa, epa_caveat_note=None) if epa else reviewed_sites.epa(fei, name, raw, echo)
    # Ownership alone does not show that a parent's published results cover this site.
    unconfirmed_parent = bool(slug and ref.DISCLOSURE_UNCONFIRMED.match(name))
    attribution = {"company_slug": slug, "parent_disclosure_unconfirmed": unconfirmed_parent}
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
    if ref.reports_for(attribution):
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
                summary=", ".join(metrics)
                + ". "
                + (epa["epa_caveat_note"] or "These program records do not measure antibiotic discharge."),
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
        **(
            {"ownership_source": dict(reviewed(parent[2], parent[3], "SUBSIDIARY_NAME"), retrieved_at=(*parent, ref.REVIEWED)[4])}
            if parent
            else {}
        ),
        **({"parent_disclosure_unconfirmed": True} if unconfirmed_parent else {}),
        address=street,
        city=city,
        region=region,
        registered_address=raw,
        registered_operations=operations,
        # False for sites FDA no longer lists. Their product links are historical.
        registration_active=bool(raw) and (expires or "9999") >= (build_date or utc_today()).isoformat(),
        registration_expiration_date=expires,
        country=country,
        **geocode.EMPTY,
        tier=tier,
        bsi_amr=certified,
        epa_echo=epa,
        epa_violation_flag=flagged,
        hotspot_id=hot,
        who_pqp_count=0,
        # Permit facts from India, reviewed wastewater routing and the EU register's archive. They change no
        # tier and no flag.
        **(
            {}
            if fda_only
            else {
                **reviewed_sites.destination(fei, name, raw),
                **reviewed_sites.eprtr(fei, name, raw),
                **indian_orders.records(fei, name, raw),
            }
        ),
        evidence=evidence,
        **(src.provenance("decrs.zip", "FEI") if raw else src.provenance("ndc.csv", row["linkage_method"])),
    )


def volume_group(d):
    if not all(d[k] for k in ("generic_name", "dosage_form", "strength")):
        return None
    s = re.sub(r"(?<=\d),(?=\d{3}\b)", "", d["strength"].lower())
    s = re.sub(r"/1(?![\d.a-z])", "", re.sub(r"\s+", "", s))
    return tuple(" ".join(d[k].lower().split()) for k in ("generic_name", "dosage_form")) + (s,)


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


LABEL_COUNTRIES = (
    "Australia:AU Austria:AT Bangladesh:BD Belgium:BE Brazil:BR Bulgaria:BG Canada:CA China:CN Croatia:HR "
    "Cyprus:CY Czech_Republic:CZ Denmark:DK Finland:FI France:FR Germany:DE Greece:GR Hungary:HU India:IN "
    "Ireland:IE Israel:IL Italy:IT Japan:JP Jordan:JO Latvia:LV Lithuania:LT Malta:MT Mexico:MX Netherlands:NL "
    "Norway:NO Pakistan:PK Poland:PL Portugal:PT Romania:RO Saudi_Arabia:SA Singapore:SG Slovakia:SK Slovenia:SI "
    "South_Africa:ZA South_Korea:KR Spain:ES Sweden:SE Switzerland:CH Taiwan:TW Thailand:TH Turkey:TR "
    "United_Arab_Emirates:AE United_Kingdom:GB United_States:US Vietnam:VN"
)
LABEL_COUNTRY = dict(pair.replace("_", " ").split(":") for pair in LABEL_COUNTRIES.split())


def address_match_status(site, prose):
    """What the label's text says about a site known only from ProPublica's address match.

    "contradicted" when the text names another country, or another state for a US site. "corroborated"
    when it names the registered firm as the maker. None when it says neither.
    """
    if not prose:
        return None
    made = prose["role"] == "manufactured_by"
    heading, _, rest = prose["text"].partition(":")
    # "Sandoz GmbH for Sandoz Inc., Princeton, NJ 08540": the address after "for" is not the maker's.
    maker = re.split(r"\bfor\b", rest, maxsplit=1, flags=re.IGNORECASE)[0] if made else ""
    named = {prose["country_mentioned"]} | {
        name for name, pattern in label_prose.COUNTRY.items() if pattern.search(f"{heading if made else ''} {maker}")
    }
    codes = {LABEL_COUNTRY[name] for name in named if name}
    if codes and site["country"] not in codes:
        return "contradicted"
    state = re.search(r"\(([A-Z]{2})\) \d{5}", site["registered_address"] or "")
    printed = set(re.findall(r"\b([A-Z]{2}),? \d{5}\b", maker))
    if site["country"] == "US" and state and printed and state[1] not in printed:
        return "contradicted"

    def firm(text):
        return tuple(w for w in src.firm(re.sub(r"\bltd\b|\blimited\b", "", text, flags=re.IGNORECASE)) if w)

    name = re.split(r",|\bin\b", maker, maxsplit=1)[0]
    return "corroborated" if made and firm(name) and firm(name) == firm(site["name"]) else None


def confirmed_by(label, fei):
    """The DailyMed method that confirms a site by establishment ID, or None."""
    if not label:
        return None
    if spl.operations(label["direct_declarations"], fei) & spl.MAKING:
        return "DAILYMED_SPL"
    return source_method(label) if spl.operations(spl.established(label), fei) & spl.MAKING else None


def source_method(label):
    """How far the label that names the maker is from the product's own."""
    return "DAILYMED_SPL_SOURCE_2HOP" if len(label.get("source_chain") or ()) > 1 else "DAILYMED_SPL_SOURCE"


def link_evidence(site, row, label, prose, certified, is_antibiotic=True):
    """The link fields that depend on how the product was tied to the site.

    An establishment ID ties a product to a site. An address match alone does not, so it never raises an
    EPA or regional flag and never makes a product an option. It keeps a company or certificate tier
    only where the label's own text names the same firm. Non-antibiotic products never inherit
    antibiotic-only BSI certification, company antibiotic reporting, or AMR hotspot context.
    """
    method = row["linkage_method"]
    if method == "ADDRESS_MATCH":
        if found := confirmed_by(label, site["fei"]):
            return {
                "linkage_method": found,
                "source_id": "dailymed_spl",
                "historical_linkage_method": method,
                **id_verified(site, certified, is_antibiotic),
            }
        status = address_match_status(site, prose)
        credited = is_antibiotic and status == "corroborated"
        reported = credited and ref.reports_for(site)
        return {
            "linkage_method": method,
            "unconfirmed_address_match": True,
            **({"address_match_contradicted": True} if status == "contradicted" else {}),
            "epa_violation_flag": False,
            "hotspot_id": None,
            "tier": "bsi_certified" if credited and certified else "company_disclosed" if reported else "undisclosed",
            "bsi_certified": credited and certified,
        }
    if method == prose_sites.LINKAGE:
        # Label text that names a firm and a place. No ID ties the product to the site, so the link carries
        # nothing from it: no EPA or regional flag, no company or certificate tier, no route to an option.
        return {
            "linkage_method": method,
            "prose_match_unconfirmed": True,
            **({"prose_via_source_ndc": row["via_source_ndc"]} if row["via_source_ndc"] else {}),
            "epa_violation_flag": False,
            "hotspot_id": None,
            "tier": "undisclosed",
            "bsi_certified": False,
        }
    return {
        "linkage_method": method,
        **({"source_id": "dailymed_spl"} if row.get("source_id") == "dailymed_spl" else {}),
        **id_verified(site, certified, is_antibiotic),
    }


def id_verified(site, certified, is_antibiotic=True):
    if not is_antibiotic:
        flagged = bool(site["epa_violation_flag"])
        return {
            "epa_violation_flag": flagged,
            "hotspot_id": None,
            "tier": "epa_flagged" if flagged else "undisclosed",
            "bsi_certified": False,
        }
    return {
        "epa_violation_flag": site["epa_violation_flag"],
        "hotspot_id": site["hotspot_id"],
        "tier": "bsi_certified" if certified else site["tier"],
        "bsi_certified": certified,
    }


def label_maker(label, labels):
    """The maker named in the product's label text, or in its verified source label's."""
    if not label:
        return None
    source = labels.get(label.get("source_ndc")) if label["source_traversal_status"] == "verified" else None
    return label["label_prose_maker"] or (source or {}).get("label_prose_maker")


def regional_routing(site):
    """In a studied region, or named in a filing as sending wastewater to a shared plant in one."""
    destination = site.get("wastewater_destination") or {}
    return bool(site["hotspot_id"] or destination.get("region_id") in ref.HOTSPOTS)


def evidence(sites, factories, verified_stages, finished, label, is_antibiotic=True):
    def facts(site):
        f = factories[site["fei"]]
        if site.get("prose_match_unconfirmed"):
            return {"company_slug": None, "epa_echo": None}  # Label text brings nothing from the site it names.
        if site.get("unconfirmed_address_match"):
            # An address match brings at most its company's reporting, and only where its tier says so.
            return {"company_slug": f["company_slug"] if site["tier"] != "undisclosed" else None, "epa_echo": None}
        if f.get("parent_disclosure_unconfirmed"):
            return dict(f, company_slug=None)
        return f

    records = [facts(s) for s in sites]
    api = any(s["api_mfr"] for s in sites)
    certified = is_antibiotic and any(s["bsi_certified"] for s in sites)
    channels = (
        [ref.COMPANIES[f["company_slug"]][4] if f["company_slug"] else None for f in records]
        if is_antibiotic
        else []
    )
    reported = is_antibiotic and any(f["company_slug"] in ref.QUANTIFIED for f in records)
    flagged = any(s["epa_violation_flag"] for s in sites)
    hot = is_antibiotic and any(s["hotspot_id"] for s in sites)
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
        "certificate_scope": certificate_scope(sites, verified_stages, finished, label)
        if is_antibiotic
        else "not_applicable",
        "company_reporting": (
            "documented"
            if channels and all(c == "public" for c in channels)
            else "partially_documented"
            if reported or {"partial_public", "benchmark_only"} & set(channels)
            else "unresolved"
        )
        if is_antibiotic
        else "not_applicable",
        "regulatory_record": "compliance_flag"
        if flagged
        else "documented"
        if records and all(f["epa_echo"] for f in records)
        else "unresolved",
        **({"has_conflicting_evidence": True} if conflict else {}),
    }
    return {
        "api_site_declared": api,
        "evidence_summary": summary,
        "evidence_flags": {k: v for k, v in flags.items() if v},
    }


# Read a missing key as false or null. Everything else is always present.
OPTIONAL = {
    "has_more_documented_option",
    "has_regulatory_order",
    "hotspot_linked",
    "api_site_declared",
    "options_overlap",
    "anda_leads",
    "brand_name",
    "medicaid_rx_2025",
    "medicaid_spend_2025",
}
OPTIONAL_SITE = {"api_mfr", "bsi_certified"}


def published(index):
    """The index as written: unset flags left out, since they would add over a megabyte."""

    def slim(record, optional):
        return {k: v for k, v in record.items() if k not in optional or (v is not None and v is not False)}

    return [dict(slim(d, OPTIONAL), factories=[slim(f, OPTIONAL_SITE) for f in d["factories"]]) for d in index]


def compact(x):
    return json.dumps(x, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()


def unconfirmed(site):
    """Tied to the product by an address or by label text, not by an establishment ID."""
    return bool(site.get("unconfirmed_address_match") or site.get("prose_match_unconfirmed"))


def search(
    products, links, factories, labels, build_date=None, fda_only=False, volume=None, applications=None, leads=None
):
    # Freeze the 21 complete v2 high-volume groups. A smaller serialization
    # should neither alter the procurement universe nor split reference groups.
    if not fda_only:
        with Path(__file__).with_name("volume_groups.csv").open() as file:
            volume_groups = {tuple(row.values()) for row in csv.DictReader(file)}
    as_of = (build_date or utc_today()).isoformat()
    volume = volume or {}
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
        prose = label_maker(label, labels)
        verified_stages = {}
        for fei, row in sorted(links.get(ndc, {}).items()):
            f = factories[fei]
            api = row["api_mfr"] == "TRUE"
            declared = spl.operations(spl.established(label), fei)
            cert = matching_certificate(d, f, api, declared, as_of)
            link = link_evidence(
                f, row, label, prose, cert_applies(d, cert, api, declared, as_of), d["is_antibiotic"]
            )
            if link["bsi_certified"]:
                verified_stages[fei] = cert["certified_stage"]
            sites.append(
                dict(
                    **{k: f[k] for k in ("fei", "name", "country", "city", "region")},
                    api_mfr=api,
                    **(
                        {"product_role_declaration": "api_only_declared"}
                        if api and not declared & spl.FDF
                        else {}
                    ),
                    **(
                        {"bsi_scope_detail": scope_detail(cert)}
                        if cert and not link.get("address_match_contradicted") and not link.get("prose_match_unconfirmed")
                        else {}
                    ),
                    **link,
                )
            )
        verified = [factories[s["fei"]] for s in sites if not unconfirmed(s)]
        record = dict(
            **d,
            factories=sites,
            **evidence(sites, factories, verified_stages, d["_finished"], label, d["is_antibiotic"]),
            spl_status=spl.status(label),
            site_link_status="linked" if sites else "unlinked_fda_listed",
            # Where another product under the same application is made. Never a link, a tier or an option.
            anda_leads=None if sites else (leads or {}).get(ndc),
            medicaid_rx_2025=volume.get(ndc, (None, None))[0],
            medicaid_spend_2025=volume.get(ndc, (None, None))[1],
            # No linked site means nothing is documented, so the tier is "undisclosed".
            best_tier=min((s["tier"] for s in sites), key=TIERS.index, default="undisclosed"),
            has_more_documented_option=False,
            has_regulatory_order=any(f.get("regulatory_orders") for f in verified),
            hotspot_linked=d["is_antibiotic"] and any(map(regional_routing, verified)),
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
    for group, block in sorted(by_class.items(), key=lambda item: (item[0] != "antibiotics", item[0])):
        priority[group] = len(block)
        # Equivalents sit together, which cuts the compressed download by 40%.
        records.extend(sorted(block, key=lambda d: (d["generic_name"], d["ob_group_id"] or "", d["ndc"])))
    alternatives(records, {fei for fei, f in factories.items() if f.get("regulatory_orders")})
    equivalence.mark_other_applicants(records, applications or {})
    equivalence.mark_shared_applications(records)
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


def add_label_links(
    products, labels, links, factories, supplied, registrations, epa, build_date, fda_only, expirations=None
):
    """Add every site declared as an API or finished-dose maker by the product's label, or by its source label.

    A repackager's label names the product it repackages. Where that source label is verified, its makers
    count too, tagged DAILYMED_SPL_SOURCE. A site needs a unique establishment DUNS in DECRS. Packing,
    labeling, testing, milling and sterilizing alone never add one. Historical rows keep their original linkage.
    """
    added = []
    for n, product in sorted(products.items()):
        if n not in labels:
            continue
        own = labels[n]["direct_declarations"]
        declarations = spl.established(labels[n])
        for fei in sorted({d["fei"] for d in declarations if d["fei"]}):
            if fei in links.get(n, {}) or fei not in registrations:
                continue
            ops = spl.operations(declarations, fei)
            if not fda_only and not ops & spl.MAKING:
                continue
            registration = registrations[fei]
            code = re.search(r"\(([A-Z]{3})\)$", registration[1])
            row = {
                "ndc": n,
                "fei": fei,
                "country": COUNTRIES.get(code[1]) if code else None,
                "api_mfr": "TRUE" if ops & spl.API else "FALSE",
                "linkage_method": "DAILYMED_SPL"
                if fda_only or spl.operations(own, fei) & spl.MAKING
                else source_method(labels[n]),
                "source_id": "dailymed_spl",
            }
            if fei not in factories:
                factories[fei] = factory(
                    row, registration, epa, build_date, fda_only, (expirations or {}).get(fei)
                )
            supplied[fei].add(n)
            links[n][fei] = row
            added.append(row)
    return added


def add_prose_links(
    products, labels, links, factories, supplied, registrations, epa, build_date, fda_only, expirations, manufacturing
):
    """Tie a product nothing else links to the one factory its label text names, as an unconfirmed lead.

    The registration must still be active and cover manufacture. prose_sites holds the reviewed rules.
    """
    added = []
    for n in sorted(products):
        site = (labels.get(n) or {}).get("prose_site_match")
        if not site or links.get(n):
            continue
        fei = site["fei"]
        registration = registrations.get(fei)
        if not registration or fei not in manufacturing:
            continue
        code = re.search(r"\(([A-Z]{3})\)$", registration[1])
        row = {
            "ndc": n,
            "fei": fei,
            "country": COUNTRIES.get(code[1]) if code else None,
            "api_mfr": "FALSE",
            "linkage_method": prose_sites.LINKAGE,
            "via_source_ndc": site["via_source_ndc"],
        }
        if fei not in factories:
            factories[fei] = factory(row, registration, epa, build_date, fda_only, expirations.get(fei))
        supplied[fei].add(n)
        links[n][fei] = row
        added.append(row)
    return added


LEAD_NOTE = "Same-application lead from another labeler's SPL declaration — not a direct NDC site link."
MULTI_SITE_NOTE = " The application names more than one finished-dose site, so this product's site is unknown."


def application_leads(products, labels, links, registrations):
    """Finished-dose sites that other labels under the same FDA application declare, for unlinked antibiotics.

    Labelers of one application usually share a source, but not always. In a test on labels that name their own
    maker, 9 of 589 single-site leads were wrong. So a lead stays apart from every link, count, tier and option.
    One is dropped where the product's own label text names a country none of the sites is in.
    """

    def number(product):
        return (product.get("anda") or product.get("nda") or "").replace("-", "")

    donors = defaultdict(lambda: defaultdict(set))
    for m, detail in labels.items():
        own = number(products.get(m, {}))
        for label in detail["label_sets"]:
            if own and label["application"] == own:
                for d in label["declarations"]:
                    if spl.FDF & set(d["operation_codes"]):
                        donors[own][d["fei"] if d["fei"] in registrations else f"DUNS {d['duns']}"].add(m)
    leads = {}
    for n, product in products.items():
        app = number(product)
        if not product["is_antibiotic"] or links.get(n) or not app:
            continue
        sites = {site: ndcs - {n} for site, ndcs in donors.get(app, {}).items() if ndcs - {n}}
        feis = sorted(site for site in sites if site in registrations)
        if not feis:
            continue
        prose = (labels.get(n) or {}).get("label_prose_maker") or {}
        stated = LABEL_COUNTRY.get(prose.get("country_mentioned"))
        found = {COUNTRIES.get(c[1]) for fei in feis if (c := re.search(r"\(([A-Z]{3})\)$", registrations[fei][1]))}
        if stated and stated not in found:
            continue
        leads[n] = {
            "application_number": re.sub(r"^([A-Z]+)", r"\1-", app),
            "feis": feis,
            "donor_ndcs": sorted(set().union(*sites.values())),
            "multi_site": len(sites) > 1,
            "evidence_method": "ANDA_HOLDER_SPL",
            "note": LEAD_NOTE + (MULTI_SITE_NOTE if len(sites) > 1 else ""),
        }
    return leads


def display_rows(epa):
    """Do not move an existing EPA match to another building under the same FEI."""
    def matched(fei, name, address):
        street, city, _, state_zip = src.address_parts(address)
        return reviewed_sites.pinned(reviewed_sites.EPA, fei, name, address) or (
            state_zip and epa.get(src.epa_key(name, street, city, *state_zip))
        )

    return src.registration_rows(matched)


def build_everyday(products, extra_rx, links, factories, labels, volume, index, totals, fda_only):
    """Build the lazy everyday.json records (remaining linked Rx + top Medicaid unlinked Rx up to 90%)."""
    if fda_only:
        return []
    indexed_ndcs = {d["ndc"] for d in index}
    chosen = []
    covered_rx = sum(d.get("medicaid_rx_2025") or 0 for d in index)
    for ndc, d in sorted(products.items()):
        if d["is_antibiotic"] or ndc in indexed_ndcs:
            continue
        chosen.append((ndc, d, True))
        covered_rx += volume.get(ndc, (0, 0))[0]

    total_all_rx = sum(rx for rx, _ in totals.values())
    target_rx = total_all_rx * UNLINKED_TARGET_SHARE
    if total_all_rx > 0 and covered_rx < target_rx and extra_rx:
        extra_vol = medicaid.join(extra_rx, totals)
        ranked = sorted(
            ((ndc, extra_vol[ndc][0]) for ndc in extra_rx if ndc in extra_vol and ndc not in indexed_ndcs),
            key=lambda item: (-item[1], item[0]),
        )
        added = 0
        for ndc, rx in ranked:
            if covered_rx >= target_rx or added >= UNLINKED_MAX:
                break
            chosen.append((ndc, extra_rx[ndc], False))
            covered_rx += rx
            added += 1
        for ndc, _ in ranked[:added]:
            volume[ndc] = extra_vol[ndc]

    records = []
    for ndc, d, is_linked in chosen:
        label = labels.get(ndc)
        prose = label_maker(label, labels)
        sites = []
        if is_linked:
            for fei, row in sorted(links.get(ndc, {}).items()):
                f = factories[fei]
                api = row["api_mfr"] == "TRUE"
                declared = spl.operations(spl.established(label), fei)
                link = link_evidence(f, row, label, prose, False, False)
                sites.append(
                    dict(
                        **{k: f[k] for k in ("fei", "name", "country", "city", "region")},
                        api_mfr=api,
                        **(
                            {"product_role_declaration": "api_only_declared"}
                            if api and not declared & spl.FDF
                            else {}
                        ),
                        **link,
                    )
                )
        verified = [factories[s["fei"]] for s in sites if not unconfirmed(s)]
        rec = {
            "ndc": d["ndc"],
            "generic_name": d["generic_name"],
            "brand_or_product_name": d["brand_or_product_name"],
            "brand_name": d["brand_name"],
            "labeler": d["labeler"],
            "dosage_form": d["dosage_form"],
            "route": d["route"],
            "strength": d["strength"],
            "category": d.get("category") or "other",
            "te_code": d["te_code"],
            "ob_group_id": d["ob_group_id"],
            **({"orange_book_discontinued": True} if d.get("orange_book_discontinued") else {}),
            "anda": d["anda"],
            **({"nda": d["nda"]} if d.get("nda") else {}),
            "factories": sites,
            **evidence(sites, factories, {}, d["_finished"], label, False),
            "spl_status": spl.status(label),
            "site_link_status": "linked" if sites else "unlinked_fda_listed",
            "medicaid_rx_2025": volume.get(ndc, (None, None))[0],
            "medicaid_spend_2025": volume.get(ndc, (None, None))[1],
            "best_tier": min((s["tier"] for s in sites), key=TIERS.index, default="undisclosed"),
            "has_regulatory_order": any(f.get("regulatory_orders") for f in verified),
        }
        records.append(rec)
    records.sort(key=lambda d: (d["generic_name"], d["ob_group_id"] or "", d["ndc"]))
    equivalence.mark_shared_applications(records)
    return records


def everyday_summary(index, everyday_records, factories, otc_counts, totals):
    """Combined US prescription accountability metrics across search_index.json and everyday.json."""
    combined = [*index, *everyday_records]
    total_all_rx = sum(rx for rx, _ in totals.values())

    def cat_of(d):
        return "antibiotics" if d.get("is_antibiotic") else (d.get("category") or "other")

    def empty_bucket(otc):
        return {
            "total": 0,
            "linked": 0,
            "unlinked": 0,
            "epa_or_eprtr": 0,
            "tri_2025": 0,
            "api_named": 0,
            "label_read": 0,
            "otc_excluded": otc,
        }

    buckets = {"all": empty_bucket(otc_counts.get("all", 0))}
    for cat in categories.ALL_CATEGORIES:
        buckets[cat] = empty_bucket(otc_counts.get(cat, 0))

    covered_feis = set()
    generics = set()
    medicaid_rx = 0
    medicaid_spend = 0
    non_ab_linked = 0
    non_ab_api_unknown = 0
    tri_products = 0

    for d in combined:
        cat = cat_of(d)
        generics.add(d["generic_name"])
        medicaid_rx += d.get("medicaid_rx_2025") or 0
        medicaid_spend += d.get("medicaid_spend_2025") or 0
        sites = d["factories"]
        is_linked = bool(sites) and d.get("site_link_status") != "unlinked_fda_listed"
        api_named = bool(
            d.get("api_site_declared") or (d.get("evidence_summary") or {}).get("api_identity") == "documented"
        )
        label_read = d.get("spl_status") != "not_fetched"
        verified = [factories[s["fei"]] for s in sites if not unconfirmed(s) and s["fei"] in factories]
        has_env = any(f.get("epa_echo") or f.get("eprtr_archive") or f.get("tri_2025") for f in verified)
        has_tri = any(f.get("tri_2025") for f in verified)
        if has_tri:
            tri_products += 1
        if is_linked:
            for s in sites:
                covered_feis.add(s["fei"])
            if not d.get("is_antibiotic"):
                non_ab_linked += 1
                if not api_named:
                    non_ab_api_unknown += 1
        for key in ("all", cat):
            b = buckets[key]
            b["total"] += 1
            if is_linked:
                b["linked"] += 1
                if has_env:
                    b["epa_or_eprtr"] += 1
                if has_tri:
                    b["tri_2025"] += 1
                if api_named:
                    b["api_named"] += 1
            else:
                b["unlinked"] += 1
            if label_read:
                b["label_read"] += 1

    all_b = buckets["all"]
    linked_api_unknown = all_b["linked"] - all_b["api_named"]
    return {
        "total_products": all_b["total"],
        "linked_products": all_b["linked"],
        "unlinked_products": all_b["unlinked"],
        "distinct_generics": len(generics),
        "factories_covered": len(covered_feis),
        "total_factories": len(factories),
        "medicaid_rx_total": medicaid_rx,
        "medicaid_rx_all_us_total": total_all_rx,
        "medicaid_rx_share_pct": round(100.0 * medicaid_rx / total_all_rx, 1) if total_all_rx else 0.0,
        "medicaid_spend_usd": medicaid_spend,
        "linked_api_unknown_count": linked_api_unknown,
        "linked_api_unknown_pct": round(100.0 * linked_api_unknown / all_b["linked"], 1) if all_b["linked"] else 0.0,
        "non_antibiotic_linked_count": non_ab_linked,
        "non_antibiotic_api_unknown_count": non_ab_api_unknown,
        "non_antibiotic_api_unknown_pct": (
            round(100.0 * non_ab_api_unknown / non_ab_linked, 1) if non_ab_linked else 0.0
        ),
        "otc_excluded_count": otc_counts.get("all", 0),
        "tri_2025_factories": sum(bool(f.get("tri_2025")) for f in factories.values()),
        "tri_2025_products": tri_products,
        "categories": buckets,
    }


def assemble(refresh=False, *, fda_only=False, build_date=None, spl_seconds=240):
    build_date = build_date or utc_today()
    rows = [] if fda_only else src.historical_links()
    # Count the input before dropping reassigned NDCs or adding any label-derived links.
    raw_ndcs = len({row["ndc"] for row in rows})
    raw_coverage = f"{len(rows):,} source rows across {raw_ndcs:,} NDCs. Duplicate FEI pairs consolidated."
    echo = json.loads((src.CACHE / "echo.json").read_bytes())
    epa = src.echo_index(echo)
    selected = display_rows(epa)
    registrations, expirations = src.registrations(selected), src.registration_expirations(selected)
    applications, links, supplied = defaultdict(set), defaultdict(dict), defaultdict(set)
    factories = {}
    for r in rows:
        ndc, fei = r["ndc"], r["fei"]
        if fei not in factories:
            factories[fei] = factory(r, registrations.get(fei), epa, build_date, expires=expirations.get(fei))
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
    products, exact, reused, extra_rx, otc_counts = directory(
        None if fda_only else applications, build_date, include_everyday=True
    )
    for n in reused:
        for fei in links.pop(n):
            supplied[fei].discard(n)
    rows = [r for r in rows if r["ndc"] not in reused]
    totals, cms = medicaid.load(refresh)
    volume = medicaid.join(products, totals)
    sample = None if fda_only else dict(SAMPLE)
    labels, spl_coverage = spl.collect(products, links, factories, sample, refresh, spl_seconds, volume)
    rows.extend(
        add_label_links(
            products, labels, links, factories, supplied, registrations, epa, build_date, fda_only, expirations
        )
    )
    rows.extend(
        add_prose_links(
            products, labels, links, factories, supplied, registrations, epa, build_date, fda_only, expirations,
            src.manufacturing_sites(),
        )
    )
    tri.attach(factories)
    leads = application_leads(products, labels, links, registrations)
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
    index, groups, classes = search(
        products,
        links,
        factories,
        labels,
        build_date,
        fda_only,
        volume,
        equivalence.applicants(src.orange_rows()),
        leads,
    )
    everyday_records = build_everyday(
        products, extra_rx, links, factories, labels, volume, index, totals, fda_only
    )
    everyday_stats = everyday_summary(index, everyday_records, factories, otc_counts, totals)
    print(len(index), len(everyday_records), len(compact(published(index))), groups, flush=True)
    return (
        rows,
        links,
        factories,
        supplied,
        products,
        exact,
        antibiotics,
        index,
        everyday_records,
        everyday_stats,
        groups,
        len(echo),
        classes,
        labels,
        spl_coverage,
        cms,
        raw_coverage,
    )


# A mid-size hospital's antimicrobials, injectables first. Real NDCs, illustrative annual volumes only.
# The build fails if the selection becomes stale.
SAMPLE = [
    ("63323-284", 14200),  # vancomycin 1 g
    ("25021-151", 5200),
    ("35369-0501", 11800),  # piperacillin and tazobactam 4.5 g
    ("60505-6159", 16400),
    ("0409-9735", 7900),  # cefepime 2 g
    ("72485-412", 6100),  # meropenem 1 g
    ("72572-416", 2400),
    ("67184-1007", 18500),  # ceftriaxone 1 g
    ("0409-7333", 9600),
    ("0264-3153", 3100),
    ("72572-055", 21300),  # cefazolin 1 g
    ("43598-413", 1900),  # daptomycin 500 mg
    ("43598-901", 1300),  # ertapenem 1 g
    ("55150-117", 4700),  # ampicillin and sulbactam 3 g
    ("0409-1207", 1600),  # gentamicin 40 mg/mL
    ("44567-750", 8800),  # metronidazole 500 mg/100 mL
    ("0781-1852", 9500),  # oral from here on
    ("0781-2613", 12800),
    ("50090-1648", 5300),
    ("65862-420", 6900),
    ("67877-219", 7600),
    ("68462-144", 2700),
    ("0143-9803", 6100),
    ("0115-1645", 1850),
    ("0093-3160", 2100),
]


def build(refresh=False, *, fda_only=False, out=OUT, spl_seconds=240, build_date=None):
    build_date = build_date or utc_today()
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
        everyday_records,
        everyday_stats,
        groups,
        epa_size,
        classes,
        labels,
        spl_coverage,
        cms,
        raw_coverage,
    ) = assemble(refresh, fda_only=fda_only, build_date=build_date, spl_seconds=spl_seconds)
    if fda_only:
        who, co, hot, comm, pn = [], [], [], [], []
    else:
        who = src.csv_rows("who.csv")
        if not who or not who[0].get("WHO Reference Number"):
            raise ValueError("Invalid WHO FPP export")
        co = summaries.companies(factories, supplied, ab, index, who)
        # A region counts only products tied to its sites by ID.
        verified = {
            fei: {
                n
                for n in ndcs
                if links[n][fei]["linkage_method"] not in {"ADDRESS_MATCH", prose_sites.LINKAGE}
                or confirmed_by(labels.get(n), fei)
            }
            for fei, ndcs in supplied.items()
        }
        hot = summaries.hotspots(factories, verified, ab)
        comm = communities.build(factories, verified, ab)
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
        "everyday_indexed_drugs": len(everyday_records),
        "total_searchable_drugs": len(index) + len(everyday_records),
        "tri_2025_factories": everyday_stats["tri_2025_factories"],
        "factories_with_searchable_drugs": everyday_stats["factories_covered"],
        "orange_book_codes": sum(bool(d["te_code"]) for d in drugs.values()),
        "indexed_discontinued": sum(bool(d.get("orange_book_discontinued")) for d in index),
        "indexed_bsi_links": sum(s["bsi_certified"] for d in index for s in d["factories"]),
        "indexed_te_codes": sum(bool(d["te_code"]) for d in index),
        "indexed_with_alternative": sum(d["has_more_documented_option"] for d in index),
        "indexed_ob_groups": len({d["ob_group_id"] for d in index} - {None}),
        "unconfirmed_address_links": sum(bool(s.get("unconfirmed_address_match")) for d in index for s in d["factories"]),
        "source_label_links": sum(r["linkage_method"].startswith("DAILYMED_SPL_SOURCE") for r in rows),
        "source_label_links_2hop": sum(r["linkage_method"] == "DAILYMED_SPL_SOURCE_2HOP" for r in rows),
        "unconfirmed_prose_links": sum(r["linkage_method"] == prose_sites.LINKAGE for r in rows),
        "registered_factories": sum(f["registration_active"] for f in fs),
        "unlinked_antibiotics": sum(d["site_link_status"] != "linked" for d in index),
        # Of the unlinked, those another label under the same application points somewhere, and the rest.
        "unlinked_with_application_lead": sum(bool(d["anda_leads"]) for d in index),
        "unlinked_without_lead": sum(d["site_link_status"] != "linked" and not d["anda_leads"] for d in index),
        "epa_reviewed_match_factories": sum(
            bool(f["epa_echo"]) and f["epa_echo"]["linkage_method"] == "EPA_REVIEWED_ADDRESS_MATCH" for f in fs
        ),
        "eprtr_archive_factories": sum("eprtr_archive" in f for f in fs),
        "wastewater_destination_factories": sum("wastewater_destination" in f for f in fs),
        "parent_disclosure_unconfirmed_factories": sum(bool(f.get("parent_disclosure_unconfirmed")) for f in fs),
        "companies": len(co),
        "factories_with_regulatory_orders": sum(bool(f.get("regulatory_orders")) for f in fs),
        "communities_count": len(comm),
        "communities_with_factories": sum(bool(c["feis"]) for c in comm),
        # State permit records are left out: a registered site there is not evidence about a community.
        "community_linked_factories": len(
            {fei for c in comm if c["evidence_kind"] != "regulatory_records" for fei in c["feis"]}
        ),
    }
    coverage = {
        "ndc.csv": raw_coverage,
        "ndc.zip": f"{exact:,} NDC hits, {len(drugs):,} retained after identity and application checks. {len(index):,} searchable.",
        "decrs.zip": f"{counts['decrs_matched_factories']} current registrations matched by FEI. Missing addresses remain unknown.",
        "orange.zip": f"{counts['orange_book_codes']:,} products with one unambiguous marketed code at the same application and strength.",
        "who.csv": f"{len(who)} finished-product entries including alternative listings. Applicant counts only. No site IDs in this export.",
        "echo.json": (
            f"{epa_size:,} unique EPA registry IDs across NAICS {' and '.join(src.ECHO_NAICS)} screened "
            "by exact normalized firm, street, city, state and ZIP, plus "
            f"{counts['epa_reviewed_match_factories']} matched by hand through a permit record that names the FDA firm. Facility flags require formal action, "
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
                "coverage": f"{spl_coverage['set_ids_fetched']:,} SETIDs. {label_links:,} additional NDC–FEI links where the label, or a repackager's verified source label, declares API or finished-dose manufacture and DECRS gives one FEI for the DUNS.",
            }
        )
    if cms:
        sources.append(dict(cms, coverage=medicaid.SCOPE_NOTE))
    sources.append(tri.source_entry())
    if not fda_only:
        sources.extend([*summaries.reviewed_sources(hot), indian_orders.source(), *reviewed_sites.sources()])
        known = {s["id"] for s in sources}
        sources.extend(s for s in communities.sources() if s["id"] not in known)
    snapshot = geocode.read(geocode.SNAPSHOT)
    geo_summary = geocode.summarize(factories, snapshot, fda_only)
    sources.extend(geocode.attribution(snapshot, fda_only))
    meta = {
        "geo_summary": geo_summary,
        "generated_at": build_date.isoformat() + "T00:00:00Z",
        "build_mode": "fda_only" if fda_only else "full",
        "spl_coverage": spl_coverage,
        "search_index_source": src.provenance("ndc.zip", "PRODUCT_NDC"),
        "data_licensing": {
            "fda_epa": "US government data (FDA, DailyMed, EPA, Census, CMS) generally in the public domain. Third-party label content may have separate rights.",
            "epa_tri": datapackage.THIRD_PARTY_TERMS["epa_tri"],
        },
        "counts": counts,
        "everyday_summary": None if fda_only else everyday_stats,
        "sources": sources,
        "index_groups": groups,
        "pharm_classes": classes,
        "clinical_notice": "Consult a clinician or pharmacist before switching or stopping medication. Check route, release and FDA equivalence.",
        "sample_note": "Annual units are illustrative. NDCs and product names are from the index.",
    }
    if fda_only:
        meta["supply_note"] = (
            "Active finished prescription products with an FDA antibacterial, antimicrobial or antimycobacterial "
            "class. Products without a resolved DailyMed establishment have no linked site. "
            "Coverage depends on available label snapshots."
        )
    else:
        meta["data_licensing"].update(datapackage.THIRD_PARTY_TERMS)
        meta.update({
            # Its disclosure shares need the certificates and company reports only this build loads.
            "medicaid_summary": medicaid.summary(index, cms),
            "application_counts": quality.applications(index),
            "quality_metrics": quality.metrics(index, factories, labels, src.orange_rows()),
            "benchmark_2026_context": ref.BENCHMARK_CONTEXT,
            "supply_note": "An empty list of more-documented options does not establish sole sourcing. Verify availability, shortages and continuity of supply before procurement changes (WHO §6).",
            "global_context_note": ref.GLOBAL_CONTEXT_NOTE,
            "global_context_studies": [
                dict(study, **reviewed(study["citation"], study["url"], "GLOBAL_CONTEXT"))
                for study in ref.GLOBAL_CONTEXT_STUDIES
            ],
            "company_report_review": summaries.company_report_review(),
            "bsi_certificate_review": summaries.bsi_certificate_review(factories),
            "bsi_coverage": "Only verified public certificates matched to FDA FEIs are included at site level. "
            "This is a small reviewed set, not an exhaustive global audit of pharmaceutical plants or a copy of BSI's directory. "
            "A drug link requires a matching ingredient scope and location. " + ref.BSI_NOTICE,
            "address_match_note": "ProPublica matched some products to a site by address alone. Unless the current FDA label "
            "names the site by its establishment ID, the link is marked unconfirmed. It never sets an EPA or regional flag "
            "and never makes a product a more-documented option.",
            "prose_match_note": "Some labels declare no establishment ID but print a maker and place that match exactly one "
            "FDA-registered factory. Those links are marked prose_match_unconfirmed. They never set an EPA or regional flag, a "
            "company or certificate tier, or a regulatory order, and never make a product a more-documented option.",
            "anda_leads_note": "For products with no linked site, anda_leads lists where another product under the same FDA "
            "application is made. It is not where this product is made, and it counts in no factory, company or tier total. In a "
            "test on labels that name their own maker, 9 of 589 single-site leads were wrong.",
            "eprtr_note": reviewed_sites.EPRTR_CAVEAT + " An empty list means nothing was reported above the register's "
            "thresholds. It is not a zero.",
        })
    everyday_payload = everyday.encode(everyday_records, factories)
    everyday_bytes = compact(everyday_payload)
    if len(everyday_bytes) > EVERYDAY_BUDGET or len(gzip.compress(everyday_bytes)) > EVERYDAY_GZIP_BUDGET:
        raise ValueError(
            f"everyday.json exceeds browser budget: raw={len(everyday_bytes):,}, gz={len(gzip.compress(everyday_bytes)):,}"
        )
    results = {
        "meta": meta,
        "spl_evidence": spl.browser_records(labels),
        "factories": factories,
        "companies": co,
        "hotspots": hot,
        "communities": comm,
        "search_index": published(index),
        "everyday": everyday_payload,
        "pnec_table": pn,
    }
    by_ndc = {d["ndc"]: d for d in index}
    sample = [(d["ndc"], 100) for d in index if d["strength"]][:25] if fda_only else SAMPLE
    if not ab.issubset(by_ndc) or len(compact(results["search_index"])) > BUDGET or not all(n in by_ndc for n, _ in sample):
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
    parser.add_argument("--fda-only", action="store_true", help="Use only US government inputs (FDA, DailyMed, EPA and CMS)")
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
