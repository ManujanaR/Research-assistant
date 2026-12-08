"""Tests for generation limits and privacy-safe AI metrics."""

import json
import logging
from types import SimpleNamespace

import pytest

from app.services.generation_rate_limiter import GenerationRateLimiter
from app.services.observability import record_ai_stage, response_usage


def test_generation_rate_limiter_uses_sliding_window_per_user() -> None:
    limiter = GenerationRateLimiter()
    assert limiter.allow("user-a", limit=2, now=0)
    assert limiter.allow("user-a", limit=2, now=1)
    assert not limiter.allow("user-a", limit=2, now=2)
    assert limiter.allow("user-b", limit=2, now=2)
    assert limiter.allow("user-a", limit=2, now=60)


def test_ai_metrics_contain_timing_and_usage_but_no_content(
    caplog: pytest.LogCaptureFixture,
) -> None:
    with (
        caplog.at_level(logging.INFO, logger="app.ai_metrics"),
        record_ai_stage("test_stage", chunk_count=2) as metrics,
    ):
        metrics.update(
            response_usage(
                SimpleNamespace(
                    usage=SimpleNamespace(prompt_tokens=10, completion_tokens=5)
                )
            )
        )

    payload = json.loads(caplog.records[-1].message)
    assert payload["stage"] == "test_stage"
    assert payload["status"] == "ok"
    assert payload["input_tokens"] == 10
    assert payload["output_tokens"] == 5
    assert "prompt" not in payload
    assert "answer" not in payload
