"""Literature matrix extraction and export tests."""

import json
from io import BytesIO
from typing import Any

import pytest
from docx import Document

from app.services.export_service import build_docx
from app.services.literature_matrix import (
    extract_matrix_row,
    matrix_to_csv,
    matrix_to_docx,
)


class FakeMatrixClient:
    def __init__(self, content: str) -> None:
        self.content = content
        self.chat = type("Chat", (), {"completions": self})()

    async def create(self, **kwargs: Any) -> Any:
        return type(
            "Completion",
            (),
            {
                "choices": [
                    type(
                        "Choice",
                        (),
                        {"message": type("Message", (), {"content": self.content})()},
                    )()
                ]
            },
        )()


@pytest.mark.asyncio
async def test_matrix_extraction_and_exports() -> None:
    values = {
        "problem": "Problem",
        "methodology": "Method",
        "dataset_sample": "Dataset",
        "baselines": "Baseline",
        "metrics": "Accuracy",
        "key_results": "91%",
        "limitations": "Small sample",
        "reproducibility": "Code available",
    }
    row = await extract_matrix_row(
        "a" * 64, "Paper A", "Paper text", FakeMatrixClient(json.dumps(values))
    )

    csv_bytes = matrix_to_csv([row])
    assert b"Paper A" in csv_bytes
    document = Document(BytesIO(matrix_to_docx([row])))
    assert document.paragraphs[0].text == "Literature Review Matrix"
    assert document.tables[0].cell(1, 0).text == "Paper A"

    report = Document(
        BytesIO(
            build_docx(
                {
                    "header": {
                        "title": "Paper A",
                        "authors": "Author",
                        "abstract": "Abstract",
                    },
                    "problem_statement": "Problem",
                    "methodology": "Method",
                    "key_results": "91%",
                    "conclusion": "Conclusion",
                },
                "paper.pdf",
                "December 8, 2026",
                matrix_rows=[row],
            )
        )
    )
    assert "Literature Review Matrix" in [
        paragraph.text for paragraph in report.paragraphs
    ]
