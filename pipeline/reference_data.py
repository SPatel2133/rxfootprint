"""Reviewed references. Refresh dates only when rechecking the underlying publications."""

import csv
import re
from decimal import Decimal
from pathlib import Path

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
}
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

# A partial disclosure means a publicly described AMR-specific manufacturing
# standard, target or quantification method in the cited Benchmark. Membership
# alone, general water controls and private reports do not qualify.
# slug: name, HQ, registrant regex, AMRIA membership, reporting channel, citation, public disclosure note
PUBLIC_CHANNELS = {"public", "partial_public"}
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
        "Public own-site results. The report card limits supplier results to the Benchmark, despite broader wording in the overview. Both reached 100% in receiving waters.",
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
        "partial_public",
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


# Subsidiary names are anchored at the start of the legal name. For example,
# Zydus Hospira Oncology does not match Hospira. Sources are published with the
# facility so the ownership link can be checked separately from disclosure.
VIATRIS_AMRIA = "https://www.viatris.com/en/About-Us/Global-Sustainability/Global-Sustainability-FAQs"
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
        "viatris",
        r"mylan (?:laboratories|pharmaceuticals|technologies|teoranta)",
        "Viatris 2025 Form 10-K, Exhibit 21",
        "https://www.sec.gov/Archives/edgar/data/1792044/000179204426000013/ex_21xvtrsx20251231.htm",
    ),
]


def subsidiary(name):
    return next((row for row in SUBSIDIARIES if re.match("(?:" + row[1] + r")\b", name, re.IGNORECASE)), None)


def company(name):
    parent = subsidiary(name)
    if parent:
        return parent[0]
    return next(
        (key for key, row in COMPANIES.items() if re.match("(?:" + row[2] + r")\b", name, re.IGNORECASE)),
        None,
    )


def hotspot(country, address):
    """Conservative India-only locality + state matches, never all Hyderabad."""
    if country != "IN" or not address:
        return None
    s = address.lower()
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
}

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
