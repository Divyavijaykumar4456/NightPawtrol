"""Wait-for-task-token callback target: saves the task token and alerts the assigned patrol."""
import os

from np_common.alerts import publish_alert
from np_common.db import get_case, get_patrol, now_iso, put_event, update_case
from np_common.geo import round_coords


def handler(event, context):
    case_id = event.get("caseId")
    task_token = event.get("taskToken")
    patrol_id = event.get("patrolId")
    if not case_id or not task_token:
        raise ValueError("caseId and taskToken are required")
    case = get_case(case_id)
    if not case:
        raise ValueError(f"case {case_id} not found")

    fields = {"taskToken": task_token, "updatedAt": now_iso()}
    if patrol_id and not case.get("assignedPatrolId"):
        fields["assignedPatrolId"] = patrol_id
    if patrol_id and case.get("status") in ("REPORTED", "TRIAGED"):
        fields["status"] = "ASSIGNED"
    update_case(case_id, **fields)
    put_event(case_id, "PATROL_ALERTED", "workflow", {
        "patrolId": patrol_id,
        "escalationLevel": int(case.get("escalationLevel", 0) or 0),
    })

    if patrol_id:
        patrol = get_patrol(patrol_id) or {"patrolId": patrol_id, "name": patrol_id}
        approx_lat, approx_lon = (round_coords(case["lat"], case["lon"]) if case.get("lat") is not None else (None, None))
        app_url = os.environ.get("WEB_APP_URL", "").rstrip("/")
        lines = [
            f"Alert for {patrol.get('name', patrol_id)}",
            f"Case: {case_id}",
            f"Urgency: {case.get('urgency')}/5 (triage source: {case.get('triageSource')})",
            f"Species: {case.get('species')}",
            f"Conditions: {', '.join(case.get('conditionTags') or []) or 'unknown'}",
            f"Kit needed: {', '.join(case.get('needsKit') or []) or 'none'}",
            f"Approximate area: {approx_lat}, {approx_lon}",
            "The exact pin is shown to the assigned patrol after acceptance.",
            f"First aid (not veterinary care): {case.get('firstAidNote') or 'not available'}",
            f"Open the patrol dashboard to accept: {app_url}/patrol",
        ]
        try:
            publish_alert("patrol", f"Night Patrol: case {case_id} needs a patrol", "\n".join(lines),
                          patrol_id=patrol_id)
        except Exception as exc:
            print(f"SNS patrol alert failed: {exc}")
    return {"caseId": case_id, "patrolId": patrol_id, "status": "waiting"}
