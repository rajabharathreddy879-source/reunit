"""Demo seed data so the platform has a lively story on first launch."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from .database import UPLOAD_DIR


def _iso(days_ago: float) -> str:
    dt = datetime.now(timezone.utc) - timedelta(days=days_ago)
    return dt.isoformat(timespec="seconds")


def _make_image(name: str, bg: tuple, accent: tuple, shape: str, shift: int = 0) -> str | None:
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        return None
    im = Image.new("RGB", (300, 300), bg)
    d = ImageDraw.Draw(im)
    if shape == "bag":
        d.rounded_rectangle((70, 110 + shift, 230, 270), radius=28, fill=accent)
        d.rounded_rectangle((120, 68 + shift, 180, 120), radius=18, fill=accent)
        d.line((70, 200 + shift, 230, 200), fill=bg, width=6)
        d.line((70, 205 + shift, 230, 205), fill=bg, width=3)
    elif shape == "buds":
        d.ellipse((90, 120 + shift, 210, 240), fill=accent)
        d.ellipse((128, 98 + shift, 172, 142), fill=bg)
        d.line((150, 160 + shift, 150, 210), fill=bg, width=5)
    elif shape == "card":
        d.rounded_rectangle((50, 100 + shift, 250, 200), radius=14, fill=accent)
        d.rounded_rectangle((66, 116 + shift, 116, 176), radius=6, fill=bg)
        d.line((136, 130 + shift, 230, 130), fill=bg, width=6)
        d.line((136, 150 + shift, 210, 150), fill=bg, width=6)
        d.line((136, 170 + shift, 220, 170), fill=bg, width=6)
    path = UPLOAD_DIR / name
    im.save(path, "JPEG", quality=85)
    return name


FOUND_ITEMS = [
    {
        "title": "Navy blue backpack with laptop sleeve",
        "description": "Dark navy backpack with yellow zipper pulls, found in the library near the second floor study rooms. Has a padded laptop sleeve and a notebook inside.",
        "category": "bag", "location": "Main Library, 2nd floor", "days_ago": 2.5,
        "contact": "jordan.library@campus.edu", "reporter": "Jordan (Library Staff)",
        "image": ("seed-backpack-found.jpg", (20, 30, 50), (35, 55, 95), "bag", 0),
        "hidden": [
            {"question": "What colour are the zipper pulls?", "answer": "yellow"},
            {"question": "What is inside the bag?", "answer": "a laptop sleeve and a notebook"},
            {"question": "How many main compartments?", "answer": "two compartments"},
        ],
    },
    {
        "title": "White wireless earbuds charging case",
        "description": "A white charging case for wireless earbuds, found on a table in the student union food court.",
        "category": "electronics", "location": "Student Union food court", "days_ago": 1.2,
        "contact": "sam.union@campus.edu", "reporter": "Sam (Union Desk)",
        "image": ("seed-buds-found.jpg", (18, 22, 30), (235, 235, 240), "buds", 0),
        "hidden": [
            {"question": "What brand are the earbuds?", "answer": "Soundcore"},
            {"question": "Any marks on the case?", "answer": "a scratch on the lid"},
            {"question": "What colour is the case?", "answer": "white"},
        ],
    },
    {
        "title": "Brown leather bifold wallet",
        "description": "Brown leather bifold wallet found near the bus stop by the West Gate. Contains several cards.",
        "category": "wallet", "location": "Bus stop, West Gate", "days_ago": 3.0,
        "contact": "security@campus.edu", "reporter": "Campus Security",
        "hidden": [
            {"question": "What is the first name on the bank card?", "answer": "Maya"},
            {"question": "What colour is the wallet?", "answer": "brown"},
            {"question": "Anything besides cards inside?", "answer": "a small photo"},
        ],
    },
    {
        "title": "Student ID card - Maya R.",
        "description": "Light blue student ID card found in the gym locker room.",
        "category": "id_card", "location": "Campus Gym, locker room", "days_ago": 0.8,
        "contact": "gym.frontdesk@campus.edu", "reporter": "Gym Front Desk",
        "image": ("seed-idcard-found.jpg", (16, 24, 34), (90, 170, 230), "card", 0),
        "hidden": [
            {"question": "What is the student number on the card?", "answer": "20241187"},
        ],
    },
    {
        "title": "Silver key ring with 3 keys",
        "description": "Key ring with three keys and a tiny red flashlight, found in parking lot B.",
        "category": "keys", "location": "Parking lot B", "days_ago": 4.2,
        "contact": "security@campus.edu", "reporter": "Campus Security",
        "hidden": [
            {"question": "How many keys are on the ring?", "answer": "three keys"},
            {"question": "What hangs from the ring besides keys?", "answer": "a tiny red flashlight"},
        ],
    },
    {
        "title": "Black umbrella",
        "description": "Plain black folding umbrella left in the Humanities building lobby.",
        "category": "other", "location": "Humanities building lobby", "days_ago": 5.0,
        "contact": "humanities.desk@campus.edu", "reporter": "Humanities Desk",
        "hidden": [{"question": "What colour is the handle?", "answer": "wooden brown handle"}],
    },
]

LOST_ITEMS = [
    {
        "title": "Lost my dark navy backpack",
        "description": "Navy backpack with yellow zippers, left it in the library while studying. Has my laptop sleeve and a notebook inside.",
        "category": "bag", "location": "Library study rooms", "days_ago": 2.0,
        "contact": "maya.r@campus.edu", "reporter": "Maya R.",
        "image": ("seed-backpack-lost.jpg", (22, 32, 55), (38, 60, 100), "bag", 6),
    },
    {
        "title": "Lost white earbuds case",
        "description": "I lost my white Soundcore earbuds charging case at the student union, probably near the food court tables.",
        "category": "electronics", "location": "Student Union", "days_ago": 1.0,
        "contact": "leo.c@campus.edu", "reporter": "Leo C.",
        "image": ("seed-buds-lost.jpg", (20, 25, 34), (230, 230, 235), "buds", 5),
    },
    {
        "title": "Missing brown wallet",
        "description": "Brown leather bifold wallet, probably dropped near the west gate bus stop. It has my bank card and a small photo inside.",
        "category": "wallet", "location": "West Gate bus stop", "days_ago": 2.6,
        "contact": "maya.r@campus.edu", "reporter": "Maya R.",
    },
    {
        "title": "Lost my key ring",
        "description": "Three keys on a silver ring with a little red flashlight, lost around parking lot B.",
        "category": "keys", "location": "Parking lot B", "days_ago": 3.5,
        "contact": "dan.k@campus.edu", "reporter": "Dan K.",
    },
    {
        "title": "Grey hoodie left somewhere",
        "description": "Grey university hoodie, size M. Not sure where I left it, maybe the cafeteria.",
        "category": "clothing", "location": "Cafeteria", "days_ago": 6.0,
        "contact": "ana.p@campus.edu", "reporter": "Ana P.",
    },
]


def seed_if_empty(conn, orchestrator) -> bool:
    count = conn.execute("SELECT COUNT(*) AS c FROM items").fetchone()["c"]
    if count:
        return False

    for found in FOUND_ITEMS:
        image_name = None
        if found.get("image"):
            name, bg, accent, shape, shift = found["image"]
            image_name = _make_image(name, bg, accent, shape, shift)
        orchestrator.report_item(conn, {
            "kind": "found",
            "title": found["title"],
            "description": found["description"],
            "category": found["category"],
            "location": found["location"],
            "occurred_at": _iso(found["days_ago"]),
            "contact": found["contact"],
            "reporter": found["reporter"],
            "hidden_details": found.get("hidden", []),
        }, image_name)

    for lost in LOST_ITEMS:
        image_name = None
        if lost.get("image"):
            name, bg, accent, shape, shift = lost["image"]
            image_name = _make_image(name, bg, accent, shape, shift)
        orchestrator.report_item(conn, {
            "kind": "lost",
            "title": lost["title"],
            "description": lost["description"],
            "category": lost["category"],
            "location": lost["location"],
            "occurred_at": _iso(lost["days_ago"]),
            "contact": lost["contact"],
            "reporter": lost["reporter"],
        }, image_name)
    return True
