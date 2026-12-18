"""DynamoDB helpers shared by Lambda functions."""
import os
import time
import uuid
from datetime import datetime, timezone

import boto3

from .config import load_settings, plain, to_ddb

_dynamo = None


def dynamo():
    global _dynamo
    if _dynamo is None:
        _dynamo = boto3.resource("dynamodb")
    return _dynamo


def now_iso():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def cases_table():
    return dynamo().Table(os.environ["CASE_TABLE"])


def patrols_table():
    return dynamo().Table(os.environ["PATROL_TABLE"])


def events_table():
    return dynamo().Table(os.environ["EVENT_TABLE"])


def settings_table():
    return dynamo().Table(os.environ["SETTINGS_TABLE"])


def settings():
    return load_settings(settings_table())


def _scan(table):
    items, kwargs = [], {}
    while True:
        resp = table.scan(**kwargs)
        items.extend(resp.get("Items", []))
        if "LastEvaluatedKey" not in resp:
            break
        kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]
    return [plain(i) for i in items]


def scan_cases():
    return _scan(cases_table())


def list_patrols():
    return _scan(patrols_table())


def get_case(case_id):
    if not case_id:
        return None
    item = cases_table().get_item(Key={"caseId": case_id}).get("Item")
    return plain(item) if item else None


def put_case(item):
    cases_table().put_item(Item=to_ddb(item))


def put_patrol(item):
    patrols_table().put_item(Item=to_ddb(item))


def get_patrol(patrol_id):
    if not patrol_id:
        return None
    item = patrols_table().get_item(Key={"patrolId": patrol_id}).get("Item")
    return plain(item) if item else None


def update_case(case_id, **fields):
    clean = {k: v for k, v in fields.items() if v is not None}
    if not clean:
        return None
    names, values, sets = {}, {}, []
    for idx, (key, value) in enumerate(clean.items()):
        nk, vk = f"#f{idx}", f":v{idx}"
        names[nk] = key
        values[vk] = to_ddb(value)
        sets.append(f"{nk} = {vk}")
    resp = cases_table().update_item(
        Key={"caseId": case_id},
        UpdateExpression="SET " + ", ".join(sets),
        ExpressionAttributeNames=names,
        ExpressionAttributeValues=values,
        ReturnValues="ALL_NEW",
    )
    return plain(resp.get("Attributes"))


def put_event(case_id, event_type, actor, detail=None):
    from .config import DEFAULTS

    ts = now_iso()
    ttl_days = int(os.environ.get("EVENT_TTL_DAYS", DEFAULTS["eventTtlDays"]))
    item = {
        "caseId": case_id,
        "timestamp": f"{ts}#{uuid.uuid4().hex[:6]}",
        "eventType": event_type,
        "actor": actor or "system",
        "createdAt": ts,
        "ttl": int(time.time()) + ttl_days * 86400,
    }
    if detail is not None:
        item["detail"] = detail
    events_table().put_item(Item=to_ddb(item))


def put_setting(table, key, value):
    table.put_item(Item={"key": key, "value": to_ddb(value), "updatedAt": now_iso()})
