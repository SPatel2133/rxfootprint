"""Offline snapshot, build contract and geocoding guardrails."""

import math
import re
import unittest
from collections import Counter
from unittest.mock import patch

from pipeline import geocode as geo


class FactoryCoordinates(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.factories = geo.read(geo.DATA / "factories.json")
        cls.snapshot = geo.read(geo.SNAPSHOT)
        cls.summary = geo.read(geo.DATA / "meta.json")["geo_summary"]
        cls.markers = {h["id"]: geo.point(h) for h in geo.read(geo.DATA / "hotspots.json")}

    def test_offline_join_and_totals(self):
        self.assertEqual(set(self.snapshot), set(self.factories))
        rows = {i: dict(f) for i, f in self.factories.items()}
        with patch("urllib.request.urlopen", side_effect=AssertionError("network")):
            self.assertEqual(geo.summarize(rows, self.snapshot), self.summary)
        self.assertEqual(rows, self.factories)
        self.assertEqual(len(rows), 995)
        self.assertEqual(self.summary["total_factories"], len(rows))
        self.assertEqual(self.summary["stale_count"], 0)
        self.assertEqual(self.summary["mapped_count"] + self.summary["unlocated_count"], len(rows))
        self.assertEqual(self.summary["by_precision"], Counter(f["geo_precision"] for f in rows.values()))
        self.assertEqual(
            self.summary["by_source"], Counter(f["geo_source"] for f in rows.values() if f["geo_source"])
        )
        self.assertEqual(sum(self.summary["by_source"].values()), self.summary["mapped_count"])
        self.assertEqual(self.summary["by_precision"]["unlocated"], self.summary["unlocated_count"])
        self.assertEqual(sum(not f["registration_active"] for f in rows.values()), 46)
        self.assertEqual(self.summary["by_source"]["epa_echo"], 121)
        self.assertEqual(self.summary["by_source"]["eea_eprtr"], 14)
        index = (geo.DATA / "search_index.json").read_bytes()
        for k in geo.EMPTY:
            self.assertNotIn(b'"' + k.encode() + b'":', index)

    def test_coordinate_contract_and_land_intervals(self):
        pr = []
        for i, f in self.factories.items():
            r = self.snapshot[i]
            self.assertEqual(r["address_sha256"], geo.fingerprint(f), i)
            self.assertTrue(r["review_note"] and r["retrieved_at"])
            if f["region"] == "Puerto Rico":
                pr.append(f)
            if not f["registration_active"] or f["geo_precision"] == "unlocated":
                self.assertEqual({k: f[k] for k in geo.EMPTY}, geo.EMPTY)
                self.assertEqual({k: r[k] for k in geo.EMPTY}, geo.EMPTY)
                self.assertIsNone(r["locality_level"])
                continue
            self.assertTrue(r["query"] and r["source_id"])
            self.assertIn(r["locality_level"], geo.LEVELS[f["geo_source"]])
            self.assertEqual(f["geo_precision"], geo.precision(r["locality_level"]))
            for value, limit in zip(geo.point(f), (90, 180)):
                self.assertIsInstance(value, float)
                self.assertTrue(math.isfinite(value) and abs(value) <= limit, i)
            self.assertTrue(geo.in_bounds(f, r), i)
            self.assertNotIn(geo.point(f), self.markers.values())
            self.assertEqual(r["land_interval"][0], geo.jurisdiction(f))
        self.assertEqual(len(pr), 10)
        for f in pr:
            self.assertEqual(geo.jurisdiction(f), "US-PR")
            if f["lat"] is not None:
                self.assertTrue(17.8 < f["lat"] < 18.6 and -67.4 < f["lng"] < -65.1)

    def test_reviewed_sites(self):
        basins = Counter()
        for i, f in self.factories.items():
            if f["hotspot_id"] or f["bsi_amr"] or f.get("regulatory_orders"):
                if i == "3003708554":
                    self.assertTrue(self.snapshot[i]["review_hold"])
                    self.assertIsNone(f["lat"])
                else:
                    self.assertIn(f["geo_source"], {"reviewed_site", "eea_eprtr", "epa_echo"})
            if f["hotspot_id"]:
                basins[f["hotspot_id"]] += 1
                km = geo.distance(geo.point(f), self.markers[f["hotspot_id"]])
                self.assertEqual(km > 25, bool(self.snapshot[i].get("basin_exception")), i)
                if km > 25:
                    self.assertEqual(f["hotspot_id"], "pearl_river_delta")
                    self.assertIn(f["city"], self.snapshot[i]["basin_exception"])
        self.assertEqual(basins, {"patancheru_bollaram": 10, "baddi_himachal": 9, "pearl_river_delta": 7})
        self.assertAlmostEqual(self.factories["3012932394"]["lat"], 17.54, delta=0.02)
        self.assertIn("49002", self.snapshot["1810189"]["review_note"])
        for a in geo.read(geo.ROOT / "eprtr_archive.json"):
            site = self.factories[a["fei"]]
            self.assertEqual((site["name"], site["registered_address"]), (a["fda_name"], a["fda_address"]))
            self.assertEqual(geo.point(site), tuple(round(x, 6) for x in geo.point(a)))
            self.assertEqual(self.snapshot[a["fei"]]["source_id"], a["facility_id"])

    def test_stale_address_and_invalid_geometry(self):
        site = self.factories["1810189"]
        for key in ("name", "registered_address", "country"):
            changed = {**site, key: site[key] + " "}
            summary = geo.summarize({site["fei"]: changed}, self.snapshot)
            self.assertEqual(summary["stale_count"], 1)
            self.assertEqual({k: changed[k] for k in geo.EMPTY}, geo.EMPTY)
        for lat, lng in ((float("nan"), -85.0), (42.2111, float("inf")), (42.2111, -66.0), (18.2, -66.0)):
            bad = {**self.snapshot[site["fei"]], "lat": lat, "lng": lng}
            self.assertEqual(geo.lookup(site, {site["fei"]: bad}), (geo.EMPTY, True))
        self.assertEqual(
            geo.lookup({**site, "registration_active": False}, self.snapshot), (geo.EMPTY, False)
        )

    def test_government_filter(self):
        rows = {i: dict(f) for i, f in self.factories.items()}
        summary = geo.summarize(rows, self.snapshot, True)
        self.assertEqual(set(summary["by_source"]), {"epa_echo", "us_census"})
        for i, f in rows.items():
            source = self.factories[i]["geo_source"]
            if source in {"epa_echo", "us_census"}:
                self.assertEqual(f, self.factories[i])
            else:
                self.assertEqual({k: f[k] for k in geo.EMPTY}, geo.EMPTY)

    def test_audit(self):
        controls = geo.read(geo.ROOT / "geocode_audit.json")
        self.assertEqual(len(controls), 60)
        self.assertGreaterEqual(sum(self.factories[i]["country"] == "IN" for i in controls), 25)
        self.assertEqual({self.factories[i]["geo_source"] for i in controls}, set(geo.LEVELS))
        stats = self.summary["method_error_km"]
        self.assertEqual(set(stats), {"postal", "city", "street", "facility_reported"})
        self.assertEqual(sum(r["n"] for r in stats.values()), 60)
        for r in stats.values():
            self.assertTrue(0 < r["median"] <= r["p90"] < 25)

    def test_resolution_guardrails(self):
        f = self.factories["3014211046"]
        cities = {("CN", "taizhou"): [("1", "jiangsu", (32.49, 119.9)), ("2", "zhejiang", (28.66, 121.43))]}
        self.assertEqual(geo.resolve(f, cities, {})["source_id"], "1")
        self.assertIsNone(geo.resolve({**f, "region": None}, cities, {})["lat"])
        postal = {("CN", geo.postal_code(f)): [("jiangsu", (28.66, 121.43))]}
        self.assertIsNone(geo.resolve(f, cities, postal)["lat"])
        self.assertIsNone(geo.cluster([(1.0, 1.0), (1.0, 2.0)]))
        self.assertFalse(geo.locality(self.factories["3012932394"]))
        self.assertEqual(geo.locality(self.factories["3002808497"]), "dunlaoghaire")
        self.assertEqual(geo.us_row(self.factories["2027189"])[1], "9272 Jeronimo Road")
        self.assertIn("NE", geo.us_row(self.factories["1011574"])[1])

    def test_district_town_cannot_veto_a_corroborated_pin(self):
        f = self.factories["3008565058"]
        self.assertEqual((f["city"], geo.postal_code(f), f["geo_source"]), ("Dhar", "454775", "geonames_postal"))
        point, town = (22.602, 75.6965), (22.6, 75.3)
        ring = [(75.6, 22.5), (75.8, 22.5), (75.8, 22.7), (75.6, 22.7), (75.6, 22.5)]
        cities = {("IN", "dhar"): [("1", "madhyapradesh", town)]}
        postal = {("IN", "454775"): [("madhyapradesh", point)]}
        pins = {"454775": [(-90, 90, [ring])]}
        self.assertEqual(geo.point(geo.resolve(f, cities, postal, pins)), point)
        # Without that PIN polygon the town still wins the argument and nothing is published.
        for areas in (None, {}, {"454774": pins["454775"]}):
            self.assertIn("disagree", geo.resolve(f, cities, postal, areas)["review_note"])
        # The exception is for India's PIN evidence only.
        abroad = {**f, "country": "TR", "registered_address": "Plot 2, Dhar, 454775, Turkey (TUR)"}
        rows = geo.resolve(abroad, {("TR", "dhar"): [("1", None, town)]}, {("TR", "454775"): [("", point)]}, pins)
        self.assertIn("disagree", rows["review_note"])
        scattered = {("IN", "454775"): [("madhyapradesh", point), ("madhyapradesh", (23.4, 75.6965))]}
        self.assertIn("exceeds", geo.resolve(f, cities, scattered, pins)["review_note"])
        conflict = {("IN", "454775"): [("gujarat", point)]}
        self.assertIn("state conflicts", geo.resolve(f, cities, conflict, pins)["review_note"])

    def test_reviewed_indian_localities(self):
        rows = {i: r for i, r in self.snapshot.items() if r.get("hub")}
        self.assertEqual({r["hub"] for r in rows.values()}, set(geo.HUBS))
        for i, r in rows.items():
            f = self.factories[i]
            live = geo.hub(f)
            self.assertEqual({k: live[k] for k in ("hub", "source_id", "review_note", *geo.EMPTY)},
                             {k: r[k] for k in ("hub", "source_id", "review_note", *geo.EMPTY)})
            self.assertEqual((f["geo_precision"], f["geo_source"]), ("postal_or_city", "reviewed_site"))
            self.assertTrue(geo.verified_pin(f, r), i)
        area = [i for i, f in self.factories.items() if re.search("ahmedabad", f["registered_address"] or "", re.IGNORECASE)]
        self.assertEqual(len(area), 24)
        # Two plots under a conflicting PIN, an unnamed park, no PIN polygon, and a plant 7 km outside its PIN.
        self.assertEqual(
            {i for i in area if self.factories[i]["lat"] is None},
            {"3003157498", "3013353854", "3008449456", "3005029956"},
        )
        for i in area:
            f = self.factories[i]
            if f["lat"] is not None:
                self.assertLess(geo.distance(geo.point(f), (23.0225, 72.5714)), 60)
        for i, name in {"3010661577": "Matoda", "3004446312": "Bachupally", "3004495158": "Veerasandra"}.items():
            self.assertEqual(rows[i]["hub"], name)
        both = {**self.factories["3010661577"], "registered_address": "Matoda and Changodar, Gujarat 382213, India (IND)"}
        self.assertIsNone(geo.hub(both))

    def test_rebuild_rechecks_reviewed_indian_points(self):
        world = [(-90, 90, [[(-180, -90), (180, -90), (180, 90), (-180, 90), (-180, -90)]])]
        for i in ("3010661577", "3004021263"):
            f = self.factories[i]
            lat, lng = geo.point(f)
            unlocated = geo.record(f, "No reliable postal or unambiguous populated place.")
            for shift, kept in ((0, True), (1, False)):
                ring = [(lng + x + shift, lat + y) for x, y in ((-0.1, -0.1), (0.1, -0.1), (0.1, 0.1), (-0.1, 0.1), (-0.1, -0.1))]
                pins = {geo.postal_code(f): [(-90, 90, [ring])]}
                with patch.multiple(
                    geo,
                    boundaries=lambda _: {"IN": world},
                    pin_areas=lambda _, pins=pins: pins,
                    echo=lambda *_: {},
                    census=lambda *_: {},
                    geonames=lambda rows, *_, blank=unlocated: {k: dict(blank) for k in rows},
                ):
                    r = geo.refresh({i: f}, replay=True)[i]
                self.assertEqual(r["geo_source"], "reviewed_site" if kept else None, (i, shift))
                self.assertEqual("pin_check" in r, kept)

    def test_every_indian_point_needs_its_registered_pin(self):
        for i, f in self.factories.items():
            if f["country"] != "IN" or f["lat"] is None:
                continue
            r = self.snapshot[i]
            self.assertEqual(f["geo_precision"], "postal_or_city", i)
            self.assertEqual(geo.lookup(f, {i: r})[0]["lat"], f["lat"])
            for proof in (None, {}, {"interval": ["000000", *r["pin_check"].get("interval", [0] * 4)[1:]]}):
                self.assertEqual(geo.lookup(f, {i: {**r, "pin_check": proof}}), (geo.EMPTY, True), i)

    def test_polygon_holes(self):
        shape = [[(0, 0), (5, 0), (5, 5), (0, 5)], [(2, 2), (3, 2), (3, 3), (2, 3)]]
        areas = {"a": [(0, 5, shape)]}
        self.assertEqual(geo.span(areas, "a", (2.5, 1.0)), ["a", 2.5, 0, 2])
        self.assertIsNone(geo.span(areas, "a", (2.5, 2.5)))
        self.assertIsNone(geo.span(areas, "a", (6.0, 1.0)))
