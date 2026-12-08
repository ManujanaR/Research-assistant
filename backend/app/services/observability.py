"""Privacy-safe structured telemetry helpers."""

import json
import logging
import time
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

logger = logging.getLogger("app.ai_metrics")


@contextmanager
def record_ai_stage(stage: str, **dimensions: Any) -> Iterator[dict[str, Any]]:
    """Log duration/status without prompts, paper text, user IDs, or answers."""
    started = time.perf_counter()
    metrics: dict[str, Any] = {}
    status = "ok"
    try:
        yield metrics
    except Exception:
        status = "error"
        raise
    finally:
        payload = {
            "event": "ai_stage",
            "stage": stage,
            "status": status,
            "duration_ms": round((time.perf_counter() - started) * 1000, 1),
            **dimensions,
            **metrics,
        }
        logger.info(json.dumps(payload, separators=(",", ":"), sort_keys=True))


def response_usage(response: Any) -> dict[str, int]:
    usage = getattr(response, "usage", None)
    return {
        "input_tokens": int(getattr(usage, "prompt_tokens", 0) or 0),
        "output_tokens": int(getattr(usage, "completion_tokens", 0) or 0),
    }
