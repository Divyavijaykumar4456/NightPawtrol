"""Escalation policy and case status transition rules (deterministic)."""
from .dispatch import select_patrol

ALLOWED_TRANSITIONS = {
    "REPORTED": {"TRIAGED", "FALSE_REPORT"},
    "TRIAGED": {"ASSIGNED", "ACCEPTED", "FALSE_REPORT", "UNSAFE"},
    "ASSIGNED": {"ACCEPTED", "ESCALATED"},
    "ESCALATED": {"ACCEPTED", "UNSAFE", "FALSE_REPORT"},
    "ACCEPTED": {"EN_ROUTE", "UNSAFE", "FALSE_REPORT"},
    "EN_ROUTE": {"ON_SCENE", "UNSAFE", "FALSE_REPORT"},
    "ON_SCENE": {"RESOLVED", "UNSAFE", "FALSE_REPORT"},
    "RESOLVED": set(),
    "UNSAFE": set(),
    "FALSE_REPORT": set(),
}
CLOSED_STATUSES = ("RESOLVED", "UNSAFE", "FALSE_REPORT")
ACTIVE_ACCEPTED_STATUSES = ("ACCEPTED", "EN_ROUTE", "ON_SCENE")


def can_transition(current_status, target_status):
    return target_status in ALLOWED_TRANSITIONS.get(current_status, set())


def widened_radius(base_radius_km, factor):
    return round(float(base_radius_km) * float(factor), 2)


def plan_escalation(case, patrols, settings):
    """Decide what a timeout means.

    - Accepted or closed case: no escalation.
    - First timeout (level 0): widen the radius once and re-score.
    - Later timeout (level >= 1): alert the coordinator, do not widen again.
    """
    status = case.get("status")
    if status in ACTIVE_ACCEPTED_STATUSES or status in CLOSED_STATUSES:
        return {"action": "none", "nextLevel": int(case.get("escalationLevel", 0) or 0),
                "radiusKm": case.get("currentRadiusKm"), "selection": None}
    level = int(case.get("escalationLevel", 0) or 0)
    factor = float(settings.get("widenFactor", 2.0))
    base_radius = float(case.get("baseRadiusKm") or settings.get("searchRadiusKm", 3.0))
    radius = widened_radius(base_radius, factor)
    if level >= 1:
        return {"action": "notify_coordinator", "nextLevel": level + 1, "radiusKm": radius, "selection": None}
    selection = select_patrol(patrols, case, radius, settings)
    return {"action": "widen", "nextLevel": 1, "radiusKm": radius, "selection": selection}
