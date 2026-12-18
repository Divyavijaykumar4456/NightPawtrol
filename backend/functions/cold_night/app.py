"""Hourly cold-night check: Open-Meteo forecast minimum, Settings flag, roster SNS alert."""
import json
import os
import time
import urllib.parse
import urllib.request

from np_common.activation import decide_activation
from np_common.alerts import publish_alert
from np_common.db import now_iso, put_setting, settings, settings_table


def fetch_min_temp(lat, lon, timeout=6):
    query = urllib.parse.urlencode({
        "latitude": f"{lat:.4f}",
        "longitude": f"{lon:.4f}",
        "daily": "temperature_2m_min",
        "forecast_days": "2",
        "timezone": "auto",
    })
    url = f"https://api.open-meteo.com/v1/forecast?{query}"
    request = urllib.request.Request(url, headers={"User-Agent": "NightPatrolDemo/1.0"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        data = json.loads(response.read().decode("utf-8"))
    values = (data.get("daily") or {}).get("temperature_2m_min") or []
    temps = [float(v) for v in values if v is not None]
    if not temps:
        raise ValueError("no temperature values in weather response")
    return min(temps)


def handler(event, context):
    cfg = settings()
    table = settings_table()
    lat = float(os.environ.get("ZONE_LAT", "12.9716"))
    lon = float(os.environ.get("ZONE_LON", "77.5946"))
    threshold = float(cfg.get("coldThresholdC", 2.0))
    checked_at = now_iso()
    try:
        min_temp = fetch_min_temp(lat, lon)
    except Exception as exc:
        print(f"cold-night weather check failed: {exc}")
        put_setting(table, "lastColdCheck", {
            "checkedAt": checked_at, "ok": False, "error": str(exc)[:200], "thresholdC": threshold,
        })
        return {"ok": False, "error": str(exc)}
    was_active = bool(cfg.get("activeTonight", False))
    active, held = decide_activation(min_temp, threshold, was_active,
                                     cfg.get("coldNightOverrideUntil"), time.time())
    if not held:
        put_setting(table, "activeTonight", active)
    put_setting(table, "lastColdCheck", {
        "checkedAt": checked_at, "ok": True, "minTempC": min_temp, "thresholdC": threshold,
        "activeTonight": active, "heldByCoordinator": held, "source": "Open-Meteo",
    })
    if active and not was_active:
        app_url = os.environ.get("WEB_APP_URL", "").rstrip("/")
        message = "\n".join([
            f"Forecast minimum temperature is {min_temp:.1f} C, below the configured threshold of {threshold:.1f} C.",
            "Cold-night activation is ON. The patrol is active tonight.",
            f"Public report page: {app_url}/",
            "The threshold is a configurable default, not a validated safety figure.",
        ])
        try:
            publish_alert("roster", "Night Patrol: cold-night activation", message)
        except Exception as exc:
            print(f"roster alert failed: {exc}")
    return {"ok": True, "minTempC": min_temp, "thresholdC": threshold, "activeTonight": active}
