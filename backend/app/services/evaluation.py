"""Small, deterministic quality metrics for recorded RAG evaluation cases."""

from typing import Any


def _set(values: list[str]) -> set[str]:
    return {str(value) for value in values}


def score_evaluation_cases(cases: list[dict[str, Any]]) -> dict[str, float]:
    """Score retrieval, citation, unsupported detection, and document attribution."""
    if not cases:
        return {
            "retrieval_recall": 0.0,
            "citation_precision": 0.0,
            "unsupported_detection_accuracy": 0.0,
            "document_attribution_accuracy": 0.0,
        }

    retrieval_scores: list[float] = []
    citation_scores: list[float] = []
    unsupported_scores: list[float] = []
    attribution_scores: list[float] = []
    for case in cases:
        relevant = _set(case["expected_chunk_ids"])
        retrieved = _set(case["retrieved_chunk_ids"])
        cited = _set(case["cited_chunk_ids"])
        expected_docs = _set(case["expected_document_hashes"])
        attributed_docs = _set(case["attributed_document_hashes"])
        retrieval_scores.append(
            len(relevant & retrieved) / len(relevant) if relevant else 1.0
        )
        citation_scores.append(
            len(relevant & cited) / len(cited) if cited else float(not relevant)
        )
        unsupported_scores.append(
            float(case["expected_unsupported"] == case["predicted_unsupported"])
        )
        attribution_scores.append(float(expected_docs == attributed_docs))

    count = len(cases)
    return {
        "retrieval_recall": sum(retrieval_scores) / count,
        "citation_precision": sum(citation_scores) / count,
        "unsupported_detection_accuracy": sum(unsupported_scores) / count,
        "document_attribution_accuracy": sum(attribution_scores) / count,
    }
