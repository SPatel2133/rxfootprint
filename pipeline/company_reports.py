"""Public environmental reporting by 30 further antibiotic manufacturers and labelers, read 2026-12-26.

None of them publishes antibiotic discharge results against limits, so none earns a disclosure tier. That
means none was found in the material read, not proof that none exists. A zero liquid discharge (ZLD) claim
is a company statement. It is never evidence that an antibiotic target is met.

Only text copied word for word from a report goes in `quote`. Everything else is our own summary.
"""

REVIEWED = "2026-12-26"


def report(name, country, pattern, note, *, title=None, year=None, url=None, zld=None, coverage=None, parent=None, quote=None):
    """`pattern` matches the start of the FDA registrant name. None marks a labeler with no matched site."""
    return {
        "name": name,
        "hq_country": country,
        "pattern": pattern,
        "channel": "general_esg_only" if url else "none_found",
        "report_title": title,
        "report_year": year,
        "report_url": url,
        "zld_claimed": zld,  # True if the company claims it for any site. None where the review did not record it.
        "facility_coverage_note": coverage,
        "parent_company": parent,
        "note": note,
        "verification_quote": {"text": quote[0], "source_url": quote[1]} if quote else None,
    }


ZYDUS = "https://www.zyduslife.com/investor/admin/uploads/14/2/2025-2026.pdf"
ALEMBIC = "https://alembicpharmaceuticals.com/assets/pdf/reports/sustainability-report-published-in-the-financial-year-2025-26.pdf"
GLAND = "https://glandpharma.com/images/BRSR-FY-2025-26.pdf"
MANKIND = "https://nsearchives.nseindia.com/corporate/MANKIND1_09072026170010_BRSRFY2025_26_sd.pdf"
UNICHEM = "https://www.unichemlabs.com/pdf/annual-reports/2026/Business%20Responsibility%20and%20Sustainability%20Report.pdf"
HETERO = "https://www.hetero.com/pdf/sustainability-report-2024_25.pdf"
CADILA = "https://media.cadilapharma.com/upload/Cadila_Sustainability_Report_FY_2025_26_8bbb3f0ef6.pdf"
GLENMARK = "https://glenmark.b-cdn.net/gpl_pdfs/investors/reports_presentations/Annual%20Report%202025-26%20%28Low%20Version%29.pdf"
RECIPHARM = (
    "https://www.recipharm.com/sites/recipharm-corp/files/recipharm/sustainability/sustainability-reports/"
    "Recipharm_Sustainabilty_report_2025_Signed.pdf"
)

REPORTS = {
    # --- India --------------------------------------------------------------
    "zydus": report(
        "Zydus Lifesciences", "IN", r"zydus lifesciences",
        "No antibiotic effluent limit, PNEC test or result was found in the FY2025-26 report or the last three ESG reports. "
        "The report says zero liquid discharge (ZLD) is in place across operations, but also that one facility has achieved "
        "full ZLD, and it reports 14,30,808 kL of water discharged.",
        title="Integrated Annual Report 2025-26, including BRSR", year="2025-26", url=ZYDUS, zld=True,
        coverage="The one facility with full ZLD is not named. No Zydus site here can be credited with it.",
        quote=("is adopted, with one facility achieving full ZLD.", ZYDUS + "#page=59"),
    ),
    "alembic": report(
        "Alembic Pharmaceuticals", "IN", r"alembic pharmaceuticals",
        "States that treated effluent is tested against PNEC values, but publishes no substances, sites, concentrations, "
        "dates or pass rates. A \"0ppb\" statement covers active ingredient (API) units only.",
        title="Sustainability Report 2025-26", year="2025-26", url=ALEMBIC, zld=True,
        coverage="The ZLD and \"0ppb\" claims cover API units only. They do not cover the Panelav formulation site "
        "(FEI 3004956904). Formulation plants are said to use treated water for gardening.",
        quote=("Testing of treated effluent for antibiotics according to their PNEC values", ALEMBIC + "#page=38"),
    ),
    "gland": report(
        "Gland Pharma", "IN", r"gland pharma",
        "ZLD is claimed at one named facility. No antibiotic effluent limit, PNEC test or result was found in the FY2025-26 "
        "sustainability report or the 2024-25 annual report.",
        title="Business Responsibility & Sustainability Report FY 2025-26", year="2025-26", url=GLAND, zld=True,
        coverage="ZLD is claimed for Pashamylaram (FEI 3009864167) only. Dundigal (FEI 3002647489) falls under the other "
        "sites, which send reverse osmosis rejects to common effluent treatment plants.",
        quote=("The Pashamylaram Facility operates a Zero Liquid Discharge (ZLD) system with complete water recovery and reuse.", GLAND + "#page=23"),
    ),
    "mankind": report(
        "Mankind Pharma", "IN", r"mankind pharma",
        "The annual report mentions AMR testing for antibiotic handling units in one line. It gives no method, limit, PNEC "
        "reference, site or result.",
        title="Business Responsibility & Sustainability Report FY 2025-26", year="2025-26", url=MANKIND, zld=True,
        coverage="ZLD is claimed for API-1, Udaipur and Sikkim. Unit-III, Paonta Sahib (FEI 3009083745) is not among them.",
        quote=(
            "Conducted AMR testing for antibiotic handling units to support regulatory and quality compliance",
            "https://www.mankindpharma.com/wp-content/uploads/2026/07/Mankind-AR-2025-26_Final.pdf#page=42",
        ),
    ),
    "micro-labs": report(
        "Micro Labs", "IN", r"micro labs",
        "No sustainability or ESG report was found. The only ZLD statement found is a November 2026 social media post by the "
        "company about its Puducherry plant. It does not mention antibiotics in effluent.",
        zld=True,
        coverage="The Puducherry post covers neither linked site (Veerasandra, Bengaluru, and Verna, Goa).",
    ),
    "unichem": report(
        "Unichem Laboratories", "IN", r"unichem laboratories",
        "ZLD is claimed for named plants. No antibiotic effluent limit, PNEC test or result was found.",
        title="Business Responsibility and Sustainability Report FY 2025-26", year="2025-26", url=UNICHEM, zld=True,
        coverage="ZLD is claimed for Goa, Roha, Pithampur and Kolhapur. Ghaziabad (FEI 3004082076) is not named.",
        quote=("Zero liquid discharge is implemented at its manufacturing plants located at Goa, Roha, Pithampur & Kolhapur.", UNICHEM + "#page=21"),
    ),
    "hetero": report(
        "Hetero Labs", "IN", r"hetero labs",
        "Reports that 63.03% of treated wastewater went through ZLD systems, 15.94% to common treatment plants and 21.02% to "
        "the sea. No antibiotic effluent limit, PNEC test or result was found in the 2024-25 or 2022-23 reports.",
        title="Sustainability Report 2024-2025", year="2024-25", url=HETERO, zld=True,
        coverage="The shares are for the whole group and are not broken down by site.",
        quote=(
            ("During FY25, 63.03% of treated wastewater was managed through Zero Liquid Discharge systems, 15.94% was routed "
            "to Common Effluent Treatment Plants and the remaining 21.02% was discharged into marine environments in "
            "compliance with applicable regulatory standards."),
            HETERO + "#page=42",
        ),
    ),
    "onesource": report(
        "OneSource Specialty Pharma", "IN", r"onesource specialty pharma",
        "ZLD is claimed for all manufacturing units. No antibiotic effluent limit, PNEC test or result was found in the "
        "FY2025-26 annual report or its ESG supplement.",
        title="Integrated Annual Report FY2025-26, including BRSR", year="2025-26",
        url="https://www.onesourcecdmo.com/wp-content/uploads/2026/08/Integrated-Annual-Report-FY2025-26.pdf", zld=True,
        coverage="The claim covers the Bengaluru beta-lactam site (FEI 3005652193) only by implication. The site is not named.",
        quote=(
            ("Operation of Zero Liquid Discharge (ZLD) systems across manufacturing facilities, supported by effluent and "
            "sewage treatment plants"),
            "https://www.onesourcecdmo.com/wp-content/uploads/2026/10/OneSource-ESG-Supplementary-Report-FY2025-26.pdf#page=27",
        ),
    ),
    "cadila": report(
        "Cadila Pharmaceuticals", "IN", r"cadila pharmaceuticals",
        "ZLD is claimed at some sites. No antibiotic effluent limit, PNEC test or result was found in the FY2025-26 or "
        "FY2024-25 reports. This company is not Zydus Lifesciences, formerly Cadila Healthcare.",
        title="Sustainability Report FY 2025-26", year="2025-26", url=CADILA, zld=True,
        coverage="Dholka (FEI 3007684569) is described as irrigating with treated effluent, not as a ZLD site. The report does "
        "not address antibiotic residues in that water.",
        quote=(
            ("Dholka: At Dholka plant we are utilizing 100 % treated effluent for irrigation purposes to restrict withdrawal "
            "of fresh water for gardening purposes."),
            CADILA + "#page=50",
        ),
    ),
    "jb-chemicals": report(
        "Unique Pharmaceutical Laboratories (formerly J. B. Chemicals)", "IN", r"unique pharmaceutical laboratories",
        "J. B. Chemicals merged into Torrent Pharmaceuticals on 8 July 2026, so the current owner is Torrent. The last J. B. "
        "report claims ZLD at all its facilities. No antibiotic effluent limit, PNEC test or result was found in it or in "
        "Torrent's 2025-26 annual report.",
        title="Business Responsibility & Sustainability Report FY 2025-26", year="2025-26",
        url="https://nsearchives.nseindia.com/corporate/JBCHEPHARM_25052026183655_NSE_BRSR2026.pdf", zld=True,
        coverage="The ZLD claim comes from a company that has since been dissolved. Torrent's own sites are not included here.",
        parent="Torrent Pharmaceuticals Limited (merger effective 8 July 2026)",
        quote=(
            "consequently JB Chemicals stands amalgamated into and with Torrent Pharma and dissolved without being wound up.",
            "https://nsearchives.nseindia.com/corporate/JBCHEPHARM_08072026113021_JB_SE_Intimation_Effective_Date.pdf#page=2",
        ),
    ),
    "encube": report(
        "Encube Ethicals", "IN", r"encube ethicals",
        "No sustainability report was found. The company's prospectus has a short, general ESG section with no statement on "
        "ZLD or on antibiotics in effluent.",
        title="Red Herring Prospectus, 28 November 2026 (ESG section, not a sustainability report)", year="2026",
        url="https://www.encubeethicals.com/assets/ipo/Encube%20Ethicals%20Limited%20-%20RHP.pdf", zld=False,
    ),
    "glenmark": report(
        "Glenmark Pharmaceuticals", "IN", r"glenmark pharmaceuticals limited",
        "The report conflicts with itself on ZLD: every facility except Taloja and Baddi (PDF p. 286), or 3 of 8 facilities "
        "(PDF p. 160). No antibiotic effluent limit, PNEC test or result was found.",
        title="Integrated Annual Report FY2026, including BRSR", year="2025-26", url=GLENMARK, zld=True,
        coverage="Pithampur (FEI 3008565058) is not named as a ZLD site, and the two statements leave its status open.",
        quote=(
            "Glenmark achieved a key milestone by recycling and reusing 84% of the wastewater generated across its Indian operations",
            GLENMARK + "#page=286",
        ),
    ),
    # --- Rest of the world --------------------------------------------------
    "bausch-lomb": report(
        "Bausch + Lomb", "CA", r"bausch & lomb",
        "The report was searched in full. It has no PNEC, AMR or antibiotic discharge data, and covers water only as withdrawal.",
        title="2025 Sustainability Impact Report", year="2025",
        url="https://www.bausch.com/siteassets/pdf/bauschandlomb-sustainability-impact-report-2025.pdf",
        coverage="Bausch Health is a separate registrant and is not included here.",
    ),
    "chartwell": report(
        "Chartwell Pharmaceuticals", "US", r"chartwell (?:operations canada|pharmaceuticals)",
        "No ESG, environmental or AMR publication was found.",
    ),
    "amneal": report(
        "Amneal Pharmaceuticals", "US", r"amneal pharmaceuticals",
        "The report was searched in full. It does not mention PNECs, AMR or antibiotics. Effluent appears only for dissolved "
        "solids sent to common treatment plants.",
        title="2024 Responsible Business Report", year="2024",
        url="https://amneal.com/wp-content/uploads/2025/06/Amneal-Business-responsible-report-2024.pdf",
    ),
    "qilu": report(
        "Qilu Pharmaceutical Group", "CN", r"qilu (?:antibiotics )?pharmaceutical",
        "A 2025 sustainability report exists, but the file could not be opened and its full text was not read. This entry is "
        "provisional.",
        title="2025 Sustainability Report (齐鲁制药集团2025年可持续发展报告)", year="2025",
        url="https://www.qilu-pharma.com/Social_responsibility_deil/7.html",
        coverage="BSI certificates belong to Qilu Antibiotics in Jinan (FEI 3009831352) only. They do not extend to the "
        "group's other sites.",
        parent="Qilu Pharmaceutical Group",
    ),
    "acs-dobfar": report(
        "ACS Dobfar", "IT", r"acs dobfar",
        "No sustainability report with discharge data was found. The environmental policy commits to reducing "
        "active-ingredient discharges to limit resistance, but gives no concentrations, PNECs or compliance rates.",
        title="Environmental Policy, revision 4 (a policy, not a report)", year="2026",
        url="https://www.acsdobfar.it/wp-content/uploads/2026/12/Environmental_Policy_Corporate_WEB_rev_4-ENG.pdf",
        coverage="BSI certificates apply to named products at named sites, not to the whole company.",
    ),
    "ibi-lorenzini": report(
        "Istituto Biochimico Italiano G. Lorenzini (IBI)", "IT", r"istituto biochimico italiano",
        "No ESG or AMR report was found.",
        parent="ACS Dobfar S.p.A. (acquisition announced 22 July 2026)",
        coverage="ACS Dobfar's BSI certificates do not cover the Aprilia site.",
    ),
    "padagis": report(
        "Padagis", "US", r"padagis",
        "No ESG, environmental or AMR publication was found.",
        parent="Altaris (acquired July 2021, current ownership not confirmed)",
    ),
    "baxter": report(
        "Baxter International", "US", r"baxter (?:healthcare corporation|pharmaceuticals india)",
        "The report was searched in full. Antibiotics appear only in a study of outpatient therapy. It has no PNEC, AMR or "
        "antibiotic discharge data.",
        title="2025 Sustainability Report", year="2025",
        url="https://p1.aprimocdn.net/hillrom/2bbfcb40-afcb-48ba-aba6-b46e00ccca9e/Baxter%20-%202025%20Sustainability%20Report%20-%20June%202026_Original%20file.pdf",
    ),
    "b-braun": report(
        "B. Braun", "DE", r"b\. braun",
        "The report was searched in full. It covers wastewater only as legal compliance and reuse, with no PNEC, AMR or "
        "antibiotic data.",
        title="Annual Report 2025, including the sustainability report", year="2025",
        url="https://www.bbraun.com/content/dam/b-braun/master/website-6/en/04_about-us/0401_company/facts-and-figures/2025_B_Braun_Annual_Report.pdf",
        parent="B. Braun SE",
        coverage="No antibiotic here is linked to a B. Braun site.",
    ),
    "civica": report(
        "Civica Rx", "US", None,
        "No environmental or AMR report was found.",
        coverage="A labeler with no linked site. Its contract manufacturers' reporting and certificates are their own.",
    ),
    "sagent": report(
        "Sagent Pharmaceuticals", "US", None,
        "No ESG or AMR report was found.",
        coverage="A labeler with no linked site.",
        parent="Ellimist Singapore Pte. Ltd. (acquired from Nichi-Iko in 2023, current ownership not confirmed)",
    ),
    "wg-critical-care": report(
        "WG Critical Care", "US", None,
        "No ESG or AMR report was found.",
        coverage="A labeler with no linked site.",
    ),
    "epic-pharma": report(
        "Epic Pharma", "US", r"epic pharma",
        "Only the parent's report was found, and it was read in excerpts. They describe general wastewater treatment and reuse, "
        "with no antibiotic or PNEC data.",
        title="Humanwell 2025 ESG Report (人福医药2025年度ESG报告)", year="2025",
        url="https://static.cninfo.com.cn/finalpage/2026-03-31/1225050689.PDF",
        parent="Humanwell Healthcare (Group) Co., Ltd.",
        coverage="A parent-level report. Epic Pharma publishes none that was found.",
    ),
    "frontida": report(
        "Frontida BioPharm", "US", r"frontida biopharm",
        "The parent's web page describes ESG goals and a 2023 greenhouse gas baseline. The part read has no antibiotic, AMR or "
        "PNEC content.",
        title="Environmental, Social and Governance web page (not a report)",
        url="https://adarepharmasolutions.com/about/environmental-social-and-governance/",
        parent="Adare Pharma Solutions (acquired 2021)",
        coverage="A parent-level web page. It does not name the Philadelphia site.",
    ),
    "mitim-recipharm": report(
        "Mitim (Recipharm Brescia)", "IT", r"mitim",
        "The parent describes mass-balance checks at four unnamed antibiotic sites and aims to meet the AMRIA standard by the "
        "end of 2026. It publishes no concentrations, PNEC ratios or site results.",
        title="2025 Recipharm Sustainability Report", year="2025", url=RECIPHARM,
        parent="Recipharm AB",
        coverage="The report does not say whether Brescia is one of the four sites.",
        quote=(
            ("All four relevant sites have implemented continual quality control and measurement of mass effect balance as per "
            "global procedure."),
            RECIPHARM + "#page=29",
        ),
    ),
    "cspc-ouyi": report(
        "CSPC Ouyi Pharmaceutical", "CN", r"cspc ouyi",
        "The parent's report was searched in full. Its AMR section covers research and clinical stewardship, not manufacturing "
        "effluent. It has no PNEC data.",
        title="CSPC 2025 Environmental, Social and Governance Report", year="2025",
        url="https://doc.irasia.com/listco/hk/cspc/annual/2025/esr.pdf",
        parent="CSPC Pharmaceutical Group Limited", coverage="A parent-level report.",
    ),
    "yiling": report(
        "Yiling Pharmaceutical", "CN", r"yiling pharmaceutical",
        "A text search of the parent's report found no mention of antibiotics, resistance or PNECs.",
        title="2025 Environmental, Social and Governance Report", year="2025",
        url="https://cncdn.yiling.com/uploads/2026/04/%E4%BB%A5%E5%B2%AD%E8%8D%AF%E4%B8%9A2025%E5%B9%B4%E5%BA%A6%E7%8E%AF%E5%A2%83%E3%80%81%E7%A4%BE%E4%BC%9A%E5%8F%8A%E6%B2%BB%E7%90%86%E6%8A%A5%E5%91%8A_d202fa3e0d19794.pdf",
        parent="Shijiazhuang Yiling Pharmaceutical Co., Ltd.", coverage="A parent-level report.",
    ),
    "changzhou-pharmaceutical-factory": report(
        "Changzhou Pharmaceutical Factory", "CN", r"changzhou pharmaceutical factory",
        "The parent's 2025 report was read in excerpts, which cover chemical oxygen demand and ammonia nitrogen. A full search "
        "of its 2024 English report found no mention of antibiotics or PNECs.",
        title="Shanghai Pharmaceuticals 2025 Sustainability / ESG Report", year="2025",
        url="https://www.sphchina.com/attached/files/report/2025ESG_CN.pdf",
        parent="Shanghai Pharmaceuticals Holding Co., Ltd.", coverage="A parent-level report.",
    ),
}
# Certificates BSI's directory lists under these names were not counted. The reviewed ones are at the sites in
# reference_data.BSI_SITES.
CERTIFIED_NOT_COUNTED = {"acs-dobfar", "qilu"}
# No directory search was made under these names, so the absence of a certificate is unknown.
BSI_NOT_SEARCHED = {
    "micro-labs", "unichem", "onesource", "cadila", "jb-chemicals", "encube", "glenmark", "wg-critical-care", "frontida",
}
