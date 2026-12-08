"""Literature-review matrix generation and export endpoints."""

import asyncio
from pathlib import Path
from typing import Annotated, Any

from chromadb.api import ClientAPI
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.core.config import get_settings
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
    LiteratureMatrixRow,
)
from app.services.cache import SummaryCache
from app.services.generation_rate_limiter import generation_rate_limiter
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
    settings = get_settings()
    if not generation_rate_limiter.allow(
        current_user.id, settings.generation_rate_limit_per_minute
    ):
        raise HTTPException(
            status_code=429,
            detail="Generation rate limit exceeded. Try again in a minute.",
        )

    inputs: list[tuple[str, str, str]] = []
    rows_by_hash: dict[str, LiteratureMatrixRow] = {}
    matrix_cache = SummaryCache(Path(settings.matrix_cache_dir))
    for doc_hash in request.document_hashes:
        cached_row = matrix_cache.get(doc_hash)
        if cached_row:
            rows_by_hash[doc_hash] = LiteratureMatrixRow.model_validate(cached_row)
            continue
        text = rebuild_text_from_chroma(doc_hash, client=chroma_client)
        if not text:
            raise HTTPException(status_code=404, detail="Document text not found.")
        summary = cache.get(doc_hash) or {}
        header = summary.get("header", {}) if isinstance(summary, dict) else {}
        title = str(header.get("title") or doc_hash[:8])
        inputs.append((doc_hash, title, text))

    generated_rows = await asyncio.gather(
        *(
            extract_matrix_row(doc_hash, title, text, client)
            for doc_hash, title, text in inputs
        )
    )
    for row in generated_rows:
        rows_by_hash[row.doc_hash] = row
        matrix_cache.set(row.doc_hash, row.model_dump())
    return LiteratureMatrixResponse(
        rows=[rows_by_hash[doc_hash] for doc_hash in request.document_hashes]
    )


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
