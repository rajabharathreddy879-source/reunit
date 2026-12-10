"""SQLite storage for the Lost & Found platform."""
from __future__ import annotations

import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# Vercel Functions only allow writes to /tmp, so use it when deployed.
IS_VERCEL = bool(os.environ.get("VERCEL"))
DATA_DIR = Path("/tmp/reunite") if IS_VERCEL else ROOT / "data"
DB_PATH = Path(os.environ.get("LOSTFOUND_DB", DATA_DIR / "lostfound.db"))
UPLOAD_DIR = Path(os.environ.get("LOSTFOUND_UPLOADS", DATA_DIR / "uploads"))

SCHEMA = """
CREATE TABLE IF NOT EXISTS items (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    kind           TEXT NOT NULL CHECK (kind IN ('lost', 'found')),
    title          TEXT NOT NULL,
    description    TEXT NOT NULL DEFAULT '',
    category       TEXT NOT NULL DEFAULT 'other',
    location       TEXT NOT NULL DEFAULT '',
    occurred_at    TEXT,
    image_path     TEXT,
    phash          TEXT,
    color_vec      TEXT,
    hidden_details TEXT,
    contact        TEXT NOT NULL DEFAULT '',
    reporter       TEXT NOT NULL DEFAULT '',
    status         TEXT NOT NULL DEFAULT 'open',
    created_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS matches (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    lost_id    INTEGER NOT NULL REFERENCES items(id),
    found_id   INTEGER NOT NULL REFERENCES items(id),
    score      REAL NOT NULL,
    breakdown  TEXT NOT NULL,
    status     TEXT NOT NULL DEFAULT 'proposed',
    created_at TEXT NOT NULL,
    UNIQUE (lost_id, found_id)
);

CREATE TABLE IF NOT EXISTS verifications (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id   INTEGER NOT NULL REFERENCES matches(id),
    questions  TEXT NOT NULL,
    answers    TEXT,
    score      REAL,
    status     TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    recipient  TEXT NOT NULL,
    match_id   INTEGER,
    message    TEXT NOT NULL,
    read       INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS activity (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    agent      TEXT NOT NULL,
    message    TEXT NOT NULL,
    level      TEXT NOT NULL DEFAULT 'info',
    created_at TEXT NOT NULL
);
"""


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@contextmanager
def get_db():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    with get_db() as conn:
        conn.executescript(SCHEMA)


def row_to_dict(row) -> dict | None:
    return dict(row) if row is not None else None


def log_activity(conn: sqlite3.Connection, agent: str, message: str, level: str = "info") -> int:
    cur = conn.execute(
        "INSERT INTO activity (agent, message, level, created_at) VALUES (?, ?, ?, ?)",
        (agent, message, level, now_iso()),
    )
    return int(cur.lastrowid)
