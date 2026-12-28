"""Reviewed evidence about places near drug manufacturing, published as communities.json.

This layer is separate from reference_data.HOTSPOTS. It sets no tier, flag or alternative on any factory or product.
"""

if __package__:
    from . import reference_data as ref
else:
    import reference_data as ref

REVIEWED = "2026-12-27"
EVIDENCE_KINDS = (
    "manufacturing_watershed",
    "manufacturing_effluent",
    "mixed_watershed",
    "regulatory_cleanup",
    "mixed_river_burden",
    "regulatory_records",
)
# Section anchors on the page that shows these records. No community ID may reuse one.
HOTSPOT_ANCHORS = (
    "regions",
    "global-rivers",
    "pathway",
    "methodology",
    "who-levels",
    "sources",
    "reuse",
    "glossary",
    "policy",
    "open-data",
)
UNLINKED = "not linked to any factory in this dataset"
NOT_ATTRIBUTED = "this regional evidence cannot be attributed to one listed factory."
PUBMED = ref.PUBMED
PMC = "https://pmc.ncbi.nlm.nih.gov/articles/"
WILKINSON = "Wilkinson et al. (2022), PNAS"
WILKINSON_URL = "https://doi.org/10.1073/pnas.2113947119"
WILKINSON_AREAS = 137
OPTIONAL = ("location", "pmid", "pmcid", "data_url", "cumulative_mean_ng_l", "cumulative_max_ng_l")


def study(source_id, citation, url, basis, finding, year=None, matrix=None, api=None, amount=None, **extra):
    """One reviewed source. Only `amount` is a single-drug concentration in water, in ng/L."""
    unknown = set(extra) - set(OPTIONAL)
    if unknown:
        raise ValueError(f"Unknown study fields: {sorted(unknown)}")
    return dict(
        source_id=source_id,
        citation=citation,
        url=url,
        finding=finding,
        basis_reviewed=basis,
        sampling_year=year,
        matrix=matrix,
        measured_api=api,
        measured_ng_l=amount,
        **extra,
    )


def record(slug, name, region, country, point, basis, kind, feis, contaminants, summary, studies, **extra):
    lat, lng = point or (None, None)
    return dict(
        id=slug,
        name=name,
        region=region,
        country=country,
        lat=lat,
        lng=lng,
        coord_basis=basis,
        evidence_kind=kind,
        feis=feis.split(),
        key_contaminants=contaminants,
        summary=summary,
        studies=studies,
        **extra,
    )


def liu_2023(finding, matrix, **extra):
    """One paper that sampled several regions. Each community cites its own result."""
    return study(
        "liu_2023", "Liu et al. (2023), PLOS ONE", PMC + "PMC9858356/", "full_text", finding,
        "2020–2021", matrix, pmcid="PMC9858356", **extra,
    )


MANUFACTURING = [
    record(
        "sava_zapresic", "Sava River at Zaprešić–Zagreb", "Zagreb County", "HR", (45.86, 15.80),
        "Approximate area marker, Zaprešić–Zagreb", "manufacturing_watershed",
        "3002837900 3010630287 3002807904",
        ["Azithromycin", "Macrolide synthesis by-products"],
        "Researchers found very high macrolide levels in effluent from an unnamed azithromycin manufacturer about 25 km "
        "northwest of Zagreb, and resistance genes in Sava sediment below the outfall. The studies do not name the company, "
        "Zagreb municipal wastewater also carries macrolides, and " + NOT_ATTRIBUTED,
        [
            study(
                "bielen_2017", "Bielen et al. (2017), Water Research", PUBMED + "28923406/", "abstract",
                "Azithromycin plus two synthesis by-products reached 10.5 mg/L in effluent. Total concentrations reached "
                "30 µg/L in the river. (Sum of three compounds, not a single-API concentration.)",
                None, "Treated effluent; river water", pmid="28923406",
            ),
            study(
                "milakovic_2019", "Milaković et al. (2019), Environment International",
                "https://doi.org/10.1016/j.envint.2018.12.050", "full_text",
                "23,685 µg/kg azithromycin in river sediment at the outfall in summer, against below detection 7.5 km "
                "upstream. Sediment concentration (dry weight), not water ng/L.",
                "2016", "River sediment", "Azithromycin",
            ),
            study(
                "gonzalez_plaza_2017", "González-Plaza et al. (2017), Frontiers in Microbiology", PMC + "PMC5776109/",
                "full_text", "Antibiotic resistance genes were found in effluent and downstream Sava sediment.",
                "2016", "Effluent and river sediment", pmcid="PMC5776109",
            ),
            study(
                "senta_2019", "Senta et al. (2019), Environmental Science & Technology", PUBMED + "31244064/", "abstract",
                "Azithromycin-related compounds reached 25 µg/L across Zagreb municipal wastewater influent and effluent.",
                None, "Municipal wastewater (Zagreb)", pmid="31244064",
            ),
        ],
    ),
    record(
        "shijiazhuang", "Wangyang and Hutuo Rivers, Shijiazhuang", "Hebei", "CN", (38.02, 114.68),
        "Approximate area marker, Shijiazhuang", "manufacturing_watershed",
        "2000021110 3011640199 3007221763",
        ["Benzylpenicillin (penicillin G)", "Oxytetracycline", "Quinolones"],
        "Studies near Shijiazhuang measured penicillin G below a production plant (not among our three listed sites) and very "
        "high oxytetracycline in the Wangyang River. City wastewater and farming also contribute, and " + NOT_ATTRIBUTED,
        [
            study(
                "li_2008", "Li et al. (2008), Water Research", PUBMED + "17675133/", "full_text",
                "River maximum about 5 km from the discharge; treated effluent reached 1.68 µg/L. The sampled plant belongs "
                "to North China Pharmaceutical Group, which is not one of the three listed sites here.",
                "2004–2005", "River water", "Benzylpenicillin", 350,
                location="Wangyang River, ~5 km from discharge", pmid="17675133",
            ),
            study(
                "jiang_2014", "Jiang et al. (2014), Chemosphere", PUBMED + "25048915/", "abstract",
                "Authors describe the Wangyang as a sewage-receiving river and also cite aquaculture.",
                None, "River water", "Oxytetracycline", 360_000, location="Wangyang River area", pmid="25048915",
            ),
            study(
                "zhao_2024", "Zhao et al. (2024), Journal of Environmental Sciences", PUBMED + "38802230/", "abstract",
                "Total quinolones reached 4,398 ng/L; wastewater treatment plants were the main source. (Sum of quinolones, "
                "not a single API.)",
                "2020–2021", "Urban river water", pmid="38802230",
            ),
            liu_2023(
                "Of the four receiving waters studied, the Hutuo River had the lowest antibiotic contamination.",
                "Plant effluent and Hutuo River",
            ),
            study(
                "miao_2021", "Miao et al. (2021), Antibiotics", PMC + "PMC8614685/", "full_text",
                "Higher abundance of resistance genes downstream of a veterinary-antibiotic plant.",
                None, "River water and soil", pmcid="PMC8614685",
            ),
        ],
    ),
    record(
        "taizhou_bay_linhai", "Taizhou Bay and Linhai", "Zhejiang", "CN", (28.70, 121.55),
        "Approximate area marker, Linhai–Taizhou Bay", "manufacturing_watershed",
        "3025372239 3003999190 3008828051 3009065969 3013738987",
        ["Ciprofloxacin", "Total antibiotics"],
        "Researchers measured antibiotics in effluent from a Linhai pharmaceutical base and high total antibiotics in Taizhou "
        "Bay. Fish farming and household wastewater also contribute, and " + NOT_ATTRIBUTED,
        [
            liu_2023(
                "Receiving water was the most contaminated of four studied, but did not correlate with the sampled plant "
                "effluent.",
                "Treated effluent", api="Ciprofloxacin", amount=33.58, location="Linhai pharmaceutical base",
            ),
            # The abstract gives one named-drug figure under a contradictory name. It is left out on purpose.
            study(
                "wang_2022", "Wang et al. (2022), Environmental Science and Pollution Research", PUBMED + "35737266/",
                "abstract",
                "Total antibiotics reached 26,531 ng/L in the bay; authors cite industry, residents and mariculture. (Sum of "
                "antibiotics; individual compound mislabeled in abstract is omitted.)",
                None, "Coastal bay and inflowing river", pmid="35737266",
            ),
        ],
    ),
    record(
        "us_pharma_wwtps", "US treatment plants receiving drug-factory wastewater", "New York and national network", "US",
        None, None, "manufacturing_effluent", "",
        ["Metaxalone", "Oxycodone", "Fluconazole"],
        "USGS found far higher drug levels leaving treatment plants that receive pharmaceutical factory wastewater. The "
        f"studies do not name the factories, so this evidence is {UNLINKED}.",
        [
            study(
                "phillips_2010", "Phillips et al. (2010), Environmental Science & Technology",
                "https://doi.org/10.1021/es100356f", "full_text",
                "Two plants taking about 20% of their flow from formulation facilities had 10–1,000 times higher drug levels "
                "than typical effluent. Oxycodone reached 1,700 µg/L.",
                "2004–2009", "Treatment plant effluent", "Metaxalone", 3_800_000,
                location="Site NY3, New York (unnamed)", pmid="20521847", pmcid="PMC2893609",
            ),
            study(
                "scott_2018", "Scott et al. (2018), Science of the Total Environment",
                "https://doi.org/10.1016/j.scitotenv.2018.04.160", "abstract",
                "33 drugs were substantially higher at plants receiving factory discharge, versus a 175 ng/L maximum at "
                "control sites. Value, compound and year verified in the linked USGS data release.",
                "2013", "Treatment plant effluent", "Fluconazole", 555_000,
                location="Site P07, EPA Region 2 (unnamed)", pmid="29704718", data_url="https://doi.org/10.5066/F7TD9WMF",
            ),
        ],
    ),
    record(
        "mx_toluca_lerma", "Toluca–Lerma corridor", "Estado de México", "MX", (19.2879, -99.6532),
        "factories.json postal point", "manufacturing_effluent", "3002808161 3002808102",
        ["Diclofenac", "Ibuprofen", "Naproxen", "Paracetamol"],
        "Effluent from an unnamed Toluca painkiller plant held drugs at milligram-per-liter levels and harmed fish embryos in "
        "the lab. Separate work found antibiotic-resistant bacteria across the Lerma basin from many possible sources, and "
        + NOT_ATTRIBUTED,
        [
            study(
                "sanjuan_reyes_2020", "SanJuan-Reyes et al. (2020), Environmental Research",
                "https://doi.org/10.1016/j.envres.2019.108992", "abstract",
                "Diclofenac, ibuprofen, naproxen and paracetamol were found at 1.09–2.68 mg/L combined. The effluent caused "
                "malformations in carp embryos.",
                None, "Plant effluent (treatment status not stated in abstract)",
                location="Unnamed NSAID plant, Toluca", pmid="31830696",
            ),
            study(
                "tapia_arreola_2022", "Tapia-Arreola et al. (2022), Int. J. Environ. Res. Public Health",
                "https://doi.org/10.3390/ijerph192113988", "full_text",
                "Resistant bacteria and resistance genes were found across 20 sites in the Lerma basin. Sources include "
                "farming, sewage and industry. No drug concentrations were measured.",
                "2021", "River, lake and reservoir water", pmid="36360888", pmcid="PMC9657182",
            ),
        ],
    ),
]

MIXED = [
    record(
        "lianyungang", "Lianyungang", "Jiangsu", "CN", (34.66, 119.21), "Approximate area marker, Lianyungang",
        "mixed_watershed",
        "3011860409 3007373503 3008316144 3003015655 3003404148 3007086869 3006689263 3005460102",
        ["Antibiotics (unnamed APIs)"],
        "One study linked antibiotics in effluent from an unnamed Lianyungang plant to those in its receiving river. The plant "
        "is unnamed, and " + NOT_ATTRIBUTED,
        [
            liu_2023(
                "Sampled one unnamed antibiotic/API plant on the Paitan River; effluent correlated with the receiving water "
                "(r = 0.783). Individual ng/L values are omitted due to table discrepancies in the paper.",
                "Plant effluent and Paitan River",
            ),
            study(
                "xu_2023", "Xu et al. (2023), Environmental Science and Pollution Research",
                "https://doi.org/10.1007/s11356-023-27500-5", "full_text",
                "Sampled six coastal points in November 2021 (reviewed via preprint).",
                "2021", "Coastal water (6 sites)",
            ),
        ],
    ),
    record(
        "dhaka_gazipur_narayanganj", "Turag, Balu and Buriganga Rivers", "Dhaka Division (Gazipur–Narayanganj)", "BD",
        (23.88, 90.40), "Approximate area marker, Gazipur–Dhaka", "mixed_watershed",
        "3008763868 3014008486 3015523180 3014835149 3003670128",
        ["Streptomycin", "Metronidazole", "Ciprofloxacin", "Levofloxacin"],
        "Dhaka's rivers contain several antibiotics, and resistant bacteria were found near anonymous drug plants in Gazipur "
        "and Narayanganj. Sewage and hospital wastewater are major sources, and " + NOT_ATTRIBUTED,
        [
            study(
                "hossain_2026", "Hossain et al. (2026), J. Hazard. Mater.: Organics",
                "https://doi.org/10.1016/j.hazmo.2026.100029", "abstract",
                "Ciprofloxacin was 12–470 ng/L across the three rivers. The Buriganga was worst, from municipal and hospital "
                "wastewater.",
                None, "River water", "Streptomycin", 2700, location="Balu River",
            ),
            study(
                "salma_2025", "Salma et al. (2025), Chemosphere", PUBMED + "39675576/", "abstract",
                "Levofloxacin reached 710 ng/L.",
                "2019–2020", "River water", "Metronidazole", 970, location="Buriganga River", pmid="39675576",
            ),
            study(
                "fuad_2026", "Fuad et al. (2026), Scientific Reports", PMC + "PMC13187326/", "full_text",
                "Resistant E. coli found near six anonymous plants in Gazipur, Tongi, Narayanganj and Savar. The plants are "
                "unnamed.",
                None, "Pharma treatment-plant effluent and nearby water", pmcid="PMC13187326",
            ),
            study(
                "neelotpol_2026", "Neelotpol et al. (2026), Scientific Reports", PMC + "PMC13069022/", "full_text",
                "Measured heavy metals only; no drugs measured.",
                "2024–2025", "River water (Turag, Shitalakshya)", pmcid="PMC13069022",
            ),
        ],
    ),
    record(
        "sabarmati_ahmedabad", "Sabarmati River, Ahmedabad", "Gujarat", "IN", (23.02, 72.57),
        "Approximate area marker, Ahmedabad", "mixed_watershed",
        "3010661577 3008223599 3004011473 3002984011 3003157498 3014595023 3010254278 3007684569 3008725987 3012520698 "
        "3007938603 3006026405 3007621329 3004610460 3017573557 3008957483 3022238550 3012977526 3007869619 3008449456 "
        "3013353854 3004161218",
        ["Ciprofloxacin"],
        "Ciprofloxacin reached 9 µg/L in the Sabarmati River, with no clear difference between sampling sites. Treatment "
        "plants and hospitals line the river, most listed factories lie outside the city (Sanand, Matoda, Changodar) with no "
        "confirmed discharge link, and " + NOT_ATTRIBUTED,
        [
            study(
                "kalugendo_2025", "Kalugendo et al. (2025), Cleaner Water",
                "https://doi.org/10.1016/j.clwat.2025.100128", "abstract",
                "Maximum ciprofloxacin reported; the study found no significant difference between sampling sites.",
                None, "River water", "Ciprofloxacin", 9000,
            ),
        ],
    ),
    record(
        "bengaluru_urban", "Bengaluru urban lakes and waterways", "Karnataka", "IN", (12.90, 77.65),
        "Approximate area marker, Bengaluru", "mixed_watershed",
        "3004495158 3002806691 3009310198 3007648351 1000172912 3013637926 3007512701 3005652193 3003813519 3006076314 "
        "3005857289 3010164491 3003981475",
        ["Sulfamethoxazole"],
        "Antibiotics were found across Bengaluru's lakes, wells and treatment plants. Sampling covered city water, not factory "
        "discharges, and " + NOT_ATTRIBUTED,
        [
            study(
                "divya_2025", "Divya et al. (2025), Scientific Reports", PMC + "PMC12578995/", "full_text",
                "August–September 2024 peak across city water sampling sites.",
                "2024", "Urban water (site W11)", "Sulfamethoxazole", 20_197, pmcid="PMC12578995",
            ),
            study(
                "brauns_2024", "Brauns et al. (2024), Environmental Pollution", PUBMED + "39293652/", "abstract",
                "125 contaminants detected across city surface, ground and tap water.",
                None, "Surface, ground and tap water", pmid="39293652",
            ),
        ],
    ),
    record(
        "xiaoqing_jinan", "Xiaoqing River, Jinan", "Shandong", "CN", (36.70, 117.10), "Approximate area marker, Jinan",
        "mixed_watershed", "3003802432 3009831352 3014576629 3004229375",
        ["Total antibiotics"],
        "Antibiotics were highest in the Jinan stretch of the Xiaoqing River, where the study examined sewage plants as "
        "sources. T" + NOT_ATTRIBUTED[1:],
        [
            study(
                "ci_2021", "Ci et al. (2021), Environ. Sci. Pollut. Res.", PUBMED + "33453030/", "abstract",
                "Total antibiotics up to 832.4 ng/L; the study modelled four sewage plants as sources.",
                None, "River water", pmid="33453030",
            ),
        ],
    ),
    record(
        "yangtze_wuhan", "Yangtze River drinking-water sources, Wuhan", "Hubei", "CN", (30.55, 114.35),
        "Approximate area marker, Wuhan", "mixed_watershed", "3010163919 3004202226",
        ["Tetracycline"],
        "Antibiotics were found in Wuhan's drinking-water sources, and a related study points mainly to farming. T"
        + NOT_ATTRIBUTED[1:],
        [
            study(
                "jiang_2023", "Jiang et al. (2023), Environmental Research", PUBMED + "37813139/", "abstract",
                "Tetracycline detected in Wuhan drinking-water source sampling. A related Wuhan study points mainly to "
                "farming as the largest source.",
                None, "Drinking-water sources", "Tetracycline", 1708.33, pmid="37813139",
            ),
        ],
    ),
    record(
        "lambro_olona_milan", "Lambro–Olona basin, Milan", "Lombardy", "IT", (45.55, 9.15),
        "Approximate area marker, north Milan–Monza", "mixed_watershed",
        "3004762406 3003065803 3001624853 3002807647 3004504760 3005261529 1196 3003726937 3002807440 3002806461 "
        "1000330416",
        ["Paracetamol", "Mixed pharmaceuticals"],
        "Drugs are widespread in the Lambro River around Milan, and researchers traced them mainly to household wastewater. T"
        + NOT_ATTRIBUTED[1:],
        [
            study(
                "castiglioni_2018", "Castiglioni et al. (2018), Water Research", PUBMED + "29306200/", "abstract",
                "Drug pollution was traced mainly to domestic wastewater, not industry.",
                None, "Lambro River, wastewater and groundwater", pmid="29306200",
            ),
            study(
                "calamari_2003", "Calamari et al. (2003), Environmental Science & Technology",
                "https://doi.org/10.1021/es020158e", "abstract", "Drug concentrations ranged from 0.1 to 250 ng/L.",
                None, "Po and Lambro Rivers",
            ),
            study(
                "ferrari_2011", "Ferrari et al. (2011), Journal of Toxicology", PMC + "PMC3175726/", "full_text",
                "Basin-wide maximum across the Po basin, not specific to the Lambro.",
                "2006–2007", "Po basin surface water", "Paracetamol", 3590, pmcid="PMC3175726",
            ),
        ],
    ),
    record(
        "jo_zarqa", "Zarqa River basin", "Amman–Zarqa", "JO", (32.2154, 35.8907), "Study SI Table S1, Military station",
        "mixed_watershed", "3002806351 3005430844",
        ["Ofloxacin", "Carbamazepine"],
        "The basin holds about 60% of Jordan's people and 85% of its industry, and its river carries antibiotics and other "
        "drugs. The authors point mainly to treated and untreated wastewater, not to drug factories, and " + NOT_ATTRIBUTED,
        [
            study(
                "zarqa_2021",
                "'Pharmaceutical and Antibiotic Pollutant Levels in Wastewater and the Waters of the Zarqa River, Jordan' "
                "(2021), Applied Sciences",
                "https://doi.org/10.3390/app11188638", "full_text",
                "Ofloxacin was 334–595 ng/L and carbamazepine 800–2,700 ng/L in the river. Treated effluent held 2,300–2,600 "
                "ng/L total antibiotics. One sampling event.",
                None, "River water", "Ofloxacin", 595, location="Military station, 47.7 km below As-Samra",
            ),
            study(
                "al_mashaqbeh_2024", "Al-Mashaqbeh et al. (2024), Science of the Total Environment",
                "https://doi.org/10.1016/j.scitotenv.2024.173634", "abstract",
                "Influent to a wetland trial held individual drugs at 275–2,000 µg/L. The abstract does not say whether drugs "
                "were spiked.",
                None, "Pharmaceutical industry wastewater, treatment trial influent", pmid="38823717",
            ),
        ],
    ),
    record(
        "tr_ergene", "Ergene River basin (Çerkezköy–Çorlu–Saray)", "Tekirdağ, Thrace", "TR", (41.4253, 27.9125),
        "Wilkinson Dataset S2, Saray site 4", "mixed_watershed", "3009864318",
        ["Naproxen", "Mixed pharmaceuticals"],
        "Three studies found drugs or other micropollutants in the Ergene, which irrigates Thrace farmland. Inputs mix sewage, "
        "textiles, chemicals, farming and drug making, so " + NOT_ATTRIBUTED,
        [
            study(
                "dokmeci_2013", "Dökmeci et al. (2013), Global NEST Journal", "https://doi.org/10.30955/gnj.001011",
                "full_text",
                "Naproxen, salicylic acid and caffeine all peaked at W4. Authors list drug makers among about 190 other plants "
                "and municipal inputs.",
                "2009", "River water", "Naproxen", 13.58,
                location="W4 Velimeşe, nearest the Çerkezköy industrial zone outlet",
            ),
            study(
                "emadian_2021", "Emadian et al. (2021), Science of the Total Environment",
                "https://doi.org/10.1016/j.scitotenv.2020.143656", "abstract",
                "165 of 222 micropollutants were detected in 300 samples from 75 locations, up to 1,824.55 µg/L. The abstract "
                "does not name that compound.",
                "2017–2018", "River water", pmid="33261876",
            ),
            study(
                "wilkinson_2022", WILKINSON + ", Saray campaign", PMC + "PMC8872717/", "full_text",
                "Nine Ergene sites averaged 5.87 µg/L across all measured drugs (maximum 15.6 µg/L).",
                "2018", "River water", pmcid="PMC8872717", cumulative_mean_ng_l=5870, cumulative_max_ng_l=15_600,
            ),
        ],
    ),
]

CLEANUPS = [
    record(
        "pr_barceloneta_karst", "Barceloneta and the North Coast Karst Aquifer", "Puerto Rico", "US", (18.4700, -66.5582),
        "Census internal point, Barceloneta Municipio", "regulatory_cleanup", "2627208",
        ["Carbon tetrachloride", "Chlorinated VOCs", "Benzene", "Chlorobenzene"],
        "Solvent leaks and landfilled waste from decades of drug manufacturing contaminated groundwater in this karst area, "
        "and EPA cleanup continues at the Upjohn site. These records concern industrial solvents, not drug residues, and "
        "mostly predate today's operators.",
        [
            study(
                "epa_upjohn_superfund", "US EPA, Upjohn Facility Superfund profile (PRD980301154)",
                "https://cumulis.epa.gov/supercpad/SiteProfiles/index.cfm?fuseaction=second.cleanup&id=0202480", "full_text",
                "About 15,300 gallons of waste including carbon tetrachloride leaked from an underground tank in 1982. On the "
                "NPL since September 1984; pump-and-treat continues.",
                None, "Soil and groundwater",
            ),
            study(
                "epa_upjohn_npl", "US EPA, NPL Site Narrative for Upjohn Facility",
                "https://semspub.epa.gov/work/02/363609.pdf", "full_text",
                "At listing, a public well serving more than 12,000 people was less than one mile away.",
            ),
            study(
                "yu_2015", "Yu et al. (2015), Science of the Total Environment",
                "https://doi.org/10.1016/j.scitotenv.2014.12.031", "abstract",
                "319 of 615 sampling sites (52%) had chlorinated VOCs above the drinking-water limit. One of two clusters was "
                "near the Upjohn site.",
                "1982–2013", "Karst groundwater", pmid="25522355", pmcid="PMC4330126",
            ),
            study(
                "epa_pfizer_barceloneta", "US EPA, RCRA cleanup: Pfizer Pharmaceuticals, Barceloneta",
                "https://www.epa.gov/hwcorrectiveactioncleanups/"
                "hazardous-waste-cleanup-pfizer-pharmaceuticals-llc-barceloneta-puerto",
                "full_text",
                "Benzene and chlorobenzene at a former tank farm. EPA says the remainder is not anticipated to pose "
                "unacceptable risk under industrial use.",
            ),
            study(
                "epa_barceloneta_landfill_1998", "US EPA news release 98033 (1998), Barceloneta Landfill",
                "https://www.epa.gov/archive/epapages/newsroom_archive/newsreleases/fe77e8fbf023a5d785257266006f5f03.html",
                "full_text",
                "The municipal landfill also accepted industrial and pharmaceutical wastes, which contaminated soils and "
                "groundwater. Several drug makers joined the cleanup settlement.",
            ),
        ],
    ),
    record(
        "pr_caguas", "Caguas", "Puerto Rico", "US", (18.2406, -66.0179), "factories.json facility point",
        "regulatory_cleanup", "3009993897",
        ["1,2-DCA", "1,2-DCP", "PCE", "Chloroform"],
        "EPA oversees groundwater cleanup at this plant for industrial solvents left by earlier owners, predating Neolpharma's "
        "2012 acquisition. A 2010 assessment found no significant health risk because no complete exposure pathway existed. "
        "These records concern solvents, not drug residues.",
        [
            study(
                "epa_neolpharma_caguas", "US EPA, RCRA cleanup: Neolpharma / PBG Puerto Rico, Caguas (PRD090378225)",
                "https://www.epa.gov/hwcorrectiveactioncleanups/"
                "hazardous-waste-cleanup-neolpharma-inc-pbg-puerto-rico-llc-caguas-puerto",
                "full_text",
                "1,2-DCA, 1,2-DCP, PCE and chloroform are consistently found, from historical operations before Neolpharma "
                "bought the plant in 2012. Final remedy selection is pending.",
                "2005–2024", "Groundwater",
            ),
        ],
    ),
    record(
        "pr_gurabo", "Gurabo (Mamey Ward)", "Puerto Rico", "US", (18.2719, -65.9809),
        "Census internal point, Gurabo Municipio", "regulatory_cleanup", "3006244497",
        ["Chloroform"],
        "Wastes generated during plant operations at this Janssen facility (opened 1982; remains active on-site) "
        "contaminated soil and groundwater, and EPA enforced a cleanup by order. That cleanup is complete, and groundwater "
        "use remains restricted. These records concern industrial solvents, not drug residues.",
        [
            study(
                "epa_janssen_gurabo", "US EPA, Superfund Sites in Reuse in Puerto Rico: Janssen Inc.",
                "https://www.epa.gov/superfund-redevelopment/superfund-sites-reuse-puerto-rico", "full_text",
                "High chloroform was found in two production wells. EPA enforced cleanup by order; the site was never added to "
                "the NPL.",
                "1989", "On-site production wells",
            ),
        ],
    ),
]


def micrograms(ng_l):
    return f"{ng_l / 1000:.3g}"


def river(slug, name, city, region, country, point, rank, mean, peak, year, matrix, api, amount, note=""):
    """One city of Wilkinson et al. (2022). Cumulative totals add up unlike drugs, so they never meet a PNEC."""
    return record(
        slug, name, region, country, point, "Wilkinson Dataset S2, highest-concentration site", "mixed_river_burden", "",
        [api, "Mixed pharmaceuticals"],
        f"Researchers measured a mean of {micrograms(mean)} µg/L across all detected drugs in {city}'s waterways, among "
        f"{WILKINSON_AREAS} areas surveyed worldwide. The mix can come from sewage, hospitals, waste dumping and "
        f"manufacturing, and it is {UNLINKED}.",
        [
            study(
                "wilkinson_2022", WILKINSON, WILKINSON_URL, "full_text",
                f"All measured drugs together averaged {micrograms(mean)} µg/L across the sites (maximum {micrograms(peak)} "
                f"µg/L). {api} was the highest single compound, at {amount:,} ng/L." + (" " + note if note else ""),
                year, matrix, api, amount, pmcid="PMC8872717", cumulative_mean_ng_l=mean, cumulative_max_ng_l=peak,
            )
        ],
        wilkinson_rank=rank,
        cumulative_mean_ng_l=mean,
        cumulative_max_ng_l=peak,
    )


RIVERS = [
    river(
        "pk_lahore", "Lahore (Ravi River)", "Lahore", "Punjab", "PK", (31.5413, 74.2402), 1, 70_800, 189_000, "2018",
        "River water (9 sites)", "Paracetamol", 73_300,
    ),
    river(
        "bo_la_paz", "La Paz (Rio Seke)", "La Paz", "La Paz", "BO", (-16.5004, -68.2372), 2, 68_900, 297_000, "2019",
        "River water (10 sites)", "Paracetamol", 227_000,
    ),
    river(
        "et_addis_ababa", "Addis Ababa (Ginfile River)", "Addis Ababa", "Addis Ababa", "ET", (9.0332, 38.7677), 3, 51_300,
        74_200, "2019", "River water (5 sites)", "Caffeine", 58_500,
    ),
    river(
        "in_delhi", "Delhi (Yamuna River)", "Delhi", "Delhi", "IN", (28.6012, 77.2621), 4, 46_700, 92_900, "2018",
        "River water (7 sites)", "Metformin", 35_600,
    ),
    river(
        "tn_tunis", "Tunis (urban canal)", "Tunis", "Tunis", "TN", (36.7776, 10.2071), 5, 39_700, 183_000, "2018",
        "Urban canal (8 sites)", "Paracetamol", 98_300,
        'The field note lists "2 suspected pharmaceutical manufacturing plants" and raw sewage.',
    ),
    river(
        "ke_nairobi", "Nairobi (Nairobi River)", "Nairobi", "Nairobi", "KE", (-1.2430, 36.9405), 8, 27_800, 68_000, "2018",
        "River water (8 sites)", "Fexofenadine", 32_100, "Sulfamethoxazole reached 15,400 ng/L at site 7.",
    ),
    river(
        "ng_lagos", "Lagos (mixed sewage/stormwater/canals)", "Lagos", "Lagos", "NG", (6.6081, 3.3556), 10, 23_300, 72_400,
        "2018", "Mixed sewage/stormwater outfall and canals (17 sites)", "Paracetamol", 48_100,
        "The authors mention drug manufacturing input among mixed sewage and stormwater sources.",
    ),
    river(
        "bd_barisal", "Barisal (Kirtankhola River)", "Barisal", "Barisal", "BD", (22.6965, 90.3740), 31, 6950, 44_900,
        "2018", "River water (10 sites)", "Metronidazole", 39_900,
        "Metronidazole exceeded the safe target by more than 300×, and the authors note nearby drug manufacturing.",
    ),
]

# Permit and release records only. These are not places where drug residues were measured.
STATES = [
    ("us_nj", "NJ", "New Jersey", (40.1073, -74.6652)),
    ("us_ny", "NY", "New York", (42.9134, -75.5963)),
    ("us_pa", "PA", "Pennsylvania", (40.9046, -77.8275)),
    ("us_oh", "OH", "Ohio", (40.4149, -82.7120)),
    ("us_il", "IL", "Illinois", (40.1029, -89.1526)),
    ("us_ca", "CA", "California", (37.1627, -119.5713)),
    ("us_nc", "NC", "North Carolina", (35.5397, -79.1309)),
]
RECORDS = [*MANUFACTURING, *MIXED, *CLEANUPS, *RIVERS]


def pnec_targets(paper):
    """Water targets for one measured antibiotic. Nothing for sediment, totals or drugs in neither PNEC table."""
    api = paper["measured_api"]
    if not api or paper["measured_ng_l"] is None:
        return {}
    who, amria = ref.WHO_PNEC.get(api.lower()), ref.PNEC.get(api.lower())
    if not who and not amria:
        return {}
    who, amria = who or (None, None), amria or (None, None)
    return {
        "who_pnec_res_ng_l": who[0],
        "who_pnec_eco_ng_l": who[1],
        "amria_pnec_mic_ng_l": amria[1],
        "amria_pnec_env_ng_l": amria[0],
    }


def state_record(factories, slug, code, name, point):
    # FDA addresses give the state's full name. The code is accepted in case a source shortens it.
    sites = [
        f
        for f in factories.values()
        if f["country"] == "US" and (f.get("region") or "").strip().upper() in {code, name.upper()}
    ]
    return record(
        slug, name + " permit and release records", name, "US", point, "Census internal point, state", "regulatory_records",
        " ".join(sorted(f["fei"] for f in sites)), [],
        f"Summary of FDA-registered manufacturing sites and US EPA ECHO permit or TRI 2025 site-wide records in {name}. EPA "
        "compliance flags show permit-program actions, not proof of harm to neighbors, and do not measure drug residues in "
        "water.",
        [],
        epa_echo_count=sum(bool(f.get("epa_echo")) for f in sites),
        epa_flagged_count=sum(bool(f.get("epa_violation_flag")) for f in sites),
        tri_2025_count=sum(bool(f.get("tri_2025")) for f in sites),
    )


def build(factories, verified, ab):
    """Resolve each record's sites. `verified` maps FEI to the NDCs tied to it by ID, `ab` holds antibiotic NDCs."""
    result = []
    for row in [*RECORDS, *(state_record(factories, *state) for state in STATES)]:
        feis = row["feis"]
        for fei in feis:
            if fei not in factories or factories[fei]["country"] != row["country"]:
                raise ValueError(f"Community {row['id']} needs review: FEI {fei} is missing or in another country")
        # A product made at two sites counts once, so take the union and never the sum.
        ndcs = set().union(*(verified.get(fei, set()) for fei in feis))
        row = {
            **row,
            "factory_count": len(feis),
            "ndc_count": len(ndcs),
            "antibiotic_ndc_count": len(ndcs & ab),
            "studies": [
                {**{k: v for k, v in paper.items() if k != "source_id"}, **pnec_targets(paper)} for paper in row["studies"]
            ],
        }
        result.append(row)
    return result


def sources():
    """One entry per cited paper or agency page, however many communities cite it."""
    found = {}
    for row in RECORDS:
        for paper in row["studies"]:
            found.setdefault(paper["source_id"], {
                "id": paper["source_id"],
                "name": paper["citation"],
                "url": paper["url"],
                "coverage": (
                    "Regulatory cleanup record about industrial solvents, not drug residues."
                    if row["evidence_kind"] == "regulatory_cleanup"
                    else "Regional evidence for communities.json. Never attributed to a particular factory."
                ),
                "retrieved_at": REVIEWED,
            })
    found["wilkinson_2022"].update(
        name=WILKINSON,
        url=WILKINSON_URL,
        coverage="Drug concentrations in rivers worldwide, CC BY 4.0. Nine areas are used here. Totals across drugs are never "
        "compared with a discharge target.",
    )
    return list(found.values())
