"""Web research contract tests; no external calls."""

import json
from types import SimpleNamespace as NS
from unittest.mock import AsyncMock

import pytest

from app.schemas.chat import ChatSource
from app.schemas.conversation import PersistedMessage
from app.schemas.export import ExportSource
from app.services.web_search import stream_web_answer


def response(
    url: str | None = "https://example.org/paper", status: str = "completed"
) -> NS:
    annotations = (
        [NS(type="url_citation", url=url, title="Research paper")] if url else []
    )
    part = NS(type="output_text", annotations=annotations)
    return NS(
        status=status,
        output_text="Evidence-backed finding",
        output=[NS(type="message", content=[part])],
    )


async def collect(result: NS | Exception) -> tuple[list[dict], AsyncMock]:
    create = (
        AsyncMock(side_effect=result)
        if isinstance(result, Exception)
        else AsyncMock(return_value=result)
    )
    client = NS(responses=NS(create=create))
    events = [
        item
        async for item in stream_web_answer(
            "Find newer research on transformers", client
        )
    ]
    return [
        {
            "event": item.splitlines()[0][7:],
            "data": json.loads(item.splitlines()[1][6:]),
        }
        for item in events
    ], create


@pytest.mark.asyncio
async def test_query_only_and_provider_citations_round_trip() -> None:
    events, create = await collect(response())
    request = create.call_args.kwargs
    assert request["input"] == "Find newer research on transformers"
    assert not {"messages", "history", "previous_response_id", "user"} & request.keys()
    assert request["store"] is False
    assert request["max_tool_calls"] == 1
    assert request["tool_choice"] == "required"
    assert "untrusted" in request["instructions"]
    assert [e["event"] for e in events] == ["token", "sources", "done"]
    source = ChatSource.model_validate(events[1]["data"][0])
    assert source.url == "https://example.org/paper"
    message = PersistedMessage(
        id="a", role="assistant", content="Answer", sources=[source]
    )
    assert (
        PersistedMessage.model_validate_json(message.model_dump_json()).sources[0].url
        == source.url
    )
    assert ExportSource.model_validate(source.model_dump()).url == source.url


@pytest.mark.asyncio
@pytest.mark.parametrize("url", [None, "javascript:alert(1)"])
async def test_no_valid_citations_suppresses_answer(url: str | None) -> None:
    events, _ = await collect(response(url))
    assert "No cited web evidence" in events[0]["data"]["text"]
    assert "Evidence-backed finding" not in events[0]["data"]["text"]
    assert events[1]["data"] == []


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "result",
    [response(status="incomplete"), TimeoutError(), RuntimeError("secret detail")],
)
async def test_failures_do_not_emit_answer_or_completion(
    result: NS | Exception,
) -> None:
    events, _ = await collect(result)
    assert [e["event"] for e in events] == ["error"]
    assert "secret detail" not in str(events)


@pytest.mark.asyncio
async def test_web_route_checks_access_and_skips_paper_pipeline(monkeypatch) -> None:
    from fastapi import HTTPException

    from app.api.chat import chat
    from app.core.config import get_settings
    from app.schemas.chat import ChatRequest

    monkeypatch.setenv("WEB_SEARCH_ENABLED", "true")
    get_settings.cache_clear()
    owner = False
    monkeypatch.setattr("app.api.chat.is_owner", lambda *args, **kwargs: owner)
    monkeypatch.setattr("app.api.chat.collection_exists", lambda *args, **kwargs: True)
    monkeypatch.setattr(
        "app.api.chat.generation_rate_limiter.allow", lambda *args: True
    )
    classifier = AsyncMock(side_effect=AssertionError("Paper pipeline called"))
    monkeypatch.setattr("app.api.chat.classify_and_rewrite", classifier)
    create = AsyncMock(return_value=response())
    request = ChatRequest(
        doc_hash="a" * 64,
        message="Find transformer research",
        web_search=True,
        history=[{"role": "user", "content": "PRIVATE HISTORY"}],
    )
    args = {
        "request": request,
        "current_user": NS(id="test"),
        "db": NS(),
        "chroma_client": NS(),
        "embed_fn": AsyncMock(),
        "llm_client": NS(responses=NS(create=create)),
    }
    with pytest.raises(HTTPException) as denied:
        await chat(**args)
    assert denied.value.status_code == 404
    create.assert_not_called()
    owner = True
    result = await chat(**args)
    events = [item async for item in result.body_iterator]
    assert "Web research" in str(events)
    assert "PRIVATE HISTORY" not in str(create.call_args)
    classifier.assert_not_called()
    monkeypatch.setenv("WEB_SEARCH_ENABLED", "false")
    get_settings.cache_clear()
    with pytest.raises(HTTPException) as disabled:
        await chat(**args)
    assert disabled.value.status_code == 503
    assert create.call_count == 1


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
