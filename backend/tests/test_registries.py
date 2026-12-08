"""Deterministic registry calibration and privacy regression tests (no network)."""

import json
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock

import httpx
import pytest
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.credibility import DocumentCredibility
from app.schemas.credibility import RegistryEvidence
from app.services import credibility_service, registries
from app.services.credibility_cache import CredibilityCache
from app.services.registries import (
    assess,
    identity_status,
    parse_record,
    verify_registries,
)

TITLE = "Attention Is All You Need"
DOI = "10.5555/attention"
DATE = "2026-12-09T00:00:00+00:00"


@pytest.fixture(autouse=True)
def registry_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    for name in ("OPENALEX_API_KEY", "SEMANTIC_SCHOLAR_API_KEY", "CORE_API_KEY"):
        monkeypatch.setenv(name, "")
    get_settings.cache_clear()
    monkeypatch.setattr(
        credibility_service, "_credibility_cache", CredibilityCache(tmp_path)
    )
    for state in (
        registries._next_request,
        registries._cooldown,
        registries._failures,
        registries._locks,
    ):
        state.clear()
    yield
    get_settings.cache_clear()


@pytest.mark.asyncio
async def test_discovered_doi_backfills_crossref_once_and_keeps_provenance() -> None:
    calls: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        assert request.method == "GET" and not request.content
        assert "body" not in str(request.url) and "email" not in str(request.url)
        if request.url.host == "api.crossref.org":
            if request.url.params.get("query.title"):
                return httpx.Response(200, json={"message": {"items": []}})
            assert request.url.path.endswith(DOI)
            return httpx.Response(
                200,
                json={
                    "message": {
                        "title": [TITLE],
                        "DOI": DOI,
                        "updated-by": [
                            {"type": "correction", "DOI": "10.5555/correction"}
                        ],
                    }
                },
            )
        if request.url.host == "api.openalex.org":
            return httpx.Response(
                200,
                json={
                    "results": [
                        {
                            "title": TITLE,
                            "doi": f"https://doi.org/{DOI}",
                            "cited_by_count": 50,
                        }
                    ]
                },
            )
        assert request.url.host == "api.openaire.eu"
        assert request.url.params["doi"] == DOI
        return httpx.Response(200, json={"response": {"results": {}}})

    snapshots: list[list[str]] = []

    async def progress(results: list[RegistryEvidence]) -> None:
        snapshots.append([p.status for p in results])

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        results = await verify_registries(TITLE, None, [], None, client, progress)
    assert len(calls) == 4
    assert len(snapshots) == 6
    assert (
        results[0].method == "doi" and results[0].corrected and not results[0].retracted
    )
    assert results[1].citation_count == 50 and results[1].checked_at
    assert results[2].status == results[4].status == "not_configured"
    assert identity_status(results) == "verified"


@pytest.mark.parametrize(
    "candidate,authors,year",
    [
        (
            {"title": "Attention Is All You Need for Completely Different Tasks"},
            [],
            None,
        ),
        ({"title": TITLE, "doi": "10.5555/another"}, [], None),
        ({"title": TITLE, "authors": ["Another Person"]}, ["Ashish Vaswani"], None),
        ({"title": TITLE, "year": 2010}, [], 2017),
    ],
)
def test_conflicting_candidates_never_count_as_verified(
    candidate: dict, authors: list[str], year: int | None
) -> None:
    result = assess("Crossref", [candidate], TITLE, DOI, authors, year, DATE)
    assert result.status == "conflict" and result.warnings
    assert identity_status([result]) == "conflicting"


def test_short_ambiguous_titles_and_missing_records_are_not_verified() -> None:
    assert (
        assess(
            "CORE", [{"title": "Deep Learning"}], "Deep Learning", None, [], None, DATE
        ).status
        == "conflict"
    )
    assert (
        assess(
            "CORE", [{"title": TITLE}, {"title": TITLE}], TITLE, None, [], None, DATE
        ).status
        == "conflict"
    )
    missing = assess("CORE", [], TITLE, None, [], None, DATE)
    assert (
        missing.status == "not_found" and identity_status([missing]) == "not_verified"
    )


def test_publication_update_direction_and_retraction() -> None:
    original = parse_record(
        "Crossref",
        {
            "title": [TITLE],
            "updated-by": [{"type": "retraction", "DOI": "10.5555/notice"}],
        },
    )
    notice = parse_record(
        "Crossref",
        {
            "title": ["Retraction notice"],
            "update-to": [{"type": "retraction", "DOI": DOI}],
        },
    )
    assert original["retracted"] and not original["corrected"]
    assert not notice["retracted"] and notice["publication_updates"]


def test_public_metadata_snapshots_calibrate_normal_and_retracted_papers() -> None:
    snapshots = json.loads(
        (Path(__file__).parent / "fixtures/registry_metadata.json").read_text()
    )
    results = []
    title = "CORE: A Global Aggregation Service for Open Access Papers"
    for provider, raw in snapshots["ordinary"].items():
        evidence = assess(
            provider,
            [parse_record(provider, raw)],
            title,
            "10.1038/s41597-023-02208-w",
            ["Petr Knoth"],
            2023,
            DATE,
        )
        assert evidence.status == "matched"
        results.append(evidence)
    assert identity_status(results) == "verified"
    assert results[2].repositories == ["PubMed Central"]
    assert any("project (inferred)" in r for r in results[2].related_resources)
    retracted = parse_record("Crossref", snapshots["retracted"])
    assert retracted["retracted"] and retracted["corrected"]
    result = assess(
        "Crossref",
        [retracted],
        retracted["title"].removeprefix("RETRACTED: "),
        retracted["doi"],
        [],
        1998,
        DATE,
    )
    assert result.status == "matched"
    assert registries.presentation([result]) == ("Retraction warning", "warning")


def test_preprint_without_registered_doi_remains_partial_not_untrustworthy() -> None:
    raw = {
        "title": TITLE,
        "id": "https://openalex.org/W123",
        "primary_location": {"source": {"display_name": "arXiv", "type": "repository"}},
        "cited_by_count": 0,
    }
    result = assess(
        "OpenAlex", [parse_record("OpenAlex", raw)], TITLE, None, [], None, DATE
    )
    assert result.status == "matched" and result.citation_count == 0
    assert identity_status([result]) == "partial"
    assert registries.presentation([result]) == ("Partially verified", "neutral")


def test_core_documented_snake_case_metadata_and_unsafe_links() -> None:
    record = parse_record(
        "CORE",
        {
            "title": TITLE,
            "year_published": 2017,
            "data_providers": ["Institution repository"],
            "publisher": {},
        },
    )
    assert record["year"] == 2017 and record["repositories"] == [
        "Institution repository"
    ]
    assert registries.safe_url("javascript:alert(1)") is None
    assert registries.safe_url("https://secret@example.org") is None
    assert registries.clean_doi("https://evil.example/10.5555/paper") is None
    academic = parse_record(
        "OpenAlex",
        {
            "title": TITLE,
            "authorships": [
                {
                    "author": {"display_name": "Test Author"},
                    "institutions": [{"display_name": "Example University"}],
                }
            ],
        },
    )
    assert academic["institutions"] == ["Example University"]


@pytest.mark.asyncio
async def test_all_adapters_metadata_only_and_cached(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("SEMANTIC_SCHOLAR_API_KEY", "s2-secret")
    monkeypatch.setenv("CORE_API_KEY", "core-secret")
    get_settings.cache_clear()
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        host = request.url.host
        if host == "api.crossref.org":
            return httpx.Response(200, json={"message": {"title": [TITLE], "DOI": DOI}})
        if host == "api.openalex.org":
            return httpx.Response(
                200,
                json={
                    "title": TITLE,
                    "doi": DOI,
                    "is_retracted": True,
                    "cited_by_count": 3,
                },
            )
        if host == "api.semanticscholar.org":
            assert request.headers["x-api-key"] == "s2-secret"
            assert "abstract" not in request.url.params["fields"]
            return httpx.Response(
                200,
                json={"title": TITLE, "externalIds": {"DOI": DOI}, "citationCount": 2},
            )
        if host == "api.openaire.eu":
            return httpx.Response(
                200,
                json={
                    "response": {
                        "results": {
                            "result": {
                                "metadata": {
                                    "oaf:entity": {
                                        "oaf:result": {
                                            "title": {"$": TITLE},
                                            "pid": {"@classid": "doi", "$": DOI},
                                            "bestaccessright": {"@classid": "OPEN"},
                                            "collectedfrom": [
                                                {"name": {"$": "Repository"}}
                                            ],
                                            "rels": {
                                                "rel": [
                                                    {
                                                        "@type": "project",
                                                        "title": {
                                                            "$": "Research Project"
                                                        },
                                                    }
                                                ]
                                            },
                                        }
                                    }
                                }
                            }
                        }
                    }
                },
            )
        assert host == "api.core.ac.uk"
        assert request.headers["authorization"] == "Bearer core-secret"
        return httpx.Response(
            200,
            json={
                "results": [
                    {
                        "title": TITLE,
                        "doi": DOI,
                        "id": 123,
                        "fullText": "MUST NOT BE SAVED",
                        "abstract": "MUST NOT BE SAVED",
                        "dataProviders": [{"name": "Institution repository"}],
                    }
                ]
            },
        )

    progress = AsyncMock()
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        results = await verify_registries(TITLE, DOI, [], None, client, progress)
        again = await verify_registries(TITLE, DOI, [], None, client, progress)
    assert len(calls) == 5 and all(r.status == "matched" for r in results)
    assert results == again
    assert (
        results[3].metadata_sources == ["Repository"] and results[3].related_resources
    )
    assert results[4].repositories == ["Institution repository"]
    serialized = json.dumps([r.model_dump() for r in results])
    assert "MUST NOT BE SAVED" not in serialized and "secret" not in serialized


@pytest.mark.asyncio
async def test_provider_outage_does_not_stop_other_checks() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "api.crossref.org":
            raise httpx.ReadTimeout("offline")
        if request.url.host == "api.openalex.org":
            return httpx.Response(200, json={"title": TITLE, "doi": DOI})
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        results = await verify_registries(TITLE, DOI, [], None, client, AsyncMock())
    assert results[0].status == "unavailable" and results[1].status == "matched"
    assert identity_status(results) == "partial"


@pytest.mark.asyncio
async def test_rate_limit_cools_down_without_repeat_requests() -> None:
    transport = httpx.MockTransport(
        lambda r: httpx.Response(429, headers={"Retry-After": "120"})
    )
    async with httpx.AsyncClient(transport=transport) as client:
        with pytest.raises(RuntimeError, match="rate limit"):
            await registries.lookup("Crossref", DOI, TITLE, client)
        with pytest.raises(RuntimeError, match="cooling down"):
            await registries.lookup("Crossref", "10.5555/other", TITLE, client)


@pytest.mark.asyncio
async def test_service_persists_evidence_and_retraction_warning(
    test_db: Session,
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "api.crossref.org":
            return httpx.Response(
                200,
                json={
                    "message": {
                        "title": [TITLE],
                        "DOI": DOI,
                        "updated-by": [{"type": "retraction", "DOI": "10.5555/notice"}],
                    }
                },
            )
        if request.url.host == "api.openalex.org":
            return httpx.Response(200, json={"title": TITLE, "doi": DOI})
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        record = await credibility_service.evaluate_document_credibility(
            "a" * 64,
            test_db,
            page_1_text=f"{TITLE}\nDOI: {DOI}",
            full_text="Abstract Methods Results Discussion Limitations",
            http_client=client,
        )
    signals = json.loads(record.signals_json)
    assert record.status == "completed" and record.badge_label == "Retraction warning"
    assert signals["version"] == 2 and len(signals["providers"]) == 5
    assert signals["has_limitations_section"]


@pytest.mark.asyncio
async def test_processing_endpoint_preserves_partial_evidence(
    test_db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.api import credibility
    from app.models.user import User

    monkeypatch.setattr(credibility, "is_owner", lambda *args, **kwargs: True)
    monkeypatch.setattr(credibility, "collection_exists", lambda *args, **kwargs: True)
    evidence = RegistryEvidence(provider="Crossref", status="matched", title=TITLE)
    record = DocumentCredibility(
        doc_hash="b" * 64,
        status="processing",
        signals_json=json.dumps({"version": 2, "providers": [evidence.model_dump()]}),
    )
    test_db.add(record)
    test_db.commit()
    response = await credibility.get_document_credibility(
        "b" * 64, User(id="test"), test_db, MagicMock()
    )
    assert response.status == "processing"
    assert response.signals.providers[0].title == TITLE
    assert "scientific correctness" in response.disclaimer


def test_both_word_exports_include_orm_evidence_without_composite_score() -> None:
    import io

    from docx import Document

    from app.services.export_service import build_docx, build_multi_docx

    evidence = RegistryEvidence(
        provider="Crossref",
        status="matched",
        title=TITLE,
        doi=DOI,
        checked_at=DATE,
        method="doi",
        match_confidence=1,
        citation_count=0,
        corrected=True,
    )
    record = DocumentCredibility(
        doc_hash="a" * 64,
        badge_label="Correction recorded",
        signals_json=json.dumps(
            {
                "version": 2,
                "identity_status": "partial",
                "providers": [evidence.model_dump()],
            }
        ),
    )
    summary = {
        "header": {
            "title": TITLE,
            "authors": "Test Author",
            "abstract": "Test abstract.",
        }
    }
    outputs = [
        build_docx(summary, "paper.pdf", "2026-12-09", [], credibility=record),
        build_multi_docx(
            [
                {
                    "doc_hash": "a" * 64,
                    "title": TITLE,
                    "metadata": None,
                    "summary": summary,
                    "credibility": record,
                }
            ],
            "2026-12-09",
            [],
        ),
    ]
    for output in outputs:
        doc = Document(io.BytesIO(output))
        text = " ".join(p.text for p in doc.paragraphs) + " ".join(
            c.text for table in doc.tables for row in table.rows for c in row.cells
        )
        assert "Publication & Reporting Signals" in text
        assert "Crossref: matched" in text and DATE in text and DOI in text
        assert "Citations: 0" in text and "Correction recorded" in text
        assert "Credibility Score" not in text and "/ 100" not in text
