"""API Gateway helpers: JSON responses, body parsing, Cognito claims."""
import base64
import json
import re


def json_response(status_code, body, headers=None):
    out_headers = {"Content-Type": "application/json", "Cache-Control": "no-store"}
    if headers:
        out_headers.update(headers)
    return {"statusCode": int(status_code), "headers": out_headers, "body": json.dumps(body, default=str)}


def bad_request(message):
    return json_response(400, {"error": message})


def parse_body(event):
    raw = event.get("body")
    if raw is None or raw == "":
        return {}
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode("utf-8")
    if isinstance(raw, dict):
        return raw
    try:
        data = json.loads(raw)
    except (ValueError, TypeError):
        raise ValueError("Invalid JSON body")
    if not isinstance(data, dict):
        raise ValueError("Body must be a JSON object")
    return data


def route_key(event):
    if event.get("routeKey"):
        return event["routeKey"]
    method = ((event.get("requestContext") or {}).get("http") or {}).get("method") or "GET"
    return f"{method} {event.get('rawPath') or '/'}"


def claims(event):
    return ((((event.get("requestContext") or {}).get("authorizer") or {}).get("jwt") or {}).get("claims")) or {}


def parse_groups(raw):
    if not raw:
        return set()
    if isinstance(raw, (list, tuple, set)):
        return {str(g).strip() for g in raw if str(g).strip()}
    text = str(raw).strip()
    if text.startswith("["):
        try:
            parsed = json.loads(text.replace("'", '"'))
            if isinstance(parsed, list):
                return {str(g).strip() for g in parsed if str(g).strip()}
        except ValueError:
            pass
    text = text.strip("[]")
    return {part.strip().strip("\"'") for part in re.split(r"[,\s]+", text) if part.strip()}


def caller_groups(event):
    return parse_groups(claims(event).get("cognito:groups"))


def caller_name(event):
    c = claims(event)
    return c.get("cognito:username") or c.get("username") or ""
