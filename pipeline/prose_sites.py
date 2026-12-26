"""Label text that names a maker and a place matching exactly one registered factory.

Many labels declare no establishment ID but print "Manufactured by: Unichem Laboratories, Ghaziabad 201003,
India". Each rule below pairs such a statement with the only active FDA registration for that firm and place
that is registered for manufacture. The rules were read by hand against FDA's registration file on
2026-12-26. On labels that also declare a finished-dose site by ID, that site was among the declared ones for
all 128 products a rule matched. Only 19 of the 45 factories could be checked that way, and 20 of those 128
labels declare a second site, so the check cannot show that a printed maker is the only one.

A match is a lead, not a link by ID. It never sets an EPA or regional flag, a tier or a certificate, and it
never makes a product an option. Head offices, distributors and firms with several plants in one place have
no rule. Do not add one without checking every registered site of that firm.

Apotex Inc. has no rule. "Toronto, Ontario, Canada M9L 1T9" is its company address. 51407-321 prints it but
declares manufacture in Richmond Hill, and 60505-4775 prints it but lists only the Etobicoke site.
"""

import re
import unicodedata

LINKAGE = "SPL_PROSE_UNIQUE_FEI"
CITY = "firm+city"
# (pattern for the folded statement, FEI, what identifies the site, match level)
RULES = [
    (r"acs dobfar.*via alessandro fleming.*verona", "3002807084", "street + city + postal 37135", CITY),
    (r"fareva mirabel.*riom", "1000173162", "street + city + postal 63200", CITY),
    (r"woodstock sterile solutions.*woodstock", "1419377", "city + state; only Woodstock Sterile Solutions site registered", CITY),
    (r"padagis,? yeruham", "3001904238", "city; only Padagis site in Israel", CITY),
    (r"rafarm s\.a.*attiki", "3009592290", "region Attiki; only Rafarm site registered", "firm+region"),
    (r"patheon inc.*whitby", "3003516812", "city + postal L1N 5Z5; other Patheon Inc. Ontario sites are in Mississauga and Milton", CITY),
    (r"pliva hrvatska.*zagreb", "3002807904", "city; the other Pliva site is in Prigorje Brdovecko and registered for API only", CITY),
    (r"teva czech industries.*opava", "1000282452", "city; only Teva Czech site", CITY),
    (r"norton healthcare.*runcorn", "3003925187", "city + postal WA7 3FA", CITY),
    (r"watson pharma private.*verna", "3005719315", "city + postal 403722; the other Watson Pharma site is in Ambernath and registered for analysis only", CITY),
    (r"teva pharmaceutical ind.*kfar saba", "3002721084", "city + postal 4410202", CITY),
    (r"ani pharmaceuticals, inc.*baudette", "2111358", "city + state; three Baudette addresses share one FEI", CITY),
    (r"apl strangnas", "3006524831", "street + city", CITY),
    (r"alembic.*derma division.*karakhadi", "3013826490", "division name + postal 391450; other Alembic Vadodara sites are API or formulation divisions", "firm+named division"),
    (r"aucta pharmaceuticals.*piscataway", "3015204529", "city + state; the Basking Ridge site is analysis only", CITY),
    (r"bausch health companies.*laval", "3002807186", "city + postal H7L 4A8; the other Canadian site is in Steinbach", CITY),
    (r"celltrion pharm.*cheongju", "3012279978", "street + city + postal 28117", CITY),
    (r"changzhou pharmaceutical factory", "3002806661", "street + city + postal 213018", CITY),
    (r"encube ethicals.*madkaim", "3005669319", "plot + city; label says Pvt. Ltd., register says Limited", CITY),
    (r"esjay pharma private.*kanchipuram", "3027393896", "city + postal 602117", CITY),
    (r"everest life sciences.*plainsboro", "2243092", "city + state + postal 08536", CITY),
    (r"groupe parima.*montreal", "3003773810", "city + postal H4S 1X6", CITY),
    (r"hikma farmaceutica.*terrugem", "3002807173", "street + city + postal 2705-906; only Hikma site in Portugal", CITY),
    (r"hikma pharmaceuticals.*amman", "3002806351", "city + P.O. Box 182400; only Hikma site registered in Jordan", CITY),
    (r"hovione farmaciencia.*loures", "3002807208", "street + city + postal 2674-506", CITY),
    (r"inforlife.*campascio", "3004537783", "city; only InfoRLife site registered", CITY),
    (r"switzerland by: inforlife", "3004537783", "country only; the only InfoRLife site registered anywhere", "firm+country"),
    (r"kavis pharma.*sugar land", "1610608", "city + state", CITY),
    (r"mankind pharma.*paonta sahib", "3009083745", "city + postal 173025; only Paonta Sahib unit registered", CITY),
    (r"novartis manufacturing nv.*puurs", "3002037047", "city", CITY),
    (r"onesource.*sterile product division.*560076", "3003813519", "division name + postal; the Beta Lactam Division shares the postal code", "firm+named division"),
    (r"qilu antibiotics pharmaceutical.*jinan", "3009831352", "exact legal entity + city + postal 250105", CITY),
    (r"saptalis pharmaceuticals llc.*hauppauge", "3012152381", "city + state; two Hauppauge addresses share one FEI", CITY),
    (r"savior lifetec.*4f.*chuangye", "3006415014", "street address 4F, 12 & 16, Chuangye Rd.; the other Tainan site is on Nanke 6th Rd.", "firm+street"),
    (r"siegfried el masnou", "3002894596", "city", CITY),
    (r"steri-pharma.*syracuse", "3008585015", "city + state", CITY),
    (r"steriscience.*daniszewska", "3009685660", "street + city", CITY),
    (r"unichem.*ghaziabad(?!.*(pilerne|goa))", "3004082076", "city + postal 201003", CITY),
    (r"usv private limited.*daman", "3004086192", "city + postal 396210", CITY),
    (r"yiling pharmaceutical ltd.*shijiazhuang", "3011640199", "street + city + postal 050035", CITY),
    (r"yung shin.*(tachia|taichung)", "3002808536", "city + postal 43769; both Taichung addresses share one FEI", CITY),
    (r"zambon switzerland.*cadempino", "3002807274", "street + city", CITY),
    (r"zhejiang jingxin.*312500", "2000033505", "province + postal 312500; only Zhejiang Jingxin site registered", CITY),
    (r"balkanpharma-dupnitsa", "3009526337", "city + postal 2600", CITY),
    (r"nanjing king-friend.*16 xuefu road", "3010625707", "street address No. 16 Xuefu Road; the other Nanjing site is API only at MA010-1", "firm+street"),
    (r"swiss pharmaceutical co\.? ?(ltd|inc).*tainan", "3011773475", "city + postal 74442", CITY),
]
PATTERNS = [(re.compile(pattern), fei, basis, level) for pattern, fei, basis, level in RULES]


def fold(text):
    """Lowercase without accents."""
    return "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c)).lower()


def lookup(text):
    """(fei, basis, level) for one maker statement, or None. Two rules never both apply to a usable statement."""
    folded = fold(text)
    found = [(fei, basis, level) for pattern, fei, basis, level in PATTERNS if pattern.search(folded)]
    return found[0] if len(found) == 1 else None


def match(statement, makers):
    """The one factory a product's label text points to.

    `statement` is label_prose's agreed maker. `makers` holds every "manufactured by" text on the labels. All
    of them must point to the same factory, because a shared label can name a second plant for another form.
    """
    if not statement or statement["role"] != "manufactured_by" or not (found := lookup(statement["text"])):
        return None
    if any((other := lookup(text)) is None or other[0] != found[0] for text in makers):
        return None
    return {"fei": found[0], "match_basis": found[1], "match_level": found[2], "statement": statement["text"]}
