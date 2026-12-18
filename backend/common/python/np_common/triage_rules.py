"""Strict triage schema validation, rule layer and rule-based fallback."""
import re

SPECIES = ("dog", "cat", "cow", "bird", "other", "unknown")
CONDITION_TAGS = (
    "newborn", "injured", "soaked", "shivering", "thin",
    "trapped", "aggressive", "healthy", "unclear",
)
KIT_ITEMS = ("blanket", "straw", "heat pack", "carrier", "milk replacer", "first aid")
RAISING_TAGS = ("newborn", "injured", "soaked")
URGENCY_FLOOR = 4
MAX_NOTE_CHARS = 500
FIELDS = ("isAnimal", "species", "conditionTags", "urgency", "needsKit", "firstAidNote", "confidence")


def _is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def sanitize_note(note):
    if note is None:
        return ""
    return str(note).strip()[:MAX_NOTE_CHARS]


def validate_triage_output(data):
    """Validate model output against the schema. Returns (ok, errors, cleaned)."""
    errors = []
    if not isinstance(data, dict):
        return False, ["output must be a JSON object"], None

    is_animal = data.get("isAnimal")
    if not isinstance(is_animal, bool):
        errors.append("isAnimal must be a boolean")

    species = data.get("species")
    if species not in SPECIES:
        errors.append("species must be one of: " + ", ".join(SPECIES))

    tags = data.get("conditionTags")
    if not isinstance(tags, list) or any(not isinstance(t, str) or t not in CONDITION_TAGS for t in tags):
        errors.append("conditionTags must be a list of allowed tags")

    urgency = data.get("urgency")
    if isinstance(urgency, bool) or not isinstance(urgency, int) or not 1 <= urgency <= 5:
        errors.append("urgency must be an integer from 1 to 5")

    kit = data.get("needsKit")
    if not isinstance(kit, list) or any(not isinstance(k, str) or k not in KIT_ITEMS for k in kit):
        errors.append("needsKit must be a list of allowed kit items")

    note = data.get("firstAidNote")
    if not isinstance(note, str) or not note.strip() or len(note.strip()) > 400:
        errors.append("firstAidNote must be a short non-empty string")
    else:
        sentences = [s for s in re.split(r"(?<=[.!?])\s+", note.strip()) if s.strip()]
        if len(sentences) > 2:
            errors.append("firstAidNote must be one or two sentences")

    confidence = data.get("confidence")
    if not _is_number(confidence) or not 0 <= float(confidence) <= 1:
        errors.append("confidence must be a number from 0 to 1")

    if errors:
        return False, errors, None

    cleaned = {
        "isAnimal": is_animal,
        "species": species,
        "conditionTags": list(dict.fromkeys(tags)),
        "urgency": int(urgency),
        "needsKit": list(dict.fromkeys(kit)),
        "firstAidNote": note.strip(),
        "confidence": round(float(confidence), 3),
    }
    return True, [], cleaned


def apply_rule_layer(triage):
    """Deterministic rules that run after validation. Never lowers urgency."""
    out = dict(triage)
    tags = list(out.get("conditionTags") or [])
    if any(tag in RAISING_TAGS for tag in tags):
        out["urgency"] = max(int(out.get("urgency", 1)), URGENCY_FLOOR)
    return out


def default_fallback():
    """Conservative rule-based default triage when the model fails."""
    return {
        "isAnimal": True,
        "species": "unknown",
        "conditionTags": ["unclear"],
        "urgency": 3,
        "needsKit": ["blanket"],
        "firstAidNote": "Keep a safe distance and keep the animal warm only if it is safe to do so. Contact a local vet or rescue group for help.",
        "confidence": 0.0,
        "triageSource": "fallback",
        "unverified": True,
    }


def finalize_triage(raw):
    """Validate already parsed triage data, apply the rule layer, or return the fallback."""
    ok, errors, cleaned = validate_triage_output(raw)
    if not ok:
        return default_fallback(), errors
    out = apply_rule_layer(cleaned)
    if isinstance(raw, dict) and raw.get("triageSource") == "fallback":
        out["triageSource"] = "fallback"
        out["unverified"] = True
    else:
        out["triageSource"] = "ai"
        out["unverified"] = False
    return out, []
