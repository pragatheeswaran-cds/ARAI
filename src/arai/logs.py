"""One logging setup for every process that serves or scores (final-spec component 14).

Lines go to stderr, where `docker compose logs` and the terminal of `arai local` read them. They carry stage, duration,
counts, hashes, request ids and error codes; never a name, a note, a password, a token or synthetic truth. LOG_LEVEL
(DEBUG, INFO, WARNING, ERROR; default INFO) sets how much is written.
"""
from __future__ import annotations

import logging
import os

FORMAT = "%(asctime)s %(levelname)s %(name)s %(message)s"


def configure(level: str | None = None) -> int:
    """Send the `arai.*` loggers (and anything else that reaches the root) to stderr, once. Returns the level in use.

    Safe to call again: the handler is added only the first time, the level is set every time. uvicorn keeps its own
    handlers for its own lines, so nothing is written twice.
    """
    name = (level or os.environ.get("LOG_LEVEL") or "INFO").strip().upper()
    numeric = getattr(logging, name, None)
    unknown = not isinstance(numeric, int)
    if unknown:
        numeric = logging.INFO
    root = logging.getLogger()
    if not any(getattr(handler, "arai_handler", False) for handler in root.handlers):
        handler = logging.StreamHandler()
        handler.setFormatter(logging.Formatter(FORMAT))
        handler.arai_handler = True
        root.addHandler(handler)
    root.setLevel(numeric)
    if unknown:
        logging.getLogger("arai").warning("LOG_LEVEL=%s is not a level; using INFO", name)
    return numeric
