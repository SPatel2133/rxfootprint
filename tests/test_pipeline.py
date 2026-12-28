"""Contract tests work offline. Source reconciliation also runs after a build."""

import csv
import gzip
import hashlib
import json
import re
import time
import unittest
import zipfile
from collections import Counter, defaultdict
from copy import deepcopy
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from urllib.parse import urlparse

from pipeline import (
    bsi,
    company_reports,
    coverage_guard,
    datapackage,
    equivalence,
    medicaid,
    prose_sites,
    quality,
    reviewed_sites,
    spl,
    summaries,
)
from pipeline import build_data as etl
from pipeline import reference_data as ref
from pipeline import sources as src


def read(name):
    return json.loads((etl.OUT / (name + ".json")).read_bytes())


def read_index():
    """The published index with its omitted false and null fields restored."""
    flags = {"has_more_documented_option", "has_regulatory_order", "hotspot_linked", "api_site_declared"}
    drug_defaults = {k: False if k in flags else None for k in etl.OPTIONAL}
    site_defaults = dict.fromkeys(etl.OPTIONAL_SITE, False)
    return [
        {**drug_defaults, **d, "factories": [{**site_defaults, **f} for f in d["factories"]]}
        for d in read("search_index")
    ]


# State rows repeat what the national rows (XX) already hold. Suppressed and other-year rows never count.
SDUD = """\
Utilization Type,State,NDC,Labeler Code,Product Code,Package Size,Year,Quarter,Suppression Used,\
Product Name,Units Reimbursed,Number of Prescriptions,Total Amount Reimbursed,\
Medicaid Amount Reimbursed,Non Medicaid Amount Reimbursed
FFSU,XX,67184100701,67184,1007,01,2025,1,false,CEFTRIAXON,1.0,000000020,000000000200.40,0,0
MCOU,XX,67184100701,67184,1007,01,2025,1,false,CEFTRIAXON,1.0,000000030,000000000300.40,0,0
FFSU,XX,67184100702,67184,1007,02,2025,2,false,CEFTRIAXON,1.0,000000010,000000000100.00,0,0
FFSU,NY,67184100701,67184,1007,01,2025,1,false,CEFTRIAXON,1.0,000000020,000000000200.40,0,0
FFSU,XX,67184100701,67184,1007,01,2025,3,true,CEFTRIAXON,,,,,
FFSU,XX,67184100701,67184,1007,01,2024,1,false,CEFTRIAXON,1.0,000000999,000000000999.00,0,0
"""


class EchoTests(unittest.TestCase):
    def setUp(self):
        self.api = dict.fromkeys(src.ECHO_COLUMNS)
        self.api.update(
            RegistryID="1",
            FacNAICSCodes="325411",
            FacSNCFlg="N",
            FacName="Example Inc.",
            FacStreet="10 Main Rd",
            FacCity="Wilmington",
            FacState="DE",
            FacZip="19801",
        )
        self.dose = dict(self.api, RegistryID="2", FacNAICSCodes="325412", FacName="Other")
        self.dual = dict(self.api, RegistryID="3", FacNAICSCodes="325414 325412 325411", FacName="Dual")

    def test_echo_cache_upgrade(self):
        current = [self.api, self.dose, self.dual]
        payload = json.dumps(current).encode()
        with TemporaryDirectory() as temp, patch.object(src, "CACHE", Path(temp)):
            path = src.CACHE / "echo.json"
            stale = [[self.dose], [self.dose, self.dual], [*current, self.api]]
            for field in ("FacNAICSCodes", "FacSNCFlg", "RCRAFormalActionCount"):
                stale.append([{k: v for k, v in self.api.items() if k != field}, self.dose])
            for rows in stale:
                path.write_text(json.dumps(rows))
                with patch.object(src, "echo_export", return_value=payload) as export:
                    src.acquire("echo.json")
                    src.acquire("echo.json")
                    export.assert_called_once_with(src.FILES["echo.json"][2])
                    self.assertIn("p_ncs=325411,325412&", export.call_args.args[0])
                    self.assertEqual(path.read_bytes(), payload)

    def test_echo_export_rejects_duplicate_registry_ids(self):
        rows = [self.api, self.dose, dict(self.dual, RegistryID="1")]
        responses = [
            json.dumps({"Results": {"QueryRows": "3", "QueryID": "123"}}),
            json.dumps({"Results": {"QueryRows": "3", "Facilities": rows}}),
        ]
        with patch.object(src, "download", side_effect=responses), self.assertRaises(ValueError):
            src.echo_export(src.FILES["echo.json"][2])

    def test_exact_echo_match_and_program_attribution(self):
        args = ("Example LLC", "10 Main Road", "Wilmington", ("DE", "19801"))
        index = src.echo_index([self.api])
        for i, replacement in enumerate(("Example Labs", "11 Main Road", "Newark", ("NJ", "19801"))):
            self.assertIsNone(src.echo_match(index, *args[:i], replacement, *args[i + 1 :]))
        self.assertIsNone(src.echo_match(index, *args[:3], ("DE", "19802")))
        ambiguous = src.echo_index([self.api, dict(self.api, RegistryID="4")])
        self.assertIsNone(src.echo_match(ambiguous, *args))
        with patch.object(src, "date_of", return_value="2026-12-25"):
            for changes, programs in [
                ({"FacFormalActionCount": "1", "FacSNCFlg": "Y"}, []),
                ({"CWAQtrsWithNC": "1", "RCRASNCFlag": "Y"}, ["CWA", "RCRA"]),
                ({"CWAFormalActionCount": "1", "RCRAQtrsWithNC": "0"}, ["CWA"]),
                ({"CAAHpvFlag": "Y", "SDWAQtrsWithNC": "2"}, ["CAA", "SDWA"]),
            ]:
                e = src.echo_match(src.echo_index([dict(self.api, **changes)]), *args)
                self.assertEqual(e["programs_flagged"], programs)

    def test_refresh_cli(self):
        for args, refresh in [([], False), (["--refresh"], True)]:
            with patch.object(etl, "build") as build:
                etl.main(args)
                build.assert_called_once_with(refresh=refresh, fda_only=False, out=etl.OUT, spl_seconds=240)

    def test_fda_only_cli_is_independent(self):
        fixtures = Path(__file__).parent / "fixtures"
        raw = (fixtures / "67184-1007-v4.xml").read_bytes()
        info = dict(spl.header(raw), retrieved_at="2026-12-25")
        sid = info["set_id"]
        row = {
            "product_ndc": "67184-1007",
            "application_number": "ANDA203702",
            "finished": True,
            "generic_name": "Ceftriaxone Sodium",
            "labeler_name": "Qilu Pharmaceutical Co., Ltd.",
            "dosage_form": "INJECTION, POWDER, FOR SOLUTION",
            "route": ["INTRAMUSCULAR", "INTRAVENOUS"],
            "active_ingredients": [{"name": "CEFTRIAXONE SODIUM", "strength": "1 g/1"}],
            "marketing_category": "ANDA",
            "pharm_class": ["Cephalosporin Antibacterial [EPC]"],
            "openfda": {"spl_set_id": [sid]},
        }
        with TemporaryDirectory() as temp, patch.object(src, "CACHE", Path(temp)):
            cache = src.CACHE
            folder = cache / "spl"
            folder.mkdir()
            (folder / (sid + ".xml")).write_bytes(raw)
            (folder / "manifest.json").write_text(json.dumps({sid: info}))
            with zipfile.ZipFile(cache / "ndc.zip", "w") as archive:
                archive.writestr("ndc.json", json.dumps({"results": [row]}, indent=2))
            with zipfile.ZipFile(cache / "orange.zip", "w") as archive:
                archive.writestr(
                    "products.txt",
                    "Ingredient~Appl_Type~Appl_No~Strength~TE_Code~Type~DF;Route\n"
                    "CEFTRIAXONE SODIUM~A~203702~1 g~AP~RX~INJECTION",
                )
            with zipfile.ZipFile(cache / "decrs.zip", "w") as archive:
                header = [
                    "FEI_NUMBER",
                    "DUNS_NUMBER",
                    "NAME",
                    "ADDRESS",
                    "",
                    "OPERATIONS",
                ] + [""] * 8
                reg = (
                    [
                        "3009831352",
                        "527271779",
                        "Qilu Antibiotics Pharmaceutical Co., Ltd.",
                        "No.849 Dongjia Town, Licheng District, Jinan, Shandong 250105, China (CHN)",
                        "",
                        "MANUFACTURE",
                    ]
                    + [""] * 7
                    + ["N"]
                )
                archive.writestr("drls_reg.txt", "\t".join(header) + "\n" + "\t".join(reg))
            (cache / "echo.json").write_text(json.dumps([self.api, self.dose]))
            # CMS volumes are US government data, so this build includes them.
            (cache / medicaid.FILE).write_text(SDUD)
            (cache / (medicaid.FILE + ".json")).write_text(json.dumps({"source_modified": "2026-12-07"}))
            out = cache / "independent"
            with (
                patch.object(src, "urlopen", side_effect=AssertionError("unexpected network")),
                patch.object(
                    src,
                    "csv_rows",
                    side_effect=AssertionError("unexpected non-government source"),
                ),
                patch("builtins.print"),
            ):
                etl.main(["--fda-only", "--out", str(out)])
            meta = json.loads((out / "meta.json").read_bytes())
            self.assertEqual(
                {s["id"] for s in meta["sources"]},
                {"openfda_ndc", "fda_decrs", "orange_book", "epa_echo", "epa_tri", "epa_frs", "us_census", "dailymed_spl", medicaid.SOURCE_ID},
            )
            self.assertNotIn("medicaid_summary", meta)
            self.assertNotIn("quality_metrics", meta)
            self.assertEqual(set(meta["data_licensing"]), {"fda_epa", "epa_tri"})
            self.assertEqual(meta["counts"]["unique_ndc_fei_pairs"], 1)
            self.assertEqual(meta["counts"]["total_factories"], 1)
            self.assertEqual(meta["counts"]["indexed_bsi_links"], 0)
            # The web app rejects a meta.json without all four, so a precision that no site has is 0 and not left out.
            self.assertEqual(
                meta["geo_summary"]["by_precision"],
                {"facility_reported": 0, "postal_or_city": 0, "street": 0, "unlocated": 1},
            )
            (drug,) = json.loads((out / "search_index.json").read_bytes())
            (site,) = drug["factories"]
            self.assertEqual((site["fei"], site["source_id"]), ("3009831352", "dailymed_spl"))
            self.assertEqual(drug["evidence_summary"]["fdf_identity"], "documented")
            self.assertEqual(drug["te_code"], "AP")
            self.assertEqual(drug["ob_group_id"], "CEFTRIAXONE SODIUM|INJECTION|1 G|AP")
            self.assertEqual((drug["medicaid_rx_2025"], drug["medicaid_spend_2025"]), (60, 601))
            self.assertIsNone(drug["pnec_ng_l"])
            self.assertEqual(len(list(out.iterdir())), 11)
            for file in out.iterdir():
                self.assertNotRegex(
                    file.read_text().lower(),
                    r"propublica|rx.inspector|ndc_fei\.csv|cc by-nc",
                )


class PipelineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.meta = read("meta")
        cls.counts = cls.meta["counts"]
        cls.rows = read_index()
        cls.sites = read("factories")
        cls.drugs = {d["ndc"]: d for d in cls.rows}
        cls.hot = read("hotspots")
        cls.co = read("companies")
        cls.table = read("pnec_table")

    def provenance(self, record):
        self.assertTrue(record["source_name"].strip())
        self.assertTrue(record["linkage_method"])
        self.assertEqual(urlparse(record["source_url"]).scheme, "https")
        self.assertIn(".", urlparse(record["source_url"]).hostname)
        date.fromisoformat(record["retrieved_at"])

    def test_schema_and_budget(self):
        raw = (etl.OUT / "search_index.json").read_bytes()
        self.assertLessEqual(len(raw), 7_000_000)
        self.assertLessEqual(len(gzip.compress(raw)), 350_000)
        for d in json.loads(raw):
            # The browser reads a missing group as an older build, so null has to be explicit.
            self.assertTrue({"ob_group_id", "site_link_status", "pnec_ng_l", "more_documented_alternatives"} <= d.keys())
            self.assertTrue(all("hotspot_id" in f for f in d["factories"]))
            self.assertFalse(any(d[k] is None or d[k] is False for k in etl.OPTIONAL & d.keys()))
        self.assertGreaterEqual(len(self.drugs), 3782)
        self.provenance(self.meta["search_index_source"])
        # FDA adds and drops listings every week, so this bounds the count instead of fixing it. A halved or
        # doubled index means a parsing fault, not news.
        self.assertGreater(self.meta["index_groups"]["antibiotics"], 3500)
        self.assertLess(self.meta["index_groups"]["antibiotics"], 9000)
        self.assertEqual(set(self.meta["index_groups"]), {"antibiotics", *ref.COMMON[:10]})
        self.assertEqual(sum(self.meta["index_groups"].values()), len(self.drugs))
        self.assertEqual(len(self.drugs), len(self.rows))
        self.assertEqual(len(self.rows), self.counts["indexed_drugs"])
        self.assertEqual(len(self.sites), self.counts["total_factories"])
        self.assertEqual(sum(d["is_antibiotic"] for d in self.rows), self.counts["total_antibiotic_drugs"])
        self.assertEqual(
            sum(s["ndc_count"] for s in self.sites.values()), self.counts["unique_ndc_fei_pairs"]
        )
        for source in self.meta["sources"]:
            self.assertTrue(urlparse(source["url"]).hostname)
            date.fromisoformat(source["retrieved_at"])
        for d in self.rows:
            self.assertIn("route", d)
            self.assertTrue(d["route"] is None or d["route"] == d["route"].upper())
            self.assertIn(
                d["spl_status"],
                {"not_fetched", "no_operations", "direct_declared", "repack_only", "source_linked"},
            )
            self.assertRegex(d["ndc"], r"^\d{4,5}-\d{1,4}$")
            self.assertTrue(
                all(
                    k in d
                    for k in [
                        "generic_name",
                        "brand_or_product_name",
                        "labeler",
                        "dosage_form",
                        "strength",
                        "is_antibiotic",
                        "pnec_ng_l",
                        "te_code",
                        "anda",
                        "best_tier",
                        "factories",
                        "has_more_documented_option",
                    ]
                )
            )
            self.assertTrue(d["generic_name"] and d["labeler"])
            self.assertEqual(d["site_link_status"], "linked" if d["factories"] else "unlinked_fda_listed")
            self.assertIsInstance(self.meta["pharm_classes"][d["pharm_class_id"]], list)
            self.assertEqual(len(d["factories"]), len({f["fei"] for f in d["factories"]}))
            self.assertEqual(d["best_tier"], min((f["tier"] for f in d["factories"]), key=etl.TIERS.index, default="undisclosed"))
            for f in d["factories"]:
                s = self.sites[f["fei"]]
                for k in ("fei", "city", "region", "name", "country"):
                    self.assertEqual(s[k], f[k])
                self.assertEqual(f.get("unconfirmed_address_match", False), f["linkage_method"] == "ADDRESS_MATCH")
                self.assertEqual(f.get("prose_match_unconfirmed", False), f["linkage_method"] == "SPL_PROSE_UNIQUE_FEI")
                unconfirmed = etl.unconfirmed(f)
                self.assertEqual(f["epa_violation_flag"], False if unconfirmed else s["epa_violation_flag"])
                self.assertEqual(f["hotspot_id"], None if (unconfirmed or not d["is_antibiotic"]) else s["hotspot_id"])
                self.assertEqual(f["bsi_certified"], f["tier"] == "bsi_certified")
                if f["bsi_certified"]:
                    self.assertTrue(s["bsi_amr"])
                    self.assertTrue(d["is_antibiotic"])
                elif unconfirmed:
                    self.assertIn(f["tier"], ("undisclosed", "company_disclosed") if d["is_antibiotic"] else ("undisclosed",))
                elif not d["is_antibiotic"]:
                    self.assertEqual(f["tier"], "epa_flagged" if s["epa_violation_flag"] else "undisclosed")
                else:
                    self.assertEqual(f["tier"], s["tier"])
                self.assertIsInstance(f["api_mfr"], bool)
                self.assertIn(
                    f["linkage_method"],
                    (
                        "SPL_DUNS_FEI", "ADDRESS_MATCH", "DAILYMED_SPL", "DAILYMED_SPL_SOURCE", "DAILYMED_SPL_SOURCE_2HOP",
                        "SPL_PROSE_UNIQUE_FEI",
                    ),
                )
                self.assertEqual(f["linkage_method"].startswith("DAILYMED"), f.get("source_id") == "dailymed_spl")

    def test_dailymed_0409_7333_and_api_denominators(self):
        # DailyMed establishment activity, DUNS 527271779:
        # https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=9d1f630b-e759-4395-9d01-ddc90e4fea75
        drug = self.drugs["0409-7333"]
        (qilu,) = drug["factories"]
        self.assertEqual(qilu["fei"], "3009831352")
        self.assertIn("Qilu Antibiotics", qilu["name"])
        self.assertEqual(qilu["product_role_declaration"], "api_only_declared")
        self.assertEqual(
            self.sites[qilu["fei"]]["registered_operations"],
            ["ANALYSIS", "API MANUFACTURE", "LABEL", "MANUFACTURE", "PACK"],
        )
        self.assertTrue(drug["api_site_declared"])
        self.assertEqual(drug["evidence_summary"]["api_identity"], "documented")
        self.assertEqual(drug["evidence_summary"]["fdf_identity"], "unresolved")
        # ProPublica alone gave 1065, 891 and 33 in December 2026. Labels add the rest.
        for key, floor in (("explicit_api_links", 900), ("explicit_api_ndcs", 750), ("explicit_api_antibiotic_ndcs", 50)):
            self.assertGreater(self.counts[key], floor)
        self.assertEqual(
            sum(d["api_site_declared"] and d["is_antibiotic"] for d in self.rows),
            self.counts["explicit_api_antibiotic_ndcs"],
        )
        labels = read("spl_evidence")
        for d in self.rows:
            api = any(f["api_mfr"] for f in d["factories"])
            self.assertEqual(api, d["api_site_declared"])
            if d["spl_status"] == "not_fetched":
                self.assertEqual(d["evidence_summary"]["api_identity"], "unresolved")
                self.assertEqual(d["evidence_summary"]["fdf_identity"], "unresolved")
            for f in d["factories"]:
                self.assertEqual(
                    f.get("product_role_declaration", "unspecified"),
                    "api_only_declared"
                    if f["api_mfr"] and not spl.operations(spl.established(labels.get(d["ndc"])), f["fei"]) & spl.FDF
                    else "unspecified",
                )
                self.assertNotIn("site_registered_operations", f)
        for site in self.sites.values():
            if not site["registered_address"]:
                self.assertEqual(site["registered_operations"], [])

    def test_conflicts_and_overridden_tiers(self):
        conflicts = 0
        for d in self.rows:
            sites = d["factories"]
            summary, flags = d["evidence_summary"], defaultdict(bool, d["evidence_flags"])
            self.assertEqual(flags["has_bsi_certified"], any(f["bsi_certified"] for f in sites))
            self.assertEqual(flags["has_epa_flag"], any(f["epa_violation_flag"] for f in sites))
            self.assertEqual(flags["has_hotspot_context"], any(f["hotspot_id"] for f in sites))
            self.assertEqual(
                summary.get("has_conflicting_evidence", False), flags["has_conflicting_evidence"]
            )
            if flags["has_epa_flag"]:
                self.assertEqual(summary["regulatory_record"], "compliance_flag")
            tiers = {f["tier"] for f in sites}
            if tiers & {"company_disclosed", "bsi_certified"} and tiers & {
                "epa_flagged",
                "hotspot_undisclosed",
            }:
                self.assertTrue(flags["has_conflicting_evidence"], d["ndc"])
                conflicts += 1
        self.assertGreater(conflicts, 0)

    def test_dual_targets(self):
        table = {p["generic_name"]: p for p in self.table}
        self.assertEqual(sum(bool(p["who_source_url"]) for p in self.table), 125)
        for name, expected in {
            "ciprofloxacin": (23, 450),
            "amoxicillin": (250, 570),
            "azithromycin": (250, 30),
            "ceftriaxone": (30, 330),
            "sulfamethoxazole": (16000, 600),
            "trimethoprim": (500, 312450),
            "cefpodoxime": (250, None),
            "cefpodoxime proxetil": (None, 1760),
            "cefalonium": (None, 21100),
            "tetracycline": (100, 3200),
            "amikacin": (16000, None),
            "virginiamycin": (2000, None),
        }.items():
            row = table[name]
            self.assertEqual((row["who_pnec_res_ng_l"], row["who_pnec_eco_ng_l"]), expected)
            self.assertEqual(row["who_lowest_ng_l"], min(x for x in expected if x is not None))
        self.assertTrue(table["ciprofloxacin"]["frameworks_diverge"])
        self.assertEqual(table["ciprofloxacin"]["who_governing_endpoint"], "resistance")
        self.assertEqual(table["azithromycin"]["who_governing_endpoint"], "ecological")
        self.assertIsNone(table["cefalonium"]["lowest_pnec_ng_l"])
        self.assertEqual(
            {p["ingredient"] for p in self.drugs["0781-1852"]["ingredient_pnecs"]},
            {"amoxicillin", "clavulanate"},
        )
        combo = self.drugs["61971-120"]
        self.assertEqual(
            {p["ingredient"] for p in combo["ingredient_pnecs"]}, {"sulfamethoxazole", "trimethoprim"}
        )
        self.assertEqual((combo["who_pnec_res_ng_l"], combo["who_pnec_eco_ng_l"]), (500, 600))
        for d in self.rows:
            ingredients = d["ingredient_pnecs"]
            if d["is_antibiotic"]:
                self.assertTrue(ingredients)
            for key in ("who_pnec_res_ng_l", "who_pnec_eco_ng_l"):
                self.assertEqual(
                    d[key], min((t[key] for t in ingredients if t[key] is not None), default=None)
                )
            for t in ingredients:
                row = table.get(t["ingredient"], {})
                for k in (
                    "who_pnec_res_ng_l",
                    "who_pnec_eco_ng_l",
                    "amria_pnec_env_ng_l",
                    "amria_pnec_mic_ng_l",
                ):
                    self.assertEqual(t[k], row.get(k))

    def test_benchmark_and_studies(self):
        b = self.meta["benchmark_2026_context"]
        self.assertEqual(
            [
                b[k]
                for k in (
                    "assessed_companies",
                    "report_inhouse_details",
                    "report_100pct_inhouse",
                    "report_supplier_details",
                    "report_100pct_own_and_supplier",
                    "report_who_stringent_prerelease",
                )
            ],
            [17, 10, 7, 8, 3, 0],
        )
        companies = {c["slug"]: c for c in self.co}
        for c in self.co:
            self.assertTrue(c["public_disclosure_note"])
        for name in ("gsk", "shionogi"):
            self.assertEqual(companies[name]["reporting_channel"], "public")
        for name in ("aurobindo", "teva", "sandoz", "fresenius-kabi", "viatris"):
            self.assertEqual(companies[name]["reporting_channel"], "partial_public")
        for name in ("hikma", "sun-pharma"):
            self.assertEqual(companies[name]["reporting_channel"], "benchmark_only")
        self.assertEqual(companies["pfizer"]["reporting_channel"], "none_found")
        self.assertNotIn("silent", {c["reporting_channel"] for c in self.co})
        # A company whose own record says it publishes no compliance figures earns no company tier.
        for c in self.co:
            if re.search(r"No public (?:quantification|antibiotic)|levels are absent|does not publish|unverified", c["public_disclosure_note"]):
                self.assertFalse(c["public_quantitative_reporting"], c["slug"])
        self.assertEqual({c["slug"] for c in self.co if c["public_quantitative_reporting"]}, ref.QUANTIFIED)
        for f in self.sites.values():
            if f["tier"] == "company_disclosed":
                self.assertIn(f["company_slug"], ref.QUANTIFIED)
        studies = [s for h in self.hot for s in h["studies"]]
        petl = next(s for s in studies if "Larsson" in s["citation"])
        self.assertEqual((petl["sampling_year"], petl["measured_ng_l"]), ("2006", 31_000_000))
        self.assertEqual((petl["who_pnec_res_ng_l"], petl["amria_pnec_mic_ng_l"]), (23, 60))
        sirsa = next(s for s in studies if "38442820" in s["citation"])
        self.assertEqual((sirsa["sampling_year"], sirsa["measured_ng_l"]), ("2021", 203_000))
        for study in studies:
            self.assertTrue(study["matrix"] and study["location"])
            self.assertIn("sampling_year", study)
            if study["measured_api"] is None:
                self.assertIsNone(study["measured_ng_l"])
                self.assertIsNone(study["who_pnec_res_ng_l"])
                self.assertIsNone(study["amria_pnec_mic_ng_l"])

    def test_scope_details_and_address_ambiguity(self):
        records = [f["bsi_amr"] for f in self.sites.values() if f["bsi_amr"]]
        certs = {c["license"]: c for b in records for c in b["certificates"]}
        for record in [*records, *certs.values()]:
            self.assertTrue(record["not_who_certified"])
            self.assertTrue(
                record["license"] and record["standard_version"] and record["certified_products_note"]
            )
            self.assertIn("address_ambiguity_note", record)
            self.assertIn("WHO Good or Stringent", record["who_note"])
        self.assertEqual(certs["KM 787696"]["certified_stage"], "api")
        self.assertEqual(certs["KM 788566"]["certified_stage"], "fdf")
        self.assertIn("Werndorf", certs["KM 828850"]["address_ambiguity_note"])
        for ndc, number in [("0781-1852", "KM 797867"), ("0781-2613", "KM 787696")]:
            link = next(f for f in self.drugs[ndc]["factories"] if f.get("bsi_scope_detail"))
            self.assertIn(number, link["bsi_scope_detail"])
            self.assertIn("WHO Good or Stringent", link["bsi_scope_detail"])
            self.assertEqual(link.get("product_role_declaration", "unspecified"), "unspecified")

    def test_amoxicillin_api_certificate_without_declared_api_site(self):
        products = [
            d
            for d in self.rows
            if d["generic_name"] == "amoxicillin"
            and any(f["fei"] == "3002806523" and f["tier"] != "undisclosed" for f in d["factories"])
        ]
        self.assertGreater(len(products), 10)
        for d in products:
            (site,) = d["factories"]
            self.assertIn("KM 787696", site["bsi_scope_detail"])
            self.assertFalse(site["api_mfr"])
            self.assertEqual(d["route"], "ORAL")
            self.assertFalse(site["bsi_certified"])
            self.assertFalse(d["evidence_flags"].get("has_bsi_certified"))
            self.assertEqual(site["tier"], "company_disclosed")
            self.assertEqual(d["best_tier"], "company_disclosed")
            summary = d["evidence_summary"]
            self.assertEqual(summary["api_identity"], "unresolved", d["ndc"])
            self.assertEqual(summary["certificate_scope"], "partially_documented", d["ndc"])

        # The same site has a separate finished-dose certificate for the combination.
        self.assertEqual(self.drugs["0781-1852"]["evidence_summary"]["certificate_scope"], "documented")

    def test_certificate_scope_requires_coverage_at_each_linked_stage(self):
        api = {"fei": "A", "api_mfr": True, "bsi_scope_detail": "API certificate"}
        product = {"fei": "B", "api_mfr": False, "bsi_scope_detail": "Product certificate"}
        self.assertEqual(etl.certificate_scope([api], {"A": "api"}, finished=False), "documented")
        for stages, expected in [
            ({"A": "api"}, "partially_documented"),
            ({"A": "api", "B": "api"}, "partially_documented"),
            ({"A": "api", "B": "fdf"}, "documented"),
            ({"A": "api_and_fdf", "B": "api_and_fdf"}, "documented"),
        ]:
            self.assertEqual(etl.certificate_scope([api, product], stages, finished=True), expected, stages)

    def test_evidence_separation(self):
        counts = Counter()
        for fei, f in self.sites.items():
            self.provenance(f)
            self.assertEqual(fei, f["fei"])
            self.assertEqual(f["who_pqp_count"], 0)
            if not f["registered_address"]:
                self.assertFalse(
                    any(f[k] for k in ("city", "address", "region", "hotspot_id", "epa_echo", "bsi_amr"))
                )
            for field in ("lat", "lng", "geo_source"):
                self.assertEqual(f[field] is None, f["geo_precision"] == "unlocated")
            for e in f["evidence"]:
                self.provenance(e)
                self.assertIn(
                    e["level"], ("regional_hotspot_context", "facility_verified", "company_disclosed")
                )
                if e["level"] == "regional_hotspot_context":
                    self.assertIn(etl.REGIONAL, e["summary"])
                    self.assertTrue(f["hotspot_id"])
            if f["bsi_amr"]:
                self.provenance(f["bsi_amr"])
                self.assertTrue(f["bsi_amr"]["certified_ingredients"])
                for certificate in f["bsi_amr"]["certificates"]:
                    self.provenance(certificate)
                    self.assertIn(certificate["number"], f["bsi_amr"]["scope"])
                counts["bsi_certified_factories"] += 1
            if f["epa_echo"]:
                counts["epa_matched_us_factories"] += 1
                e = f["epa_echo"]
                self.provenance(e)
                self.assertEqual(f["country"], "US")
                self.assertTrue(e["source_url"].endswith(e["registry_id"]))
                self.assertEqual(
                    f["epa_violation_flag"],
                    (e["formal_actions_5yr"] or 0) > 0
                    or e["significant_noncompliance"] is True
                    or (e["cwa_qtrs_in_nc"] or 0) >= 3
                    or (e["rcra_qtrs_in_nc"] or 0) >= 3,
                )
            else:
                self.assertFalse(f["epa_violation_flag"])
            if f["tier"] == "company_disclosed":
                self.assertTrue(any(e["level"] == "company_disclosed" for e in f["evidence"]))
            if f["hotspot_id"]:
                counts["hotspot_linked_factories"] += 1
                self.assertEqual(f["country"], ref.HOTSPOTS[f["hotspot_id"]][2])
            self.assertEqual(f["tier"] == "epa_flagged", f["epa_violation_flag"])
        for key, value in counts.items():
            self.assertEqual(value, self.counts[key])

    def test_certificate_scopes_and_real_links(self):
        expected = {
            "3002806523": {
                "KM 787696": {"amoxicillin", "penicillin v"},
                "KM 797867": {"amoxicillin", "clavulanate"},
                "KM 797870": {
                    "amoxicillin sodium",
                    "ampicillin sodium",
                    "penicillin g benzathine",
                    "penicillin g sodium",
                    "penicillin g procaine",
                    "penicillin g potassium",
                },
                "KM 849257": {"ampicillin", "ampicillin trihydrate", "ampicillin sodium"},
                "KM 849258": {"penicillin g sodium", "penicillin g potassium"},
                "KM 849259": {"penicillin v", "penicillin v benzathine"},
                "KM 849260": {"piperacillin sodium", "tazobactam sodium"},
                "KM 849262": {"cefadroxil"},
                "KM 849263": {"cephalexin"},
                "KM 849264": {"cefazolin sodium"},
                "KM 849265": {"cefepime hydrochloride"},
                "KM 849266": {"cefixime"},
                "KM 849267": {"cefpodoxime proxetil"},
                "KM 849268": {"ceftazidime"},
                "KM 849269": {"ceftriaxone sodium"},
                "KM 849270": {"cefuroxime axetil"},
            },
            "3002807084": {
                "KM 835450": {"cefazolin sodium"},
                "KM 835451": {"cefoxitin sodium"},
                "KM 835452": {"ceftriaxone sodium"},
                "KM 835453": {"ceftaroline fosamil"},
                "KM 835454": {"cefuroxime sodium"},
                "KM 835455": {"ceftazidime"},
                "KM 835456": {"cefepime hydrochloride"},
                "KM 835457": {"cefotetan disodium"},
                "KM 835458": {"cefotaxime sodium"},
                "KM 801377": {"avibactam sodium", "ceftazidime"},
            },
            "3006028606": {
                "KM 835446": {"meropenem"},
                "KM 835447": {"imipenem"},
                "KM 835448": {"ertapenem sodium"},
            },
            "3002807904": {
                number: {"azithromycin", "azithromycin monohydrate", "azithromycin dihydrate"}
                for number in ("KM 819926", "KM 819952", "KM 819954")
            },
            "3007512701": {
                "KM 839613": {"clindamycin phosphate"},
                "KM 839614": {"tobramycin", "tobramycin sulfate"},
                "KM 839615": {"vancomycin hydrochloride"},
            },
            "3002806521": {"KM 835622": {"vancomycin hydrochloride"}},
            "3008581988": {
                "KM 812048": {"ciprofloxacin", "ciprofloxacin hydrochloride"},
                "KM 850230": {"fosfomycin tromethamine"},
                "KM 850231": {"nitrofurantoin"},
                "KM 850232": {"linezolid"},
                "KM 850233": {"levofloxacin"},
            },
            "3004081307": {
                "KM 821425": {"azithromycin", "azithromycin monohydrate", "azithromycin dihydrate"}
            },
            "3003973536": {"KM 787356": {"ceftriaxone sodium"}},
            "3002806766": {"KM 819619": {"tigecycline"}},
            "3000264888": {"KM 843867": {"gepotidacin", "gepotidacin mesylate"}},
            "3002807852": {
                "KM 782472": {"azithromycin", "azithromycin monohydrate", "azithromycin dihydrate"}
            },
            "3004132818": {"KM 810203": {"ceftazidime"}},
            "3008316970": {
                "KM 788566": {"ciprofloxacin hydrochloride"},
                "KM 814095": {"pretomanid"},
            },
            "3009831352": {
                "KM 844306": {"ceftriaxone sodium"},
                "KM 844304": {"cefazolin sodium"},
                "KM 844307": {"cefepime hydrochloride"},
                "KM 844308": {"ceftazidime"},
                "KM 844299": {"ertapenem sodium"},
                "KM 810318": {"meropenem"},
                "KM 810319": {"cefoperazone sodium"},
            },
            "3003708554": {"KM 828850": {"amikacin sulfate"}},
        }
        actual = {k: f["bsi_amr"] for k, f in self.sites.items() if f["bsi_amr"]}
        self.assertEqual(set(actual), set(expected))
        for fei, certs in expected.items():
            self.assertEqual(
                {c["number"]: set(c["certified_ingredients"]) for c in actual[fei]["certificates"]},
                certs,
            )
            self.assertEqual(set(actual[fei]["certified_ingredients"]), set.union(*certs.values()))
            f = self.sites[fei]
            self.assertIsNone(etl.bsi_record(fei, f["country"], f["name"], "another address"))
        self.assertIn("Werndorf", actual["3003708554"]["scope"])
        self.assertIn("not an exhaustive global audit", self.meta["bsi_coverage"])

        def link(ndc, fei="3002806523"):
            return {s["fei"]: s for s in self.drugs[ndc]["factories"]}[fei]

        for ndc in ("0781-3208", "0781-2176", "0781-3451", "0781-3404"):
            self.assertFalse(link(ndc)["bsi_certified"])
            self.assertEqual(link(ndc)["tier"], "company_disclosed")
        for ndc in ("0781-1852", "0781-1831"):
            self.assertTrue(link(ndc)["bsi_certified"])
            self.assertEqual(link(ndc)["tier"], "bsi_certified")
        # This multilayer tablet also contains amoxicillin sodium.
        self.assertFalse(link("0781-1943")["bsi_certified"])
        self.assertFalse(link("0378-3950", "3008316970")["bsi_certified"])
        # Viatris publishes a method but no compliance level, so its sites earn no company tier.
        self.assertEqual(link("0378-3950", "3008316970")["tier"], "undisclosed")
        certified = Counter()
        for d in self.rows:
            for f in d["factories"]:
                if f["bsi_certified"]:
                    certified[f["fei"], d["generic_name"]] += 1
        # Product counts move with FDA's listings. The site and drug pairs are what the certificates decide.
        self.assertEqual(
            {(fei, name.split()[0]) for fei, name in certified},
            {
                ("3002806523", "amoxicillin"),
                *(("3009831352", n) for n in ("ceftriaxone", "cefazolin", "cefepime", "meropenem", "ertapenem")),
                *(("3002807084", n) for n in ("cefazolin", "cefotetan", "cefoxitin", "ceftriaxone")),
                ("3006028606", "ertapenem"),
                ("3006028606", "meropenem"),
                # Zithromax, unlinked until its label was read. Pfizer declares this site for API manufacture.
                ("3002807852", "azithromycin"),
                ("3002806766", "tigecycline"),
            },
        )
        self.assertGreater(sum(certified.values()), 50)
        self.assertEqual(sum(certified.values()), self.counts["indexed_bsi_links"])

    @patch.object(etl, "utc_today", return_value=date(2026, 12, 25))
    def test_scope_requires_complete_product(self, _today):
        # No current penicillin V NDC has a Kundl link. Exercise the FDA active
        # ingredient path without inventing a real NDC-to-site relationship.
        def matches(fei, *names, form="TABLET"):
            raw = {
                "product_ndc": "fixture",
                "finished": True,
                "route": ["ORAL"],
                "labeler_name": "fixture",
                "marketing_category": "ANDA",
                "dosage_form": form,
                "active_ingredients": [{"name": n} for n in names],
            }
            return etl.bsi_match(
                etl.drug_info(raw, {}, {}),
                self.sites[fei],
                declared={"C82401"} if fei == kundl else {"C43360"},
            )

        kundl, waluj = "3002806523", "3008316970"
        self.assertTrue(matches(kundl, "PENICILLIN V POTASSIUM"))
        self.assertTrue(matches(kundl, "phenoxymethylpenicillin"))
        self.assertFalse(matches(kundl, "PENICILLIN G POTASSIUM"))
        self.assertFalse(matches(kundl, "amoxicillin", "ampicillin"))
        self.assertFalse(matches(kundl, "amoxicillin sodium", form="CAPSULE"))
        self.assertFalse(matches(kundl, "amoxicillin sodium", "clavulanate potassium"))
        self.assertFalse(matches(waluj, "ciprofloxacin"))
        self.assertFalse(matches(kundl, "amoxicillin", "penicillin v"))
        self.assertFalse(matches(waluj, "amoxicillin"))
        self.assertTrue(matches(waluj, "ciprofloxacin hydrochloride"))
        self.assertFalse(matches(waluj, "ciprofloxacin hydrochloride", form="SOLUTION"))
        self.assertFalse(matches("3003708554", "amikacin sulfate"))

    def test_epa_industries_and_programs(self):
        matches = [f for f in self.sites.values() if f["epa_echo"]]
        self.assertEqual(len({f["epa_echo"]["registry_id"] for f in matches}), len(matches))
        # Reviewed matches can sit outside the two codes screened, so theirs may be empty.
        reviewed = [f for f in matches if f["epa_echo"]["linkage_method"] == "EPA_REVIEWED_ADDRESS_MATCH"]
        self.assertEqual({f["fei"] for f in reviewed}, set(reviewed_sites.EPA))
        self.assertEqual(
            {tuple(f["epa_echo"]["naics_codes"]) for f in matches if f not in reviewed},
            {("325411",), ("325412",), ("325411", "325412")},
        )
        for f in matches:
            e = f["epa_echo"]
            if f not in reviewed:
                self.assertEqual(src.firm(e["fac_name"]), src.firm(f["name"]), f["fei"])
            programs = e["programs_flagged"]
            self.assertEqual(programs, sorted(set(programs)))
            self.assertLessEqual(set(programs), {"CAA", "CWA", "RCRA", "SDWA"})
            for program in ("CWA", "RCRA"):
                if (e[program.lower() + "_qtrs_in_nc"] or 0) > 0:
                    self.assertIn(program, programs, f["fei"])
        self.assertEqual(len(matches), self.counts["epa_matched_us_factories"])
        self.assertEqual(sum(f["epa_violation_flag"] for f in matches), self.counts["epa_flagged_factories"])

    def test_epa_thresholds(self):
        minor = [
            f
            for f in self.sites.values()
            if (e := f["epa_echo"])
            and not e["formal_actions_5yr"]
            and not e["significant_noncompliance"]
            and max(e["cwa_qtrs_in_nc"] or 0, e["rcra_qtrs_in_nc"] or 0) in (1, 2)
        ]
        self.assertTrue(minor)
        for f in minor:
            self.assertFalse(f["epa_violation_flag"])
            self.assertNotEqual(f["tier"], "epa_flagged")
        base = {
            "formal_actions_5yr": 0,
            "significant_noncompliance": False,
            "cwa_qtrs_in_nc": None,
            "rcra_qtrs_in_nc": 2,
        }
        self.assertFalse(etl.epa_flag(base))
        for changes in (
            {"formal_actions_5yr": 1},
            {"significant_noncompliance": True},
            {"cwa_qtrs_in_nc": 3},
            {"rcra_qtrs_in_nc": 3},
        ):
            self.assertTrue(etl.epa_flag(dict(base, **changes)))

    def test_subsidiaries(self):
        families = {
            "aurobindo": (
                "APL Healthcare",
                "Apitoria Pharma",
                "Eugia Pharma",
                "Eugia Steriles",
                "Eugia SEZ",
                "Aurolife Pharma",
            ),
            "teva": ("Pliva Hrvatska", "Actavis", "Barr Laboratories", "Teva Pharmaceuticals"),
            "pfizer": ("Hospira", "Pharmacia & Upjohn"),
            "lupin": ("Novel Laboratories",),
            "cipla": ("InvaGen",),
            "hikma": ("West-Ward",),
            "viatris": ("Mylan Laboratories", "Mylan Pharmaceuticals"),
        }
        for slug, names in families.items():
            for name in names:
                self.assertEqual(ref.company(name), slug)
                sites = [s for s in self.sites.values() if s["name"].lower().startswith(name.lower())]
                if name != "Mylan Pharmaceuticals":
                    self.assertTrue(sites, name)
                for site in sites:
                    self.provenance(site["ownership_source"])
                    self.assertEqual(site["company_slug"], slug)
                    reported = "company_disclosed" if slug in ref.QUANTIFIED else "undisclosed"
                    self.assertEqual(site["tier"], "epa_flagged" if site["epa_violation_flag"] else reported)
        self.assertIsNone(ref.company("Zydus Hospira Oncology Private Limited"))
        self.assertIsNone(ref.company("Actavision"))

    def test_hotspot_boundaries_and_aggregates(self):
        self.assertIsNone(ref.hotspot("IN", "Hyderabad, Telangana 500001"))
        self.assertIsNone(ref.hotspot("US", "Baddi, Himachal Pradesh 173205"))
        self.assertEqual(ref.hotspot("IN", "Patancheru, Telangana"), "patancheru_bollaram")
        self.assertEqual({h["id"] for h in self.hot}, set(ref.HOTSPOTS))
        self.assertEqual(ref.hotspot("IN", "Barotiwala, Himachal Pradesh"), "baddi_himachal")
        self.assertIsNone(ref.hotspot("IN", "Nalagarh, Punjab"))
        for fei in ("3012112224", "3014210753"):
            self.assertEqual(self.sites[fei]["hotspot_id"], "baddi_himachal")
        vizag = [
            s
            for s in self.sites.values()
            if re.search("visakhapatnam|para[vw]ada", s["registered_address"] or "", re.IGNORECASE)
        ]
        self.assertGreater(len(vizag), 0)
        for site in vizag:
            self.assertIsNone(site["hotspot_id"])
            self.assertNotEqual(site["tier"], "hotspot_undisclosed")
        for h in self.hot:
            self.provenance(h)
            self.assertTrue(h["studies"])
            for study in h["studies"]:
                self.provenance(study)
                self.assertEqual(study["url"], study["source_url"])
            self.assertEqual(h["factory_count"], sum(f["hotspot_id"] == h["id"] for f in self.sites.values()))
            self.assertEqual(
                h["antibiotic_ndc_count"],
                sum(
                    d["is_antibiotic"] and any(f["hotspot_id"] == h["id"] for f in d["factories"])
                    for d in self.rows
                ),
            )

    def test_company_metrics(self):
        companies = {c["slug"]: c for c in self.co}
        self.assertEqual(companies["gsk"]["antibiotic_ndcs"], 0)
        self.assertTrue(companies["viatris"]["amria_member"])
        self.assertIn("founding member", companies["viatris"]["amria_note"])
        self.assertIn("viatris.com", companies["viatris"]["amria_source"]["source_url"])
        for slug in ("lupin", "dr-reddys"):
            self.assertEqual(companies[slug]["amr_benchmark_disclosure"], "historical_only")
        for c in self.co:
            self.provenance(c)
            expected = c["amr_benchmark_url"] if c["amr_benchmark_2026_assessed"] else c["report_url"] or ref.MEMBERS
            self.assertEqual(c["source_url"], expected)
            sites = [f for f in self.sites.values() if f["company_slug"] == c["slug"]]
            self.assertEqual(c["total_factories"], len(sites))
            self.assertEqual(c["registered_factories"], sum(f["registration_active"] for f in sites))
            self.assertEqual(c["unregistered_factories"], len(sites) - c["registered_factories"])
            links = [
                (d["ndc"], f["bsi_certified"])
                for d in self.rows
                if d["is_antibiotic"]
                for f in d["factories"]
                if self.sites[f["fei"]]["company_slug"] == c["slug"]
            ]
            self.assertEqual(c["antibiotic_ndcs"], len({n for n, _ in links}))
            self.assertEqual(c["antibiotic_factory_links"], len(links))
            self.assertEqual(c["bsi_certified_antibiotic_links"], sum(match for _, match in links))

    def test_targets_and_missing_data(self):
        pn = {p["generic_name"]: p for p in self.table}
        self.assertEqual(set(pn), ref.PNEC.keys() | ref.WHO_PNEC.keys())
        self.assertEqual(len(pn), 134)
        for p in self.table:
            self.provenance(p)
            self.assertEqual(
                p["lowest_pnec_ng_l"],
                min((v for v in (p["pnec_env_ng_l"], p["pnec_mic_ng_l"]) if v is not None), default=None),
            )
        self.assertEqual(pn["ciprofloxacin"]["lowest_pnec_ng_l"], 60)
        self.assertEqual(pn["amoxicillin"]["pnec_env_ng_l"], 570)
        self.assertIsNone(pn["cefdinir"]["pnec_env_ng_l"])
        self.assertEqual(self.drugs["0781-1852"]["pnec_ingredient"], "amoxicillin")
        self.assertEqual(self.drugs["0781-1852"]["pnec_ng_l"], 250)
        for d in self.rows:
            if d["pnec_ng_l"] is not None:
                self.assertTrue(d["is_antibiotic"])
                self.assertTrue(
                    any(
                        p["lowest_pnec_ng_l"] == d["pnec_ng_l"]
                        and p["generic_name"] in d.get("pnec_ingredient", d["generic_name"])
                        for p in self.table
                    )
                )

    def test_all_alternatives(self):
        groups = defaultdict(list)
        for d in self.rows:
            groups[d["ob_group_id"]].append(d)

        def injected(d):
            return bool(re.search(r"INTRA(?!NASAL|VAGINAL)|PARENTERAL|SUBC", d["route"] or ""))

        matched = 0
        for group, members in groups.items():
            for d in members:
                valid = [
                    other
                    for other in members
                    if group is not None
                    and re.fullmatch(r"AP|AB[0-9]*", group.split("|")[-1])
                    and other["ndc"] != d["ndc"]
                    and (other["anda"] or other["nda"]) != (d["anda"] or d["nda"])
                    and other["factories"]
                    and all(
                        f["tier"] in ("bsi_certified", "company_disclosed")
                        and not etl.unconfirmed(f)
                        and not self.sites[f["fei"]]["hotspot_id"]
                        and not self.sites[f["fei"]]["epa_violation_flag"]
                        and not self.sites[f["fei"]].get("regulatory_orders")
                        and etl.TIERS.index(f["tier"]) < etl.TIERS.index(d["best_tier"])
                        for f in other["factories"]
                    )
                ]
                self.assertEqual({injected(o) for o in valid} - {injected(d)}, set(), d["ndc"])
                self.assertEqual(bool(valid), d["has_more_documented_option"], d["ndc"])
                self.assertCountEqual(d["more_documented_alternatives"], [o["ndc"] for o in valid])
                overlap = d["options_overlap"]
                if valid:
                    self.assertFalse(d.get("orange_book_discontinued"))
                    self.assertEqual({o["te_code"] for o in valid}, {d["te_code"]})
                    self.assertEqual(overlap["option_count"], len(valid))
                    self.assertEqual(overlap["distinct_andas"], len({o["anda"] for o in valid if o["anda"]}))
                    feis = {f["fei"] for o in valid for f in o["factories"]}
                    self.assertEqual(overlap["distinct_factories"], len(feis))
                    self.assertEqual(overlap["single_factory_concentration"], len(feis) == 1)
                else:
                    self.assertIsNone(overlap)
                matched += bool(valid)
        self.assertGreater(matched, 0)
        self.assertEqual(matched, self.counts["indexed_with_alternative"])

    def test_orange_book_groups_ignore_ndc_spelling(self):
        # FDA's free text differs in form or spelling, the Orange Book heading does not.
        for left, right in (("59651-784", "67877-892"),):
            self.assertEqual(self.drugs[left]["ob_group_id"], self.drugs[right]["ob_group_id"])
            self.assertNotEqual(self.drugs[left]["labeler"], self.drugs[right]["labeler"])
        typo = [d for d in self.rows if d["generic_name"].startswith("ciprofolxacin") and d["ob_group_id"]]
        self.assertTrue(typo)
        for d in typo:
            self.assertTrue(d["ob_group_id"].startswith("CIPROFLOXACIN HYDROCHLORIDE|TABLET;ORAL|"))
        base = {
            "Ingredient": "Example ",
            "DF;Route": "TABLET;ORAL",
            "Strength": "500MG **Federal Register determination that product was not discontinued**",
            "TE_Code": "AB",
            "Type": "RX",
            "Appl_Type": "A",
            "Appl_No": "1",
        }
        key = ("ANDA-1", "500mg")
        self.assertEqual(equivalence.groups([base]), {key: "EXAMPLE|TABLET;ORAL|500MG|AB"})
        # A second product number at the same strength changes nothing. A conflict removes the group.
        self.assertEqual(len(equivalence.groups([base, dict(base)])), 1)
        for change in ({"TE_Code": "AB2"}, {"DF;Route": "CAPSULE;ORAL"}, {"TE_Code": ""}, {"Ingredient": "Other"}):
            self.assertEqual(equivalence.groups([base, dict(base, **change)]), {})
        for code in ("", "BX", "AB1,AB2", "A", "ABX"):
            self.assertEqual(equivalence.groups([dict(base, TE_Code=code)]), {}, code)
        for code in ("AB", "AB1", "AB2", "AP", "AA"):
            self.assertEqual(equivalence.groups([dict(base, TE_Code=code)])[key].split("|")[-1], code)
        self.assertEqual(equivalence.groups([dict(base, Type="DISCN")]), {})
        for d in self.rows:
            if d["ob_group_id"]:
                self.assertEqual(d["ob_group_id"].split("|")[-1], d["te_code"])
                self.assertFalse(d.get("orange_book_discontinued"))

    @unittest.skipUnless((src.CACHE / "orange.zip").exists(), "Needs the cached Orange Book")
    def test_only_product_claims_against_raw_orange_book(self):
        """An outside referee: reads products.txt itself and shares no code with the build."""
        with zipfile.ZipFile(src.CACHE / "orange.zip") as archive:
            header, *lines = archive.read("products.txt").decode("cp1252").splitlines()
        columns = header.split("~")
        listed, rated = defaultdict(set), defaultdict(set)
        for line in lines:
            row = dict(zip(columns, line.split("~")))
            if row["Type"] == "DISCN":
                continue
            strength = re.sub(r"\s*\*\*.*", "", row["Strength"])
            heading = (row["Ingredient"].strip(), row["DF;Route"].strip(), strength.strip())
            application = {"A": "ANDA-", "N": "NDA-"}[row["Appl_Type"]] + row["Appl_No"]
            for code in row["TE_Code"].split(","):
                if re.fullmatch(r"AP|AB\d*", code):
                    listed[heading, code].add((application, row["Applicant_Full_Name"]))
                    rated[application].add((heading, code))
        by_group = defaultdict(set)
        for d in self.rows:
            by_group[d["ob_group_id"]].add(d["labeler"])
        claimed = false = singles = 0
        for d in self.rows:
            group = d["ob_group_id"]
            if not group or not re.search(r"\|(?:AP|AB\d*)$", group):
                continue
            ingredient, form, strength, code = group.split("|")
            heading = (ingredient, form, strength)
            own = d["anda"] or d["nda"]
            self.assertIn((heading, code), rated[own], d["ndc"])  # The group is a real rating of this application.
            if by_group[group] != {d["labeler"]}:
                continue
            singles += 1
            others = {a for a, _ in listed[heading, code] if a != own}
            self.assertEqual(d.get("orange_book_other_applications", 0), len(others), d["ndc"])
            if not others:
                claimed += 1
            elif not d.get("orange_book_other_applications"):
                false += 1
        self.assertEqual(false, 0)
        self.assertEqual(claimed, len(equivalence.only_products(self.rows)))
        self.assertEqual(self.meta["quality_metrics"]["ob_false_only_product_count"], 0)
        self.assertEqual(quality.false_only_products(self.rows, src.orange_rows()), [])
        # The check has teeth: without the marker, the index gaps would read as sole-source products.
        bare = [{k: v for k, v in d.items() if k != "orange_book_other_applications"} for d in self.rows]
        self.assertEqual(len(quality.false_only_products(bare, src.orange_rows())), singles - claimed)
        self.assertGreater(singles - claimed, 0)

    def test_metformin_strength_and_reference_groups(self):
        self.assertEqual(self.drugs["10135-823"]["anda"], "ANDA-202306")
        self.assertEqual(self.drugs["10135-823"]["strength"], "500 mg")
        self.assertEqual(self.drugs["10135-824"]["anda"], "ANDA-202306")
        self.assertEqual(self.drugs["10135-824"]["strength"], "750 mg")
        self.assertEqual(self.drugs["10135-824"]["te_code"], "AB")
        ab2 = self.drugs["59651-042"]
        self.assertEqual(ab2["te_code"], "AB2")
        ab1 = [d for d in self.rows if etl.volume_group(d) == etl.volume_group(ab2) and d["te_code"] == "AB1"]
        self.assertGreaterEqual(len(ab1), 40)
        self.assertTrue({"10135-823", "67877-413"} <= {d["ndc"] for d in ab1})
        for d in ab1:
            pair = [dict(d), dict(ab2)]
            etl.alternatives(pair)
            self.assertFalse(pair[0]["has_more_documented_option"], d["ndc"])
        # Non-antibiotic metformin never gets environmental switching options.
        pair = [dict(self.drugs[n]) for n in ("10135-823", "59651-548")]
        etl.alternatives(pair)
        self.assertFalse(pair[0]["has_more_documented_option"])
        # Same equivalence machinery with is_antibiotic=True offers the better-documented option.
        ab_pair = [
            dict(pair[0], is_antibiotic=True),
            dict(pair[1], is_antibiotic=True, factories=[dict(f, tier="company_disclosed") for f in pair[1]["factories"]]),
        ]
        etl.alternatives(ab_pair)
        self.assertTrue(ab_pair[0]["has_more_documented_option"])

    def test_orange_book_discontinued_and_ambiguous(self):
        drug = self.drugs["62207-131"]
        self.assertEqual(drug["anda"], "ANDA-216509")
        self.assertTrue(drug["orange_book_discontinued"])
        self.assertIsNone(drug["te_code"])
        self.assertFalse(drug["has_more_documented_option"])
        self.assertEqual(
            sum(bool(d.get("orange_book_discontinued")) for d in self.rows),
            self.counts["indexed_discontinued"],
        )
        base = {
            "Appl_Type": "A",
            "Appl_No": "111111",
            "Type": "RX",
            "TE_Code": "AB1",
            "DF;Route": "TABLET;ORAL",
        }
        rows = [
            dict(base, Strength="500MG"),
            dict(base, Strength="750MG", Type="DISCN"),
            dict(base, Strength="1GM"),
            dict(base, Strength="1000MG", TE_Code="AB2"),
            dict(base, Strength="25MG"),
            dict(base, Strength="25MG", **{"DF;Route": "CAPSULE;ORAL"}),
        ]
        self.assertEqual(src.te_codes(rows), {("ANDA-111111", "500mg"): "AB1"})
        self.assertEqual(src.discontinued_keys(rows), {("ANDA-111111", "750mg")})
        self.assertEqual(src.normalized_strength("EQ 100MG TARTRATE"), "100mg")
        self.assertEqual(src.normalized_strength("0.1MG"), src.normalized_strength("100 ug/1"))
        self.assertNotEqual(src.normalized_strength("5MG/10ML"), src.normalized_strength("5MG"))

    def test_grouped_strengths(self):
        key = src.normalized_strength
        for unit in ("mg", "g", "gm", "ug", "mcg"):
            with self.subTest(unit=unit):
                self.assertEqual(key(f"1,000{unit}"), key(f"1,000 {unit}"))
                self.assertEqual(key(f"1,000{unit}"), key(f"1000{unit}"))
        self.assertEqual(key("1,000,000mcg/5mL"), "1000mg/5ml")
        self.assertEqual(key("1,000mg;0.5g"), "1000mg+500mg")
        for amount in ("1,5", "0,125", "12,34,567", "1234,567"):
            self.assertEqual(key(f"{amount} mg"), f"{amount}mg")

    def test_strength_digit_runs_and_decimals(self):
        # Linear matching takes milliseconds. Trying every split of the run takes seconds.
        digits = "9" * 32768
        started = time.perf_counter()
        self.assertEqual(src.normalized_strength(digits), digits)
        self.assertEqual(src.normalized_strength(f"1g+{digits}x"), f"1000mg+{digits}x")
        self.assertLess(time.perf_counter() - started, 1)
        self.assertEqual(src.normalized_strength(".5g+1.25mg"), "500mg+1.25mg")

    def test_multisite_and_discontinued_candidates(self):
        target = dict(self.drugs["10135-823"], is_antibiotic=True)
        candidate = dict(
            self.drugs["59651-548"],
            is_antibiotic=True,
            factories=[dict(f, tier="company_disclosed") for f in self.drugs["59651-548"]["factories"]],
        )
        self.assertEqual(candidate["te_code"], "AB1")
        for tier, expected in [
            ("bsi_certified", True),
            ("company_disclosed", True),
            ("undisclosed", False),
            ("epa_flagged", False),
            ("hotspot_undisclosed", False),
        ]:
            pair = [dict(target), dict(candidate, factories=candidate["factories"] + [{"tier": tier}])]
            etl.alternatives(pair)
            self.assertEqual(pair[0]["has_more_documented_option"], expected, tier)
        for position in (0, 1):
            pair = [dict(target), dict(candidate)]
            pair[position]["orange_book_discontinued"] = True
            etl.alternatives(pair)
            self.assertFalse(pair[0]["has_more_documented_option"])

    def test_exclude_other_codes_and_overridden_warning(self):
        target = dict(self.drugs["10135-823"], is_antibiotic=True)
        candidate = dict(
            self.drugs["59651-548"],
            is_antibiotic=True,
            factories=[dict(f, tier="company_disclosed") for f in self.drugs["59651-548"]["factories"]],
        )
        for code, expected in (("AP", True), ("AA", False), ("AN", False), ("AT", False), ("AB1,AP", False)):
            pair = [dict(d, te_code=code, ob_group_id="METFORMIN|TABLET;ORAL|500MG|" + code) for d in (target, candidate)]
            etl.alternatives(pair)
            self.assertEqual(pair[0]["has_more_documented_option"], expected, code)
        for flag in ({"hotspot_id": "regional"}, {"epa_violation_flag": True}):
            sites = [dict(f, **flag) for f in candidate["factories"]]
            pair = [dict(target), dict(candidate, factories=sites)]
            etl.alternatives(pair)
            self.assertFalse(pair[0]["has_more_documented_option"])
        # A site under a regulatory order never makes a better documented option.
        pair = [dict(target), dict(candidate)]
        etl.alternatives(pair)
        self.assertTrue(pair[0]["has_more_documented_option"])
        etl.alternatives(pair, {candidate["factories"][0]["fei"]})
        self.assertFalse(pair[0]["has_more_documented_option"])

    def test_options_need_the_same_group(self):
        group = "EXAMPLE|CAPSULE;ORAL|500MG|AB1"
        base = {"is_antibiotic": True, "best_tier": "undisclosed", "factories": [{"tier": "undisclosed"}], "ob_group_id": group}
        candidate = dict(base, ndc="2", best_tier="company_disclosed", factories=[{"tier": "company_disclosed"}])
        for change, expected in [
            ({}, True),
            ({"generic_name": "misspelled", "dosage_form": "CAPSULE, COATED"}, True),
            ({"ob_group_id": None}, False),
            ({"ob_group_id": group[:-1] + "2"}, False),
            ({"ob_group_id": group.replace("ORAL", "INTRAVENOUS")}, False),
            ({"ob_group_id": group.replace("500MG", "250MG")}, False),
            ({"orange_book_discontinued": True}, False),
            ({"route": "ORAL"}, True),
            ({"route": "PARENTERAL"}, False),
            ({"anda": "ANDA-2"}, False),
            ({"anda": "ANDA-1"}, True),
            ({"nda": "ANDA-2"}, False),
        ]:
            d = dict(base, ndc="1", **change)
            etl.alternatives([d, dict(candidate, anda="ANDA-2", route="ORAL")])
            self.assertEqual(d["has_more_documented_option"], expected, change)
        # A site known only from an address match never makes a product an option.
        site = {"tier": "company_disclosed", "unconfirmed_address_match": True}
        pair = [dict(base, ndc="1"), dict(candidate, factories=[site])]
        etl.alternatives(pair)
        self.assertFalse(pair[0]["has_more_documented_option"])
        # Two products without a group are not equivalent to each other.
        pair = [dict(base, ndc="1", ob_group_id=None), dict(candidate, ob_group_id=None)]
        etl.alternatives(pair)
        self.assertFalse(pair[0]["has_more_documented_option"])

    def test_salts_esters_and_cefdinir_overlap(self):
        for left, right in [
            ("amoxicillin", "amoxicillin and clavulanate potassium"),
            ("cefuroxime axetil", "cefuroxime sodium"),
        ]:
            a, b = ({d["ob_group_id"] for d in self.rows if d["generic_name"] == name} - {None} for name in (left, right))
            self.assertFalse(a & b, (left, right))
        # Sandoz cefdinir is tied to Kundl by address alone, so it is no longer offered against Teva's.
        cefdinir = self.drugs["0093-3160"]
        self.assertEqual((cefdinir["more_documented_alternatives"], cefdinir["options_overlap"]), ([], None))
        self.assertEqual(
            equivalence.options_overlap([
                {"anda": "ANDA-1", "factories": [{"fei": "9"}]},
                {"anda": "ANDA-1", "factories": [{"fei": "9"}]},
            ]),
            {"option_count": 2, "distinct_andas": 1, "distinct_factories": 1, "single_factory_concentration": True},
        )

    def test_qilu_certificate_is_bound_to_declared_site_and_stage(self):
        qilu = "3009831352"
        sites = {s["fei"]: s for s in self.drugs["67184-1007"]["factories"]}
        self.assertEqual(sites[qilu]["source_id"], "dailymed_spl")
        self.assertIn("KM 844306", sites[qilu]["bsi_scope_detail"])
        self.assertEqual(sites[qilu]["tier"], "bsi_certified")
        self.assertFalse(sites["3003802432"]["bsi_certified"])
        self.assertEqual(
            self.drugs["67184-1007"]["evidence_summary"]["certificate_scope"],
            "partially_documented",
        )
        (api,) = self.drugs["0409-7333"]["factories"]
        self.assertEqual(api["fei"], qilu)
        self.assertTrue(api["api_mfr"])
        self.assertFalse(api["bsi_certified"])
        self.assertNotIn("bsi_scope_detail", api)
        drug = dict(
            self.drugs["67184-1007"],
            _finished=True,
            _ingredients=["ceftriaxone sodium"],
        )
        for change in (
            {"_ingredients": ["ceftriaxone"]},
            {"dosage_form": "CAPSULE"},
            {"route": "ORAL"},
        ):
            self.assertFalse(etl.bsi_match(dict(drug, **change), self.sites[qilu], declared=spl.FDF))
        self.assertFalse(etl.bsi_match(drug, self.sites[qilu], declared=spl.API))
        self.assertFalse(etl.bsi_match(drug, self.sites[qilu]))

    def test_certificate_expiry_boundaries_and_rejection(self):
        fei = "3008316970"
        site = self.sites[fei]
        for day, status, days in [
            ("2026-12-09", "active", 31),
            ("2026-12-10", "expiring_soon", 30),
            ("2026-12-25", "expiring_soon", 15),
            ("2027-01-09", "expiring_soon", 0),
            ("2027-01-10", "expired", -1),
        ]:
            bsi = etl.bsi_record(
                fei,
                site["country"],
                site["name"],
                site["registered_address"],
                date.fromisoformat(day),
            )
            cert = next(c for c in bsi["certificates"] if c["number"] == "KM 788566")
            for item in (bsi, cert):
                self.assertEqual(
                    (item["lifecycle_status"], item["days_until_expiry"]),
                    (status, days),
                )
            self.assertEqual(bsi["certified"], days >= 0)
            self.assertEqual(
                etl.cert_applies({"_finished": True}, cert, False, spl.FDF, day),
                days >= 0,
            )
        self.assertFalse(etl.cert_applies({"_finished": True}, cert, False, spl.FDF, "2026-12-25"))
        # Exercise the final tier assignment, with otherwise matching FDA product and site evidence.
        ndc = "fixture"
        product = etl.drug_info(
            {
                "product_ndc": ndc,
                "generic_name": "ciprofloxacin",
                "labeler_name": "fixture",
                "route": ["ORAL"],
                "finished": True,
                "marketing_category": "ANDA",
                "dosage_form": "TABLET",
                "active_ingredients": [{"name": "ciprofloxacin hydrochloride"}],
            },
            {},
            {},
        )
        links = {ndc: {fei: {"api_mfr": "FALSE", "linkage_method": "SPL_DUNS_FEI"}}}
        records, _, _ = etl.search(
            {ndc: dict(product, _sets=set())},
            links,
            {fei: dict(site, bsi_amr=bsi)},
            {},
            date(2027, 1, 10),
        )
        self.assertNotEqual(records[0]["best_tier"], "bsi_certified")
        self.assertFalse(records[0]["factories"][0]["bsi_certified"])

    def test_certificate_lifecycle_and_stage_controls(self):
        for site in self.sites.values():
            if not site["bsi_amr"]:
                continue
            bsi = site["bsi_amr"]
            for item in [bsi, *bsi["certificates"]]:
                expected = etl.lifecycle(
                    item["valid_until"],
                    date.fromisoformat(self.meta["generated_at"][:10]),
                )
                self.assertEqual({key: item[key] for key in expected}, expected)
            for c in bsi["certificates"]:
                self.assertTrue(c["effective_date"] <= ref.REVIEWED <= c["valid_until"])
                self.assertEqual(c["stage_scope"], c["certified_stage"])
                self.assertTrue(c["dosage_form_scope"] and c["standard_edition"])
                self.assertFalse(
                    etl.cert_applies(
                        {"_finished": True},
                        c,
                        False,
                        {"C43360", "C82401"},
                        "2030-01-01",
                    )
                )

        # Isolate the salt, dosage form and stage guards from site matching.
        dates = {
            "KM 797870": ("2026-10-15", "2029-10-11"),
            "KM 844306": ("2026-09-22", "2029-09-21"),
        }

        def candidate(number, ingredient, forms, stage):
            return {
                "bsi_amr": {
                    "certificates": [
                        {
                            "number": number,
                            "products": [[ingredient]],
                            "dosage_forms": forms,
                            "certified_stage": stage,
                            "stage_scope": stage,
                            "address_ambiguity_note": None,
                            "effective_date": dates[number][0],
                            "valid_until": dates[number][1],
                        }
                    ]
                }
            }

        oral = {
            "is_antibiotic": True,
            "_finished": True,
            "dosage_form": "CAPSULE",
            "_ingredients": ["amoxicillin"],
        }
        sterile = candidate("KM 797870", "amoxicillin sodium", ["INJECTION"], "api")
        self.assertFalse(etl.bsi_match(oral, sterile, declared={"C82401"}))
        self.assertFalse(
            etl.bsi_match(
                dict(oral, _ingredients=["amoxicillin sodium"]),
                sterile,
                declared={"C82401"},
            )
        )
        d = self.drugs["0409-7333"]
        drug = dict(d, _ingredients=["ceftriaxone sodium"], _finished=True)
        injection = candidate("KM 844306", "ceftriaxone sodium", [d["dosage_form"]], "fdf")
        self.assertFalse(etl.bsi_match(drug, injection, api_only=True, declared={"C82401"}))
        self.assertFalse(d["factories"][0]["bsi_certified"])

    def test_bsi_table_is_small_and_reviewed(self):
        self.assertFalse((Path(bsi.__file__).with_name("bsi_directory.csv")).exists())
        self.assertFalse(hasattr(bsi, "acquire"))
        reviewed = {c["number"]: c for site in ref.BSI_SITES.values() for c in site[3]}
        self.assertLess(len(reviewed), 80)
        # Every row in the table backs a reviewed site.
        self.assertLessEqual({"KM " + n for n in bsi.CERTIFICATES}, reviewed.keys())
        self.assertNotIn("@", json.dumps(bsi.SITES))
        for number, c in reviewed.items():
            self.assertRegex(number, r"^KM \d{6}$")
            self.assertLess(date.fromisoformat(c["effective_date"]), date.fromisoformat(c["valid_until"]))
            self.assertRegex(c["url"], r"^https://www\.bsigroup\.com/.*product-directory-details/\?license=KM")
        for fei, (_, _, _, certificates) in ref.BSI_SITES.items():
            for c in certificates:
                if c.get("stage_from_registration"):
                    operations = self.sites[fei]["registered_operations"]
                    self.assertEqual("API MANUFACTURE" in operations, c["certified_stage"] == "api", fei)
        review = self.meta["bsi_certificate_review"]
        self.assertEqual(review["certificates_matched_to_fei"], len(reviewed))
        self.assertNotIn("bsi_directory_review", self.meta)
        rejected = {n for r in ref.BSI_NOT_MATCHED for n in r["licenses"]}
        self.assertEqual(review["certificates_reviewed_not_matched"], len(rejected))
        self.assertFalse(reviewed.keys() & rejected)
        for r in ref.BSI_NOT_MATCHED:
            self.assertNotIn(r["fei"], ref.BSI_SITES)
        with self.assertRaisesRegex(ValueError, "another address"):
            ref.listed("835452", "fdf", "ceftriaxone sodium", address="Teramo")

    def test_company_presence_from_public_search(self):
        companies = {c["slug"]: c for c in self.co}
        counts = {slug: c["bsi_company_certificate_count"] for slug, c in companies.items()}
        # GSK, Teva, Pfizer, Cipla and Shionogi hold certificates even without a matched product link.
        self.assertEqual(
            {k: v for k, v in counts.items() if v},
            {"gsk": 43, "fresenius-kabi": 19, "sandoz": 16, "viatris": 8, "cipla": 7, "pfizer": 3, "teva": 3, "shionogi": 2},
        )
        uncounted = company_reports.CERTIFIED_NOT_COUNTED | company_reports.BSI_NOT_SEARCHED
        for c in companies.values():
            if c["slug"] in uncounted:
                # Never "none found" for a company nobody searched, or one whose certificates are listed here.
                self.assertIsNone(c["bsi_company_certificate_count"])
                holds = c["slug"] in company_reports.CERTIFIED_NOT_COUNTED
                self.assertIs(c["bsi_company_has_certified_sites"], True if holds else None)
            else:
                self.assertIsInstance(c["bsi_company_certificate_count"], int)
                self.assertIs(c["bsi_company_has_certified_sites"], c["bsi_company_certificate_count"] > 0)
            self.assertIn("certif", c["bsi_company_sites_note"])
            self.provenance(c["bsi_company_source"])
            # A reviewed site never exists without company presence.
            if c["bsi_certified_factories"]:
                self.assertTrue(c["bsi_company_has_certified_sites"])
        self.assertEqual(companies["gsk"]["bsi_certified_antibiotic_links"], 0)
        self.assertIn("not fully confirmed", companies["teva"]["bsi_company_sites_note"])
        self.assertIn(bsi.REVIEWED, companies["gsk"]["bsi_company_sites_note"])
        self.assertIn("companyname=GSK", companies["gsk"]["bsi_company_source"]["source_url"])
        absent = summaries.company_presence("nobody", "Nobody")
        self.assertIs(absent["bsi_company_has_certified_sites"], False)

    def test_new_certificates_never_widen_scope(self):
        def tier_links(fei):
            return [(d, f) for d in self.rows for f in d["factories"] if f["fei"] == fei]

        # Teva's certificates are held by another legal entity, whatever the dosage form.
        zagreb = tier_links("3002807904")
        self.assertGreater(len(zagreb), 0)
        for d, f in zagreb:
            self.assertFalse(f["bsi_certified"], d["ndc"])
            if f.get("prose_match_unconfirmed") or d["dosage_form"] == "POWDER, FOR SUSPENSION" or "azithromycin" not in d["generic_name"]:
                self.assertNotIn("bsi_scope_detail", f)
            else:
                self.assertIn("KM 819926", f["bsi_scope_detail"])
        # Even without the entity caveat, the capsule and sterile scopes stay apart from tablets.
        site = deepcopy(self.sites["3002807904"])
        for c in site["bsi_amr"]["certificates"]:
            c["address_ambiguity_note"] = None
        drug = {"is_antibiotic": True, "_finished": True, "_ingredients": ["azithromycin monohydrate"], "route": "ORAL"}
        for form, number in (("TABLET, FILM COATED", "KM 819926"), ("CAPSULE", "KM 819952"), ("POWDER, FOR SUSPENSION", None)):
            found = etl.matching_certificates(dict(drug, dosage_form=form), site)
            self.assertEqual([c["number"] for c in found], [number] if number else [], form)
        # Kundl certificates without a stage are shown but never certify a product.
        unstated = [c for c in self.sites["3002806523"]["bsi_amr"]["certificates"] if c["certified_stage"] is None]
        self.assertEqual(len(unstated), 14)
        for c in unstated:
            self.assertFalse(
                etl.cert_applies({"_finished": True}, c, False, spl.API | spl.FDF, ref.REVIEWED), c["number"]
            )
            self.assertTrue(c["stage_note"])
        for d, f in tier_links("3002806523"):
            if d["route"] == "ORAL":
                self.assertNotIn("KM 797870", f.get("bsi_scope_detail", ""), d["ndc"])
        # A site certificate still needs the product's label to declare manufacture there.
        labels = read("spl_evidence")
        for fei in ("3002807084", "3006028606"):
            certified = [(d, f) for d, f in tier_links(fei) if f["bsi_certified"]]
            self.assertTrue(certified)
            for d, _ in certified:
                self.assertTrue(spl.operations(labels[d["ndc"]]["direct_declarations"], fei) & spl.FDF)
            for d, f in tier_links(fei):
                if "imipenem" in d["generic_name"]:
                    self.assertFalse(f["bsi_certified"])

    def test_label_declared_sites_join_every_analysis(self):
        added = [
            (d, f)
            for d in self.rows
            for f in d["factories"]
            if f.get("source_id") == "dailymed_spl" and "historical_linkage_method" not in f
        ]
        self.assertGreater(len(added), 500)
        self.assertEqual(len(added), self.counts["dailymed_links"])
        for d, f in added:
            site = self.sites[f["fei"]]
            self.assertTrue(site["registered_address"])
            self.assertEqual(f["hotspot_id"], site["hotspot_id"])
            self.assertGreater(site["ndc_count"], 0)
        self.assertEqual({f["tier"] for _, f in added}, set(etl.TIERS))
        new = self.sites["3003747614"]  # Deretil, known only from labels.
        self.assertEqual((new["name"], new["country"], new["api_mfr_count"]), ("Deretil SA", "ES", new["ndc_count"]))

        # Packing, labeling, testing, milling and sterilizing never add a site.
        registrations = {"9": ("Plant", "1 Main St, Dover, Delaware (DE) 19901, United States (USA)", [])}
        product = {"p": {"_ingredients": []}}
        for code, expected in [(c, c in spl.API | spl.FDF) for c in spl.OPERATIONS]:
            links, factories, supplied = defaultdict(dict), {}, defaultdict(set)
            declared = [{"fei": "9", "operation_codes": [code]}]
            label = {"p": {"direct_declarations": declared, "source_declarations": [], "source_traversal_status": "not_applicable"}}
            # Source dates come from the build cache, which a fresh clone does not have.
            with patch.object(src, "provenance", return_value={"source_name": "FDA DECRS"}):
                rows = etl.add_label_links(
                    product, label, links, factories, supplied, registrations, {}, date(2026, 12, 25), False
                )
            self.assertEqual(bool(rows), expected, code)
            self.assertEqual("9" in links["p"], expected)
            if expected:
                self.assertEqual(rows[0]["linkage_method"], "DAILYMED_SPL")
                self.assertEqual(factories["9"]["country"], "US")
        # A repackager gains its source label's maker only once that source is verified.
        repackaged = {
            "direct_declarations": [{"fei": "8", "operation_codes": ["C73606"]}],
            "source_declarations": [{"fei": "9", "operation_codes": ["C43360"]}],
        }
        for status, expected in (("verified", ["DAILYMED_SPL_SOURCE"]), ("form_discrepancy", []), ("ambiguous", [])):
            with patch.object(src, "provenance", return_value={"source_name": "FDA DECRS"}):
                rows = etl.add_label_links(
                    product, {"p": dict(repackaged, source_traversal_status=status)}, defaultdict(dict), {},
                    defaultdict(set), registrations, {}, date(2026, 12, 25), False,
                )
            self.assertEqual([x["linkage_method"] for x in rows], expected, status)
        # A site already in the historical data keeps its original row.
        links = {"p": {"9": {"linkage_method": "ADDRESS_MATCH"}}}
        label = {"p": {"direct_declarations": [{"fei": "9", "operation_codes": ["C43360"]}], "source_traversal_status": "not_applicable"}}
        self.assertEqual(
            etl.add_label_links(product, label, links, {}, defaultdict(set), registrations, {}, date(2026, 12, 25), False), []
        )

    def test_pearl_river_delta(self):
        for city in ("Guangzhou", "Shenzhen", "Foshan City", "Zhongshan", "Zhuhai"):
            self.assertEqual(ref.hotspot("CN", f"1 Road, {city}, Guangdong 510000, China (CHN)"), "pearl_river_delta")
        for country, address in [
            ("CN", "No.163, Zhuhai Rd, Haimen District, Nantong, Jiangsu 226100, China (CHN)"),
            ("CN", "No. 1, Song Shan Lake, Dongguan, Guangdong 523808, China (CHN)"),  # Not sampled.
            ("CN", "Renmin One Road, Qingyuan, Guangdong 511518, China (CHN)"),
            ("US", "Shenzhen, Guangdong"),
            ("CN", None),
        ]:
            self.assertIsNone(ref.hotspot(country, address), address)
        delta = next(h for h in self.hot if h["id"] == "pearl_river_delta")
        self.assertEqual(delta["country"], "CN")
        self.assertGreater(delta["factory_count"], 0)
        self.assertIn(etl.REGIONAL, delta["summary"])
        (study,) = delta["studies"]
        self.assertIn("PMC10143516", study["url"])
        self.assertEqual((study["sampling_year"], study["measured_ng_l"]), ("2022", 4782.31))
        self.assertTrue(study["matrix"] and study["location"])
        for site in self.sites.values():
            if site["hotspot_id"] == "pearl_river_delta":
                self.assertIn("Guangdong", site["registered_address"])

    def test_global_context_studies(self):
        studies = self.meta["global_context_studies"]
        self.assertEqual(
            {s["url"] for s in studies},
            {
                "https://pmc.ncbi.nlm.nih.gov/articles/PMC8872717",
                "https://doi.org/10.1007/s40572-026-00565-3",
                "https://doi.org/10.1016/j.socscimed.2026.119292",
            },
        )
        for s in studies:
            self.provenance(s)
            self.assertTrue(s["finding"] and s["relevance"])
            self.assertIn(s["basis_reviewed"], {"full_text", "abstract"})

    def test_datapackage_integrity(self):
        package = json.loads((etl.OUT / datapackage.FILENAME).read_bytes())
        self.assertEqual(package["$schema"], "https://datapackage.org/profiles/2.0/datapackage.json")
        self.assertEqual(package["profile"], package["$schema"])
        files = {
            p.relative_to(etl.OUT).as_posix()
            for p in etl.OUT.rglob("*")
            if p.is_file() and not any(part.startswith(".") for part in p.relative_to(etl.OUT).parts)
        } - {datapackage.FILENAME}
        self.assertLessEqual({"canada/drugs.json", "canada/meta.json", "canada/sample_formulary.csv"}, files)
        self.assertCountEqual([r["path"] for r in package["resources"]], files)
        self.assertEqual(len({r["name"] for r in package["resources"]}), len(files))
        self.assertEqual(package["version"], datapackage.VERSION)
        for r in package["resources"]:
            raw = (etl.OUT / r["path"]).read_bytes()
            self.assertEqual(r["bytes"], len(raw), r["path"])
            self.assertEqual(r["hash"], "sha256:" + hashlib.sha256(raw).hexdigest(), r["path"])
            self.assertTrue(r["description"] and r["schema"]["fields"] and r["licenses"])
        licenses = {r["name"]: {x["name"] for x in r["licenses"]} for r in package["resources"]}
        self.assertLessEqual(
            {"CC-BY-NC-4.0", "CC-BY-NC-SA-3.0-IGO", "other-pd", "AMRIA-all-rights-reserved"}, licenses["search-index"]
        )
        self.assertEqual(licenses["pnec-table"], {"CC-BY-NC-SA-3.0-IGO", "AMRIA-all-rights-reserved"})
        pnec = next(r for r in package["resources"] if r["name"] == "pnec-table")
        self.assertIn("permission required for redistribution", pnec["description"])
        self.assertEqual(package["version"], "10.0.0")
        citation = (etl.OUT.parents[2] / "CITATION.cff").read_text(encoding="utf-8")
        self.assertIn(f"\nversion: {datapackage.VERSION}\n", citation)
        self.assertLessEqual(
            {
                "who", "amria", "bsi", "atmf", "propublica", "health_canada_dpd", "health_canada_critical_list",
                "eea_eprtr", "kneis_2025",
            },
            self.meta["data_licensing"].keys(),
        )
        self.assertIn("CC BY-NC-SA 3.0 IGO (NonCommercial, ShareAlike)", self.meta["data_licensing"]["who"])
        licence = (etl.OUT.parents[2] / "LICENSE").read_text(encoding="utf-8")
        for text in ("MIT License", "Third-Party Data Notice", "CC BY-NC 4.0", "CC BY-NC-SA 3.0 IGO", "AMR Industry Alliance", "BSI"):
            self.assertIn(text, licence)
        self.assertEqual(licenses["spl-evidence"], {"other-pd"})
        for r in package["resources"]:
            canadian = r["path"].startswith("canada/")
            self.assertEqual(any("Open Government Licence - Canada" in x["title"] for x in r["licenses"]), canadian)
            self.assertEqual(any("canada.ca/" in s["path"] for s in r["sources"]), canadian, r["path"])
            self.assertEqual(any("kneis" in s["title"].lower() for s in r["sources"]), r["path"] in {"canada/drugs.json", "canada/meta.json"})
        self.assertIn("CC-BY-4.0", licenses["factories"])
        self.assertIn("CC-BY-4.0", licenses["canada-drugs"])
        government = datapackage.descriptor(etl.OUT, {**self.meta, "build_mode": "fda_only"})
        self.assertNotIn("canada", json.dumps(government).lower())
        columns = {f["name"] for f in next(r for r in package["resources"] if r["name"] == "search-index")["schema"]["fields"]}
        self.assertEqual(columns, {k for d in self.rows for k in d})
        self.assertNotIn("ndc.csv", json.dumps(package))
        citation = (etl.OUT.parents[2] / "CITATION.cff").read_text(encoding="utf-8")
        self.assertIn("cff-version: 1.2.0", citation)
        self.assertIn(f"\nversion: {datapackage.VERSION}\n", citation)

    def test_coverage_guard(self):
        def meta(n):
            return {"spl_coverage": {"ndcs_covered": n}}

        self.assertEqual(coverage_guard.regressions(meta(1000), meta(950)), [])
        self.assertEqual(coverage_guard.regressions(meta(1000), meta(2000)), [])
        self.assertEqual(len(coverage_guard.regressions(meta(1000), meta(949))), 1)
        self.assertEqual(len(coverage_guard.regressions(meta(1000), {"spl_coverage": {}})), 1)
        self.assertEqual(coverage_guard.regressions({}, meta(10)), [])
        self.assertGreater(self.meta["spl_coverage"]["antibiotic_coverage_pct"], 95)

    def test_dmr_coverage(self):
        summaries = [f["epa_echo"]["dmr_summary"] for f in self.sites.values() if f["epa_violation_flag"]]
        self.assertEqual(len(summaries), self.counts["epa_flagged_factories"])
        self.assertGreater(len(summaries), 10)
        for row in summaries:
            self.assertEqual(row["antibiotic_parameters_monitored"], 0)
            self.assertIn(
                "Antibiotic effluent compliance remains unknown.", row["antibiotic_monitoring_note"]
            )
        # Both windows roll forward each quarter, so only their presence is stable.
        self.assertTrue(any(row["numeric_exceedances"] for row in summaries))
        self.assertTrue(any(row["overdue_report_violations"] for row in summaries))

    def test_formulary(self):
        with (etl.OUT / "sample_formulary.csv").open(newline="") as f:
            rows = list(csv.DictReader(f))
        self.assertEqual(len(rows), 25)
        self.assertEqual(len({r["ndc"] for r in rows}), 25)
        for r in rows:
            d = self.drugs[r["ndc"]]
            self.assertEqual(r["drug_name"], d["generic_name"] + " " + d["strength"])
            self.assertGreater(int(r["annual_units"]), 0)
        sites = [f for r in rows for f in self.drugs[r["ndc"]]["factories"]]
        self.assertEqual({s["tier"] for s in sites}, set(etl.TIERS))
        # A hospital list: mostly injectables, some with an independent option, some sharing one application.
        drugs = [self.drugs[r["ndc"]] for r in rows]
        injected = [d for d in drugs if "PARENTERAL" in src.route_classes(d["route"])]
        self.assertGreaterEqual(len(injected), 12)
        self.assertGreaterEqual(sum(d["te_code"] == "AP" and d["has_more_documented_option"] for d in injected), 4)
        self.assertGreaterEqual(sum(d["shared_anda_labeler_count"] > 1 for d in injected), 8)
        self.assertTrue(any(d["hotspot_linked"] for d in drugs))
        self.assertTrue(
            {"67184-1007", "0409-7333", "43598-413", "0781-1852", "50090-1648"} <= {d["ndc"] for d in drugs}
        )
        self.assertFalse([d["ndc"] for d in drugs if not d["is_antibiotic"]])
        self.assertFalse([d["ndc"] for d in drugs if "vancomycin" in d["generic_name"] and d not in injected])

    @unittest.skipUnless((src.CACHE / "ndc.csv").exists(), "Run build_data.py for raw coverage verification")
    def test_propublica_coverage_before_filtering_or_label_additions(self):
        rows = src.csv_rows("ndc.csv")
        ndcs = {row["ndc"] for row in rows}
        source = next(s for s in self.meta["sources"] if s["id"] == "propublica_rx_inspector")
        self.assertEqual(source["coverage"], f"{len(rows):,} source rows across {len(ndcs):,} NDCs. Duplicate FEI pairs consolidated.")

    @unittest.skipUnless(
        all((src.CACHE / k).exists() for k in src.FILES),
        "Run build_data.py for raw data verification",
    )
    def test_reconcile_bulk_sources(self):
        for file, (key, _, _) in src.FILES.items():
            digest = hashlib.sha256((src.CACHE / file).read_bytes()).hexdigest()
            self.assertEqual(
                digest,
                next(x["sha256"] for x in self.meta["sources"] if x["id"] == key),
            )
        labels = read("spl_evidence")
        pairs = defaultdict(set)
        for row in src.csv_rows("ndc.csv"):
            pairs[row["ndc"]].add((row["fei"].lstrip("0"), row["api_mfr"] == "TRUE", row["linkage_method"]))
        # FDA now lists a few products under another application, so their old sites are dropped.
        held = defaultdict(set)
        for row in src.csv_rows("ndc.csv"):
            held[row["ndc"]].update(row[k] for k in ("anda", "nda", "bla") if row[k])
        relisted = {
            n
            for n, d in self.drugs.items()
            if held[n] and (own := d["anda"] or d.get("nda")) and own.replace("-", "") not in {a.replace("-", "") for a in held[n]}
        }
        self.assertLess(len(relisted), 50)
        added = {
            d["ndc"]
            for d in self.rows
            if d["factories"]
            and all(
                f.get("prose_match_unconfirmed") or (f.get("source_id") and "historical_linkage_method" not in f)
                for f in d["factories"]
            )
        }
        self.assertEqual(len((pairs.keys() - relisted) | added), self.counts["total_drugs"])
        declared = [r for r in src.csv_rows("ndc.csv") if r["api_mfr"] == "TRUE" and r["ndc"] not in relisted]
        # Sites added from labels are counted on top of the historical API links.
        declared += [
            {"ndc": d["ndc"]}
            for d in self.rows
            for f in d["factories"]
            if f["api_mfr"] and f.get("source_id") and "historical_linkage_method" not in f
        ]
        declared_ndcs = {r["ndc"] for r in declared}
        self.assertEqual(len(declared), self.counts["explicit_api_links"])
        self.assertEqual(len(declared_ndcs), self.counts["explicit_api_ndcs"])
        self.assertEqual(
            {n for n in declared_ndcs if n in self.drugs and self.drugs[n]["is_antibiotic"]},
            {d["ndc"] for d in self.rows if d["is_antibiotic"] and d["api_site_declared"]},
        )
        raw_echo = json.loads((src.CACHE / "echo.json").read_bytes())
        echoes = {e["RegistryID"]: e for e in raw_echo}
        self.assertEqual(len(echoes), len(raw_echo))
        index = src.echo_index(raw_echo)
        direct = src.registrations(etl.display_rows(index))
        for fei, f in self.sites.items():
            if f["registered_address"]:
                self.assertEqual(
                    (f["name"], f["registered_address"], f["registered_operations"]),
                    direct[fei],
                )
            if f["epa_echo"]:
                e = f["epa_echo"]
                reviewed = e["linkage_method"] == "EPA_REVIEWED_ADDRESS_MATCH"
                if e["registry_id"] not in echoes:
                    # Outside the industry screen: the reviewed figures stand in.
                    self.assertTrue(reviewed and "snapshot" in reviewed_sites.EPA[fei], fei)
                    continue
                r = echoes[e["registry_id"]]
                name, address, _ = direct[fei]
                street, city, _, state_zip = src.address_parts(address)
                if reviewed:
                    # EPA's facility-level address can differ in town or ZIP. A permit record settled the match.
                    self.assertIs(index[e["registry_id"]], r, fei)
                    self.assertEqual(state_zip[0], r["FacState"], fei)
                    self.assertTrue(e["verifying_record"]["id"] and e["verifying_record"]["name"], fei)
                else:
                    self.assertEqual(city.casefold(), r["FacCity"].casefold(), fei)
                    self.assertEqual(state_zip, (r["FacState"], r["FacZip"][:5]), fei)
                    self.assertEqual(src.firm(name), src.firm(r["FacName"]), fei)
                    self.assertIs(index[src.epa_key(name, street, city, *state_zip)], r, fei)
                self.assertEqual(
                    e["naics_codes"],
                    sorted({"325411", "325412"} & set(r["FacNAICSCodes"].split())),
                )
                expected = []
                for program in ("CAA", "CWA", "RCRA", "SDWA"):
                    snc = "CAAHpvFlag" if program == "CAA" else program + "SNCFlag"
                    if (
                        int(r[program + "QtrsWithNC"] or 0) > 0
                        or int(r[program + "FormalActionCount"] or 0) > 0
                        or r[snc] == "Y"
                    ):
                        expected.append(program)
                self.assertEqual(e["programs_flagged"], expected, fei)
                self.assertEqual(e["fac_name"], r["FacName"])
                self.assertEqual(
                    e["significant_noncompliance"],
                    {"Y": True, "N": False}.get(r["FacSNCFlg"]),
                )
                for field, raw in (
                    ("cwa_qtrs_in_nc", "CWAQtrsWithNC"),
                    ("rcra_qtrs_in_nc", "RCRAQtrsWithNC"),
                    ("formal_actions_5yr", "FacFormalActionCount"),
                    ("penalties_5yr_usd", "FacTotalPenalties"),
                ):
                    self.assertEqual(
                        e[field],
                        int(r[raw].replace("$", "").replace(",", "")) if r[raw] is not None else None,
                    )
        self.assertEqual(len(src.csv_rows("who.csv")), self.counts["who_pqp_entries"])
        found = set()
        orange = src.orange_rows()
        codes = src.te_codes(orange)
        retired = src.discontinued_keys(orange)
        applied, keys = src.orange_applications(orange), defaultdict(set)
        self.assertEqual(codes["ANDA-202306", "500mg"], "AB1")
        self.assertEqual(codes["ANDA-202306", "750mg"], "AB")
        self.assertIn(("ANDA-216509", None), retired)
        for raw in src.ndc_directory():
            d = self.drugs.get(raw["product_ndc"])
            if not d:
                continue
            if (
                d["generic_name"] == " ".join(raw["generic_name"].lower().split())
                and d["labeler"] == raw["labeler_name"]
                and d["dosage_form"] == raw.get("dosage_form")
                and d["route"] == (", ".join(sorted(set(raw.get("route", [])))) or None)
                and d["marketing_category"] == raw.get("marketing_category")
                and self.meta["pharm_classes"][d["pharm_class_id"]] == raw.get("pharm_class", [])
                # Kits list no strength of their own.
                and (d["strength"] or "")
                == " + ".join(
                    re.sub("/1$", "", a["strength"].strip()) for a in raw.get("active_ingredients", [])
                )
            ):
                found.add(d["ndc"])
                app = d["anda"] or d.get("nda")
                keys[d["ndc"]].add(
                    src.product_key(
                        app, d["strength"], raw.get("active_ingredients", []), raw.get("packaging"), d["route"], applied
                    )
                )
        self.assertEqual(set(self.drugs), found)
        for d in self.rows:
            app = d["anda"] or d.get("nda")
            gone = {key in retired or (app, None) in retired for key in keys[d["ndc"]]}
            self.assertIn(bool(d.get("orange_book_discontinued")), gone)
            if not d.get("orange_book_discontinued"):
                self.assertIn(d["te_code"], {codes.get(key) for key in keys[d["ndc"]]})
            for f in d["factories"]:
                if f.get("prose_match_unconfirmed"):
                    self.assertNotIn(d["ndc"], pairs.keys() - relisted)
                    continue
                pair = (f["fei"], f["api_mfr"], f.get("historical_linkage_method", f["linkage_method"]))
                if f.get("source_id") == "dailymed_spl" and "historical_linkage_method" not in f:
                    self.assertNotIn(pair, pairs[d["ndc"]])
                    if d["ndc"] not in relisted:
                        self.assertNotIn(f["fei"], {fei for fei, _, _ in pairs[d["ndc"]]})
                    own = f["linkage_method"] == "DAILYMED_SPL"
                    detail = labels[d["ndc"]]
                    operations = spl.operations(detail["direct_declarations"] if own else spl.established(detail), f["fei"])
                    self.assertTrue(operations & (spl.API | spl.FDF))
                    self.assertEqual(f["api_mfr"], bool(operations & spl.API))
                else:
                    self.assertIn(pair, pairs[d["ndc"]])


class EnrichmentTests(unittest.TestCase):
    """Version 8 regressions: what each new source must never be read as."""

    UNFLAGGED = ("0143-9128", "0143-9129", "43598-235")
    PARENT_UNCONFIRMED = ("3005719315", "3029511573", "2410271", "3004881451")

    @classmethod
    def setUpClass(cls):
        cls.meta = read("meta")
        cls.rows = read_index()
        cls.drugs = {d["ndc"]: d for d in cls.rows}
        cls.sites = read("factories")
        cls.companies = {c["slug"]: c for c in read("companies")}
        cls.labels = read("spl_evidence")

    # --- EPA ---

    def test_new_epa_flags_skip_address_matches(self):
        for ndc in self.UNFLAGGED:
            d = self.drugs[ndc]
            (site,) = d["factories"]
            self.assertTrue(self.sites[site["fei"]]["epa_violation_flag"], ndc)  # The site's own record keeps its flag.
            self.assertEqual(site["linkage_method"], "ADDRESS_MATCH")
            self.assertFalse(site["epa_violation_flag"], ndc)
            self.assertEqual(d["best_tier"], "undisclosed", ndc)
            self.assertNotIn("has_epa_flag", d["evidence_flags"], ndc)
            self.assertNotEqual(d["evidence_summary"]["regulatory_record"], "compliance_flag", ndc)
        # Baxter's vancomycin names the site by ID, so there the flag does apply.
        for ndc in ("0338-0122", "0338-0124", "0338-3551", "0338-3552", "0338-3580", "0338-3581", "0338-3582", "0338-3583"):
            (site,) = self.drugs[ndc]["factories"]
            self.assertEqual((site["fei"], site["linkage_method"]), ("1416980", "DAILYMED_SPL"))
            self.assertEqual(self.drugs[ndc]["best_tier"], "epa_flagged", ndc)

    def test_reviewed_epa_matches(self):
        reviewed = {k: f for k, f in self.sites.items() if (f["epa_echo"] or {}).get("linkage_method") == "EPA_REVIEWED_ADDRESS_MATCH"}
        self.assertEqual(len(reviewed), 41)
        self.assertEqual(sum(bool(f["epa_echo"]["epa_caveat_note"]) for f in reviewed.values()), 24)
        for f in reviewed.values():
            self.assertEqual(f["epa_violation_flag"], etl.epa_flag(f["epa_echo"]), f["fei"])
        ids = [f["epa_echo"]["registry_id"] for f in self.sites.values() if f["epa_echo"]]
        self.assertEqual(len(ids), len(set(ids)))
        for f in self.sites.values():
            if f["epa_echo"]:
                self.assertIn("epa_caveat_note", f["epa_echo"])
        for fei in ("1411365", "1610287"):  # AbbVie North Chicago and Alcon Fort Worth, both with a caveat.
            self.assertTrue(reviewed[fei]["epa_echo"]["epa_caveat_note"])
        self.assertNotIn("1819171", reviewed_sites.EPA)
        self.assertIsNone(self.sites["1819171"]["epa_echo"])  # Lannett, Seymour.
        self.assertFalse(set(ids) & {"110070297718", "110000402421"})

    def test_reviewed_records_need_the_reviewed_registration(self):
        for table in (reviewed_sites.EPA, reviewed_sites.EPRTR, reviewed_sites.DESTINATIONS):
            for fei, row in table.items():
                self.assertEqual((self.sites[fei]["name"], self.sites[fei]["registered_address"]), (row["fda_name"], row["fda_address"]))
                self.assertIsNone(reviewed_sites.pinned(table, fei, row["fda_name"], "Another address"))
                self.assertIsNone(reviewed_sites.pinned(table, fei, "Another firm", row["fda_address"]))
        self.assertIsNone(reviewed_sites.epa("2523348", "Frontida BioPharm, LLC", None, {}))
        # Reviewed figures stand in only where a registry ID is outside the download by design.
        row = reviewed_sites.EPA["2523348"]
        with patch.object(src, "date_of", return_value="2026-12-25"):
            record = reviewed_sites.epa("2523348", row["fda_name"], row["fda_address"], {})
            self.assertEqual((record["formal_actions_5yr"], record["programs_flagged"], record["rcra_qtrs_in_nc"]), (1, ["RCRA"], None))
            row = reviewed_sites.EPA["1416980"]
            self.assertIsNone(reviewed_sites.epa("1416980", row["fda_name"], row["fda_address"], {}))

    # --- Label text ---

    def test_prose_match_never_carries_a_site_fact(self):
        # 188 at version 8.0.2. Labels change weekly, so these counts are bounded, not fixed.
        links = sum(bool(f.get("prose_match_unconfirmed")) for d in self.rows for f in d["factories"])
        self.assertEqual(self.meta["counts"]["unconfirmed_prose_links"], links)
        self.assertGreater(links, 100)
        for d in self.rows:
            prose = [f for f in d["factories"] if f.get("prose_match_unconfirmed")]
            if not prose:
                continue
            (site,) = d["factories"]  # Used only where nothing else links the product.
            self.assertEqual(
                (site["epa_violation_flag"], site["hotspot_id"], site["tier"], site["bsi_certified"]), (False, None, "undisclosed", False)
            )
            self.assertNotIn("bsi_scope_detail", site)
            self.assertNotIn("source_id", site)
            self.assertEqual(d["best_tier"], "undisclosed")
            self.assertEqual(set(d["evidence_flags"]), {"has_undisclosed"})
            self.assertFalse(d["has_regulatory_order"] or d["hotspot_linked"])
            self.assertEqual(d["evidence_summary"]["company_reporting"], "unresolved")
            self.assertEqual(d["evidence_summary"]["certificate_scope"], "unresolved")
            self.assertEqual(self.labels[d["ndc"]]["prose_site_match"]["fei"], site["fei"])
        offered = {n for d in self.rows for n in d["more_documented_alternatives"]}
        self.assertFalse([n for n in offered if any(f.get("prose_match_unconfirmed") for f in self.drugs[n]["factories"])])
        # Teflaro's label names a plant certified for ceftaroline. Printed text is not enough for a certificate.
        self.assertEqual(self.drugs["0456-2700"]["best_tier"], "undisclosed")

    def test_shown_registration_row(self):
        """The display row supplies the expiry. All active rows supply the FEI's operations."""
        head = ["FEI_NUMBER", "DUNS_NUMBER", "FIRM_NAME", "ADDRESS", "EXPIRATION_DATE", "OPERATIONS"] + [""] * 8

        def row(fei, address, operations, expires="12/31/2027", excluded="N"):
            return [fei, "1", "Firm", address, expires, operations] + [""] * 7 + [excluded]

        plant = row("3002906944", "150 Signet Drive, Toronto", "ANALYSIS; MANUFACTURE")
        laboratory = row("3002906944", "3701 Weston Raod, Toronto", "ANALYSIS", "12/31/2026")
        others = [
            row("0009", "1 Plant St", "MANUFACTURE"),
            row("9", "2 Office St", "ANALYSIS; PACK; LABEL"),
            row("9", "3 Plant St", "API MANUFACTURE; PACK"),
            row("9", "4 Office St", "LABEL"),
            row("9", "5 Closed St", "STERILIZE; MANUFACTURE", excluded="Y"),
        ]

        def read_rows(*rows):
            with TemporaryDirectory() as folder, patch.object(src, "CACHE", Path(folder)):
                with zipfile.ZipFile(Path(folder) / "decrs.zip", "w") as archive:
                    archive.writestr("drls_reg.txt", "\n".join("\t".join(r) for r in [head, *rows]))
                return src.registrations(), src.registration_expirations()

        for rows in ([plant, laboratory], [laboratory, plant]):
            shown, expires = read_rows(*rows, *others)
            self.assertEqual(shown["3002906944"], ("Firm", "150 Signet Drive, Toronto", ["ANALYSIS", "MANUFACTURE"]))
            self.assertEqual(expires["3002906944"], "2027-12-31")
            self.assertEqual(shown["9"], (
                "Firm", "3 Plant St", ["ANALYSIS", "API MANUFACTURE", "LABEL", "MANUFACTURE", "PACK"]
            ))
        self.assertEqual(read_rows(*others[:2])[0]["9"][1], "1 Plant St")
        self.assertEqual(read_rows(*reversed(others))[0]["9"][1], "1 Plant St")
        self.assertEqual(read_rows(others[1], others[3])[0]["9"][1], "4 Office St")
        # Without the plant's row, the site keeps what FDA still lists.
        self.assertEqual(read_rows(laboratory)[0]["3002906944"][1], "3701 Weston Raod, Toronto")
        apotex = self.sites["3002906944"]
        self.assertTrue(apotex["registered_address"].startswith("150 Signet Drive,"))
        self.assertEqual(apotex["registered_operations"], ["ANALYSIS", "MANUFACTURE", "PACK"])

    def test_multi_address_epa_matches_stay_at_the_matched_building(self):
        # ONY has two different registry IDs. Amneal's permit was reviewed for building C only.
        for fei, street, registry in (
            ("1319086", "455 Commerce Dr", "110004508033"),
            ("3008861605", "1045 Centennial Ave Bldg C", "110070225370"),
            # Carlsbad's manufacturing address has its own exact ECHO match.
            ("1000135190", "5923 BALFOUR CT", "110028198439"),
        ):
            site = self.sites[fei]
            self.assertEqual(site["address"], street)
            self.assertEqual(site["epa_echo"]["registry_id"], registry)
            self.assertIn("MANUFACTURE", site["registered_operations"])

    def test_prose_link_to_a_flagged_site(self):
        """The worst case: a flagged, certified, reporting site in a studied region with an order against it."""
        site = {
            "fei": "9", "name": "Plant", "country": "US", "city": "Dover", "region": "Delaware", "company_slug": "teva",
            "tier": "epa_flagged", "epa_violation_flag": True, "hotspot_id": "baddi_himachal", "epa_echo": {"registry_id": "1"},
            "bsi_amr": None, "regulatory_orders": [{}], "registered_address": "1 Main St",
        }
        base = etl.drug_info(
            {
                "product_ndc": "1-1", "generic_name": "Amoxicillin", "labeler_name": "X", "marketing_category": "ANDA",
                "application_number": "ANDA1", "active_ingredients": [{"name": "AMOXICILLIN", "strength": "500 mg/1"}],
                "finished": True, "route": ["ORAL"], "dosage_form": "CAPSULE",
            },
            {}, {},
        )

        def build(method):
            row = {"api_mfr": "FALSE", "linkage_method": method, "via_source_ndc": None}
            products = {"1-1": dict(base, _sets=set())}
            index, _, _ = etl.search(products, {"1-1": {"9": row}}, {"9": site}, {}, date(2026, 12, 26))
            return index[0]

        d = build("SPL_PROSE_UNIQUE_FEI")
        self.assertNotEqual(d["best_tier"], "epa_flagged")
        self.assertEqual(d["evidence_flags"], {"has_undisclosed": True})
        self.assertFalse(d["has_regulatory_order"] or d["hotspot_linked"])
        self.assertTrue(d["factories"][0]["prose_match_unconfirmed"])
        self.assertIsNone(equivalence.qualifies(d))
        # Even a tier wrongly written on the link cannot make the product an option.
        forged = {"factories": [{"fei": "9", "tier": "company_disclosed", "prose_match_unconfirmed": True}]}
        self.assertIsNone(equivalence.qualifies(forged))
        # The same site linked by ID does carry its flag.
        d = build("SPL_DUNS_FEI")
        self.assertEqual(d["best_tier"], "epa_flagged")
        self.assertTrue(d["has_regulatory_order"] and d["hotspot_linked"])

    def test_prose_rules(self):
        def match(text, *others, role="manufactured_by"):
            found = prose_sites.match({"text": text, "role": role}, [text, *others])
            return found and found["fei"]

        ghaziabad = "Manufactured by: Unichem Laboratories Ltd., Ghaziabad 201 003, India"
        self.assertEqual(match(ghaziabad), "3004082076")
        self.assertIsNone(match(ghaziabad, role="distributed_by"))
        self.assertIsNone(match(ghaziabad, "Manufactured by: Unichem Laboratories Ltd., Pilerne, Goa, India"))
        self.assertIsNone(match("Manufactured by: Unichem Laboratories Ltd., Ghaziabad and Pilerne, Goa"))
        for text in ("Manufactured by: Sandoz GmbH, Austria", "Manufactured by: ACS Dobfar S.p.A., Tribiano, Italy", "Manufactured by: Gland Pharma Limited, India"):
            self.assertIsNone(match(text), text)
        # A company-wide address, and a label naming both Qilu plants.
        self.assertIsNone(match("Manufactured by: Apotex Inc., Toronto, Ontario, Canada M9L 1T9"))
        antibiotics = "Manufactured by: QILU Antibiotics Pharmaceutical Co., Ltd., Jinan, 250105, China"
        self.assertEqual(match(antibiotics), "3009831352")
        self.assertIsNone(match(antibiotics, "Manufactured by: Qilu Pharmaceutical Co., Ltd., High Tech Zone, Jinan, 250101, China"))
        for ndc in ("60505-4946", "60505-4947", "60505-6124", "60505-6125", "60505-4833", "60687-969"):
            self.assertEqual(self.drugs[ndc]["site_link_status"], "unlinked_fda_listed", ndc)
            self.assertNotIn("prose_site_match", self.labels[ndc])
        self.assertIsNone(prose_sites.match(None, []))
        for _, fei, basis, level in prose_sites.RULES:
            self.assertRegex(fei, r"^[1-9]\d+$")
            self.assertTrue(basis and level.startswith("firm+"))

    # --- Source labels ---

    def test_source_chains(self):
        counts = Counter(f["linkage_method"] for d in self.rows for f in d["factories"])
        self.assertEqual(self.meta["counts"]["source_label_links_2hop"], counts["DAILYMED_SPL_SOURCE_2HOP"])
        self.assertGreater(counts["DAILYMED_SPL_SOURCE_2HOP"], 5)
        for d in self.rows:
            if any(f["linkage_method"] == "DAILYMED_SPL_SOURCE_2HOP" for f in d["factories"]):
                detail = self.labels[d["ndc"]]
                self.assertEqual(len(detail["source_chain"]), 2)
                self.assertEqual(detail["source_chain"][-1], detail["source_ndc"])
        for ndc in ("71872-7367", "0409-7336", "61919-606", "85766-188"):  # A step with several labels stays ambiguous.
            self.assertFalse([f for f in self.drugs[ndc]["factories"] if f["linkage_method"].startswith("DAILYMED")], ndc)

    def test_trace_needs_one_identical_product_at_each_hop(self):
        identity = {"application": "ANDA1", "ingredients": [("U", ("500", "mg", "1", "1"))], "routes": ["C1"], "form": "TABLET"}

        def label(source=None, code=None, **changes):
            return {
                "set_id": "s", "identity": dict(identity, **changes), "sources": [source] if source else [],
                "declarations": [{"fei": "9", "operation_codes": [code]}] if code else [], "prose": None, "makers": [],
            }

        maker = label(code="C43360")
        chain, end = spl.trace("a", [label("b")], {"b": [maker]})
        self.assertEqual((chain, end), (["b"], maker))
        self.assertEqual(spl.trace("a", [label("b", "C73606")], {"b": [label("c")], "c": [maker]})[0], ["b", "c"])
        same_amount = label(code="C43360", ingredients=[("U", ("500.0", "MG", "1", "1"))])
        self.assertTrue(spl.trace("a", [label("b")], {"b": [same_amount]}))
        for name, labels in {
            "three hops": {"b": [label("c")], "c": [label("d")], "d": [maker]},
            "two labels": {"b": [maker, maker]},
            "no label": {},
            "loop": {"b": [label("a")], "a": [label("b")]},
            "strength": {"b": [label(code="C43360", ingredients=[("U", ("250", "mg", "1", "1"))])]},
            "application": {"b": [label(code="C43360", application="ANDA2")]},
            "no application": {"b": [label(code="C43360", application=None)]},
            "route": {"b": [label(code="C43360", routes=["C2"])]},
            "form": {"b": [label(code="C43360", form="CAPSULE")]},
        }.items():
            self.assertIsNone(spl.trace("a", [label("b")], labels), name)
        self.assertIsNone(spl.trace("a", [maker], {}))
        fields = spl.recovered("a", [label("b")], {"b": [maker]})
        self.assertEqual((fields["source_ndc"], fields["repack_operation_declared"]), ("b", False))

    # --- Application leads ---

    def test_application_leads_stay_apart(self):
        leads = {d["ndc"]: d for d in self.rows if d["anda_leads"]}
        counts = self.meta["counts"]
        self.assertEqual(len(leads), counts["unlinked_with_application_lead"])
        self.assertGreater(len(leads), 40)  # 88 at release.
        self.assertEqual(counts["unlinked_antibiotics"], counts["unlinked_with_application_lead"] + counts["unlinked_without_lead"])
        self.assertTrue(any(d["anda_leads"]["multi_site"] for d in leads.values()))
        for ndc, d in leads.items():
            lead = d["anda_leads"]
            self.assertEqual((d["factories"], d["site_link_status"], d["best_tier"]), ([], "unlinked_fda_listed", "undisclosed"), ndc)
            self.assertFalse(set(d["evidence_flags"]) - {"has_undisclosed"})
            self.assertEqual(lead["application_number"], d["anda"] or d["nda"])
            self.assertEqual(lead["evidence_method"], "ANDA_HOLDER_SPL")
            self.assertTrue(lead["note"].startswith(etl.LEAD_NOTE))
            self.assertEqual("more than one" in lead["note"], lead["multi_site"])
            self.assertTrue(lead["feis"] and lead["donor_ndcs"])
            self.assertNotIn(ndc, lead["donor_ndcs"])
        offered = {n for d in self.rows for n in d["more_documented_alternatives"]}
        self.assertFalse(offered & leads.keys())
        # The label names a country none of the lead's sites is in.
        for ndc in ("25021-114", "44567-146", "44567-401", "44567-145", "44567-400", "72572-029"):
            self.assertIsNone(self.drugs[ndc]["anda_leads"], ndc)

    # --- Companies ---

    def test_parent_disclosure_is_not_inherited(self):
        flagged = {k for k, f in self.sites.items() if f.get("parent_disclosure_unconfirmed")}
        # Auro Peptides has no antibiotic here, and is held back for the same reason.
        self.assertEqual(flagged, {*self.PARENT_UNCONFIRMED, "3010923869"})
        for fei in flagged:
            f = self.sites[fei]
            self.assertIn(f["company_slug"], ref.QUANTIFIED)
            self.assertTrue(f["ownership_source"]["source_url"].startswith("https://"))
            self.assertNotEqual(f["tier"], "company_disclosed")
        offered = {n for d in self.rows for n in d["more_documented_alternatives"]}
        products = [d for d in self.rows if any(f["fei"] in flagged for f in d["factories"])]
        self.assertTrue(products)
        for d in products:
            for f in d["factories"]:
                if f["fei"] in flagged:
                    self.assertEqual(f["tier"], "undisclosed", d["ndc"])
            if all(f["fei"] in flagged for f in d["factories"]):
                self.assertNotIn("has_company_disclosed", d["evidence_flags"])
                self.assertEqual(
                    d["evidence_summary"]["company_reporting"],
                    "unresolved" if d["is_antibiotic"] else "not_applicable",
                )
            self.assertNotIn(d["ndc"], offered)
        self.assertFalse(ref.labeler_reports("Fougera Pharmaceuticals Inc."))
        self.assertTrue(ref.labeler_reports("Sandoz Inc"))

    def test_subsidiaries_and_exclusions(self):
        for fei, slug in {
            "3004132058": "sun-pharma", "3002808384": "sun-pharma", "3002806294": "sun-pharma", "3002808385": "sun-pharma",
            "3005719315": "teva", "3029511573": "aurobindo", "1876582": "pfizer", "2410271": "sandoz", "1628114": "viatris",
            "3002806766": "pfizer", "3004881451": "cipla", "3002320821": "hikma", "2627511": "fresenius-kabi",
            "3002806388": "viatris", "3003382089": "viatris", "1524067": "pfizer", "1222181": "pfizer", "2410662": "pfizer",
            "3010923869": "aurobindo",
        }.items():
            self.assertEqual(self.sites[fei]["company_slug"], slug, fei)
        for fei in ("3008127341", "3019967180", "3005587283", "3007869619", "3002807910", "3002808102", "3003726937"):
            self.assertIsNone(self.sites[fei]["company_slug"], fei)

    def test_company_directory(self):
        self.assertEqual(len(self.companies), 44)
        added = {k: c for k, c in self.companies.items() if not c["amr_benchmark_2026_assessed"]}
        self.assertEqual(set(added), set(company_reports.REPORTS))
        self.assertEqual(len(added), 30)
        self.assertEqual(Counter(c["reporting_channel"] for c in added.values()), {"general_esg_only": 23, "none_found": 7})
        self.assertFalse(set(added) & ref.QUANTIFIED)
        for slug, c in added.items():
            self.assertIs(c["public_quantitative_reporting"], False, slug)
            self.assertEqual(c["amr_benchmark_disclosure"], "not_assessed")
            self.assertIsNone(c["amr_benchmark_url"])
            self.assertEqual(c["report_url"] is None, c["reporting_channel"] == "none_found", slug)
            self.assertNotRegex(json.dumps(c), r"(?i)paraphrase|hunter|auditor|factories\.json|no deviations")
            self.assertTrue(c["public_disclosure_note"])
        for slug in ("alembic", "mitim-recipharm"):
            self.assertEqual(added[slug]["reporting_channel"], "general_esg_only")
        self.assertEqual(added["micro-labs"]["reporting_channel"], "none_found")
        self.assertIn("3004956904", added["alembic"]["facility_coverage_note"])
        self.assertIn("8 July 2026", added["jb-chemicals"]["public_disclosure_note"])
        self.assertIsNone(self.sites["3007869619"]["company_slug"])  # Zydus Hospira Oncology.
        # General reporting alone never raises a site or a product.
        for f in self.sites.values():
            if f["company_slug"] in added:
                self.assertNotEqual(f["tier"], "company_disclosed")

    # --- Certificates, the EU archive and wastewater routing ---

    def test_reviewed_bsi_additions(self):
        (tygacil,) = self.sites["3002806766"]["bsi_amr"]["certificates"]
        self.assertEqual((tygacil["number"], tygacil["valid_until"]), ("KM 819619", "2027-12-17"))
        zavicefta = self.sites["3002807084"]["bsi_amr"]["certificates"][-1]
        self.assertEqual(zavicefta["number"], "KM 801377")
        self.assertIn("Tribiano", zavicefta["address_ambiguity_note"])
        self.assertIsNone(self.sites["3002807084"]["bsi_amr"]["address_ambiguity_note"])  # The other nine are unaffected.
        tribiano = {f"KM {n}" for n in (801376, 835472, 835473, 835474, 835475, 835476, 835477, 835478)}
        elsewhere = {f"KM {n}" for n in (*range(835459, 835464), 835466, 835467, 835469)}
        published = {c["number"] for f in self.sites.values() if f["bsi_amr"] for c in f["bsi_amr"]["certificates"]}
        self.assertFalse(published & (tribiano | elsewhere))
        self.assertIsNone(self.sites["3002806297"]["bsi_amr"])

    def test_eprtr_archive(self):
        sites = {k: f for k, f in self.sites.items() if "eprtr_archive" in f}
        self.assertEqual(len(sites), 14)
        self.assertFalse(
            sites.keys() & {"3002807852", "3008058822", "3002807208", "3003747614", "3002806675", "3003677892", "1000330416", "3002037047"}
        )
        for f in sites.values():
            a = f["eprtr_archive"]
            self.assertIs(a["antibiotic_apis_reported"], False)
            self.assertEqual(a["caveat"], reviewed_sites.EPRTR_CAVEAT)
            self.assertIn("historical", a["source"])
            self.assertLessEqual(a["latest_reporting_year"], 2019)
            for entry in a["water_releases"] + a["wastewater_transfers"]:
                self.assertTrue(entry["pollutant"] and a["first_reporting_year"] <= entry["year"] <= a["latest_reporting_year"])
            self.assertNotIn("E-PRTR", json.dumps(f["evidence"]))  # It is no evidence for a tier.

    def test_wastewater_destinations(self):
        found = {k: f["wastewater_destination"] for k, f in self.sites.items() if "wastewater_destination" in f}
        self.assertEqual(set(found) - set(reviewed_sites.DESTINATIONS), {k for k, f in self.sites.items() if "regulatory_orders" in f})
        self.assertEqual(set(reviewed_sites.DESTINATIONS), {"3005430968", "3003802432", "3009831352", "2000021110"})
        self.assertNotIn("3007938603", found)  # Zydus Ahmedabad: inferred from its location only.
        for fei in reviewed_sites.DESTINATIONS:
            self.assertIn("not what the wastewater contains", found[fei]["source_note"])
            self.assertTrue(found[fei]["source_url"] and found[fei]["match_basis"])
        for f in self.sites.values():
            for order in f.get("regulatory_orders", ()):
                self.assertEqual(order["last_checked"], "2026-12-26")
                self.assertIn("final hearing 19 August 2026", order["status"])


if __name__ == "__main__":
    unittest.main()
