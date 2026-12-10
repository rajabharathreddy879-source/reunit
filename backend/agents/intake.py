"""Intake Agent: normalises a raw report and infers its category."""
from __future__ import annotations

import re

from .base import Agent

CATEGORY_KEYWORDS = {
    "electronics": ["phone", "laptop", "airpod", "earbud", "charger", "tablet", "watch",
                     "camera", "headphone", "powerbank", "mouse", "keyboard"],
    "id_card": ["id card", "student id", "badge", "passport", "license", "id "],
    "wallet": ["wallet", "purse", "cash", "cardholder", "card holder"],
    "keys": ["key", "keychain", "key ring", "fob"],
    "bag": ["backpack", "bag", "tote", "suitcase", "duffel", "lunchbox"],
    "clothing": ["jacket", "hoodie", "shirt", "cap", "hat", "shoe", "sneaker", "scarf"],
    "book": ["book", "notebook", "binder", "textbook", "journal"],
}

VALID_CATEGORIES = set(CATEGORY_KEYWORDS) | {"other"}


class IntakeAgent(Agent):
    name = "Intake Agent"
    role = "Normalises reports, cleans fields and infers the item category"

    def infer_category(self, text: str) -> str:
        text = f" {text.lower()} "
        for category, keywords in CATEGORY_KEYWORDS.items():
            if any(k in text for k in keywords):
                return category
        return "other"

    def normalize(self, conn, payload: dict) -> dict:
        kind = (payload.get("kind") or "").strip().lower()
        if kind not in ("lost", "found"):
            raise ValueError("kind must be 'lost' or 'found'")

        title = re.sub(r"\s+", " ", (payload.get("title") or "")).strip()
        if not title:
            raise ValueError("title is required")
        description = re.sub(r"\s+", " ", (payload.get("description") or "")).strip()
        location = re.sub(r"\s+", " ", (payload.get("location") or "")).strip()
        category = (payload.get("category") or "other").strip().lower()
        if category not in VALID_CATEGORIES:
            category = "other"

        inferred = None
        if category == "other":
            inferred = self.infer_category(f"{title} {description}")
            category = inferred

        self.log(conn, f"Parsed {kind} report \"{title}\" → category={category}"
                       + (f" (inferred from text)" if inferred and inferred != "other" else "")
                       + (f", location=\"{location}\"" if location else ""))
        return {
            "kind": kind,
            "title": title,
            "description": description,
            "category": category,
            "location": location,
            "occurred_at": (payload.get("occurred_at") or "").strip() or None,
            "contact": (payload.get("contact") or "").strip(),
            "reporter": (payload.get("reporter") or "").strip(),
        }
