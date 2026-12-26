"""Reference checks independent of product or site evidence."""

import unittest
from decimal import Decimal

from pipeline.who_rules import (
    amria_industry_rq,
    evaluate_effluent,
    evaluate_solids,
    evaluate_zld,
)


def screen(value, ingredient="ciprofloxacin", **changes):
    inputs = {"level": "stringent", "process": "formulation", "method": "ECA", "loq_ng_l": 1}
    return evaluate_effluent(ingredient, value, **{**inputs, **changes})


class WhoTests(unittest.TestCase):
    def test_ciprofloxacin_frameworks(self):
        # Same 40 ng/L with zero additional dilution in the AMRIA screen.
        self.assertLess(
            amria_industry_rq(loss_to_water_g=0.00004, site_l=1000, receiving_l=0, pnec_ng_l=60), 1
        )
        self.assertTrue(screen(40, level="good").passed)
        self.assertEqual(screen(40).status, "improve")
        self.assertFalse(screen(23).passed)
        self.assertTrue(screen(22.99).passed)

    def test_annex_5_loq(self):
        self.assertEqual(screen(0, loq_ng_l=23).status, "insufficient_evidence")
        self.assertEqual(screen(0, loq_ng_l=None).status, "insufficient_evidence")
        self.assertTrue(screen(0, loq_ng_l=22.9).passed)
        self.assertTrue(screen(0, level="good", loq_ng_l=230).passed)
        self.assertFalse(screen(0, level="good", loq_ng_l=231).passed)
        # Annex 5 permits equality at ten times the ecological target.
        self.assertTrue(screen(0, "neomycin", loq_ng_l=300).passed)
        self.assertFalse(screen(0, "neomycin", loq_ng_l=301).passed)

    def test_ecm_eligibility(self):
        for level in ("good", "stringent"):
            self.assertFalse(screen(1, process="fermentation", method="ECM", level=level).passed)
            self.assertTrue(screen(1, process="fermentation", level=level).passed)
        good = {"method": "ECM", "level": "good"}
        self.assertFalse(screen(1, method="ECM").passed)
        self.assertTrue(screen(1, **good).passed)
        self.assertFalse(screen(1, treatment_removal_credited=True, **good).passed)
        synthesis = dict(**good, process="chemical_synthesis", reaction_efficiency=0.9)
        self.assertFalse(screen(1, **synthesis).passed)
        self.assertTrue(screen(1, documented_efficiency=True, **synthesis).passed)

    def test_ecm_requires_boolean_evidence_flags(self):
        synthesis = {
            "method": "ECM",
            "level": "good",
            "process": "chemical_synthesis",
            "reaction_efficiency": 0.5,
        }
        self.assertEqual(screen(1, documented_efficiency=False, **synthesis).status, "insufficient_evidence")
        self.assertTrue(screen(1, documented_efficiency=True, **synthesis).passed)
        for field in ("documented_efficiency", "treatment_removal_credited"):
            for invalid in ("false", "true", 1, 0, None):
                with self.subTest(field=field, invalid=invalid), self.assertRaises(TypeError):
                    screen(1, **synthesis, **{field: invalid})

    def test_effluent_requires_typed_numbers(self):
        for value in (1, 1.0, Decimal(1)):
            self.assertTrue(screen(value).passed)
        for invalid in ("1", True, False):
            with self.subTest(invalid=invalid):
                with self.assertRaises(TypeError):
                    screen(invalid)
                with self.assertRaises(TypeError):
                    screen(1, loq_ng_l=invalid)
                with self.assertRaises(TypeError):
                    screen(1, reaction_efficiency=invalid)

    def test_ecology_still_uses_dilution(self):
        result = screen(200, "azithromycin")
        self.assertEqual((result.resistance_factor, result.ecological_factor), (1, 10))
        self.assertTrue(result.passed)
        self.assertFalse(screen(250, "azithromycin").passed)
        self.assertFalse(screen(300, "azithromycin", level="good").ecological_below)
        self.assertTrue(screen(300, "azithromycin", level="good", destination="sea").passed)

    def test_treatment_routes(self):
        self.assertFalse(screen(230, level="good", treatment="industrial_cetp").passed)
        self.assertEqual(screen(1, treatment="municipal").status, "insufficient_evidence")
        before = {"treatment": "municipal", "sample_point": "before_wwtp"}
        self.assertTrue(screen(230, level="good", **before).passed)
        self.assertTrue(screen(22, **before).passed)
        self.assertFalse(screen(23, **before).passed)

    def test_defaults_are_disclosed(self):
        self.assertEqual(screen(1, "amikacin").eco_limit_ng_l, 16000)
        self.assertEqual(screen(1, "bedaquiline").res_limit_ng_l, 50)
        self.assertEqual(screen(1, "bedaquiline").defaulted_endpoints, ("resistance",))
        self.assertEqual(screen(1, "framycetin").eco_limit_ng_l, 50)

    def test_zld_and_land(self):
        evidence = {"contained_until_removed": True, "verified": True}
        self.assertTrue(evaluate_zld("internal_reuse", **evidence))
        self.assertFalse(evaluate_zld("internal_reuse", verified=False, contained_until_removed=True))
        for destination in ("land", "horticulture"):
            self.assertFalse(evaluate_zld(destination, **evidence))
            self.assertFalse(screen(1, destination=destination, level="good", method="ECM").passed)
            self.assertFalse(screen(40, level="good", destination=destination).passed)

    def test_solid_waste(self):
        for process, threshold in [("fermentation", 0.99), ("formulation", 0.8)]:
            self.assertTrue(evaluate_solids(process, "secure_landfill", verified=True))
            self.assertFalse(evaluate_solids(process, "incineration", verified=False))
            self.assertTrue(evaluate_solids(process, "chemical", verified=True, removal_fraction=threshold))
            self.assertFalse(
                evaluate_solids(process, "chemical", verified=True, removal_fraction=threshold - 0.01)
            )

    def test_invalid_data(self):
        for value in (-1, float("inf"), float("nan")):
            with self.assertRaises(ValueError):
                screen(value)
        with self.assertRaises(ValueError):
            screen(0, destination="unknown")


class AllianceExamples(unittest.TestCase):
    def test_rq_requires_typed_numbers(self):
        inputs = {
            "loss_to_water_g": 1,
            "site_l": 1,
            "receiving_l": 0,
            "pnec_ng_l": 1,
            "municipal_l": 0,
            "onsite_removal": 0,
            "municipal_removal": 0,
        }
        for field in inputs:
            for invalid in ("1", True, False):
                with self.subTest(field=field, invalid=invalid), self.assertRaises(TypeError):
                    amria_industry_rq(**{**inputs, field: invalid})

    def test_annex_c_trimethoprim(self):
        # Case, loss to water (g/day), site flow, onsite removal, municipal flow,
        # municipal removal, expected industry RQ. C.4 excludes dust collection.
        cases = [
            ("C.1", 20000, 100000, 0, 369000000, 0.30, "59.7"),
            ("C.2", 20000, 100000, 0.99, 369000000, 0.30, "0.6"),
            ("C.3", 20000, 600000, 0.9994, 0, 0, "0.2"),
            ("C.4", 200, 100000, 0.30, 369000000, 0.30, "0.4"),
        ]
        for case, mass, site, onsite, municipal, removal, expected in cases:
            with self.subTest(case=case):
                rq = amria_industry_rq(
                    loss_to_water_g=mass,
                    site_l=site,
                    onsite_removal=onsite,
                    municipal_l=municipal,
                    municipal_removal=removal,
                    receiving_l=100000000,
                    pnec_ng_l=500,
                )
                self.assertEqual(round(rq, 1), Decimal(expected))
                self.assertEqual(rq < 1, case != "C.1")
                if case == "C.1":
                    # Text gives 59.7, figure gives 59.6. Direct unrounded
                    # mass/volume calculation gives 59.6887..., hence 59.7.
                    self.assertNotEqual(round(rq, 1), Decimal("59.6"))
