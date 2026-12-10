"""FastAPI app for the ReUnite Lost & Found platform."""
from __future__ import annotations

import json
from contextlib import asynccontextmanager

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import vision
from .agents.orchestrator import Orchestrator
from .database import ROOT, UPLOAD_DIR, get_db, init_db, now_iso
from .seed import seed_if_empty

FRONTEND_DIR = ROOT / "frontend"
orchestrator = Orchestrator()


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    with get_db() as conn:
        seed_if_empty(conn, orchestrator)
    yield


app = FastAPI(title="ReUnite Lost & Found", lifespan=lifespan)


# ---------------------------------------------------------------- helpers
def item_public(row) -> dict:
    return {
        "id": row["id"],
        "kind": row["kind"],
        "title": row["title"],
        "description": row["description"],
        "category": row["category"],
        "location": row["location"],
        "occurred_at": row["occurred_at"],
        "image_url": f"/uploads/{row['image_path']}" if row["image_path"] else None,
        "status": row["status"],
        "created_at": row["created_at"],
        "reporter": row["reporter"],
    }


def match_public(conn, row) -> dict:
    lost = conn.execute("SELECT * FROM items WHERE id = ?", (row["lost_id"],)).fetchone()
    found = conn.execute("SELECT * FROM items WHERE id = ?", (row["found_id"],)).fetchone()
    verification = conn.execute(
        "SELECT id, status, score FROM verifications WHERE match_id = ? ORDER BY id DESC LIMIT 1",
        (row["id"],),
    ).fetchone()
    return {
        "id": row["id"],
        "score": row["score"],
        "breakdown": json.loads(row["breakdown"]),
        "status": row["status"],
        "created_at": row["created_at"],
        "lost": item_public(lost),
        "found": item_public(found),
        "verification": dict(verification) if verification else None,
    }


# ---------------------------------------------------------------- items
@app.get("/api/items")
def list_items(kind: str | None = None):
    with get_db() as conn:
        if kind:
            rows = conn.execute("SELECT * FROM items WHERE kind = ? ORDER BY id DESC", (kind,)).fetchall()
        else:
            rows = conn.execute("SELECT * FROM items ORDER BY id DESC").fetchall()
        return [item_public(r) for r in rows]


@app.post("/api/items")
async def create_item(
    kind: str = Form(...),
    title: str = Form(...),
    description: str = Form(""),
    category: str = Form("other"),
    location: str = Form(""),
    occurred_at: str = Form(""),
    contact: str = Form(""),
    reporter: str = Form(""),
    hidden_details: str = Form(""),
    image: UploadFile | None = File(None),
):
    image_name = None
    if image is not None and image.filename:
        data = await image.read()
        try:
            image_name = vision.save_upload(data, image.filename, UPLOAD_DIR)
        except vision.InvalidImage as exc:
            status = 413 if "10 MB" in str(exc) else 400
            raise HTTPException(status_code=status, detail=str(exc))

    details = []
    if hidden_details:
        try:
            details = json.loads(hidden_details)
        except json.JSONDecodeError:
            details = []

    payload = {
        "kind": kind, "title": title, "description": description, "category": category,
        "location": location, "occurred_at": occurred_at, "contact": contact,
        "reporter": reporter, "hidden_details": details,
    }
    with get_db() as conn:
        try:
            item_id = orchestrator.report_item(conn, payload, image_name)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
    return {"id": item_id}


# ---------------------------------------------------------------- matches
@app.get("/api/matches")
def list_matches():
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM matches ORDER BY score DESC, id DESC").fetchall()
        return [match_public(conn, r) for r in rows]


@app.get("/api/matches/{match_id}/verification")
def get_verification(match_id: int):
    with get_db() as conn:
        row = conn.execute(
            "SELECT * FROM verifications WHERE match_id = ? ORDER BY id DESC LIMIT 1",
            (match_id,),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="No verification session for this match")
        questions = [q["question"] for q in json.loads(row["questions"])]
        return {"id": row["id"], "status": row["status"], "score": row["score"],
                "questions": questions}


class VerifyRequest(BaseModel):
    answers: list[str]


@app.post("/api/matches/{match_id}/verify")
def verify_match(match_id: int, body: VerifyRequest):
    with get_db() as conn:
        try:
            result = orchestrator.verify(conn, match_id, body.answers)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
    return result


@app.post("/api/matches/{match_id}/claim")
def claim_match(match_id: int):
    with get_db() as conn:
        try:
            pickup = orchestrator.claim(conn, match_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
    return pickup


# ---------------------------------------------------------------- monitoring
@app.get("/api/activity")
def activity(since: int = 0, limit: int = 200):
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM activity WHERE id > ? ORDER BY id ASC LIMIT ?",
            (since, min(limit, 500)),
        ).fetchall()
        return [dict(r) for r in rows]


@app.get("/api/notifications")
def notifications():
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM notifications ORDER BY id DESC LIMIT 100").fetchall()
        return [dict(r) for r in rows]


@app.post("/api/notifications/read")
def notifications_read():
    with get_db() as conn:
        conn.execute("UPDATE notifications SET read = 1 WHERE read = 0")
    return {"ok": True}


@app.get("/api/stats")
def stats():
    with get_db() as conn:
        def count(sql: str, *params) -> int:
            return conn.execute(sql, params).fetchone()["c"]

        return {
            "lost_open": count("SELECT COUNT(*) c FROM items WHERE kind='lost' AND status='open'"),
            "found_open": count("SELECT COUNT(*) c FROM items WHERE kind='found' AND status='open'"),
            "matches_pending": count("SELECT COUNT(*) c FROM matches WHERE status='proposed'"),
            "awaiting_pickup": count("SELECT COUNT(*) c FROM matches WHERE status='verified'"),
            "returned": count("SELECT COUNT(*) c FROM matches WHERE status='claimed'"),
            "unread": count("SELECT COUNT(*) c FROM notifications WHERE read=0"),
        }


# ---------------------------------------------------------------- demo controls
@app.post("/api/demo/simulate")
def demo_simulate():
    """Create a plausible lost report for an existing found item and run the pipeline."""
    with get_db() as conn:
        found = conn.execute(
            "SELECT * FROM items WHERE kind='found' AND status='open' ORDER BY RANDOM() LIMIT 1"
        ).fetchone()
        if not found:
            raise HTTPException(status_code=400, detail="No found items available to simulate against")
        words = found["description"].split()
        vague = " ".join(words[:12]) + ("..." if len(words) > 12 else "")
        payload = {
            "kind": "lost",
            "title": f"Lost {found['title'].lower()}",
            "description": f"I think I lost this around {found['location'] or 'campus'}: {vague}",
            "category": "other",  # Intake Agent will infer it
            "location": found["location"],
            "occurred_at": now_iso(),
            "contact": "demo.student@campus.edu",
            "reporter": "Demo Student",
            "hidden_details": [],
        }
        item_id = orchestrator.report_item(conn, payload)
    return {"id": item_id}


@app.post("/api/demo/reset")
def demo_reset():
    with get_db() as conn:
        for table in ("verifications", "matches", "notifications", "activity", "items"):
            conn.execute(f"DELETE FROM {table}")
        for file in UPLOAD_DIR.glob("*"):
            if file.is_file():
                file.unlink()
        seed_if_empty(conn, orchestrator)
    return {"ok": True}


# ---------------------------------------------------------------- static frontend
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")
app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")


@app.get("/")
def index():
    return FileResponse(FRONTEND_DIR / "index.html")
