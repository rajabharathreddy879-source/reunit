"""Vercel entrypoint.

Vercel's FastAPI preset looks for a ``FastAPI`` instance named ``app`` in
``app.py``, ``index.py``, ``server.py``, ``main.py`` or ``wsgi.py`` at the
project root. The real application lives in ``backend/main.py``.
"""

from backend.main import app

__all__ = ["app"]
