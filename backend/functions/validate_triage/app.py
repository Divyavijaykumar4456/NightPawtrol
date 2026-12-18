"""Step Functions ValidateTriage task: strict validation, rule layer, save and set status."""
from np_common.db import get_case, now_iso, put_event, update_case
from np_common.triage_rules import finalize_triage


def handler(event, context):
    case_id = event.get("caseId")
    if not case_id:
        raise ValueError("caseId is required")
    case = get_case(case_id)
    if not case:
        raise ValueError(f"case {case_id} not found")

    result, errors = finalize_triage(event.get("triage") or {})
    if errors:
        print(f"triage validation fallback for {case_id}: {errors}")

    status = "TRIAGED" if result["isAnimal"] else "FALSE_REPORT"
    update_case(
        case_id,
        status=status,
        species=result["species"],
        conditionTags=result["conditionTags"],
        urgency=result["urgency"],
        needsKit=result["needsKit"],
        firstAidNote=result["firstAidNote"],
        confidence=result["confidence"],
        triageSource=result["triageSource"],
        unverified=result["unverified"],
        isAnimal=result["isAnimal"],
        updatedAt=now_iso(),
    )
    put_event(case_id, status, f"triage:{result['triageSource']}", {
        "urgency": result["urgency"],
        "species": result["species"],
        "conditionTags": result["conditionTags"],
        "needsKit": result["needsKit"],
        "unverified": result["unverified"],
    })
    return {
        "caseId": case_id,
        "status": status,
        "isAnimal": result["isAnimal"],
        "species": result["species"],
        "conditionTags": result["conditionTags"],
        "urgency": result["urgency"],
        "needsKit": result["needsKit"],
        "firstAidNote": result["firstAidNote"],
        "confidence": result["confidence"],
        "triageSource": result["triageSource"],
        "unverified": result["unverified"],
    }
