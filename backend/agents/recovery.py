"""Recovery Agent: coordinates the final hand-off of a verified item."""
from __future__ import annotations

import random

from .base import Agent


class RecoveryAgent(Agent):
    name = "Recovery Agent"
    role = "Coordinates pickup, hand-off codes and closes the loop"

    def claim(self, conn, match: dict) -> dict:
        if match["status"] != "verified":
            raise ValueError("Only verified matches can be claimed")
        code = f"PKP-{random.randint(1000, 9999)}"
        conn.execute("UPDATE matches SET status = 'claimed' WHERE id = ?", (match["id"],))
        for item_id in (match["lost"]["id"], match["found"]["id"]):
            conn.execute("UPDATE items SET status = 'returned' WHERE id = ?", (item_id,))
        self.log(conn, f"Hand-off coordinated for match #{match['id']}: pickup code {code}, "
                       f"Campus Security Office (Main Building, Room 101).", "success")
        return {"code": code, "location": "Campus Security Office, Main Building, Room 101"}
