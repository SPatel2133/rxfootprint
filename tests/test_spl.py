"""Offline regressions against abridged DailyMed XML and EPA chart responses."""

import json
import unittest
import zipfile
from collections import defaultdict
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from urllib.error import HTTPError

from pipeline import build_data as build
from pipeline import sources as src
from pipeline import spl

FIXTURES = Path(__file__).parent / "fixtures"


def labels_from_xml(raw, index):
    return list(spl.parse_label(raw, index, dict(spl.header(raw), retrieved_at="2026-12-25")))


class LabelTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.index = json.loads((FIXTURES / "decrs.json").read_bytes())
        cls.labels = defaultdict(list)
        for path in sorted(FIXTURES.glob("*.xml")):
            for ndc, label in labels_from_xml(path.read_bytes(), cls.index):
                cls.labels[ndc].append(label)
        cls.records = {n: spl.evidence(n, group, cls.labels) for n, group in cls.labels.items()}

    def test_repack_source_form_discrepancy(self):
        record = self.records["50090-1648"]
        self.assertEqual(record["source_ndc"], "16571-412")
        self.assertEqual(record["source_traversal_status"], "form_discrepancy")
        self.assertIn("TABLET differs", record["source_discrepancy_note"])
        self.assertIn("TABLET, FILM COATED", record["source_discrepancy_note"])
        (direct,) = record["direct_declarations"]
        self.assertEqual(direct["operations"], ["REPACK", "RELABEL"])
        self.assertEqual((direct["fei"], direct["duns"]), ("1450743", "830016429"))
        self.assertIn("A-S Medication", direct["firm_name"])
        sources = record["source_declarations"]
        self.assertEqual({d["fei"] for d in sources}, {"3003053502", "3013151303"})
        self.assertTrue(all(d["referenced_product_code"] == "16571-412" for d in sources))
        self.assertEqual(spl.identity(record, spl.FDF), "partially_documented")
        self.assertEqual(spl.identity(record, spl.API), "unresolved")

    def test_source_guards_and_no_second_hop(self):
        a, b = "50090-1648", "16571-412"
        labels = deepcopy(self.labels)
        source = labels[b][0]
        source["identity"]["form"] = "TABLET"
        source["sources"] = ["68180-405"]
        verified = spl.evidence(a, labels[a], labels)
        self.assertEqual(verified["source_traversal_status"], "verified")
        self.assertEqual(spl.identity(verified, spl.FDF), "documented")
        self.assertEqual(spl.identity(verified, spl.API), "unresolved")
        for key, value in [
            ("application", "ANDA999999"),
            ("routes", ["C38276"]),
            ("ingredients", []),
            ("ingredients", [("4BA73M5E37", ("250", "mg", "1", "1"))]),
            ("ingredients", [("OTHER", ("500", "mg", "1", "1"))]),
        ]:
            with patch.dict(source["identity"], {key: value}):
                record = spl.evidence(a, labels[a], labels)
                self.assertEqual(record["source_traversal_status"], "identity_mismatch")
                self.assertEqual(record["source_declarations"], [])
        self.assertEqual(
            spl.evidence(a, labels[a], {b: [source, source]})["source_traversal_status"], "ambiguous"
        )
        with patch.dict(labels[a][0], {"sources": [a]}):
            self.assertEqual(spl.evidence(a, labels[a], labels)["source_declarations"], [])

    def test_ambiguous_decrs_identifier_does_not_resolve(self):
        with TemporaryDirectory() as folder, patch.object(src, "CACHE", Path(folder)):
            header = ["FEI_NUMBER", "DUNS_NUMBER"] + [""] * 12
            rows = [header] + [
                [fei, duns] + [""] * 11 + [excluded]
                for fei, duns, excluded in [
                    ("1", "123456789", "N"),
                    ("2", "123456789", "N"),
                    ("3", "012345678", "N"),
                    ("4", "012345678", "Y"),
                    ("3", "012345678", "N"),
                ]
            ]
            with zipfile.ZipFile(Path(folder) / "decrs.zip", "w") as archive:
                archive.writestr("drls_reg.txt", "\n".join("\t".join(row) for row in rows))
            self.assertEqual(src.duns_index(), {"012345678": "3"})

    def test_lupin_exact_operation_and_product(self):
        (site,) = self.records["68180-405"]["direct_declarations"]
        self.assertEqual(site["referenced_product_code"], "68180-405")
        self.assertEqual(site["fei"], "3002807511")
        self.assertEqual(site["operations"], ["API MANUFACTURE", "MANUFACTURE", "PACK"])
        self.assertEqual(site["operation_codes"], ["C82401", "C43360", "C84731"])
        # Leave the API code intact on sibling NDCs only. A document-wide join would leak it.
        xml = (
            (FIXTURES / "68180-405-v15.xml").read_bytes().replace(b'code="68180-405"', b'code="68180-407"', 1)
        )
        ((_, label),) = labels_from_xml(xml, self.index)
        self.assertEqual(spl.operations(label["declarations"]), {"C43360", "C84731"})
        ((_, label),) = labels_from_xml(xml, {})
        self.assertIsNone(label["declarations"][0]["fei"])
        self.assertFalse(spl.operations(label["declarations"]))

    def test_operation_codes_and_distinct_establishments(self):
        eugia = self.records["55150-208"]
        self.assertEqual(
            spl.operations(eugia["direct_declarations"], "3009883410"),
            {"C82401", "C43360", "C84731", "C25391"},
        )
        for n, feis in [
            ("67184-1007", {"3003802432", "3009831352"}),
            ("65862-186", {"3004021229", "3029511573"}),
        ]:
            self.assertEqual({d["fei"] for d in self.records[n]["direct_declarations"]}, feis)
        raw = (FIXTURES / "65862-186-v23.xml").read_bytes()
        # Display names stay unchanged. Only the exact FDA code is authoritative.
        modified = raw.replace(b"C43360", b"C101510", 2)
        ((_, label),) = labels_from_xml(modified, self.index)
        self.assertEqual(sum("FDF MANUFACTURE" in d["operations"] for d in label["declarations"]), 1)
        self.assertEqual(sum("MANUFACTURE" in d["operations"] for d in label["declarations"]), 1)
        self.assertEqual(spl.status(self.records["0781-2613"]), "no_operations")

    def test_complete_operation_list(self):
        # https://www.fda.gov/industry/structured-product-labeling-resources/business-operation
        self.assertEqual(len(spl.OPERATIONS), 32)
        self.assertEqual(len(set(spl.OPERATIONS.values())), 32)
        for code, name in {
            "C84732": "LABEL",
            "C84382": "STERILIZE",
            "C84386": "PARTICLE SIZE REDUCTION",
            "C70827": "SALVAGE",
            "C91403": "POSITRON EMISSION TOMOGRAPHY DRUG PRODUCTION",
            "C112113": "HUMAN DRUG COMPOUNDING OUTSOURCING FACILITY",
            "C73608": "DISTRIBUTES DRUG PRODUCTS UNDER OWN PRIVATE LABEL",
        }.items():
            self.assertEqual(spl.OPERATIONS[code], name)
        # A business operation qualifier, not an operation.
        self.assertNotIn("C106643", spl.OPERATIONS)
        raw = (FIXTURES / "68180-405-v15.xml").read_bytes()
        for code in ("C84732", "C84382", "C84386"):
            ((_, label),) = labels_from_xml(raw.replace(b"C43360", code.encode()), self.index)
            (site,) = label["declarations"]
            self.assertIn(spl.OPERATIONS[code], site["operations"])
            self.assertEqual(spl.operations([site]) & spl.FDF, set())
            self.assertIn(code, site["operation_codes"])

    def test_unknown_operation_codes_are_recorded(self):
        raw = (FIXTURES / "68180-405-v15.xml").read_bytes()
        info = dict(spl.header(raw), retrieved_at="2026-12-25")
        for changed, key in [
            (raw.replace(b"C43360", b"C999999"), ("C999999", spl.OPERATION_SYSTEM)),
            (raw.replace(b"C43360", b"C106643"), ("C106643", spl.OPERATION_SYSTEM)),
        ]:
            unknown = defaultdict(set)
            ((_, label),) = spl.parse_label(changed, self.index, info, unknown)
            self.assertEqual({(code, system) for code, _, system in unknown}, {key})
            self.assertEqual(set.union(*unknown.values()), {info["set_id"]})
            self.assertNotIn(key[0], spl.operations(label["declarations"]))
        unknown = defaultdict(set)
        list(spl.parse_label(raw, self.index, info, unknown))
        self.assertFalse(unknown)

    def test_labeling_supports_but_never_proves_repacking(self):
        def label(*codes):
            return {"declarations": [{"operation_codes": list(codes)}]}

        for codes, expected in [
            (("C73606",), True),
            (("C73606", "C84732"), True),
            (("C73607", "C73606", "C84732"), True),
            (("C84732",), False),
            (("C73606", "C84382"), False),
            (("C73606", "C43360"), False),
            ((), False),
        ]:
            self.assertEqual(spl.repack_only(label(*codes)), expected, codes)

    def test_refresh_fetches_missing_labels_first(self):
        raw = (FIXTURES / "55150-208-v10.xml").read_bytes()
        sid = spl.header(raw)["set_id"]
        other = "00000000-0000-0000-0000-000000000001"
        missing = "ffffffff-ffff-ffff-ffff-ffffffffffff"
        with TemporaryDirectory() as folder, patch.object(src, "CACHE", Path(folder)):
            cache = Path(folder) / "spl"
            cache.mkdir()
            info = dict(spl.header(raw), retrieved_at="2026-12-25")
            for name in (sid, other):
                (cache / (name + ".xml")).write_bytes(raw)
            manifest = {sid: info, other: dict(info, retrieved_at="2026-01-01")}
            (cache / "manifest.json").write_text(json.dumps(manifest))
            with patch.object(src, "fetch_batch") as fetch:
                spl.acquire([sid, other, missing], refresh=True)
                self.assertEqual(list(fetch.call_args.args[0]), [missing, other, sid])

    def test_package_specific_sets(self):
        record = self.records["0409-7333"]
        self.assertEqual(len(set(record["set_ids"])), 2)
        versions = {l["spl_version"]: l for l in record["label_sets"]}
        self.assertEqual(versions[20]["package_ndcs"], ["0409-7333-31", "0409-7333-49"])
        self.assertEqual(versions[21]["package_ndcs"], ["0409-7333-04", "0409-7333-11"])
        self.assertEqual(versions[21]["declarations"], [])
        self.assertEqual(spl.operations(versions[20]["declarations"], "3009831352"), {"C82401"})
        self.assertIsNone(record["spl_version"])

    def test_manifest_reuse_and_corruption_detection(self):
        raw = (FIXTURES / "55150-208-v10.xml").read_bytes()
        sid = spl.header(raw)["set_id"]
        with TemporaryDirectory() as folder, patch.object(src, "CACHE", Path(folder)):

            def fake(urls, parse, save, **options):
                self.assertEqual(options["workers"], 6)
                self.assertTrue(options["partial"])
                self.assertEqual(urls, {sid: spl.URL.format(sid)})
                save(sid, parse(sid, raw))

            with patch.object(src, "fetch_batch", side_effect=fake):
                original = spl.acquire([sid])
            with patch.object(src, "urlopen", side_effect=AssertionError("unexpected network")):
                self.assertEqual(spl.acquire([sid]), original)
            (Path(folder) / "spl" / (sid + ".xml")).write_bytes(b"bad")
            with patch.object(src, "fetch_batch", side_effect=fake) as fetch:
                self.assertEqual(spl.acquire([sid]), original)
                fetch.assert_called_once()

    def test_partial_batch_and_resume(self):
        raw = (FIXTURES / "55150-208-v10.xml").read_bytes()
        sid = spl.header(raw)["set_id"]
        missing = "00000000-0000-0000-0000-000000000001"
        with TemporaryDirectory() as folder, patch.object(src, "CACHE", Path(folder)):
            with patch.object(src, "urlopen") as fetch:
                fetch.return_value.__enter__.return_value.read.return_value = raw
                self.assertEqual(set(spl.acquire([sid])), {sid})
            with (
                patch.object(src, "urlopen", side_effect=TimeoutError),
                patch.object(src.time, "sleep"),
                patch("builtins.print"),
            ):
                self.assertEqual(set(spl.acquire([missing, sid])), {sid})
            with patch.object(src, "urlopen", side_effect=AssertionError("unexpected network")):
                self.assertEqual(set(spl.acquire([missing, sid], deadline=0)), {sid})
            manifest = json.loads((Path(folder) / "spl/manifest.json").read_bytes())
            self.assertEqual(set(manifest), {sid})

    def test_rate_limit_beyond_deadline_keeps_checkpoint(self):
        raw = (FIXTURES / "55150-208-v10.xml").read_bytes()
        sid = spl.header(raw)["set_id"]
        limited = HTTPError(spl.URL.format(sid), 429, "Too many requests", {"Retry-After": "300"}, None)
        with TemporaryDirectory() as folder, patch.object(src, "CACHE", Path(folder)):
            with patch.object(src, "urlopen") as fetch:
                fetch.return_value.__enter__.return_value.read.return_value = raw
                saved = spl.acquire([sid])
            with (
                patch.object(src, "urlopen", side_effect=limited) as fetch,
                patch.object(src.time, "sleep"),
                patch("builtins.print"),
            ):
                self.assertEqual(spl.acquire([sid], refresh=True), saved)
                fetch.assert_called_once()

    def test_published_coverage_and_summary(self):
        labels = json.loads((build.OUT / "spl_evidence.json").read_bytes())
        drugs = json.loads((build.OUT / "search_index.json").read_bytes())
        meta = json.loads((build.OUT / "meta.json").read_bytes())
        self.assertTrue({n for n, _ in build.SAMPLE} | spl.REGRESSION <= labels.keys())
        self.assertEqual(meta["spl_coverage"]["ndcs_covered"], len(labels))
        self.assertEqual(
            meta["spl_coverage"]["set_ids_matched"],
            len({s for x in labels.values() for s in x["set_ids"]}),
        )
        coverage = meta["spl_coverage"]
        antibiotics = {d["ndc"] for d in drugs if d["is_antibiotic"]}
        self.assertEqual(coverage["antibiotic_ndcs_covered"], len(antibiotics & labels.keys()))
        self.assertEqual(coverage["antibiotic_coverage_pct"], round(100 * len(antibiotics & labels.keys()) / len(antibiotics), 2))
        self.assertLessEqual(coverage["set_ids_matched"], coverage["set_ids_fetched"])
        self.assertLessEqual(coverage["set_ids_fetched"], coverage["set_ids_requested"])
        self.assertIn("CC BY-NC 4.0", meta["data_licensing"]["propublica"])
        self.assertGreater(coverage["antibiotic_set_id_coverage_pct"], 95)
        self.assertIsInstance(coverage["unknown_operation_codes"], list)
        self.assertTrue({"LABEL", "STERILIZE", "PARTICLE SIZE REDUCTION"} <= coverage["operation_code_labels"].keys())
        for d in drugs:
            detail = labels.get(d["ndc"])
            self.assertEqual(d["spl_status"], spl.status(detail))
            self.assertEqual(d["evidence_summary"]["api_identity"], spl.identity(detail, spl.API))
            self.assertEqual(d["evidence_summary"]["fdf_identity"], spl.identity(detail, spl.FDF))
        for ndc, record in self.records.items():
            self.assertEqual(labels[ndc]["direct_declarations"], record["direct_declarations"])


class DischargeTests(unittest.TestCase):
    def chart(self, permit):
        return json.loads((FIXTURES / (permit + ".json")).read_bytes())

    def summary(self, chart):
        rid, permit = chart["RegistryId"], chart["SourceId"]
        cache = {
            rid: {"permits": [permit], "retrieved_at": "2026-12-25"},
            permit: {"chart": chart, "retrieved_at": "2026-12-25"},
        }
        return src.dmr_summary(cache, rid)

    def test_grand_island_exceedances(self):
        chart = self.chart("NY0258636")
        for feature in chart["PermFeatures"]:
            for param in feature["Parameters"]:
                for r in param["DischargeMonitoringReports"]:
                    if r["LimitTypeCode"] == "ENF":
                        r["ExceedencePct"] = "999%"  # Recompute from measurements.
        summary = self.summary(chart)
        self.assertEqual(summary["numeric_exceedances"], 2)
        self.assertEqual(summary["overdue_report_violations"], 2)
        self.assertEqual(summary["action_level_results"], 2)
        self.assertTrue(all("BOD" in a["parameter"] for a in summary["action_level_details"]))
        self.assertEqual(
            [
                (r["npdes_violation_id"], r["measured_value"], r["limit_value"], r["exceedance_pct"])
                for r in summary["top_numeric_exceedances"]
            ],
            [("3677031171", 32.8, 10, 228.0), ("3691924821", 24.8, 10, 148.0)],
        )

    def test_dmr_ties_require_agreement_at_latest_rank(self):
        chart = self.chart("NY0258636")
        rows = chart["PermFeatures"][0]["Parameters"][0]["DischargeMonitoringReports"]
        original = rows[0]
        expected = self.summary(chart)
        rows.append(deepcopy(original))
        expected["dmr_rows_reviewed"] += 1
        self.assertEqual(self.summary(chart), expected)

        cleared = dict(original, NPDESViolations=[], DMRValueNmbr="1", ExceedencePct=None)
        for pair in ([original, cleared], [cleared, original]):
            rows[:] = pair
            with self.assertRaisesRegex(ValueError, "Conflicting EPA DMR"):
                self.summary(chart)

        # A unique later submission supersedes both conflicting observations.
        rows.append(dict(original, NmbrOfSubmission="2"))
        latest = self.summary(chart)
        self.assertEqual(latest["numeric_exceedances"], 1)
        rows.reverse()
        self.assertEqual(self.summary(chart), latest)

    def test_dmr_rejects_nonfinite_outputs(self):
        chart = self.chart("NY0258636")
        row = chart["PermFeatures"][0]["Parameters"][0]["DischargeMonitoringReports"][0]
        for field in ("DMRValueNmbr", "LimitValueNmbr"):
            for invalid in ("NaN", "Infinity", "-Infinity", "1e400"):
                with (
                    self.subTest(field=field, invalid=invalid),
                    patch.dict(row, {field: invalid}),
                    self.assertRaises(ValueError),
                ):
                    self.summary(chart)
        # Both inputs fit in floats, but the computed percentage does not.
        with (
            patch.dict(row, DMRValueNmbr="1e308", LimitValueNmbr="1"),
            self.assertRaises(ValueError),
        ):
            self.summary(chart)
        with patch.dict(row, LimitValueNmbr="0"):
            result = self.summary(chart)
            self.assertIsNone(result["top_numeric_exceedances"][-1]["exceedance_pct"])
            json.dumps(result, allow_nan=False)

    def test_rocky_mount_overdue(self):
        chart = self.chart("NC0001589")
        chart["PermFeatures"] *= 2
        summary = self.summary(chart)
        self.assertEqual(summary["overdue_report_violations"], 24)
        self.assertEqual(summary["numeric_exceedances"], 0)
        self.assertEqual(summary["action_level_results"], 0)

    def test_amendments_and_parameter_review(self):
        chart = self.chart("NY0258636")
        for feature in chart["PermFeatures"]:
            for param in feature["Parameters"]:
                rows = param["DischargeMonitoringReports"]
                for row in rows[:]:
                    if any(v["ViolationCode"] == "E90" for v in row["NPDESViolations"]):
                        rows.insert(0, dict(row, NmbrOfSubmission="5", NPDESViolations=[], DMRValueNmbr="3"))
                    if row["LimitTypeCode"] == "ALR":
                        row["NPDESViolations"] = [{"NPDESViolationId": "test", "ViolationCode": "E90"}]
        self.assertEqual(self.summary(chart)["numeric_exceedances"], 0)
        chart["PermFeatures"][0]["Parameters"][0]["ParameterDesc"] = "Ciprofloxacin"
        with self.assertRaisesRegex(ValueError, "antibiotic monitoring"):
            self.summary(chart)
