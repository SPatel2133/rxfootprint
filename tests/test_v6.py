"""Medicaid volumes, Indian orders, label prose and FDA-listed products without a factory link. Offline."""

import csv
import json
import re
import time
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
    prose_sites,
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
        self.assertEqual(summary["undisclosed_rx_share_factory_only_pct"], summary["undisclosed_rx_share_pct"])
        # Counting the labeler's own reporting can only lower the share.
        unreported = [d for d in silent if not ref.labeler_reports(d["labeler"])]
        share = 100 * sum(d["medicaid_rx_2025"] for d in unreported) / summary["total_antibiotic_rx"]
        self.assertAlmostEqual(summary["undisclosed_rx_share_with_labeler_pct"], share, delta=0.05)
        self.assertLess(summary["undisclosed_rx_share_with_labeler_pct"], summary["undisclosed_rx_share_factory_only_pct"])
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


def document(*sections, ndcs=()):
    """A label from (LOINC code, body) pairs, covering the given product codes."""
    products = "".join(f'<code code="{n}" codeSystem="2.16.840.1.113883.6.69"/>' for n in ndcs)
    body = "".join(f'<section><code code="{code}"/><text>{text}</text></section>' for code, text in sections)
    return ET.fromstring(f'<document xmlns="urn:hl7-org:v3">{products}{body}</document>')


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

    def check(self, found, role, text, country):
        self.assertEqual((found["role"], found["text"], found["country_mentioned"]), (role, text, country))

    def test_distributor_heading(self):
        yiling = ["Yiling Pharmaceutical Ltd", "No. 36 Zhujiang Road, Shijiazhuang, 050035, China."]
        las_vegas = ["Distributor:", "Yiling Pharmaceutical, Inc.", "5348 Vegas Dr., Las Vegas, NV 89108, USA"]
        # The distributor's address must not become the maker's country.
        self.check(
            label_prose.maker(label("Manufacturer:", *yiling, *las_vegas)),
            "manufactured_by", "Manufacturer: Yiling Pharmaceutical Ltd, No. 36 Zhujiang Road, Shijiazhuang, 050035, China.", "China",
        )
        self.check(
            label_prose.maker(label("Distributor:", "Dr. Reddy’s Laboratories Inc.,", "Princeton, NJ 08540", "Made in India")),
            "distributed_by", "Distributor: Dr. Reddy’s Laboratories Inc., Princeton, NJ 08540 (made in India)", "India",
        )
        self.assertIsNone(label_prose.maker(label("Ask your distributor for a replacement.", "The distributor is Acme Inc.")))
        self.check(
            label_prose.maker(label("Manufactured by, Packed by, Distributed by:", "Baxter Healthcare Corporation<br/>Deerfield, IL 60015 USA")),
            "manufactured_by", "Manufactured by, Packed by, Distributed by: Baxter Healthcare Corporation, Deerfield, IL 60015 USA", "United States",
        )

    def test_country_after_the_next_company(self):
        both = ["Manufactured by:<br/>QILU Antibiotics Pharmaceutical Co., Ltd.", "Manufactured for:<br/>Hikma Pharmaceuticals USA Inc.<br/>Berkeley Heights, NJ 07922"]
        text = "Manufactured by: QILU Antibiotics Pharmaceutical Co., Ltd."
        self.check(label_prose.maker(label(*both, "Made in China")), "manufactured_by", text + " (made in China)", "China")
        self.check(label_prose.maker(label(*both)), "manufactured_by", text, None)
        usa = ["Manufactured by: Chartwell Pharmaceuticals, LLC.", "Congers, NY 10920", "Manufactured for: Chartwell RX, LLC.", "Congers, NY 10920", "Made in USA"]
        self.assertEqual(label_prose.maker(label(*usa))["country_mentioned"], "United States")
        # A printed address wins, and a repackager's line or a distant one says nothing about the maker.
        self.assertEqual(label_prose.maker(label("Manufactured by:", "Lupin Limited, Goa, India", "Distributed by:", "Acme Inc.", "Made in USA"))["country_mentioned"], "India")
        for between in (["Repackaged by:", "Acme Inc."], ["Store in a dry place."] * 10):
            found = label_prose.maker(label("Manufactured by: Lupin Limited", *between, "Distributed by: Acme Inc.", "Made in USA"))
            self.check(found, "manufactured_by", "Manufactured by: Lupin Limited", None)

    def test_side_by_side_columns(self):
        def table(*rows):
            cells = "".join("<tr>" + "".join(f"<td>{c}</td>" if c != "2" else '<td colspan="2"/>' for c in row) + "</tr>" for row in rows)
            return document(("34076-0", f"<table><tbody>{cells}</tbody></table>"))

        heads = ["Manufactured by", "Manufactured for", "Relabeled by"]
        body = [["Apotex Inc.", "Apotex Corp.", "Proficient Rx LP"], ["Toronto, Ontario", "Weston, Florida", "San Antonio, TX"], ["Canada M9L 1T9", "", ""]]
        apotex = ("manufactured_by", "Manufactured by: Apotex Inc., Toronto, Ontario, Canada M9L 1T9", "Canada")
        self.check(label_prose.maker(table(heads, *body)), *apotex)
        self.check(label_prose.maker(table(["Rx Only", "", ""], heads, *body)), *apotex)
        order = [1, 0, 2]
        self.check(label_prose.maker(table(*([row[i] for i in order] for row in [heads, *body]))), *apotex)
        # A wide cell above keeps later columns in place.
        self.check(label_prose.maker(table(["Manufactured for:", "", "Manufactured by:"], ["Apotex Corp.", "", "Gland Pharma Limited, India"], ["2", "Hyderabad"])),
                   "manufactured_by", "Manufactured by: Gland Pharma Limited, India, Hyderabad", "India")
        # One heading per row, or a heading beside its own text, still reads across.
        self.check(label_prose.maker(table(["Manufactured by:", "Lupin Limited, India"], ["Distributed by:", "Acme Inc."])),
                   "manufactured_by", "Manufactured by: Lupin Limited, India", "India")
        # Columns flattened into lines: the names still follow the order of the headings.
        for text in (["Manufactured by: Manufactured for:<br/>Apotex Inc. Apotex Corp.<br/>Toronto, Ontario Weston, FL<br/>Canada 33326"],
                     ["Manufactured by:<br/>Manufactured for: Apotex Inc. Apotex Corp. Toronto, Ontario Weston, FL Canada 33326 M9L 1T9"]):
            self.check(label_prose.maker(label(*text)), "manufactured_by", "Manufactured by: Apotex Inc., Canada", "Canada")
        lupin = label("Manufactured for: Manufactured by", "Lupin Pharmaceuticals, Inc. Lupin Limited", "Naples, FL 34108, Mandideep 462046", "United States INDIA")
        self.check(label_prose.maker(lupin), "manufactured_by", "Manufactured by: Lupin Limited", "India")
        # An unread heading, such as a logo, followed by one company is not a pair.
        self.check(label_prose.maker(label("Manufactured by:", "Distributed by:", "Rising Health, LLC, Saddle Brook, NJ 07663")),
                   "distributed_by", "Distributed by: Rising Health, LLC, Saddle Brook, NJ 07663", None)

    def test_one_country_in_flattened_columns(self):
        def read_pair(tail, headings="Manufactured by: Manufactured for:"):
            return label_prose.maker(label(headings, "Acme Inc. Example Corp.", tail))

        self.check(read_pair("Montreal, Quebec Austin, Texas Canada 78701"),
                   "manufactured_by", "Manufactured by: Acme Inc., Canada", "Canada")
        for ambiguous in ("Canada", "Austin, TX Toronto, Ontario Canada", "Montreal, Quebec Austin, TX Canada"):
            self.check(read_pair(ambiguous), "manufactured_by", "Manufactured by: Acme Inc.", None)
        self.check(read_pair("Montreal, Quebec Austin, TX Canada 78701", "Manufactured for: Manufactured by:"),
                   "manufactured_by", "Manufactured by: Example Corp.", None)

    def test_second_plant_in_a_column_blocks_the_match(self):
        """60505-4946 names two Qilu plants. The first used to be lost beside "Manufactured for:"."""
        site = "<tr><td>Manufactured by:</td></tr><tr><td>QILU Antibiotics Pharmaceutical Co., Ltd.</td></tr><tr><td>Jinan, 250105, China</td></tr>"
        columns = (
            "<tr><td>Manufactured by:</td><td>Manufactured for:</td></tr><tr><td>Qilu Pharmaceutical Co., Ltd.</td><td>Apotex Corp.</td></tr>"
            "<tr><td>High Tech Zone</td><td>Weston, Florida</td></tr><tr><td>Jinan, 250101, China</td><td>USA, 33326</td></tr>"
        )

        def match(*tables):
            found = label_prose.sections(document(("34076-0", "".join(f"<table>{t}</table>" for t in tables))))
            makers = sorted({s["text"] for s in found if s["role"] == "manufactured_by"})
            return makers, prose_sites.match(label_prose.best(found), makers)

        self.assertEqual(match(site)[1]["fei"], "3009831352")
        makers, found = match(columns, site)
        self.assertEqual(len(makers), 2)
        self.assertIsNone(found)

    def test_device_maker_is_not_the_drug_maker(self):
        pari = "<paragraph>Manufactured by:</paragraph><paragraph>PARI Respiratory Equipment, Inc.<br/>Midlothian, Virginia 23112 USA</paragraph>"
        insmed = "<paragraph>Manufactured for:</paragraph><paragraph>Insmed Incorporated<br/>Bridgewater, NJ 08807</paragraph>"
        self.check(label_prose.maker(document(("42229-5", insmed), ("59845-8", pari))),
                   "manufactured_for", "Manufactured for: Insmed Incorporated, Bridgewater, NJ 08807", None)
        # Instructions that name the drug's own company, or stand alone, are about the drug.
        hovione = "<paragraph>Distributed by: Viatris Specialty LLC</paragraph><paragraph>Manufactured by: Hovione FarmaCiencia, S.A., Loures, Portugal</paragraph>"
        for sections in ([("51945-4", "<paragraph>Distributed by: Viatris Specialty LLC</paragraph>"), ("59845-8", hovione)], [("59845-8", hovione)]):
            self.assertEqual(label_prose.maker(document(*sections))["country_mentioned"], "Portugal")

    def test_panels_belong_to_their_product(self):
        def panel(ndc, role, country):
            return "51945-4", f"<paragraph>NDC {ndc}-01</paragraph><paragraph>{role}:</paragraph><paragraph>Bayer HealthCare Inc.</paragraph><paragraph>Manufactured in {country}</paragraph>"

        shared = document(
            panel("50419-754", "Manufactured by", "Germany"), panel("50419-773", "Manufactured for", "Italy"), ndcs=("50419-754", "50419-773", "50419-999")
        )
        found = label_prose.sections(shared)
        for ndc, role, country in (("50419-754", "manufactured_by", "Germany"), ("50419-773", "manufactured_for", "Italy"), ("50419-999", "manufactured_by", "Germany")):
            best = label_prose.best(label_prose.about(found, ndc))
            self.assertEqual((best["role"], best["country_mentioned"]), (role, country), ndc)
        # A code the label does not cover, such as a telephone number or a source product, ties nothing.
        (other,) = label_prose.sections(document(panel("11111-222", "Manufactured by", "Germany"), ndcs=("50419-773",)))
        self.assertEqual(other["products"], set())

    def test_published_statements_after_the_second_audit(self):
        labels = read("spl_evidence")
        for ndc, role, company, country in (
            ("51655-490", "manufactured_by", "Yiling Pharmaceutical Ltd", "China"),
            ("0143-9430", "manufactured_by", "QILU Antibiotics", "China"),
            ("62135-615", "manufactured_by", "Chartwell Pharmaceuticals", "United States"),
            ("43598-326", "distributed_by", "Reddy", "India"),
            ("71558-590", "manufactured_for", "Insmed", None),
            ("71205-420", "manufactured_by", "Apotex Inc.", "Canada"),
            ("68071-1588", "manufactured_by", "Apotex Inc., Canada", "Canada"),
            ("72189-108", "manufactured_by", "Apotex Inc., Canada", "Canada"),
            ("80425-0239", "manufactured_by", "Apotex Inc., Canada", "Canada"),
            ("60505-6098", "manufactured_by", "Gland Pharma", "India"),
            ("50419-773", "manufactured_for", "Bayer", "Italy"),
        ):
            found = labels[ndc]["label_prose_maker"]
            self.assertEqual((found["role"], found["country_mentioned"]), (role, country), ndc)
            self.assertIn(company, found["text"])
        yiling = [d["label_prose_maker"] for d in labels.values() if "Yiling" in ((d["label_prose_maker"] or {}).get("text") or "")]
        self.assertGreater(len(yiling), 10)
        self.assertEqual({y["country_mentioned"] for y in yiling if y["role"] == "manufactured_by"}, {"China"})

    def test_parser_time_grows_with_length(self):
        def seconds(text):
            root = label(text)
            start = time.perf_counter()
            label_prose.maker(root)
            return time.perf_counter() - start

        for piece in ("Manufactured by: Manufactured for: ", "Manufactured by: A Inc. B ", "Distributor: ", "made in A B ", "Aa Bb, ", "<br/>Manufactured by:<br/>Manufactured for: Aa Bb"):
            # Quadratic time would need many minutes here.
            self.assertLess(seconds(piece * 20000), 10, piece)
        heads = "<tr><td>Manufactured by:</td><td>Manufactured for:</td></tr><tr><td>Acme Inc."
        depth = 40  # Reading nested rows twice would take 2^40 steps.
        nested = label_prose.lines(ET.fromstring(f"<text xmlns='urn:hl7-org:v3'>{('<table>' + heads) * depth}{'</td><td/></tr></table>' * depth}</text>"))
        self.assertEqual(nested.count("Acme Inc."), depth)
        cells = "<td>Manufactured by:</td>" * 3000
        start = time.perf_counter()
        label_prose.maker(document(("34076-0", f"<table><tr>{cells}</tr>{f'<tr>{cells}</tr>' * 3}</table>")))
        self.assertLess(time.perf_counter() - start, 10)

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
        self.assertGreater(named, 300)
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
        self.assertGreater(len(unlinked), 300)
        d = self.drugs["50111-334"]  # Its label prints one maker and place, which is a lead and not a link by ID.
        self.assertEqual([(f["linkage_method"], f["tier"]) for f in d["factories"]], [("SPL_PROSE_UNIQUE_FEI", "undisclosed")])
        self.assertEqual(d["best_tier"], "undisclosed")
        for ndc in ("0093-3147",):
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


def make(ndc, group="DRUG|INJECTABLE;INJECTION|1GM/VIAL|AP", tier="undisclosed", **fields):
    row = {"ndc": ndc, "labeler": "L" + ndc, "ob_group_id": group, "best_tier": tier, "factories": [{"fei": ndc, "tier": tier}]}
    return {**row, **fields}


class HardeningTests(unittest.TestCase):
    """Version 7 regressions: injectables, attribution, regulatory orders and public fields."""

    @classmethod
    def setUpClass(cls):
        cls.rows = read("search_index")
        cls.drugs = {d["ndc"]: d for d in cls.rows}
        cls.sites = read("factories")
        cls.meta = read("meta")

    @staticmethod
    def application(d):
        return d["anda"] or d.get("nda")

    def test_tier_order_matches_the_web_app(self):
        text = (Path(__file__).parents[1] / "web/src/lib/tiers.ts").read_text(encoding="utf-8")
        (body,) = re.findall(r"^export const TIERS\b[^=]*=\s*\[(.*?)\]", text, re.MULTILINE | re.DOTALL)
        self.assertEqual(equivalence.TIERS, tuple(re.findall(r'"(\w+)"', body)))
        self.assertIs(etl.TIERS, equivalence.TIERS)
        # Regional context alone never ranks below a site's own EPA record.
        self.assertEqual(min(("epa_flagged", "hotspot_undisclosed"), key=equivalence.TIERS.index), "hotspot_undisclosed")

    def test_injectables_join_the_orange_book(self):
        grouped = defaultdict(list)
        for d in self.rows:
            if (d["ob_group_id"] or "").endswith("|AP"):
                grouped[d["ob_group_id"]].append(d)
        self.assertGreaterEqual(sum(map(len, grouped.values())), 500)  # 360 before strengths were resolved.
        # Equivalents under another application, whatever is known about their sites.
        independent = sum(
            any(self.application(o) != self.application(d) for o in group) for group in grouped.values() for d in group
        )
        self.assertGreaterEqual(independent, 150)
        # Far fewer have an option that is also better documented. There were none before.
        self.assertGreaterEqual(sum(bool(d["more_documented_alternatives"]) for g in grouped.values() for d in g), 40)
        for ndc, group in {
            "43598-413": "DAPTOMYCIN|POWDER;INTRAVENOUS|500MG/VIAL|AP",
            "35369-0501": "PIPERACILLIN SODIUM; TAZOBACTAM SODIUM|INJECTABLE;INJECTION|EQ 4GM BASE/VIAL;EQ 500MG BASE/VIAL|AP",
            "63323-284": "VANCOMYCIN HYDROCHLORIDE|INJECTABLE;INJECTION|EQ 1GM BASE/VIAL|AP",
            "72485-412": "MEROPENEM|INJECTABLE;INJECTION|1GM/VIAL|AP",
            "25021-122": "CEFEPIME HYDROCHLORIDE|INJECTABLE;INJECTION|EQ 2GM BASE/VIAL|AP",
        }.items():
            self.assertEqual((self.drugs[ndc]["ob_group_id"], self.drugs[ndc]["te_code"]), (group, "AP"), ndc)

    def test_injectable_strengths(self):
        def key(orange, *strengths, pack=(), route="INTRAVENOUS", names=("DRUG",), heading="INJECTABLE;INJECTION"):
            rows = [
                {
                    "Ingredient": "; ".join(sorted(n + " SODIUM" for n in names)), "DF;Route": heading, "Strength": text,
                    "Appl_Type": "A", "Appl_No": "1", "TE_Code": "AP", "Type": "RX",
                }
                for text in orange
            ]
            active = [{"name": n + " SODIUM", "strength": x} for n, x in zip(names, strengths)]
            packaging = [{"description": f"10 VIAL in 1 CARTON (1-1-1)  / {p} (1-1-2)"} for p in pack]
            text = " + ".join(re.sub("/1$", "", x) for x in strengths)
            found = src.product_key("ANDA-1", text, active, packaging, route, src.orange_applications(rows))
            return next((o for o, row in zip(orange, rows) if src.orange_key(row) == found), None)

        vial = ("EQ 500MG BASE/VIAL", "EQ 1GM BASE/VIAL")
        bags = ("200MG/100ML", "400MG/200ML")
        both = ("EQ 2GM BASE/VIAL;EQ 250MG BASE/VIAL", "EQ 4GM BASE/VIAL;EQ 500MG BASE/VIAL")
        for orange, strengths, options, expected in [
            (vial, ["1 g/1"], {}, vial[1]),
            (vial, ["1 g/20mL"], {}, vial[1]),
            (vial, ["1 g/20mL"], {"pack": ["20 mL in 1 VIAL"]}, vial[1]),
            (vial, ["50 mg/mL"], {"pack": ["10 mL in 1 VIAL"]}, vial[0]),
            (vial, ["330 mg/mL"], {"pack": ["3 mL in 1 VIAL"]}, vial[1]),
            (vial, ["1 g/1.5g"], {"pack": ["1.5 g in 1 VIAL"]}, vial[1]),
            # A concentration alone never becomes a vial size, even when the digits agree.
            (vial, ["500 mg/mL"], {}, None),
            (("50MG/VIAL",), ["50 mg/mL"], {}, None),
            (vial, ["2 g/20mL"], {}, None),
            (vial, ["1 g/20mL"], {"route": "ORAL"}, None),
            # A bulk vial listed by concentration takes its size from the package.
            (("EQ 5GM BASE/VIAL", "EQ 10GM BASE/VIAL"), ["500 mg/10mL"], {"pack": ["100 mL in 1 VIAL"]}, "EQ 5GM BASE/VIAL"),
            (("EQ 250MG BASE/ML",), ["500 mg/2mL"], {}, "EQ 250MG BASE/ML"),
            (("EQ 250MG BASE/ML",), ["500 mg/4mL"], {}, None),
            (bags, ["400 mg/200mL"], {}, bags[1]),
            (bags, ["2 mg/mL"], {"pack": ["100 mL in 1 BAG"]}, bags[0]),
            (bags, ["2 mg/mL"], {"pack": ["100 mL in 1 BAG", "200 mL in 1 BAG"]}, None),
            (("5,000,000 UNITS/VIAL",), ["5000000 [iU]/1"], {}, "5,000,000 UNITS/VIAL"),
            (both, ["4 g/20mL", ".5 g/20mL"], {"names": ("PIPERACILLIN", "TAZOBACTAM")}, both[1]),
            # Ingredients pair by name, not by position.
            (both, [".5 g/20mL", "4 g/20mL"], {"names": ("TAZOBACTAM", "PIPERACILLIN")}, both[1]),
            (both, ["4 g/20mL", ".5 g/20mL"], {"names": ("TAZOBACTAM", "PIPERACILLIN")}, None),
            (both, ["4 g/20mL", ".25 g/20mL"], {"names": ("PIPERACILLIN", "TAZOBACTAM")}, None),
        ]:
            self.assertEqual(key(orange, *strengths, **options), expected, (orange, strengths, options))
        # Only injectable rows are resolved this way.
        self.assertIsNone(key(("1GM/PACKET", "1GM/5ML"), "2 g/10mL", heading="FOR SUSPENSION;ORAL"))

    def test_routes(self):
        for left, right, expected in [
            ("ORAL", "INTRAVENOUS", False),
            ("PARENTERAL", "ORAL", False),
            ("INTRAMUSCULAR, INTRAVENOUS", "INJECTION", True),
            ("INTRAVENOUS, ORAL", "ORAL", True),
            ("AURICULAR (OTIC)", "OTIC", True),
            ("VAGINAL", "INTRAVENOUS", False),
            (None, "ORAL", False),
        ]:
            self.assertEqual(src.routes_compatible(left, right), expected, (left, right))
        for ndc in ("68788-7549", "71205-253"):  # Azithromycin suspensions that FDA lists as "PARENTERAL".
            self.assertIsNone(self.drugs[ndc]["ob_group_id"])
            self.assertEqual(self.drugs[ndc]["more_documented_alternatives"], [])

    def test_no_option_repeats_an_application_route_or_unconfirmed_site(self):
        listed = 0
        for d in self.rows:
            for ndc in d["more_documented_alternatives"]:
                o = self.drugs[ndc]
                listed += 1
                self.assertNotEqual(self.application(o), self.application(d), (d["ndc"], ndc))
                self.assertEqual(o["te_code"], d["te_code"])
                if d["route"] and o["route"]:
                    self.assertTrue(src.routes_compatible(d["route"], o["route"]), (d["ndc"], ndc))
                for f in o["factories"]:
                    self.assertNotEqual(f["linkage_method"], "ADDRESS_MATCH", (d["ndc"], ndc))
                    self.assertIn(f["tier"], ("bsi_certified", "company_disclosed"))
        self.assertGreater(listed, 1000)

    def test_shared_applications(self):
        labelers = {n: d["shared_anda_labeler_count"] for n, d in self.drugs.items()}
        self.assertTrue(all(isinstance(v, int) and v >= 1 for v in labelers.values()))
        for app in ("ANDA-065523", "ANDA-065441"):
            counts = {labelers[d["ndc"]] for d in self.rows if d["anda"] == app}
            self.assertEqual(len(counts), 1, app)
            self.assertGreaterEqual(counts.pop(), 3, app)
        index = [
            make("1-1", anda="A", labeler="NuCare Pharmaceuticals, Inc."),
            make("1-2", anda="A", labeler="NuCare Pharmaceuticals,Inc"),
            make("1-3", anda="A", labeler="NuCare Pharmceuticals Inc."),  # FDA's spelling varies. The labeler code does not.
            make("2-1", anda="A", labeler="Teva"),
            make("3-1", anda="B", labeler="Teva"),
            make("4-1"),
        ]
        equivalence.mark_shared_applications(index)
        self.assertEqual([d["shared_anda_labeler_count"] for d in index], [2, 2, 2, 2, 1, 1])

    def test_address_matches_raise_no_flag(self):
        fairfield, davie = "2245641", "3003194604"
        self.assertTrue(self.sites[fairfield]["epa_violation_flag"])  # The site's own record keeps its facts.
        seen = 0
        for d in self.rows:
            unconfirmed = [f for f in d["factories"] if f.get("unconfirmed_address_match")]
            seen += len(unconfirmed)
            for f in unconfirmed:
                self.assertFalse(f["epa_violation_flag"])
                self.assertIsNone(f["hotspot_id"])
                self.assertIn(f["tier"], ("undisclosed", "company_disclosed", "bsi_certified"))
                if f.get("address_match_contradicted"):
                    self.assertEqual((f["tier"], f.get("bsi_certified", False)), ("undisclosed", False))
            if d["best_tier"] == "epa_flagged":
                self.assertTrue(any(f["linkage_method"] != "ADDRESS_MATCH" and f["epa_violation_flag"] for f in d["factories"]))
            if fairfield in {f["fei"] for f in unconfirmed}:
                self.assertNotEqual(d["best_tier"], "epa_flagged", d["ndc"])
        self.assertGreater(seen, 100)
        steered = {
            d["ndc"]
            for d in self.rows
            if any(f["fei"] == davie and f["linkage_method"] == "ADDRESS_MATCH" for f in d["factories"])
        }
        self.assertIn("0591-5553", steered)
        self.assertFalse([d["ndc"] for d in self.rows if steered & set(d["more_documented_alternatives"])])
        for ndc in ("0591-5553", "82804-173", "0093-1077"):
            (site,) = self.drugs[ndc]["factories"]
            self.assertTrue(site["address_match_contradicted"], ndc)
            self.assertEqual(self.drugs[ndc]["best_tier"], "undisclosed", ndc)

    def test_label_text_against_an_address_match(self):
        def status(text, country="US", name="Teva Pharmaceuticals USA, Inc.", role="manufactured_by", made=None, state="NJ"):
            site = {"name": name, "country": country, "registered_address": f"1 Main St, Town, New Jersey ({state}) 07004, United States (USA)"}
            return etl.address_match_status(site, {"text": text, "role": role, "country_mentioned": made})

        self.assertEqual(status("Manufactured In India By: Watson Pharma Private Ltd., Goa", made="India"), "contradicted")
        self.assertEqual(status("Manufactured By: Teva Pharmaceuticals USA, Inc., North Wales, PA 19454"), "contradicted")
        self.assertEqual(status("Manufactured By: Teva Pharmaceuticals USA, Inc., Fairfield, NJ 07004"), "corroborated")
        self.assertIsNone(status("Manufactured For: Teva Pharmaceuticals, Parsippany, NJ 07054", role="manufactured_for"))
        self.assertIsNone(status("Manufactured by: Another Firm Inc."))
        # The address after "for" is the distributor's.
        kundl = {"country": "AT", "name": "Sandoz GmbH"}
        self.assertEqual(status("Manufactured by: Sandoz GmbH for Hospira, Inc., Lake Forest, IL 60045, USA", **kundl), "corroborated")
        self.assertEqual(status("Manufactured in Slovenia by: Lek Pharmaceuticals d.d. for Sandoz Inc.", made="Slovenia", **kundl), "contradicted")
        self.assertEqual(status("Distributed by: X, Columbus, OH 43217 (made in India)", role="distributed_by", made="India"), "contradicted")
        self.assertIsNone(etl.address_match_status({"name": "X", "country": "US", "registered_address": None}, None))
        self.assertEqual(set(etl.LABEL_COUNTRY), set(label_prose.COUNTRIES))

    def test_source_label_sites(self):
        labels = read("spl_evidence")
        added = 0
        for d in self.rows:
            detail = labels.get(d["ndc"])
            if not detail or detail["source_traversal_status"] != "verified":
                continue
            makers = {x["fei"] for x in detail["source_declarations"] if x["fei"] and set(x["operation_codes"]) & spl.MAKING}
            linked = {f["fei"] for f in d["factories"]}
            self.assertLessEqual(makers & self.sites.keys(), linked, d["ndc"])
            added += sum(f["linkage_method"].startswith("DAILYMED_SPL_SOURCE") for f in d["factories"])
            if makers:
                self.assertEqual(d["site_link_status"], "linked", d["ndc"])
        self.assertGreater(added, 200)

    def test_orders_are_never_hidden_behind_company_reporting(self):
        routed = 0
        for d in self.rows:
            verified = [self.sites[f["fei"]] for f in d["factories"] if not etl.unconfirmed(f)]
            self.assertEqual(d.get("has_regulatory_order", False), any(f.get("regulatory_orders") for f in verified))
            regions = {f["hotspot_id"] for f in verified} | {
                (f.get("wastewater_destination") or {}).get("region_id") for f in verified
            }
            self.assertEqual(d.get("hotspot_linked", False), d["is_antibiotic"] and bool(regions - {None}), d["ndc"])
            routed += d["is_antibiotic"] and "patancheru_bollaram" in regions and d["best_tier"] == "company_disclosed"
        self.assertGreater(routed, 100)

    def test_registration_status(self):
        day = self.meta["generated_at"][:10]
        for site in self.sites.values():
            expires = site["registration_expiration_date"]
            listed = bool(site["registered_address"])
            self.assertEqual(site["registration_active"], listed and (expires is None or expires >= day), site["fei"])
            if expires:
                date.fromisoformat(expires)
        teva = next(c for c in read("companies") if c["slug"] == "teva")
        self.assertGreater(teva["unregistered_factories"], 0)
        self.assertEqual(teva["registered_factories"] + teva["unregistered_factories"], teva["total_factories"])
        row = {"fei": "1", "country": "US", "registrant": "X", "linkage_method": "SPL_DUNS_FEI"}
        with patch.object(src, "provenance", return_value={}):
            for registration, expires, active in [
                (("X", "1 Main St, Dover, Delaware (DE) 19901, United States (USA)", []), "2026-12-31", True),
                (("X", "1 Main St, Dover, Delaware (DE) 19901, United States (USA)", []), "2025-12-31", False),
                (None, None, False),
            ]:
                site = etl.factory(row, registration, {}, date(2026, 12, 26), expires=expires)
                self.assertEqual((site["registration_active"], site["registration_expiration_date"]), (active, expires))

    def test_public_files_carry_no_retired_fields(self):
        for path in etl.OUT.rglob("*.json"):
            text = path.read_text(encoding="utf-8")
            for word in (
                "has_cleaner_alternative", "internal_audit_note", "regulatory_orders_not_matched",
                "disclosure_gap_pct", "cleaner", "Hetero Labs. The filing",
            ):
                self.assertNotIn(word, text, path.name)

    def test_application_counts(self):
        counts = self.meta["application_counts"]
        ab = [d for d in self.rows if d["is_antibiotic"]]
        apps = {self.application(d) for d in ab} - {None}
        self.assertEqual(counts["total_antibiotic_applications"], len(apps))
        self.assertEqual(counts["nda_count"] + counts["anda_count"], len(apps))
        self.assertEqual(counts["unlinked_application_ndcs"], sum(not self.application(d) for d in ab))
        self.assertLess(counts["repackager_ndc_count"], len(ab))
        for key in ("api_missing_by_application_pct", "api_missing_by_ndc_pct", "repackager_medicaid_rx_share_pct"):
            self.assertTrue(0 <= counts[key] <= 100, key)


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
        # The sample moves with the data, the labels a person read do not. Score those still published.
        labels, drugs = read("spl_evidence"), {d["ndc"]: d for d in index}
        reviewed = [("reviewed", drugs[n]) for n in review if n in labels and n in drugs]
        self.assertGreater(len(reviewed), 80)
        result = accuracy_audit.score_prose(reviewed, labels, review)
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
