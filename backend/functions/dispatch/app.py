"""Step Functions Dispatch task: deterministic scoring picks the best eligible patrol."""
from np_common.db import get_case, list_patrols, now_iso, put_event, settings, update_case
from np_common.dispatch import select_patrol


def handler(event, context):
    case_id = event.get("caseId")
    if not case_id:
        raise ValueError("caseId is required")
    case = get_case(case_id)
    if not case:
        raise ValueError(f"case {case_id} not found")
    cfg = settings()
    radius = float(cfg.get("searchRadiusKm", 3.0))
    patrols = list_patrols()
    selection = select_patrol(patrols, case, radius, cfg)

    out = {
        "caseId": case_id,
        "radiusKm": radius,
        "patrolId": selection["patrolId"],
        "score": selection["score"],
        "etaMinutes": selection["etaMinutes"],
        "distanceKm": selection["distanceKm"],
    }
    if selection["patrolId"]:
        update_case(
            case_id,
            status="ASSIGNED",
            assignedPatrolId=selection["patrolId"],
            etaMinutes=selection["etaMinutes"],
            baseRadiusKm=radius,
            currentRadiusKm=radius,
            updatedAt=now_iso(),
        )
        put_event(case_id, "ASSIGNED", "dispatch", {
            "patrolId": selection["patrolId"],
            "score": selection["score"],
            "etaMinutes": selection["etaMinutes"],
            "distanceKm": selection["distanceKm"],
            "radiusKm": radius,
            "ranked": selection["ranked"][:3],
        })
    else:
        update_case(case_id, baseRadiusKm=radius, currentRadiusKm=radius, updatedAt=now_iso())
        put_event(case_id, "DISPATCH_FAILED", "dispatch", {"radiusKm": radius, "reason": "no eligible patrol"})
    return out
