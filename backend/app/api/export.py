"""API router for document export endpoint."""

import asyncio
import logging
import time
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.dependencies import (
    get_current_user,
    get_summary_cache,
)
from app.db.session import get_db
from app.models.credibility import DocumentCredibility
from app.models.document import DocumentMetadata
from app.models.user import User
from app.schemas.export import ExportMessage, ExportRequest
from app.schemas.literature_matrix import LiteratureMatrixRow
from app.services.cache import SummaryCache
from app.services.export_service import build_docx, build_multi_docx
from app.services.ownership_service import is_owner

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["export"])

DOCX_MEDIA_TYPE = (
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
)
UNKNOWN_DOC_DETAIL = "Document not found. Upload the PDF first."


def _paper_title(metadata: object, header: object, fallback: str) -> str:
    metadata_title = getattr(metadata, "title", None)
    if isinstance(metadata_title, str) and metadata_title.strip():
        return metadata_title.strip()
    if isinstance(header, dict):
        header_title = header.get("title")
        if isinstance(header_title, str) and header_title.strip():
            return header_title.strip()
    return fallback


def _verify_export_sources(
    messages: list[ExportMessage], valid_pages: set[int] | dict[str, set[int]]
) -> list[ExportMessage]:
    def is_valid(source: object) -> bool:
        page = getattr(source, "page_number", None)
        if isinstance(valid_pages, set):
            return page in valid_pages
        source_hash = getattr(source, "doc_hash", None)
        return bool(source_hash and page in valid_pages.get(source_hash, set()))

    return [
        message.model_copy(
            update={
                "sources": [source for source in message.sources if is_valid(source)]
            }
        )
        for message in messages
    ]


@router.post("/export")
async def export_report(
    request: ExportRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    cache: Annotated[SummaryCache, Depends(get_summary_cache)],
) -> Response:
    """Export summary and conversation turns to an editable Word document (.docx)."""
    start_time = time.perf_counter()
    doc_hashes = request.document_hashes
    primary_hash = doc_hashes[0]

    # Step 1: Check ownership before reading the summary
    if any(not is_owner(doc_hash, current_user.id, db=db) for doc_hash in doc_hashes):
        raise HTTPException(
            status_code=404,
            detail=UNKNOWN_DOC_DETAIL,
        )

    # Step 2: Load summary from existing cache or text-store path
    summaries = {doc_hash: cache.get(doc_hash) for doc_hash in doc_hashes}
    if any(summary is None for summary in summaries.values()):
        raise HTTPException(
            status_code=404,
            detail=UNKNOWN_DOC_DETAIL,
        )

    # Step 3: Query metadata and credibility if present in database
    metadata_by_hash = {
        doc_hash: db.query(DocumentMetadata)
        .filter(DocumentMetadata.doc_hash == doc_hash)
        .first()
        for doc_hash in doc_hashes
    }
    credibility_by_hash = {
        doc_hash: db.query(DocumentCredibility)
        .filter(DocumentCredibility.doc_hash == doc_hash)
        .first()
        for doc_hash in doc_hashes
    }

    # Step 4: Resolve page and chunk metrics locally
    valid_source_pages: dict[str, set[int]] = {}
    metrics_by_hash: dict[str, dict[str, int]] = {}
    for doc_hash in doc_hashes:
        pages = 1
        chunks = 0
        try:
            from app.services.qa import (
                get_chroma_collection_name,
                get_document_page_count,
            )

            pages = get_document_page_count(doc_hash)
            import chromadb
            from chromadb.errors import ChromaError

            settings = get_settings()
            client = chromadb.PersistentClient(path=settings.chroma_dir)
            coll = client.get_collection(get_chroma_collection_name(doc_hash))
            chunks = coll.count()
            stored = coll.get(include=["metadatas"])
            valid_source_pages[doc_hash] = {
                int(meta["page"])
                for meta in (stored.get("metadatas") or [])
                if isinstance(meta, dict) and "page" in meta
            }
        except (
            ChromaError,
            ValueError,
            KeyError,
            OSError,
            RuntimeError,
            AttributeError,
        ) as exc:
            logger.debug(
                "Local doc_metrics resolution fallback for %s: %s",
                doc_hash[:8],
                exc,
            )
        metrics_by_hash[doc_hash] = {"pages": pages, "chunks": chunks}

    verification_pages: set[int] | dict[str, set[int]] = valid_source_pages
    if len(doc_hashes) == 1:
        verification_pages = valid_source_pages.get(primary_hash, set())
    verified_messages = _verify_export_sources(request.messages, verification_pages)

    matrix_rows: list[LiteratureMatrixRow] = []
    for doc_hash in doc_hashes:
        metadata = metadata_by_hash[doc_hash]
        summary = summaries[doc_hash] or {}
        header = summary.get("header", {}) if isinstance(summary, dict) else {}
        matrix_rows.append(
            LiteratureMatrixRow(
                doc_hash=doc_hash,
                title=_paper_title(metadata, header, doc_hash[:8]),
                problem=str(
                    summary.get("problem_statement") or "Not stated in the paper."
                ),
                methodology=str(
                    summary.get("methodology") or "Not stated in the paper."
                ),
                dataset_sample="Not stated in the structured summary.",
                baselines="Not stated in the structured summary.",
                metrics="Not stated in the structured summary.",
                key_results=str(
                    summary.get("key_results") or "Not stated in the paper."
                ),
                limitations="Not stated in the structured summary.",
                reproducibility="Not stated in the structured summary.",
            )
        )

    # Step 5: Build Word document (.docx) in memory
    date_str = datetime.now(UTC).strftime("%B %d, %Y")
    if len(doc_hashes) == 1:
        docx_bytes = await asyncio.to_thread(
            build_docx,
            summaries[primary_hash],
            f"{primary_hash[:8]}.pdf",
            date_str,
            verified_messages,
            metrics_by_hash[primary_hash],
            credibility_by_hash[primary_hash],
            metadata_by_hash[primary_hash],
            matrix_rows,
        )
    else:
        papers = []
        for doc_hash in doc_hashes:
            summary = summaries[doc_hash]
            metadata = metadata_by_hash[doc_hash]
            header = summary.get("header", {}) if isinstance(summary, dict) else {}
            title = _paper_title(metadata, header, doc_hash[:8])
            papers.append(
                {
                    "doc_hash": doc_hash,
                    "title": title,
                    "summary": summary,
                    "metadata": metadata,
                    "credibility": credibility_by_hash[doc_hash],
                }
            )
        docx_bytes = await asyncio.to_thread(
            build_multi_docx, papers, date_str, verified_messages, matrix_rows
        )

    duration = time.perf_counter() - start_time
    # Security requirement: Never log document text or chat transcripts
    logger.info(
        "Export generated for doc_hash=%s: messages=%d, duration=%.4fs",
        primary_hash[:8],
        len(request.messages),
        duration,
    )

    attachment_filename = (
        f"research-report-{primary_hash[:8]}.docx"
        if len(doc_hashes) == 1
        else "research-workspace-report.docx"
    )
    return Response(
        content=docx_bytes,
        media_type=DOCX_MEDIA_TYPE,
        headers={
            "Content-Disposition": f'attachment; filename="{attachment_filename}"',
        },
    )
