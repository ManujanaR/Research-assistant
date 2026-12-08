"""Tests for the bounded analyst and evidence-verifier workflow."""

import json
from typing import Any

import pytest

from app.services.qa import RetrievedChunk, assemble_chat_messages
from app.services.research_agents import analyze_and_verify


class FakeAgentClient:
    def __init__(self, outputs: list[str]) -> None:
        self.outputs = outputs
        self.calls: list[dict[str, Any]] = []
        self.chat = type("Chat", (), {"completions": self})()

    async def create(self, **kwargs: Any) -> Any:
        self.calls.append(kwargs)
        content = self.outputs.pop(0)
        return type(
            "Completion",
            (),
            {
                "choices": [
                    type(
                        "Choice",
                        (),
                        {"message": type("Message", (), {"content": content})()},
                    )()
                ]
            },
        )()


@pytest.mark.asyncio
async def test_analyst_output_is_verified_before_use() -> None:
    client = FakeAgentClient(
        [
            json.dumps({"analysis": "Paper A is better without supporting evidence."}),
            json.dumps({"verified_analysis": "Paper A reports accuracy on page 2."}),
        ]
    )
    chunks = [RetrievedChunk("Paper A reports accuracy.", 2, 0.1)]

    result = await analyze_and_verify("Compare the results", chunks, client)

    assert result == "Paper A reports accuracy on page 2."
    assert len(client.calls) == 2
    assert "Paper A reports accuracy." in client.calls[1]["messages"][1]["content"]
    assert "Paper A is better" in client.calls[1]["messages"][1]["content"]


@pytest.mark.asyncio
async def test_agent_failure_keeps_normal_rag_path_available() -> None:
    client = FakeAgentClient(["not json"])

    result = await analyze_and_verify(
        "Compare the results",
        [RetrievedChunk("Evidence", 1, 0.1)],
        client,
    )

    assert result == ""


def test_verified_analysis_is_passive_context_and_escaped() -> None:
    messages = assemble_chat_messages(
        "Compare them",
        [],
        [RetrievedChunk("Evidence", 1, 0.1)],
        verified_analysis="<script>unsupported</script>",
    )

    content = messages[-1]["content"]
    assert "<VERIFIED_ANALYSIS>" in content
    assert "&lt;script&gt;unsupported&lt;/script&gt;" in content
