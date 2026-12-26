"""Canadian pipeline tests. They need no network and no pipeline cache."""

import csv
import io
import json
import re
import unittest
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from pipeline import canada

FORBIDDEN = {
    "factory_feis",
    "factories",
    "fei",
    "bsi_certified",
    "best_tier",
    "more_documented_alternatives",
    "manufacturer",
}
RECORD = {
    "din": str,
    "drug_code": int,
    "brand_name": str,
    "din_owner": str,
    "din_owner_city": str,
    "din_owner_province": str,
    "din_owner_country": str,
    "atc_code": str,
    "atc_name": str,
    "schedule": str,
    "dosage_form": str,
    "route": str,
    "ingredients": list,
    "pnec_keys": list,
    "literature_pnec": (dict, type(None)),
    "corporate_context": (dict, type(None)),
    "is_systemic_j01": bool,
    "critical_vulnerable": bool,
    "critical_vulnerable_note": (str, type(None)),
    "sole_din_owner_in_group": bool,
    "group_din_owner_count": int,
    "site_link_status": str,
    "dpd_url": str,
}
INGREDIENT = {"name", "strength", "strength_unit", "dosage_value", "dosage_unit", "pnec_key"}
KEYS = {r["generic_name"] for r in json.loads((canada.DATA / "pnec_table.json").read_bytes())}


def nested_keys(value):
    if isinstance(value, dict):
        return set(value) | set().union(*map(nested_keys, value.values()))
    if isinstance(value, list):
        return set().union(*map(nested_keys, value))
    return set()


class PublishedCanadaTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.text = (canada.OUT / "drugs.json").read_text(encoding="utf-8")
        cls.rows = json.loads(cls.text)
        cls.by_din = {r["din"]: r for r in cls.rows}
        cls.meta = json.loads((canada.OUT / "meta.json").read_bytes())
        with open(canada.OUT / "sample_formulary.csv", encoding="utf-8", newline="") as stream:
            cls.sample = list(csv.DictReader(stream))

    def test_record_schema(self):
        for r in self.rows:
            self.assertEqual(set(r), set(RECORD), r["din"])
            for field, kind in RECORD.items():
                self.assertIsInstance(r[field], kind, (r["din"], field))
            for field in ("brand_name", "din_owner", "din_owner_country", "atc_code", "route", "dosage_form"):
                self.assertTrue(r[field], (r["din"], field))
            self.assertTrue(r["ingredients"], r["din"])
            for i in r["ingredients"]:
                self.assertEqual(set(i), INGREDIENT)
            self.assertEqual(r["dpd_url"], f"{canada.DPD_INFO}{r['drug_code']}")
            self.assertEqual(r["is_systemic_j01"], r["atc_code"].startswith("J01"))
            self.assertTrue(r["is_systemic_j01"] or r["pnec_keys"] or r["atc_code"].startswith("J04"), r["din"])

    def test_no_record_claims_a_factory(self):
        self.assertTrue(self.rows)
        for r in self.rows:
            self.assertFalse(FORBIDDEN & nested_keys(r), r["din"])
            self.assertEqual(r["site_link_status"], "not_public_in_canada")
            self.assertRegex(r["din"], r"\A[0-9]{8}\Z")
        for name in FORBIDDEN:
            self.assertNotIn(f'"{name}"', self.text)

    def test_dins_are_unique_and_sorted(self):
        dins = [r["din"] for r in self.rows]
        self.assertEqual(dins, sorted(set(dins)))

    def test_pnec_keys_exist_in_the_pnec_table(self):
        for r in self.rows:
            found = {i["pnec_key"] for i in r["ingredients"]} - {None}
            self.assertEqual(r["pnec_keys"], sorted(found), r["din"])
            self.assertLessEqual(found, KEYS, r["din"])

    def test_known_dins(self):
        self.assertNotIn("02243172", self.by_din)  # Disinfectant.
        self.assertNotIn("02450860", self.by_din)  # Accord quetiapine XR.
        ceftriaxone = self.by_din["02292270"]
        self.assertEqual(ceftriaxone["drug_code"], 77763)
        self.assertIn("SANDOZ CANADA", ceftriaxone["din_owner"])
        self.assertEqual(ceftriaxone["pnec_keys"], ["ceftriaxone"])
        self.assertTrue(ceftriaxone["critical_vulnerable"])

    def test_tuberculosis_drugs_without_a_pnec(self):
        pyrazinamide = self.by_din["00618810"]
        self.assertTrue(pyrazinamide["critical_vulnerable"])
        # Rifabutin is not on Health Canada's list. It is indexed as an antimycobacterial, without the flag.
        rifabutin = self.by_din["02063786"]
        self.assertFalse(rifabutin["critical_vulnerable"])
        for r in (pyrazinamide, rifabutin):
            self.assertEqual((r["is_systemic_j01"], r["pnec_keys"]), (False, []))
        # The list's antivirals and antifungals stay out.
        for r in self.rows:
            self.assertFalse(r["atc_code"].startswith(("J02", "J05")), r["din"])

    def test_corporate_context(self):
        owners = {}
        for r in self.rows:
            context = r["corporate_context"]
            if context:
                owners.setdefault(r["din_owner"], set()).add(context["company_slug"])
                self.assertEqual(
                    set(context), {"company_slug", "company_name", "reporting_channel", "public_quantitative_reporting", "note"}
                )
                self.assertEqual(context["note"], "Company-level reporting only — does not identify this DIN's factory.")
                company = canada.ref.COMPANIES[context["company_slug"]]
                self.assertEqual((context["company_name"], context["reporting_channel"]), (company[0], company[4]))
        self.assertEqual(owners, {k: {v} for k, v in canada.CORPORATE_OWNERS.items()})
        self.assertEqual(len(owners), 13)
        self.assertGreater(sum(bool(r["corporate_context"]) for r in self.rows), 200)  # 247 at release.
        self.assertEqual(owners["TARO PHARMACEUTICALS INC"], {"sun-pharma"})
        self.assertEqual(owners["BGP PHARMA ULC"], {"viatris"})
        for r in self.rows:  # Exact names only, though a pattern would match some of these companies.
            if r["din_owner"].startswith(("NOVARTIS", "BAUSCH", "BAXTER", "B. BRAUN", "GLENMARK", "JUNO", "OMEGA")):
                self.assertIsNone(r["corporate_context"], r["din_owner"])
        self.assertIsNone(canada.corporate_context("Sandoz Canada Incorporated Ltd"))

    def test_literature_pnec(self):
        found = {}
        for r in self.rows:
            value = r["literature_pnec"]
            if value:
                found[value["ingredient"]] = (value["pnec_res_ng_l"], value["uncertainty"])
                self.assertEqual(r["pnec_keys"], [], r["din"])
                self.assertIn("conversion factor 0.004 (equal to dividing by 250); does not use an assessment factor", value["method_note"])
                self.assertEqual(value["source_url"], "https://pmc.ncbi.nlm.nih.gov/articles/PMC12395333/")
        self.assertEqual(
            found,
            {"dalbavancin": (4.4, "standard"), "delafloxacin": (0.94, "standard"), "rifabutin": (17, "high"), "pyrazinamide": (1100, "high")},
        )
        self.assertFalse(found.keys() & KEYS)
        for path in canada.DATA.rglob("*.json"):
            self.assertNotRegex(path.read_text(encoding="utf-8"), r"(?i)assessment factor (?:of )?250|250 assessment factor")
        # A combination, or an ingredient that WHO or AMRIA covers, gets none.
        self.assertIsNone(canada.literature_pnec([{"name": "RIFABUTIN"}, {"name": "PYRAZINAMIDE"}], KEYS))
        self.assertIsNone(canada.literature_pnec([{"name": "RIFABUTIN"}], KEYS | {"rifabutin"}))

    def test_sole_din_owners(self):
        for r in self.rows:
            self.assertEqual(r["sole_din_owner_in_group"], r["group_din_owner_count"] == 1, r["din"])
        for din in ("02304759", "02495910", "02495929", "02495937"):  # IV ciprofloxacin and IV amoxicillin/clavulanate.
            self.assertTrue(self.by_din[din]["sole_din_owner_in_group"], din)
            self.assertFalse(self.by_din[din]["critical_vulnerable"], din)
        self.assertGreater(self.by_din["02292270"]["group_din_owner_count"], 1)
        self.assertEqual(
            self.meta["counts"]["sole_din_owner_dins"], sum(r["sole_din_owner_in_group"] for r in self.rows)
        )

    def test_framycetin_uses_the_framycetine_limit(self):
        rows = [r for r in self.rows if any("FRAMYCETIN" in i["name"] for i in r["ingredients"])]
        self.assertTrue(rows)
        for r in rows:
            self.assertIn("framycetine", r["pnec_keys"], r["din"])

    def test_unmatched_systemic_antibiotics_have_no_published_limit(self):
        names = {
            canada.canonical(i["name"])
            for r in self.rows
            if r["is_systemic_j01"] and not r["pnec_keys"]
            for i in r["ingredients"]
        }
        self.assertLessEqual(names, {"cefprozil", "dalbavancin", "delafloxacin"})

    def test_critical_flag_and_note_agree(self):
        flagged = [r for r in self.rows if r["critical_vulnerable"]]
        self.assertTrue(flagged)
        for r in self.rows:
            if r["critical_vulnerable"]:
                self.assertIn("Health Canada Critical and Vulnerable Drug List", r["critical_vulnerable_note"])
            else:
                self.assertIsNone(r["critical_vulnerable_note"], r["din"])
        # The list names oral, not intravenous, ciprofloxacin.
        for r in self.rows:
            if r["pnec_keys"] == ["ciprofloxacin"] and r["route"] in {"ORAL", "INTRAVENOUS"}:
                self.assertEqual(r["critical_vulnerable"], r["route"] == "ORAL", r["din"])

    def test_meta(self):
        meta, counts = self.meta, self.meta["counts"]
        datetime.fromisoformat(meta["generated_at"])
        self.assertEqual(meta["version"], canada.datapackage.VERSION)
        self.assertIn("Canada.ca", meta["critical_list_license"])
        for field in ("dpd_extract_date", "critical_list_checked_at"):
            self.assertRegex(meta[field], r"\A\d{4}-\d\d-\d\d\Z")
        self.assertEqual(meta["dpd_source_url"], canada.DPD_URL)
        self.assertEqual(meta["critical_list_source_url"], canada.CVDL_URL)
        self.assertEqual(meta["dpd_license"], "Open Government Licence - Canada")
        self.assertIn(meta["critical_list_basis"], {"official_page_table", "curated_snapshot"})
        systemic = [r for r in self.rows if r["is_systemic_j01"]]
        expected = {
            "indexed_antibiotic_dins": len(self.rows),
            "systemic_j01_dins": len(systemic),
            "j01_with_pnec": sum(bool(r["pnec_keys"]) for r in systemic),
            "unique_din_owners": len({r["din_owner"] for r in self.rows}),
            "critical_vulnerable_dins": sum(r["critical_vulnerable"] for r in self.rows),
            "leading_zero_dins": sum(r["din"].startswith("0") for r in self.rows),
        }
        self.assertEqual({k: counts[k] for k in expected}, expected)
        self.assertGreater(counts["j01_with_pnec"] / counts["systemic_j01_dins"], 0.95)
        self.assertGreater(counts["total_marketed_human_dins"], counts["total_marketed_rx_human_dins"])
        self.assertGreater(counts["total_marketed_rx_human_dins"], counts["indexed_antibiotic_dins"])
        status = meta["transparency_status"]
        self.assertEqual(status["npri_antibiotic_count"], 0)
        self.assertEqual(status["carss_2024_retail_rx"], 24_400_000)
        self.assertTrue(status["del_database_status"] and status["del_checked_at"] and status["npri_note"])

    def test_sample_formulary_resolves(self):
        self.assertEqual(list(self.sample[0]), ["din", "drug_name", "annual_units"])
        self.assertTrue(16 <= len(self.sample) <= 20)
        padded = [r["din"].zfill(8) for r in self.sample]
        self.assertEqual(len(set(padded)), len(padded))
        self.assertNotIn("02243172", padded)
        for row in self.sample:
            din = row["din"].zfill(8)
            self.assertIn(din, self.by_din)
            self.assertTrue(row["drug_name"].startswith(self.by_din[din]["brand_name"]))
            self.assertGreater(int(row["annual_units"]), 0)
        short = sorted((r["din"] for r in self.sample if len(r["din"]) < 8), key=len)
        self.assertEqual([len(d) for d in short], [6, 7])
        self.assertIn("2292270", short)
        self.assertGreaterEqual(len({self.by_din[d]["din_owner"] for d in padded}), 8)


# --- Synthetic extract -----------------------------------------------------


def table(*rows):
    stream = io.StringIO()
    csv.writer(stream, quoting=csv.QUOTE_ALL).writerows(rows)
    return stream.getvalue()


def drug(code, din, name, kind="Human"):
    return [code, "", kind, din, name, "", "N", "", "1", "", "", "", "", ""]


def ingredient(code, name, strength="1", unit="G", value="", per="VIAL"):
    return [code, "1", name, "I", strength, unit, "", value, "N", per, "", "", "", "", ""]


def owner(code, name="EXEMPLE PHARMA INC"):
    return [code, "", "9", name, "DIN_OWNER", "Y", "Y", "Y", "N", "", "1 RUE", "MONTRÉAL", "QUEBEC", "CANADA"] + [""] * 4


PRODUCTS = [
    # code, DIN, name, class, status, ingredients, ATC codes, routes
    ("1", "02292270", "CEFTRIAXONE", "Human", "MARKETED", ["CEFTRIAXONE (CEFTRIAXONE SODIUM)"], ["J01DD04"], ["INTRAVENOUS", "INTRAMUSCULAR"]),
    ("2", "406716", "NOVAMOXIN", "Human", "MARKETED", ["AMOXICILLIN (AMOXICILLIN TRIHYDRATE)"], ["J01CA04"], ["ORAL"]),
    ("3", "02243172", "WIPES", "Disinfectant", "MARKETED", ["TETRACYCLINE"], [], ["DISINFECTANT"]),
    ("4", "02450860", "QUETIAPINE XR", "Human", "MARKETED", ["QUETIAPINE (QUETIAPINE FUMARATE)"], ["N05AH04"], ["ORAL"]),
    ("5", "02000005", "OLD CEFAZOLIN", "Human", "CANCELLED POST MARKET", ["CEFAZOLIN SODIUM"], ["J01DB04"], ["INTRAVENOUS"]),
    ("6", "02000006", "EAR DROPS", "Human", "MARKETED", ["FRAMYCETIN SULFATE", "GRAMICIDIN"], ["S03CA01", "S03CA01"], ["OTIC", "OPHTHALMIC"]),
    ("7", "02000007", "CLAVULIN", "Human", "MARKETED", ["AMOXICILLIN (AMOXICILLIN TRIHYDRATE)", "CLAVULANIC ACID (CLAVULANATE POTASSIUM)"], ["J01CR02"], ["ORAL"]),
    ("8", "02000008", "PIP-TAZO", "Human", "MARKETED", ["TAZOBACTAM (TAZOBACTAM SODIUM)", "PIPERACILLIN (PIPERACILLIN SODIUM)"], ["J01CR05"], ["INTRAVENOUS"]),
    ("9", "02000009", "CEFPROZIL", "Human", "MARKETED", ["CEFPROZIL"], ["A00AA00", "J01DC10"], ["ORAL"]),
    ("10", "02000010", "VET AMOX", "Veterinary", "MARKETED", ["AMOXICILLIN"], ["J01CA04"], ["ORAL"]),
]


def extract(products=PRODUCTS, **overrides):
    tables = {
        "drug": table(*[drug(p[0], p[1], p[2], p[3]) for p in products]),
        "status": table(
            *[[p[0], "Y", p[4], "", "", "", ""] for p in products],
            *[[p[0], "N", "MARKETED", "", "", "", ""] for p in products],
        ),
        "ingred": table(*[ingredient(p[0], n) for p in products for n in p[5]]),
        "comp": table(*[owner(p[0]) for p in products]),
        "form": table(*[[p[0], "1", "POWDER", "Poudre"] for p in products]),
        "route": table(*[[p[0], "1", r, ""] for p in products for r in p[7]]),
        "ther": table(*[[p[0], a, a + " NAME", ""] for p in products for a in p[6]]),
        "schedule": table(*[[p[0], "PRESCRIPTION", ""] for p in products]),
    }
    tables.update(overrides)
    raw = io.BytesIO()
    with zipfile.ZipFile(raw, "w") as archive:
        for name, text in tables.items():
            if text is not None:
                archive.writestr(zipfile.ZipInfo(f"{name}.txt", (2026, 12, 1, 10, 4, 0)), text)
    return raw.getvalue()


def cvdl_page(rows=canada.CURATED_CVDL, filler=100):
    rows = [*rows, *((f"filler {n}", "oral") for n in range(filler))]
    body = "".join(f"<tr>\n<td>{a}</td><td><p>{b}</p></td></tr>" for a, b in rows)
    return (
        f"<table><tr><th>Ingredients</th><th>Route</th></tr>{body}</table>"
        "<gcds-date-modified>\n\t2026-04-13\n</gcds-date-modified>"
    ).encode()


class CanadaParsingTest(unittest.TestCase):
    def setUp(self):
        self.tables, self.built = canada.read_dpd(extract())
        self.rows = canada.build_records(self.tables, KEYS, canada.CURATED_CVDL)
        self.by_code = {r["drug_code"]: r for r in self.rows}

    def test_selects_only_current_marketed_human_antibiotics(self):
        self.assertEqual(self.built, "2026-12-01")
        self.assertEqual(set(self.by_code), {1, 2, 6, 7, 8, 9})
        self.assertEqual([r["din"] for r in self.rows], sorted(r["din"] for r in self.rows))

    def test_joins_and_normalizes_fields(self):
        r = self.by_code[1]
        self.assertEqual(set(r), set(RECORD))
        self.assertEqual(r["route"], "INTRAMUSCULAR; INTRAVENOUS")
        self.assertEqual(r["schedule"], "Prescription")
        self.assertEqual((r["din_owner"], r["din_owner_city"]), ("EXEMPLE PHARMA INC", "MONTRÉAL"))
        self.assertEqual(
            r["ingredients"][0],
            {
                "name": "CEFTRIAXONE (CEFTRIAXONE SODIUM)",
                "strength": "1",
                "strength_unit": "G",
                "dosage_value": "",
                "dosage_unit": "VIAL",
                "pnec_key": "ceftriaxone",
            },
        )
        self.assertEqual(self.by_code[2]["din"], "00406716")
        self.assertEqual(self.by_code[9]["atc_code"], "J01DC10")
        self.assertEqual(self.by_code[9]["pnec_keys"], [])
        self.assertFalse(self.by_code[6]["is_systemic_j01"])
        self.assertEqual(self.by_code[6]["pnec_keys"], ["framycetine"])

    def test_owner_groups_ignore_spelling_only(self):
        def product(n, name, strength, unit, routes, owned_by, per="VIAL", value=""):
            code = str(n)
            return code, ingredient(code, name, strength, unit, value, per), routes, owner(code, owned_by)

        base = [
            product(1, "MEROPENEM", "1", "G", ["INTRAVENOUS"], "A"),
            product(2, "MEROPENEM (MEROPENEM TRIHYDRATE)", "1000", "MG", ["INTRAMUSCULAR", "INTRAVENOUS"], "B"),
            product(3, "MEROPENEM", "500", "MG", ["INTRAVENOUS"], "A"),
            product(4, "CIPROFLOXACIN", "2", "MG", ["INTRAVENOUS"], "A", "ML"),
            product(5, "CIPROFLOXACIN", "200", "MG", ["INTRAVENOUS"], "A", "ML", "100"),
            product(6, "CIPROFLOXACIN", "2", "MG", ["ORAL"], "C", "ML"),
        ]
        listed = [(c, f"0200000{c}", "X", "Human", "MARKETED", [], ["J01"], r) for c, _, r, _ in base]
        raw = extract(listed, ingred=table(*[i for _, i, _, _ in base]), comp=table(*[o for *_, o in base]))
        rows = canada.build_records(canada.read_dpd(raw)[0], KEYS, [])
        self.assertEqual(
            {r["drug_code"]: r["group_din_owner_count"] for r in rows}, {1: 2, 2: 2, 3: 1, 4: 1, 5: 1, 6: 1}
        )

    def test_ingredient_names(self):
        cases = {
            "FRAMYCETIN SULFATE": "framycetine",
            "FUSIDATE SODIUM": "fusidic acid",
            "FUSIDIC ACID (FUSIDIC ACID HEMIHYDRATE)": "fusidic acid",
            "RIFAMPIN": "rifampicin",
            "PENICILLIN G (PENICILLIN G SODIUM)": "benzylpenicillin",
            "PENICILLIN G BENZATHINE": "benzylpenicillin",
            "PENICILLIN G PROCAINE": "penicillin g procaine",
            "PENICILLIN V POTASSIUM": "phenoxymethylpenicillin",
            "CLINDAMYCIN (CLINDAMYCIN 2-PALMITATE HYDROCHLORIDE)": "clindamycin",
            "CLINDAMYCIN PALMITATE HYDROCHLORIDE": "clindamycin",
            "CEFUROXIME AXETIL": "cefuroxime",
            "CEFPODOXIME PROXETIL": "cefpodoxime proxetil",
            "CEFTAZIDIME PENTAHYDRATE": "ceftazidime",
            "AZITHROMYCIN (AZITHROMYCIN MONOHYDRATE HEMIETHANOLATE)": "azithromycin",
            "COLISTIMETHATE SODIUM": "colistin",
            "COLISTIN (COLISTIMETHATE SODIUM)": "colistin",
            "POLYMYXIN B SULFATE": "polymyxin b",
            "SILVER SULFADIAZINE": "sulfadiazine",
            # A shared stem or a shared salt must never lend a limit.
            "CLAVULANIC ACID (CLAVULANATE POTASSIUM)": None,
            "TAZOBACTAM (TAZOBACTAM SODIUM)": None,
            "BLEOMYCIN SULFATE": None,
            "BESIFLOXACIN HYDROCHLORIDE": None,
            "CHLOROPROCAINE HYDROCHLORIDE": None,
            "POTASSIUM CHLORIDE": None,
            "SODIUM": None,
        }
        for name, expected in cases.items():
            self.assertEqual(canada.pnec_key(name, KEYS), expected, name)
        self.assertLessEqual(set(canada.CANADIAN_ALIASES.values()), KEYS)

    def test_critical_list_needs_the_same_combination_and_route(self):
        flags = {code: r["critical_vulnerable"] for code, r in self.by_code.items()}
        self.assertEqual(flags, {1: True, 2: True, 6: False, 7: False, 8: True, 9: False})
        self.assertIn("piperacillin and tazobactam, parenteral", self.by_code[8]["critical_vulnerable_note"])
        index = canada.critical_index([("naloxone", "intranasal, parenteral"), ("a, b and c", "oral")], KEYS)
        self.assertIn((frozenset({"naloxone"}), "parenteral"), index)
        self.assertIn((frozenset("abc"), "oral"), index)
        index = canada.critical_index(canada.CURATED_CVDL, KEYS)
        self.assertIsNone(canada.critical_match(["CIPROFLOXACIN"], {"INTRAVENOUS"}, index, KEYS))
        self.assertIsNone(canada.critical_match(["VANCOMYCIN HYDROCHLORIDE"], {"ORAL"}, index, KEYS))

    def test_critical_page_parser(self):
        entries, modified = canada.parse_cvdl(cvdl_page().decode())
        self.assertEqual(entries[: len(canada.CURATED_CVDL)], canada.CURATED_CVDL)
        self.assertEqual(modified, "2026-04-13")
        for page in (b"<html>Service unavailable</html>", cvdl_page(filler=0)):
            with self.assertRaises(ValueError):
                canada.check_cvdl(page)

    def test_rejects_a_changed_extract(self):
        with self.assertRaisesRegex(ValueError, "lacks route.txt"):
            canada.read_dpd(extract(route=None))
        with self.assertRaisesRegex(ValueError, "no longer has 4 columns"):
            canada.read_dpd(extract(form=table(["1", "POWDER"])))
        bad = [("1", "0229227X", *PRODUCTS[0][2:])]
        with self.assertRaisesRegex(ValueError, "invalid DIN"):
            canada.build_records(canada.read_dpd(extract(bad))[0], KEYS, [])

    def test_guard_rejects_factory_fields(self):
        for field in FORBIDDEN:
            with self.assertRaisesRegex(ValueError, "does not publish"):
                canada.check_records([{**self.rows[0], field: None}], KEYS)
        with self.assertRaises(ValueError):
            canada.check_records([{**self.rows[0], "site_link_status": "linked"}], KEYS)

    def test_build_is_deterministic_offline_and_falls_back(self):
        sample = [("2292270", 5), ("02000008", 6)]
        with (
            TemporaryDirectory() as cache,
            TemporaryDirectory() as out,
            patch.object(canada.src, "CACHE", Path(cache) / "cache"),
            patch.object(canada, "SAMPLE", sample),
            patch.object(canada, "warn"),
        ):
            out = Path(out) / "canada"
            pages = {canada.DPD_URL: extract(), canada.CVDL_URL: cvdl_page()}
            with patch.object(canada.src, "download", side_effect=pages.__getitem__) as download:
                _, meta = canada.build(out=out)
                self.assertEqual(download.call_count, 2)
            self.assertEqual(meta["critical_list_basis"], "official_page_table")
            self.assertEqual(meta["counts"]["total_marketed_human_dins"], 7)
            first = {p.name: p.read_text(encoding="utf-8") for p in out.iterdir()}
            self.assertEqual(set(first), {"drugs.json", "meta.json", "sample_formulary.csv"})
            self.assertIn("\n2292270,CEFTRIAXONE 1 G/VIAL,5\n", first["sample_formulary.csv"])

            # The network is down. A plain run uses the cache, and so does a failed refresh.
            with patch.object(canada.src, "download", side_effect=OSError("offline")) as download:
                canada.build(out=out)
                download.assert_not_called()
                canada.build(refresh=True, out=out)
                self.assertEqual(download.call_count, 2)
                again = {p.name: p.read_text(encoding="utf-8") for p in out.iterdir()}
                clean = [
                    {k: re.sub(r'"generated_at": "[^"]+"', "", v) for k, v in files.items()}
                    for files in (first, again)
                ]
                self.assertEqual(*clean)

                # Without a readable list the curated copy gives the same flags.
                (canada.src.CACHE / canada.CVDL_CACHE).unlink()
                _, meta = canada.build(out=out)
            self.assertEqual(meta["critical_list_basis"], "curated_snapshot")
            self.assertEqual(meta["critical_list_checked_at"], canada.CURATED_CHECKED_AT)
            self.assertEqual((out / "drugs.json").read_text(encoding="utf-8"), first["drugs.json"])

    def test_failed_build_keeps_published_files(self):
        with (
            TemporaryDirectory() as folder,
            patch.object(canada.src, "CACHE", Path(folder) / "cache"),
            patch.object(canada, "SAMPLE", [("99999999", 1)]),
            patch.object(
                canada.src, "download", side_effect={canada.DPD_URL: extract(), canada.CVDL_URL: cvdl_page()}.get
            ),
        ):
            out = Path(folder) / "out"
            with self.assertRaisesRegex(ValueError, "no longer indexed"):
                canada.build(out=out)
            self.assertFalse(out.exists())

    def test_meta_timestamp(self):
        critical = {"checked_at": "2026-12-25", "modified": None, "basis": "curated_snapshot"}
        now = datetime(2026, 12, 25, 12, tzinfo=timezone.utc)  # noqa: UP017 (Python 3.9)
        meta = canada.build_meta(self.tables, self.rows, self.built, critical, now)
        self.assertEqual(meta["generated_at"], "2026-12-25T12:00:00+00:00")


if __name__ == "__main__":
    unittest.main()
