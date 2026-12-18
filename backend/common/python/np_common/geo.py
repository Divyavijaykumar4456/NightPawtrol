"""Distance, privacy rounding, ETA estimate and simulated movement helpers."""
import math

EARTH_RADIUS_KM = 6371.0


def haversine_km(lat1, lon1, lat2, lon2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dlon / 2) ** 2
    return 2 * EARTH_RADIUS_KM * math.asin(min(1.0, math.sqrt(a)))


def round_coords(lat, lon, digits=2):
    """Public status shows a rounded location only."""
    return round(float(lat), digits), round(float(lon), digits)


def eta_minutes(distance_km, speed_kmh, buffer_minutes=0.0):
    """Approximate ETA from straight-line distance and an assumed speed. Labelled as an estimate."""
    if speed_kmh <= 0:
        return 0
    return max(1, int(round(distance_km / speed_kmh * 60.0 + buffer_minutes)))


def move_toward(lat, lon, target_lat, target_lon, step_km):
    """Move a simulated patrol toward a target. Returns (lat, lon, arrived)."""
    distance = haversine_km(lat, lon, target_lat, target_lon)
    if distance == 0 or distance <= step_km:
        return float(target_lat), float(target_lon), True
    frac = step_km / distance
    return round(lat + (target_lat - lat) * frac, 6), round(lon + (target_lon - lon) * frac, 6), False
