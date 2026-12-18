"""Step Functions Triage task: Bedrock Converse on photo + note, schema check, retry, fallback."""
import os

import boto3

from np_common.config import MAX_UPLOAD_BYTES
from np_common.db import get_case, settings
from np_common.triage_rules import default_fallback
from np_common.triage_service import triage_with_fallback

FORMATS = {"jpg": "jpeg", "jpeg": "jpeg", "png": "png", "webp": "webp"}


def load_image(photo_key):
    if not photo_key:
        return None, "jpeg"
    ext = photo_key.rsplit(".", 1)[-1].lower() if "." in photo_key else "jpeg"
    fmt = FORMATS.get(ext, "jpeg")
    try:
        obj = boto3.client("s3").get_object(Bucket=os.environ["PHOTO_BUCKET"], Key=photo_key)
        data = obj["Body"].read(MAX_UPLOAD_BYTES + 1)
        if len(data) > MAX_UPLOAD_BYTES:
            print(f"photo {photo_key} exceeds size limit, triaging note only")
            return None, fmt
        return data, fmt
    except Exception as exc:
        print(f"could not load photo {photo_key}: {exc}")
        return None, fmt


def handler(event, context):
    case_id = event.get("caseId")
    if not case_id:
        raise ValueError("caseId is required")
    if event.get("forceFallback"):
        fallback = default_fallback()
        fallback["caseId"] = case_id
        return fallback

    case = get_case(case_id)
    if not case:
        raise ValueError(f"case {case_id} not found")
    cfg = settings()
    image_bytes, image_format = load_image(case.get("photoKey"))
    client = boto3.client("bedrock-runtime")
    model_id = cfg.get("bedrockModelId") or os.environ.get("BEDROCK_MODEL_ID", "amazon.nova-lite-v1:0")
    result, problems = triage_with_fallback(client, model_id, case.get("note") or "", image_bytes, image_format)
    if problems:
        print("triage notes:", problems)
    result["caseId"] = case_id
    return result
