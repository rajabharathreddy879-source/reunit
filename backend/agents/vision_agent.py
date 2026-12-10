"""Vision Agent: fingerprints uploaded images (lightweight, thumbnail-based)."""
from __future__ import annotations

import json
import time

from .. import vision
from .base import Agent


class VisionAgent(Agent):
    name = "Vision Agent"
    role = "Extracts perceptual hashes and colour signatures from item photos"

    def analyze(self, conn, item_id: int, image_path: str) -> dict | None:
        if not image_path:
            return None
        start = time.perf_counter()
        try:
            fp = vision.fingerprint(image_path)
        except vision.InvalidImage as exc:
            self.log(conn, f"Could not analyse image for item #{item_id}: {exc}", "warn")
            return None
        elapsed_ms = (time.perf_counter() - start) * 1000
        conn.execute(
            "UPDATE items SET phash = ?, color_vec = ? WHERE id = ?",
            (fp["phash"], json.dumps(fp["color"]), item_id),
        )
        self.log(conn, f"Fingerprinted item #{item_id} photo: aHash + dHash + 64-bin colour "
                       f"histogram ({elapsed_ms:.0f} ms, thumbnail-based)")
        return fp
