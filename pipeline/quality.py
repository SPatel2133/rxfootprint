"""Self-checks published with each build. They compare sources and replay raw FDA rows."""

if __package__:
    from . import equivalence, spl
else:
    import equivalence
    import spl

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
        # A historical link that a label later confirmed still counts as historical.
        methods_by_site = {f["fei"]: f.get("historical_linkage_method", f["linkage_method"]) for f in d["factories"]}
        historical = {fei: m for fei, m in methods_by_site.items() if m in {"ADDRESS_MATCH", "SPL_DUNS_FEI"}}
        label = labels.get(d["ndc"])
        declared = {x["fei"] for x in spl.established(label) if x["fei"] and spl.MAKING & set(x["operation_codes"])}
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
        if applications.get(d["ob_group_id"], set()) - {equivalence.application(d)}
    ]


def share(part, whole, digits=1):
    return round(100 * part / whole, digits) if whole else None


def applications(index):
    """Antibiotic counts by FDA application. Repackagers list one application many times over."""
    ab = [d for d in index if d["is_antibiotic"]]
    by_application = {}
    for d in ab:
        if app := equivalence.application(d):
            by_application.setdefault(app, []).append(d)
    repackaged = [d for d in ab if d["spl_status"] in {"repack_only", "source_linked"}]
    known = sum(
        any(d["evidence_summary"]["api_identity"] == "documented" for d in group) for group in by_application.values()
    )
    named = sum(d["evidence_summary"]["api_identity"] == "documented" for d in ab)
    unlinked = sum(all(d["site_link_status"] != "linked" for d in group) for group in by_application.values())
    total = len(by_application)
    return {
        "total_antibiotic_applications": total,
        "nda_count": sum(app.startswith("NDA") for app in by_application),
        "anda_count": sum(app.startswith("ANDA") for app in by_application),
        "unlinked_application_ndcs": sum(not equivalence.application(d) for d in ab),
        "applications_without_linked_site": unlinked,
        "repackager_ndc_count": len(repackaged),
        "repackager_medicaid_rx_share_pct": share(
            sum(d["medicaid_rx_2025"] or 0 for d in repackaged), sum(d["medicaid_rx_2025"] or 0 for d in ab), 2
        ),
        "api_missing_by_application_pct": share(total - known, total),
        "api_missing_by_ndc_pct": share(len(ab) - named, len(ab)),
        "basis": "Antibiotics in this index. unlinked_application_ndcs counts products whose FDA listing gives no NDA "
        "or ANDA number. Repackagers are products whose label declares only repacking or relabeling, or names no maker but a verified source product. An API maker is "
        "missing when no label under the application names one.",
    }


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
