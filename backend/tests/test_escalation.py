"""Escalation policy and case transition tests."""
import os
import sys
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "common", "python"))

from np_common.config import default_settings  # noqa: E402
from np_common.duplicates import find_duplicate  # noqa: E402
from np_common.escalation import (  # noqa: E402
    can_transition, plan_escalation, widened_radius,
)

FULL_KIT = ["blanket", "straw", "heat pack", "carrier", "milk replacer", "first aid"]


def patrol(pid, lat, lon, **extra):
    base = {"patrolId": pid, "lat": lat, "lon": lon, "status": "available",
            "onShift": True, "activeCases": 0, "kit": list(FULL_KIT)}
    base.update(extra)
    return base


def settings(**overrides):
    s = default_settings()
    s.update({"searchRadiusKm": 3.0, "widenFactor": 2.0})
    s.update(overrides)
    return s


def case(**extra):
    base = {"caseId": "c1", "lat": 12.9716, "lon": 77.5946, "needsKit": ["blanket"],
            "status": "ASSIGNED", "escalationLevel": 0, "baseRadiusKm": 3.0}
    base.update(extra)
    return base


class EscalationTests(unittest.TestCase):
    def test_first_timeout_widens_radius_and_rescores(self):
        outer = patrol("outer", 12.9716, 77.6280)  # about 3.7 km away
        plan = plan_escalation(case(), [outer], settings())
        self.assertEqual(plan["action"], "widen")
        self.assertEqual(plan["nextLevel"], 1)
        self.assertEqual(plan["radiusKm"], 6.0)
        self.assertEqual(plan["selection"]["patrolId"], "outer")

    def test_widening_factor_is_configurable(self):
        self.assertEqual(widened_radius(3.0, 2.0), 6.0)
        self.assertEqual(widened_radius(2.5, 1.5), 3.75)

    def test_second_timeout_alerts_coordinator_and_does_not_widen_again(self):
        plan = plan_escalation(case(escalationLevel=1), [patrol("p", 12.9716, 77.5946)], settings())
        self.assertEqual(plan["action"], "notify_coordinator")
        self.assertIsNone(plan["selection"])
        self.assertEqual(plan["nextLevel"], 2)

    def test_accepted_or_closed_case_does_not_escalate(self):
        for status in ("ACCEPTED", "EN_ROUTE", "ON_SCENE", "RESOLVED", "UNSAFE", "FALSE_REPORT"):
            plan = plan_escalation(case(status=status), [patrol("p", 12.9716, 77.5946)], settings())
            self.assertEqual(plan["action"], "none", status)

    def test_widen_with_no_patrol_still_widens_once(self):
        plan = plan_escalation(case(), [], settings())
        self.assertEqual(plan["action"], "widen")
        self.assertIsNone(plan["selection"]["patrolId"])

    def test_transitions_allow_expected_paths(self):
        path = [("ASSIGNED", "ACCEPTED"), ("ACCEPTED", "EN_ROUTE"), ("EN_ROUTE", "ON_SCENE"),
                ("ON_SCENE", "RESOLVED"), ("ESCALATED", "ACCEPTED"), ("TRIAGED", "FALSE_REPORT"),
                ("ON_SCENE", "UNSAFE"), ("ACCEPTED", "FALSE_REPORT"), ("TRIAGED", "ACCEPTED")]
        for current, target in path:
            self.assertTrue(can_transition(current, target), f"{current} -> {target}")

    def test_transitions_reject_bad_paths(self):
        bad = [("ASSIGNED", "RESOLVED"), ("RESOLVED", "EN_ROUTE"), ("REPORTED", "ACCEPTED"),
               ("ACCEPTED", "RESOLVED"), ("UNSAFE", "ACCEPTED"), ("FALSE_REPORT", "EN_ROUTE")]
        for current, target in bad:
            self.assertFalse(can_transition(current, target), f"{current} -> {target}")


class DuplicateTests(unittest.TestCase):
    def test_links_nearby_recent_open_case(self):
        now = datetime(2026, 12, 18, 22, 0, tzinfo=timezone.utc)
        cases = [
            {"caseId": "old", "status": "TRIAGED", "lat": 12.9716, "lon": 77.5946,
             "createdAt": (now - timedelta(minutes=5)).isoformat()},
            {"caseId": "far", "status": "TRIAGED", "lat": 12.9916, "lon": 77.5946,
             "createdAt": (now - timedelta(minutes=2)).isoformat()},
            {"caseId": "closed", "status": "RESOLVED", "lat": 12.9716, "lon": 77.5946,
             "createdAt": (now - timedelta(minutes=1)).isoformat()},
            {"caseId": "stale", "status": "REPORTED", "lat": 12.9716, "lon": 77.5946,
             "createdAt": (now - timedelta(minutes=45)).isoformat()},
        ]
        match = find_duplicate(cases, 12.9717, 77.5947, now, radius_meters=200, window_minutes=20)
        self.assertEqual(match["caseId"], "old")

    def test_returns_none_when_no_duplicate(self):
        now = datetime(2026, 12, 18, 22, 0, tzinfo=timezone.utc)
        cases = [{"caseId": "a", "status": "TRIAGED", "lat": 13.1, "lon": 77.9,
                  "createdAt": (now - timedelta(minutes=3)).isoformat()}]
        self.assertIsNone(find_duplicate(cases, 12.9716, 77.5946, now))


if __name__ == "__main__":
    unittest.main()
