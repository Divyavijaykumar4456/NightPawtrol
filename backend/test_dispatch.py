"""Dispatch scoring tests: nearest eligible, kit filter, no eligible, weights, ETA."""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "common", "python"))

from np_common.config import default_settings  # noqa: E402
from np_common.dispatch import availability_factor, kit_match_ratio, score_patrol, select_patrol  # noqa: E402
from np_common.geo import eta_minutes, haversine_km  # noqa: E402

CENTER = {"lat": 12.9716, "lon": 77.5946}
CASE = {"lat": 12.9716, "lon": 77.5946, "needsKit": ["blanket", "heat pack"]}
FULL_KIT = ["blanket", "straw", "heat pack", "carrier", "milk replacer", "first aid"]


def patrol(pid, lat, lon, **extra):
    base = {
        "patrolId": pid, "name": pid, "lat": lat, "lon": lon,
        "status": "available", "onShift": True, "activeCases": 0,
        "kit": list(FULL_KIT), "simulated": True,
    }
    base.update(extra)
    return base


def settings(**overrides):
    s = default_settings()
    s.update({"searchRadiusKm": 3.0})
    s.update(overrides)
    return s


class ScoreTests(unittest.TestCase):
    def test_score_formula(self):
        s = settings()
        p = patrol("p1", 12.9716, 77.5946 + 0.009)  # about 0.98 km east
        result = score_patrol(p, CASE, 3.0, s)
        self.assertTrue(result["eligible"])
        self.assertAlmostEqual(result["proximity"], 1 - result["distanceKm"] / 3.0, places=3)
        self.assertEqual(result["availability"], 1.0)
        self.assertEqual(result["kitMatch"], 1.0)
        expected = 0.5 * result["proximity"] + 0.25 * 1.0 + 0.25 * 1.0
        self.assertAlmostEqual(result["score"], round(expected, 4), places=4)

    def test_custom_weights_are_used(self):
        s = settings(weights={"proximity": 1.0, "availability": 0.0, "kit": 0.0})
        p = patrol("p1", 12.9716, 77.5946 + 0.009)
        result = score_patrol(p, CASE, 3.0, s)
        self.assertAlmostEqual(result["score"], result["proximity"], places=4)

    def test_availability_falls_as_active_cases_rise(self):
        self.assertEqual(availability_factor(0, 2), 1.0)
        self.assertEqual(availability_factor(1, 2), 0.5)
        self.assertEqual(availability_factor(2, 2), 0.0)
        s = settings(maxActiveCasesForAvailability=4)
        near = patrol("near", 12.9716, 77.5946 + 0.002, activeCases=3)
        far = patrol("far", 12.9716, 77.5946 + 0.009, activeCases=0)
        self.assertLess(score_patrol(near, CASE, 3.0, s)["availability"],
                        score_patrol(far, CASE, 3.0, s)["availability"])

    def test_eta_is_estimate_from_distance_and_speed(self):
        self.assertEqual(eta_minutes(10.0, 20.0, 0.0), 30)
        self.assertEqual(eta_minutes(0.0, 25.0, 2.0), 2)
        result = score_patrol(patrol("p1", 12.9716, 77.5946 + 0.009), CASE, 3.0, settings())
        self.assertEqual(result["etaMinutes"], eta_minutes(result["distanceKm"], 25.0, 2.0))

    def test_haversine_known_distance(self):
        # Bengaluru to Chennai is roughly 290 km.
        d = haversine_km(12.9716, 77.5946, 13.0827, 80.2707)
        self.assertTrue(280 < d < 300, d)


class SelectionTests(unittest.TestCase):
    def test_nearest_eligible_patrol_wins(self):
        near = patrol("near", 12.9716, 77.5946 + 0.004)
        far = patrol("far", 12.9716, 77.5946 + 0.015)
        result = select_patrol([far, near], CASE, 3.0, settings())
        self.assertEqual(result["patrolId"], "near")

    def test_kit_filter_excludes_partial_kit(self):
        close_no_kit = patrol("close", 12.9716, 77.5946 + 0.001, kit=["blanket"])
        result = select_patrol([close_no_kit], CASE, 3.0, settings())
        self.assertIsNone(result["patrolId"])
        scored = score_patrol(close_no_kit, CASE, 3.0, settings())
        self.assertEqual(scored["reason"], "kit does not cover needs")
        self.assertEqual(kit_match_ratio(["blanket", "heat pack"], ["blanket"]), 0.5)

    def test_no_eligible_patrol_returns_none(self):
        off = patrol("off", 12.9716, 77.5946, onShift=False)
        busy = patrol("busy", 12.9716, 77.5946, status="busy")
        far = patrol("far", 13.10, 77.70)
        result = select_patrol([off, busy, far], CASE, 3.0, settings())
        self.assertIsNone(result["patrolId"])
        self.assertIsNone(result["score"])

    def test_off_shift_and_unavailable_are_not_eligible(self):
        for extra, reason in [({"onShift": False}, "off shift"), ({"status": "off"}, "not available"),
                              ({"activeCases": 2}, "at capacity")]:
            scored = score_patrol(patrol("p", 12.9716, 77.5946, **extra), CASE, 3.0, settings())
            self.assertFalse(scored["eligible"])
            self.assertEqual(scored["reason"], reason)

    def test_empty_needs_kit_matches_any_kit(self):
        result = select_patrol([patrol("p", 12.9716, 77.5946, kit=[])], {"lat": 12.97, "lon": 77.59, "needsKit": []},
                               3.0, settings())
        self.assertEqual(result["patrolId"], "p")

    def test_radius_widening_finds_patrol_outside_base_radius(self):
        # about 3.7 km east: outside 3 km, inside widened 6 km.
        p = patrol("outer", 12.9716, 77.6280)
        case = {"lat": 12.9716, "lon": 77.5946, "needsKit": ["blanket"]}
        self.assertIsNone(select_patrol([p], case, 3.0, settings())["patrolId"])
        self.assertEqual(select_patrol([p], case, 6.0, settings())["patrolId"], "outer")


if __name__ == "__main__":
    unittest.main()
