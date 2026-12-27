"""Contract and invariant tests for everyday drugs, categories, compact encoding, and EPA TRI 2025."""

import gzip
import json
import unittest
from pathlib import Path

from pipeline import build_data as etl
from pipeline import categories, everyday, tri


def read(name):
    return json.loads((etl.OUT / (name + ".json")).read_bytes())


class EverydayDataTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.meta = read("meta")
        cls.base = read("search_index")
        cls.factories = read("factories")
        cls.payload = read("everyday")
        cls.everyday = everyday.decode(cls.payload, cls.factories)
        cls.summary = cls.meta["everyday_summary"]

    def test_everyday_budgets_and_lossless_roundtrip(self):
        raw = (etl.OUT / "everyday.json").read_bytes()
        self.assertLessEqual(len(raw), etl.EVERYDAY_BUDGET)
        self.assertLessEqual(len(gzip.compress(raw)), etl.EVERYDAY_GZIP_BUDGET)
        self.assertEqual(self.payload["version"], 1)
        self.assertEqual(self.payload["n"], len(self.everyday))
        self.assertGreater(len(self.everyday), 30_000)

        sample = [dict(r) for r in self.everyday[:200]]
        reencoded = everyday.encode(sample, self.factories)
        decoded = everyday.decode(reencoded, self.factories)
        self.assertEqual(len(decoded), len(sample))
        for original, roundtripped in zip(sample, decoded):
            for key in ("ndc", "generic_name", "labeler", "category", "best_tier", "spl_status", "site_link_status"):
                self.assertEqual(roundtripped.get(key), original.get(key))
            self.assertEqual(len(roundtripped["factories"]), len(original["factories"]))

    def test_zero_ndc_overlap_and_strict_non_antibiotic_separation(self):
        base_ndcs = {d["ndc"] for d in self.base}
        seen = set()
        for d in self.everyday:
            ndc = d["ndc"]
            self.assertNotIn(ndc, base_ndcs)
            self.assertNotIn(ndc, seen)
            seen.add(ndc)
            self.assertFalse(d["is_antibiotic"])
            self.assertFalse(d["has_more_documented_option"])
            self.assertEqual(d["more_documented_alternatives"], [])
            self.assertNotIn(d["best_tier"], ("bsi_certified", "company_disclosed", "hotspot_undisclosed"))
            self.assertEqual(d["evidence_summary"]["certificate_scope"], "not_applicable")
            self.assertEqual(d["evidence_summary"]["company_reporting"], "not_applicable")
            self.assertIn(d["category"], categories.ALL_CATEGORIES)
            self.assertNotEqual(d["category"], "antibiotics")
            for f in d["factories"]:
                self.assertIsNone(f["hotspot_id"])
                self.assertFalse(f.get("bsi_certified", False))
                self.assertNotIn(f["tier"], ("bsi_certified", "company_disclosed", "hotspot_undisclosed"))
        for d in self.base:
            if not d["is_antibiotic"]:
                self.assertFalse(d.get("has_more_documented_option", False))
                self.assertEqual(d["more_documented_alternatives"], [])
                self.assertNotIn(d["best_tier"], ("bsi_certified", "company_disclosed", "hotspot_undisclosed"))
                self.assertEqual(d["evidence_summary"]["certificate_scope"], "not_applicable")
                self.assertEqual(d["evidence_summary"]["company_reporting"], "not_applicable")

    def test_summary_arithmetic_and_category_completeness(self):
        s = self.summary
        self.assertEqual(s["total_products"], len(self.base) + len(self.everyday))
        self.assertEqual(s["linked_products"] + s["unlinked_products"], s["total_products"])
        self.assertGreaterEqual(s["factories_covered"], 930)
        self.assertGreater(s["medicaid_rx_share_pct"], 80.0)
        self.assertGreater(s["otc_excluded_count"], 50_000)
        self.assertEqual(s["tri_2025_factories"], 12)
        self.assertGreater(s["tri_2025_products"], 300)

        expected_keys = {"all", *categories.ALL_CATEGORIES}
        self.assertEqual(set(s["categories"]), expected_keys)
        for key, b in s["categories"].items():
            self.assertEqual(b["linked"] + b["unlinked"], b["total"], key)
            self.assertLessEqual(b["api_named"], b["linked"], key)
            self.assertLessEqual(b["tri_2025"], b["epa_or_eprtr"], key)
            self.assertLessEqual(b["epa_or_eprtr"], b["linked"], key)
        non_all_total = sum(s["categories"][c]["total"] for c in categories.ALL_CATEGORIES)
        self.assertEqual(non_all_total, s["categories"]["all"]["total"])

    def test_tri_2025_snapshot_and_attachment(self):
        snap = tri.read_snapshot()
        self.assertEqual(snap["reporting_year"], 2025)
        self.assertEqual(len(snap["facilities"]), 12)
        matched = [f for f in self.factories.values() if f.get("tri_2025")]
        self.assertEqual(len(matched), 12)
        for f in matched:
            t = f["tri_2025"]
            self.assertEqual(t["reporting_year"], 2025)
            self.assertIn("not drug-specific", t["caveat"])
            self.assertIn("no TRI filing", t["caveat"])
            self.assertGreaterEqual(t["on_site_total_lb"], 0)
            self.assertGreaterEqual(t["potw_transfer_lb"], 0)
            self.assertGreaterEqual(t["off_site_transfer_lb"], 0)
            self.assertTrue(t["source_url"].startswith("https://enviro.epa.gov/"))
            # Verify no contact PII leaked into the snapshot.
            blob = json.dumps(t).lower()
            for pii_key in ("email", "phone", "contact_name"):
                self.assertNotIn(pii_key, blob)
        # Ensure tri.attach never alters tier or epa_violation_flag.
        probe = {"1": {"fei": "1", "tier": "undisclosed", "epa_violation_flag": False, "epa_echo": {"registry_id": next(iter(snap["facilities"]))}}}
        self.assertEqual(tri.attach(probe, snap), 1)
        self.assertEqual(probe["1"]["tier"], "undisclosed")
        self.assertFalse(probe["1"]["epa_violation_flag"])

    def test_category_classifier_examples(self):
        for name, expected in (
            ("ibuprofen", "pain"),
            ("acetaminophen", "pain"),
            ("lisinopril", "heart"),
            ("atorvastatin calcium", "cholesterol"),
            ("metformin hydrochloride", "diabetes"),
            ("sertraline hydrochloride", "mental_health"),
            ("gabapentin", "nerve"),
            ("levothyroxine sodium", "hormones"),
            ("omeprazole", "stomach"),
            ("albuterol sulfate", "breathing"),
        ):
            self.assertEqual(categories.classify(name), expected, name)
        self.assertEqual(categories.classify("amoxicillin", is_antibiotic=True), "antibiotics")
        self.assertTrue(Path(tri.SNAPSHOT).exists())
