"""Small per-process limiter for paid generation endpoints."""

import threading
import time
from collections import defaultdict, deque


class GenerationRateLimiter:
    """Sliding-window generation limiter keyed by authenticated user."""

    def __init__(self) -> None:
        self._calls: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def allow(self, user_id: str, limit: int, now: float | None = None) -> bool:
        timestamp = time.monotonic() if now is None else now
        with self._lock:
            calls = self._calls[user_id]
            while calls and timestamp - calls[0] >= 60:
                calls.popleft()
            if len(calls) >= limit:
                return False
            calls.append(timestamp)
            return True

    def reset(self) -> None:
        with self._lock:
            self._calls.clear()


# shortcut: process-local limits do not coordinate multiple workers, move to Redis before horizontal scaling.
generation_rate_limiter = GenerationRateLimiter()
