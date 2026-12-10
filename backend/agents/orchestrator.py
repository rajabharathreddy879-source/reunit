"""Orchestrator: routes each event through the right sequence of agents."""
from __future__ import annotations

import json

from ..database import UPLOAD_DIR
from .intake import IntakeAgent
from .matching import MatchingAgent
from .notification import NotificationAgent
from .recovery import RecoveryAgent
from .verification import VerificationAgent
from .vision_agent import VisionAgent


class Orchestrator:
    """Coordinates the agentic workflow:

    report  → Intake → Vision → Matching → Verification → Notification
    verify  → Verification → Notification
    claim   → Recovery → Notification
    """

    def __init__(self):
        self.intake = IntakeAgent()
        self.vision = VisionAgent()
        self.matching = MatchingAgent()
        self.verification = VerificationAgent()
        self.notifier = NotificationAgent()
        self.recovery = RecoveryAgent()

    # -- reporting -----------------------------------------------------
    def report_item(self, conn, payload: dict, image_name: str | None = None) -> int:
        data = self.intake.normalize(conn, payload)

        details = payload.get("hidden_details") or []
        clean_details = [
            {"question": str(d.get("question", ""))[:160], "answer": str(d.get("answer", ""))[:300]}
            for d in details
            if isinstance(d, dict) and d.get("question") and d.get("answer")
        ][:5]

        from ..database import now_iso
        cur = conn.execute(
            "INSERT INTO items (kind, title, description, category, location, occurred_at, "
            "image_path, hidden_details, contact, reporter, status, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)",
            (data["kind"], data["title"], data["description"], data["category"],
             data["location"], data["occurred_at"], image_name,
             json.dumps(clean_details) if clean_details else None,
             data["contact"], data["reporter"], now_iso()),
        )
        item_id = int(cur.lastrowid)

        if image_name:
            self.vision.analyze(conn, item_id, str(UPLOAD_DIR / image_name))

        item = dict(conn.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone())
        matches = self.matching.run(conn, item)
        for match in matches:
            status = conn.execute("SELECT status FROM matches WHERE id = ?",
                                  (match["id"],)).fetchone()["status"]
            if status in ("verified", "claimed", "rejected"):
                continue
            self.verification.prepare(conn, match)
            self.notifier.notify_match_created(conn, match)
        return item_id

    # -- helpers ---------------------------------------------------------
    def match_with_items(self, conn, match_id: int) -> dict:
        row = conn.execute("SELECT * FROM matches WHERE id = ?", (match_id,)).fetchone()
        if not row:
            raise ValueError("Match not found")
        match = dict(row)
        match["lost"] = dict(conn.execute("SELECT * FROM items WHERE id = ?",
                                         (row["lost_id"],)).fetchone())
        match["found"] = dict(conn.execute("SELECT * FROM items WHERE id = ?",
                                          (row["found_id"],)).fetchone())
        return match

    # -- verification ------------------------------------------------------
    def verify(self, conn, match_id: int, answers: list[str]) -> dict:
        match = self.match_with_items(conn, match_id)
        result = self.verification.evaluate(conn, match_id, answers)
        match["status"] = "verified" if result["passed"] else "rejected"
        self.notifier.notify_verification(conn, match, result["passed"], result["score"])
        return result

    # -- recovery ----------------------------------------------------------
    def claim(self, conn, match_id: int) -> dict:
        match = self.match_with_items(conn, match_id)
        pickup = self.recovery.claim(conn, match)
        self.notifier.notify_pickup(conn, match, pickup["code"])
        return pickup
