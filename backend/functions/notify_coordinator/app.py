"""Step Functions NotifyCoordinator task: alert the coordinator and mark the case ESCALATED."""
import os

from np_common.alerts import publish_alert
from np_common.db import get_case, now_iso, put_event, update_case
from np_common.escalation import ACTIVE_ACCEPTED_STATUSES, CLOSED_STATUSES
from np_common.geo import round_coords


def handler(event, context):
    case_id = event.get("caseId")
    if not case_id:
        raise ValueError("caseId is required")
    case = get_case(case_id)
    if not case:
        raise ValueError(f"case {case_id} not found")

    # A patrol may accept while the workflow is between waits. Never undo that.
    if case.get("status") in ACTIVE_ACCEPTED_STATUSES or case.get("status") in CLOSED_STATUSES:
        return {"caseId": case_id, "status": case["status"], "skipped": True}

    level = max(int(case.get("escalationLevel", 0) or 0), 2)
    update_case(case_id, status="ESCALATED", escalationLevel=level, updatedAt=now_iso())
    put_event(case_id, "ESCALATED", "workflow", {
        "escalationLevel": level,
        "currentRadiusKm": case.get("currentRadiusKm"),
        "reason": "no patrol accepted in time",
    })

    approx_lat, approx_lon = (round_coords(case["lat"], case["lon"]) if case.get("lat") is not None else (None, None))
    app_url = os.environ.get("WEB_APP_URL", "").rstrip("/")
    message = "\n".join([
        "No patrol accepted this case in time. It is now ESCALATED to you.",
        f"Case: {case_id}",
        f"Urgency: {case.get('urgency')}/5. Species: {case.get('species')}.",
        f"Conditions: {', '.join(case.get('conditionTags') or []) or 'unknown'}",
        f"Kit needed: {', '.join(case.get('needsKit') or []) or 'none'}",
        f"Approximate area: {approx_lat}, {approx_lon}",
        f"Reporter note: {case.get('note') or '(none)'}",
        f"First aid (not veterinary care): {case.get('firstAidNote') or 'not available'}",
        f"Coordinator view: {app_url}/coordinator",
    ])
    try:
        publish_alert("coordinator", f"Night Patrol: escalated case {case_id}", message)
    except Exception as exc:
        print(f"SNS coordinator alert failed: {exc}")
    return {"caseId": case_id, "status": "ESCALATED", "escalationLevel": level}
