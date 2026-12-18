"""Per-client rate limit for anonymous routes. Counters live in Settings with a TTL."""
import time

from botocore.exceptions import ClientError

from .db import now_iso


class RateLimitExceeded(Exception):
    def __init__(self, retry_after):
        super().__init__("rate limit exceeded")
        self.retry_after = retry_after


def client_ip(event):
    headers = {str(k).lower(): v for k, v in (event.get("headers") or {}).items()}
    forwarded = headers.get("x-forwarded-for")
    if forwarded:
        return str(forwarded).split(",")[0].strip()
    return (((event.get("requestContext") or {}).get("http") or {}).get("sourceIp")) or "unknown"


def enforce_rate_limit(client_id, limit_per_minute, table):
    """Raises RateLimitExceeded when the client passes the per-minute limit."""
    now = int(time.time())
    window = now // 60
    key = f"ratelimit#{client_id}#{window}"
    try:
        resp = table.update_item(
            Key={"key": key},
            UpdateExpression="ADD #c :one SET #t = :ttl, updatedAt = :now",
            ExpressionAttributeNames={"#c": "count", "#t": "ttl"},
            ExpressionAttributeValues={":one": 1, ":ttl": now + 120, ":now": now_iso()},
            ReturnValues="ALL_NEW",
        )
        count = int(resp.get("Attributes", {}).get("count", 0))
    except ClientError as exc:  # fail open so a counter error never blocks a report
        print(f"rate limit counter failed, allowing request: {exc}")
        return
    if limit_per_minute > 0 and count > limit_per_minute:
        raise RateLimitExceeded(60 - (now % 60))
