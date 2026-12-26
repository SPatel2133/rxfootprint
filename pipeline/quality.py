"""Self-checks published with each build. They compare sources and replay raw FDA rows."""

if __package__:
    from . import equivalence, spl
else:
    import equivalence
    import spl

MAKING = spl.API | spl.FDF


def site_agreement(index, labels):
    """Antibiotics whose historical links and current label each name a making site by FEI.

    A repackager's label counts through its verified source label, as it does everywhere else.
    Agreement means at least one site in common. The two are not independent for links that were
    themselves derived from older labels (SPL_DUNS_FEI), so those are counted apart from address matches.
    """
    checked = agreed = complete = 0
    kinds = {"own_label": [0, 0], "source_label": [0, 0]}
    methods = {}
    disagreements = []
    for d in index:
        historical = {f["fei"]: f["linkage_method"] for f in d["factories"] if f["linkage_method"] != "DAILYMED_SPL"}
        label = labels.get(d["ndc"])
        declared = {x["fei"] for x in spl.established(label) if x["fei"] and MAKING & set(x["operation_codes"])}
        if not d["is_antibiotic"] or not historical or not declared:
            continue
        checked += 1
        common = historical.keys() & declared
        agreed += bool(common)
        complete += historical.keys() <= declared
        kind = kinds["own_label" if label["direct_declarations"] and spl.status(label) == "direct_declared" else "source_label"]
        kind[0] += bool(common)
        kind[1] += 1
        method = "address" if "ADDRESS_MATCH" in historical.values() else "label_duns"
        methods.setdefault(method, [0, 0])
        methods[method][0] += bool(common)
        methods[method][1] += 1
        if not common:
            disagreements.append(d["ndc"])
    return {
        "checked": checked,
        "agreed": agreed,
        "every_historical_site_declared": complete,
        "by_method": {k: {"agreed": a, "checked": n} for k, (a, n) in sorted(methods.items())},
        "by_label": {k: {"agreed": a, "checked": n} for k, (a, n) in kinds.items()},
        "disagreements": disagreements,
    }


def false_only_products(index, orange):
    """Products shown as the only one while the raw Orange Book lists another marketed application."""
    applications = equivalence.applicants(orange)
    return [
        d["ndc"]
        for d in equivalence.only_products(index)
        if applications.get(d["ob_group_id"], set()) - {d["anda"] or d.get("nda")}
    ]


def metrics(index, factories, labels, orange):
    agreement = site_agreement(index, labels)
    checked, agreed = agreement["checked"], agreement["agreed"]
    return {
        "cross_source_site_agreement_pct": round(100 * agreed / checked, 1) if checked else None,
        "cross_source_checked": checked,
        "cross_source_agreed": agreed,
        "cross_source_note": "Antibiotics with a historical link and a current label that each name a making site. "
        "Agreement means at least one site in common. Some historical links were themselves derived from older labels.",
        "ob_false_only_product_count": len(false_only_products(index, orange)),
        "indian_orders_factories": sum(bool(f.get("regulatory_orders")) for f in factories.values()),
        "unlinked_fda_antibiotics": sum(
            d["is_antibiotic"] and d["site_link_status"] == "unlinked_fda_listed" for d in index
        ),
    }
