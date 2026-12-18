"""Step Functions EscalateWider task: widen the search radius once and re-score."""
import os

from np_common.alerts import publish_alert
from np_common.db import get_case, get_patrol, list_patrols, now_iso, put_event, settings, update_case
from np_common.escalation import plan_escalation


def handler(event, context):
    case_id = event.get("caseId")
    if not case_id:
        raise ValueError("caseId is required")
    case = get_case(case_id)
    if not case:
        raise ValueError(f"case {case_id} not found")
    cfg = settings()
    plan = plan_escalation(case, list_patrols(), cfg)
    level = int(case.get("escalationLevel", 0) or 0)

    if plan["action"] != "widen":
        return {
            "caseId": case_id,
            "action": plan["action"],
            "patrolId": None,
            "radiusKm": case.get("currentRadiusKm"),
            "escalationLevel": level,
            "nextLevel": plan["nextLevel"],
        }

    selection = plan["selection"]
    radius = plan["radiusKm"]
    patrol_id = selection["patrolId"]
    fields = {"escalationLevel": plan["nextLevel"], "currentRadiusKm": radius, "updatedAt": now_iso()}
    if patrol_id:
        fields["assignedPatrolId"] = patrol_id
        fields["etaMinutes"] = selection["etaMinutes"]
    update_case(case_id, **fields)
    put_event(case_id, "ESCALATION_WIDENED", "workflow", {
        "radiusKm": radius,
        "escalationLevel": plan["nextLevel"],
        "patrolId": patrol_id,
        "previousPatrolId": case.get("assignedPatrolId"),
    })
    if patrol_id:
        patrol = get_patrol(patrol_id) or {"name": patrol_id}
        app_url = os.environ.get("WEB_APP_URL", "").rstrip("/")
        message = "\n".join([
            f"Wider search for case {case_id}",
            f"Patrol: {patrol.get('name', patrol_id)}",
            f"Radius widened to {radius} km after no acceptance in time.",
            f"Urgency: {case.get('urgency')}/5. Species: {case.get('species')}.",
            f"Kit needed: {', '.join(case.get('needsKit') or []) or 'none'}",
            f"Accept or claim on the dashboard: {app_url}/patrol",
        ])
        try:
            publish_alert("patrol", f"Night Patrol: wider search for case {case_id}", message, patrol_id=patrol_id)
        except Exception as exc:
            print(f"SNS escalation alert failed: {exc}")

    return {
        "caseId": case_id,
        "action": "widen",
        "patrolId": patrol_id,
        "radiusKm": radius,
        "escalationLevel": plan["nextLevel"],
    }
