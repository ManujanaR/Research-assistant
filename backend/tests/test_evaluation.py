"""Offline quality benchmark contract tests."""

import json
from pathlib import Path

from app.services.evaluation import score_evaluation_cases


def test_recorded_benchmark_has_required_metrics_and_real_fixtures() -> None:
    benchmark_path = Path(__file__).parent / "evaluation" / "benchmark.json"
    cases = json.loads(benchmark_path.read_text(encoding="utf-8"))
    fixture_dir = Path(__file__).parent / "fixtures"
    for case in cases:
        for fixture in case["fixture"].split(","):
            assert (fixture_dir / fixture).exists()

    scores = score_evaluation_cases(cases)

    assert scores == {
        "retrieval_recall": 1.0,
        "citation_precision": 1.0,
        "unsupported_detection_accuracy": 1.0,
        "document_attribution_accuracy": 1.0,
    }


def test_metrics_expose_wrong_retrieval_citation_and_attribution() -> None:
    scores = score_evaluation_cases(
        [
            {
                "expected_chunk_ids": ["a", "b"],
                "retrieved_chunk_ids": ["a"],
                "cited_chunk_ids": ["a", "invented"],
                "expected_unsupported": True,
                "predicted_unsupported": False,
                "expected_document_hashes": ["paper-a"],
                "attributed_document_hashes": ["paper-b"],
            }
        ]
    )
    assert scores == {
        "retrieval_recall": 0.5,
        "citation_precision": 0.5,
        "unsupported_detection_accuracy": 0.0,
        "document_attribution_accuracy": 0.0,
    }
