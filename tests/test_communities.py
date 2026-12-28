"""communities.json: the reviewed layer beside HOTSPOTS. Offline."""

import copy
import hashlib
import json
import unittest
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from pipeline import build_data as etl
from pipeline import communities, datapackage
from pipeline import reference_data as ref
from pipeline import sources as src

PNEC_FIELDS = {"who_pnec_res_ng_l", "who_pnec_eco_ng_l", "amria_pnec_mic_ng_l", "amria_pnec_env_ng_l"}
NON_ANTIBIOTICS = {"Paracetamol", "Caffeine", "Metformin", "Fexofenadine", "Metaxalone", "Fluconazole", "Naproxen"}
STATES = {
    "us_nj": "New Jersey",
    "us_ny": "New York",
    "us_pa": "Pennsylvania",
    "us_oh": "Ohio",
    "us_il": "Illinois",
    "us_ca": "California",
    "us_nc": "North Carolina",
}
KIND_COUNTS = {
    "manufacturing_watershed": 3,
    "manufacturing_effluent": 2,
    "mixed_watershed": 9,
    "regulatory_cleanup": 3,
    "mixed_river_burden": 8,
    "regulatory_records": 7,
}


def read(name):
    return json.loads((etl.OUT / (name + ".json")).read_bytes())


def cache_matches(meta):
    """Whether the local inputs are the ones the published files were built from."""
    hashes = {s["id"]: s.get("sha256") for s in meta["sources"]}
    return all(
        (src.CACHE / file).exists()
        and hashlib.sha256((src.CACHE / file).read_bytes()).hexdigest() == hashes.get(row[0])
        for file, row in src.FILES.items()
    )


class CommunityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = read("communities")
        cls.by_id = {c["id"]: c for c in cls.rows}
        cls.sites = read("factories")
        cls.meta = read("meta")
        cls.papers = [(c, s) for c in cls.rows for s in c["studies"]]

    def of_kind(self, kind):
        return [c for c in self.rows if c["evidence_kind"] == kind]

    def test_records_and_ids(self):
        self.assertEqual(set(ref.HOTSPOTS), {"patancheru_bollaram", "baddi_himachal", "pearl_river_delta"})
        self.assertEqual({k: len(self.of_kind(k)) for k in communities.EVIDENCE_KINDS}, KIND_COUNTS)
        ids = [c["id"] for c in self.rows]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertFalse(set(ids) & (set(ref.HOTSPOTS) | set(communities.HOTSPOT_ANCHORS)))
        self.assertFalse(set(ref.HOTSPOTS) & set(communities.HOTSPOT_ANCHORS))
        self.assertEqual({h["id"] for h in read("hotspots")}, set(ref.HOTSPOTS))

    def test_factories_exist_in_the_same_country(self):
        for c in self.rows:
            self.assertEqual(len(c["feis"]), len(set(c["feis"])), c["id"])
            self.assertEqual(c["factory_count"], len(c["feis"]), c["id"])
            for fei in c["feis"]:
                self.assertEqual(self.sites[fei]["country"], c["country"], (c["id"], fei))
        for c in self.of_kind("regulatory_records"):
            for fei in c["feis"]:
                self.assertNotIn("puerto rico", (self.sites[fei]["region"] or "").lower())
        for c in self.of_kind("regulatory_cleanup"):
            for fei in c["feis"]:
                self.assertEqual(self.sites[fei]["region"], "Puerto Rico")

    def test_unlinked_records(self):
        rows = [self.by_id["us_pharma_wwtps"], *self.of_kind("mixed_river_burden")]
        self.assertEqual(len(rows), 9)
        for c in rows:
            self.assertEqual(c["feis"], [])
            self.assertEqual((c["factory_count"], c["ndc_count"], c["antibiotic_ndc_count"]), (0, 0, 0))

    def test_measurements_name_a_drug_and_a_matrix(self):
        measured = [(c, s) for c, s in self.papers if s["measured_ng_l"] is not None]
        self.assertGreater(len(measured), 15)
        for c, s in measured:
            self.assertNotIsInstance(s["measured_ng_l"], bool)
            self.assertGreater(s["measured_ng_l"], 0)
            self.assertTrue(s["measured_api"] and s["matrix"], c["id"])
            self.assertNotIn("sediment", s["matrix"].lower())
            self.assertNotIn("total", s["measured_api"].lower())

    def test_targets_only_for_measured_antibiotics(self):
        compared = 0
        for c, s in self.papers:
            present = PNEC_FIELDS & s.keys()
            api = s["measured_api"]
            allowed = (
                api
                and api not in NON_ANTIBIOTICS
                and s["measured_ng_l"] is not None
                and "sediment" not in (s["matrix"] or "").lower()
                and (api.lower() in ref.WHO_PNEC or api.lower() in ref.PNEC)
            )
            self.assertEqual(present, PNEC_FIELDS if allowed else set(), (c["id"], s["citation"]))
            if allowed:
                compared += 1
                who, amria = ref.WHO_PNEC.get(api.lower(), (None, None)), ref.PNEC.get(api.lower(), (None, None))
                self.assertEqual((s["who_pnec_res_ng_l"], s["who_pnec_eco_ng_l"]), tuple(who[:2]))
                self.assertEqual((s["amria_pnec_env_ng_l"], s["amria_pnec_mic_ng_l"]), tuple(amria[:2]))
        self.assertEqual(compared, 10)
        sediment = [s for s in self.by_id["sava_zapresic"]["studies"] if s["matrix"] == "River sediment"]
        self.assertEqual([s["measured_ng_l"] for s in sediment], [None])
        self.assertIn("23,685 µg/kg", sediment[0]["finding"])
        self.assertNotIn("sulfadimidine", json.dumps(self.rows).lower())

    def test_study_provenance(self):
        for c, s in self.papers:
            self.assertRegex(s["url"], r"^https://[^\s]+$")
            self.assertTrue(s["citation"] and s["finding"])
            self.assertIn(s["basis_reviewed"], {"full_text", "abstract"})
            self.assertTrue(s["sampling_year"] is None or (isinstance(s["sampling_year"], str) and s["sampling_year"]))
            self.assertNotIn("source_id", s)
            if "pubmed" in s["url"]:
                self.assertTrue(s["url"].endswith("/" + s["pmid"] + "/"), s["url"])
            if "/articles/PMC" in s["url"]:
                self.assertTrue(s["url"].endswith("/" + s["pmcid"] + "/"), s["url"])
        ids = [s["id"] for s in self.meta["sources"]]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertLessEqual({s["id"] for s in communities.sources()}, set(ids))

    def test_summaries_state_their_limits(self):
        for c in self.of_kind("mixed_river_burden"):
            self.assertIn("not linked to any factory in this dataset", c["summary"])
            self.assertIsInstance(c["wilkinson_rank"], int)
            self.assertLessEqual(c["cumulative_mean_ng_l"], c["cumulative_max_ng_l"])
            for s in c["studies"]:
                self.assertLessEqual(s["measured_ng_l"], c["cumulative_max_ng_l"])
        for c in self.of_kind("regulatory_cleanup"):
            text = c["summary"].lower()
            self.assertIn("solvent", text)
            if c["id"] in ("pr_caguas", "pr_barceloneta_karst"):
                self.assertTrue("predat" in text or "earlier owners" in text, c["id"])
        # Janssen has run the Gurabo plant since it opened, so no earlier operator may be blamed.
        gurabo = self.by_id["pr_gurabo"]["summary"].lower()
        self.assertNotIn("predat", gurabo)
        self.assertNotIn("earlier owners", gurabo)
        for kind in ("manufacturing_watershed", "manufacturing_effluent", "mixed_watershed"):
            for c in self.of_kind(kind):
                limit = "cannot be attributed to one listed factory" if c["feis"] else communities.UNLINKED
                self.assertIn(limit, c["summary"], c["id"])
        for c in self.of_kind("regulatory_records"):
            self.assertEqual((c["studies"], c["key_contaminants"]), ([], []))
            self.assertIn("not proof of harm to neighbors", c["summary"])
            self.assertIn("do not measure drug residues in water", c["summary"])

    def test_coordinates_say_what_they_mark(self):
        for c in self.rows:
            self.assertEqual(c["lat"] is None, c["lng"] is None, c["id"])
            if c["lat"] is None:
                self.assertIsNone(c["coord_basis"])
            else:
                self.assertTrue(c["coord_basis"].strip())
                self.assertTrue(-90 <= c["lat"] <= 90 and -180 <= c["lng"] <= 180)

    def test_state_records_follow_factories(self):
        states = self.of_kind("regulatory_records")
        self.assertEqual({c["id"]: c["region"] for c in states}, STATES)
        for c in states:
            sites = [f for f in self.sites.values() if f["country"] == "US" and f["region"] == c["region"]]
            self.assertTrue(sites)
            self.assertEqual(set(c["feis"]), {f["fei"] for f in sites})
            self.assertEqual(c["epa_echo_count"], sum(bool(f["epa_echo"]) for f in sites))
            self.assertEqual(c["epa_flagged_count"], sum(f["epa_violation_flag"] for f in sites))
            self.assertEqual(c["tri_2025_count"], sum(bool(f.get("tri_2025")) for f in sites))

    def test_published_antibiotic_unions(self):
        """Every antibiotic is in the search index, so its distinct count can be recomputed from published files."""
        linked = {}
        for d in read("search_index"):
            for s in d["factories"] if d["is_antibiotic"] else ():
                if not s.get("unconfirmed_address_match") and not s.get("prose_match_unconfirmed"):
                    linked.setdefault(s["fei"], set()).add(d["ndc"])
        for c in self.rows:
            union = set().union(*(linked.get(fei, set()) for fei in c["feis"]))
            self.assertEqual(c["antibiotic_ndc_count"], len(union), c["id"])
            self.assertLessEqual(c["ndc_count"], sum(self.sites[fei]["ndc_count"] for fei in c["feis"]))

    def test_shared_products_count_once(self):
        verified = {fei: {"shared", "own-" + fei} for fei in self.sites}
        built = communities.build(self.sites, verified, {"shared"})
        for c in built:
            sites = len(c["feis"])
            self.assertEqual(c["ndc_count"], sites + 1 if sites else 0, c["id"])
            self.assertEqual(c["antibiotic_ndc_count"], int(bool(sites)), c["id"])

    def test_missing_or_foreign_factory_stops_the_build(self):
        sites = {k: v for k, v in self.sites.items() if k != "3002837900"}
        with self.assertRaisesRegex(ValueError, "3002837900"):
            communities.build(sites, {}, set())
        sites = copy.deepcopy(self.sites)
        sites["3002837900"]["country"] = "SI"
        with self.assertRaisesRegex(ValueError, "3002837900"):
            communities.build(sites, {}, set())

    def test_meta_and_datapackage(self):
        counts = self.meta["counts"]
        self.assertEqual(counts["communities_count"], 32)
        self.assertEqual(counts["communities_with_factories"], sum(bool(c["feis"]) for c in self.rows))
        feis = {fei for c in self.rows if c["evidence_kind"] != "regulatory_records" for fei in c["feis"]}
        self.assertEqual(counts["community_linked_factories"], len(feis))
        self.assertIn("CC BY 4.0", self.meta["data_licensing"]["wilkinson_2022"])
        package = json.loads((etl.OUT / datapackage.FILENAME).read_bytes())
        resources = {r["path"]: r for r in package["resources"]}
        self.assertEqual(resources["communities.json"]["record_count"], 32)
        self.assertIn(datapackage.WILKINSON, resources["communities.json"]["licenses"])
        cited = {s["path"] for s in resources["communities.json"]["sources"]}
        self.assertLessEqual({s["url"] for s in communities.sources()}, cited)
        # Papers behind the community layer are not sources of the three frozen regions.
        self.assertFalse(
            {s["url"] for s in communities.sources()} & {s["path"] for s in resources["hotspots.json"]["sources"]}
        )


class RebuildTests(unittest.TestCase):
    """Run the real build into a temporary folder, from the inputs behind the published files."""

    def setUp(self):
        self.meta = read("meta")
        if not cache_matches(self.meta):
            self.skipTest("Needs the cached inputs of the published build")

    def rebuild(self, folder, fda_only):
        with (
            patch.object(src, "urlopen", side_effect=AssertionError("unexpected network")),
            patch.object(communities, "build", wraps=communities.build) as build,
            patch("builtins.print"),
        ):
            etl.build(
                fda_only=fda_only, out=Path(folder), spl_seconds=0,
                build_date=date.fromisoformat(self.meta["generated_at"][:10]),
            )
        return build

    def test_full_build_counts_exact_unions(self):
        with TemporaryDirectory() as folder:
            build = self.rebuild(folder, False)
            rows = json.loads((Path(folder) / "communities.json").read_bytes())
            for name in ("communities", "hotspots", "factories"):
                self.assertEqual((Path(folder) / f"{name}.json").read_bytes(), (etl.OUT / f"{name}.json").read_bytes())
        (_, verified, ab), _ = build.call_args
        overlap = 0
        for c in rows:
            union = {n for fei in c["feis"] for n in verified.get(fei, ())}
            self.assertEqual((c["ndc_count"], c["antibiotic_ndc_count"]), (len(union), len(union & ab)), c["id"])
            overlap += len(union) < sum(len(verified.get(fei, ())) for fei in c["feis"])
        # Some places do share products between sites, so a sum would be visibly wrong.
        self.assertGreater(overlap, 0)

    def test_government_build_has_no_communities(self):
        with TemporaryDirectory() as folder:
            self.rebuild(folder, True).assert_not_called()
            self.assertEqual(json.loads((Path(folder) / "communities.json").read_bytes()), [])
            meta = json.loads((Path(folder) / "meta.json").read_bytes())
        self.assertEqual(meta["counts"]["communities_count"], 0)
        self.assertFalse({s["id"] for s in communities.sources()} & {s["id"] for s in meta["sources"]})


if __name__ == "__main__":
    unittest.main()
