"""Duplicate report clustering: same area and short time window, linked to one case."""
from datetime import datetime

from .geo import haversine_km

OPEN_DUPLICATE_STATUSES = (
    "REPORTED", "TRIAGED", "ASSIGNED", "ACCEPTED", "EN_ROUTE", "ON_SCENE", "ESCALATED",
)


def parse_ts(value):
    if isinstance(value, datetime):
        return value
    return datetime.fromisoformat(str(value).replace("Z", "+00:00"))


def find_duplicate(cases, lat, lon, now, radius_meters=200, window_minutes=20):
    """Return the nearest recent open case near this point, or None."""
    matches = []
    for case in cases:
        if case.get("status") not in OPEN_DUPLICATE_STATUSES:
            continue
        if case.get("lat") is None or case.get("lon") is None:
            continue
        try:
            created = parse_ts(case.get("createdAt"))
        except (TypeError, ValueError):
            continue
        age_minutes = (now - created).total_seconds() / 60.0
        if age_minutes < 0 or age_minutes > window_minutes:
            continue
        distance_m = haversine_km(float(lat), float(lon), float(case["lat"]), float(case["lon"])) * 1000.0
        if distance_m <= radius_meters:
            matches.append((distance_m, case))
    if not matches:
        return None
    matches.sort(key=lambda m: m[0])
    return {"caseId": matches[0][1]["caseId"], "distanceMeters": round(matches[0][0], 1)}
