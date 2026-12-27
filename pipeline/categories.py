"""Everyday therapeutic category classification for US prescription and OTC products."""

import re

CABINET_ORDER = (
    "pain",
    "heart",
    "cholesterol",
    "diabetes",
    "mental_health",
    "nerve",
    "hormones",
    "stomach",
    "breathing",
    "antibiotics",
)

ALL_CATEGORIES = (*CABINET_ORDER, "other")

CATEGORY_LABELS = {
    "pain": "Pain & fever",
    "heart": "Heart & BP",
    "cholesterol": "Cholesterol",
    "diabetes": "Diabetes",
    "mental_health": "Mental health",
    "nerve": "Nerve & seizure",
    "hormones": "Hormones",
    "stomach": "Stomach",
    "breathing": "Breathing & allergy",
    "antibiotics": "Antibiotics",
    "other": "Other prescription drugs",
}

# Ordered carefully so combination/specialty products land in the clearest everyday bucket.
_KEYWORDS = (
    (
        "cholesterol",
        (
            "atorvastatin", "rosuvastatin", "simvastatin", "pravastatin", "lovastatin",
            "fluvastatin", "pitavastatin", "ezetimibe", "fenofibrate", "gemfibrozil",
            "cholestyramine", "colestipol", "colesevelam",
            "evolocumab", "alirocumab", "bempedoic",
        ),
    ),
    (
        "diabetes",
        (
            "metformin", "glipizide", "glimepiride", "glyburide", "sitagliptin",
            "linagliptin", "saxagliptin", "alogliptin", "pioglitazone", "rosiglitazone",
            "empagliflozin", "dapagliflozin", "canagliflozin", "ertugliflozin",
            "semaglutide", "dulaglutide", "liraglutide", "tirzepatide", "exenatide",
            "insulin", "acarbose", "repaglinide", "nateglinide",
        ),
    ),
    (
        "pain",
        (
            "ibuprofen", "acetaminophen", "naproxen", "diclofenac", "meloxicam",
            "celecoxib", "ketorolac", "tramadol", "indomethacin", "aspirin",
            "etodolac", "nabumetone", "piroxicam", "sulindac", "oxaprozin",
            "ketoprofen", "flurbiprofen", "diflunisal", "oxycodone", "hydrocodone",
            "morphine", "hydromorphone", "fentanyl", "buprenorphine", "tapentadol",
            "methadone", "codeine", "lidocaine", "bupivacaine", "capsaicin",
        ),
    ),
    (
        "heart",
        (
            "lisinopril", "amlodipine", "losartan", "metoprolol", "hydrochlorothiazide",
            "propranolol", "carvedilol", "atenolol", "valsartan", "furosemide",
            "diltiazem", "verapamil", "nifedipine", "felodipine", "irbesartan",
            "olmesartan", "telmisartan", "candesartan", "ramipril", "enalapril",
            "benazepril", "quinapril", "perindopril", "spironolactone", "eplerenone",
            "chlorthalidone", "indapamide", "bumetanide", "torsemide", "clonidine",
            "guanfacine", "hydralazine", "isosorbide", "nitroglycerin", "doxazosin",
            "terazosin", "apixaban", "rivaroxaban", "edoxaban", "dabigatran",
            "clopidogrel", "prasugrel", "ticagrelor", "warfarin", "enoxaparin",
            "heparin", "digoxin", "amiodarone", "flecainide", "sotalol", "dronedarone",
            "bisoprolol", "nebivolol", "labetalol", "metolazone", "triamterene",
            "sacubitril", "ranolazine",
        ),
    ),
    (
        "mental_health",
        (
            "sertraline", "fluoxetine", "escitalopram", "citalopram", "venlafaxine",
            "desvenlafaxine", "bupropion", "trazodone", "duloxetine", "paroxetine",
            "fluvoxamine", "mirtazapine", "amitriptyline", "nortriptyline", "doxepin",
            "imipramine", "clomipramine", "vortioxetine", "vilazodone", "alprazolam",
            "lorazepam", "clonazepam", "diazepam", "temazepam", "oxazepam",
            "chlordiazepoxide", "buspirone", "hydroxyzine", "quetiapine", "aripiprazole",
            "risperidone", "olanzapine", "ziprasidone", "lurasidone", "haloperidol",
            "clozapine", "paliperidone", "brexpiprazole", "cariprazine", "lithium",
            "methylphenidate", "dexmethylphenidate", "amphetamine", "dextroamphetamine",
            "lisdexamfetamine", "atomoxetine", "zolpidem", "eszopiclone", "zaleplon",
        ),
    ),
    (
        "nerve",
        (
            "gabapentin", "carbamazepine", "lamotrigine", "levetiracetam", "pregabalin",
            "topiramate", "phenytoin", "valproate", "valproic", "divalproex",
            "oxcarbazepine", "zonisamide", "lacosamide", "ethosuximide", "primidone",
            "phenobarbital", "clobazam", "rufinamide", "sumatriptan", "rizatriptan",
            "eletriptan", "zolmitriptan", "naratriptan", "frovatriptan", "baclofen",
            "cyclobenzaprine", "tizanidine", "methocarbamol", "carisoprodol", "orphenadrine",
            "chlorzoxazone", "metaxalone", "donepezil", "memantine", "rivastigmine",
            "galantamine", "carbidopa", "levodopa", "pramipexole", "ropinirole",
            "rasagiline", "selegiline", "entacapone", "amantadine",
        ),
    ),
    (
        "hormones",
        (
            "levothyroxine", "liothyronine", "thyroid", "methimazole", "propylthiouracil",
            "estradiol", "estrogens", "estriol", "progesterone", "medroxyprogesterone",
            "norethindrone", "ethinyl estradiol", "norgestimate", "levonorgestrel",
            "drospirenone", "desogestrel", "etonogestrel", "norgestrel", "norelgestromin",
            "prednisone", "prednisolone", "methylprednisolone", "dexamethasone",
            "hydrocortisone", "betamethasone", "cortisone", "fludrocortisone",
            "testosterone", "finasteride", "dutasteride", "tamsulosin", "alfuzosin",
            "silodosin", "alendronate", "risedronate", "ibandronate", "raloxifene",
            "calcitonin", "anastrozole", "letrozole", "tamoxifen",
        ),
    ),
    (
        "stomach",
        (
            "omeprazole", "pantoprazole", "famotidine", "esomeprazole", "lansoprazole",
            "rabeprazole", "dexlansoprazole", "cimetidine", "nizatidine", "ondansetron",
            "promethazine", "metoclopramide", "prochlorperazine", "scopolamine",
            "sucralfate", "misoprostol", "dicyclomine", "hyoscyamine", "mesalamine",
            "sulfasalazine", "balsalazide", "olsalazine", "polyethylene glycol",
            "lactulose", "senna", "docusate", "bisacodyl", "loperamide", "diphenoxylate",
            "lubiprostone", "linaclotide", "bismuth", "simethicone", "magnesium hydroxide",
            "calcium carbonate", "aluminum hydroxide",
        ),
    ),
    (
        "breathing",
        (
            "albuterol", "levalbuterol", "montelukast", "zafirlukast", "fluticasone",
            "budesonide", "mometasone", "beclomethasone", "ciclesonide", "triamcinolone",
            "cetirizine", "levocetirizine", "loratadine", "desloratadine", "fexofenadine",
            "azelastine", "olopatadine", "ipratropium", "tiotropium", "umeclidinium",
            "aclidinium", "glycopyrrolate", "salmeterol", "formoterol", "arformoterol",
            "vilanterol", "olodaterol", "theophylline", "roflumilast", "benzonatate",
            "guaifenesin", "dextromethorphan", "diphenhydramine", "chlorpheniramine",
            "pseudoephedrine", "phenylephrine", "oxymetazoline", "cromolyn", "epinephrine",
        ),
    ),
)

_PATTERNS = tuple(
    (cat, re.compile(r"\b(?:" + "|".join(re.escape(w) for w in words) + r")\b", re.IGNORECASE))
    for cat, words in _KEYWORDS
)

# Niacin and icosapent (EPA) are also ingredients of vitamin and prenatal products. They
# identify a cholesterol medicine only when nothing else is listed. Other cholesterol
# ingredients (e.g. lovastatin) still identify combination products through _KEYWORDS.
_CHOLESTEROL_ALONE = re.compile(
    r"(?:niacin|nicotinic acid|icosapent(?: ethyl)?)"
    r"(?:[\s,-]+(?:er|xr|sr|extended[- ]release|tablets?|capsules?|\d+(?:\.\d+)?\s*m?g))*",
    re.IGNORECASE,
)

_EPC_FALLBACKS = (
    ("cholesterol", re.compile(r"\b(?:hmg-coa|lipid[- ]lowering|fibrates?|statins?|cholesterol)\b", re.IGNORECASE)),
    ("diabetes", re.compile(r"antidiabetic|insulin|glp-1|sglt2|dpp-4|sulfonylurea|biguanide|thiazolidinedione", re.IGNORECASE)),
    ("pain", re.compile(r"nonsteroidal anti-inflammatory|nsaid|opioid agonist|analgesic|salicylate|local anesthetic", re.IGNORECASE)),
    ("heart", re.compile(r"antihypertensive|anticoagulant|antiarrhythmic|diuretic|beta-adrenergic blocker|angiotensin|calcium channel blocker|antiplatelet|nitrate", re.IGNORECASE)),
    ("mental_health", re.compile(r"serotonin reuptake|ssri|snri|antidepressant|antipsychotic|benzodiazepine|anxiolytic|cns stimulant|mood stabilizer", re.IGNORECASE)),
    ("nerve", re.compile(r"antiepileptic|anticonvulsant|antimigraine|muscle relaxant|cholinesterase inhibitor|dopamine agonist", re.IGNORECASE)),
    ("hormones", re.compile(r"thyroid|estrogen|progestin|corticosteroid|androgen|bisphosphonate|alpha-1 adrenergic blocker|5-alpha reductase", re.IGNORECASE)),
    ("stomach", re.compile(r"proton pump inhibitor|histamine h2|antiemetic|anticholinergic|laxative|antidiarrheal|aminosalicylate|antacid", re.IGNORECASE)),
    ("breathing", re.compile(r"bronchodilator|beta2-adrenergic|inhaled corticosteroid|antihistamine|leukotriene|antitussive|expectorant|nasal decongestant|histamine h1", re.IGNORECASE)),
)


# Vitamin and prenatal products hold minerals that are antacids or laxatives on their own
# (calcium carbonate, magnesium). Those do not say what the vitamin is for.
_B_VITAMIN = re.compile(r"\bfolic acid|folate\b|cobalamin\b", re.IGNORECASE)


def classify(generic_name, ingredients=(), pharm_classes=(), is_antibiotic=False):
    """Classify a drug product into one everyday therapeutic category ID."""
    if is_antibiotic:
        return "antibiotics"
    names = [name.strip() for name in (generic_name, *(ingredients or ())) if name]
    if names and all(_CHOLESTEROL_ALONE.fullmatch(name) for name in names):
        return "cholesterol"
    text = " ".join(names)
    vitamin = _B_VITAMIN.search(text)
    for category, pattern in _PATTERNS:
        if pattern.search(text) and not (vitamin and category == "stomach"):
            return category
    classes = " ".join(pharm_classes or ())
    if classes and not vitamin:
        for category, pattern in _EPC_FALLBACKS:
            if pattern.search(classes):
                return category
    return "other"
