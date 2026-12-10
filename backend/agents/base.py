"""Shared base class for the Lost & Found agents."""
from __future__ import annotations

from ..database import log_activity


class Agent:
    name = "Agent"
    role = ""

    def log(self, conn, message: str, level: str = "info") -> int:
        return log_activity(conn, self.name, message, level)
