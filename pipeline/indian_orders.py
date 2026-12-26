"""Hand-reviewed Indian pollution board and tribunal orders, matched to FDA sites by name and address.

Source: the Telangana State Pollution Control Board (TSPCB) report of 11 October 2023, filed as
Respondent 4 in National Green Tribunal (NGT) O.A. 24/2023 (Southern Zone). It is a 92-page scan,
so its text layer has OCR errors. The pages on the orders, the appeals, the payment conflict and the
MANA routing (p. 8, 9, 51, 75) were read as images. Page numbers below are PDF pages.

What the filing supports, and nothing more:
- TSPCB imposed Rs. 18,25,000 (365 days) on each formulation unit on 5 January 2021 (p. 8 and the
  unit tables), after a joint central and state inspection.
- The joint committee found units "partially" not complying with consent conditions and Board
  directions "only", and noticed no treated or untreated effluent leaving any unit (p. 7, 9).
- NGT disposed of O.A. 189/2019 on 15 January 2021, directing recovery (p. 8). Appeals 6 to 9 of
  2021 were dismissed on 4 February 2022 (p. 8-9). The filing names only "Aurobindo Pharma Limited
  & others" as appellants.
- It holds no antibiotic concentration in any wastewater.

These are facts about permits. They never set a tier, an EPA flag or a regional flag.
"""

import re

LAST_CHECKED = "2026-12-26"
SOURCE_ID = "ngt_oa_24_2023"
SOURCE_NAME = "TSPCB report of 11 October 2023, NGT O.A. 24/2023 (Southern Zone)"
SOURCE_URL = "https://www.greentribunal.gov.in/sites/default/files/news_updates/2423_2.pdf"
DOCUMENT_SHA256 = "c529ac0475410a09060fa1feb163a2be58daf7dcc12d4828bafd2e251ffa24ae"
# The tribunal's cause list for 19 August 2026 puts O.A. 24/2023 down for final hearing. The later Southern
# Zone lists found, up to 24 December 2026, do not mention it. Not every date had a list.
STATUS_URL = "https://www.greentribunal.gov.in/sites/default/files/cause_list_documents/Cause%20list%2019.08.2026.pdf"
# The environment ministry's affidavit of 5 November 2025. Its site report of 13 August 2025 lists the
# units by plot, which confirms the addresses below.
PENDING_URL = (
    "https://www.greentribunal.gov.in/sites/default/files/news_updates/"
    "OA%20No.%2024%20of%202023%20Additional%20Affidavit%20of%20R-1.pdf"
)
PENDING_SHA256 = "ea35b62b28181f505500e86a6d6dd1158eb4ef9637188c1b431447bf96e2943c"

FINDING = (
    "The Telangana State Pollution Control Board charged this unit Rs. 18.25 lakh in environmental "
    "compensation for partial non-compliance with its consent (permit) conditions and Board directions "
    "over 365 days. The joint inspection committee observed no treated or untreated effluent leaving the "
    "premises. This is not an antibiotic-effluent measurement."
)
CLOSURE = " A closure order of 27 July 2019 was revoked on 29 November 2021."
PAID = "The Board reports the compensation paid."
UNPAID = (
    "The filing is inconsistent on payment: it says all units paid (p. 8, 12), but this unit's table says "
    "the compensation was not deposited while the company went to the High Court (p. 75)."
)
CASE_STATUS = (
    "Listed for final hearing 19 August 2026; no subsequent final order, stay, or dismissal found through 24 December 2026"
)
PENDING = f" A later application on the same area, O.A. 24/2023: {CASE_STATUS[0].lower()}{CASE_STATUS[1:]}."
APPEALED = (
    "Appeals 6 to 9 of 2021 by Aurobindo Pharma Limited and others were dismissed on 4 February 2022, "
    "and the compensation was confirmed."
)
NOT_NAMED = APPEALED + " The filing does not say whether this unit was an appellant."


def cetp(facility, region, pages, note=""):
    return {
        "type": "shared_cetp",
        "facility_name": facility,
        "region_id": region,
        "source_note": f"The Board's 2023 report says pretreated and domestic wastewater is trucked to {facility}, "
        f"a common effluent treatment plant ({pages}).{note} This describes routing, not what the wastewater contains.",
    }


PETL = "PETL (Patancheru Enviro Tech Ltd.)"
PATANCHERU = "patancheru_bollaram"

# FEI: (registrant pattern, address patterns that must all match, match basis, payment, appeal,
#       extra finding text, wastewater destination)
UNITS = {
    "3007373532": (
        r"aurobindo pharma",
        (r"unit-?vii\b", r"411/P", r"425/P", r"434/P", r"435/P", r"polepally"),
        (
            "Company, Unit VII, and survey numbers 411, 425, 434 and 435 at Polepally SEZ match the FDA registration "
            "(filing p. 4, 6). The unit's own heading on p. 71 prints a wider survey range."
        ),
        UNPAID,
        APPEALED,
        "",
        cetp(PETL, PATANCHERU, "p. 71, 73, 74"),
    ),
    "3011255967": (
        r"apl healthcare",
        (r"410/P", r"411/P", r"458/P", r"S-1/B", r"polepally"),
        "Company, survey numbers 410/P, 411/P and 458/P, and plot S-1/B match the FDA registration (filing p. 4, 57).",
        PAID,
        NOT_NAMED,
        "",
        cetp(PETL, PATANCHERU, "p. 57, 59"),
    ),
    "3011905047": (
        r"eugia sez",
        (r"408 to 412", r"418 to 435", r"polepally"),
        (
            "Company, and survey numbers 408 to 412 and 418 to 435, match the FDA registration. The filing states that "
            "Eugia SEZ was formerly Aurobindo Pharma Unit XVI (p. 11, 79)."
        ),
        PAID,
        NOT_NAMED,
        "",
        cetp(PETL, PATANCHERU, "p. 79, 80, 84"),
    ),
    "3009876430": (
        r"shilpa medicare",
        (r"S-20", r"polepally"),
        "Company and plots S-20 to S-24/A match the FDA registration, which lists S-20 to S-26 (filing p. 3, 35).",
        PAID,
        NOT_NAMED,
        CLOSURE,
        cetp(PETL, PATANCHERU, "p. 36, 40"),
    ),
    "3005903939": (
        r"amneal oncology",
        (r"S-3", r"S-4", r"S-5A", r"polepally"),
        "Company and plots S-3, S-4 and S-5A match the FDA registration (filing p. 50).",
        PAID,
        NOT_NAMED,
        CLOSURE,
        cetp(
            "MANA CETP (Mallapur)",
            None,
            "p. 51, 54, 56",
            " One older condition for this unit still names PETL, Patancheru (p. 54).",
        ),
    ),
}

# Read in the same filing and left out: a wrong match would attach a penalty to the wrong site.
NOT_MATCHED = {
    "3008307735": "Hetero Labs. The filing has Unit I at survey numbers 440 and 441. FDA lists Unit V at 439 to 441 and 458.",
    "3008294355": "Hetero Labs. The filing has Unit II at survey numbers 410 and 411. FDA lists Unit VI at 410 and 411.",
}


def matches(fei, name, address):
    unit = UNITS.get(fei)
    return bool(
        unit
        and re.search(unit[0], name or "", re.IGNORECASE)
        and all(re.search(pattern, address or "", re.IGNORECASE) for pattern in unit[1])
    )


def records(fei, name, address):
    """Fields for a factory record. Empty when the current registration no longer matches the review."""
    if not matches(fei, name, address):
        return {}
    _, _, basis, payment, appeal, extra, destination = UNITS[fei]
    return {
        "regulatory_orders": [
            {
                "case_id": "NGT O.A. 189/2019; O.A. 24/2023 (Southern Zone)",
                "authority": "Telangana State Pollution Control Board, recovery directed by the National Green Tribunal",
                "order_type": "environmental_compensation",
                "order_date": "2021-01-05",
                "tribunal_order_date": "2021-01-15",
                "finding_summary": FINDING + extra,
                "status": payment + PENDING,
                "appeal_status": appeal,
                "penalty_inr_lakh": 18.25,
                "match_basis": basis,
                "source_url": SOURCE_URL,
                "document_sha256": DOCUMENT_SHA256,
                "case_status_note": CASE_STATUS + ".",
                "status_source_url": STATUS_URL,
                "last_checked": LAST_CHECKED,
            }
        ],
        "wastewater_destination": dict(destination),
    }


def source():
    return {
        "id": SOURCE_ID,
        "name": SOURCE_NAME,
        "url": SOURCE_URL,
        "retrieved_at": LAST_CHECKED,
        "coverage": f"{len(UNITS)} Polepally SEZ units matched to FDA registrations by hand. Permit compliance only. "
        "No antibiotic concentration was measured.",
        "sha256": DOCUMENT_SHA256,
    }
