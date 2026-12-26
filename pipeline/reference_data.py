"""Reviewed references. Refresh dates only when rechecking the underlying publications."""

import csv
import re
from decimal import Decimal
from pathlib import Path

if __package__:
    from . import bsi, company_reports
else:
    import bsi
    import company_reports

REVIEWED = "2026-12-25"
PNEC_URL = "https://www.amrindustryalliance.org/wp-content/uploads/2026/02/PNEC-Table-1-AMRIA-Feb-2026.pdf"
MEMBERS = "https://www.amrindustryalliance.org/about/member-directory/"
CARDS = "https://accesstomedicinefoundation.org/medialibrary/companies/"
OLD = "https://accesstomedicinefoundation.org/medialibrary/resources/5f292e3996b58_Antimicrobial-Resistance-Benchmark-2018.pdf#page="
# Each ingredient list describes one complete product. Keep the FDA address verbatim to fail closed on registration drift.
BSI_DIRECTORY = "https://www.bsigroup.com/en-CZ/products-and-services/assessment-and-certification/validation-and-verification/"
BSI_UK = BSI_DIRECTORY.replace("en-CZ", "en-GB")


def qilu_certificate(
    number,
    product_id,
    ingredient,
    effective="2026-09-22",
    expiry="2029-09-21",
    api=False,
):
    product = ingredient + (" API" if api else " for injection")
    stage = "api" if api else "fdf"
    entry = {
        "number": "KM " + number,
        "effective_date": effective,
        "valid_until": expiry,
        "standard_edition": "AMRIA 2.1 (May 2025)",
        "dosage_form_scope": "Active ingredient only." if api else "For injection.",
        "stage_scope": stage,
        "certified_stage": stage,
        "certified_products_note": product + ".",
        "scope": f"KM {number} covers {product} at Qilu Antibiotics, No. 849 Dongjia Town, Jinan.",
        "products": [[ingredient.lower()]],
        "url": BSI_UK + f"product-directory-details/?license=KM%20{number}&productid={product_id}",
        "requires_declaration": True,
    }
    if not api:
        entry["dosage_forms"] = ["INJECTION, POWDER, FOR SOLUTION"]
        if ingredient == "Meropenem":
            entry["dosage_forms"].append("INJECTION")
        entry["routes"] = ["INTRAVENOUS", "INTRAMUSCULAR", "INTRAMUSCULAR, INTRAVENOUS"]
    return entry

INJECTABLE = [
    "INJECTION, POWDER, FOR SOLUTION",
    "INJECTION, POWDER, LYOPHILIZED, FOR SOLUTION",
    "POWDER, FOR SOLUTION",
]
PARENTERAL = ["INTRAVENOUS", "INTRAMUSCULAR", "INTRAMUSCULAR, INTRAVENOUS"]
ORAL_TABLET = ["TABLET", "TABLET, FILM COATED"]
STAGE_FROM_REGISTRATION = {
    "fdf": "BSI does not state a stage. Classified as finished dosage form because FDA registers this "
    "site for manufacture but not API manufacture. The product label must also declare manufacture here.",
    "api": "BSI does not state a stage. Classified as API because FDA registers this site for API "
    "manufacture but not finished-dose manufacture.",
}
STAGE_UNKNOWN = (
    "BSI does not state a stage, and FDA registers this site for both API and finished-dose "
    "manufacture. This certificate is recorded but never certifies a product link."
)


def listed(number, stage, *products, address=None, from_registration=False, forms=None, routes=None, **extra):
    """A reviewed scope. Dates, edition, names and URL come from the table in bsi.py."""
    row = bsi.CERTIFICATES.get(number)
    if not row or (address and address not in row["manufactured_at"]):
        raise ValueError(f"Review KM {number}: missing from the reviewed table or listed at another address")
    number, code = "KM " + number, number
    models = row["model"]
    products = [list(p) if isinstance(p, tuple) else [p] for p in products]
    # Say so wherever the match relies on an FDA ingredient name that BSI does not spell out.
    inferred = sorted({n for p in products for n in p if n not in models.lower()})
    entry = {
        "number": number,
        "effective_date": row["effective_date"],
        "valid_until": row["valid_until"],
        "standard_edition": bsi.EDITIONS[row["edition"]],
        "dosage_form_scope": "Active ingredient only." if stage == "api" else "Not specified by BSI beyond the listed name.",
        "stage_scope": stage,
        "certified_stage": stage,
        "certified_products_note": f"BSI lists: {models}."
        + (f" Reviewed FDA ingredient names, not spelled out by BSI: {', '.join(inferred)}." if inferred else ""),
        "scope": f"{number} covers {models} at {row['manufactured_at']}.",
        "products": products,
        "url": bsi.detail_url(code, row["product_id"]),
        "requires_declaration": True,
    }
    if from_registration:
        entry["stage_note"] = STAGE_FROM_REGISTRATION[stage]
        entry["stage_from_registration"] = True
    elif stage is None:
        entry["stage_note"] = STAGE_UNKNOWN
    if forms:
        entry["dosage_forms"] = forms
    if routes:
        entry["routes"] = routes
    return dict(entry, **extra)


def verona(number, *products, **extra):
    # Vials filled with sterile powder. BSI names the active moiety, FDA the salt.
    return listed(
        number, "fdf", *products, address="Via Fleming, 2, Verona", from_registration=True,
        forms=INJECTABLE, routes=PARENTERAL, **extra,
    )


def teramo(number, *products):
    return listed(
        number, "fdf", *products, address="San Nicolò a Tordino, Teramo", from_registration=True,
        forms=INJECTABLE, routes=PARENTERAL,
    )


def kundl(number, *products, **extra):
    return listed(number, None, *products, address="Biochemiestrasse 10, Kundl", **extra)


# BSI's client here is "Teva Pharmaceuticals doo". FDA registers the address to Pliva
# Hrvatska d.o.o. Both belong to Teva, but no source ties the two legal entities together.
PLIVA_NOTE = (
    "BSI certifies Teva Pharmaceuticals doo at this address. FDA registers it to Pliva Hrvatska d.o.o. "
    "Both are Teva companies, but the legal entity match is unverified, so no product link is certified."
)


def zagreb(number, forms, scope):
    return listed(
        number, "fdf", "azithromycin", "azithromycin monohydrate", "azithromycin dihydrate",
        address="Prilaz baruna Filipovica 25, Zagreb", from_registration=True, forms=forms,
        dosage_form_scope=scope, address_ambiguity_note=PLIVA_NOTE,
    )


def pithampur(number, *products):
    return listed(
        number, "fdf", *products, address="Pharma Zone, Phase", from_registration=True
    )


BSI_SITES = {
    "3009831352": (
        "CN",
        "Qilu Antibiotics Pharmaceutical Co., Ltd.",
        "No.849 Dongjia Town, Licheng District, Jinan, Shandong 250105, China (CHN)",
        [
            qilu_certificate("844306", "165322", "Ceftriaxone sodium"),
            qilu_certificate("844304", "165321", "Cefazolin sodium"),
            qilu_certificate("844307", "165323", "Cefepime hydrochloride"),
            qilu_certificate("844308", "165324", "Ceftazidime"),
            dict(
                qilu_certificate("844299", "165320", "Ertapenem"),
                products=[["ertapenem sodium"]],
                dosage_forms=["INJECTION, POWDER, LYOPHILIZED, FOR SOLUTION"],
            ),
            qilu_certificate("810318", "151963", "Meropenem", "2026-08-11", "2028-03-26"),
            qilu_certificate(
                "810319",
                "161834",
                "Cefoperazone sodium",
                "2026-08-11",
                "2028-03-26",
                api=True,
            ),
        ],
    ),
    "3002806523": (
        "AT",
        "Sandoz GmbH",
        "Biochemiestrasse 10, Kundl, Tyrol A-6250, Austria (AUT)",
        [
            {
                "number": "KM 797867",
                "effective_date": "2026-10-15",
                "valid_until": "2029-10-11",
                "standard_edition": "AMRIA 2.1 (May 2025)",
                "dosage_form_scope": "Combination product, dosage form unspecified by BSI. Reviewed oral forms only.",
                "stage_scope": "fdf",
                "stage_note": "Combination product classified as FDF. Confirm the dosage form independently.",
                "stage_source_url": "https://www.sandoz.com/at-de/ueber-uns/standorte/sandoz-gmbh-kundl/",
                "certified_stage": "fdf",
                "certified_products_note": "Amoxicillin/clavulanic acid combination product. The directory does not specify dosage form or strength.",
                "scope": "KM 797867 covers amoxicillin / clavulanic acid at Sandoz GmbH, Kundl.",
                "products": [["amoxicillin", "clavulanate"]],
                "dosage_forms": [
                    "TABLET",
                    "TABLET, FILM COATED",
                    "TABLET, MULTILAYER, EXTENDED RELEASE",
                    "POWDER, FOR SUSPENSION",
                    "SUSPENSION",
                ],
                "route": "ORAL",
                "url": BSI_DIRECTORY + "product-directory-details/?license=KM%2B797867&productid=138788",
            },
            {
                "number": "KM 787696",
                "effective_date": "2026-10-15",
                "valid_until": "2029-10-11",
                "standard_edition": "AMRIA 2.1 (May 2025)",
                "dosage_form_scope": "Active ingredient only. No finished dosage form covered.",
                "stage_scope": "api",
                "certified_stage": "api",
                "certified_products_note": "Enzymatic amoxicillin and phenoxymethylpenicillin (penicillin V) APIs.",
                "scope": "KM 787696 covers enzymatic amoxicillin and phenoxymethylpenicillin (penicillin V) at Kundl.",
                "products": [["amoxicillin"], ["penicillin v"]],
                "url": BSI_DIRECTORY + "product-directory-details/?license=KM%2B787696&productid=138787",
            },
            # Sterile bulk or vials, BSI does not say which. Never an oral product.
            kundl(
                "797870",
                "amoxicillin sodium",
                "ampicillin sodium",
                "penicillin g benzathine",
                "penicillin g sodium",
                "penicillin g procaine",
                "penicillin g potassium",
                forms=INJECTABLE,
                dosage_form_scope="Sterile products only.",
            ),
            kundl("849257", "ampicillin", "ampicillin trihydrate", "ampicillin sodium"),
            kundl("849258", "penicillin g sodium", "penicillin g potassium"),
            kundl("849259", "penicillin v", "penicillin v benzathine"),
            kundl("849260", ("piperacillin sodium", "tazobactam sodium")),
            kundl("849262", "cefadroxil"),
            kundl("849263", "cephalexin"),
            kundl("849264", "cefazolin sodium"),
            kundl("849265", "cefepime hydrochloride"),
            kundl("849266", "cefixime"),
            kundl("849267", "cefpodoxime proxetil"),
            kundl("849268", "ceftazidime"),
            kundl("849269", "ceftriaxone sodium"),
            kundl("849270", "cefuroxime axetil"),
        ],
    ),
    "3008316970": (
        "IN",
        "Mylan Laboratories Limited",
        "(FDF-2) H-12 & H-13, MIDC, Waluj, Chhatrapati Sambhajinagar, Maharashtra State 431136, India (IND)",
        [
            {
                "number": "KM 788566",
                "effective_date": "2025-06-18",
                "valid_until": "2027-01-09",
                "standard_edition": "AMRIA 2.1 (May 2025)",
                "dosage_form_scope": "Ciprofloxacin hydrochloride tablets, all doses.",
                "stage_scope": "fdf",
                "certified_stage": "fdf",
                "certified_products_note": "Ciprofloxacin hydrochloride tablets, all doses.",
                "scope": "KM 788566 covers ciprofloxacin hydrochloride tablets (all doses) at Mylan H-12 & H-13, Waluj.",
                "products": [["ciprofloxacin hydrochloride"]],
                "dosage_forms": ["TABLET", "TABLET, FILM COATED"],
                "route": "ORAL",
                "url": BSI_DIRECTORY + "product-directory-details/?license=KM%2B788566&productid=140846",
            },
            {
                "number": "KM 814095",
                "effective_date": "2025-11-12",
                "valid_until": "2027-01-09",
                "standard_edition": "AMRIA 2.1 (May 2025)",
                "dosage_form_scope": "Pretomanid tablets, all doses.",
                "stage_scope": "fdf",
                "certified_stage": "fdf",
                "certified_products_note": "Pretomanid tablets, all doses.",
                "scope": "KM 814095 covers pretomanid tablets at Mylan H-12 & H-13, Waluj.",
                "products": [["pretomanid"]],
                "dosage_forms": ["TABLET", "TABLET, FILM COATED"],
                "route": "ORAL",
                "requires_declaration": True,
                "url": BSI_UK + "product-directory-details/?license=KM%20814095&productid=148396",
            },
        ],
    ),
    "3003708554": (
        "AT",
        "Fresenius Kabi Austria",
        "Hafnerstrasse 36 or am Gewerbepark 6, Graz, Werndorf, Austria 8055, 8402, Austria (AUT)",
        [
            {
                "number": "KM 828850",
                "effective_date": "2025-07-15",
                "valid_until": "2028-07-14",
                "standard_edition": "AMRIA June 2022, amended September 2022",
                "dosage_form_scope": "Unspecified. Stage provisional, address ambiguous.",
                "stage_scope": "fdf",
                "stage_note": "Provisional FDF classification based on the site description. The directory names amikacin sulfate without specifying stage.",
                "stage_source_url": "https://cmo.fresenius-kabi.com/sterile-pharmaceuticals/pharmaceutical-sites/graz-austria",
                "certified_stage": "fdf",
                "certified_products_note": "Amikacin sulfate at Graz. Formulation stage is provisional. The directory does not state dosage form or strength.",
                "scope": "KM 828850 covers amikacin sulfate at Hafnerstrasse 36, Graz only. "
                "The FDA registration also lists Werndorf. An FEI alone cannot distinguish these locations.",
                "products": [["amikacin sulfate"]],
                "address_ambiguity_note": "FDA lists Graz and Werndorf on one registration. Only Hafnerstrasse 36, Graz is listed by BSI. Confirm the address independently.",
                "url": "https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/validation-and-verification/product-directory-details/?license=KM+828850&productid=161124",
            },
        ],
    ),
    "3002807084": (
        "IT",
        "ACS Dobfar SpA",
        "Via Alessandro Fleming 2,, Verona,  37135, Italy (ITA)",
        [
            verona("835450", "cefazolin sodium"),
            verona("835451", "cefoxitin sodium"),
            verona("835452", "ceftriaxone sodium"),
            verona("835453", "ceftaroline fosamil"),
            verona("835454", "cefuroxime sodium"),
            verona("835455", "ceftazidime"),
            verona("835456", "cefepime hydrochloride"),
            verona("835457", "cefotetan disodium"),
            verona("835458", "cefotaxime sodium"),
            # Keep this last: the site summary shows the first certificate's note.
            verona(
                "801377",
                ("avibactam sodium", "ceftazidime"),
                address_ambiguity_note="BSI's product page says this product is made at Via Fleming 2, Verona. Its certificate "
                "page lists only Viale Addetta, Tribiano. Confirm the site independently.",
            ),
        ],
    ),
    "3006028606": (
        "IT",
        "ACS DOBFAR SPA",
        "Nucleo Industriale Sant'Atto, Teramo, San Nicolo' A Tordino (TE) 64100, Italy (ITA)",
        [
            teramo("835446", "meropenem"),
            # Listed as imipenem alone, so it cannot cover imipenem with cilastatin.
            teramo("835447", "imipenem"),
            teramo("835448", "ertapenem sodium"),
        ],
    ),
    "3002807904": (
        "HR",
        "Pliva Hrvatska d.o.o.",
        "Prilaz Baruna Filipovica 25, Zagreb,  10000, Croatia (HRV)",
        [
            zagreb("819926", ORAL_TABLET, "Tablets only. Not suspensions."),
            zagreb("819952", ["CAPSULE"], "Capsules only."),
            zagreb("819954", INJECTABLE, "Sterile products only."),
        ],
    ),
    "3007512701": (
        "IN",
        "Mylan Laboratories Limited",
        ("(OTL), Plot No. 284-B, Bommasandra Jigani Link Road, Industrial Area, Anekal Taluk, Bangalore, "
        "Karnataka 560105, India (IND)"),
        [
            listed(number, "fdf", *products, address="284-B,4th Phase", from_registration=True)
            for number, *products in (
                ("839613", "clindamycin phosphate"),
                ("839614", "tobramycin", "tobramycin sulfate"),
                ("839615", "vancomycin hydrochloride"),
            )
        ],
    ),
    "3002806521": (
        "IE",
        "Mylan Teoranta",
        "Inverin, Co. Galway,  , Ireland (IRL)",
        [
            listed(
                "835622",
                "fdf",
                "vancomycin hydrochloride",
                address="Coill Rua Industrial Estate, Inverin",
                forms=INJECTABLE,
                routes=PARENTERAL,
                dosage_form_scope="For injection.",
                address_ambiguity_note="FDA registers this site only as Inverin, Co. Galway. BSI lists Coill Rua "
                "Industrial Estate, Inverin. Confirm the street address independently.",
            )
        ],
    ),
    "3008581988": (
        "IN",
        "CIPLA LIMITED",
        ("Plot No. 9 &10 Indore Special Economic Zone, Phase II - Pithampur, District Dhar, Indore, "
        "Madhya Pradesh 454775, India (IND)"),
        [
            pithampur("812048", "ciprofloxacin", "ciprofloxacin hydrochloride"),
            pithampur("850230", "fosfomycin tromethamine"),
            pithampur("850231", "nitrofurantoin"),
            pithampur("850232", "linezolid"),
            pithampur("850233", "levofloxacin"),
        ],
    ),
    "3004081307": (
        "IN",
        "CIPLA LIMITED",
        ("L-139 to L-146, S-103 to S-105, S-107 to S-112, L-147 to L-147/1/2/3 L-147A, L-138, L-150, S-116, "
        "Verna Industrial Estate, Salcette, Goa 403722, India (IND)"),
        [
            listed(
                "821425",
                "fdf",
                "azithromycin",
                "azithromycin monohydrate",
                "azithromycin dihydrate",
                address="Plot no- S103-105, Verna",
                forms=ORAL_TABLET,
                dosage_form_scope="Azithromycin 500 mg tablets only.",
                address_ambiguity_note="FDA registers more than 20 plots under this FEI. BSI lists only S-103 to S-105. "
                "An FEI alone cannot show which plot made a product.",
            )
        ],
    ),
    "3003973536": (
        "CH",
        "F. Hoffmann-La Roche AG",
        "Wurmisweg, Kaiseraugst,  CH-4303, Switzerland (CHE)",
        [
            listed(
                "787356",
                "fdf",
                "ceftriaxone sodium",
                address="Wurmisweg, 4303 Kaiseraugst",
                from_registration=True,
                forms=INJECTABLE,
                routes=PARENTERAL,
                dosage_form_scope="Rocephin brand only. Dosage form not specified by BSI.",
            )
        ],
    ),
    "3002806766": (
        "IT",
        "Wyeth Lederle SRL",
        "Via Franco Gorgone, Catania,  95121, Italy (ITA)",
        [
            listed(
                "819619",
                "fdf",
                "tigecycline",
                address="Via Franco Gorgone, Catania",
                from_registration=True,
                forms=INJECTABLE,
                routes=PARENTERAL,
                dosage_form_scope="Tygacil brand only. BSI does not state a dosage form.",
            )
        ],
    ),
    "3000264888": (
        "CA",
        "Patheon Inc.",
        "2100 Syntex Court, Mississauga, Ontario L5N 7K9, Canada (CAN)",
        [
            listed(
                "843867",
                "fdf",
                "gepotidacin",
                "gepotidacin mesylate",
                address="Patheon Inc., 2100 Syntex Court",
                from_registration=True,
                forms=ORAL_TABLET,
                certificate_holder="GSK PLC",
            )
        ],
    ),
    "3002807852": (
        "IE",
        "Pfizer Ireland Pharmaceuticals Unlimited Company",
        "RINGASKIDDY API PLANT, RINGASKIDDY, Co. Cork P43 X336, Ireland (IRL)",
        [
            # P43 X336 is an Eircode, which identifies a single address.
            listed(
                "782472",
                "api",
                "azithromycin",
                "azithromycin monohydrate",
                "azithromycin dihydrate",
                address="P43 X336",
                from_registration=True,
            )
        ],
    ),
    "3004132818": (
        "BR",
        "Antibioticos do Brasil Ltda",
        "Rod SP-332 KM 135 Itapavussu, Cosmópolis, SP 13151-350, Brazil (BRA)",
        [listed("810203", None, "ceftazidime", address="ROD SP-332 - KM 135, Cosmopolis")],
    ),
}
# Directory sites that resemble an FDA registration but fail the exact match.
# Published so that a missing certificate is never mistaken for an oversight.
BSI_NOT_MATCHED = [
    {"licenses": [f"KM {n}" for n in licenses], "bsi_site": site, "fei": fei, "reason": reason}
    for licenses, site, fei, reason in (
        (
            (801376, 835472, 835473, 835474, 835475, 835476, 835477, 835478),
            "ACS Dobfar, Viale Addetta, Tribiano",
            "3002806297",
            "BSI lists Viale Addetta 4/12, or no street number. FDA registers Viale Addetta 2a.",
        ),
        (
            (827855,),
            "Shandong Anxin, No. 10678 Wenliang Road, Jinan",
            "3004229375",
            "FDA registers No. 849 Dongjia Town. BSI lists piperacillin alone, and the linked products also contain tazobactam.",
        ),
        (
            (828983,),
            "Hospira Australia, 1-37 Lexia Place, Mulgrave",
            "3001174929",
            "FDA registers 1-39 Lexia Place. BSI covers Emblaveo (aztreonam with avibactam), not aztreonam alone.",
        ),
        (
            (829816,),
            "Alphapharm, 15-25 Garnet Street, Carole Park",
            "3002806388",
            "FDA registers 15 Garnet Street only.",
        ),
        (
            (818719, 818720),
            "Chongqing Carelife, 3 Hua Nan Yi Road, Chongqing",
            "3005256542",
            "The street matches but the postcodes differ (BSI 401221, FDA 401254).",
        ),
    )
]
BSI_ALIASES = {
    "amoxicillin trihydrate": "amoxicillin",
    "clavulanic acid": "clavulanate",
    "clavulanate potassium": "clavulanate",
    "penicillin v potassium": "penicillin v",
    "phenoxymethylpenicillin": "penicillin v",
    "phenoxymethylpenicillin potassium": "penicillin v",
}
VOLUME = "https://clincalc.com/DrugStats/Top300Drugs.aspx"
# ClinCalc DrugStats, 2024 MEPS. Single-agent ingredients in prescription order.
COMMON = [
    "atorvastatin",
    "levothyroxine",
    "metformin",
    "amlodipine",
    "lisinopril",
    "albuterol",
    "losartan",
    "metoprolol",
    "rosuvastatin",
    "omeprazole",
    "gabapentin",
    "sertraline",
    "escitalopram",
    "semaglutide",
    "pantoprazole",
    "bupropion",
]

# AMRIA Table 1, revision 16 June 2026. Extracted from pp. 3–6.
# ng/L = published µg/L x 1000. None = N/A, asterisk = default MIC.
# No combination-product limits are inferred. Classes are editorial groupings.
PNEC = {
    "amikacin": (18700, 16000, "Aminoglycoside"),
    "amoxicillin": (570, 250, "Penicillin"),
    "ampicillin": (600, 250, "Penicillin"),
    "avilamycin": (125000, 8000, "Other"),
    "azithromycin": (30, 250, "Macrolide"),
    "aztreonam": (150000, 500, "Monobactam"),
    "bacitracin": (114600, 8000, "Other"),
    "bedaquiline": (80, 16, "Other"),
    "benzylpenicillin": (3110, 250, "Penicillin"),
    "capreomycin": (None, 2000, "Other"),
    "cefaclor": (None, 500, "Cephalosporin"),
    "cefadroxil": (140, 2000, "Cephalosporin"),
    "cefaloridine": (None, 4000, "Cephalosporin"),
    "cefalothin": (None, 2000, "Cephalosporin"),
    "cefazolin": (470, 1000, "Cephalosporin"),
    "cefdinir": (None, 250, "Cephalosporin"),
    "cefepime": (1300, 500, "Cephalosporin"),
    "cefixime": (640, 60, "Cephalosporin"),
    "cefoperazone": (None, 500, "Cephalosporin"),
    "cefotaxime": (120, 125, "Cephalosporin"),
    "cefoxitin": (None, 8000, "Cephalosporin"),
    "cefpirome": (None, 60, "Cephalosporin"),
    "cefpodoxime": (1760, 250, "Cephalosporin"),
    "cefquinome": (1600, 125, "Cephalosporin"),
    "cefradine": (190, 32000, "Cephalosporin"),
    "ceftaroline": (120, 60, "Cephalosporin"),
    "ceftazidime": (1300, 500, "Cephalosporin"),
    "ceftibuten": (None, 250, "Cephalosporin"),
    "ceftiofur": (400, 60, "Cephalosporin"),
    "ceftobiprole": (230, 250, "Cephalosporin"),
    "ceftolozane": (1900, 2000, "Cephalosporin"),
    "ceftriaxone": (330, 30, "Cephalosporin"),
    "cefuroxime": (1700, 500, "Cephalosporin"),
    "cephalexin": (210, 4000, "Cephalosporin"),
    "chloramphenicol": (None, 8000, "Amphenicol"),
    "chlortetracycline": (5000, 1000, "Tetracycline"),
    "ciprofloxacin": (450, 60, "Fluoroquinolone"),
    "clarithromycin": (250, 250, "Macrolide"),
    "clinafloxacin": (None, 500, "Fluoroquinolone"),
    "clindamycin": (100, 1000, "Lincosamide"),
    "clofazimine": (None, 30, "Other"),
    "cloxacillin": (20000, 125, "Penicillin"),
    "colistin": (9000, 2000, "Polymyxin"),
    "dapsone": (None, 50, "Other"),  # *
    "daptomycin": (510000, 1000, "Lipopeptide"),
    "delamanid": (30, 50, "Other"),  # *
    "doripenem": (460, 125, "Carbapenem"),
    "doxycycline": (25100, 2000, "Tetracycline"),
    "enrofloxacin": (1910, 60, "Fluoroquinolone"),
    "eravacycline": (50, 125, "Tetracycline"),
    "ertapenem": (14000, 125, "Carbapenem"),
    "erythromycin": (500, 1000, "Macrolide"),
    "ethambutol": (75000, 2000, "Other"),
    "faropenem": (None, 16, "Other"),
    "fidaxomicin": (891000, 16, "Other"),
    "florfenicol": (38000, 2000, "Amphenicol"),
    "flucloxacillin": (26800, 125, "Penicillin"),
    "flumequine": (None, 250, "Fluoroquinolone"),
    "fosfomycin": (52400, 2000, "Phosphonic acid"),
    "fusidic acid": (None, 500, "Other"),
    "framycetine": (None, 50, "Aminoglycoside"),  # *
    "gamithromycin": (240, 500, "Macrolide"),
    "gatifloxacin": (None, 125, "Fluoroquinolone"),
    "gemifloxacin": (None, 60, "Fluoroquinolone"),
    "gentamicin": (150, 1000, "Aminoglycoside"),
    "gepotidacin": (6000, 1000, "Other"),
    "imipenem": (410, 125, "Carbapenem"),
    "isoniazid": (1290000, 125, "Other"),
    "kanamycin": (1050, 2000, "Aminoglycoside"),
    "levofloxacin": (1520, 250, "Fluoroquinolone"),
    "lincomycin": (810, 2000, "Lincosamide"),
    "linezolid": (3500, 8000, "Oxazolidinone"),
    "loracarbef": (None, 2000, "Cephalosporin"),
    "mecillinam": (None, 1000, "Penicillin"),
    "meropenem": (1500, 60, "Carbapenem"),
    "metronidazole": (None, 125, "Nitroimidazole"),
    "minocycline": (1100, 1000, "Tetracycline"),
    "moxifloxacin": (None, 125, "Fluoroquinolone"),
    "mupirocin": (None, 250, "Other"),
    "nalidixic acid": (None, 16000, "Other"),
    "narasin": (None, 500, "Other"),
    "neomycin": (30, 2000, "Aminoglycoside"),
    "netilmicin": (None, 500, "Aminoglycoside"),
    "nitrofurantoin": (None, 64000, "Nitrofuran"),
    "norfloxacin": (120000, 500, "Fluoroquinolone"),
    "ofloxacin": (10000, 500, "Fluoroquinolone"),
    "omadacycline": (None, 1000, "Tetracycline"),
    "oxacillin": (None, 1000, "Penicillin"),
    "oxytetracycline": (47000, 500, "Tetracycline"),
    "pefloxacin": (None, 8000, "Fluoroquinolone"),
    "phenoxymethylpenicillin": (960, 60, "Penicillin"),
    "phenoxymethylpenicillin procaine": (16000, 60, "Penicillin"),
    "piperacillin": (4300, 500, "Penicillin"),
    "pivmecillinam": (None, 50, "Penicillin"),  # *
    "polymyxin b": (60, 2000, "Polymyxin"),
    "pretomanid": (None, 50, "Other"),  # *
    "retapamulin": (None, 60, "Other"),
    "rifampicin": (4060, 60, "Rifamycin"),
    "rifamycin": (1000, 50, "Rifamycin"),  # *
    "rifaximin": (110, 50, "Rifamycin"),  # *
    "roxithromycin": (6840, 1000, "Macrolide"),
    "secnidazole": (None, 1000, "Nitroimidazole"),
    "sparfloxacin": (None, 60, "Fluoroquinolone"),
    "spectinomycin": (None, 32000, "Other"),
    "spiramycin": (1090, 500, "Macrolide"),
    "streptomycin": (None, 16000, "Aminoglycoside"),
    "sulfadiazine": (11210, 50, "Sulfonamide"),  # *
    "sulfamethoxazole": (6600, 16000, "Sulfonamide"),
    "sulfanilamide": (230000, 50, "Sulfonamide"),  # *
    "tedizolid": (3200, 500, "Oxazolidinone"),
    "teicoplanin": (12900, 500, "Glycopeptide"),
    "telithromycin": (None, 60, "Macrolide"),
    "tetracycline": (3200, 1000, "Tetracycline"),
    "thiamphenicol": (None, 1000, "Amphenicol"),
    "tiamulin": (None, 1000, "Other"),
    "ticarcillin": (None, 8000, "Penicillin"),
    "tigecycline": (100, 1000, "Tetracycline"),
    "tildipirosin": (420, 4000, "Macrolide"),
    "tilmicosin": (800, 1000, "Macrolide"),
    "tobramycin": (4300, 1000, "Aminoglycoside"),
    "trimethoprim": (928000, 500, "Diaminopyrimidine"),
    "trovafloxacin": (None, 30, "Fluoroquinolone"),
    "tylosin": (980, 4000, "Macrolide"),
    "vancomycin": (13500, 8000, "Glycopeptide"),
    "viomycin": (None, 2000, "Other"),
    "virginiamycin": (71100, 2000, "Other"),
}
ALIASES = {
    "penicillin v": "phenoxymethylpenicillin",
    "penicillin g": "benzylpenicillin",
    "rifampin": "rifampicin",
    "cefalexin": "cephalexin",
    "polymyxin e": "colistin",
}
# Recognize antibacterials even where the reviewed table has no matching PNEC.
EXTRA = [
    "cefprozil",
    "sulfacetamide",
    "dicloxacillin",
    "nafcillin",
    "rifabutin",
    "pyrazinamide",
    "cefotetan",
    "demeclocycline",
    "gramicidin",
    "colistimethate",
    "tinidazole",
    "methenamine",
    "cycloserine",
    "ethionamide",
    "rifapentine",
    "mafenide",
    "methicillin",
    "paromomycin",
    "capreomycin",
]

# The reporting channel says where a company describes its antibiotic wastewater controls. "partial_public"
# means a public method or public results, with the rest missing or given to the Benchmark in confidence.
# Membership, adopting a standard, general water controls and private reports are not public reporting.
# slug: name, HQ, registrant regex, AMRIA membership, reporting channel, citation, public disclosure note
# "general_esg_only" means general environmental reporting with no antibiotic discharge results. It is never a
# disclosure tier, and neither is a zero liquid discharge claim.
PUBLIC_CHANNELS = {"public", "partial_public"}
# Companies that publish compliance results themselves. Only these earn "company_disclosed" or can make a
# product a more-documented option. Viatris and Fresenius Kabi publish a method but no compliance level,
# and Pfizer publishes neither, as their notes below say.
QUANTIFIED = {"shionogi", "aurobindo", "sandoz", "teva", "gsk", "cipla"}
COMPANIES = {
    "shionogi": (
        "Shionogi",
        "JP",
        r"shionogi",
        True,
        "public",
        "https://accesstomedicinefoundation.org/medialibrary/antimicrobial-resistance-benchmark-2026-1773667785.pdf#page=113",
        "Public periodic sampling results cover 100% of own products and 71% of supplier products in receiving waters.",
    ),
    "aurobindo": (
        "Aurobindo Pharma Limited",
        "IN",
        r"aurobindo pharma",
        True,
        "partial_public",
        CARDS + "aurobindo_amr-benchmark-2026_report-card-1772703731.pdf",
        "Public own-site results. Supplier results were reported to the Benchmark only. Both reached 100% compliance in receiving waters.",
    ),
    "sandoz": (
        "Sandoz",
        "CH",
        r"sandoz",
        True,
        "partial_public",
        CARDS + "sandoz_amr-benchmark-2026_report-card-1772703933.pdf",
        "Public methods and own-site results. The Benchmark reports 100% for own and supplier products, with supplier results absent from company disclosures.",
    ),
    "teva": (
        "Teva Pharmaceutical Industries",
        "IL",
        r"teva",
        True,
        "partial_public",
        CARDS + "teva_amr-benchmark-2026_report-card-1772704022.pdf",
        "Public methods and own-site results (19 of 26 sites). Supplier results were reported to the Benchmark only.",
    ),
    "gsk": (
        "GSK",
        "GB",
        r"glaxosmithkline|gsk",
        True,
        "public",
        CARDS + "gsk_amr-benchmark-2026_report-card.pdf",
        "Public methods and aggregate supply-chain results. The Benchmark reports 100% for both own and supplier products. Individual site measurements remain unavailable.",
    ),
    "viatris": (
        "Viatris",
        "US",
        r"viatris",
        True,
        "partial_public",
        CARDS + "viatris_amr-benchmark-2026_report-card-1772704123.pdf",
        "Public mass balance methods. The Benchmark reports 100% for own products and tracks supplier results. Compliance levels are absent from company disclosures.",
    ),
    "pfizer": (
        "Pfizer",
        "US",
        r"pfizer",
        True,
        "none_found",
        CARDS + "pfizer_amr-benchmark-2026_report-card-1772702757.pdf",
        "Public adoption of the industry standard. No public quantification method or product compliance counts were identified.",
    ),
    "cipla": (
        "Cipla",
        "IN",
        r"cipla",
        False,
        "partial_public",
        CARDS + "cipla_amr-benchmark-2026_report-card-1772703783.pdf",
        "Public methods and 100% own-product compliance. Supplier compliance was not reported to the Benchmark.",
    ),
    "fresenius-kabi": (
        "Fresenius Kabi",
        "DE",
        r"fresenius kabi",
        True,
        "partial_public",
        CARDS + "fresenius-kabi_amr-benchmark-2026_report-card-1772703834.pdf",
        "Public mass balance methods. The Benchmark reports compliance for 49% of own products and 86% of supplier products. The company does not publish these levels.",
    ),
    "sun-pharma": (
        "Sun Pharmaceutical Industries",
        "IN",
        r"sun pharmaceutical",
        False,
        "benchmark_only",
        CARDS + "sun-pharma_amr-benchmark-2026_report-card-1772703981.pdf",
        "Own-product compliance of 100% was reported to the Benchmark. Public ZLD descriptions omit antibiotic-specific methods and results.",
    ),
    "hikma": (
        "Hikma Pharmaceuticals",
        "GB",
        r"hikma",
        False,
        "benchmark_only",
        CARDS + "hikma_amr-benchmark-2026_report-card-1772703884.pdf",
        "Supplier information was shared with the Benchmark. No public antibiotic quantification was identified for own or supplier sites.",
    ),
    "lupin": (
        "Lupin",
        "IN",
        r"lupin",
        False,
        "historical_only",
        OLD + "111",
        "Historical assessment only. The 2018 Benchmark lacked evidence of a discharge strategy. Current disclosure is unverified.",
    ),
    "dr-reddys": (
        "Dr. Reddy’s Laboratories",
        "IN",
        r"dr\.?\s*reddy.s",
        False,
        "historical_only",
        OLD + "97",
        "Historical assessment only. The 2018 Benchmark had limited public information. Current disclosure is unverified.",
    ),
    "alkem": (
        "Alkem Laboratories",
        "IN",
        r"alkem",
        False,
        "none_found",
        "https://accesstomedicinefoundation.org/medialibrary/antimicrobial-resistance-benchmark-2026-1773667785.pdf#page=121",
        "Water reuse and initial quantification work were described. No compliance results against antibiotic limits were identified.",
    ),
}

# The first 14 were reviewed against the AMR Benchmark. The rest were read in their own reports.
BENCHMARKED = frozenset(COMPANIES)
REPORTS = company_reports.REPORTS
COMPANIES.update(
    (slug, (r["name"], r["hq_country"], r["pattern"], False, r["channel"], r["report_url"], r["note"]))
    for slug, r in REPORTS.items()
)


# Subsidiary names are anchored at the start of the legal name. For example,
# Zydus Hospira Oncology does not match Hospira. Sources are published with the
# facility so the ownership link can be checked separately from disclosure.
VIATRIS_AMRIA = "https://www.viatris.com/en/About-Us/Global-Sustainability/Global-Sustainability-FAQs"
ADDED = "2026-12-26"  # Review date of the later rows. The others were reviewed on REVIEWED.
SUBSIDIARIES = [
    (
        "aurobindo",
        r"eugia (?:pharma|steriles|sez)|apitoria pharma|apl healthcare|aurolife pharma",
        "Aurobindo Pharma FY 2024–25 annual return, subsidiaries 55, 67, 69, 72, 75, 78",
        "https://www.aurobindo.com/api/uploads/MGT-7-AnnualReturn-APL-2024-25.pdf-webiste.pdf#page=6",
    ),
    (
        "teva",
        r"pliva hrvatska|actavis|teva pharmaceuticals",
        "Teva 2025 Form 10-K, Exhibit 21",
        "https://www.sec.gov/Archives/edgar/data/818686/000119312526034532/d93612dex21.htm",
    ),
    (
        "teva",
        r"barr laboratories",
        "Teva acquisition of Barr",
        "https://ir.tevapharm.com/news-and-events/press-releases/press-release-details/2008/Teva-Completes-Acquisition-of-Barr/default.aspx",
    ),
    (
        "pfizer",
        r"hospira",
        "Pfizer 2025 Form 10-K, Exhibit 21",
        "https://www.sec.gov/Archives/edgar/data/78003/000007800326000026/pfe-exh21x12312025x10k.htm",
    ),
    (
        "pfizer",
        # FDA's registration of the Kalamazoo site also names Pfizer Inc as the registrant.
        r"pharmacia & upjohn",
        "Pfizer 2023 Form 10-K, Exhibit 21",
        "https://www.sec.gov/Archives/edgar/data/78003/000007800324000039/pfe-exh21x12312023x10k.htm",
    ),
    (
        "lupin",
        r"novel laboratories",
        "Lupin acquisition of GAVIS Pharmaceuticals and Novel Laboratories, 2016",
        "https://www.lupin.com/media/press-releases/lupin-completes-its-acquisition-of-gavis/",
    ),
    (
        "cipla",
        r"invagen",
        "Cipla acquisition of InvaGen Pharmaceuticals and Exelan, 2016",
        "https://www.biospace.com/cipla-completes-acquisition-of-generic-businesses-in-us",
    ),
    (
        "hikma",
        # FDA registers the Columbus plant under both names.
        r"west-ward",
        "Hikma renaming of West-Ward, 2018",
        "https://hikma.com/news/west-ward-pharmaceuticals-now-hikma-in-the-us-as-part-of-global-rebranding",
    ),
    (
        "viatris",
        r"mylan (?:laboratories|pharmaceuticals|technologies|teoranta)",
        "Viatris 2025 Form 10-K, Exhibit 21",
        "https://www.sec.gov/Archives/edgar/data/1792044/000179204426000013/ex_21xvtrsx20251231.htm",
    ),
    # Added 2026-12-26. Left out: Sidmak Laboratories (not a Sun subsidiary), Luoxin Aurovitas Chengdu (a joint
    # venture), Novartis Pharmaceuticals S.R.L. in Romania (Novartis, not Sandoz), Zydus Hospira Oncology (not
    # researched), and Pharmachemie, Sicor de Mexico and SICOR S.r.l. (probably Teva, no primary proof).
    (
        "sun-pharma",
        r"ohm laboratories|sun pharma canada|alkaloida vegyeszeti|taro pharmaceutical industries",
        "Sun Pharma FY2025-26 annual report, list of subsidiaries",
        "https://sunpharma.com/wp-content/uploads/2026/07/Sun-Pharma_AR-2025-26.pdf#page=280",
        ADDED,
    ),
    (
        "teva",
        r"watson pharma private",
        "Teva India contact page, which gives the FDA address",
        "https://www.tevapharm.in/contact-us/",
        ADDED,
    ),
    (
        "aurobindo",
        r"aurovitas pharma taizhou|auro peptides",
        "Aurobindo Pharma FY2025-26 integrated report, subsidiaries",
        "https://www.aurobindo.com/api/uploads/annualreports/Aurobindo-Pharma-IR-2026_For-web.pdf#page=115",
        ADDED,
    ),
    (
        "pfizer",
        r"king pharmaceuticals",
        "Pfizer page on its Rochester, Michigan site",
        "https://www.pfizer.com/products/pfizer-global-supply/us-manufacturing-sites/rochester",
        ADDED,
    ),
    (
        "pfizer",
        r"wyeth lederle|wyeth biopharma|wyeth pharmaceutical division|pharmacia hepar",
        "Pfizer 2025 Form 10-K, Exhibit 21",
        "https://www.sec.gov/Archives/edgar/data/78003/000007800326000026/pfe-exh21x12312025x10k.htm",
        ADDED,
    ),
    (
        "sandoz",
        r"fougera pharmaceuticals",
        "Sandoz 2025 integrated annual report, subsidiaries. Page 26 says closure of the site was announced in 2024",
        "https://sandoz-com.cms.sandoz.com/sites/default/files/Media%20Documents/Sandoz%20Integrated%20Annual%20Report%202025.pdf#page=155",
        ADDED,
    ),
    (
        "viatris",
        # DPT is a contract manufacturer. Its products can belong to unrelated labelers.
        r"dpt laboratories|alphapharm|upjohn manufacturing ireland",
        "Viatris 2025 Form 10-K, Exhibit 21",
        "https://www.sec.gov/Archives/edgar/data/1792044/000179204426000013/ex_21xvtrsx20251231.htm",
        ADDED,
    ),
    (
        "cipla",
        r"medispray laboratories",
        "Cipla FY2025-26 annual report, indirectly held subsidiaries",
        "https://www.cipla.com/sites/default/files/Cipla-Annual-Report-FY2025-26.pdf#page=360",
        ADDED,
    ),
    (
        "hikma",
        r"thymoorgan",
        "Hikma 2025 annual report, note 38",
        "https://www.hikma.com/media/wsnfgf3v/1-2025-annual-report.pdf#page=106",
        ADDED,
    ),
    (
        "fresenius-kabi",
        r"fenwal international",
        "Fresenius participations in affiliated companies, 2025",
        "https://fresenius.com/sites/default/files/2026-03/participations-in-affiliated-and-associated-companies-2025.pdf#page=56",
        ADDED,
    ),
]
# Subsidiaries of companies that publish results, where no parent report read here names the site. Teva, for
# example, reports on 19 of 26 sites. Ownership is shown, but these sites get no company tier until the parent
# confirms that its results cover them.
DISCLOSURE_UNCONFIRMED = re.compile(
    r"(?:watson pharma private|aurovitas pharma taizhou|auro peptides|fougera pharmaceuticals|medispray laboratories)\b",
    re.IGNORECASE,
)


def reports_for(site):
    """The company publishes results against antibiotic limits, and nothing leaves open whether they cover this site."""
    return site["company_slug"] in QUANTIFIED and not site.get("parent_disclosure_unconfirmed")


def labeler_reports(name):
    """The labeler belongs to a company that publishes results, by the same rules as a site."""
    return company(name) in QUANTIFIED and not DISCLOSURE_UNCONFIRMED.match(name)


def subsidiary(name):
    return next((row for row in SUBSIDIARIES if re.match("(?:" + row[1] + r")\b", name, re.IGNORECASE)), None)


def company(name):
    parent = subsidiary(name)
    if parent:
        return parent[0]
    return next(
        (key for key, row in COMPANIES.items() if row[2] and re.match("(?:" + row[2] + r")\b", name, re.IGNORECASE)),
        None,
    )


# The five cities sampled in Liu et al. (2023). Dongguan, Huizhou, Jiangmen and Zhaoqing
# are also in the delta, but the study took no samples there.
PEARL_RIVER_CITIES = r"\b(guangzhou|shenzhen|foshan|zhongshan|zhuhai)\b"


def hotspot(country, address):
    """Conservative locality + state matches, never all of Hyderabad or Guangdong."""
    if country not in {"IN", "CN"} or not address:
        return None
    s = address.lower()
    if country == "CN":
        # Requiring the province rules out streets named after these cities elsewhere.
        return "pearl_river_delta" if "guangdong" in s and re.search(PEARL_RIVER_CITIES, s) else None
    if re.search(r"tel[ae]ngana", s) and re.search(r"\b(patancheru|boll?aram|pashamylaram|502307)\b", s):
        return "patancheru_bollaram"
    if "himachal pradesh" in s and re.search(r"\b(baddi|barotiwala|nalagarh|173205)\b", s):
        return "baddi_himachal"
    return None


# Approximate area markers only. No facility coordinates are inferred from them.
PUBMED = "https://pubmed.ncbi.nlm.nih.gov/"
HOTSPOTS = {
    "patancheru_bollaram": (
        "Patancheru–Bollaram Industrial Corridor",
        "Hyderabad, Telangana",
        "IN",
        17.53,
        78.26,
        "Studies found high antibiotic concentrations near a shared treatment plant and resistant bacteria in regional waters.",
        ["Ciprofloxacin", "Norfloxacin", "Cetirizine"],
        [
            (
                "Larsson, de Pedro & Paxeus (2007), Journal of Hazardous Materials",
                "Ciprofloxacin reached 31 mg/L in effluent from a treatment plant serving many manufacturers.",
                "https://www.pfigueiredo.org/medicamentos.pdf#page=2",
                "2006",
                "Shared PETL treatment plant effluent",
                "Patancheru, Telangana",
                "Ciprofloxacin",
                31_000_000,
            ),
            (
                "Fick et al. (2009), Environmental Toxicology and Chemistry",
                "Ciprofloxacin reached 6.5 mg/L in Lake 2. The study also found pharmaceuticals in wells.",
                "https://doi.org/10.1897/09-073.1",
                "2008",
                "Surface water, Lake 2",
                "Patancheru area, Telangana",
                "Ciprofloxacin",
                6_500_000,
            ),
            (
                "Lübbert et al. (2017), Infection",
                "Moxifloxacin reached 694.1 µg/L in area sewers. Samples also contained resistant bacteria.",
                PUBMED + "28444620/",
                "2016",
                "Industrial area sewer water",
                "Patancheru–Bollaram, Telangana",
                "Moxifloxacin",
                694_100,
            ),
        ],
    ),
    "baddi_himachal": (
        "Baddi–Barotiwala–Nalagarh",
        "Sirsa River, Himachal Pradesh",
        "IN",
        30.96,
        76.79,
        "Researchers examined pharmaceutical residues in the Sirsa River and multiple possible routes of antibiotic pollution in Baddi.",
        ["Ciprofloxacin", "Norfloxacin", "Cetirizine"],
        [
            (
                "Sirsa River pharmaceutical risk assessment (2024), PMID 38442820",
                "The full results report maximum ciprofloxacin concentrations of 203 µg/L in July and 143 µg/L in August 2021.",
                "https://www.sciencedirect.com/science/article/pii/S0269749124003828",
                "2021",
                "River surface water, July maximum",
                "Sirsa River, Himachal Pradesh",
                "Ciprofloxacin",
                203_000,
            ),
            (
                "Mapping antibiotic pollution in a North Indian pharmaceutical hub (2025), Frontiers in Microbiology",
                "Interviews in 2023 and sales data mapped possible pathways from manufacturing, use and disposal. This study did not sample individual discharges.",
                "https://www.frontiersin.org/journals/microbiology/articles/10.3389/fmicb.2025.1658029/full",
                "2023",
                "Interviews and sales records, no water sampling",
                "Baddi and Chandigarh",
                None,
                None,
            ),
        ],
    ),
    "pearl_river_delta": (
        "Pearl River Delta",
        "Guangdong",
        "CN",
        22.75,
        113.45,
        ("Researchers sampled wastewater at 15 unnamed pharmaceutical plants in Guangzhou, Shenzhen, Foshan, "
        "Zhongshan and Zhuhai. The study does not name the plants, so no listed factory can be tied to a sample."),
        ["Norfloxacin", "Ofloxacin", "Ciprofloxacin", "Lincomycin", "Sulfamethazine"],
        [
            (
                "Liu et al. (2023), Toxics",
                ("Ciprofloxacin reached 4,782 ng/L in treated effluent (median 163 ng/L). The highest effluent "
                "concentration of any antibiotic was 30,256 ng/L for lincomycin. Norfloxacin was found at all 15 plants."),
                "https://pmc.ncbi.nlm.nih.gov/articles/PMC10143516",
                "2022",
                "Treated effluent from 15 pharmaceutical plants",
                "Guangzhou, Shenzhen, Foshan, Zhongshan and Zhuhai, Guangdong",
                "Ciprofloxacin",
                4_782.31,
            ),
        ],
    ),
}
GLOBAL_CONTEXT_NOTE = (
    "Background on pharmaceutical pollution and its regulation. None of these studies identifies a "
    "factory, and none changes a tier or score here."
)
# Findings were checked against the PMC full text (Wilkinson) or the published abstract (the other two).
GLOBAL_CONTEXT_STUDIES = [
    {
        "id": "wilkinson_2022",
        "citation": "Wilkinson et al. (2022), Proceedings of the National Academy of Sciences",
        "title": "Pharmaceutical pollution of the world’s rivers",
        "finding": "Researchers measured 61 active pharmaceutical ingredients at 1,052 sites on 258 rivers in "
        "104 countries. At 25.7% of sites at least one exceeded a level considered safe for aquatic life or "
        "of concern for selecting antimicrobial resistance.",
        "relevance": "River concentrations reflect sewage, hospitals, farming and manufacturing together. They cannot be attributed to factories.",
        "study_type": "Global river survey",
        "basis_reviewed": "full_text",
        "url": "https://pmc.ncbi.nlm.nih.gov/articles/PMC8872717",
        "doi": "10.1073/pnas.2113947119",
        "published": "2022",
    },
    {
        "id": "siddique_2026",
        "citation": "Siddique et al. (2026), Current Environmental Health Reports",
        "title": "Pharmaceutical Pollution in India: Industrial Clustering, Environmental Hotspots, "
        "Antimicrobial Resistance, and Regulatory Gaps",
        "finding": "This review reports that ingredient concentrations in the Patancheru–Hyderabad and "
        "Baddi–Barotiwala–Nalagarh clusters often far exceed recommended environmental thresholds. It also finds "
        "lasting gaps in monitoring, enforcement and compound-specific discharge standards.",
        "relevance": "Independent review of the two Indian regions listed here.",
        "study_type": "Literature review",
        "basis_reviewed": "abstract",
        "url": "https://doi.org/10.1007/s40572-026-00565-3",
        "doi": "10.1007/s40572-026-00565-3",
        "published": "2026",
    },
    {
        "id": "lambert_2026",
        "citation": "Lambert et al. (2026), Social Science & Medicine",
        "title": "Waste-ing antibiotics: Antimicrobial resistance, environmental pollution and unsettled "
        "science in the governance of pharmaceutical manufacturing",
        "finding": "Using qualitative research from 2020–2024 on India's attempt to regulate antibiotic waste, the "
        "authors argue that approaches relying on quantified emission limits are poorly suited to controlling "
        "antimicrobial resistance.",
        "relevance": "A critique of relying on numeric limits alone, such as the PNEC targets used here. "
        "Meeting a PNEC does not show that a discharge carries no resistance risk.",
        "study_type": "Qualitative policy study",
        "basis_reviewed": "abstract",
        "url": "https://doi.org/10.1016/j.socscimed.2026.119292",
        "doi": "10.1016/j.socscimed.2026.119292",
        "published": "2026",
    },
]

# WHO September 2024, Annex 1 Table A1.1, pp. 56–61. The checked-in extract
# preserves precision and missing values. These aliases join spelling variants
# only. Penicillin G procaine and phenoxymethylpenicillin procaine are distinct.
WHO_URL = "https://www.who.int/publications/i/item/9789240097254"
WHO_NAMES = {
    "cefalotin": "cefalothin",
    "cephradine": "cefradine",
    "colistin (polymyxin e)": "colistin",
    "framycetin": "framycetine",
}
ALIASES.update(WHO_NAMES)
WHO_CLASSES = {
    "cefalonium": "Cephalosporin",
    "cefpodoxime proxetil": "Cephalosporin",
    "enramycin": "Polypeptide",
    "natamycin": "Antiseptic",
    "penicillin g procaine": "Penicillin",
    "pristinamycin": "Streptogramin",
    "puromycin": "Aminonucleoside",
    "tulathromycin": "Macrolide",
}


def who_targets():
    def ng(value):
        if value == "-":
            return None
        converted = Decimal(value) * 1000
        if converted <= 0 or converted != int(converted):
            raise ValueError(f"Unexpected WHO concentration: {value}")
        return int(converted)

    result = {}
    with Path(__file__).with_name("who_annex_1.csv").open(encoding="utf-8", newline="") as data:
        for row in csv.DictReader(data):
            name = WHO_NAMES.get(row["api"], row["api"])
            if name in result:
                raise ValueError(f"Duplicate WHO entry: {name}")
            result[name] = (ng(row["res_ug_l"]), ng(row["eco_ug_l"]))
    if len(result) != 125 or result.keys() - PNEC.keys() != WHO_CLASSES.keys():
        raise ValueError("Review WHO Annex 1 table coverage")
    return result


WHO_PNEC = who_targets()
BSI_NOTICE = "AMRIA certification, including version 2.1, does not establish WHO Good or Stringent compliance (WHO Box 5)."
BENCHMARK_REPORT = "https://accesstomedicinefoundation.org/medialibrary/antimicrobial-resistance-benchmark-2026-1773667785.pdf"
BENCHMARK_CONTEXT = {
    "source_url": BENCHMARK_REPORT + "#page=33",
    "assessed_companies": 17,
    "report_inhouse_details": 10,
    "report_100pct_inhouse": 7,
    "report_supplier_details": 8,
    "report_100pct_own_and_supplier": 3,
    "report_who_stringent_prerelease": 0,
    "full_coverage_companies": ["Aurobindo", "GSK", "Sandoz"],
    "receiving_water_note": "All eight supplier reporters assess receiving waters after possible dilution. "
    "None of the 17 reports WHO Stringent pre-release compliance across own and supplier sites.",
}
