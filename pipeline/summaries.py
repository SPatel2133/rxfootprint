"""Company, region and source descriptions built from the reviewed references."""

from collections import Counter

if __package__:
    from . import bsi
    from . import reference_data as ref
    from . import sources as src
else:
    import bsi
    import reference_data as ref
    import sources as src

AMR = "Access to Medicine Foundation AMR Benchmark"
PNEC = "AMR Industry Alliance Table 1"
REGIONAL = "Regional evidence only. These findings cannot be attributed to a particular factory."


def reviewed(name, url, method):
    return {"source_name": name, "source_url": url, "retrieved_at": ref.REVIEWED, "linkage_method": method}


def company_presence(slug, name):
    """What a search of BSI's directory shows for a company. Never evidence for a site or product."""
    query, count, countries = bsi.COMPANY_SEARCH.get(slug, (name, 0, ()))
    certificates = [
        c
        for site in ref.BSI_SITES.values()
        for c in site[3]
        if ref.company(c.get("certificate_holder") or site[1]) == slug
    ]
    unconfirmed = sum(bool(c.get("address_ambiguity_note")) for c in certificates)
    if count:
        note = (
            f"On {bsi.REVIEWED}, BSI's public directory listed {count} current certificate{'s'[: count > 1]} for {name} or "
            f"its subsidiaries, covering sites in {', '.join(countries)}. "
            f"{len(certificates) - unconfirmed} matched to a US-linked site by exact name and address. "
            + (f"{unconfirmed} at a US-linked address where the match is not fully confirmed. " if unconfirmed else "")
            + "This is company-level evidence and certifies no product by itself."
        )
    else:
        note = (
            f"No current certificate for {name} was found in BSI's public directory on {bsi.REVIEWED}. "
            "Certificates held under an unrelated company name would not be recognized."
        )
    return {
        "bsi_company_has_certified_sites": bool(count),
        "bsi_company_certificate_count": count,
        "bsi_company_sites_note": note,
        "bsi_company_source": bsi_directory_source("COMPANY_NAME", query),
    }


def bsi_directory_source(method, company=None):
    return {
        "source_name": "BSI product directory",
        "source_url": bsi.results_url(company),
        "retrieved_at": bsi.REVIEWED,
        "linkage_method": method,
    }


def companies(factories, supplied, ab, index, who):
    products = {d["ndc"]: d for d in index}
    matches = {(d["ndc"], s["fei"]) for d in index for s in d["factories"] if s["bsi_certified"]}
    result = []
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
                # Sites with a current FDA registration, and sites known only from historical links.
                registered_factories=sum(s["registration_active"] for s in sites),
                unregistered_factories=sum(not s["registration_active"] for s in sites),
                bsi_certified_factories=certified,
                hotspot_factories=sum(bool(s["hotspot_id"]) for s in sites),
                epa_flagged_factories=sum(s["epa_violation_flag"] for s in sites),
                **company_presence(slug, name),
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
                public_quantitative_reporting=slug in ref.QUANTIFIED,
                public_disclosure_note=note,
                amr_benchmark_summary=note,
                amr_benchmark_url=url,
                antibiotic_factory_links=len(antibiotic_links),
                bsi_certified_antibiotic_links=covered,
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
    return sorted(result, key=lambda x: (-x["antibiotic_ndcs"], x["slug"]))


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
            (f"{sum(len(site[3]) for site in ref.BSI_SITES.values())} reviewed certificates at {len(ref.BSI_SITES)} sites that "
            "match an FDA registration by name and address. The directory itself is linked, not redistributed."),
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


def bsi_certificate_review(factories):
    """The reviewed certificates: matched to an FEI, or checked and rejected."""
    matched = {c["number"]: fei for fei, site in ref.BSI_SITES.items() for c in site[3]}
    return {
        "certificates_matched_to_fei": len(matched),
        "certificates_on_linked_sites": sum(fei in factories for fei in matched.values()),
        "certificates_reviewed_not_matched": sum(len(row["licenses"]) for row in ref.BSI_NOT_MATCHED),
        "reviewed_not_matched": ref.BSI_NOT_MATCHED,
        "note": "Only sites linked to US products were reviewed. Search BSI's directory for any other certificate.",
        **bsi_directory_source("BSI_SITE_ADDRESS"),
    }
