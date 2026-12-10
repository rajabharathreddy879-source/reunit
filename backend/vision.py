"""Lightweight image intelligence: perceptual hashing + color histograms.

Kept intentionally small: images are downscaled to tiny thumbnails before any
work happens, so a 10 MB upload costs milliseconds to fingerprint.
"""
from __future__ import annotations

import io
import json
import math

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB hard cap
THUMB_MAX = 512                    # stored image is at most 512 px
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP", "GIF", "BMP"}

try:
    from PIL import Image, ImageOps, UnidentifiedImageError
    PIL_AVAILABLE = True
except ImportError:  # pragma: no cover - app still works text-only
    PIL_AVAILABLE = False
    UnidentifiedImageError = Exception


class InvalidImage(ValueError):
    pass


def _ahash(im) -> int:
    g = im.convert("L").resize((8, 8), Image.LANCZOS)
    px = list(g.getdata())
    avg = sum(px) / len(px)
    bits = 0
    for p in px:
        bits = (bits << 1) | (1 if p > avg else 0)
    return bits


def _dhash(im) -> int:
    g = im.convert("L").resize((9, 8), Image.LANCZOS)
    px = list(g.getdata())
    bits = 0
    for row in range(8):
        for col in range(8):
            left = px[row * 9 + col]
            right = px[row * 9 + col + 1]
            bits = (bits << 1) | (1 if left > right else 0)
    return bits


def _color_vec(im) -> list[float]:
    """4x4x4 RGB histogram, L1-normalised."""
    small = im.convert("RGB").resize((64, 64), Image.LANCZOS)
    hist = [0] * 64
    for r, g, b in small.getdata():
        idx = (r >> 6) * 16 + (g >> 6) * 4 + (b >> 6)
        hist[idx] += 1
    total = sum(hist) or 1
    return [h / total for h in hist]


def fingerprint(path: str) -> dict:
    """Compute {'phash': hex, 'color': [64 floats]} for an image file."""
    if not PIL_AVAILABLE:
        raise InvalidImage("Pillow is not installed")
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        return {
            "phash": f"{_ahash(im):016x}{_dhash(im):016x}",
            "color": _color_vec(im),
        }


def _hamming(a: int, b: int) -> int:
    return bin(a ^ b).count("1")


def hash_similarity(hex_a: str, hex_b: str) -> float:
    try:
        a, b = int(hex_a[:16], 16), int(hex_b[:16], 16)
        c, d = int(hex_a[16:], 16), int(hex_b[16:], 16)
    except (TypeError, ValueError):
        return 0.0
    ah = 1 - _hamming(a, b) / 64
    dh = 1 - _hamming(c, d) / 64
    return max(0.0, (ah + dh) / 2)


def color_similarity(vec_a: list[float], vec_b: list[float]) -> float:
    if not vec_a or not vec_b or len(vec_a) != len(vec_b):
        return 0.0
    dot = sum(x * y for x, y in zip(vec_a, vec_b))
    na = math.sqrt(sum(x * x for x in vec_a))
    nb = math.sqrt(sum(y * y for y in vec_b))
    return dot / (na * nb) if na and nb else 0.0


def image_similarity(fp_a: dict | None, fp_b: dict | None) -> float | None:
    """Combined image score, or None when either side has no image."""
    if not fp_a or not fp_b:
        return None
    try:
        color_a = json.loads(fp_a["color"]) if isinstance(fp_a["color"], str) else fp_a["color"]
        color_b = json.loads(fp_b["color"]) if isinstance(fp_b["color"], str) else fp_b["color"]
        h = hash_similarity(fp_a.get("phash", ""), fp_b.get("phash", ""))
        c = color_similarity(color_a, color_b)
        return round(0.65 * h + 0.35 * c, 4)
    except (KeyError, TypeError, json.JSONDecodeError):
        return 0.0


def validate_upload(data: bytes) -> None:
    if len(data) > MAX_UPLOAD_BYTES:
        raise InvalidImage(f"Image exceeds the 10 MB limit ({len(data) / 1024 / 1024:.1f} MB)")
    if not PIL_AVAILABLE:
        raise InvalidImage("Pillow is not installed")


def save_upload(data: bytes, filename: str, dest_dir) -> str:
    """Validate, downscale to <=512px JPEG and save. Returns the saved filename."""
    validate_upload(data)
    try:
        with Image.open(io.BytesIO(data)) as im:
            if (im.format or "").upper() not in ALLOWED_FORMATS:
                raise InvalidImage(f"Unsupported image format: {im.format}")
            im = ImageOps.exif_transpose(im).convert("RGB")
            im.thumbnail((THUMB_MAX, THUMB_MAX), Image.LANCZOS)
            stem = "img"
            if filename:
                stem = "".join(c for c in filename.rsplit(".", 1)[0].lower() if c.isalnum() or c in "-_")[:40] or "img"
            from uuid import uuid4
            out_name = f"{stem}-{uuid4().hex[:10]}.jpg"
            im.save(dest_dir / out_name, "JPEG", quality=85)
            return out_name
    except UnidentifiedImageError:
        raise InvalidImage("File is not a readable image")
