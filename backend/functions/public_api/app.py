"""Anonymous public API: GET /config/public and GET /cases/{id}/status (rounded location only)."""
import os

from np_common.config import DEFAULTS
from np_common.db import get_case, get_patrol, settings
from np_common.geo import eta_minutes, haversine_km, round_coords
from np_common.http import json_response, route_key


def public_config():
    cfg = settings()
    return {
        "activeTonight": bool(cfg.get("activeTonight", False)),
        "zone": os.environ.get("ZONE", "zone-central"),
        "zoneCenterLat": float(os.environ.get("ZONE_LAT", "12.9716")),
        "zoneCenterLon": float(os.environ.get("ZONE_LON", "77.5946")),
        "coldThresholdC": float(cfg.get("coldThresholdC", DEFAULTS["coldThresholdC"])),
        "escalationTimeoutSeconds": int(cfg.get("escalationTimeoutSeconds", DEFAULTS["escalationTimeoutSeconds"])),
        "lastColdCheck": cfg.get("lastColdCheck"),
        "weatherSource": "Open-Meteo (hourly check)",
    }


def public_status(case_id):
    case = get_case(case_id)
    if not case:
        return json_response(404, {"error": "Case not found."})
    cfg = settings()
    patrol_name = None
    eta = case.get("etaMinutes")
    status = case.get("status")
    if case.get("assignedPatrolId"):
        patrol = get_patrol(case["assignedPatrolId"])
        if patrol:
            patrol_name = patrol.get("name") or case["assignedPatrolId"]
            if (case.get("lat") is not None and patrol.get("lat") is not None
                    and status in ("ASSIGNED", "ACCEPTED", "EN_ROUTE")):
                distance = haversine_km(float(patrol["lat"]), float(patrol["lon"]),
                                        float(case["lat"]), float(case["lon"]))
                eta = eta_minutes(distance, float(cfg.get("patrolSpeedKmh", 25.0)),
                                  float(cfg.get("etaBufferMinutes", 0.0)))
    if status in ("RESOLVED", "UNSAFE", "FALSE_REPORT"):
        eta = None
    if case.get("lat") is not None and case.get("lon") is not None:
        approx_lat, approx_lon = round_coords(case["lat"], case["lon"])
    else:
        approx_lat, approx_lon = None, None
    return json_response(200, {
        "caseId": case_id,
        "status": status,
        "createdAt": case.get("createdAt"),
        "updatedAt": case.get("updatedAt"),
        "urgency": case.get("urgency"),
        "species": case.get("species"),
        "conditionTags": case.get("conditionTags") or [],
        "needsKit": case.get("needsKit") or [],
        "firstAidNote": case.get("firstAidNote"),
        "triageSource": case.get("triageSource"),
        "unverified": bool(case.get("unverified", False)),
        "confidence": case.get("confidence"),
        "approxLat": approx_lat,
        "approxLon": approx_lon,
        "assignedPatrolName": patrol_name,
        "etaMinutes": eta,
        "escalationLevel": int(case.get("escalationLevel", 0) or 0),
        "outcome": case.get("outcome"),
        "simulated": bool(case.get("simulated", False)),
        "duplicateOf": case.get("duplicateOf"),
        "isAnimal": case.get("isAnimal"),
    })


def handler(event, context):
    route = route_key(event)
    if route == "GET /config/public":
        return json_response(200, public_config())
    if route == "GET /cases/{id}/status":
        case_id = (event.get("pathParameters") or {}).get("id")
        return public_status(case_id)
    return json_response(404, {"error": "Not found."})
