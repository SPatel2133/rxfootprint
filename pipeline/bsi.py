"""Reviewed BSI certificates for sites linked to US products.

This is a small hand-checked table, not a copy of BSI's directory. Each certificate was read on BSI's
public pages and matched to one FDA registration by name and address. Every record links back to its
entry there. To update one, open certificate_url(number), correct the row, and advance REVIEWED.

BSI's directory is BSI's own publication and is not redistributed here.
"""

from urllib.parse import quote, urlencode

REVIEWED = "2026-12-26"
BASE = (
    "https://www.bsigroup.com/en-GB/products-and-services/assessment-and-certification/"
    "validation-and-verification/"
)
STANDARD = "Antibiotic Manufacturing Standard"
EDITIONS = {
    "2025": "AMRIA 2.1 (May 2025)",
    "2022": "AMRIA June 2022, amended September 2022",
}

# Site as BSI prints it: certificate number: (product ID, name on the certificate, edition, effective, valid until)
SITES = {
    "Sandoz GmbH, Biochemiestrasse 10, Kundl, 6250, Austria": {
        "797870": ("138798", "Sterile Amoxicillin Sodium; Sterile Ampicillin Sodium; Sterile Penicillin G Benzathin; Sterile Penicillin G Sodium; Sterile Penicillin G Procain; Sterile Penicillin G Potassium", "2025", "2026-10-15", "2029-10-11"),
        "849257": ("166079", "Ampicillin", "2025", "2026-10-21", "2029-10-11"),
        "849258": ("166080", "Penicillin G Sodium Penicillin G Potassium", "2025", "2026-10-21", "2029-10-11"),
        "849259": ("166081", "Penicillin V Benzathine Penicillin V Potassium", "2025", "2026-10-21", "2029-10-11"),
        "849260": ("166082", "Piperacillin/Tazobactam", "2025", "2026-10-21", "2029-10-11"),
        "849262": ("166083", "Cefadroxil", "2025", "2026-10-21", "2029-10-11"),
        "849263": ("166084", "Cefalexin", "2025", "2026-10-21", "2029-10-11"),
        "849264": ("166085", "Cefazolin sodium", "2025", "2026-10-21", "2029-10-11"),
        "849265": ("166086", "Cefepime", "2025", "2026-10-21", "2029-10-11"),
        "849266": ("166087", "Cefixime", "2025", "2026-10-21", "2029-10-11"),
        "849267": ("166089", "Cefpodoxime Proxetil", "2025", "2026-10-21", "2029-10-11"),
        "849268": ("166090", "Ceftazidime", "2025", "2026-10-21", "2029-10-11"),
        "849269": ("166091", "Ceftriaxone sodium", "2025", "2026-10-21", "2029-10-11"),
        "849270": ("166092", "Cefuroxime Axetil", "2025", "2026-10-21", "2029-10-11"),
    },
    "ACS DOBFAR S.p.A., Via Fleming, 2, Verona (VR), 37135, Italy": {
        "835450": ("163720", "Cefazolina", "2025", "2026-04-02", "2029-04-01"),
        "835451": ("163721", "Cefoxitina", "2025", "2026-04-02", "2029-04-01"),
        "835452": ("163722", "Ceftriaxone", "2025", "2026-04-02", "2029-04-01"),
        "835453": ("163723", "Ceftaroline", "2025", "2026-04-02", "2029-04-01"),
        "835454": ("163725", "Cefuroxima", "2025", "2026-04-02", "2029-04-01"),
        "835455": ("163726", "Ceftazidima", "2025", "2026-04-02", "2029-04-01"),
        "835456": ("163727", "Cefepime", "2025", "2026-04-02", "2029-04-01"),
        "835457": ("163730", "Cefotetan", "2025", "2026-04-02", "2029-04-01"),
        "835458": ("163731", "Cefotaxime", "2025", "2026-04-02", "2029-04-01"),
    },
    "ACS Dobfar S.p.A Via Fleming, 2, Verona (VR), 37135, Itlay": {
        "801377": ("141737", "Zavicefta (Avibactam + Ceftazidime)", "2022", "2024-02-22", "2027-02-21"),
    },
    "ACS DOBFAR SpA, Nucleo Industriale Sant’atto, San Nicolò a Tordino, Teramo, 64100, Italy": {
        "835446": ("163542", "Meropenem", "2025", "2026-03-13", "2029-03-12"),
        "835447": ("163543", "Imipenem", "2025", "2026-03-13", "2029-03-12"),
        "835448": ("163544", "Ertapenem", "2025", "2026-03-13", "2029-03-12"),
    },
    "Teva Pharmaceuticals doo, Prilaz baruna Filipovica 25, Zagreb, 10000, Croatia": {
        "819926": ("148424", "Azithromycin Tablets", "2025", "2025-02-07", "2028-02-06"),
        "819952": ("148425", "Azithromycin Capsules", "2025", "2025-02-07", "2028-02-06"),
        "819954": ("148426", "Azithromycin Sterile", "2025", "2025-02-07", "2028-02-06"),
    },
    "Mylan Laboratories Limited (A Viatris Company), 284-B,4th Phase, Bommasandra lndustrial Area, Bommasandra Jigani Link Road, Jigani, Taluk: Anekal-Jigani Hobli, District: Bengaluru Urban, Karnataka - 560105, India.": {
        "839613": ("163316", "Clindamycin (All Dosages)", "2025", "2026-02-17", "2029-02-16"),
        "839614": ("163317", "Tobramycin (All dosages)", "2025", "2026-02-17", "2029-02-16"),
        "839615": ("163318", "Vancomycin Hydrochloride (All dosages)", "2025", "2026-02-17", "2029-02-16"),
    },
    "Mylan Teoranta (Viatris), Coill Rua Industrial Estate, Inverin, Galway, H91 H336, Ireland": {
        "835622": ("163954", "Vancomycin Hydrochloride for Injection", "2025", "2026-05-06", "2029-05-05"),
    },
    "Cipla Limited, SEZ Phase-2 Plot No. 9 & 10, Pharma Zone, Phase-II, Special Economic Zone, Pithampur Dist, Dhar, Madhya Pradesh, 454775, India": {
        "812048": ("148272", "Ciprofloxacin", "2022", "2024-12-17", "2027-12-16"),
        "850230": ("166215", "Fosfomycin", "2025", "2026-11-02", "2029-11-01"),
    },
    "Cipla Limited, Plot 9 & 10, Pharma Zone, Phase - II, Indore Special Economic Zone, Pithampur, Sector -III, Dist. Dhar, Madhya Pradesh, Pin 454775, India": {
        "850231": ("166216", "Nitrofurantoin", "2025", "2026-11-02", "2029-11-01"),
        "850232": ("166217", "Linezolid", "2025", "2026-11-02", "2029-11-01"),
        "850233": ("166218", "Levofloxacin", "2025", "2026-11-02", "2029-11-01"),
    },
    "Cipla Limited, Plot no- S103-105, Verna Industrial estate, Verna, Goa, 403722, India": {
        "821425": ("159960", "Azithromycin", "2022", "2025-05-22", "2028-05-21"),
    },
    # The client page also lists Via Isonzo 71, Latina. The product page names Catania as the site.
    "Wyeth Lederle SRL - a company of Pfizer, Via Franco Gorgone, Catania, 95121, Italy": {
        "819619": ("148423", "Tygacil (Tigecycline)", "2022", "2024-12-18", "2027-12-17"),
    },
    "F. Hoffmann-La Roche AG, Wurmisweg, 4303 Kaiseraugst, Switzerland": {
        "787356": ("139625", "Rocephin", "2025", "2026-11-10", "2029-11-09"),
    },
    "Patheon Inc., 2100 Syntex Court, Mississauga, Ontario, L5N 7K9, Canada": {
        "843867": ("164906", "Gepotidacin", "2025", "2026-08-11", "2029-08-10"),
    },
    "PFIZER IRELAND PHARMACEUTICALS, Ballintaggart, Ringaskiddy, Cork, Dublin, P43 X336, Ireland": {
        "782472": ("148923", "Azithromycin", "2022", "2025-02-05", "2028-02-04"),
    },
    "Antibioticos Do Brasil LTDA., ROD SP-332 - KM 135, Cosmopolis, Sao Paulo, 13151 - 350, Brasil": {
        "810203": ("145093", "Ceftazidime", "2022", "2024-10-03", "2027-10-02"),
    },
}
CERTIFICATES = {
    number: dict(
        zip(("product_id", "model", "edition", "effective_date", "valid_until"), row), manufactured_at=site
    )
    for site, rows in SITES.items()
    for number, row in rows.items()
}

# How many current certificates a search of BSI's public directory showed for each company on REVIEWED,
# with the countries of the certified sites. Company-level context only, never evidence for a site or product.
COMPANY_SEARCH = {
    "cipla": ("Cipla", 7, ("India",)),
    "fresenius-kabi": ("Fresenius Kabi", 19, ("Austria", "Poland", "Portugal")),
    "gsk": ("GSK", 43, ("Algeria", "Canada", "France", "India", "Japan", "Pakistan", "United Kingdom")),
    "pfizer": ("Pfizer", 3, ("Australia", "Ireland", "Italy")),
    "sandoz": ("Sandoz", 16, ("Austria",)),
    "shionogi": ("Shionogi", 2, ("Japan",)),
    "teva": ("Teva", 3, ("Croatia",)),
    "viatris": ("Viatris", 8, ("Australia", "Germany", "India", "Ireland")),
}


def results_url(company=None):
    """BSI's public directory search, for one company or for the whole standard."""
    query = {"companyname": company} if company else {"standard": STANDARD}
    return BASE + "product-directory-results/?" + urlencode(query)


def detail_url(number, product_id):
    return BASE + f"product-directory-details/?license={quote('KM ' + number)}&productid={product_id}"


def certificate_url(number):
    return BASE + "client-directory-certificate/" + quote("KM " + number)
