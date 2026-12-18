"""Seed data for the demo. Everything seeded is marked simulated=True."""
import os
from datetime import datetime, timedelta, timezone

import boto3

from np_common.config import DEFAULTS
from np_common.db import put_case, put_event, put_patrol

HERE = os.path.dirname(os.path.abspath(__file__))
PHOTO_DIR = os.path.join(HERE, "demo_photos")
FULL_KIT = ["blanket", "straw", "heat pack", "carrier", "milk replacer", "first aid"]

PHOTOS = {
    "dog_box.png": "AI-generated illustration: small wet dog in a cardboard box on a cold night",
    "kitten_street.png": "AI-generated illustration: tiny kitten alone near a bus stop at night",
    "cow_street.png": "AI-generated illustration: thin cow standing in the rain near an empty lot at night",
    "bird_ground.png": "AI-generated illustration: injured pigeon sitting on a pavement at night",
}


def _iso(dt):
    return dt.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _center():
    return float(os.environ.get("ZONE_LAT", "12.9716")), float(os.environ.get("ZONE_LON", "77.5946"))


def seed_patrols(lat0, lon0, zone):
    patrols = [
        {
            "patrolId": "patrol-1", "name": "Patrol Team 1 - North", "zone": zone,
            "lat": round(lat0 + 0.012, 6), "lon": round(lon0 + 0.004, 6),
            "status": "available", "kit": list(FULL_KIT), "activeCases": 0,
            "onShift": True, "simulated": True,
        },
        {
            "patrolId": "patrol-2", "name": "Patrol Team 2 - East", "zone": zone,
            "lat": round(lat0 + 0.002, 6), "lon": round(lon0 + 0.018, 6),
            "status": "available", "kit": ["blanket", "first aid", "carrier", "heat pack"],
            "activeCases": 0, "onShift": True, "simulated": True,
        },
        {
            "patrolId": "patrol-3", "name": "Patrol Team 3 - Market", "zone": zone,
            "lat": round(lat0 - 0.006, 6), "lon": round(lon0 + 0.009, 6),
            "status": "busy", "kit": list(FULL_KIT), "activeCases": 1,
            "onShift": True, "simulated": True,
        },
        {
            "patrolId": "patrol-4", "name": "Patrol Team 4 - Off shift", "zone": zone,
            "lat": round(lat0 - 0.013, 6), "lon": round(lon0 - 0.010, 6),
            "status": "off", "kit": ["blanket", "first aid"], "activeCases": 0,
            "onShift": False, "simulated": True,
        },
    ]
    for patrol in patrols:
        put_patrol(patrol)
    return patrols


def seed_cases(lat0, lon0):
    now = datetime.now(timezone.utc)

    def at(minutes_ago):
        return _iso(now - timedelta(minutes=minutes_ago))

    cases = [
        {
            "caseId": "seed-case-1", "zone": os.environ.get("ZONE", "zone-central"),
            "status": "RESOLVED", "createdAt": at(180), "updatedAt": at(150), "acceptedAt": at(170),
            "resolvedAt": at(150), "lat": round(lat0 + 0.004, 6), "lon": round(lon0 + 0.003, 6),
            "photoKey": "demo/dog_box.png", "photoName": "dog_box.png",
            "note": "Small dog hiding in a cardboard box, fur is wet.",
            "species": "dog", "conditionTags": ["soaked", "shivering"], "urgency": 4,
            "needsKit": ["blanket", "heat pack"],
            "firstAidNote": "Move the animal to a dry, sheltered spot and cover it with a blanket. Contact a local vet or rescue group if it stays weak.",
            "confidence": 0.86, "triageSource": "ai", "unverified": False, "isAnimal": True,
            "assignedPatrolId": "patrol-1", "etaMinutes": 6, "escalationLevel": 0,
            "outcome": "Warmed and handed to a local rescuer.", "simulated": True,
        },
        {
            "caseId": "seed-case-2", "zone": os.environ.get("ZONE", "zone-central"),
            "status": "RESOLVED", "createdAt": at(300), "updatedAt": at(270), "acceptedAt": at(293),
            "resolvedAt": at(270), "lat": round(lat0 - 0.005, 6), "lon": round(lon0 + 0.006, 6),
            "photoKey": "demo/kitten_street.png", "photoName": "kitten_street.png",
            "note": "Tiny kitten alone near the bus stop, shivering.",
            "species": "cat", "conditionTags": ["newborn", "shivering"], "urgency": 4,
            "needsKit": ["heat pack", "milk replacer", "carrier"],
            "firstAidNote": "Keep the kitten warm and do not feed a cold kitten. Call a vet or an experienced rescuer for newborn care.",
            "confidence": 0.81, "triageSource": "ai", "unverified": False, "isAnimal": True,
            "assignedPatrolId": "patrol-2", "etaMinutes": 5, "escalationLevel": 0,
            "outcome": "Taken to a partner vet for a check-up.", "simulated": True,
        },
        {
            "caseId": "seed-case-3", "zone": os.environ.get("ZONE", "zone-central"),
            "status": "RESOLVED", "createdAt": at(420), "updatedAt": at(390), "acceptedAt": at(414),
            "resolvedAt": at(390), "lat": round(lat0 + 0.009, 6), "lon": round(lon0 - 0.004, 6),
            "photoKey": "demo/bird_ground.png", "photoName": "bird_ground.png",
            "note": "Bird sitting on the pavement, one wing looks hurt.",
            "species": "bird", "conditionTags": ["injured"], "urgency": 4,
            "needsKit": ["first aid", "carrier"],
            "firstAidNote": "Place the bird in a quiet, dark carrier without handling the wing. Contact a wildlife rescuer or vet.",
            "confidence": 0.77, "triageSource": "ai", "unverified": False, "isAnimal": True,
            "assignedPatrolId": "patrol-3", "etaMinutes": 7, "escalationLevel": 0,
            "outcome": "Placed in a safe carrier and handed to a rescuer.", "simulated": True,
        },
        {
            "caseId": "seed-case-4", "zone": os.environ.get("ZONE", "zone-central"),
            "status": "UNSAFE", "createdAt": at(120), "updatedAt": at(110), "acceptedAt": at(116),
            "lat": round(lat0 - 0.011, 6), "lon": round(lon0 + 0.002, 6),
            "photoKey": "demo/dog_box.png", "photoName": "dog_box.png",
            "note": "Dog growling near the market entrance.",
            "species": "dog", "conditionTags": ["aggressive"], "urgency": 2,
            "needsKit": ["first aid"],
            "firstAidNote": "Do not approach an aggressive dog. Keep people away and call a trained rescuer.",
            "confidence": 0.7, "triageSource": "ai", "unverified": False, "isAnimal": True,
            "assignedPatrolId": "patrol-1", "etaMinutes": 8, "escalationLevel": 0,
            "outcome": "Scene unsafe. Patrol kept a safe distance and informed the coordinator.", "simulated": True,
        },
        {
            "caseId": "seed-case-5", "zone": os.environ.get("ZONE", "zone-central"),
            "status": "FALSE_REPORT", "createdAt": at(240), "updatedAt": at(230),
            "lat": round(lat0 + 0.002, 6), "lon": round(lon0 + 0.014, 6),
            "photoKey": None, "note": "Something moving near the bins, not sure what it is.",
            "species": "unknown", "conditionTags": ["unclear"], "urgency": 1,
            "needsKit": [],
            "firstAidNote": "Check the area from a safe distance before anyone approaches.",
            "confidence": 0.55, "triageSource": "ai", "unverified": False, "isAnimal": False,
            "assignedPatrolId": "patrol-2", "etaMinutes": 4, "escalationLevel": 0,
            "outcome": "No animal was found at the location.", "simulated": True,
        },
        {
            "caseId": "seed-case-6", "zone": os.environ.get("ZONE", "zone-central"),
            "status": "ESCALATED", "createdAt": at(40), "updatedAt": at(20),
            "lat": round(lat0 - 0.008, 6), "lon": round(lon0 - 0.012, 6),
            "photoKey": "demo/cow_street.png", "photoName": "cow_street.png",
            "note": "Thin cow standing in the rain near the empty lot, shaking.",
            "species": "cow", "conditionTags": ["soaked", "thin"], "urgency": 4,
            "needsKit": ["blanket", "straw"],
            "firstAidNote": "Offer dry bedding and a windbreak only if it is safe to do so. Call a vet or cattle rescue group.",
            "confidence": 0.72, "triageSource": "ai", "unverified": False, "isAnimal": True,
            "assignedPatrolId": None, "etaMinutes": None, "escalationLevel": 2,
            "outcome": None, "simulated": True,
        },
        {
            "caseId": "seed-case-7", "zone": os.environ.get("ZONE", "zone-central"),
            "status": "TRIAGED", "createdAt": at(2), "updatedAt": at(2),
            "lat": round(lat0 + 0.007, 6), "lon": round(lon0 + 0.008, 6),
            "photoKey": "demo/kitten_street.png", "photoName": "kitten_street.png",
            "note": "Very small kitten crying under a parked scooter.",
            "species": "cat", "conditionTags": ["newborn"], "urgency": 4,
            "needsKit": ["heat pack", "milk replacer", "carrier"],
            "firstAidNote": "Keep the kitten warm and away from wind. Call a vet or rescuer for newborn care.",
            "confidence": 0.83, "triageSource": "ai", "unverified": False, "isAnimal": True,
            "assignedPatrolId": None, "etaMinutes": None, "escalationLevel": 0,
            "outcome": None, "simulated": True,
        },
    ]
    ttl_days = int(DEFAULTS["caseTtlDays"])
    for case in cases:
        photo_name = case.pop("photoName", None)
        case["ttl"] = int((now + timedelta(days=ttl_days)).timestamp())
        case["baseRadiusKm"] = DEFAULTS["searchRadiusKm"]
        case["currentRadiusKm"] = DEFAULTS["searchRadiusKm"] * (DEFAULTS["widenFactor"] if case["escalationLevel"] >= 1 else 1)
        case["cachedDemoTriage"] = True
        if not case.get("photoKey"):
            case.pop("photoKey", None)
        put_case(case)
        history = ["REPORTED", "TRIAGED"]
        if case.get("assignedPatrolId"):
            history.append("ASSIGNED")
        if case.get("acceptedAt"):
            history.extend(["ACCEPTED", "EN_ROUTE", "ON_SCENE"])
        if case["status"] in ("RESOLVED", "UNSAFE", "FALSE_REPORT"):
            history.append(case["status"])
        elif case["status"] == "ESCALATED":
            history.extend(["ESCALATION_WIDENED", "ESCALATED"])
        for idx, event_type in enumerate(history):
            put_event(case["caseId"], event_type, "seed:simulated", {"step": idx + 1, "simulated": True})
    return cases


def upload_seed_photos():
    bucket = os.environ.get("PHOTO_BUCKET")
    if not bucket:
        return []
    client = boto3.client("s3")
    uploaded = []
    for name, description in PHOTOS.items():
        path = os.path.join(PHOTO_DIR, name)
        if not os.path.isfile(path):
            continue
        with open(path, "rb") as fh:
            client.put_object(Bucket=bucket, Key=f"demo/{name}", Body=fh.read(),
                              ContentType="image/png", Metadata={"description": description})
        uploaded.append(name)
    return uploaded


def seed_all():
    lat0, lon0 = _center()
    zone = os.environ.get("ZONE", "zone-central")
    photos = upload_seed_photos()
    patrols = seed_patrols(lat0, lon0, zone)
    cases = seed_cases(lat0, lon0)
    return {
        "patrols": len(patrols),
        "cases": len(cases),
        "photosUploaded": len(photos),
        "simulated": True,
        "note": "All seeded patrols and cases are simulated demo data. Seed triage results are pre-written fixtures, not live Bedrock calls.",
    }
