"""Medicaid volumes, Indian orders, label prose and FDA-listed products without a factory link. Offline."""

import csv
import json
import re
import unittest
import xml.etree.ElementTree as ET
from collections import defaultdict
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from urllib.error import URLError

from pipeline import (
    accuracy_audit,
    equivalence,
    indian_orders,
    label_prose,
    medicaid,
    quality,
    spl,
)
from pipeline import build_data as etl
from pipeline import reference_data as ref
from pipeline import sources as src

HEADER = (
    "Utilization Type,State,NDC,Labeler Code,Product Code,Package Size,Year,Quarter,Suppression Used,"
    "Product Name,Units Reimbursed,Number of Prescriptions,Total Amount Reimbursed,"
    "Medicaid Amount Reimbursed,Non Medicaid Amount Reimbursed"
)


def read(name):
    return json.loads((etl.OUT / (name + ".json")).read_bytes())


def sdud(state="XX", labeler="00093", product="3147", package="01", year=2025, suppressed="false", rx="5", spend="10.5"):
    return f"FFSU,{state},{labeler}{product}{package},{labeler},{product},{package},{year},1,{suppressed},X,1,{rx},{spend},0,0"


class MedicaidTests(unittest.TestCase):
    def test_only_national_rows_count(self):
        rows = [
            sdud(),
            sdud(package="05", rx="7", spend="1.25"),
            sdud(state="CA", rx="1000"),
            sdud(suppressed="true", rx="", spend=""),
            sdud(rx="n/a"),
            sdud(spend="nan"),
            sdud(rx="-4"),
            sdud(year=2024, rx="50"),
            sdud(labeler="00781", product="2613", rx="000000003", spend="000000009.99"),
        ]
        self.assertEqual(medicaid.aggregate([HEADER, *rows]), {"000933147": (12, 12), "007812613": (3, 10)})
        with self.assertRaisesRegex(ValueError, "layout"):
            medicaid.aggregate(["State,NDC", "XX,1"])
        with TemporaryDirectory() as folder:
            path = Path(folder) / "sdud.csv"
            path.write_text("\n".join([HEADER, *rows]) + "\n")
            self.assertEqual(medicaid.aggregate(medicaid.national(path)), medicaid.aggregate([HEADER, *rows]))

    def test_product_codes_join_without_guessing(self):
        self.assertEqual(medicaid.ndc9("0093-3147"), "000933147")
        self.assertEqual(medicaid.ndc9("55150-208"), "551500208")
        for bad in ("", None, "0093", "00931-31471", "0093-3147-01"):
            self.assertIsNone(medicaid.ndc9(bad))
        # A 5-3 and a 5-4 code can share a billing code. Neither gets the volume.
        totals = {"551500208": (9, 1), "000933147": (4, 2)}
        self.assertEqual(medicaid.join(["55150-208", "55150-0208", "0093-3147"], totals), {"0093-3147": (4, 2)})

    def test_missing_file_leaves_volumes_out(self):
        with (
            TemporaryDirectory() as folder,
            patch.object(src, "CACHE", Path(folder) / "new"),
            patch.object(src, "urlopen", side_effect=URLError("offline")),
            patch("builtins.print"),
        ):
            self.assertEqual(medicaid.load(), ({}, None))
            self.assertEqual(list(src.CACHE.iterdir()), [])
            # A saved file still works without the network or its notes.
            (src.CACHE / medicaid.FILE).write_text(f"{HEADER}\n{sdud()}\n")
            totals, source = medicaid.load()
            self.assertEqual(totals, {"000933147": (5, 10)})
            self.assertEqual(source["source_modified"], "2026-11-24")
        self.assertIsNone(medicaid.summary([], None))

    def test_truncated_download_is_rejected(self):
        with TemporaryDirectory() as folder, patch.object(src, "CACHE", Path(folder)), patch("builtins.print"):
            with patch.object(src, "urlopen") as fetch:
                response = fetch.return_value.__enter__.return_value
                response.headers = {"Content-Length": "999999"}
                response.read.side_effect = [HEADER.encode(), b""]
                self.assertFalse(medicaid.acquire())
            self.assertEqual(list(Path(folder).iterdir()), [])

    def test_published_summary(self):
        rows = [d for d in read("search_index") if d["is_antibiotic"] and "medicaid_rx_2025" in d]
        summary = read("meta")["medicaid_summary"]
        self.assertEqual(summary["matched_antibiotic_ndcs"], len(rows))
        self.assertEqual(summary["total_antibiotic_rx"], sum(d["medicaid_rx_2025"] for d in rows))
        self.assertEqual(summary["total_antibiotic_spend_usd"], sum(d["medicaid_spend_2025"] for d in rows))
        self.assertIn("State=XX", summary["scope_note"])
        self.assertEqual(summary["scope_note"], medicaid.SCOPE_NOTE)
        silent = [d for d in rows if not d["evidence_flags"].keys() & {"has_bsi_certified", "has_company_disclosed"}]
        self.assertEqual(summary["undisclosed_spend_usd"], sum(d["medicaid_spend_2025"] for d in silent))
        share = 100 * sum(d["medicaid_rx_2025"] for d in silent) / summary["total_antibiotic_rx"]
        self.assertAlmostEqual(summary["undisclosed_rx_share_pct"], share, delta=0.05)
        for d in rows:
            self.assertIsInstance(d["medicaid_rx_2025"], int)
            self.assertIsInstance(d["medicaid_spend_2025"], int)
        self.assertEqual(next(d for d in rows if d["ndc"] == "0093-3147")["medicaid_rx_2025"], 1149795)


class IndianOrderTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.sites = read("factories")

    def test_five_reviewed_units(self):
        found = {fei: f for fei, f in self.sites.items() if "regulatory_orders" in f}
        self.assertEqual(set(found), set(indian_orders.UNITS))
        self.assertEqual(len(found), 5)
        for fei, site in found.items():
            (order,) = site["regulatory_orders"]
            for key in ("case_id", "authority", "order_type", "finding_summary", "status", "appeal_status", "match_basis"):
                self.assertTrue(order[key].strip(), key)
            self.assertEqual((order["order_date"], order["penalty_inr_lakh"]), ("2021-01-05", 18.25))
            self.assertRegex(order["document_sha256"], r"^[0-9a-f]{64}$")
            self.assertTrue(order["source_url"].startswith("https://www.greentribunal.gov.in/"))
            date.fromisoformat(order["last_checked"])
            # The three limits every reader has to see.
            self.assertIn("partial non-compliance with its consent (permit) conditions", order["finding_summary"])
            self.assertIn("observed no treated or untreated effluent leaving the premises", order["finding_summary"])
            self.assertIn("not an antibiotic-effluent measurement", order["finding_summary"])
            self.assertNotRegex(json.dumps(order).lower(), r"polluter|contaminat")
            self.assertEqual(site["wastewater_destination"]["type"], "shared_cetp")
            self.assertEqual(site["country"], "IN")
            # An order is not a tier, an EPA flag or a regional flag.
            self.assertIn(site["tier"], {"company_disclosed", "undisclosed"})
            self.assertFalse(site["epa_violation_flag"])
            self.assertIsNone(site["hotspot_id"])
        petl = {fei for fei, f in found.items() if f["wastewater_destination"]["region_id"] == "patancheru_bollaram"}
        # The Board's report routes Amneal Oncology to another plant, in Mallapur.
        self.assertEqual(petl, set(found) - {"3005903939"})
        self.assertIn("MANA", found["3005903939"]["wastewater_destination"]["facility_name"])
        self.assertIn("not deposited", found["3007373532"]["regulatory_orders"][0]["status"])
        self.assertIn("patancheru_bollaram", ref.HOTSPOTS)
        for fei in indian_orders.NOT_MATCHED:
            self.assertNotIn(fei, found)

    def test_match_needs_name_and_address(self):
        for fei in indian_orders.UNITS:
            site = self.sites[fei]
            name, address = site["name"], site["registered_address"]
            self.assertTrue(indian_orders.records(fei, name, address))
            self.assertEqual(indian_orders.records(fei, "Another Company", address), {})
            self.assertEqual(indian_orders.records(fei, name, "Unit I, Bachupally, Telangana, India (IND)"), {})
            self.assertEqual(indian_orders.records(fei, name, None), {})
            self.assertEqual(indian_orders.records("1", name, address), {})
        # Aurobindo's other units are not Unit VII.
        address = self.sites["3007373532"]["registered_address"]
        self.assertEqual(indian_orders.records("3007373532", "Aurobindo Pharma", address.replace("VII", "VIII")), {})

    def test_never_offered_as_an_option(self):
        drugs = {d["ndc"]: d for d in read("search_index")}
        for d in drugs.values():
            for option in d["more_documented_alternatives"]:
                self.assertFalse({f["fei"] for f in drugs[option]["factories"]} & indian_orders.UNITS.keys())

    def test_absent_from_government_build(self):
        site = self.sites["3011255967"]
        row = {"fei": "3011255967", "country": "IN", "registrant": site["name"], "linkage_method": "DAILYMED_SPL"}
        registration = (site["name"], site["registered_address"], [])
        with patch.object(src, "provenance", return_value={}):
            self.assertIn("regulatory_orders", etl.factory(row, registration, {}))
            self.assertNotIn("regulatory_orders", etl.factory(row, registration, {}, fda_only=True))


def label(*paragraphs, code="INFORMATION FOR PATIENTS SECTION"):
    body = "".join(f"<paragraph>{p}</paragraph>" for p in paragraphs)
    return ET.fromstring(
        f'<document xmlns="urn:hl7-org:v3"><section><code code="34076-0" displayName="{code}"/>'
        f"<text>{body}</text></section></document>"
    )


class LabelProseTests(unittest.TestCase):
    def test_statements(self):
        for paragraphs, role, text, country in [
            (
                ["Manufactured by Sandoz GmbH for<br/>Sandoz Inc., Princeton, NJ 08540"],
                "manufactured_by", "Manufactured by: Sandoz GmbH for Sandoz Inc., Princeton, NJ 08540", None,
            ),
            (
                ["Distributed by:", "Ascend Laboratories, LLC", "Manufactured by:", "Alkem Laboratories Ltd.,", "Mumbai 400 013, INDIA.", "Revised: 01/2025"],
                "manufactured_by", "Manufactured by: Alkem Laboratories Ltd., Mumbai 400 013, INDIA.", "India",
            ),
            (
                ["Manufactured for:<br/>Camber Pharmaceuticals, Inc.<br/>Piscataway, NJ 08854<br/>By: HETERO<sup>TM</sup><br/>Hetero Labs Limited, India"],
                "manufactured_by", "By: HETERO, Hetero Labs Limited, India", "India",
            ),
            (["Distributed by:", "Rising Health, LLC", "Saddle Brook, NJ 07663", "Made in India"], "distributed_by", "Distributed by: Rising Health, LLC, Saddle Brook, NJ 07663 (made in India)", "India"),
            # A distributor's own address is not where the drug was made.
            (["Distributed by: Epic Pharma, LLC, Laurelton, NY 11413 USA"], "distributed_by", "Distributed by: Epic Pharma, LLC, Laurelton, NY 11413 USA", None),
        ]:
            found = label_prose.maker(label(*paragraphs))
            self.assertEqual((found["role"], found["text"], found["country_mentioned"]), (role, text, country))
            self.assertEqual(found["section"], "Information for patients")

    def test_boilerplate_is_rejected(self):
        for paragraphs in [
            ["A decision should be made by a physician whether to discontinue nursing."],
            ["Rifampin is manufactured by fermentation. Blood counts were made for each patient."],
            ["The container closure is not made with natural rubber latex."],
            ["Manufactured by:"],
            ["Manufactured by: the applicant"],
            ["Manufactured for:", "Lake Zurich, IL 60047"],
            ["Repackaged By / Distributed By: RemedyRepack Inc.", "Indiana, PA 15701"],
            ["Repackaged and Distributed By:", "Remedy Repack, Inc."],
            ["Relabeled by:", "Proficient Rx LP"],
            # Two different makers: the text cannot say which one made this product.
            ["Manufactured by:", "Gland Pharma Limited", "Manufactured by:", "Alembic Pharmaceuticals Limited"],
        ]:
            self.assertIsNone(label_prose.maker(label(*paragraphs)), paragraphs)

    def test_several_labels_must_agree(self):
        one = {"text": "Manufactured by: Lupin Limited, India", "role": "manufactured_by"}
        same = {"text": "Manufactured by: Lupin Ltd, Goa", "role": "manufactured_by"}
        other = {"text": "Manufactured by: Cipla Ltd, India", "role": "manufactured_by"}
        self.assertEqual(label_prose.agreed([None, one, same]), one)
        self.assertIsNone(label_prose.agreed([one, other]))
        self.assertIsNone(label_prose.agreed([None]))

    def test_prose_never_becomes_a_link_or_credit(self):
        labels = read("spl_evidence")
        named = 0
        for d in read("search_index"):
            detail = labels.get(d["ndc"])
            prose = (detail or {}).get("label_prose_maker")
            if prose:
                self.assertEqual(set(prose), {"text", "role", "country_mentioned", "section"})
                self.assertIn(prose["role"], label_prose.ROLES)
                self.assertLessEqual(len(prose["text"]), label_prose.MAX_TEXT + 40)
            if d["site_link_status"] == "unlinked_fda_listed":
                named += bool(prose)
                self.assertEqual((d["factories"], d["best_tier"]), ([], "undisclosed"))
                self.assertFalse(d["evidence_flags"].keys() - {"has_undisclosed"})
                self.assertFalse(spl.operations((detail or {}).get("direct_declarations", [])) & (spl.API | spl.FDF))
        self.assertGreater(named, 500)
        for ndc, role in (("0781-2613", "manufactured_by"), ("0781-1852", "manufactured_by"), ("0093-3147", "manufactured_for"), ("50111-334", "manufactured_by")):
            self.assertEqual(labels[ndc]["label_prose_maker"]["role"], role)
        # The fields that decide links, tiers and certificates read operations only.
        product = '<code code="1234-567" codeSystem="2.16.840.1.113883.6.69"/>'
        raw = (
            '<document xmlns="urn:hl7-org:v3"><setId root="11111111-2222-3333-4444-555555555555"/>'
            '<versionNumber value="1"/><effectiveTime value="20260101"/><subject><manufacturedProduct>'
            f"<manufacturedProduct>{product}</manufacturedProduct></manufacturedProduct></subject>"
            "<section><text><paragraph>Manufactured by: Sandoz GmbH, Austria</paragraph></text></section></document>"
        ).encode()
        ((_, parsed),) = spl.parse_label(raw, {}, dict(spl.header(raw), retrieved_at="2026-12-25"))
        record = spl.evidence("1234-567", [parsed], {})
        self.assertEqual(record["label_prose_maker"]["country_mentioned"], "Austria")
        self.assertNotIn("prose", json.dumps(record["label_sets"]))
        self.assertEqual(spl.status(record), "no_operations")
        self.assertEqual(spl.identity(record, spl.FDF), "unresolved")
        self.assertEqual(spl.operations(spl.established(record)), set())


class ListedProductTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = read("search_index")
        cls.drugs = {d["ndc"]: d for d in cls.rows}
        cls.meta = read("meta")

    def test_listed_antibiotics_without_links(self):
        unlinked = [d for d in self.rows if d["site_link_status"] == "unlinked_fda_listed"]
        self.assertEqual(len(unlinked), self.meta["quality_metrics"]["unlinked_fda_antibiotics"])
        self.assertEqual(len(unlinked), self.meta["counts"]["unlinked_antibiotics"])
        self.assertGreater(len(unlinked), 1000)
        for ndc in ("0093-3147", "50111-334"):
            d = self.drugs[ndc]
            self.assertEqual((d["site_link_status"], d["best_tier"], d["factories"]), ("unlinked_fda_listed", "undisclosed", []))
            self.assertGreater(d["medicaid_rx_2025"], 0)
        for d in unlinked:
            self.assertTrue(d["is_antibiotic"])
            # Nothing is documented about a site nobody has named.
            self.assertEqual(
                {d["evidence_summary"][k] for k in ("company_reporting", "certificate_scope", "regulatory_record")},
                {"unresolved"},
            )
        for d in self.rows:
            self.assertFalse(any(self.drugs[n]["site_link_status"] != "linked" for n in d["more_documented_alternatives"]))

    def test_brand_names(self):
        self.assertEqual(self.drugs["0069-3060"]["brand_name"], "Zithromax")
        self.assertNotIn("brand_name", self.drugs["0093-3147"])
        for d in self.rows:
            if "brand_name" in d:
                self.assertNotEqual(d["brand_name"].lower(), d["generic_name"].lower())

    def test_active_listing(self):
        row = {"product_type": "HUMAN PRESCRIPTION DRUG", "finished": True}
        day = date(2026, 12, 25)
        for change, expected in [
            ({}, True),
            ({"marketing_end_date": "20270101"}, True),
            ({"marketing_end_date": "20261225"}, True),
            ({"marketing_end_date": "20261224"}, False),
            ({"finished": False}, False),
            ({"product_type": "HUMAN OTC DRUG"}, False),
            ({"product_type": "BULK INGREDIENT"}, False),
        ]:
            self.assertEqual(etl.listed(dict(row, **change), day), expected, change)

    @unittest.skipUnless((src.CACHE / "ndc.zip").exists(), "Needs the cached FDA NDC directory")
    def test_every_active_antibiotic_is_indexed(self):
        day = date.fromisoformat(self.meta["generated_at"][:10])
        missing = {
            r["product_ndc"]
            for r in src.ndc_directory()
            if etl.listed(r, day)
            and r.get("generic_name")
            and r["product_ndc"] not in self.drugs
            and etl.drug_info(r, {}, {})["is_antibiotic"]
        }
        self.assertEqual(missing, set())

    def test_internal_notes_stay_out_of_public_text(self):
        companies = {c["slug"]: c for c in read("companies")}
        self.assertIn("broader wording", companies["aurobindo"]["internal_audit_note"])
        public = [c["public_disclosure_note"] + (c["amr_benchmark_summary"] or "") for c in companies.values()]
        public += [e["summary"] for f in read("factories").values() for e in f["evidence"]]
        for text in public:
            self.assertNotRegex(text, r"(?i)broader wording|overview|todo|double.?check|internal|reviewer")

    def test_quality_metrics(self):
        labels = read("spl_evidence")
        published = self.meta["quality_metrics"]
        result = quality.site_agreement(self.rows, labels)
        self.assertEqual((result["checked"], result["agreed"]), (published["cross_source_checked"], published["cross_source_agreed"]))
        self.assertEqual(published["cross_source_site_agreement_pct"], round(100 * result["agreed"] / result["checked"], 1))
        self.assertGreater(result["checked"], 2000)
        self.assertEqual(len(result["disagreements"]), result["checked"] - result["agreed"])
        self.assertEqual(published["indian_orders_factories"], 5)
        self.assertEqual(published["ob_false_only_product_count"], 0)
        # A link that came from the label itself can never count as agreement with it.
        row = {"ndc": "1", "is_antibiotic": True, "factories": [{"fei": "9", "linkage_method": "DAILYMED_SPL"}]}
        declared = {"fei": "9", "operation_codes": ["C43360"]}
        detail = {"direct_declarations": [declared], "source_declarations": [], "source_traversal_status": "not_applicable"}
        self.assertEqual(quality.site_agreement([row], {"1": detail})["checked"], 0)
        row["factories"][0]["linkage_method"] = "SPL_DUNS_FEI"
        self.assertEqual(quality.site_agreement([row], {"1": detail})["agreed"], 1)

    def test_factory_ids_have_no_leading_zeros(self):
        sites = read("factories")
        self.assertFalse([fei for fei in sites if not re.fullmatch(r"[1-9]\d*", fei)])
        groups = defaultdict(set)
        for d in self.rows:
            if d["ob_group_id"]:
                groups[d["ob_group_id"]].add(d["labeler"])
        self.assertEqual(self.meta["counts"]["indexed_ob_groups"], len(groups))
        self.assertTrue(all(equivalence.A_CODE.fullmatch(g.rsplit("|", 1)[1]) for g in groups))


class AccuracyAuditTests(unittest.TestCase):
    def test_sample_is_reproducible_and_reviewed(self):
        index, factories = read("search_index"), read("factories")
        chosen, sizes = accuracy_audit.sample(index, factories)
        self.assertEqual(chosen, accuracy_audit.sample(index[::-1], factories)[0])
        self.assertEqual(len({d["ndc"] for _, d in chosen}), 100)
        self.assertEqual(sum(sizes.values()), sum(d["is_antibiotic"] for d in index))
        with accuracy_audit.REVIEW.open(encoding="utf-8", newline="") as file:
            review = {r["ndc"]: r for r in csv.DictReader(file)}
        self.assertEqual(len(review), 100)
        for r in review.values():
            self.assertIn(r["role"], {"", *label_prose.ROLES})
            self.assertEqual(bool(r["role"]), bool(r["maker"]))
        # Scored only while the sample matches the review. A data refresh needs a new reading first.
        if {d["ndc"] for _, d in chosen} == review.keys():
            result = accuracy_audit.score_prose(chosen, read("spl_evidence"), review)
            self.assertGreaterEqual(result["tp"] / (result["tp"] + result["fp"]), 0.95)
            self.assertGreaterEqual(result["tp"] / (result["tp"] + result["fn"]), 0.95)

    def test_wilson_interval(self):
        low, high = accuracy_audit.wilson(81, 263)  # Newcombe 1998, Table I.
        self.assertAlmostEqual(low, 25.53, places=2)
        self.assertAlmostEqual(high, 36.62, places=2)
        self.assertAlmostEqual(accuracy_audit.wilson(10, 10)[1], 100)
        self.assertEqual(accuracy_audit.wilson(0, 10)[0], 0)
        self.assertIsNone(accuracy_audit.wilson(0, 0))

    def test_wrong_company_counts_twice(self):
        truth = {"1": {"role": "manufactured_by", "maker": "Lupin", "country": "India"}}
        said = {"text": "Manufactured by: Cipla, India", "role": "manufactured_by", "country_mentioned": "India"}
        result = accuracy_audit.score_prose([("x", {"ndc": "1"})], {"1": {"label_prose_maker": said}}, truth)
        self.assertEqual((result["tp"], result["fp"], result["fn"]), (0, 1, 1))


if __name__ == "__main__":
    unittest.main()
