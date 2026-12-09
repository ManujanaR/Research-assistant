"""Web enhancement contract tests; no external calls."""

import json
from types import SimpleNamespace as NS
from unittest.mock import AsyncMock

import pytest

from app.schemas.chat import ChatSource
from app.schemas.conversation import PersistedMessage
from app.schemas.export import ExportSource
from app.services.web_search import WEB_FALLBACK, build_web_query, search_web


def response(
    url: str | None = "https://example.org/paper", status: str = "completed"
) -> NS:
    annotations = (
        [NS(type="url_citation", url=url, title="Research paper")] if url else []
    )
    return NS(
        status=status,
        output_text="Evidence-backed finding",
        output=[
            NS(
                type="message",
                content=[NS(type="output_text", annotations=annotations)],
            )
        ],
    )


@pytest.mark.asyncio
async def test_query_only_and_provider_citations_round_trip(monkeypatch) -> None:
    monkeypatch.setenv("WEB_SEARCH_ENABLED", "true")
    create = AsyncMock(return_value=response())
    text, sources = await search_web(
        "Attention Is All You Need newer research", NS(responses=NS(create=create))
    )
    request = create.call_args.kwargs
    assert request["input"] == "Attention Is All You Need newer research"
    assert not {"messages", "history", "previous_response_id", "user"} & request.keys()
    assert request["store"] is False
    assert request["max_tool_calls"] == 1
    assert request["max_output_tokens"] == 800
    assert request["tool_choice"] == "required"
    assert "untrusted" in request["instructions"]
    assert text == "Evidence-backed finding"
    source = sources[0]
    message = PersistedMessage(
        id="a", role="assistant", content="Answer", sources=[source]
    )
    assert (
        PersistedMessage.model_validate_json(message.model_dump_json()).sources[0].url
        == source.url
    )
    assert ExportSource.model_validate(source.model_dump()).url == source.url


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "result",
    [
        response(None),
        response("javascript:alert(1)"),
        response(status="incomplete"),
        TimeoutError(),
        RuntimeError("secret"),
    ],
)
async def test_no_citations_and_provider_failures_preserve_paper_flow(
    result, monkeypatch
) -> None:
    monkeypatch.setenv("WEB_SEARCH_ENABLED", "true")
    create = (
        AsyncMock(side_effect=result)
        if isinstance(result, Exception)
        else AsyncMock(return_value=result)
    )
    assert await search_web("research", NS(responses=NS(create=create))) == (
        WEB_FALLBACK,
        [],
    )


def test_web_query_reuses_rewritten_topic_and_selected_titles() -> None:
    query = build_web_query("newer transformer research", ["Attention Is All You Need"])
    assert "newer transformer research" in query
    assert "Attention Is All You Need" in query
    assert len(build_web_query("q" * 1000, ["t" * 1000] * 5)) <= 1000


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "enabled, web_result", [(True, response()), (True, TimeoutError()), (False, None)]
)
async def test_route_combines_paper_and_web_with_safe_fallback(
    monkeypatch, enabled, web_result
) -> None:
    from fastapi import HTTPException

    from app.api.chat import chat
    from app.core.config import get_settings
    from app.schemas.chat import ChatRequest
    from app.services.classifier import ClassifierResult
    from app.services.qa import RetrievedChunk

    monkeypatch.setenv("WEB_SEARCH_ENABLED", str(enabled).lower())
    get_settings.cache_clear()
    owner = False
    monkeypatch.setattr("app.api.chat.is_owner", lambda *args, **kwargs: owner)
    monkeypatch.setattr("app.api.chat.collection_exists", lambda *args, **kwargs: True)
    monkeypatch.setattr(
        "app.api.chat.generation_rate_limiter.allow", lambda *args: True
    )
    metadata = NS(
        title="Public paper title",
        authors="Authors",
        detected_publisher=None,
        detected_venue=None,
        publication_year=2024,
    )
    monkeypatch.setattr(
        "app.api.chat.get_document_metadata", lambda *args, **kwargs: metadata
    )
    monkeypatch.setattr(
        "app.api.chat.classify_and_rewrite",
        AsyncMock(return_value=ClassifierResult(query="newer transformer research")),
    )
    monkeypatch.setattr(
        "app.api.chat.get_document_page_count", lambda *args, **kwargs: 10
    )
    monkeypatch.setattr(
        "app.api.chat.retrieve",
        AsyncMock(
            return_value=[
                RetrievedChunk(text="PRIVATE PAPER PASSAGE.", page=2, distance=0.1)
            ]
        ),
    )
    web = (
        AsyncMock(side_effect=web_result)
        if isinstance(web_result, Exception)
        else AsyncMock(return_value=web_result)
    )
    captured = {}

    async def fake_stream(**kwargs):
        captured.update(kwargs)
        yield "paper and web answer"

    monkeypatch.setattr("app.api.chat.stream_chat_response", fake_stream)
    request = ChatRequest(
        doc_hash="a" * 64,
        message="Any newer work about this?",
        web_search=True,
        history=[{"role": "assistant", "content": "PRIVATE HISTORY"}],
    )
    args = {
        "request": request,
        "current_user": NS(id="test"),
        "db": NS(),
        "chroma_client": NS(),
        "embed_fn": AsyncMock(),
        "llm_client": NS(responses=NS(create=web)),
    }
    with pytest.raises(HTTPException) as denied:
        await chat(**args)
    assert denied.value.status_code == 404
    web.assert_not_called()
    owner = True
    result = await chat(**args)
    assert [item async for item in result.body_iterator] == ["paper and web answer"]
    assert captured["sources"][0].page_number == 2
    assert "PRIVATE PAPER PASSAGE" in captured["messages"][-1]["content"]
    assert "Earlier assistant answers" in captured["messages"][1]["content"]
    if enabled:
        sent = str(web.call_args)
        assert "Public paper title" in sent
        assert "newer transformer research" in sent
        assert "PRIVATE HISTORY" not in sent
        assert "PRIVATE PAPER PASSAGE" not in sent
    else:
        web.assert_not_called()
    if enabled and not isinstance(web_result, Exception):
        assert captured["web_sources"][0].url == "https://example.org/paper"
    else:
        assert captured["web_sources"] == []
        assert WEB_FALLBACK in captured["messages"][-1]["content"]


@pytest.mark.asyncio
async def test_hybrid_sse_keeps_web_citations_even_when_paper_lacks_answer(
    monkeypatch,
) -> None:
    from app.services.qa import stream_chat_response

    async def tokens():
        yield NS(
            choices=[
                NS(
                    delta=NS(
                        content="The uploaded paper does not contain information to answer this question. Web evidence supports X."
                    )
                )
            ]
        )

    create = AsyncMock(return_value=tokens())
    web = ChatSource(url="https://example.org", snippet="Reference")
    events = [
        item
        async for item in stream_chat_response(
            [], [], NS(chat=NS(completions=NS(create=create))), web_sources=[web]
        )
    ]
    assert any('"url": "https://example.org"' in item for item in events)
    assert not any("event: verification" in item for item in events)


@pytest.mark.asyncio
async def test_hybrid_sse_always_shows_web_failure_notice() -> None:
    from app.services.qa import stream_chat_response

    async def tokens():
        yield NS(choices=[NS(delta=NS(content="The paper describes a method."))])

    create = AsyncMock(return_value=tokens())
    events = [
        item
        async for item in stream_chat_response(
            [], [], NS(chat=NS(completions=NS(create=create))), web_sources=[]
        )
    ]
    assert any(
        WEB_FALLBACK in json.loads(item.splitlines()[1][6:]).get("text", "")
        for item in events
    )


def test_web_source_is_in_docx_export() -> None:
    import io

    import docx

    from app.schemas.export import ExportMessage
    from app.services.export_service import build_docx
    from tests.test_summarizer import VALID_SUMMARY_DICT

    document = docx.Document(
        io.BytesIO(
            build_docx(
                summary=VALID_SUMMARY_DICT,
                filename="paper.pdf",
                date="December 9, 2026",
                messages=[
                    ExportMessage(
                        role="assistant",
                        text="Web research finding",
                        sources=[
                            ExportSource(
                                url="https://example.org/paper",
                                document_title="New paper",
                            )
                        ],
                    )
                ],
            )
        )
    )
    text = " ".join(
        p.text
        for table in document.tables
        for row in table.rows
        for cell in row.cells
        for p in cell.paragraphs
    )
    assert "Web source: https://example.org/paper" in text
