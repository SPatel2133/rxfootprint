"""Regression tests for cholesterol names and pharmacologic classes."""

import json
import unittest
from pathlib import Path

from pipeline import everyday
from pipeline.categories import classify


class CholesterolTests(unittest.TestCase):
    def test_unrelated_classes(self):
        for name, classes in [
            ("Octreotide acetate", ["Somatostatin Analog [EPC]"]),
            ("Lanreotide acetate", ["Somatostatin Receptor Agonists [MoA]"]),
            ("Amphotericin B Lipid Complex", ["Lipid-based Polyene Antifungal [EPC]"]),
            ("Amphotericin B liposome", ["Liposomal Antifungal", "Lipid Complex"]),
            ("I.V. Fat Emulsion", ["Lipid Emulsion [EPC]", "Lipids [CS]"]),
            ("Agalsidase beta", ["Hydrolytic Lysosomal Neutral Glycosphingolipid-specific Enzyme [EPC]"]),
            ("Dinutuximab", ["Glycolipid Disialoganglioside-directed Antibody [EPC]"]),
        ]:
            with self.subTest(name=name):
                self.assertEqual(classify(name, pharm_classes=classes), "other")

    def test_niacin_in_supplements(self):
        for name, ingredients in [
            ("Multivitamin", ["niacin", "folic acid", "ascorbic acid"]),
            ("Prenatal supplement with niacin", ["niacin"]),
            ("Vitamin A, thiamine, niacin, riboflavin", []),
            ("Niacin and vitamin C", []),
            ("Nicotinic acid", ["nicotinic acid", "zinc"]),
            ("B complex", ["THIAMINE", "NIACIN"]),
            ("Niacinamide", []),
        ]:
            with self.subTest(name=name):
                self.assertEqual(classify(name, ingredients, ["Nicotinic Acid [EPC]"]), "other")

    def test_icosapent_in_prenatal_vitamins(self):
        # Shortened from Prenate Essential 75854-313, PNV-Omega 42192-332 and BP Vit 3 42192-301.
        for name in [
            "ascorbic acid, folic acid, biotin, calcium formate, magnesium oxide, doconexent and icosapent",
            "cyanocobalamin, calcium carbonate, ferrous fumarate, magnesium, doconexent, icosapent",
            "folic acid, pyridoxine hydrochloride, omega-3 fatty acids, icosapent and .beta.-sitosterol",
        ]:
            with self.subTest(name=name):
                self.assertEqual(classify(name), "other")
                self.assertEqual(classify(name, pharm_classes=["Osmotic Laxative [EPC]"]), "other")
        self.assertEqual(classify("Prenatal vitamin", ["ICOSAPENT", "FOLIC ACID"]), "other")
        self.assertEqual(classify("magnesium sulfate", pharm_classes=["Osmotic Laxative [EPC]"]), "stomach")

    def test_published_icosapent_products(self):
        data = Path(__file__).resolve().parents[1] / "web/public/data"
        factories = json.loads((data / "factories.json").read_text(encoding="utf-8"))
        payload = json.loads((data / "everyday.json").read_text(encoding="utf-8"))
        rows = {row["ndc"]: row for row in everyday.decode(payload, factories)}
        for ndc in ("75854-313", "42192-332", "42192-301"):
            self.assertEqual(rows[ndc]["category"], "other", ndc)
        alone = [row for row in rows.values() if row["generic_name"] == "icosapent ethyl"]
        self.assertTrue(alone)
        self.assertEqual({row["category"] for row in alone}, {"cholesterol"})

    def test_icosapent_alone(self):
        for name, ingredients in [
            ("icosapent ethyl", ["ICOSAPENT ETHYL"]),
            ("Icosapent ethyl capsules 0.5 g", []),
            ("icosapent", []),
        ]:
            with self.subTest(name=name):
                self.assertEqual(classify(name, ingredients), "cholesterol")

    def test_drugs_and_combinations(self):
        for name in [
            "Atorvastatin calcium", "rosuvastatin", "ezetimibe", "fenofibrate",
            "Niacin ER", "NIACIN EXTENDED-RELEASE", "nicotinic acid", "evolocumab",
            "Niacin and lovastatin", "amlodipine and atorvastatin",
        ]:
            with self.subTest(name=name):
                self.assertEqual(classify(name), "cholesterol")
        self.assertEqual(classify("Niacin", ["NIACIN"]), "cholesterol")
        self.assertEqual(classify("", ["nicotinic acid"]), "cholesterol")
        self.assertEqual(classify("other", ["niacin", "simvastatin"]), "cholesterol")
        self.assertEqual(classify("atorvastatin", is_antibiotic=True), "antibiotics")

    def test_class_fallbacks(self):
        for pharmacology in [
            "HMG-CoA Reductase Inhibitor [EPC]", "Dietary Cholesterol Absorption Inhibitor [EPC]",
            "Statin", "Fibrate", "Lipid-Lowering Agent",
        ]:
            with self.subTest(pharmacology=pharmacology):
                self.assertEqual(classify("unspecified", pharm_classes=[pharmacology]), "cholesterol")
