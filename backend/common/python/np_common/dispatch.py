"""Deterministic dispatch scoring. AI never decides dispatch."""
from .geo import haversine_km, eta_minutes
from .config import DEFAULT_WEIGHTS


def kit_match_ratio(needed, kit):
    needed = list(needed or [])
    if not needed:
        return 1.0
    have = set(kit or [])
    return sum(1 for item in needed if item in have) / float(len(needed))


def availability_factor(active_cases, max_active_cases):
    if max_active_cases <= 0:
        return 0.0
    return max(0.0, min(1.0, 1.0 - float(active_cases) / float(max_active_cases)))


def score_patrol(patrol, case, radius_km, settings):
    """Score one patrol for one case. Returns eligibility, reason, distance, ETA and score parts."""
    weights = settings.get("weights") or DEFAULT_WEIGHTS
    max_active = int(settings.get("maxActiveCasesForAvailability", 2))
    speed = float(settings.get("patrolSpeedKmh", 25.0))
    buffer_minutes = float(settings.get("etaBufferMinutes", 0.0))
    needed = list(case.get("needsKit") or [])
    distance = haversine_km(
        float(patrol["lat"]), float(patrol["lon"]),
        float(case["lat"]), float(case["lon"]),
    )
    result = {
        "patrolId": patrol.get("patrolId"),
        "distanceKm": round(distance, 3),
        "etaMinutes": eta_minutes(distance, speed, buffer_minutes),
        "eligible": False,
        "reason": None,
        "score": 0.0,
    }
    active = int(patrol.get("activeCases", 0) or 0)
    if not patrol.get("onShift"):
        result["reason"] = "off shift"
        return result
    if patrol.get("status") != "available":
        result["reason"] = "not available"
        return result
    if active >= max_active:
        result["reason"] = "at capacity"
        return result
    if radius_km <= 0 or distance > radius_km:
        result["reason"] = "outside radius"
        return result
    ratio = kit_match_ratio(needed, patrol.get("kit"))
    result["kitMatch"] = round(ratio, 3)
    if ratio < 1.0:
        result["reason"] = "kit does not cover needs"
        return result
    proximity = max(0.0, 1.0 - distance / radius_km)
    availability = availability_factor(active, max_active)
    score = (
        float(weights.get("proximity", 0.5)) * proximity
        + float(weights.get("availability", 0.25)) * availability
        + float(weights.get("kit", 0.25)) * ratio
    )
    result.update({
        "eligible": True,
        "proximity": round(proximity, 4),
        "availability": round(availability, 4),
        "score": round(score, 4),
    })
    return result


def select_patrol(patrols, case, radius_km, settings):
    """Pick the top-scoring eligible patrol. Returns patrolId None when nobody is eligible."""
    scored = [score_patrol(p, case, radius_km, settings) for p in patrols if p.get("patrolId")]
    eligible = sorted(
        (s for s in scored if s["eligible"]),
        key=lambda s: (-s["score"], s["distanceKm"], s["patrolId"]),
    )
    ranked = sorted(scored, key=lambda s: (-s["score"], s["distanceKm"], s["patrolId"]))[:5]
    if not eligible:
        return {"patrolId": None, "score": None, "etaMinutes": None, "distanceKm": None, "ranked": ranked}
    best = eligible[0]
    return {
        "patrolId": best["patrolId"],
        "score": best["score"],
        "etaMinutes": best["etaMinutes"],
        "distanceKm": best["distanceKm"],
        "ranked": ranked,
    }
