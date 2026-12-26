"""Company, region and source descriptions built from the reviewed references."""

from collections import Counter
from datetime import datetime, timezone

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
    build_date = build_date or datetime.now(timezone.utc).date()  # noqa: UP017 (Python 3.9)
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
                **(
                    {"internal_audit_note": ref.INTERNAL_AUDIT_NOTES[slug]}
                    if slug in ref.INTERNAL_AUDIT_NOTES
                    else {}
                ),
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
