"""Patrol and coordinator routes: queue, accept, status updates, patrols map data."""
import os

import boto3

from np_common.db import (
    get_case, get_patrol, list_patrols, now_iso, put_event, scan_cases, settings,
    patrols_table, update_case,
)
from np_common.escalation import CLOSED_STATUSES, can_transition
from np_common.geo import eta_minutes, haversine_km, round_coords
from np_common.http import (
    bad_request, caller_groups, caller_name, json_response, parse_body, route_key,
)
from np_common.s3client import s3

OPEN_STATUSES = ("REPORTED", "TRIAGED", "ASSIGNED", "ACCEPTED", "EN_ROUTE", "ON_SCENE", "ESCALATED")
EXACT_VISIBLE_STATUSES = ("ACCEPTED", "EN_ROUTE", "ON_SCENE", "RESOLVED", "UNSAFE", "FALSE_REPORT")
TARGET_STATUSES = ("EN_ROUTE", "ON_SCENE", "RESOLVED", "UNSAFE", "FALSE_REPORT")

def _timeout_seconds(cfg):
    return int(cfg.get("escalationTimeoutSeconds", 90))


def get_queue(event, cfg):
    username = caller_name(event)
    patrols = list_patrols()
    patrol_map = {p["patrolId"]: p for p in patrols if p.get("patrolId")}
    my_patrol = patrol_map.get(username)
    query = event.get("queryStringParameters") or {}
    lat = lon = None
    if my_patrol and my_patrol.get("lat") is not None and my_patrol.get("lon") is not None:
        lat, lon = float(my_patrol["lat"]), float(my_patrol["lon"])
    elif query.get("lat") is not None and query.get("lon") is not None:
        try:
            lat, lon = float(query["lat"]), float(query["lon"])
        except ValueError:
            pass
    speed = float(cfg.get("patrolSpeedKmh", 25.0))
    buffer_minutes = float(cfg.get("etaBufferMinutes", 0.0))
    out = []
    for case in scan_cases():
        if case.get("status") not in OPEN_STATUSES:
            continue
        assigned = case.get("assignedPatrolId")
        assigns_patrol = patrol_map.get(assigned)
        exact = assigned == username and case.get("status") in EXACT_VISIBLE_STATUSES
        distance = None
        if lat is not None and lon is not None and case.get("lat") is not None and case.get("lon") is not None:
            distance = haversine_km(lat, lon, float(case["lat"]), float(case["lon"]))
        eta = case.get("etaMinutes")
        if (my_patrol and my_patrol.get("lat") is not None and case.get("lat") is not None
                and case.get("status") in ("ASSIGNED", "ACCEPTED", "EN_ROUTE")):
            eta = eta_minutes(haversine_km(float(my_patrol["lat"]), float(my_patrol["lon"]),
                                           float(case["lat"]), float(case["lon"])), speed, buffer_minutes)
        photo_url = None
        if case.get("photoKey"):
            try:
                photo_url = s3().generate_presigned_url(
                    "get_object",
                    Params={"Bucket": os.environ["PHOTO_BUCKET"], "Key": case["photoKey"]},
                    ExpiresIn=600,
                )
            except Exception as exc:
                print(f"presign photo failed for {case.get('caseId')}: {exc}")
        approx_lat = approx_lon = None
        if case.get("lat") is not None and case.get("lon") is not None:
            approx_lat, approx_lon = round_coords(case["lat"], case["lon"])
        out.append({
            "caseId": case["caseId"],
            "status": case["status"],
            "createdAt": case.get("createdAt"),
            "updatedAt": case.get("updatedAt"),
            "urgency": case.get("urgency"),
            "species": case.get("species"),
            "conditionTags": case.get("conditionTags") or [],
            "needsKit": case.get("needsKit") or [],
            "firstAidNote": case.get("firstAidNote"),
            "triageSource": case.get("triageSource"),
            "unverified": bool(case.get("unverified", False)),
            "note": case.get("note") or "",
            "photoUrl": photo_url,
            "approxLat": approx_lat,
            "approxLon": approx_lon,
            "exactLat": case.get("lat") if exact else None,
            "exactLon": case.get("lon") if exact else None,
            "distanceKm": round(distance, 2) if distance is not None else None,
            "etaMinutes": eta,
            "assignedPatrolId": assigned,
            "assignedPatrolName": (assigns_patrol.get("name") if assigns_patrol else assigned),
            "escalationLevel": int(case.get("escalationLevel", 0) or 0),
            "simulated": bool(case.get("simulated", False)),
            "zone": case.get("zone"),
        })
    out.sort(key=lambda item: (
        -(int(item["urgency"]) if item.get("urgency") is not None else 0),
        item["distanceKm"] if item["distanceKm"] is not None else 9999.0,
        item.get("createdAt") or "",
    ))
    return json_response(200, {
        "cases": out,
        "caller": {
            "username": username,
            "patrolId": username if my_patrol else None,
            "groups": sorted(caller_groups(event)),
        },
        "generatedAt": now_iso(),
        "escalationTimeoutSeconds": _timeout_seconds(cfg),
    })


def accept_case(event, cfg):
    groups = caller_groups(event)
    if "patrol" not in groups:
        return json_response(403, {"error": "Only patrol volunteers can accept cases."})
    case_id = (event.get("pathParameters") or {}).get("id")
    username = caller_name(event)
    case = get_case(case_id)
    if not case:
        return json_response(404, {"error": "Case not found."})
    if case.get("status") == "ACCEPTED" and case.get("assignedPatrolId") == username:
        return json_response(200, {"caseId": case_id, "status": "ACCEPTED", "alreadyAccepted": True})
    if case.get("status") in CLOSED_STATUSES:
        return json_response(409, {"error": "This case is already closed."})
    if not can_transition(case.get("status"), "ACCEPTED"):
        return json_response(409, {"error": f"Cannot accept a case in status {case.get('status')}."})

    now = now_iso()
    update_case(case_id, status="ACCEPTED", assignedPatrolId=username, acceptedAt=now, updatedAt=now)
    patrol = get_patrol(username)
    if patrol:
        try:
            patrols_table().update_item(
                Key={"patrolId": username},
                UpdateExpression="ADD activeCases :one",
                ExpressionAttributeValues={":one": 1},
            )
        except Exception as exc:
            print(f"could not increment activeCases for {username}: {exc}")

    token_used = False
    token = case.get("taskToken")
    if token:
        try:
            boto3.client("stepfunctions").send_task_success(
                taskToken=token,
                output='{"caseId": "%s", "acceptedBy": "%s"}' % (case_id, username),
            )
            token_used = True
        except Exception as exc:  # expired token after escalation timeout: API updates continue
            print(f"send_task_success skipped for {case_id}: {exc}")
    put_event(case_id, "ACCEPTED", username, {"viaTaskToken": token_used, "wasStatus": case.get("status")})
    return json_response(200, {"caseId": case_id, "status": "ACCEPTED", "viaTaskToken": token_used})


def update_status(event, cfg):
    groups = caller_groups(event)
    if "patrol" not in groups:
        return json_response(403, {"error": "Only patrol volunteers can update a case."})
    case_id = (event.get("pathParameters") or {}).get("id")
    username = caller_name(event)
    try:
        body = parse_body(event)
    except ValueError as exc:
        return bad_request(str(exc))
    target = str(body.get("status") or "").strip().upper()
    if target not in TARGET_STATUSES:
        return bad_request("status must be one of: " + ", ".join(TARGET_STATUSES))
    case = get_case(case_id)
    if not case:
        return json_response(404, {"error": "Case not found."})

    assigned = case.get("assignedPatrolId")
    flag_action = target in ("UNSAFE", "FALSE_REPORT")
    if assigned and assigned != username and not flag_action:
        return json_response(403, {"error": "Only the assigned patrol can update this case."})
    if not assigned and target in ("EN_ROUTE", "ON_SCENE", "RESOLVED"):
        return json_response(409, {"error": "Accept the case before you move it forward."})
    if not can_transition(case.get("status"), target):
        return json_response(409, {"error": f"Cannot change status from {case.get('status')} to {target}."})

    outcome = body.get("outcome")
    if target == "RESOLVED":
        if not isinstance(outcome, str) or not outcome.strip():
            return bad_request("outcome is required when resolving a case.")
    if outcome is not None:
        outcome = str(outcome).strip()[:300] or None

    now = now_iso()
    fields = {"status": target, "updatedAt": now}
    if outcome:
        fields["outcome"] = outcome
    if target == "RESOLVED":
        fields["resolvedAt"] = now
    if not assigned:
        fields["assignedPatrolId"] = username
    update_case(case_id, **fields)

    if target in CLOSED_STATUSES and get_patrol(username):
        try:
            patrols_table().update_item(
                Key={"patrolId": username},
                UpdateExpression="ADD activeCases :neg",
                ConditionExpression="activeCases > :zero",
                ExpressionAttributeValues={":neg": -1, ":zero": 0},
            )
        except Exception as exc:
            print(f"could not decrement activeCases for {username}: {exc}")
    put_event(case_id, target, username, {"outcome": outcome} if outcome else None)
    return json_response(200, {"caseId": case_id, "status": target, "outcome": outcome})


def handler(event, context):
    groups = caller_groups(event)
    if not ({"patrol", "coordinator"} & groups):
        return json_response(403, {"error": "Patrol or coordinator access required."})
    cfg = settings()
    route = route_key(event)
    if route == "GET /cases":
        return get_queue(event, cfg)
    if route == "GET /patrols":
        return json_response(200, {"patrols": list_patrols()})
    if route == "POST /cases/{id}/accept":
        return accept_case(event, cfg)
    if route == "POST /cases/{id}/status":
        return update_status(event, cfg)
    return json_response(404, {"error": "Not found."})
