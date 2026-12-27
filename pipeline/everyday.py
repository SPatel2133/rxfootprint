"""Compact columnar encoder for web/public/data/everyday.json."""

SITE_FIELDS = ("name", "country", "city", "region")

COLUMNS = (
    "ndc",
    "generic_name",
    "brand_or_product_name",
    "brand_name",
    "labeler",
    "dosage_form",
    "route",
    "strength",
    "category",
    "te_code",
    "ob_group_id",
    "orange_book_discontinued",
    "anda",
    "nda",
    "best_tier",
    "spl_status",
    "site_link_status",
    "api_site_declared",
    "has_regulatory_order",
    "medicaid_rx_2025",
    "medicaid_spend_2025",
    "shared_anda_labeler_count",
    "evidence_summary",
    "evidence_flags",
    "factories",
)

# Fields whose false/null values are omitted per row to mirror published().
OMIT_FALSE_OR_NULL = {
    "orange_book_discontinued",
    "nda",
    "brand_name",
    "api_site_declared",
    "has_regulatory_order",
    "medicaid_rx_2025",
    "medicaid_spend_2025",
}


def _json_key(value):
    import json

    return json.dumps(value, separators=(",", ":"), ensure_ascii=False, sort_keys=True)


def encode(records, factories):
    """Encode non-antibiotic everyday drug records into a lossless compact columnar payload.

    Every factory link strips (name, country, city, region) because those live on factories.json
    and are rehydrated by the browser decoder using fei.
    """
    import json

    if not records:
        return {"version": 1, "n": 0, "fei": [], "links": [], "sites": [], "cols": {}}

    fei_index = {}
    fei_list = []
    link_index = {}
    link_list = []
    site_list_index = {}
    site_lists = []
    factory_col = []

    for record in records:
        encoded_links = []
        for link in record.get("factories", ()):
            fei = link["fei"]
            site = factories.get(fei)
            if site is not None:
                for k in SITE_FIELDS:
                    if site.get(k) != link.get(k):
                        raise ValueError(f"Factory field mismatch for FEI {fei} field {k}")
            if fei not in fei_index:
                fei_index[fei] = len(fei_list)
                fei_list.append(fei)
            rest = {
                k: v
                for k, v in link.items()
                if k != "fei" and k not in SITE_FIELDS and not (k in ("api_mfr", "bsi_certified") and not v)
            }
            rk = _json_key(rest)
            if rk not in link_index:
                link_index[rk] = len(link_list)
                link_list.append(rest)
            encoded_links.append(fei_index[fei])
            encoded_links.append(link_index[rk])
        sk = _json_key(encoded_links)
        if sk not in site_list_index:
            site_list_index[sk] = len(site_lists)
            site_lists.append(encoded_links)
        factory_col.append(site_list_index[sk])

    cols = {}
    n = len(records)
    for col in COLUMNS:
        if col == "factories":
            cols[col] = {"t": "f", "v": factory_col}
            continue
        present = [col in r and not (col in OMIT_FALSE_OR_NULL and (r[col] is None or r[col] is False)) for r in records]
        raw_vals = [r[col] if p else None for r, p in zip(records, present)]
        if not any(present):
            continue
        keys = [_json_key(v) if p else None for v, p in zip(raw_vals, present)]
        distinct = list(dict.fromkeys(k for k in keys if k is not None))
        if len(distinct) < max(1, int(0.6 * n)):
            dmap = {k: i for i, k in enumerate(distinct)}
            cols[col] = {
                "t": "d",
                "k": [json.loads(k) for k in distinct],
                "v": [-1 if k is None else dmap[k] for k in keys],
            }
        else:
            missing = [i for i, p in enumerate(present) if not p]
            entry = {"t": "r", "v": raw_vals}
            if missing:
                entry["m"] = missing
            cols[col] = entry

    return {
        "version": 1,
        "n": n,
        "fei": fei_list,
        "links": link_list,
        "sites": site_lists,
        "cols": cols,
    }


def decode(payload, factories):
    """Inverse of encode() for tests, fuzzing, and offline verification."""
    if payload["n"] == 0:
        return []
    cols = payload["cols"]
    fei_list = payload["fei"]
    link_list = payload["links"]
    site_lists = payload["sites"]
    n = payload["n"]
    decoded_sites = []
    for flat in site_lists:
        row = []
        for i in range(0, len(flat), 2):
            fei = fei_list[flat[i]]
            site = factories[fei]
            item = {"fei": fei}
            for k in SITE_FIELDS:
                item[k] = site[k]
            item.update(link_list[flat[i + 1]])
            row.append(item)
        decoded_sites.append(row)

    rows = [{} for _ in range(n)]
    for col, spec in cols.items():
        t = spec["t"]
        vals = spec["v"]
        if t == "f":
            for i in range(n):
                rows[i][col] = [dict(link) for link in decoded_sites[vals[i]]]
        elif t == "d":
            dict_vals = spec["k"]
            for i in range(n):
                idx = vals[i]
                if idx >= 0:
                    rows[i][col] = dict_vals[idx]
        elif t == "r":
            missing = set(spec.get("m", ()))
            for i in range(n):
                if i not in missing:
                    rows[i][col] = vals[i]
    for row in rows:
        row["is_antibiotic"] = False
        row["pnec_ng_l"] = None
        row["ingredient_pnecs"] = []
        row["more_documented_alternatives"] = []
        row["has_more_documented_option"] = False
    return rows
