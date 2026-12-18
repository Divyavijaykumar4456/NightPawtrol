"""Simulated patrol movement. Only patrols marked simulated move."""
from decimal import Decimal

from .config import plain
from .db import list_patrols, now_iso, patrols_table, scan_cases, settings
from .geo import move_toward

ACTIVE_STATUSES = ("ASSIGNED", "ACCEPTED", "EN_ROUTE")


def move_simulated_patrols():
    cfg = settings()
    step_km = float(cfg.get("simulateStepKm", 0.25))
    patrols = list_patrols()
    cases = scan_cases()
    moved = []
    for patrol in patrols:
        if not patrol.get("simulated") or not patrol.get("onShift"):
            continue
        if patrol.get("lat") is None or patrol.get("lon") is None:
            continue
        mine = [
            c for c in cases
            if c.get("assignedPatrolId") == patrol["patrolId"]
            and c.get("status") in ACTIVE_STATUSES
            and c.get("lat") is not None and c.get("lon") is not None
        ]
        if not mine:
            continue
        target = sorted(mine, key=lambda c: c.get("createdAt") or "")[0]
        new_lat, new_lon, arrived = move_toward(
            float(patrol["lat"]), float(patrol["lon"]),
            float(target["lat"]), float(target["lon"]), step_km,
        )
        patrols_table().update_item(
            Key={"patrolId": patrol["patrolId"]},
            UpdateExpression="SET lat = :lat, lon = :lon, updatedAt = :now",
            ExpressionAttributeValues={":lat": Decimal(str(new_lat)), ":lon": Decimal(str(new_lon)), ":now": now_iso()},
        )
        moved.append({"patrolId": patrol["patrolId"], "lat": new_lat, "lon": new_lon,
                      "arrived": bool(arrived), "simulated": True})
    return {"moved": len(moved), "patrols": moved, "simulated": True}
