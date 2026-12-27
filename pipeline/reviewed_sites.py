"""Hand-reviewed records tied to one FDA registration: EPA matches, the E-PRTR archive and wastewater routing.

Every record is pinned to the registered name and address it was reviewed against, checked 2026-12-26.
If FDA's registration changes, the record disappears until someone reviews it again.
"""

import json
from pathlib import Path

if __package__:
    from . import sources as src
else:
    import sources as src

REVIEWED = "2026-12-26"


def load(name):
    rows = json.loads(Path(__file__).with_name(name).read_text(encoding="utf-8"))
    table = {row["fei"]: row for row in rows}
    if len(table) != len(rows):
        raise ValueError(f"Duplicate FEI in {name}")
    return table


def pinned(table, fei, name, address):
    row = table.get(fei)
    return row if row and (row["fda_name"], row["fda_address"]) == (name, address) else None


# --- EPA ECHO ---------------------------------------------------------------
#
# sources.echo_match() needs EPA's display name to equal FDA's. EPA often shows a prior occupant or parent
# instead, while a permit record under the same registry ID names the FDA firm at the FDA address. Those
# records were read one by one. The registry ID is fixed here and the metrics still come from ECHO.
# Not listed: Lannett in Seymour (1819171). Its exact-name entry is an empty stub, and the permits at that
# address name other firms, so a match would show a clean-looking record.
EPA = load("epa_reviewed_matches.json")


def epa(fei, name, address, echo):
    """A site's reviewed EPA record, or None. `echo` is sources.echo_index()."""
    row = pinned(EPA, fei, name, address)
    if not row:
        return None
    current = echo.get(row["registry_id"])
    # Five registry IDs sit outside the two industry codes in the ECHO download, so they keep their reviewed figures.
    facility = current or dict(dict.fromkeys(src.ECHO_COLUMNS), RegistryID=row["registry_id"], **row.get("snapshot", {}))
    if not facility["FacName"]:
        return None  # The registry ID left the download and no reviewed figures exist.
    record = src.echo_record(facility, "EPA_REVIEWED_ADDRESS_MATCH", "reviewed_program_record")
    if not current:
        record["retrieved_at"] = REVIEWED
    return dict(record, verifying_record=row["verifying_record"], epa_caveat_note=row["caveat_note"])


# --- E-PRTR archive ---------------------------------------------------------

EPRTR = load("eprtr_archive.json")
EPRTR_NAME = "EEA E-PRTR archive (Industrial Reporting v4, 2007–2019)"
EPRTR_SOURCE = "EEA E-PRTR v4 archive (historical, 2007–2019; live EEA portal returned HTTP 503 on 2026-12-26)"
EPRTR_ARCHIVE_URL = (
    "https://web.archive.org/web/20241107235200/https://www.eea.europa.eu/data-and-maps/data/"
    "industrial-reporting-under-the-industrial-3/user-friendly-tables-in-excel-1/"
    "industrial-reporting-db-excel-extracts/download"
)
EPRTR_CAVEAT = (
    "Historical archive (2007–2019). Tracks general industrial pollutants only; no antibiotic APIs are reported in E-PRTR."
)


def eprtr(fei, name, address):
    """What the EU register's archive held for a site. Never a tier, a flag or a sign of current releases."""
    row = pinned(EPRTR, fei, name, address)
    if not row:
        return {}
    return {
        "eprtr_archive": {
            "source": EPRTR_SOURCE,
            **{k: v for k, v in row.items() if k not in {"fei", "fda_name", "fda_address", "site_note", "lat", "lng"}},
            "antibiotic_apis_reported": False,
            "archive_url": EPRTR_ARCHIVE_URL,
            "caveat": EPRTR_CAVEAT,
            "site_note": row["site_note"],
            "linkage_method": "EPRTR_REVIEWED_ADDRESS_MATCH",
            "retrieved_at": REVIEWED,
        }
    }


# --- Wastewater destinations ------------------------------------------------
#
# Where a government-hosted document names the site and the plant that takes its wastewater. Location alone
# is not enough: the shared plant that serves Zydus's Ahmedabad zone (3007938603) is left out because no
# document names that unit as a member.
ROUTING_ONLY = " This describes routing, not what the wastewater contains."
DESTINATIONS = {
    "3005430968": {
        "fda_name": "Zydus Lifesciences Limited",
        "fda_address": "Village Swaraj Majra, P.O. Baddi, Tehsil-Nalagarh, Solan, Himachal Pradesh 173205, India (IND)",
        "type": "shared_cetp",
        "facility_name": "CETP Baddi (Baddi Infrastructure)",
        "region_id": "baddi_himachal",
        "source_note": "A joint committee report filed by the Himachal Pradesh pollution board in NGT O.A. 801/2018 lists "
        "Cadila Healthcare, now Zydus Lifesciences, at Village Swaraj Majra as sending treated effluent to CETP Baddi, a "
        "common effluent treatment plant (p. 11, 32). The data are from 2021 and current routing was not rechecked.",
        "source_name": "HP State Pollution Control Board joint committee report, NGT O.A. 801/2018",
        "source_url": "https://www.greentribunal.gov.in/sites/default/files/news_updates/REPORT%20OF%20JOINT%20COMMITTEE%20BY%20HP%20SPCB%20IN%20OA%20NO.%20801%20of%202018%20(Jasmeet%20Singh%20Vs.%20State%20of%20HP%20%26%20others).pdf",
        "match_basis": "The village, town and tehsil match the FDA address. Cadila Healthcare is the former name of Zydus Lifesciences.",
    },
    "3003802432": {
        "fda_name": "Qilu Pharmaceutical Co., Ltd.(High Tech Zone Site)",
        "fda_address": "No.317, Xinluo Road, High-tech Zone, Jinan, Shandong 250101, China (CHN)",
        "type": "industrial_park_wwtp",
        "facility_name": "Jinan Zhongkecheng Water Purification Co., Ltd. (济南中科成水质净化有限公司)",
        "region_id": None,
        "source_note": "A Jinan ecology bureau notice of May 2026 says the site treats its wastewater and then sends it to "
        "Jinan Zhongkecheng Water Purification for further treatment. The plant may be municipal.",
        "source_name": "Jinan Ecology and Environment Bureau approval notice, May 2026",
        "source_url": "https://jnepb.jinan.gov.cn/api-gateway/jpaas-web-server/front/document/download?fileUrl=YW5UzzlvCwcM%2FNHHX%2FtT6AtdqzGc%2BtnyrPFOAHwoJAfJMNQu2LH1UI1q5rifjITWMUinB9aqgIG7Rb2L3CV0qAbkoje7X7AmVWawWH9EQFHgV1e0ggiCMRgHGm943poZPvjAzhtl2mn%2FRp2CYABvM8Yj%2BeNxp19TiXEL6G%2BPEh0%3D&fileName=2%E9%99%84%E4%BB%B6.pdf",
        "match_basis": "The notice places the project at 317 Xinluo Street, High-tech Zone, the FDA address.",
    },
    "3009831352": {
        "fda_name": "Qilu Antibiotics Pharmaceutical Co., Ltd.",
        "fda_address": "No.849 Dongjia Town, Licheng District, Jinan, Shandong 250105, China (CHN)",
        "type": "industrial_park_wwtp",
        "facility_name": "Jinan Lingang Economic Development Zone wastewater plant (济南临港经济开发区污水处理厂), then Xiaoqing River",
        "region_id": None,
        "source_note": "An environmental impact report of January 2016 says all wastewater from the Dongjia base goes to the "
        "Lingang zone plant, which discharges to the Xiaoqing River. Current routing is unconfirmed.",
        "source_name": "Environmental impact report hosted by the Jinan Ecology and Environment Bureau, January 2016",
        "source_url": "http://jnepb.jinan.gov.cn/jnhbj/150/11889/%E5%AE%89%E6%9B%BF%E4%B8%83%E6%9C%9F%E6%8A%A5%E5%91%8A%E4%B9%A6%EF%BC%88%E9%80%81%E5%AE%A1%EF%BC%890122%E9%83%A8%E5%88%862.pdf",
        "match_basis": "The report names Qilu Antibiotics at 849 Dongjia Town, Licheng District, the FDA company and address.",
    },
    "2000021110": {
        "fda_name": "CSPC Ouyi Pharmaceutical Co., Ltd.",
        "fda_address": "No.88 Yangzi Road, Economic and Technological Development Zone, Shijiazhuang, Hebei 052160, China (CHN)",
        "type": "industrial_park_wwtp",
        "facility_name": "Shijiazhuang Xingrong Environment Development plant (石家庄兴蓉环境发展有限责任公司)",
        "region_id": None,
        "source_note": "An environmental impact report of July 2025 says the site treats its wastewater and then sends it to the "
        "Shijiazhuang Xingrong plant, formerly the development zone's wastewater plant. The approval bureau later proposed "
        "not to approve that project, so the report is used only for the existing site's routing.",
        "source_name": "Environmental impact report hosted by the Shijiazhuang approval bureau, July 2025",
        "source_url": "https://xzspj.sjz.gov.cn/attachments/1/202507/08/%E7%9F%B3%E8%8D%AF%E6%AC%A7%E6%84%8F108%E5%BE%AE%E4%B8%B8%E6%89%A9%E4%BA%A7%E9%A1%B9%E7%9B%AE%E7%8E%AF%E8%AF%8420250708091025979.pdf",
        "match_basis": "The report names CSPC Ouyi at 88 Yangzi Road in the development zone, the FDA company and address.",
    },
}


def destination(fei, name, address):
    row = pinned(DESTINATIONS, fei, name, address)
    if not row:
        return {}
    fields = {k: v for k, v in row.items() if k not in {"fda_name", "fda_address"}}
    return {
        "wastewater_destination": dict(fields, source_note=row["source_note"] + ROUTING_ONLY, retrieved_at=REVIEWED)
    }


def sources():
    """Provenance entries for meta.json. Not used by the government-only build."""
    return [
        {
            "id": "eea_eprtr",
            "name": EPRTR_NAME,
            "url": EPRTR_ARCHIVE_URL,
            "retrieved_at": REVIEWED,
            "coverage": f"{len(EPRTR)} EU sites matched by hand on name, street, city and postal code. General industrial "
            "pollutants above reporting thresholds, 2007–2019. The register has no antibiotic on its pollutant list.",
        },
        *(
            {
                "id": f"wastewater_{fei}",
                "name": row["source_name"],
                "url": row["source_url"],
                "retrieved_at": REVIEWED,
                "coverage": f"Wastewater routing for FEI {fei} only. No antibiotic concentration.",
            }
            for fei, row in DESTINATIONS.items()
        ),
    ]
