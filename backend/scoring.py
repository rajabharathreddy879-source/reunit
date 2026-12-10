"""Match scoring: blends text, image, category, location and time signals."""
from __future__ import annotations

import json
from datetime import datetime

from .textsim import text_similarity
from .vision import image_similarity

WEIGHTS = {
    "text": 0.40,
    "image": 0.25,
    "category": 0.15,
    "location": 0.10,
    "time": 0.10,
}

CATEGORY_GROUPS = {
    "electronics": {"electronics"},
    "wallet": {"wallet", "id_card"},
    "id_card": {"id_card", "wallet"},
    "keys": {"keys"},
    "bag": {"bag"},
    "clothing": {"clothing"},
    "book": {"book"},
    "other": {"other"},
}


def category_similarity(a: str, b: str) -> float:
    a, b = (a or "other").lower(), (b or "other").lower()
    if a == b:
        return 1.0
    if b in CATEGORY_GROUPS.get(a, {a}):
        return 0.5
    return 0.0


def location_similarity(a: str, b: str) -> float:
    from .textsim import jaccard, tokenize
    ta, tb = tokenize(a), tokenize(b)
    if not ta or not tb:
        return 0.3  # unknown locations stay neutral-low
    return jaccard(ta, tb)


def time_similarity(a: str | None, b: str | None, horizon_days: int = 30) -> float:
    if not a or not b:
        return 0.5
    try:
        da = datetime.fromisoformat(a.replace("Z", "+00:00"))
        db = datetime.fromisoformat(b.replace("Z", "+00:00"))
    except ValueError:
        return 0.5
    # browser datetime-local inputs are naive; seeded timestamps are UTC-aware
    if (da.tzinfo is None) != (db.tzinfo is None):
        da, db = da.replace(tzinfo=None), db.replace(tzinfo=None)
    days = abs((da - db).total_seconds()) / 86400
    return max(0.0, 1.0 - days / horizon_days)


def _fingerprint(item: dict) -> dict | None:
    if not item.get("phash"):
        return None
    return {"phash": item["phash"], "color": item.get("color_vec")}


def match_score(lost: dict, found: dict) -> dict:
    """Return {'total': float, 'breakdown': {...}} comparing lost vs found items."""
    text = text_similarity(
        f"{lost.get('title', '')} {lost.get('description', '')}",
        f"{found.get('title', '')} {found.get('description', '')}",
    )
    img = image_similarity(_fingerprint(lost), _fingerprint(found))
    cat = category_similarity(lost.get("category", "other"), found.get("category", "other"))
    loc = location_similarity(lost.get("location", ""), found.get("location", ""))
    tim = time_similarity(lost.get("occurred_at"), found.get("occurred_at"))

    components = {"text": text, "category": cat, "location": loc, "time": tim}
    weights = {k: WEIGHTS[k] for k in components}
    if img is not None:
        components["image"] = img
        weights["image"] = WEIGHTS["image"]
    # renormalise so missing image doesn't cap the score
    wsum = sum(weights.values())
    total = sum(components[k] * weights[k] for k in components) / wsum if wsum else 0.0

    breakdown = {k: round(v, 4) for k, v in components.items()}
    if img is not None:
        breakdown["image"] = round(img, 4)
    return {"total": round(total, 4), "breakdown": breakdown}


def parse_fingerprint(item: dict) -> dict | None:
    if not item.get("phash"):
        return None
    color = item.get("color_vec")
    if isinstance(color, str):
        try:
            color = json.loads(color)
        except json.JSONDecodeError:
            return None
    return {"phash": item["phash"], "color": color}
