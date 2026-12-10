"""Matching Agent: cross-checks a new report against all open reports."""
from __future__ import annotations

import json

from ..database import now_iso, row_to_dict
from ..scoring import match_score
from .base import Agent

AUTO_MATCH_THRESHOLD = 0.50
LOG_THRESHOLD = 0.35


class MatchingAgent(Agent):
    name = "Matching Agent"
    role = "Scores lost reports against found reports across five signals"

    def _existing_match(self, conn, lost_id: int, found_id: int):
        return conn.execute(
            "SELECT id, score FROM matches WHERE lost_id = ? AND found_id = ?",
            (lost_id, found_id),
        ).fetchone()

    def run(self, conn, item: dict) -> list[dict]:
        """Compare item against opposite-kind open reports. Returns created/updated matches."""
        kind = item["kind"]
        opposite = "found" if kind == "lost" else "lost"
        rows = conn.execute(
            "SELECT * FROM items WHERE kind = ? AND status IN ('open', 'matched') ORDER BY id",
            (opposite,),
        ).fetchall()
        candidates = [dict(r) for r in rows if r["id"] != item["id"]]
        if not candidates:
            self.log(conn, f"No open {opposite} reports to compare against \"{item['title']}\".")
            return []

        scored = []
        for other in candidates:
            lost, found = (item, other) if kind == "lost" else (other, item)
            result = match_score(lost, found)
            scored.append((result["total"], result["breakdown"], lost, found))
        scored.sort(key=lambda s: s[0], reverse=True)

        best_total, best_breakdown, _, best_found = scored[0]
        top = scored[0]
        parts = " · ".join(f"{k} {v:.2f}" for k, v in top[1].items())
        self.log(conn, f"Scanned {len(candidates)} open {opposite} report(s) for "
                       f"\"{item['title']}\". Top candidate: \"{top[3]['title']}\" → "
                       f"{top[0]:.2f} ({parts})")

        touched = []
        for total, breakdown, lost, found in scored[:3]:
            if total < AUTO_MATCH_THRESHOLD:
                break
            existing = self._existing_match(conn, lost["id"], found["id"])
            if existing:
                if total > existing["score"]:
                    conn.execute("UPDATE matches SET score = ?, breakdown = ? WHERE id = ?",
                                 (total, json.dumps(breakdown), existing["id"]))
                match_id = existing["id"]
            else:
                cur = conn.execute(
                    "INSERT INTO matches (lost_id, found_id, score, breakdown, status, created_at) "
                    "VALUES (?, ?, ?, ?, 'proposed', ?)",
                    (lost["id"], found["id"], total, json.dumps(breakdown), now_iso()),
                )
                match_id = int(cur.lastrowid)
            touched.append({"id": match_id, "score": total, "breakdown": breakdown,
                            "lost": lost, "found": found})
            if total >= LOG_THRESHOLD:
                self.log(conn, f"Match #{match_id} proposed: \"{lost['title']}\" ↔ "
                               f"\"{found['title']}\" at {total:.0%} confidence.", "success")
        return touched
