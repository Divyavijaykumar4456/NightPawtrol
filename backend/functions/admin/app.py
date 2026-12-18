"""Coordinator routes: cold-night switch, seed, simulate, optional morning summary."""
import json
import os
import time
from datetime import datetime, timedelta, timezone

import boto3

from np_common.alerts import publish_alert
from np_common.db import (
    now_iso, put_setting, scan_cases, settings, settings_table,
)
from np_common.http import bad_request, caller_groups, json_response, parse_body, route_key
from np_common.simulation import move_simulated_patrols
from seed_data import seed_all

SUMMARY_PROMPT = (
    "You write a short morning summary for a volunteer animal rescue coordinator. "
    "Use only the numbers in the JSON statistics. Do not invent numbers or rescue outcomes. "
    "Say that simulated demo cases may be included. Write 3 to 5 short sentences in plain English. "
    "End by noting this is first aid dispatch support, not veterinary care."
)


def handle_cold_night(event):
    try:
        body = parse_body(event)
    except ValueError as exc:
        return bad_request(str(exc))
    cfg = settings()
    table = settings_table()
    if body.get("simulate"):
        active = True
    elif "activeTonight" in body:
        active = bool(body["activeTonight"])
    else:
        active = not bool(cfg.get("activeTonight", False))
    now = now_iso()
    put_setting(table, "activeTonight", active)
    put_setting(table, "coldNightSimulated", bool(body.get("simulate", False)))
    put_setting(table, "coldNightUpdatedAt", now)
    # Hold this choice so the hourly weather check does not undo it.
    put_setting(table, "coldNightOverrideUntil",
                int(time.time()) + int(float(cfg.get("coldNightOverrideHours", 12)) * 3600))
    if active:
        app_url = os.environ.get("WEB_APP_URL", "").rstrip("/")
        message = "\n".join([
            "Cold-night activation is ON. Patrol roster: please check in on the dashboard.",
            f"Report page for the public: {app_url}/",
            "This can be a simulated activation for the demo. The temperature threshold is a configurable default, not a validated safety figure.",
        ])
        try:
            publish_alert("roster", "Night Patrol: cold-night activation", message)
        except Exception as exc:
            print(f"roster alert failed: {exc}")
    return json_response(200, {
        "activeTonight": active,
        "simulated": bool(body.get("simulate", False)),
        "updatedAt": now,
    })


def handle_morning_summary():
    cfg = settings()
    table = settings_table()
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(hours=24)
    recent = []
    for case in scan_cases():
        try:
            created = datetime.fromisoformat(str(case.get("createdAt")).replace("Z", "+00:00"))
        except (TypeError, ValueError):
            continue
        if created >= cutoff:
            recent.append(case)
    total = len(recent)

    def count(status):
        return sum(1 for c in recent if c.get("status") == status)

    def parse(value):
        try:
            return datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        except (TypeError, ValueError):
            return None

    accept_minutes, resolve_minutes = [], []
    for case in recent:
        created = parse(case.get("createdAt"))
        accepted = parse(case.get("acceptedAt"))
        resolved = parse(case.get("resolvedAt"))
        if created and accepted:
            accept_minutes.append(max(0.0, (accepted - created).total_seconds() / 60.0))
        if created and resolved:
            resolve_minutes.append(max(0.0, (resolved - created).total_seconds() / 60.0))
    escalated = sum(1 for c in recent if int(c.get("escalationLevel", 0) or 0) >= 1 or c.get("status") == "ESCALATED")
    simulated_count = sum(1 for c in recent if c.get("simulated"))
    stats = {
        "windowHours": 24,
        "totalCases": total,
        "resolved": count("RESOLVED"),
        "escalated": escalated,
        "escalationRatePct": round(escalated / total * 100.0, 1) if total else 0.0,
        "unsafe": count("UNSAFE"),
        "falseReports": count("FALSE_REPORT"),
        "avgMinutesToAccept": round(sum(accept_minutes) / len(accept_minutes), 1) if accept_minutes else None,
        "avgMinutesToResolve": round(sum(resolve_minutes) / len(resolve_minutes), 1) if resolve_minutes else None,
        "simulatedCases": simulated_count,
        "includesSimulatedData": simulated_count > 0,
    }
    source = "fallback"
    summary = None
    try:
        client = boto3.client("bedrock-runtime")
        response = client.converse(
            modelId=cfg.get("bedrockModelId") or os.environ.get("BEDROCK_MODEL_ID", "amazon.nova-lite-v1:0"),
            system=[{"text": SUMMARY_PROMPT}],
            messages=[{"role": "user", "content": [{"text": "Statistics (JSON): " + json.dumps(stats)}]}],
            inferenceConfig={"maxTokens": 260, "temperature": 0.2},
        )
        parts = response.get("output", {}).get("message", {}).get("content", [])
        text = "\n".join(p.get("text", "") for p in parts if isinstance(p, dict) and "text" in p).strip()
        if text:
            summary = text[:1200]
            source = "ai"
    except Exception as exc:
        print(f"morning summary Bedrock call failed, using rule summary: {exc}")
    if not summary:
        avg_accept = f"{stats['avgMinutesToAccept']} min" if stats["avgMinutesToAccept"] is not None else "no accepted cases yet"
        summary = (
            f"Last 24 hours: {total} cases, {stats['resolved']} resolved, {escalated} escalated "
            f"({stats['escalationRatePct']}%). Average time to acceptance: {avg_accept}. "
            f"Simulated cases included: {simulated_count} of {total}. "
            "This is first aid dispatch support, not veterinary care."
        )
    result = {
        "generatedAt": now_iso(),
        "summary": summary,
        "source": source,
        "stats": stats,
        "simulated": stats["includesSimulatedData"],
    }
    put_setting(table, "lastMorningSummary", result)
    return json_response(200, result)


def handler(event, context):
    groups = caller_groups(event)
    if "coordinator" not in groups:
        return json_response(403, {"error": "Coordinator access required."})
    route = route_key(event)
    if route == "POST /admin/cold-night":
        return handle_cold_night(event)
    if route == "POST /admin/seed":
        try:
            return json_response(200, seed_all())
        except Exception as exc:
            print(f"seed failed: {exc}")
            return json_response(500, {"error": "Seed failed. Check the Lambda logs."})
    if route == "POST /admin/simulate":
        try:
            return json_response(200, move_simulated_patrols())
        except Exception as exc:
            print(f"simulate failed: {exc}")
            return json_response(500, {"error": "Simulation tick failed. Check the Lambda logs."})
    if route == "POST /admin/morning-summary":
        return handle_morning_summary()
    return json_response(404, {"error": "Not found."})
