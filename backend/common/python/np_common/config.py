"""Configuration. Every threshold, weight, timeout and model ID lives here or in the Settings table."""
import json
import os
from decimal import Decimal

MAX_UPLOAD_BYTES = 5 * 1024 * 1024
ALLOWED_IMAGE_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
DEFAULT_WEIGHTS = {"proximity": 0.5, "availability": 0.25, "kit": 0.25}

DEFAULTS = {
    "searchRadiusKm": 3.0,
    "widenFactor": 2.0,
    "patrolSpeedKmh": 25.0,
    "etaBufferMinutes": 2.0,
    "weights": dict(DEFAULT_WEIGHTS),
    "coldThresholdC": 2.0,
    "bedrockModelId": "amazon.nova-lite-v1:0",
    "activeTonight": False,
    "coldNightOverrideHours": 12,
    "maxActiveCasesForAvailability": 2,
    "duplicateRadiusMeters": 200,
    "duplicateWindowMinutes": 20,
    "rateLimitPerMinute": 20,
    "escalationTimeoutSeconds": 90,
    "caseTtlDays": 14,
    "eventTtlDays": 30,
    "simulateStepKm": 0.25,
}

_ENV_MAP = {
    "SEARCH_RADIUS_KM": ("searchRadiusKm", float),
    "WIDEN_FACTOR": ("widenFactor", float),
    "PATROL_SPEED_KMH": ("patrolSpeedKmh", float),
    "COLD_THRESHOLD_C": ("coldThresholdC", float),
    "BEDROCK_MODEL_ID": ("bedrockModelId", str),
    "RATE_LIMIT_PER_MINUTE": ("rateLimitPerMinute", int),
    "ESCALATION_TIMEOUT_SECONDS": ("escalationTimeoutSeconds", int),
    "MAX_ACTIVE_CASES": ("maxActiveCasesForAvailability", int),
    "SIMULATE_STEP_KM": ("simulateStepKm", float),
}


def env_overrides():
    out = {}
    for env_name, (key, cast) in _ENV_MAP.items():
        raw = os.environ.get(env_name)
        if raw:
            try:
                out[key] = cast(raw)
            except ValueError:
                pass
    raw_weights = os.environ.get("WEIGHTS")
    if raw_weights:
        try:
            w = json.loads(raw_weights)
            out["weights"] = {k: float(w[k]) for k in DEFAULT_WEIGHTS if k in w}
        except (ValueError, TypeError):
            pass
    return out


def default_settings():
    settings = dict(DEFAULTS)
    settings["weights"] = dict(DEFAULT_WEIGHTS)
    settings.update(env_overrides())
    return settings


def plain(value):
    """Convert DynamoDB Decimal values to plain Python numbers."""
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    if isinstance(value, dict):
        return {k: plain(v) for k, v in value.items()}
    if isinstance(value, list):
        return [plain(v) for v in value]
    return value


def to_ddb(value):
    """Convert floats to Decimal so boto3 can store them."""
    if isinstance(value, bool) or value is None or isinstance(value, (str, int, Decimal)):
        return value
    if isinstance(value, float):
        return Decimal(str(value))
    if isinstance(value, dict):
        return {k: to_ddb(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [to_ddb(v) for v in value]
    return value


def load_settings(settings_table=None):
    settings = default_settings()
    if settings_table is not None:
        try:
            items = []
            kwargs = {}
            while True:
                resp = settings_table.scan(**kwargs)
                items.extend(resp.get("Items", []))
                if "LastEvaluatedKey" not in resp:
                    break
                kwargs["ExclusiveStartKey"] = resp["LastEvaluatedKey"]
            for item in items:
                key = item.get("key")
                if key and not str(key).startswith("ratelimit#"):
                    settings[key] = plain(item.get("value"))
        except Exception as exc:  # keep defaults if Settings cannot be read
            print(f"Settings read failed, using environment defaults: {exc}")
    return settings
