"""POST /upload-url: pre-signed S3 upload target with type and size limits. Anonymous + throttled."""
import os
import uuid
from datetime import datetime, timezone

from np_common.config import ALLOWED_IMAGE_TYPES, MAX_UPLOAD_BYTES
from np_common.db import settings, settings_table
from np_common.http import bad_request, json_response, parse_body
from np_common.ratelimit import RateLimitExceeded, client_ip, enforce_rate_limit
from np_common.s3client import s3

def handler(event, context):
    cfg = settings()
    try:
        enforce_rate_limit(client_ip(event), int(cfg.get("rateLimitPerMinute", 20)), settings_table())
    except RateLimitExceeded as exc:
        return json_response(429, {"error": "Too many requests. Wait a minute and try again."},
                             {"Retry-After": str(exc.retry_after)})

    try:
        body = parse_body(event)
    except ValueError as exc:
        return bad_request(str(exc))

    content_type = str(body.get("contentType") or "").lower().strip()
    if content_type not in ALLOWED_IMAGE_TYPES:
        return bad_request("Photo must be JPEG, PNG or WebP.")

    day = datetime.now(timezone.utc).strftime("%Y%m%d")
    photo_key = f"photos/{day}/{uuid.uuid4().hex}.{ALLOWED_IMAGE_TYPES[content_type]}"
    presigned = s3().generate_presigned_post(
        Bucket=os.environ["PHOTO_BUCKET"],
        Key=photo_key,
        Fields={"Content-Type": content_type},
        Conditions=[
            {"Content-Type": content_type},
            ["content-length-range", 1, MAX_UPLOAD_BYTES],
        ],
        ExpiresIn=300,
    )
    return json_response(200, {
        "uploadUrl": presigned["url"],
        "fields": presigned["fields"],
        "photoKey": photo_key,
        "maxBytes": MAX_UPLOAD_BYTES,
        "expiresInSeconds": 300,
    })
