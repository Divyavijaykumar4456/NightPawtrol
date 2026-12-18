"""POST /cases: create an anonymous case and start the Step Functions workflow."""
import json
import os
import time
import uuid
from datetime import datetime, timezone

import boto3
from boto3.dynamodb.conditions import Key

from np_common.config import DEFAULTS, plain
from np_common.db import cases_table, put_case, put_event, settings, settings_table
from np_common.duplicates import find_duplicate
from np_common.http import bad_request, json_response, parse_body
from np_common.ratelimit import RateLimitExceeded, client_ip, enforce_rate_limit
from np_common.triage_rules import sanitize_note


def handler(event, context):
    cfg = settings()
    try:
        enforce_rate_limit(client_ip(event), int(cfg.get("rateLimitPerMinute", DEFAULTS["rateLimitPerMinute"])),
                           settings_table())
    except RateLimitExceeded as exc:
        return json_response(429, {"error": "Too many requests. Wait a minute and try again."},
                             {"Retry-After": str(exc.retry_after)})

    try:
        body = parse_body(event)
    except ValueError as exc:
        return bad_request(str(exc))

    photo_key = str(body.get("photoKey") or "").strip()
    if not photo_key.startswith("photos/") or ".." in photo_key or len(photo_key) > 200:
        return bad_request("photoKey is required. Upload a photo first.")

    try:
        lat = float(body.get("lat"))
        lon = float(body.get("lon"))
    except (TypeError, ValueError):
        return bad_request("lat and lon are required numbers.")
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return bad_request("lat or lon is out of range.")

    note = sanitize_note(body.get("note"))
    zone = os.environ.get("ZONE", "zone-central")
    created_at = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")

    duplicate_of = None
    try:
        recent = cases_table().query(
            IndexName="ZoneStatusIndex",
            KeyConditionExpression=Key("zone").eq(zone),
            ScanIndexForward=False,
            Limit=100,
        ).get("Items", [])
        dupe = find_duplicate(
            [plain(i) for i in recent], lat, lon, datetime.now(timezone.utc),
            int(cfg.get("duplicateRadiusMeters", DEFAULTS["duplicateRadiusMeters"])),
            int(cfg.get("duplicateWindowMinutes", DEFAULTS["duplicateWindowMinutes"])),
        )
        if dupe:
            duplicate_of = dupe["caseId"]
    except Exception as exc:
        print(f"duplicate check skipped: {exc}")

    case_id = "np-" + uuid.uuid4().hex[:10]
    item = {
        "caseId": case_id,
        "status": "REPORTED",
        "createdAt": created_at,
        "updatedAt": created_at,
        "lat": lat,
        "lon": lon,
        "zone": zone,
        "photoKey": photo_key,
        "note": note,
        "species": "unknown",
        "conditionTags": [],
        "needsKit": [],
        "escalationLevel": 0,
        "simulated": False,
        "ttl": int(time.time()) + int(cfg.get("caseTtlDays", DEFAULTS["caseTtlDays"])) * 86400,
    }
    if duplicate_of:
        item["duplicateOf"] = duplicate_of
    put_case(item)
    put_event(case_id, "REPORTED", "reporter", {"hasPhoto": True, "hasNote": bool(note), "duplicateOf": duplicate_of})

    try:
        boto3.client("stepfunctions").start_execution(
            stateMachineArn=os.environ["STATE_MACHINE_ARN"],
            name=case_id,
            input=json.dumps({"caseId": case_id}),
        )
    except Exception as exc:
        print(f"start_execution failed for {case_id}: {exc}")
        return json_response(500, {"error": "Could not start the case workflow. Try again."})

    return json_response(201, {
        "caseId": case_id,
        "status": "REPORTED",
        "duplicateOf": duplicate_of,
        "possibleDuplicate": bool(duplicate_of),
        "simulated": False,
    })
