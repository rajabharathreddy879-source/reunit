"""Verification Agent: builds ownership challenges and grades the answers."""
from __future__ import annotations

import difflib
import json
import math

from ..database import now_iso
from ..textsim import tokenize
from .base import Agent


def answer_similarity(expected: str, given: str) -> float:
    """Fuzzy ownership-answer score: containment, token overlap or edit ratio."""
    exp_tokens, ans_tokens = tokenize(expected), tokenize(given)
    if not exp_tokens or not ans_tokens:
        return 0.0
    exp_set, ans_set = set(exp_tokens), set(ans_tokens)
    containment = len(exp_set & ans_set) / len(exp_set)
    jaccard = len(exp_set & ans_set) / len(exp_set | ans_set)
    ratio = difflib.SequenceMatcher(None, expected.lower(), given.lower()).ratio()
    return round(max(containment * 0.95, jaccard, ratio * 0.8), 4)


class VerificationAgent(Agent):
    name = "Verification Agent"
    role = "Generates ownership questions and grades answers"

    def _questions_for(self, found: dict) -> list[dict]:
        questions = []
        try:
            details = json.loads(found.get("hidden_details") or "[]")
        except json.JSONDecodeError:
            details = []
        for d in details:
            if isinstance(d, dict) and d.get("question") and d.get("answer"):
                questions.append({"question": str(d["question"]), "expected": str(d["answer"])})
        if len(questions) < 2 and found.get("location"):
            questions.append({"question": "Roughly where did you lose the item?",
                              "expected": found["location"]})
        if len(questions) < 2:
            questions.append({"question": "What kind of item is it?",
                              "expected": found.get("category", "other")})
        return questions[:3]

    def prepare(self, conn, match: dict) -> int | None:
        existing = conn.execute(
            "SELECT id FROM verifications WHERE match_id = ?", (match["id"],)
        ).fetchone()
        if existing:
            return existing["id"]
        questions = self._questions_for(match["found"])
        if not questions:
            return None
        cur = conn.execute(
            "INSERT INTO verifications (match_id, questions, status, created_at) "
            "VALUES (?, ?, 'pending', ?)",
            (match["id"], json.dumps(questions), now_iso()),
        )
        self.log(conn, f"Ownership challenge ready for match #{match['id']}: "
                       f"{len(questions)} question(s) from the finder's private details.")
        return int(cur.lastrowid)

    def evaluate(self, conn, match_id: int, answers: list[str]) -> dict:
        row = conn.execute(
            "SELECT * FROM verifications WHERE match_id = ? ORDER BY id DESC LIMIT 1",
            (match_id,),
        ).fetchone()
        if not row:
            raise ValueError("No verification session for this match")
        questions = json.loads(row["questions"])
        answers = [str(a or "") for a in answers][: len(questions)]
        answers += [""] * (len(questions) - len(answers))

        results = []
        for q, ans in zip(questions, answers):
            score = answer_similarity(q["expected"], ans)
            results.append({"question": q["question"], "answer": ans, "score": round(score, 4)})

        scores = [r["score"] for r in results]
        avg = sum(scores) / len(scores) if scores else 0.0
        strong = sum(1 for s in scores if s >= 0.5)
        passed = avg >= 0.55 and strong >= max(1, math.ceil(len(scores) * 0.6))

        conn.execute(
            "UPDATE verifications SET answers = ?, score = ?, status = ? WHERE id = ?",
            (json.dumps(results), round(avg, 4), "passed" if passed else "failed", row["id"]),
        )
        conn.execute("UPDATE matches SET status = ? WHERE id = ?",
                     ("verified" if passed else "rejected", match_id))
        verdict = "PASSED" if passed else "FAILED"
        self.log(conn, f"Ownership verification {verdict} for match #{match_id} "
                       f"(avg {avg:.0%}, {strong}/{len(scores)} strong answers).",
                 "success" if passed else "warn")
        return {"passed": passed, "score": round(avg, 4), "results": results}
