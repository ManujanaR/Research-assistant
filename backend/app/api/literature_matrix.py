"""Literature-review matrix generation and export endpoints."""

import asyncio
from typing import Annotated, Any

from chromadb.api import ClientAPI
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.core.dependencies import (
    get_chat_llm_client,
    get_chroma_client,
    get_current_user,
    get_summary_cache,
)
from app.db.session import get_db
from app.models.user import User
from app.schemas.literature_matrix import (
    LiteratureMatrixExportRequest,
    LiteratureMatrixRequest,
    LiteratureMatrixResponse,
)
from app.services.cache import SummaryCache
from app.services.literature_matrix import (
    extract_matrix_row,
    matrix_to_csv,
    matrix_to_docx,
)
from app.services.ownership_service import is_owner
from app.services.qa import rebuild_text_from_chroma

router = APIRouter(prefix="/api/literature-matrix", tags=["literature-matrix"])


@router.post("", response_model=LiteratureMatrixResponse)
async def generate_literature_matrix(
    request: LiteratureMatrixRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    client: Annotated[Any, Depends(get_chat_llm_client)],
    cache: Annotated[SummaryCache, Depends(get_summary_cache)],
    chroma_client: Annotated[ClientAPI, Depends(get_chroma_client)],
) -> LiteratureMatrixResponse:
    if any(
        not is_owner(doc_hash, current_user.id, db=db)
        for doc_hash in request.document_hashes
    ):
        raise HTTPException(status_code=404, detail="Document not found.")

    inputs: list[tuple[str, str, str]] = []
    for doc_hash in request.document_hashes:
        text = rebuild_text_from_chroma(doc_hash, client=chroma_client)
        if not text:
            raise HTTPException(status_code=404, detail="Document text not found.")
        summary = cache.get(doc_hash) or {}
        header = summary.get("header", {}) if isinstance(summary, dict) else {}
        title = str(header.get("title") or doc_hash[:8])
        inputs.append((doc_hash, title, text))

    rows = await asyncio.gather(
        *(
            extract_matrix_row(doc_hash, title, text, client)
            for doc_hash, title, text in inputs
        )
    )
    return LiteratureMatrixResponse(rows=list(rows))


@router.post("/export")
async def export_literature_matrix(
    request: LiteratureMatrixExportRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> Response:
    if any(not is_owner(row.doc_hash, current_user.id, db=db) for row in request.rows):
        raise HTTPException(status_code=404, detail="Document not found.")
    if request.format == "csv":
        return Response(
            matrix_to_csv(request.rows),
            media_type="text/csv; charset=utf-8",
            headers={
                "Content-Disposition": 'attachment; filename="literature-matrix.csv"'
            },
        )
    return Response(
        matrix_to_docx(request.rows),
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={
            "Content-Disposition": 'attachment; filename="literature-matrix.docx"'
        },
    )
