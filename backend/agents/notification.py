"""Notification Agent: keeps humans in the loop at each workflow step."""
from __future__ import annotations

from ..database import now_iso
from .base import Agent


class NotificationAgent(Agent):
    name = "Notification Agent"
    role = "Delivers match, verification and pickup updates to people"

    def _send(self, conn, recipient: str, match_id: int | None, message: str) -> None:
        conn.execute(
            "INSERT INTO notifications (recipient, match_id, message, created_at) "
            "VALUES (?, ?, ?, ?)",
            (recipient or "guest@campus", match_id, message, now_iso()),
        )
        self.log(conn, f"Notified {recipient or 'guest@campus'}: {message}")

    def notify_match_created(self, conn, match: dict) -> None:
        lost, found = match["lost"], match["found"]
        self._send(conn, lost.get("contact", ""), match["id"],
                   f"Possible match for \"{lost['title']}\": \"{found['title']}\" "
                   f"({match['score']:.0%} confidence) found at {found.get('location') or 'campus'}. "
                   f"Verify ownership to claim it.")
        self._send(conn, found.get("contact", ""), match["id"],
                   f"The \"{found['title']}\" you turned in may belong to someone. "
                   f"A lost report matched at {match['score']:.0%} confidence.")

    def notify_verification(self, conn, match: dict, passed: bool, score: float) -> None:
        recipient = match["lost"].get("contact", "")
        if passed:
            self._send(conn, recipient, match["id"],
                       f"Ownership verified ({score:.0%}) for \"{match['lost']['title']}\". "
                       f"You can now arrange pickup.")
        else:
            self._send(conn, recipient, match["id"],
                       f"Verification did not pass for \"{match['lost']['title']}\" "
                       f"({score:.0%}). You can review the answers and try again.")

    def notify_pickup(self, conn, match: dict, code: str) -> None:
        for item in (match["lost"], match["found"]):
            self._send(conn, item.get("contact", ""), match["id"],
                       f"Pickup arranged for \"{match['lost']['title']}\" ↔ "
                       f"\"{match['found']['title']}\". Code {code} · Campus Security Office, "
                       f"Main Building, Room 101.")
